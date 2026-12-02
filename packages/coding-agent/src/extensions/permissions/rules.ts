/**
 * Pure rule-matching logic for the permissions extension. Settings files are a
 * trust boundary: everything here validates and compiles defensively, invalid
 * entries are dropped with errors collected for the caller to surface.
 */

export type PermissionEffect = "allow" | "ask" | "deny";

export interface PermissionRule {
	effect: PermissionEffect;
	/** Tool names this rule applies to; "*" matches every tool. */
	tools: string[];
	/** Compiled from the settings regex string; undefined matches every subject. */
	match?: RegExp;
	/** The original pattern string, kept for display and session-memory keys. */
	matchSource?: string;
	/** Where the rule came from, for display: a settings rule index or "built-in". */
	origin: string;
}

export interface PermissionsConfig {
	enabled: boolean;
	/** Effect when no rule matches. `ask` is the strict paranoid mode. */
	defaultPolicy: PermissionEffect;
	/** What `ask` resolves to when there is no UI to ask (print mode, automation). */
	unattendedAsk: "allow" | "deny";
	rules: PermissionRule[];
}

export interface PermissionsConfigParseResult {
	config: PermissionsConfig;
	errors: string[];
}

/** The text a rule's `match` regex is tested against for one tool call. */
export function toolCallSubject(toolName: string, input: Record<string, unknown>): string {
	switch (toolName) {
		case "bash":
		case "powershell":
			return typeof input.command === "string" ? input.command : "";
		case "read":
		case "write":
		case "edit":
		case "ls":
		case "find":
			return typeof input.path === "string" ? input.path : "";
		case "grep":
			return typeof input.pattern === "string" ? input.pattern : "";
		default:
			// Custom tools: match against the wire form of the input. This is a pattern
			// match surface, not a comparison key, so serialization cost is fine —
			// it only happens for tools without a named subject.
			try {
				return JSON.stringify(input) ?? "";
			} catch {
				return "";
			}
	}
}

/** First matching rule wins; undefined means the default policy applies. */
export function matchRule(rules: PermissionRule[], toolName: string, subject: string): PermissionRule | undefined {
	for (const rule of rules) {
		if (!rule.tools.includes("*") && !rule.tools.includes(toolName)) continue;
		if (rule.match && !rule.match.test(subject)) continue;
		return rule;
	}
	return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRule(value: unknown, index: number): { rule?: PermissionRule; error?: string } {
	const origin = `rule ${index + 1}`;
	if (!isRecord(value)) return { error: `${origin}: not an object` };

	const effect = value.effect;
	if (effect !== "allow" && effect !== "ask" && effect !== "deny") {
		return { error: `${origin}: effect must be "allow", "ask" or "deny"` };
	}

	const tool = value.tool;
	const tools = Array.isArray(tool) ? tool : typeof tool === "string" ? [tool] : [];
	if (tools.length === 0 || tools.some((t) => typeof t !== "string")) {
		return { error: `${origin}: tool must be a string or an array of strings` };
	}

	let match: RegExp | undefined;
	let matchSource: string | undefined;
	if (value.match !== undefined) {
		if (typeof value.match !== "string") return { error: `${origin}: match must be a regex string` };
		try {
			match = new RegExp(value.match, "i");
			matchSource = value.match;
		} catch {
			return { error: `${origin}: invalid regex "${value.match}"` };
		}
	}

	return { rule: { effect, tools: tools as string[], match, matchSource, origin } };
}

/**
 * Irreversible high-blast-radius operations the extension asks about when the
 * user has configured no rules of their own. Kept short on purpose: pion users
 * chose a no-approvals tool, so the defaults must almost never fire.
 */
export const DEFAULT_RULES: PermissionRule[] = [
	{
		effect: "ask",
		tools: ["bash", "powershell"],
		// rm with combined recursive+force flags whose target is a rooty path
		// (/ ~ . .. * and their trailing-slash forms). Targets like node_modules
		// or /tmp/x do not fire: the target must end the dangerous-path shape.
		match: /\brm\s+(?:-[a-z]+\s+)*-[a-z]*(?:r[a-z]*f|f[a-z]*r)[a-z]*\s+(?:--\s+)?(?:\/|~|\.\.?|\*)(?=\/|\s|$)/i,
		matchSource: "rm -rf targeting /, ~, . or *",
		origin: "built-in",
	},
	{
		effect: "ask",
		tools: ["bash", "powershell"],
		match: /\bgit\s+push\b[^|;&]*\s--force(?:-with-lease)?\b/i,
		matchSource: "git push --force",
		origin: "built-in",
	},
	{
		effect: "ask",
		tools: ["bash", "powershell"],
		match: /\bgit\s+reset\s+--hard\b/i,
		matchSource: "git reset --hard",
		origin: "built-in",
	},
	{
		effect: "ask",
		tools: ["bash", "powershell"],
		match: /\b(dd\s+.*of=\/dev|mkfs|fdisk|format\s+[a-z]:|shutdown|reboot)\b/i,
		matchSource: "disk/system destructive operations",
		origin: "built-in",
	},
];

/**
 * Parse the `permissions` key of effective settings. Unknown or invalid content
 * never throws: bad entries are dropped and reported. When the key is absent,
 * the default policy is allow with the built-in high-blast-radius ask rules.
 */
export function parsePermissionsConfig(settingsKey: unknown): PermissionsConfigParseResult {
	const errors: string[] = [];
	const base: PermissionsConfig = {
		enabled: true,
		defaultPolicy: "allow",
		unattendedAsk: "allow",
		rules: [...DEFAULT_RULES],
	};

	if (settingsKey === undefined) return { config: base, errors };
	if (!isRecord(settingsKey)) {
		return { config: base, errors: ["permissions: settings value must be an object"] };
	}

	if (settingsKey.enabled !== undefined) {
		if (typeof settingsKey.enabled === "boolean") base.enabled = settingsKey.enabled;
		else errors.push("permissions.enabled: must be a boolean");
	}

	if (settingsKey.defaultPolicy !== undefined) {
		const policy = settingsKey.defaultPolicy;
		if (policy === "allow" || policy === "deny" || policy === "ask") base.defaultPolicy = policy;
		else errors.push('permissions.defaultPolicy: must be "allow", "ask" or "deny"');
	}

	if (settingsKey.unattendedAsk !== undefined) {
		const unattended = settingsKey.unattendedAsk;
		if (unattended === "allow" || unattended === "deny") base.unattendedAsk = unattended;
		else errors.push('permissions.unattendedAsk: must be "allow" or "deny"');
	}

	if (settingsKey.rules !== undefined) {
		if (!Array.isArray(settingsKey.rules)) {
			errors.push("permissions.rules: must be an array");
		} else {
			// User rules replace the built-ins entirely: a user writing rules is
			// declaring their own policy surface.
			base.rules = [];
			settingsKey.rules.forEach((value, index) => {
				const parsed = parseRule(value, index);
				if (parsed.rule) base.rules.push(parsed.rule);
				if (parsed.error) errors.push(`permissions.${parsed.error}`);
			});
		}
	}

	return { config: base, errors };
}
