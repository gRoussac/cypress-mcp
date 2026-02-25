import { specToolDefinitions } from "./specs.js";
import { runnerToolDefinitions } from "./runner.js";
import { browserToolDefinitions } from "./browser.js";

export const allTools = [
  ...specToolDefinitions,
  ...runnerToolDefinitions,
  ...browserToolDefinitions,
];
