/**
 * Git plumbing for time machine checkpoints: a per-project shadow bare repo under
 * the agent directory holds full-worktree snapshots. The user's own git state is
 * never touched — the shadow repo has its own git-dir pointed at the project
 * worktree. Everything here is pure process execution, no extension API.
 */

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export interface Checkpoint {
	commit: string;
	prompt: string;
	timestamp: number;
	/** Entry id of the user message the snapshot preceded, for conversation rewind. */
	userEntryId?: string;
}

// Paths never captured in snapshots. `.git` must be first: with an external
// git-dir the project's own metadata is just a directory and would be captured.
const DEFAULT_EXCLUDES = [
	".git",
	".pion/time-machine",
	"node_modules",
	"dist",
	"build",
	".next",
	".turbo",
	"target",
	"out",
	"coverage",
	"__pycache__",
	"venv",
	".venv",
	"*.log",
];

function shadowRepoDir(baseDir: string, cwd: string): string {
	const hash = createHash("sha256").update(cwd).digest("hex").slice(0, 16);
	return join(baseDir, hash);
}

function run(
	args: string[],
	options: { cwd: string; timeoutMs?: number },
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
	return new Promise((resolvePromise) => {
		execFile(
			"git",
			args,
			{ cwd: options.cwd, timeout: options.timeoutMs ?? 30_000, maxBuffer: 16 * 1024 * 1024 },
			(error, stdout, stderr) => {
				resolvePromise({ ok: !error, stdout: String(stdout), stderr: String(stderr) });
			},
		);
	});
}

async function gitInShadow(
	shadowDir: string,
	cwd: string,
	args: string[],
	timeoutMs?: number,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
	// The shadow repo is internal: commit-tree needs an identity even when the
	// user has no git user.name/user.email configured.
	return run(
		[
			`--git-dir=${shadowDir}`,
			`--work-tree=${cwd}`,
			"-c",
			"user.name=pion time-machine",
			"-c",
			"user.email=time-machine@localhost",
			...args,
		],
		{ cwd, timeoutMs },
	);
}

export async function gitAvailable(): Promise<boolean> {
	const result = await run(["--version"], { cwd: process.cwd(), timeoutMs: 5_000 });
	return result.ok;
}

/**
 * Create the shadow bare repo for a project if missing, with the default
 * excludes written into its info/exclude. Returns the shadow git-dir path.
 */
export async function ensureShadowRepo(baseDir: string, cwd: string): Promise<string | undefined> {
	const shadowDir = shadowRepoDir(baseDir, cwd);
	if (!existsSync(shadowDir)) {
		mkdirSync(shadowDir, { recursive: true });
		const init = await run(["init", "--bare", shadowDir], { cwd });
		if (!init.ok) return undefined;
		writeFileSync(join(shadowDir, "info", "exclude"), `${DEFAULT_EXCLUDES.join("\n")}\n`, "utf-8");
	}
	return shadowDir;
}

/**
 * Capture the full worktree state as a commit chained on the previous snapshot.
 * Returns the commit id, or undefined when git failed. Unchanged worktrees still
 * produce a commit — checkpoints are turn markers, not content diffs, so rewind
 * never has to guess which snapshot precedes a turn.
 */
export async function captureSnapshot(shadowDir: string, cwd: string, label: string): Promise<string | undefined> {
	const add = await gitInShadow(shadowDir, cwd, ["add", "-A"], 60_000);
	if (!add.ok) return undefined;

	const tree = await gitInShadow(shadowDir, cwd, ["write-tree"]);
	if (!tree.ok) return undefined;
	const treeId = tree.stdout.trim();

	const parentRef = await gitInShadow(shadowDir, cwd, ["rev-parse", "--verify", "refs/heads/timeline"]);
	const commitArgs = ["commit-tree", treeId];
	if (parentRef.ok) commitArgs.push("-p", parentRef.stdout.trim());
	commitArgs.push("-m", label);

	const commit = await gitInShadow(shadowDir, cwd, commitArgs);
	if (!commit.ok) return undefined;
	const commitId = commit.stdout.trim();

	const update = await gitInShadow(shadowDir, cwd, ["update-ref", "refs/heads/timeline", commitId]);
	if (!update.ok) return undefined;
	return commitId;
}

/**
 * Restore the worktree to a snapshot. The index is set to the target tree, then
 * everything untracked relative to it is cleaned and all index content is
 * checked out — added files are removed, modified files reverted, deleted files
 * brought back. Ignored paths (node_modules etc.) are untouched.
 */
export async function restoreSnapshot(
	shadowDir: string,
	cwd: string,
	commit: string,
): Promise<{ ok: boolean; error?: string }> {
	const readTree = await gitInShadow(shadowDir, cwd, ["read-tree", commit]);
	if (!readTree.ok) return { ok: false, error: readTree.stderr.trim() };

	const clean = await gitInShadow(shadowDir, cwd, ["clean", "-ffd"], 60_000);
	if (!clean.ok) return { ok: false, error: clean.stderr.trim() };

	const checkout = await gitInShadow(shadowDir, cwd, ["checkout-index", "-f", "-a"], 60_000);
	if (!checkout.ok) return { ok: false, error: checkout.stderr.trim() };
	return { ok: true };
}

/** List snapshot commits newest-first, with their labels. */
export async function listSnapshots(
	shadowDir: string,
	cwd: string,
	limit: number,
): Promise<Array<{ commit: string; label: string }>> {
	const log = await gitInShadow(shadowDir, cwd, [
		"log",
		`--max-count=${limit}`,
		"--format=%H%x00%s",
		"refs/heads/timeline",
	]);
	if (!log.ok) return [];
	return log.stdout
		.split("\n")
		.filter((line) => line.includes("\0"))
		.map((line) => {
			const [commit, label] = line.split("\0");
			return { commit: commit.trim(), label: label.trim() };
		});
}
