import { join } from "node:path";
import { getDocsPath } from "../config.ts";
import { t } from "../i18n/ui.ts";

const UNKNOWN_PROVIDER = "unknown";

export function getProviderLoginHelp(): string {
	return [
		t("auth.loginHelp", "Use /login to log into a provider via OAuth or API key. See:"),
		`  ${join(getDocsPath(), "providers.md")}`,
		`  ${join(getDocsPath(), "models.md")}`,
	].join("\n");
}

export function formatNoModelsAvailableMessage(): string {
	return `${t("auth.noModels", "No models available.")} ${getProviderLoginHelp()}`;
}

export function formatNoModelSelectedMessage(): string {
	return [
		t("auth.noModelSelected", "No model selected."),
		getProviderLoginHelp(),
		t("auth.chooseModel", "Then use /model to select a model."),
	].join("\n\n");
}

export function formatNoApiKeyFoundMessage(provider: string): string {
	const missingKey =
		provider === UNKNOWN_PROVIDER
			? t("auth.modelKeyMissing", "No API key found for the selected model.")
			: t("auth.providerKeyMissing", "No API key found for {provider}.", { provider });
	return `${missingKey}\n\n${getProviderLoginHelp()}`;
}
