import type { InlineExtension } from "../core/extensions/types.ts";
import codemodeExtension from "./codemode/index.ts";
import llamaExtension from "./llama/index.ts";
import mcpExtension from "./mcp/index.ts";
import permissionsExtension from "./permissions/index.ts";
import planModeExtension from "./plan-mode/index.ts";
import timeMachineExtension from "./time-machine/index.ts";
import toolSearchExtension from "./tool-search/index.ts";
import vegaExtension from "./vega/index.ts";
import webExtension from "./web/index.ts";

export const builtInExtensions: InlineExtension[] = [
	{ name: "llama.cpp", factory: llamaExtension, builtin: true },
	// Replaceable: an extension that registers `codemode`, `tool_search`, or `/mcp` (such as a third-party
	// MCP extension) takes over instead of running alongside the built-in one.
	{ name: "codemode", factory: codemodeExtension, replaceable: true, builtin: true },
	{ name: "tool-search", factory: toolSearchExtension, replaceable: true, builtin: true },
	{ name: "mcp", factory: mcpExtension, replaceable: true, builtin: true },
	{ name: "web", factory: webExtension, replaceable: true, builtin: true },
	{ name: "vega", factory: vegaExtension, replaceable: true, builtin: true },
	{ name: "plan-mode", factory: planModeExtension, replaceable: true, builtin: true },
	{ name: "permissions", factory: permissionsExtension, replaceable: true, builtin: true },
	{ name: "time-machine", factory: timeMachineExtension, replaceable: true, builtin: true },
];
