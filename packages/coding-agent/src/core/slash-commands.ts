import { APP_NAME } from "../config.ts";
import { t } from "../i18n/ui.ts";
import type { SourceInfo } from "./source-info.ts";

export type SlashCommandSource = "extension" | "prompt" | "skill";

export interface SlashCommandInfo {
	name: string;
	description?: string;
	source: SlashCommandSource;
	sourceInfo: SourceInfo;
}

export interface BuiltinSlashCommand {
	name: string;
	description: string;
	argumentHint?: string;
}

export function getBuiltinSlashCommands(): ReadonlyArray<BuiltinSlashCommand> {
	return [
		{ name: "settings", description: t("command.settings", "Open settings menu") },
		{
			name: "model",
			description: t("command.model", "Select model (opens selector UI)"),
			argumentHint: "<provider/model>",
		},
		{ name: "tree", description: t("command.tree", "Navigate session tree (switch branches)") },
		{ name: "thinking", description: t("command.thinking", "Set thinking level"), argumentHint: "<level>" },
		{ name: "scoped-models", description: t("command.scoped-models", "Enable/disable models for Ctrl+P cycling") },
		{
			name: "export",
			description: t("command.export", "Export session (HTML default, or specify path: .html/.jsonl)"),
		},
		{
			name: "import",
			description: t("command.import", "Import a JSONL session, preserving its ID and working directory"),
		},
		{ name: "share", description: t("command.share", "Share session via a Radius artifact or a GitHub gist") },
		{
			name: "bug",
			description: t("command.bug", "Report a bug to the Pi developers"),
			argumentHint: "<description>",
		},
		{ name: "copy", description: t("command.copy", "Copy last agent message to clipboard") },
		{ name: "name", description: t("command.name", "Set session display name") },
		{ name: "session", description: t("command.session", "Show session info and stats") },
		{ name: "changelog", description: t("command.changelog", "Show changelog entries") },
		{ name: "hotkeys", description: t("command.hotkeys", "Show all keyboard shortcuts") },
		{ name: "fork", description: t("command.fork", "Create a new fork from a previous user message") },
		{ name: "clone", description: t("command.clone", "Duplicate the current session at the current position") },
		{ name: "trust", description: t("command.trust", "Save project trust decision for future sessions") },
		{
			name: "login",
			description: t("command.login", "Configure provider authentication"),
			argumentHint: "<provider>",
		},
		{ name: "logout", description: t("command.logout", "Remove provider authentication") },
		{ name: "new", description: t("command.new", "Start a new session") },
		{ name: "compact", description: t("command.compact", "Manually compact the session context") },
		{ name: "resume", description: t("command.resume", "Resume another session") },
		{
			name: "reload",
			description: t("command.reload", "Reload keybindings, extensions, skills, prompts, themes, and context files"),
		},
		{ name: "quit", description: t("command.quit", "Quit {app}", { app: APP_NAME }) },
	];
}
