/**
 * Permissions: a rules engine over tool calls. Rules in the `permissions` key of
 * settings.json match a tool and a subject (the command for bash/powershell, the
 * path for file tools, the pattern for grep) and resolve to allow, ask, or deny.
 * First match wins; unmatched calls fall to `defaultPolicy` (allow unless changed).
 *
 * Example settings:
 *
 *   "permissions": {
 *     "rules": [
 *       { "effect": "deny", "tool": ["write", "edit"], "match": "\\.env" },
 *       { "effect": "ask", "tool": "bash", "match": "git\\s+push" },
 *       { "effect": "allow", "tool": "bash", "match": "^(ls|cat|git status)\\b" }
 *     ]
 *   }
 *
 * `ask` opens a confirmation dialog with an "always allow in this session" choice.
 * Without a UI (print mode, automation) `ask` resolves to `unattendedAsk`
 * (default "allow": an unattended run was started deliberately; write explicit
 * deny rules for hard limits). With no user rules configured, a short built-in
 * list asks only about irreversible high-blast-radius operations.
 *
 * This is an approval layer, not a security boundary: bash command parsing is
 * approximate and a determined agent can shape commands around it. For isolation
 * use containers or VMs. The CLI loads this as a built-in extension; disable it
 * with `-builtin:permissions` in the `extensions` setting.
 */

import type { ExtensionAPI, ExtensionContext, ExtensionFactory, ToolCallEvent } from "../../core/extensions/types.ts";
import { t } from "../../i18n/ui.ts";
import { matchRule, parsePermissionsConfig, toolCallSubject } from "./rules.ts";

export function createPermissionsExtension(): ExtensionFactory {
	return (pi: ExtensionAPI) => {
		// Session memory of "always allow" decisions, keyed by tool and rule pattern.
		const sessionAllowed = new Set<string>();

		function memoryKey(toolName: string, ruleOrigin: string, matchSource: string | undefined): string {
			return `${toolName}::${ruleOrigin}::${matchSource ?? ""}`;
		}

		function currentConfig() {
			const settings = pi.getSettings() as Record<string, unknown>;
			return parsePermissionsConfig(settings.permissions);
		}

		pi.registerCommand("permissions", {
			description: t("permissions.command", "Show the active permission rules and session decisions"),
			handler: async (_args, ctx) => {
				const { config, errors } = currentConfig();
				const lines: string[] = [];
				lines.push(`Permissions: ${config.enabled ? "enabled" : "disabled"}`);
				lines.push(`Default policy (no rule matches): ${config.defaultPolicy}`);
				lines.push(`Unattended ask resolves to: ${config.unattendedAsk}`);
				lines.push("");
				if (config.rules.length === 0) {
					lines.push(t("permissions.noRules", "No rules — everything falls to the default policy."));
				} else {
					lines.push(t("permissions.rules", "Rules (first match wins):"));
					for (const rule of config.rules) {
						lines.push(
							`  ${rule.effect.padEnd(5)} ${rule.tools.join(",")}${rule.matchSource ? ` — ${rule.matchSource}` : ""} [${rule.origin}]`,
						);
					}
				}
				if (sessionAllowed.size > 0) {
					lines.push("");
					lines.push(t("permissions.allowed", "Always-allowed this session:"));
					for (const key of sessionAllowed) lines.push(`  ${key}`);
				}
				if (errors.length > 0) {
					lines.push("");
					lines.push(t("permissions.errors", "Settings errors:"));
					for (const error of errors) lines.push(`  ${error}`);
				}
				ctx.ui.notify(lines.join("\n"), "info");
			},
		});

		pi.registerCommand("permissions-reset", {
			description: t("permissions.reset", "Clear the always-allow decisions of this session"),
			handler: async (_args, ctx) => {
				sessionAllowed.clear();
				ctx.ui.notify(t("permissions.resetDone", "Session permission decisions cleared."), "info");
			},
		});

		async function decide(
			event: ToolCallEvent,
			ctx: ExtensionContext,
		): Promise<{ block: boolean; reason?: string } | undefined> {
			const { config, errors } = currentConfig();
			if (!config.enabled) return undefined;
			if (errors.length > 0 && ctx.hasUI && !parseErrorsNotified) {
				parseErrorsNotified = true;
				ctx.ui.notify(`permissions settings: ${errors.join("; ")}`, "warning");
			}

			const subject = toolCallSubject(event.toolName, event.input as Record<string, unknown>);
			const rule = matchRule(config.rules, event.toolName, subject);
			const effect = rule?.effect ?? config.defaultPolicy;

			if (effect === "allow") return undefined;
			if (effect === "deny") {
				return {
					block: true,
					reason: `Blocked by permissions rule (${rule?.origin ?? "default policy"}). Do not retry this call; tell the user it is denied by configuration.`,
				};
			}

			// ask
			const key = memoryKey(event.toolName, rule?.origin ?? "default", rule?.matchSource);
			if (sessionAllowed.has(key)) return undefined;

			if (!ctx.hasUI) {
				if (config.unattendedAsk === "allow") return undefined;
				return {
					block: true,
					reason: `Blocked: confirmation required but no UI is available (unattendedAsk=deny). Tell the user this call needs their approval.`,
				};
			}

			const label = subject.length > 200 ? `${subject.slice(0, 197)}...` : subject;
			const allowOnce = t("permissions.allowOnce", "Allow once");
			const allowSession = t("permissions.allowSession", "Always allow in this session");
			const block = t("permissions.block", "Block");
			const reason = rule
				? t("permissions.matched", "Matched {origin}: {pattern}", {
						origin: rule.origin,
						pattern: rule.matchSource ?? t("permissions.allSubjects", "all subjects"),
					})
				: t("permissions.noMatch", "No rule matched (default policy: ask)");
			const choice = await ctx.ui.select(
				t("permissions.request", "Permission request — {tool}\n\n{label}\n\n{reason}", {
					tool: event.toolName,
					label,
					reason,
				}),
				[allowOnce, allowSession, block],
			);

			if (choice === allowOnce) return undefined;
			if (choice === allowSession) {
				sessionAllowed.add(key);
				return undefined;
			}
			return {
				block: true,
				reason: "Blocked by the user. Do not retry this call; ask the user how to proceed.",
			};
		}

		let parseErrorsNotified = false;

		pi.on("tool_call", async (event, ctx) => decide(event, ctx));
	};
}

export default createPermissionsExtension();
