/**
 * Spec file management tools — no browser needed, pure filesystem.
 */
import fs from "fs/promises";
import path from "path";
import { glob } from "glob";
import type { ToolResult } from "../types.js";

export const specToolDefinitions = [
  {
    name: "cypress_list_specs",
    description:
      "List all Cypress spec/test files in the project. Returns file paths matching Cypress spec patterns.",
    inputSchema: {
      type: "object",
      properties: {
        projectPath: {
          type: "string",
          description:
            "Path to the Cypress project root. Defaults to current working directory.",
        },
        pattern: {
          type: "string",
          description:
            "Glob pattern for specs. Defaults to 'cypress/e2e/**/*.cy.{ts,tsx,js,jsx}'",
        },
      },
    },
  },
  {
    name: "cypress_read_spec",
    description: "Read the contents of a Cypress spec file.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description: "Absolute or relative path to the spec file.",
        },
        projectPath: {
          type: "string",
          description: "Project root for resolving relative paths.",
        },
      },
      required: ["filePath"],
    },
  },
  {
    name: "cypress_write_spec",
    description:
      "Create or overwrite a Cypress spec file. Use this to generate new tests.",
    inputSchema: {
      type: "object",
      properties: {
        filePath: {
          type: "string",
          description:
            "Path for the spec file (e.g. 'cypress/e2e/login.cy.ts').",
        },
        content: {
          type: "string",
          description: "Full content of the spec file.",
        },
        projectPath: {
          type: "string",
          description: "Project root for resolving relative paths.",
        },
      },
      required: ["filePath", "content"],
    },
  },
  {
    name: "cypress_get_config",
    description:
      "Read the Cypress configuration file (cypress.config.ts/js/mjs/cjs).",
    inputSchema: {
      type: "object",
      properties: {
        projectPath: {
          type: "string",
          description:
            "Path to the Cypress project root. Defaults to current working directory.",
        },
      },
    },
  },
];

const DEFAULT_SPEC_PATTERN = "cypress/e2e/**/*.cy.{ts,tsx,js,jsx}";
const CONFIG_FILENAMES = [
  "cypress.config.ts",
  "cypress.config.js",
  "cypress.config.mjs",
  "cypress.config.cjs",
];

export async function handleListSpecs(args: Record<string, unknown>): Promise<ToolResult> {
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const pattern = (args.pattern as string) ?? DEFAULT_SPEC_PATTERN;

  try {
    const files = await glob(pattern, {
      cwd: projectPath,
      absolute: false,
    });

    files.sort();

    if (files.length === 0) {
      return {
        content: [
          {
            type: "text",
            text: `No spec files found matching "${pattern}" in ${projectPath}`,
          },
        ],
      };
    }

    const lines = [
      `Found ${files.length} spec file(s) in ${projectPath}:`,
      "",
      ...files.map((f) => `  ${f}`),
    ];

    return { content: [{ type: "text", text: lines.join("\n") }] };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error listing specs: ${String(err)}` }],
      isError: true,
    };
  }
}

export async function handleReadSpec(args: Record<string, unknown>): Promise<ToolResult> {
  const filePath = args.filePath as string;
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.join(projectPath, filePath);

  try {
    const content = await fs.readFile(resolved, "utf-8");
    return {
      content: [
        {
          type: "text",
          text: `// ${resolved}\n\n${content}`,
        },
      ],
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error reading spec: ${String(err)}` }],
      isError: true,
    };
  }
}

export async function handleWriteSpec(args: Record<string, unknown>): Promise<ToolResult> {
  const filePath = args.filePath as string;
  const content = args.content as string;
  const projectPath = (args.projectPath as string) ?? process.cwd();
  const resolved = path.isAbsolute(filePath)
    ? filePath
    : path.join(projectPath, filePath);

  try {
    await fs.mkdir(path.dirname(resolved), { recursive: true });
    await fs.writeFile(resolved, content, "utf-8");
    return {
      content: [
        {
          type: "text",
          text: `Spec file written to: ${resolved}\n\nContent:\n${content}`,
        },
      ],
    };
  } catch (err) {
    return {
      content: [{ type: "text", text: `Error writing spec: ${String(err)}` }],
      isError: true,
    };
  }
}

export async function handleGetConfig(args: Record<string, unknown>): Promise<ToolResult> {
  const projectPath = (args.projectPath as string) ?? process.cwd();

  for (const filename of CONFIG_FILENAMES) {
    const configPath = path.join(projectPath, filename);
    try {
      const content = await fs.readFile(configPath, "utf-8");
      return {
        content: [
          {
            type: "text",
            text: `// ${configPath}\n\n${content}`,
          },
        ],
      };
    } catch {
      // try next filename
    }
  }

  return {
    content: [
      {
        type: "text",
        text: `No Cypress config found in ${projectPath}. Looked for: ${CONFIG_FILENAMES.join(", ")}`,
      },
    ],
    isError: true,
  };
}
