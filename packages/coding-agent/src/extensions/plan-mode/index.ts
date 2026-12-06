/**
 * Plan mode: read-only exploration followed by tracked execution. `/plan` (or
 * `--plan` at startup) switches the session into exploration: write tools are
 * disabled, bash is restricted to a read-only allowlist, and the model is asked
 * for a numbered plan. When the plan is ready the user can execute it, edit the
 * steps first, refine it with feedback, or keep exploring. Execution restores
 * full tool access and tracks `[DONE:n]` step markers in a progress widget.
 *
 * The CLI loads this as a built-in extension; SDK users add
 * `createPlanModeExtension()` to their extension factories. Disable it with
 * `-builtin:plan-mode` in the `extensions` setting.
 */

import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import { Key } from "@earendil-works/pi-tui";
import type { ExtensionAPI, ExtensionContext, ExtensionFactory } from "../../core/extensions/types.ts";
import { t } from "../../i18n/ui.ts";
import {
	allStepsComplete,
	extractTodoItems,
	formatPlanDocument,
	isSafeCommand,
	markCompletedSteps,
	parseEditedPlan,
	type TodoItem,
} from "./plan-utils.ts";

// Built-in write tools deactivated in plan mode. Bash stays active under the
// read-only allowlist enforced in the tool_call handler.
const PLAN_MODE_DISABLED_TOOLS = new Set(["edit", "write"]);
const PLAN_MODE_MANAGED_TOOLS = new Set(["read", "bash", "edit", "write", "grep", "find", "ls"]);

interface PlanModeState {
	enabled: boolean;
	todos?: TodoItem[];
	executing?: boolean;
	toolsBeforePlanMode?: string[];
}

function isAssistantMessage(m: AgentMessage): m is AssistantMessage {
	return m.role === "assistant" && Array.isArray(m.content);
}

// Thinking blocks are included because reasoning models usually draft the plan
// and the [DONE:n] tags there rather than in the visible text.
function getTextContent(message: AssistantMessage): string {
	return message.content
		.map((block) => {
			if (block.type === "text") return block.text;
			if (block.type === "thinking") return (block as { thinking?: string }).thinking ?? "";
			return "";
		})
		.join("\n");
}

export function createPlanModeExtension(): ExtensionFactory {
	return (pi: ExtensionAPI) => {
		let planModeEnabled = false;
		let executionMode = false;
		let todoItems: TodoItem[] = [];
		let toolsBeforePlanMode: string[] | undefined;

		pi.registerFlag("plan", {
			description: t("plan.start", "Start in plan mode (read-only exploration)"),
			type: "boolean",
			default: false,
		});

		function updateStatus(ctx: ExtensionContext): void {
			if (executionMode && todoItems.length > 0) {
				const completed = todoItems.filter((t) => t.completed).length;
				ctx.ui.setStatus(
					"plan-mode",
					ctx.ui.theme.fg(
						"accent",
						t("plan.progressStatus", "plan {completed}/{total}", { completed, total: todoItems.length }),
					),
				);
			} else if (planModeEnabled) {
				ctx.ui.setStatus("plan-mode", ctx.ui.theme.fg("warning", t("plan.status", "plan mode")));
			} else {
				ctx.ui.setStatus("plan-mode", undefined);
			}

			if (executionMode && todoItems.length > 0) {
				const lines = todoItems.map((item) => {
					const text = item.text.length > 60 ? `${item.text.slice(0, 57)}...` : item.text;
					if (item.completed) {
						return ctx.ui.theme.fg("success", "☑ ") + ctx.ui.theme.fg("muted", ctx.ui.theme.strikethrough(text));
					}
					return `${ctx.ui.theme.fg("muted", "☐ ")}${text}`;
				});
				ctx.ui.setWidget("plan-todos", lines);
			} else {
				ctx.ui.setWidget("plan-todos", undefined);
			}
		}

		function uniqueToolNames(toolNames: string[]): string[] {
			return [...new Set(toolNames)];
		}

		function enablePlanModeTools(): void {
			if (toolsBeforePlanMode === undefined) {
				toolsBeforePlanMode = pi.getActiveTools();
			}
			pi.setActiveTools(uniqueToolNames(toolsBeforePlanMode.filter((name) => !PLAN_MODE_DISABLED_TOOLS.has(name))));
		}

		function restoreNormalModeTools(): void {
			if (toolsBeforePlanMode !== undefined) {
				pi.setActiveTools(toolsBeforePlanMode);
				toolsBeforePlanMode = undefined;
				return;
			}
			// No snapshot (restored session): rebuild a sane default plus whatever
			// non-managed tools are currently active.
			pi.setActiveTools(
				uniqueToolNames([
					"read",
					"bash",
					"edit",
					"write",
					...pi.getActiveTools().filter((name) => !PLAN_MODE_MANAGED_TOOLS.has(name)),
				]),
			);
		}

		function persistState(): void {
			pi.appendEntry("plan-mode", {
				enabled: planModeEnabled,
				todos: todoItems,
				executing: executionMode,
				toolsBeforePlanMode,
			});
		}

		function togglePlanMode(ctx: ExtensionContext): void {
			planModeEnabled = !planModeEnabled;
			executionMode = false;
			todoItems = [];

			if (planModeEnabled) {
				enablePlanModeTools();
				ctx.ui.notify(t("plan.enabled", "Plan mode enabled. Write tools disabled, bash is read-only."), "info");
			} else {
				restoreNormalModeTools();
				ctx.ui.notify(t("plan.disabled", "Plan mode disabled. Full access restored."), "info");
			}
			updateStatus(ctx);
			persistState();
		}

		pi.registerCommand("plan", {
			description: t("plan.command", "Toggle plan mode (read-only exploration)"),
			handler: async (_args, ctx) => togglePlanMode(ctx),
		});

		pi.registerCommand("todos", {
			description: t("plan.todos", "Show the current plan steps"),
			handler: async (_args, ctx) => {
				if (todoItems.length === 0) {
					ctx.ui.notify(t("plan.empty", "No plan steps. Create a plan first with /plan"), "info");
					return;
				}
				const list = todoItems.map((item, i) => `${i + 1}. ${item.completed ? "✓" : "○"} ${item.text}`).join("\n");
				ctx.ui.notify(t("plan.progress", "Plan progress:\n{list}", { list }), "info");
			},
		});

		pi.registerShortcut(Key.ctrlAlt("p"), {
			description: t("plan.shortcut", "Toggle plan mode"),
			handler: async (ctx) => togglePlanMode(ctx),
		});

		// Enforcement is defense-in-depth: edit/write are deactivated when plan mode
		// starts, but another extension or /reload can re-activate them, so writes are
		// blocked here as well. Tools annotated destructive (MCP tools bypass the
		// active-tool list) are blocked too. This is still an honor-system boundary:
		// bash is allowlist-based and a determined command can smuggle mutations.
		pi.on("tool_call", async (event) => {
			if (!planModeEnabled) return undefined;

			if (event.toolName === "edit" || event.toolName === "write") {
				return {
					block: true,
					reason: "Plan mode: write tools are disabled. Finish planning or leave plan mode with /plan.",
				};
			}

			if (event.toolName === "bash" || event.toolName === "powershell") {
				const command = event.input.command as string;
				if (!isSafeCommand(command)) {
					return {
						block: true,
						reason: `Plan mode: command blocked (not on the read-only allowlist). Leave plan mode with /plan first.\nCommand: ${command}`,
					};
				}
				return undefined;
			}

			const info = pi.getAllTools().find((t) => t.name === event.toolName);
			if (info?.annotations?.destructiveHint === true) {
				return {
					block: true,
					reason: `Plan mode: ${event.toolName} is annotated destructive and is blocked. Leave plan mode with /plan first.`,
				};
			}

			return undefined;
		});

		// Stale plan-mode context messages are filtered out when the mode is off.
		pi.on("context", async (event) => {
			if (planModeEnabled) return undefined;

			return {
				messages: event.messages.filter((m) => {
					const msg = m as AgentMessage & { customType?: string };
					if (msg.customType === "plan-mode-context") return false;
					if (msg.role !== "user") return true;

					const content = msg.content;
					if (typeof content === "string") {
						return !content.includes("[PLAN MODE ACTIVE]");
					}
					if (Array.isArray(content)) {
						return !content.some(
							(c) => c.type === "text" && (c as TextContent).text?.includes("[PLAN MODE ACTIVE]"),
						);
					}
					return true;
				}),
			};
		});

		// Runs started by custom messages skip injection: the context from the last
		// prompt is still in the conversation and repeating it only costs tokens.
		pi.on("before_agent_start", async (event) => {
			if (event.messageType !== "user") return undefined;

			if (planModeEnabled) {
				return {
					message: {
						customType: "plan-mode-context",
						content: `[PLAN MODE ACTIVE]
You are in plan mode - a read-only exploration mode for safe code analysis.

Restrictions:
- The edit and write tools are disabled
- Bash is restricted to an allowlist of read-only commands
- Tools annotated destructive are blocked

Explore the codebase, ask clarifying questions when requirements are ambiguous,
then produce a detailed numbered plan under a "Plan:" header:

Plan:
1. First step description
2. Second step description
...

Do NOT attempt to make changes - only describe what you would do.`,
						display: false,
					},
				};
			}

			if (executionMode && todoItems.length > 0) {
				const remaining = todoItems.filter((t) => !t.completed);
				const todoList = remaining.map((t) => `${t.step}. ${t.text}`).join("\n");
				return {
					message: {
						customType: "plan-execution-context",
						content: `[EXECUTING PLAN - Full tool access enabled]

Remaining steps:
${todoList}

Execute each step in order.
After completing a step, include a [DONE:n] tag in your response.`,
						display: false,
					},
				};
			}
			return undefined;
		});

		pi.on("turn_end", async (event, ctx) => {
			if (!executionMode || todoItems.length === 0) return;
			if (!isAssistantMessage(event.message)) return;

			markCompletedSteps(getTextContent(event.message), todoItems);
			updateStatus(ctx);
			persistState();
		});

		async function promptPlanAction(ctx: ExtensionContext): Promise<void> {
			const execute = t("plan.execute", "Execute the plan");
			const edit = t("plan.edit", "Edit the plan first");
			const refine = t("plan.refine", "Refine the plan with feedback");
			const stay = t("plan.stay", "Stay in plan mode");
			const choice = await ctx.ui.select(
				t("plan.ready", "Plan ready — {count} steps. What next?", { count: todoItems.length }),
				[execute, edit, refine, stay],
			);

			if (choice === edit) {
				const edited = await ctx.ui.editor(
					t("plan.editSteps", "Edit the plan steps (numbered list):"),
					formatPlanDocument(todoItems),
				);
				if (edited !== undefined) {
					const parsed = parseEditedPlan(edited, todoItems);
					if (parsed.length > 0) {
						todoItems = parsed;
						persistState();
					} else {
						ctx.ui.notify(
							t("plan.noSteps", "No numbered steps found in the edited plan — keeping the original."),
							"warning",
						);
					}
				}
				// Re-prompt so the user can execute or edit again.
				await promptPlanAction(ctx);
				return;
			}

			if (choice === refine) {
				const refinement = await ctx.ui.editor(t("plan.feedback", "What should change in the plan?"), "");
				if (refinement?.trim()) {
					const todoListText = todoItems.map((t, i) => `${i + 1}. ☐ ${t.text}`).join("\n");
					pi.sendMessage(
						{
							customType: "plan-todo-list",
							content: `**Plan steps (${todoItems.length}):**\n\n${todoListText}`,
							display: true,
						},
						{ deliverAs: "followUp" },
					);
					pi.sendUserMessage(refinement.trim(), { deliverAs: "followUp" });
				}
				return;
			}

			if (choice === execute) {
				const firstTodoItem = todoItems[0];
				if (!firstTodoItem) return;

				planModeEnabled = false;
				executionMode = true;
				restoreNormalModeTools();
				updateStatus(ctx);
				persistState();

				const todoListText = todoItems.map((t, i) => `${i + 1}. ☐ ${t.text}`).join("\n");
				pi.sendMessage(
					{
						customType: "plan-todo-list",
						content: `**Plan steps (${todoItems.length}):**\n\n${todoListText}`,
						display: true,
					},
					{ deliverAs: "followUp" },
				);

				const remainingList = todoItems.map((t) => `${t.step}. ${t.text}`).join("\n");
				pi.sendMessage(
					{
						customType: "plan-mode-execute",
						content: `Execute the plan.

Remaining steps:
${remainingList}

Start with: ${firstTodoItem.text}
After completing a step, include a [DONE:n] tag in your response.`,
						display: true,
					},
					{ triggerTurn: true, deliverAs: "followUp" },
				);
			}
			// "Stay in plan mode" needs no action.
		}

		pi.on("agent_end", async (event, ctx) => {
			if (executionMode && todoItems.length > 0) {
				const lastAssistant = [...event.messages].reverse().find(isAssistantMessage);
				if (lastAssistant && allStepsComplete(getTextContent(lastAssistant))) {
					for (const t of todoItems) t.completed = true;
				}
				if (todoItems.every((t) => t.completed)) {
					const completedList = todoItems.map((t) => `~~${t.text}~~`).join("\n");
					pi.sendMessage(
						{ customType: "plan-complete", content: `**Plan complete** ✓\n\n${completedList}`, display: true },
						// nextTurn avoids an extra paid LLM turn just to acknowledge the card.
						{ deliverAs: "nextTurn" },
					);
					executionMode = false;
					todoItems = [];
					updateStatus(ctx);
					persistState();
				}
				return;
			}

			if (!planModeEnabled || !ctx.hasUI) return;

			const lastAssistant = [...event.messages].reverse().find(isAssistantMessage);
			if (lastAssistant) {
				const extracted = extractTodoItems(getTextContent(lastAssistant));
				if (extracted.length > 0) {
					todoItems = extracted;
				}
			}

			if (todoItems.length === 0) return;
			persistState();
			await promptPlanAction(ctx);
		});

		pi.on("session_start", async (_event, ctx) => {
			if (pi.getFlag("plan") === true) {
				planModeEnabled = true;
			}

			const entries = ctx.sessionManager.getEntries();

			const planModeEntry = entries
				.filter((e) => e.type === "custom" && (e as { customType?: string }).customType === "plan-mode")
				.pop() as { data?: PlanModeState } | undefined;

			if (planModeEntry?.data) {
				planModeEnabled = planModeEntry.data.enabled ?? planModeEnabled;
				todoItems = planModeEntry.data.todos ?? todoItems;
				executionMode = planModeEntry.data.executing ?? executionMode;
				toolsBeforePlanMode = planModeEntry.data.toolsBeforePlanMode ?? toolsBeforePlanMode;
			}

			// On resume, rebuild completion state from messages after the last execute
			// marker so [DONE:n] tags of previous plans are not picked up.
			if (planModeEntry !== undefined && executionMode && todoItems.length > 0) {
				let executeIndex = -1;
				for (let i = entries.length - 1; i >= 0; i--) {
					const entry = entries[i];
					if ((entry as { customType?: string }).customType === "plan-mode-execute") {
						executeIndex = i;
						break;
					}
				}

				const messages: AssistantMessage[] = [];
				for (let i = executeIndex + 1; i < entries.length; i++) {
					const entry = entries[i];
					if (
						entry.type === "message" &&
						"message" in entry &&
						isAssistantMessage(entry.message as AgentMessage)
					) {
						messages.push(entry.message as AssistantMessage);
					}
				}
				const allText = messages.map(getTextContent).join("\n");
				markCompletedSteps(allText, todoItems);
			}

			if (planModeEnabled) {
				enablePlanModeTools();
			}
			updateStatus(ctx);
		});
	};
}

export default createPlanModeExtension();
