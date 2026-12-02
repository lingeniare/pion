import { describe, expect, it } from "vitest";
import type { ExtensionAPI, ExtensionContext } from "../src/core/extensions/types.ts";
import { createPermissionsExtension } from "../src/extensions/permissions/index.ts";
import { matchRule, parsePermissionsConfig, toolCallSubject } from "../src/extensions/permissions/rules.ts";

describe("toolCallSubject", () => {
	it("extracts subjects per tool", () => {
		expect(toolCallSubject("bash", { command: "ls" })).toBe("ls");
		expect(toolCallSubject("powershell", { command: "dir" })).toBe("dir");
		expect(toolCallSubject("write", { path: "/a/b" })).toBe("/a/b");
		expect(toolCallSubject("edit", { path: "/a/b" })).toBe("/a/b");
		expect(toolCallSubject("read", { path: "/a/b" })).toBe("/a/b");
		expect(toolCallSubject("grep", { pattern: "foo" })).toBe("foo");
	});
});

describe("matchRule", () => {
	const rules = parsePermissionsConfig({
		rules: [
			{ effect: "deny", tool: ["write", "edit"], match: "\\.env" },
			{ effect: "ask", tool: "bash", match: "git\\s+push" },
			{ effect: "allow", tool: "*" },
		],
	}).config.rules;

	it("first match wins", () => {
		expect(matchRule(rules, "write", "/proj/.env")?.effect).toBe("deny");
		expect(matchRule(rules, "edit", "/proj/.env.local")?.effect).toBe("deny");
		expect(matchRule(rules, "bash", "git push origin main")?.effect).toBe("ask");
		expect(matchRule(rules, "bash", "ls")?.effect).toBe("allow");
	});

	it("tool mismatch skips the rule", () => {
		expect(matchRule(rules, "read", "/proj/.env")?.effect).toBe("allow");
	});
});

describe("parsePermissionsConfig", () => {
	it("defaults to allow with built-in ask rules", () => {
		const { config, errors } = parsePermissionsConfig(undefined);
		expect(errors).toEqual([]);
		expect(config.defaultPolicy).toBe("allow");
		expect(config.rules.length).toBeGreaterThan(0);
		expect(config.rules.every((r) => r.origin === "built-in")).toBe(true);
	});

	it("user rules replace built-ins", () => {
		const { config } = parsePermissionsConfig({ rules: [{ effect: "deny", tool: "bash" }] });
		expect(config.rules).toHaveLength(1);
		expect(config.rules[0].origin).toBe("rule 1");
	});

	it("drops invalid rules with errors and keeps valid ones", () => {
		const { config, errors } = parsePermissionsConfig({
			rules: [
				{ effect: "deny" }, // no tool
				{ effect: "nope", tool: "bash" }, // bad effect
				{ effect: "allow", tool: "bash", match: "([" }, // bad regex
				{ effect: "ask", tool: "bash", match: "ok" },
			],
		});
		expect(errors).toHaveLength(3);
		expect(config.rules).toHaveLength(1);
	});

	it("never throws on garbage input", () => {
		expect(() => parsePermissionsConfig(42)).not.toThrow();
		expect(() => parsePermissionsConfig({ rules: "not-array" })).not.toThrow();
		expect(() => parsePermissionsConfig({ rules: [null, 42, "x"] })).not.toThrow();
	});
});

describe("built-in default rules", () => {
	const { config } = parsePermissionsConfig(undefined);
	const asks = (cmd: string) => matchRule(config.rules, "bash", cmd)?.effect === "ask";

	it("asks about high-blast-radius operations", () => {
		expect(asks("rm -rf /")).toBe(true);
		expect(asks("rm -rf ~")).toBe(true);
		expect(asks("rm -rf .")).toBe(true);
		expect(asks("rm -fr ~/")).toBe(true);
		expect(asks("git push --force origin main")).toBe(true);
		expect(asks("git push -f")).toBe(false); // only explicit --force forms fire
		expect(asks("git reset --hard")).toBe(true);
		expect(asks("shutdown now")).toBe(true);
	});

	it("does not fire on routine operations", () => {
		expect(asks("rm -rf node_modules")).toBe(false);
		expect(asks("rm -rf /tmp/scratch")).toBe(false);
		expect(asks("rm file.txt")).toBe(false);
		expect(asks("git push origin main")).toBe(false);
		expect(asks("ls -la")).toBe(false);
	});
});

describe("permissions extension behavior", () => {
	function setup(settings: Record<string, unknown>, uiAnswers?: string[]) {
		const handlers = new Map<string, ((event: never, ctx: ExtensionContext) => Promise<unknown>)[]>();
		const pi = {
			registerCommand: () => {},
			on: (event: string, handler: never) => {
				handlers.set(event, [...(handlers.get(event) ?? []), handler]);
			},
			getSettings: () => settings,
		} as unknown as ExtensionAPI;
		createPermissionsExtension()(pi);

		const answers = [...(uiAnswers ?? [])];
		const ctx = {
			hasUI: true,
			ui: {
				notify: () => {},
				select: async () => answers.shift(),
			},
		} as unknown as ExtensionContext;
		return { handler: handlers.get("tool_call")?.[0], ctx };
	}

	function call(toolName: string, input: Record<string, unknown>) {
		return { type: "tool_call", toolCallId: "1", toolName, input } as never;
	}

	it("deny blocks without asking", async () => {
		const { handler, ctx } = setup({ permissions: { rules: [{ effect: "deny", tool: "write", match: "\\.env" }] } });
		if (!handler) throw new Error("no handler");
		const result = (await handler(call("write", { path: ".env" }), ctx)) as { block?: boolean };
		expect(result.block).toBe(true);
	});

	it("ask consults the UI and honors always-allow memory", async () => {
		const { handler, ctx } = setup(
			{ permissions: { rules: [{ effect: "ask", tool: "bash", match: "git\\s+push" }] } },
			["Always allow in this session"],
		);
		if (!handler) throw new Error("no handler");
		expect(await handler(call("bash", { command: "git push" }), ctx)).toBeUndefined();
		// Second call: no UI answer left, but session memory allows it.
		expect(await handler(call("bash", { command: "git push" }), ctx)).toBeUndefined();
	});

	it("ask blocks when the user chooses block", async () => {
		const { handler, ctx } = setup(
			{ permissions: { rules: [{ effect: "ask", tool: "bash", match: "git\\s+push" }] } },
			["Block"],
		);
		if (!handler) throw new Error("no handler");
		const result = (await handler(call("bash", { command: "git push" }), ctx)) as { block?: boolean };
		expect(result.block).toBe(true);
	});

	it("unattended ask resolves by policy", async () => {
		const { handler } = setup({ permissions: { unattendedAsk: "deny", rules: [{ effect: "ask", tool: "bash" }] } });
		if (!handler) throw new Error("no handler");
		const noUiCtx = { hasUI: false, ui: { notify: () => {} } } as unknown as ExtensionContext;
		const denied = (await handler(call("bash", { command: "ls" }), noUiCtx)) as { block?: boolean } | undefined;
		expect(denied?.block).toBe(true);
	});

	it("disabled config passes everything", async () => {
		const { handler, ctx } = setup({ permissions: { enabled: false, rules: [{ effect: "deny", tool: "*" }] } });
		if (!handler) throw new Error("no handler");
		expect(await handler(call("write", { path: ".env" }), ctx)).toBeUndefined();
	});
});
