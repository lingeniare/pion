// Writes runtime diagnostics to stderr for the CLI and the non-interactive modes.
import chalk from "chalk";
import type { AgentSessionRuntimeDiagnostic } from "../core/agent-session-services.ts";
import { t } from "../i18n/ui.ts";

/** Print each diagnostic to stderr as `Error: ...` (red), `Warning: ...` (yellow) or a dim info line. */
export function writeDiagnosticsToStderr(diagnostics: readonly AgentSessionRuntimeDiagnostic[]): void {
	for (const diagnostic of diagnostics) {
		const color = diagnostic.type === "error" ? chalk.red : diagnostic.type === "warning" ? chalk.yellow : chalk.dim;
		const message =
			diagnostic.type === "error"
				? t("cli.error", "Error: {message}", { message: diagnostic.message })
				: diagnostic.type === "warning"
					? t("cli.warning", "Warning: {message}", { message: diagnostic.message })
					: diagnostic.message;
		console.error(color(message));
	}
}
