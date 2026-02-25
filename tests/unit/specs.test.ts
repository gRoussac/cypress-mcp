/**
 * Unit tests for spec file management tools.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs/promises";
import path from "path";
import os from "os";
import {
  handleListSpecs,
  handleReadSpec,
  handleWriteSpec,
  handleGetConfig,
} from "../../src/tools/specs.js";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cypress-mcp-test-"));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// ─── cypress_list_specs ──────────────────────────────────────────────────────

describe("cypress_list_specs", () => {
  it("returns empty message when no specs found", async () => {
    const result = await handleListSpecs({ projectPath: tmpDir });
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect((result.content[0] as { type: string; text: string }).text).toContain("No spec files found");
  });

  it("lists spec files matching default pattern", async () => {
    const specDir = path.join(tmpDir, "cypress", "e2e");
    await fs.mkdir(specDir, { recursive: true });
    await fs.writeFile(path.join(specDir, "login.cy.ts"), "// test");
    await fs.writeFile(path.join(specDir, "signup.cy.ts"), "// test");
    await fs.writeFile(path.join(specDir, "not-a-spec.ts"), "// not a spec");

    const result = await handleListSpecs({ projectPath: tmpDir });
    const text = (result.content[0] as { type: string; text: string }).text;

    expect(text).toContain("2 spec file(s)");
    expect(text).toContain("login.cy.ts");
    expect(text).toContain("signup.cy.ts");
    expect(text).not.toContain("not-a-spec.ts");
  });

  it("respects custom glob pattern", async () => {
    const specDir = path.join(tmpDir, "src", "__tests__");
    await fs.mkdir(specDir, { recursive: true });
    await fs.writeFile(path.join(specDir, "app.test.ts"), "// test");

    const result = await handleListSpecs({
      projectPath: tmpDir,
      pattern: "src/**/*.test.ts",
    });
    const text = (result.content[0] as { type: string; text: string }).text;

    expect(text).toContain("1 spec file(s)");
    expect(text).toContain("app.test.ts");
  });

  it("returns sorted spec list", async () => {
    const specDir = path.join(tmpDir, "cypress", "e2e");
    await fs.mkdir(specDir, { recursive: true });
    await fs.writeFile(path.join(specDir, "z_last.cy.ts"), "");
    await fs.writeFile(path.join(specDir, "a_first.cy.ts"), "");

    const result = await handleListSpecs({ projectPath: tmpDir });
    const text = (result.content[0] as { type: string; text: string }).text;
    const aIdx = text.indexOf("a_first");
    const zIdx = text.indexOf("z_last");
    expect(aIdx).toBeLessThan(zIdx);
  });
});

// ─── cypress_read_spec ───────────────────────────────────────────────────────

describe("cypress_read_spec", () => {
  it("reads an existing spec file", async () => {
    const specPath = path.join(tmpDir, "my.cy.ts");
    const content = `describe("test", () => { it("works", () => {}); });`;
    await fs.writeFile(specPath, content);

    const result = await handleReadSpec({ filePath: specPath });
    const text = (result.content[0] as { type: string; text: string }).text;

    expect(text).toContain(content);
    expect(result.isError).toBeFalsy();
  });

  it("resolves relative paths using projectPath", async () => {
    const specDir = path.join(tmpDir, "cypress", "e2e");
    await fs.mkdir(specDir, { recursive: true });
    await fs.writeFile(path.join(specDir, "login.cy.ts"), "// login test");

    const result = await handleReadSpec({
      filePath: "cypress/e2e/login.cy.ts",
      projectPath: tmpDir,
    });
    const text = (result.content[0] as { type: string; text: string }).text;
    expect(text).toContain("// login test");
  });

  it("returns error for non-existent file", async () => {
    const result = await handleReadSpec({ filePath: "/does/not/exist.cy.ts" });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { type: string; text: string }).text).toContain("Error reading spec");
  });
});

// ─── cypress_write_spec ──────────────────────────────────────────────────────

describe("cypress_write_spec", () => {
  it("creates a new spec file with content", async () => {
    const specContent = `describe("new test", () => { it("passes", () => {}); });`;
    const filePath = "cypress/e2e/new.cy.ts";

    const result = await handleWriteSpec({
      filePath,
      content: specContent,
      projectPath: tmpDir,
    });

    const text = (result.content[0] as { type: string; text: string }).text;
    expect(text).toContain("written to:");
    expect(result.isError).toBeFalsy();

    const written = await fs.readFile(path.join(tmpDir, filePath), "utf-8");
    expect(written).toBe(specContent);
  });

  it("creates parent directories if they don't exist", async () => {
    await handleWriteSpec({
      filePath: "cypress/e2e/deeply/nested/test.cy.ts",
      content: "// deep",
      projectPath: tmpDir,
    });

    const exists = await fs
      .access(path.join(tmpDir, "cypress/e2e/deeply/nested/test.cy.ts"))
      .then(() => true)
      .catch(() => false);
    expect(exists).toBe(true);
  });

  it("overwrites existing files", async () => {
    const filePath = path.join(tmpDir, "existing.cy.ts");
    await fs.writeFile(filePath, "// old content");

    await handleWriteSpec({
      filePath,
      content: "// new content",
    });

    const written = await fs.readFile(filePath, "utf-8");
    expect(written).toBe("// new content");
  });
});

// ─── cypress_get_config ──────────────────────────────────────────────────────

describe("cypress_get_config", () => {
  it("reads cypress.config.ts", async () => {
    await fs.writeFile(
      path.join(tmpDir, "cypress.config.ts"),
      `import { defineConfig } from "cypress";\nexport default defineConfig({ e2e: { baseUrl: "http://localhost:3000" } });`
    );

    const result = await handleGetConfig({ projectPath: tmpDir });
    const text = (result.content[0] as { type: string; text: string }).text;
    expect(text).toContain("baseUrl");
    expect(result.isError).toBeFalsy();
  });

  it("reads cypress.config.js if .ts not found", async () => {
    await fs.writeFile(
      path.join(tmpDir, "cypress.config.js"),
      `module.exports = { e2e: { baseUrl: "http://localhost:3000" } };`
    );

    const result = await handleGetConfig({ projectPath: tmpDir });
    const text = (result.content[0] as { type: string; text: string }).text;
    expect(text).toContain("baseUrl");
  });

  it("returns error when no config file exists", async () => {
    const result = await handleGetConfig({ projectPath: tmpDir });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { type: string; text: string }).text).toContain("No Cypress config found");
  });
});
