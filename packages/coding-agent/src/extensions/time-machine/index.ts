/**
 * Time machine: automatic workspace checkpoints coupled to the session. Before
 * every user-prompted run the full worktree state is snapshotted into a shadow
 * bare repo (never the user's git). `/rewind` picks a checkpoint, safety-snaps
 * the current state, restores the worktree, and navigates the conversation back
 * to the prompt the checkpoint preceded — undoing an agent run atomically,
 * code and conversation together.
 *
 * Snapshots exclude the usual noise (node_modules, dist, build, .git itself),
 * so rewind is source-state rewind, not dependency-state rewind. Requires the
 * git binary; the extension disables itself with a notice when git is absent.
 * The CLI loads this as a built-in extension; disable it with
 * `-builtin:time-machine` in the `extensions` setting.
 */

import { join } from "node:path";
import { getAgentDir } from "../../config.ts";
import type { ExtensionAPI, ExtensionFactory } from "../../core/extensions/types.ts";
import { t } from "../../i18n/ui.ts";
import { type Checkpoint, captureSnapshot, ensureShadowRepo, gitAvailable, restoreSnapshot } from "./gitops.ts";

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function createTimeMachineExtension(): ExtensionFactory {
	return (pi: ExtensionAPI) => {
		let shadowDir: string | undefined;
		let ready = false;
		let checkpoints: Checkpoint[] = [];
		let pendingSnapshot: Promise<void> = Promise.resolve();

		function persist(): void {
			pi.appendEntry("time-machine", { checkpoints });
		}

		pi.on("session_start", async (_event, ctx) => {
			if (!(await gitAvailable())) {
				if (ctx.hasUI)
					ctx.ui.notify(
						t("rewind.missingGit", "time-machine: git binary not found, checkpoints disabled"),
						"warning",
					);
				return;
			}
			shadowDir = await ensureShadowRepo(join(getAgentDir(), "time-machine"), ctx.cwd);
			ready = shadowDir !== undefined;

			// Restore checkpoints persisted in this session branch.
			const entries = ctx.sessionManager.getEntries();
			const tmEntry = entries
				.filter((e) => e.type === "custom" && (e as { customType?: string }).customType === "time-machine")
				.pop() as { data?: { checkpoints?: Checkpoint[] } } | undefined;
			if (tmEntry?.data?.checkpoints) {
				checkpoints = tmEntry.data.checkpoints.filter((c) => Date.now() - c.timestamp < MAX_AGE_MS);
			}
		});

		// Snapshot before the agent acts on a user prompt. Chained on the previous
		// snapshot promise so concurrent runs cannot interleave git plumbing.
		pi.on("before_agent_start", async (event, ctx) => {
			if (!ready || !shadowDir || event.messageType !== "user") return;

			const prompt = event.prompt.slice(0, 120);
			const entries = ctx.sessionManager.getEntries();
			let userEntryId: string | undefined;
			for (let i = entries.length - 1; i >= 0; i--) {
				const entry = entries[i];
				if (
					entry.type === "message" &&
					"message" in entry &&
					(entry.message as { role?: string }).role === "user"
				) {
					userEntryId = (entry as { id?: string }).id;
					break;
				}
			}

			const dir = shadowDir;
			pendingSnapshot = pendingSnapshot.then(async () => {
				const commit = await captureSnapshot(dir, ctx.cwd, prompt);
				if (commit) {
					checkpoints.push({ commit, prompt, timestamp: Date.now(), userEntryId });
					persist();
				}
			});
			await pendingSnapshot;
		});

		pi.registerCommand("rewind", {
			description: t("rewind.command", "Restore workspace and conversation to a checkpoint"),
			handler: async (_args, ctx) => {
				if (!ready || !shadowDir) {
					ctx.ui.notify(t("rewind.inactive", "time-machine is not active (no git?)"), "warning");
					return;
				}
				if (checkpoints.length === 0) {
					ctx.ui.notify(t("rewind.empty", "No checkpoints yet — they are captured before each prompt."), "info");
					return;
				}

				const recent = checkpoints.slice(-8).reverse();
				const options = recent.map((c, i) => {
					const age = Math.round((Date.now() - c.timestamp) / 60_000);
					const text = c.prompt.replace(/\s+/g, " ").slice(0, 50);
					return `${i + 1}. ${age}m ago — ${text}`;
				});
				const cancel = t("rewind.cancel", "Cancel");
				options.push(cancel);

				const choice = await ctx.ui.select(t("rewind.choose", "Rewind to which checkpoint?"), options);
				if (!choice || choice === cancel) return;
				const index = Number.parseInt(choice, 10) - 1;
				const checkpoint = recent[index];
				if (!checkpoint) return;

				const confirmed = await ctx.ui.confirm(
					t("rewind.confirm", "Rewind workspace and conversation?"),
					`The worktree returns to the state before:\n\n  ${checkpoint.prompt}\n\nCurrent state is safety-snapshotted first and stays recoverable in the shadow repo.`,
				);
				if (!confirmed) return;

				await pendingSnapshot;
				const dir = shadowDir;

				// Safety net: capture the present state before overwriting it.
				const safety = await captureSnapshot(dir, ctx.cwd, `pre-rewind safety ${new Date().toISOString()}`);

				const restored = await restoreSnapshot(dir, ctx.cwd, checkpoint.commit);
				if (!restored.ok) {
					ctx.ui.notify(`Rewind failed: ${restored.error ?? "git error"}. Workspace untouched.`, "error");
					return;
				}

				// Drop the checkpoints being undone; keep the safety commit discoverable
				// as a fresh checkpoint so the rewind itself is reversible.
				checkpoints = checkpoints.filter((c) => c.timestamp <= checkpoint.timestamp);
				if (safety) {
					checkpoints.push({ commit: safety, prompt: "state before this rewind", timestamp: Date.now() });
				}
				persist();

				let conversationNote = "";
				if (checkpoint.userEntryId) {
					const result = await ctx.navigateTree(checkpoint.userEntryId, {
						label: "rewind",
					});
					conversationNote = result.cancelled
						? "\nConversation navigation was cancelled — code restored anyway."
						: "";
				}

				ctx.ui.notify(`Rewound to checkpoint. Workspace restored.${conversationNote}`, "info");
			},
		});
	};
}

export default createTimeMachineExtension();
