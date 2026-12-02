import { describe, expect, it } from "vitest";
import {
	allStepsComplete,
	extractDoneSteps,
	extractTodoItems,
	formatPlanDocument,
	isSafeCommand,
	markCompletedSteps,
	parseEditedPlan,
} from "../src/extensions/plan-mode/plan-utils.ts";

describe("isSafeCommand", () => {
	it("allows common read-only commands", () => {
		for (const cmd of [
			"ls -la",
			"cat README.md",
			"git status",
			"git log --oneline",
			"git diff HEAD~1",
			"rg foo src/",
			"find . -name '*.ts'",
			"npm list",
			"head -20 file.ts",
			"Get-ChildItem",
		]) {
			expect(isSafeCommand(cmd), cmd).toBe(true);
		}
	});

	it("blocks mutating commands", () => {
		for (const cmd of [
			"rm -rf node_modules",
			"cat foo.ts > bar.ts",
			"echo hi >> out.txt",
			"git commit -m x",
			"git push",
			"git checkout main",
			"npm install",
			"mkdir foo",
			"touch x",
			"sudo ls",
			"del foo.txt",
			"tee out.txt",
		]) {
			expect(isSafeCommand(cmd), cmd).toBe(false);
		}
	});

	it("blocks unknown commands (allowlist, not blocklist)", () => {
		expect(isSafeCommand("python script.py")).toBe(false);
		expect(isSafeCommand("./run.sh")).toBe(false);
	});
});

describe("extractTodoItems", () => {
	it("extracts numbered steps after the last Plan: header", () => {
		const message =
			"Some exploration notes.\n\nPlan:\n1. Read the config files\n2. Update the parser\n3. Add tests\n\nOther trailing text";
		const items = extractTodoItems(message);
		expect(items).toHaveLength(3);
		expect(items[0]).toEqual({ step: 1, text: "Read the config files", completed: false });
		expect(items[2].text).toBe("Add tests");
	});

	it("uses the last Plan: section when a draft precedes it", () => {
		const message =
			"Plan:\n1. Draft step that is long enough\n\nvisible text\n\nPlan:\n1. Final step that is long enough";
		const items = extractTodoItems(message);
		expect(items).toHaveLength(1);
		expect(items[0].text).toBe("Final step that is long enough");
	});

	it("returns empty without a Plan: header", () => {
		expect(extractTodoItems("1. no header here\n2. nothing")).toHaveLength(0);
	});

	it("strips markdown formatting from step text", () => {
		const items = extractTodoItems("Plan:\n1. **Update** the `parser` module now");
		expect(items[0]?.text).toBe("Update the parser module now");
	});

	it("capitalizes the first letter", () => {
		const items = extractTodoItems("Plan:\n1. read the files carefully");
		expect(items[0]?.text).toBe("Read the files carefully");
	});
});

describe("parseEditedPlan", () => {
	const previous = [
		{ step: 1, text: "Read files", completed: true },
		{ step: 2, text: "Write parser", completed: false },
	];

	it("parses an edited document into renumbered steps", () => {
		const items = parseEditedPlan("1. Write parser\n2. Deploy everything\n3. Read files", previous);
		expect(items).toHaveLength(3);
		expect(items[0]).toEqual({ step: 1, text: "Write parser", completed: false });
		expect(items[2]).toEqual({ step: 3, text: "Read files", completed: true });
	});

	it("preserves completion for unchanged step text", () => {
		const items = parseEditedPlan("1. Read files\n2. Write parser", previous);
		expect(items[0]?.completed).toBe(true);
		expect(items[1]?.completed).toBe(false);
	});

	it("drops non-numbered content", () => {
		expect(parseEditedPlan("no steps here", previous)).toHaveLength(0);
	});
});

describe("formatPlanDocument", () => {
	it("round-trips through parseEditedPlan", () => {
		const items = [
			{ step: 1, text: "Read files", completed: false },
			{ step: 2, text: "Write parser", completed: false },
		];
		const parsed = parseEditedPlan(formatPlanDocument(items), []);
		expect(parsed.map((p) => p.text)).toEqual(["Read files", "Write parser"]);
	});
});

describe("extractDoneSteps", () => {
	it("extracts canonical tags", () => {
		expect(extractDoneSteps("finished [DONE:1] and [DONE: 2]")).toEqual([1, 2]);
	});

	it("extracts prose forms", () => {
		expect(extractDoneSteps("Step 3 done. Step 4 is complete.")).toEqual([3, 4]);
	});

	it("does not match negations", () => {
		expect(extractDoneSteps("Step 9 is not done")).toEqual([]);
	});
});

describe("markCompletedSteps", () => {
	it("marks matching steps once", () => {
		const items = [
			{ step: 1, text: "a", completed: false },
			{ step: 2, text: "b", completed: false },
		];
		expect(markCompletedSteps("[DONE:1]", items)).toBe(1);
		expect(items[0].completed).toBe(true);
		expect(markCompletedSteps("[DONE:1]", items)).toBe(0);
	});
});

describe("allStepsComplete", () => {
	it("matches completion summaries", () => {
		expect(allStepsComplete("All steps are complete.")).toBe(true);
		expect(allStepsComplete("The plan is done")).toBe(true);
		expect(allStepsComplete("Step 1 finished")).toBe(false);
	});
});
