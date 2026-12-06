/**
 * CLI argument parsing and help display
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import chalk from "chalk";
import { APP_NAME, CONFIG_DIR_NAME, ENV_AGENT_DIR, ENV_SESSION_DIR } from "../config.ts";
import type { ExtensionFlag } from "../core/extensions/types.ts";
import { getToolListError, type TuiMode } from "../core/settings-manager.ts";
import { t } from "../i18n/ui.ts";

export type Mode = "text" | "json" | "rpc";

export interface Args {
	provider?: string;
	model?: string;
	apiKey?: string;
	systemPrompt?: string;
	appendSystemPrompt?: string[];
	thinking?: ThinkingLevel;
	continue?: boolean;
	resume?: boolean;
	help?: boolean;
	version?: boolean;
	mode?: Mode;
	name?: string;
	noSession?: boolean;
	session?: string;
	sessionId?: string;
	fork?: string;
	sessionDir?: string;
	models?: string[];
	tools?: string[];
	excludeTools?: string[];
	noTools?: boolean;
	noBuiltinTools?: boolean;
	extensions?: string[];
	noExtensions?: boolean;
	noMcp?: boolean;
	print?: boolean;
	export?: string;
	noSkills?: boolean;
	skills?: string[];
	promptTemplates?: string[];
	noPromptTemplates?: boolean;
	themes?: string[];
	useTheme?: string;
	noThemes?: boolean;
	noContextFiles?: boolean;
	listModels?: string | true;
	offline?: boolean;
	tuiMode?: TuiMode;
	verbose?: boolean;
	projectTrustOverride?: boolean;
	messages: string[];
	fileArgs: string[];
	/** Unknown flags (potentially extension flags) - map of flag name to value */
	unknownFlags: Map<string, boolean | string>;
	/**
	 * The restriction and resource flags (tools, extensions, skills, prompt templates, themes, system prompts,
	 * context files, project trust, scoped models) with their values, as typed and in order. pi repeats them in the
	 * command a terminal resumes it with (OSC 7577).
	 */
	resumeFlags: string[];
	diagnostics: Array<{ type: "warning" | "error"; message: string }>;
}

const VALID_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

export function isValidThinkingLevel(level: string): level is ThinkingLevel {
	return VALID_THINKING_LEVELS.includes(level as ThinkingLevel);
}

export function normalizeSessionName(value: string): string | undefined {
	const name = value.trim();
	return name.length > 0 ? name : undefined;
}

// Without these a resumed session would have other tools, resources or instructions than the one that ran, possibly
// more access. The other flags either live in the session (model, thinking level, name), pick the session, are
// cosmetic, or are secrets (--api-key) a terminal must not store.
const RESUME_FLAGS = new Set([
	"--tools",
	"-t",
	"--exclude-tools",
	"-xt",
	"--no-tools",
	"-nt",
	"--no-builtin-tools",
	"-nbt",
	"--extension",
	"-e",
	"--no-extensions",
	"-ne",
	"--no-mcp",
	"--skill",
	"--no-skills",
	"-ns",
	"--prompt-template",
	"--no-prompt-templates",
	"-np",
	"--theme",
	"--no-themes",
	"--no-context-files",
	"-nc",
	"--system-prompt",
	"--append-system-prompt",
	"--approve",
	"-a",
	"--no-approve",
	"-na",
	"--models",
]);

export function parseArgs(args: string[]): Args {
	const result: Args = {
		messages: [],
		fileArgs: [],
		unknownFlags: new Map(),
		resumeFlags: [],
		diagnostics: [],
	};

	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		const flagStart = i;

		if (arg === "--") {
			for (const positionalArg of args.slice(i + 1)) {
				if (positionalArg.startsWith("@")) {
					result.fileArgs.push(positionalArg.slice(1));
				} else {
					result.messages.push(positionalArg);
				}
			}
			break;
		} else if (arg === "--help" || arg === "-h") {
			result.help = true;
		} else if (arg === "--version" || arg === "-v") {
			result.version = true;
		} else if (arg === "--mode") {
			const mode = args[i + 1];
			if (mode === undefined || mode.startsWith("-")) {
				result.diagnostics.push({ type: "error", message: "--mode requires text, json, or rpc" });
				continue;
			}
			i++;
			if (mode !== "text" && mode !== "json" && mode !== "rpc") {
				result.diagnostics.push({
					type: "error",
					message: `Invalid mode "${mode}". Valid values: text, json, rpc`,
				});
				continue;
			}
			result.mode = mode;
		} else if (arg === "--continue" || arg === "-c") {
			result.continue = true;
		} else if (arg === "--resume" || arg === "-r") {
			result.resume = true;
		} else if (arg === "--provider" && i + 1 < args.length) {
			result.provider = args[++i];
		} else if (arg === "--model" && i + 1 < args.length) {
			result.model = args[++i];
		} else if (arg === "--api-key" && i + 1 < args.length) {
			result.apiKey = args[++i];
		} else if (arg === "--system-prompt" && i + 1 < args.length) {
			result.systemPrompt = args[++i];
		} else if (arg === "--append-system-prompt" && i + 1 < args.length) {
			result.appendSystemPrompt = result.appendSystemPrompt ?? [];
			result.appendSystemPrompt.push(args[++i]);
		} else if (arg === "--name" || arg === "-n") {
			if (i + 1 < args.length) {
				result.name = args[++i];
			} else {
				result.diagnostics.push({ type: "error", message: "--name requires a value" });
			}
		} else if (arg === "--no-session") {
			result.noSession = true;
		} else if (arg === "--session" && i + 1 < args.length) {
			result.session = args[++i];
		} else if (arg === "--session-id" && i + 1 < args.length) {
			result.sessionId = args[++i];
		} else if (arg === "--fork" && i + 1 < args.length) {
			result.fork = args[++i];
		} else if (arg === "--session-dir" && i + 1 < args.length) {
			result.sessionDir = args[++i];
		} else if (arg === "--models" && i + 1 < args.length) {
			result.models = args[++i]
				.split(",")
				.map((s) => s.trim())
				.filter((pattern) => pattern.length > 0);
		} else if (arg === "--no-tools" || arg === "-nt") {
			result.noTools = true;
		} else if (arg === "--no-builtin-tools" || arg === "-nbt") {
			result.noBuiltinTools = true;
		} else if ((arg === "--tools" || arg === "-t") && i + 1 < args.length) {
			const tools = args[++i]
				.split(",")
				.map((s) => s.trim())
				.filter((name) => name.length > 0);
			const error = getToolListError(tools);
			if (error) {
				result.diagnostics.push({ type: "error", message: `${arg}: ${error}` });
			} else {
				result.tools = tools;
			}
		} else if ((arg === "--exclude-tools" || arg === "-xt") && i + 1 < args.length) {
			result.excludeTools = args[++i]
				.split(",")
				.map((s) => s.trim())
				.filter((name) => name.length > 0);
		} else if (arg === "--thinking" && i + 1 < args.length) {
			const level = args[++i];
			if (isValidThinkingLevel(level)) {
				result.thinking = level;
			} else {
				result.diagnostics.push({
					type: "warning",
					message: `Invalid thinking level "${level}". Valid values: ${VALID_THINKING_LEVELS.join(", ")}`,
				});
			}
		} else if (arg === "--print" || arg === "-p") {
			result.print = true;
			const next = args[i + 1];
			if (next !== undefined && !next.startsWith("@") && (!next.startsWith("-") || next.startsWith("---"))) {
				result.messages.push(next);
				i++;
			}
		} else if (arg === "--export" && i + 1 < args.length) {
			result.export = args[++i];
		} else if ((arg === "--extension" || arg === "-e") && i + 1 < args.length) {
			result.extensions = result.extensions ?? [];
			result.extensions.push(args[++i]);
		} else if (arg === "--no-extensions" || arg === "-ne") {
			result.noExtensions = true;
		} else if (arg === "--no-mcp") {
			result.noMcp = true;
		} else if (arg === "--skill" && i + 1 < args.length) {
			result.skills = result.skills ?? [];
			result.skills.push(args[++i]);
		} else if (arg === "--prompt-template" && i + 1 < args.length) {
			result.promptTemplates = result.promptTemplates ?? [];
			result.promptTemplates.push(args[++i]);
		} else if (arg === "--theme" && i + 1 < args.length) {
			result.themes = result.themes ?? [];
			result.themes.push(args[++i]);
		} else if (arg === "--use-theme") {
			const themeName = args[i + 1];
			if (themeName === undefined || themeName.startsWith("-")) {
				result.diagnostics.push({ type: "error", message: "--use-theme requires a theme name" });
			} else {
				result.useTheme = themeName;
				i++;
			}
		} else if (arg === "--no-skills" || arg === "-ns") {
			result.noSkills = true;
		} else if (arg === "--no-prompt-templates" || arg === "-np") {
			result.noPromptTemplates = true;
		} else if (arg === "--no-themes") {
			result.noThemes = true;
		} else if (arg === "--no-context-files" || arg === "-nc") {
			result.noContextFiles = true;
		} else if (arg === "--list-models") {
			// Check if next arg is a search pattern (not a flag or file arg)
			if (i + 1 < args.length && !args[i + 1].startsWith("-") && !args[i + 1].startsWith("@")) {
				result.listModels = args[++i];
			} else {
				result.listModels = true;
			}
		} else if (arg === "--tui-mode") {
			const mode = args[i + 1];
			if (mode === "regular" || mode === "fullscreen") {
				result.tuiMode = mode;
				i++;
			} else if (mode === undefined || mode.startsWith("-")) {
				result.diagnostics.push({ type: "error", message: "--tui-mode requires regular or fullscreen" });
			} else {
				i++;
				result.diagnostics.push({
					type: "error",
					message: `Invalid TUI mode "${mode}". Valid values: regular, fullscreen`,
				});
			}
		} else if (arg === "--verbose") {
			result.verbose = true;
		} else if (arg === "--approve" || arg === "-a") {
			result.projectTrustOverride = true;
		} else if (arg === "--no-approve" || arg === "-na") {
			result.projectTrustOverride = false;
		} else if (arg === "--offline") {
			result.offline = true;
		} else if (arg.startsWith("@")) {
			result.fileArgs.push(arg.slice(1)); // Remove @ prefix
		} else if (arg.startsWith("--")) {
			const eqIndex = arg.indexOf("=");
			if (eqIndex !== -1) {
				result.unknownFlags.set(arg.slice(2, eqIndex), arg.slice(eqIndex + 1));
			} else {
				const flagName = arg.slice(2);
				const next = args[i + 1];
				if (next !== undefined && !next.startsWith("-") && !next.startsWith("@")) {
					result.unknownFlags.set(flagName, next);
					i++;
				} else {
					result.unknownFlags.set(flagName, true);
				}
			}
		} else if (arg.startsWith("-") && !arg.startsWith("--")) {
			result.diagnostics.push({ type: "error", message: `Unknown option: ${arg}` });
		} else if (!arg.startsWith("-")) {
			result.messages.push(arg);
		}

		// As typed, with the value the branch above consumed: a terminal compares the resume command with pi's
		// command line, so `-t read` must stay `-t read` and `./ext.ts` must stay relative (Rex does).
		if (RESUME_FLAGS.has(arg)) {
			result.resumeFlags.push(...args.slice(flagStart, i + 1));
		}
	}

	return result;
}

export function printHelp(extensionFlags?: ExtensionFlag[]): void {
	const extensionFlagsText =
		extensionFlags && extensionFlags.length > 0
			? `\n${chalk.bold(t("cli.help.extensionFlags", "Extension CLI Flags:"))}\n${extensionFlags
					.map((flag) => {
						const value = flag.type === "string" ? " <value>" : "";
						const description = flag.description ?? `Registered by ${flag.extensionPath}`;
						return `  --${flag.name}${value}`.padEnd(30) + description;
					})
					.join("\n")}\n`
			: "";
	console.log(`${chalk.bold(APP_NAME)} - ${t("cli.help.summary", "AI coding assistant with read, bash, edit, write tools")}

${chalk.bold(t("cli.help.usage", "Usage:"))}
  ${APP_NAME} [options] [--] [@files...] [messages...]

${chalk.bold(t("cli.help.commands", "Commands:"))}
  ${APP_NAME} install <source> [-l]     ${t("cli.help.install", "Install extension source and add to settings")}
  ${APP_NAME} remove <source> [-l]      ${t("cli.help.remove", "Remove extension source from settings")}
  ${APP_NAME} uninstall <source> [-l]   ${t("cli.help.uninstall", "Alias for remove")}
  ${APP_NAME} update [source|self|${APP_NAME}]   ${t("cli.help.update", "Update {app}, extensions, or model catalogs", { app: APP_NAME })}
  ${APP_NAME} list                      ${t("cli.help.list", "List installed extensions from settings")}
  ${APP_NAME} config [-l]               ${t("cli.help.config", "Open TUI to enable/disable package resources (Tab switches scope)")}
  ${APP_NAME} auth <command>            ${t("cli.help.auth", "Log in or out, print credentials, or check provider readiness")}
  ${APP_NAME} mcp <command>             ${t("cli.help.mcp", "Manage MCP servers")}
  ${APP_NAME} <command> --help          ${t("cli.help.commandHelp", "Show help for install/remove/uninstall/update/list/config/auth/mcp")}

${chalk.bold(t("cli.help.options", "Options:"))}
  --provider <name>              ${t("cli.help.provider", "Provider to search for --model (requires --model)")}
  --model <pattern>              ${t("cli.help.model", 'Model pattern or ID (supports "provider/id" and optional ":<thinking>")')}
  --api-key <key>                ${t("cli.help.apiKey", "API key (defaults to env vars)")}
  --system-prompt <text>         ${t("cli.help.prompt", "System prompt (default: coding assistant prompt)")}
  --append-system-prompt <text>  ${t("cli.help.appendPrompt", "Append text or file contents to the system prompt (can be used multiple times)")}
  --mode <mode>                  ${t("cli.help.mode", "Output mode: text (default), json, or rpc")}
  --print, -p                    ${t("cli.help.print", "Non-interactive mode: process prompt and exit")}
  --continue, -c                 ${t("cli.help.continue", "Continue the most recent session for the current directory")}
  --resume, -r                   ${t("cli.help.resume", "Pick a session to resume")}
  --session <path|id>            ${t("cli.help.session", "Open a session by file path or full/partial ID")}
  --session-id <id>              ${t("cli.help.sessionId", "Use the current directory's existing session with the ID, creating it otherwise")}
  --fork <path|id>               ${t("cli.help.fork", "Fork a session by file path or full/partial ID into the current directory")}
  --session-dir <dir>            ${t("cli.help.sessionDir", "Directory for session storage and lookup (overrides {env} and the sessionDir setting)", { env: ENV_SESSION_DIR })}
  --agent-dir <dir>              ${t("cli.help.agentDir", "Config directory for settings, auth, and resources (overrides {env})", { env: ENV_AGENT_DIR })}
  --no-session                   ${t("cli.help.noSession", "Don't save session (ephemeral)")}
  --name, -n <name>              ${t("cli.help.name", "Set session display name")}
  --models <patterns>            ${t("cli.help.models", "Comma-separated model patterns for Ctrl+P cycling")}
                                 ${t("cli.help.modelPatterns", "Supports globs (anthropic/*, *sonnet*) and fuzzy matching")}
  --no-tools, -nt                ${t("cli.help.noTools", "Disable all tools by default (built-in and extension)")}
  --no-builtin-tools, -nbt       ${t("cli.help.noBuiltin", "Disable built-in tools by default but keep extension/custom tools enabled")}
  --tools, -t <tools>            ${t("cli.help.toolsAllowed", "Comma-separated allowlist of tool names or patterns (*) to enable")}
                                 ${t("cli.help.toolsMcp", "Keeps MCP tools unless an entry starts with mcp__")}
                                 ${t("cli.help.toolsDelta", "Only +name/-name entries add to or remove from the defaults")}
  --exclude-tools, -xt <tools>   ${t("cli.help.exclude", "Comma-separated denylist of tool names or patterns (*) to disable")}
                                 ${t("cli.help.excludeMcp", "Applies to all tools, MCP tools included")}
  --thinking <level>             ${t("cli.help.thinking", "Set thinking level: off, minimal, low, medium, high, xhigh, max")}
  --extension, -e <path>         ${t("cli.help.extensions", "Load an extension file or builtin:<name> (can be used multiple times)")}
  --no-extensions, -ne           ${t("cli.help.noExtensions", "Disable extension discovery and built-in extensions (explicit -e paths still work)")}
  --no-mcp                       ${t("cli.help.noMcp", "Disable built-in MCP support: no servers connect and no MCP tools")}
  --skill <path>                 ${t("cli.help.skill", "Load a skill file or directory (can be used multiple times)")}
  --no-skills, -ns               ${t("cli.help.noSkills", "Disable skills discovery and loading")}
  --prompt-template <path>       ${t("cli.help.promptTemplate", "Load a prompt template file or directory (can be used multiple times)")}
  --no-prompt-templates, -np     ${t("cli.help.noTemplates", "Disable prompt template discovery and loading")}
  --theme <path>                 ${t("cli.help.theme", "Load a theme file or directory (can be used multiple times)")}
  --use-theme <name[/name]>      ${t("cli.help.useTheme", "Set the initial interactive theme for this run")}
  --no-themes                    ${t("cli.help.noThemes", "Disable theme discovery and loading")}
  --no-context-files, -nc        ${t("cli.help.noContext", "Disable AGENTS.md and CLAUDE.md discovery and loading")}
  --export <file> [output]       ${t("cli.help.export", "Export session file to HTML and exit")}
  --list-models [search]         ${t("cli.help.listModels", "List available models (with optional fuzzy search)")}
  --verbose                      ${t("cli.help.verbose", "Force verbose startup (overrides quietStartup setting)")}
  --tui-mode <mode>              ${t("cli.help.tuiMode", "TUI mode: fullscreen (default) or regular")}
  --approve, -a                  ${t("cli.help.approve", "Trust project-local files for this run")}
  --no-approve, -na              ${t("cli.help.noApprove", "Ignore project-local files for this run")}
  --offline                      ${t("cli.help.offline", "Disable startup network operations (same as PION_OFFLINE=1)")}
  --                             ${t("cli.help.endOptions", "End option parsing; treat remaining arguments as messages/files")}
  --help, -h                     ${t("cli.help.help", "Show this help")}
  --version, -v                  ${t("cli.help.version", "Show version number")}

${t("cli.help.moreFlags", "Extensions can register additional flags (e.g., --plan from plan-mode extension).")}${extensionFlagsText}

${chalk.bold(t("cli.help.examples", "Examples:"))}
  # ${t("cli.help.exApi", "Print a provider API key for an external client")}
  ${APP_NAME} auth print-api-key --provider openai

  # ${t("cli.help.exBearer", "Print an OAuth bearer token for an external client (refreshes if expired)")}
  ${APP_NAME} auth print-bearer-token --provider openai-codex

  # ${t("cli.help.exInteractive", "Interactive mode")}
  ${APP_NAME}

  # ${t("cli.help.exPrompt", "Interactive mode with initial prompt")}
  ${APP_NAME} "List all .ts files in src/"

  # ${t("cli.help.exFiles", "Include files in initial message")}
  ${APP_NAME} @prompt.md @image.png "What color is the sky?"

  # ${t("cli.help.exBatch", "Non-interactive mode (process and exit)")}
  ${APP_NAME} -p "List all .ts files in src/"

  # ${t("cli.help.exDash", "Prompt beginning with a dash")}
  ${APP_NAME} -p -- "- Summarize these points"

  # ${t("cli.help.exMultiple", "Multiple messages (interactive)")}
  ${APP_NAME} "Read package.json" "What dependencies do we have?"

  # ${t("cli.help.exContinue", "Continue previous session")}
  ${APP_NAME} --continue "What did we discuss?"

  # ${t("cli.help.exNamed", "Start a named session")}
  ${APP_NAME} --name "Refactor auth module"

  # ${t("cli.help.exModel", "Use different model")}
  ${APP_NAME} --provider openai --model gpt-4o-mini "Help me refactor this code"

  # ${t("cli.help.exPrefix", "Use model with provider prefix (no --provider needed)")}
  ${APP_NAME} --model openai/gpt-4o "Help me refactor this code"

  # ${t("cli.help.exShorthand", "Use model with thinking level shorthand")}
  ${APP_NAME} --model sonnet:high "Solve this complex problem"

  # ${t("cli.help.exCycling", "Limit model cycling to specific models")}
  ${APP_NAME} --models claude-sonnet,claude-haiku,gpt-4o

  # ${t("cli.help.exGlob", "Limit to a specific provider with glob pattern")}
  ${APP_NAME} --models "github-copilot/*"

  # ${t("cli.help.exFixed", "Cycle models with fixed thinking levels")}
  ${APP_NAME} --models sonnet:high,haiku:low

  # ${t("cli.help.exThinking", "Start with a specific thinking level")}
  ${APP_NAME} --thinking high "Solve this complex problem"

  # ${t("cli.help.exRead", "Read-only mode (no file modifications possible)")}
  ${APP_NAME} --tools read,grep,find,ls -p "Review the code in src/"

  # ${t("cli.help.exCodemode", "Add codemode to the default tools")}
  ${APP_NAME} --tools +codemode

  # ${t("cli.help.exMcp", "Codemode with only the tools of one MCP server")}
  ${APP_NAME} --tools read,bash,codemode,'mcp__radius__*'

  # ${t("cli.help.exExclude", "Disable one tool while keeping the rest available")}
  ${APP_NAME} --exclude-tools ask_question

  # ${t("cli.help.exExport", "Export a session file to HTML")}
  ${APP_NAME} --export ~/${CONFIG_DIR_NAME}/agent/sessions/--path--/session.jsonl
  ${APP_NAME} --export session.jsonl output.html

${chalk.bold(t("cli.help.environment", "Environment Variables:"))}
  ANTHROPIC_AUTH_TOKEN             - Anthropic bearer auth token
  ANTHROPIC_API_KEY                - Anthropic Claude API key
  ANTHROPIC_OAUTH_TOKEN            - Anthropic OAuth token (alternative to API key)
  ANT_LING_API_KEY                 - Ant Ling API key
  OPENAI_API_KEY                   - OpenAI GPT API key
  AZURE_OPENAI_API_KEY             - Azure OpenAI API key
  AZURE_OPENAI_BASE_URL            - Azure OpenAI/Cognitive Services base URL (e.g. https://{resource}.openai.azure.com)
  AZURE_OPENAI_RESOURCE_NAME       - Azure OpenAI resource name (alternative to base URL)
  AZURE_OPENAI_API_VERSION         - Azure OpenAI API version (default: v1)
  AZURE_OPENAI_DEPLOYMENT_NAME_MAP - Azure OpenAI model=deployment map (comma-separated)
  DEEPSEEK_API_KEY                 - DeepSeek API key
  NVIDIA_API_KEY                   - NVIDIA NIM API key
  GEMINI_API_KEY                   - Google Gemini API key
  GROQ_API_KEY                     - Groq API key
  CEREBRAS_API_KEY                 - Cerebras API key
  XAI_API_KEY                      - xAI Grok API key
  FIREWORKS_API_KEY                - Fireworks API key
  TOGETHER_API_KEY                 - Together AI API key
  BASETEN_API_KEY                  - Baseten API key
  OPENROUTER_API_KEY               - OpenRouter API key
  AI_GATEWAY_API_KEY               - Vercel AI Gateway API key
  ZAI_API_KEY                      - ZAI Coding Plan API key (Global)
  ZAI_CODING_CN_API_KEY            - ZAI Coding Plan API key (China)
  MISTRAL_API_KEY                  - Mistral API key
  MINIMAX_API_KEY                  - MiniMax API key
  MOONSHOT_API_KEY                 - Moonshot AI API key
  OPENCODE_API_KEY                 - OpenCode Zen/OpenCode Go API key
  KIMI_API_KEY                     - Kimi For Coding API key
  META_API_KEY                     - Meta Model API key
  CLOUDFLARE_API_KEY               - Cloudflare API token (Workers AI and AI Gateway)
  CLOUDFLARE_ACCOUNT_ID            - Cloudflare account id (required for both)
  CLOUDFLARE_GATEWAY_ID            - Cloudflare AI Gateway slug (required for AI Gateway)
  QWEN_TOKEN_PLAN_TEAM_API_KEY     - Qwen Token Plan Team API key (international region)
  QWEN_TOKEN_PLAN_TEAM_CN_API_KEY  - Qwen Token Plan Team API key (China region)
  QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY - Qwen Token Plan Individual API key (international region)
  QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY - Qwen Token Plan Individual API key (China region)
  XIAOMI_API_KEY                   - Xiaomi MiMo API key (api.xiaomimimo.com billing)
  XIAOMI_TOKEN_PLAN_CN_API_KEY     - Xiaomi MiMo Token Plan API key (China region)
  XIAOMI_TOKEN_PLAN_AMS_API_KEY    - Xiaomi MiMo Token Plan API key (Amsterdam region)
  XIAOMI_TOKEN_PLAN_SGP_API_KEY    - Xiaomi MiMo Token Plan API key (Singapore region)
  AWS_PROFILE                      - AWS profile for Amazon Bedrock
  AWS_ACCESS_KEY_ID                - AWS access key for Amazon Bedrock
  AWS_SECRET_ACCESS_KEY            - AWS secret key for Amazon Bedrock
  AWS_BEARER_TOKEN_BEDROCK         - Bedrock API key (bearer token)
  AWS_REGION                       - AWS region for Amazon Bedrock (e.g., us-east-1)
  ${ENV_AGENT_DIR.padEnd(32)} - Config directory (default: ~/${CONFIG_DIR_NAME}/agent, overridden by --agent-dir)
  ${ENV_SESSION_DIR.padEnd(32)} - Session storage directory (overridden by --session-dir)
  PION_PACKAGE_DIR                 - Override package directory (for Nix/Guix store paths)
  PION_OFFLINE                     - Disable startup network operations when set to 1/true/yes
  PION_SELF_UPDATE_COMMAND         - Command pion update runs to update pion itself ({packageName}, {version}, {installSpec})
  PION_TELEMETRY                   - Override provider attribution when set to 1/true/yes or 0/false/no
  PION_SHARE_VIEWER_URL            - Base URL for /share command (default: https://pi.dev/session/)

${chalk.bold(t("cli.help.tools", "Built-in Tool Names:"))}
  read       - ${t("cli.help.toolRead", "Read file contents")}
  bash       - ${t("cli.help.toolBash", "Execute bash commands")}
  powershell - ${t("cli.help.toolPwsh", "Execute PowerShell commands on Windows")}
  edit       - ${t("cli.help.toolEdit", "Edit files with find/replace")}
  write      - ${t("cli.help.toolWrite", "Write files (creates/overwrites)")}
  grep       - ${t("cli.help.toolGrep", "Search file contents (read-only, off by default)")}
  find       - ${t("cli.help.toolFind", "Find files by glob pattern (read-only, off by default)")}
  ls         - ${t("cli.help.toolLs", "List directory contents (read-only, off by default)")}
`);
}
