/**
 * Cypress test execution tools.
 * Uses child_process to run `cypress` CLI with structured JSON output.
 */
import { execFile, spawn } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import type { CypressRunResult, ToolResult } from "../types.js";

const execFileAsync = promisify(execFile);

export const runnerToolDefinitions = [
  {
    name: "cypress_run",
    description:
      "Run Cypress tests and return structured results (passed/failed counts, test details, errors). Requires Cypress to be installed in the project.",
    inputSchema: {
      type: "object",
      properties: {
        spec: {
          type: "string",
          description:
            "Spec file or glob pattern to run (e.g. 'cypress/e2e/login.cy.ts'). Runs all specs if omitted.",
        },
        browser: {
          type: "string",
          description:
            "Browser to run tests in: 'chrome', 'firefox', 'electron', 'edge'. Default: 'electron'.",
        },
        headed: {
          type: "boolean",
          description: "Run in headed mode (show browser UI). Default: false.",
        },
        env: {
          type: "object",
          description: "Cypress environment variables (key-value pairs).",
          additionalProperties: { type: "string" },
        },
        configFile: {
          type: "string",
          description: "Path to cypress config file (overrides auto-detection).",
        },
        projectPath: {
          type: "string",
          description: "Cypress project root directory. Defaults to cwd.",
        },
        quiet: {
          type: "boolean",
          description: "Suppress most Cypress output. Default: false.",
        },
      },
    },
  },
  {
    name: "cypress_open",
    description:
      "Open the Cypress Test Runner GUI. Useful for interactive debugging.",
    inputSchema: {
      type: "object",
      properties: {
        browser: {
          type: "string",
          description: "Browser to open (e.g. 'chrome', 'firefox').",
        },
        spec: {
          type: "string",
          description: "Spec file to open directly.",
        },
        projectPath: {
          type: "string",
          description: "Cypress project root directory. Defaults to cwd.",
        },
        configFile: {
          type: "string",
          description: "Path to cypress config file.",
        },
      },
    },
  },
  {
    name: "cypress_get_last_run",
    description:
      "Read the results of the last Cypress test run from the project's test results directory.",
    inputSchema: {
      type: "object",
      properties: {
        projectPath: {
          type: "string",
          description: "Cypress project root directory. Defaults to cwd.",
        },
        resultsDir: {
          type: "string",
          description:
            "Directory containing JSON test results. Defaults to 'cypress/results'.",
        },
      },
    },
  },
];

function buildCypressArgs(
  subcommand: "run" | "open",
  args: Record<string, unknown>
): string[] {
  const cliArgs: string[] = [subcommand, "--reporter", "json"];

  if (args.spec) cliArgs.push("--spec", args.spec as string);
  if (args.browser) cliArgs.push("--browser", args.browser as string);
  if (args.configFile) cliArgs.push("--config-file", args.configFile as string);
  if (subcommand === "run") {
    if (!args.headed) cliArgs.push("--headless");
    if (args.quiet) cliArgs.push("--quiet");
  }
  if (args.env && typeof args.env === "object") {
    const envStr = Object.entries(args.env as Record<string, string>)
      .map(([k, v]) => `${k}=${v}`)
      .join(",");
    if (envStr) cliArgs.push("--env", envStr);
  }

  return cliArgs;
}

function parseCypressJsonOutput(rawOutput: string): CypressRunResult | null {
  // Cypress JSON reporter outputs a JSON blob at the end of stdout.
  // Extract the last JSON object in the output.
  const jsonMatch = rawOutput.match(/\{[\s\S]*"stats"[\s\S]*\}/);
  if (!jsonMatch) return null;

  try {
    const parsed = JSON.parse(jsonMatch[0]);
    const stats = parsed.stats ?? {};
    const runs = (parsed.results ?? []).map(
      (run: Record<string, unknown>) => {
        const runStats = (run.stats ?? {}) as Record<string, number>;
        const suites = (run.suites ?? []) as Record<string, unknown>[];
        const tests = flattenTests(suites);
        return {
          spec: (run.file as string) ?? "unknown",
          stats: {
            suites: runStats.suites ?? 0,
            tests: runStats.tests ?? 0,
            passes: runStats.passes ?? 0,
            failures: runStats.failures ?? 0,
            pending: runStats.pending ?? 0,
            duration: runStats.duration ?? 0,
          },
          tests,
          screenshots: [],
          video: null,
          error: null,
        };
      }
    );

    return {
      status: (stats.failures ?? 0) === 0 ? "passed" : "failed",
      totalSuites: stats.suites ?? 0,
      totalTests: stats.tests ?? 0,
      totalPassed: stats.passes ?? 0,
      totalFailed: stats.failures ?? 0,
      totalPending: stats.pending ?? 0,
      totalSkipped: stats.skipped ?? 0,
      totalDuration: stats.duration ?? 0,
      runs,
    };
  } catch {
    return null;
  }
}

function flattenTests(
  suites: Record<string, unknown>[],
  parentTitle: string[] = []
): import("../types.js").CypressTestResult[] {
  const results: import("../types.js").CypressTestResult[] = [];

  for (const suite of suites) {
    const suiteTitle = suite.title as string ?? "";
    const titlePath = suiteTitle ? [...parentTitle, suiteTitle] : parentTitle;

    const tests = (suite.tests ?? []) as Record<string, unknown>[];
    for (const test of tests) {
      const err = test.err as Record<string, string> | undefined;
      results.push({
        title: [...titlePath, test.title as string ?? ""],
        fullTitle: [...titlePath, test.title as string ?? ""].join(" > "),
        state: test.state as "passed" | "failed" | "pending" ?? "pending",
        duration: test.duration as number ?? 0,
        error: err?.message,
      });
    }

    const nested = (suite.suites ?? []) as Record<string, unknown>[];
    if (nested.length > 0) {
      results.push(...flattenTests(nested, titlePath));
    }
  }

  return results;
}

function formatRunResult(result: CypressRunResult): string {
  const statusEmoji =
    result.status === "passed" ? "✅" : result.status === "failed" ? "❌" : "⚠️";

  const lines = [
    `${statusEmoji} Cypress Run ${result.status.toUpperCase()}`,
    "",
    `Tests:    ${result.totalTests}`,
    `Passed:   ${result.totalPassed}`,
    `Failed:   ${result.totalFailed}`,
    `Pending:  ${result.totalPending}`,
    `Duration: ${(result.totalDuration / 1000).toFixed(2)}s`,
    "",
  ];

  for (const run of result.runs) {
    lines.push(`Spec: ${run.spec}`);
    for (const test of run.tests) {
      const icon =
        test.state === "passed" ? "  ✓" : test.state === "failed" ? "  ✗" : "  -";
      lines.push(`${icon} ${test.fullTitle}`);
      if (test.error) {
        lines.push(`      Error: ${test.error}`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

export async function handleRun(args: Record<string, unknown>): Promise<ToolResult> {
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const cliArgs = buildCypressArgs("run", args);

  try {
    // Try to use local Cypress first, fall back to global
    const cypressBin = path.join(projectPath, "node_modules", ".bin", "cypress");

    const { stdout, stderr } = await execFileAsync(cypressBin, cliArgs, {
      cwd: projectPath,
      timeout: 5 * 60 * 1000, // 5 min
      maxBuffer: 10 * 1024 * 1024, // 10 MB
    }).catch(() =>
      execFileAsync("npx", ["cypress", ...cliArgs], {
        cwd: projectPath,
        timeout: 5 * 60 * 1000,
        maxBuffer: 10 * 1024 * 1024,
      })
    );

    const combined = stdout + stderr;
    const result = parseCypressJsonOutput(combined);

    if (result) {
      return { content: [{ type: "text", text: formatRunResult(result) }] };
    }

    // Fallback: return raw output
    return {
      content: [{ type: "text", text: combined.slice(-5000) }],
    };
  } catch (err: unknown) {
    const error = err as { stdout?: string; stderr?: string; message?: string };
    const output = (error.stdout ?? "") + (error.stderr ?? "");
    const result = parseCypressJsonOutput(output);

    if (result) {
      return {
        content: [{ type: "text", text: formatRunResult(result) }],
        isError: result.status === "failed",
      };
    }

    return {
      content: [
        {
          type: "text",
          text: `Cypress run failed:\n${error.message ?? String(err)}\n\nOutput:\n${output.slice(-3000)}`,
        },
      ],
      isError: true,
    };
  }
}

export async function handleOpen(args: Record<string, unknown>): Promise<ToolResult> {
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const cliArgs = buildCypressArgs("open", args).filter(
    (a) => a !== "--reporter" && a !== "json" && a !== "--headless"
  );

  try {
    const cypressBin = path.join(projectPath, "node_modules", ".bin", "cypress");

    // spawn detached so GUI stays open
    const child = spawn(cypressBin, cliArgs, {
      cwd: projectPath,
      detached: true,
      stdio: "ignore",
    });
    child.unref();

    return {
      content: [
        {
          type: "text",
          text: `Cypress GUI launched (PID: ${child.pid}).\nArgs: cypress ${cliArgs.join(" ")}`,
        },
      ],
    };
  } catch (err) {
    return {
      content: [
        { type: "text", text: `Failed to open Cypress: ${String(err)}` },
      ],
      isError: true,
    };
  }
}

export async function handleGetLastRun(args: Record<string, unknown>): Promise<ToolResult> {
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const resultsDir = (args.resultsDir as string) ?? "cypress/results";
  const resolved = path.join(projectPath, resultsDir);

  try {
    const files = await fs.readdir(resolved);
    const jsonFiles = files
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();

    if (jsonFiles.length === 0) {
      return {
        content: [{ type: "text", text: `No result files found in ${resolved}` }],
      };
    }

    const latest = path.join(resolved, jsonFiles[0]);
    const content = await fs.readFile(latest, "utf-8");
    const parsed = JSON.parse(content) as CypressRunResult;

    return {
      content: [
        {
          type: "text",
          text: `Results from: ${latest}\n\n${formatRunResult(parsed)}`,
        },
      ],
    };
  } catch (err) {
    return {
      content: [
        { type: "text", text: `Error reading results: ${String(err)}` },
      ],
      isError: true,
    };
  }
}
