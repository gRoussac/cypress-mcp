/**
 * Unit tests for the central tool dispatcher.
 */
import { describe, it, expect } from "vitest";
import { handleToolCall } from "../../src/toolHandler.js";

describe("handleToolCall", () => {
  it("returns error for unknown tool", async () => {
    const result = await handleToolCall("nonexistent_tool", {});
    expect(result.isError).toBe(true);
    expect((result.content[0] as { type: string; text: string }).text).toContain("Unknown tool: nonexistent_tool");
  });

  it("dispatches cypress_list_specs", async () => {
    const result = await handleToolCall("cypress_list_specs", {
      projectPath: "/tmp",
      pattern: "*.nonexistent",
    });
    expect(result.content).toHaveLength(1);
    expect(result.content[0].type).toBe("text");
  });

  it("returns isError for bad args on cypress_read_spec", async () => {
    const result = await handleToolCall("cypress_read_spec", {
      filePath: "/absolutely/does/not/exist/spec.cy.ts",
    });
    expect(result.isError).toBe(true);
  });

  it("dispatches cypress_get_url when no browser open", async () => {
    const result = await handleToolCall("cypress_get_url", {});
    expect(result.content[0].type).toBe("text");
    expect((result.content[0] as { type: string; text: string }).text).toContain("No browser open");
  });
});
