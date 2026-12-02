import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext, ToolInfo } from "../src/core/extensions/types.ts";
import { createPlanModeExtension } from "../src/extensions/plan-mode/index.ts";

type ToolCallHandler = (
	event: {
		type: "tool_call";
		toolCallId: string;
		toolName: string;
		input: Record<string, unknown>;
	},
	ctx: ExtensionContext,
) => Promise<{ block?: boolean; reason?: string } | undefined>;

function createFakePi(tools: Partial<ToolInfo>[] = []) {
	const handlers = new Map<string, ToolCallHandler[]>();
	const commands = new Map<string, (args: string, ctx: ExtensionContext) => Promise<void>>();
	let activeTools: string[] = ["read", "bash", "edit", "write"];

	const pi = {
		registerFlag: () => {},
		registerCommand: (name: string, options: { handler: (args: string, ctx: ExtensionContext) => Promise<void> }) => {
			commands.set(name, options.handler);
		},
		registerShortcut: () => {},
		on: (event: string, handler: ToolCallHandler) => {
			handlers.set(event, [...(handlers.get(event) ?? []), handler]);
		},
		getFlag: () => false,
		getActiveTools: () => activeTools,
		setActiveTools: (names: string[]) => {
			activeTools = names;
		},
		getAllTools: () => tools as ToolInfo[],
		appendEntry: () => {},
		sendMessage: () => {},
		sendUserMessage: () => {},
	} as unknown as ExtensionAPI;

	return { pi, handlers, commands, getActiveTools: () => activeTools };
}

function fakeCtx(): ExtensionContext {
	return {
		hasUI: true,
		ui: {
			setStatus: () => {},
			setWidget: () => {},
			notify: () => {},
			theme: { fg: (_c: string, t: string) => t, strikethrough: (t: string) => t },
		},
		sessionManager: { getEntries: () => [] },
	} as unknown as ExtensionContext;
}

function toolCallEvent(toolName: string, input: Record<string, unknown>) {
	return { type: "tool_call" as const, toolCallId: "1", toolName, input };
}

describe("plan-mode extension", () => {
	it("blocks writes and destructive bash only while plan mode is on", async () => {
		const { pi, handlers, commands } = createFakePi();
		createPlanModeExtension()(pi);
		const ctx = fakeCtx();
		const toolCall = handlers.get("tool_call")?.[0];
		expect(toolCall).toBeDefined();
		if (!toolCall) throw new Error("no tool_call handler");

		// Plan mode off: nothing is blocked.
		expect(await toolCall(toolCallEvent("edit", {}), ctx)).toBeUndefined();
		expect(await toolCall(toolCallEvent("bash", { command: "rm -rf /" }), ctx)).toBeUndefined();

		// Toggle plan mode on through the /plan command.
		const plan = commands.get("plan");
		if (!plan) throw new Error("no /plan command");
		await plan("", ctx);

		// Write tools are blocked and deactivated.
		expect((await toolCall(toolCallEvent("edit", {}), ctx))?.block).toBe(true);
		expect((await toolCall(toolCallEvent("write", {}), ctx))?.block).toBe(true);

		// Destructive bash is blocked, read-only bash passes.
		expect((await toolCall(toolCallEvent("bash", { command: "rm -rf /" }), ctx))?.block).toBe(true);
		expect((await toolCall(toolCallEvent("bash", { command: "echo hi > out.txt" }), ctx))?.block).toBe(true);
		expect(await toolCall(toolCallEvent("bash", { command: "git status" }), ctx)).toBeUndefined();

		// Toggle off: everything passes again.
		await plan("", ctx);
		expect(await toolCall(toolCallEvent("edit", {}), ctx)).toBeUndefined();
		expect(await toolCall(toolCallEvent("bash", { command: "rm -rf /" }), ctx)).toBeUndefined();
	});

	it("blocks tools annotated destructive in plan mode", async () => {
		const tools: Partial<ToolInfo>[] = [
			{ name: "mcp__deploy", annotations: { destructiveHint: true } },
			{ name: "mcp__docs", annotations: { readOnlyHint: true } },
		];
		const { pi, handlers, commands } = createFakePi(tools);
		createPlanModeExtension()(pi);
		const ctx = fakeCtx();
		const toolCall = handlers.get("tool_call")?.[0];
		if (!toolCall) throw new Error("no tool_call handler");

		const plan = commands.get("plan");
		if (!plan) throw new Error("no /plan command");
		await plan("", ctx);

		expect((await toolCall(toolCallEvent("mcp__deploy", {}), ctx))?.block).toBe(true);
		expect(await toolCall(toolCallEvent("mcp__docs", {}), ctx)).toBeUndefined();
	});

	it("deactivates edit/write in the active tool list while preserving others", async () => {
		const { pi, commands, getActiveTools } = createFakePi();
		createPlanModeExtension()(pi);
		const ctx = fakeCtx();

		const plan = commands.get("plan");
		if (!plan) throw new Error("no /plan command");
		await plan("", ctx);
		expect(getActiveTools()).toEqual(["read", "bash"]);

		await plan("", ctx);
		expect(getActiveTools()).toEqual(["read", "bash", "edit", "write"]);
	});
});
