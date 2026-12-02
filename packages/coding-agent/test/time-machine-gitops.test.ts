import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
	captureSnapshot,
	ensureShadowRepo,
	gitAvailable,
	listSnapshots,
	restoreSnapshot,
} from "../src/extensions/time-machine/gitops.ts";

const base = join(tmpdir(), `pion-tm-test-${Date.now()}`);
const cwd = join(base, "project");
const shadowBase = join(base, "shadows");

function writeFile(relative: string, content: string): void {
	writeFileSync(join(cwd, relative), content);
}

async function hasGit(): Promise<boolean> {
	return gitAvailable();
}

describe("time-machine gitops", async () => {
	if (!(await hasGit())) {
		it.skip("git binary not available", () => {});
		return;
	}

	mkdirSync(cwd, { recursive: true });
	writeFile("a.txt", "one");

	afterAll(() => {
		rmSync(base, { recursive: true, force: true });
	});

	it("captures and restores worktree state including file deletion and re-creation", async () => {
		const shadow = await ensureShadowRepo(shadowBase, cwd);
		expect(shadow).toBeDefined();
		if (!shadow) throw new Error("no shadow repo");

		// Snapshot 1: a.txt = one
		const c1 = await captureSnapshot(shadow, cwd, "first");
		expect(c1).toBeTruthy();

		// Mutate: modify a.txt, add b.txt, node_modules noise is ignored.
		writeFile("a.txt", "two");
		writeFile("b.txt", "new file");
		mkdirSync(join(cwd, "node_modules", "dep"), { recursive: true });
		writeFile("node_modules/dep/index.js", "x");

		// Snapshot 2
		const c2 = await captureSnapshot(shadow, cwd, "second");
		expect(c2).toBeTruthy();
		expect(c2).not.toBe(c1);

		// Rewind to snapshot 1: a.txt reverts, b.txt disappears, node_modules survives.
		if (!c1) throw new Error("no c1");
		const restored = await restoreSnapshot(shadow, cwd, c1);
		expect(restored).toEqual({ ok: true });
		expect(readFileSync(join(cwd, "a.txt"), "utf-8")).toBe("one");
		expect(existsSync(join(cwd, "b.txt"))).toBe(false);
		expect(existsSync(join(cwd, "node_modules", "dep", "index.js"))).toBe(true);

		// Forward to snapshot 2: the new state returns.
		if (!c2) throw new Error("no c2");
		const forward = await restoreSnapshot(shadow, cwd, c2);
		expect(forward).toEqual({ ok: true });
		expect(readFileSync(join(cwd, "a.txt"), "utf-8")).toBe("two");
		expect(readFileSync(join(cwd, "b.txt"), "utf-8")).toBe("new file");
	});

	it("restores files deleted after the snapshot", async () => {
		const shadow = await ensureShadowRepo(shadowBase, cwd);
		if (!shadow) throw new Error("no shadow repo");

		const before = await captureSnapshot(shadow, cwd, "before delete");
		rmSync(join(cwd, "a.txt"));
		expect(existsSync(join(cwd, "a.txt"))).toBe(false);

		if (!before) throw new Error("no snapshot");
		const restored = await restoreSnapshot(shadow, cwd, before);
		expect(restored).toEqual({ ok: true });
		expect(readFileSync(join(cwd, "a.txt"), "utf-8")).toBe("two");
	});

	it("lists snapshots newest-first", async () => {
		const shadow = await ensureShadowRepo(shadowBase, cwd);
		if (!shadow) throw new Error("no shadow repo");
		const snaps = await listSnapshots(shadow, cwd, 10);
		expect(snaps.length).toBeGreaterThanOrEqual(3);
		expect(snaps[0].label).toBe("before delete");
	});

	it("does not touch the project's own git repo", async () => {
		// A project that is itself a git repo keeps its own state untouched.
		const gitProject = join(base, "gitproject");
		mkdirSync(gitProject, { recursive: true });
		execFileSync("git", ["init"], { cwd: gitProject });
		writeFileSync(join(gitProject, "tracked.txt"), "v1");
		execFileSync("git", ["add", "-A"], { cwd: gitProject });
		execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", "commit", "-m", "init"], { cwd: gitProject });

		const shadow = await ensureShadowRepo(shadowBase, gitProject);
		if (!shadow) throw new Error("no shadow repo");
		await captureSnapshot(shadow, gitProject, "snap");

		const status = execFileSync("git", ["status", "--porcelain"], { cwd: gitProject }).toString();
		expect(status.trim()).toBe("");
		const log = execFileSync("git", ["log", "--oneline"], { cwd: gitProject }).toString();
		expect(log.trim().split("\n")).toHaveLength(1);
	});
});
