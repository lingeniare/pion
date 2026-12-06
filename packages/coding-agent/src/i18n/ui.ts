import russian from "./ru.json" with { type: "json" };

export type UiLocale = "ru" | "en";

const messages: Readonly<Record<string, { en: string; ru: string }>> = russian;
let locale: UiLocale = "en";

/** Sets the language of the CLI process before it presents any UI. */
export function setUiLocale(value: UiLocale): void {
	locale = value;
}

export function getUiLocale(): UiLocale {
	return locale;
}

/** Supplies the standalone HTML viewer with its own subset of the catalog. */
export function getHtmlUiMessages(): typeof messages {
	if (locale === "en") return {};
	return Object.fromEntries(Object.entries(messages).filter(([key]) => key.startsWith("html.")));
}

/** Translates a display string, falling back if its English source has changed. */
export function t(key: string, en: string, values?: Readonly<Record<string, string | number>>): string {
	const entry = locale === "ru" && Object.hasOwn(messages, key) ? messages[key] : undefined;
	const template = entry?.en === en ? entry.ru : en;
	return values
		? template.replace(/\{([A-Za-z][A-Za-z0-9]*)\}/g, (placeholder, name: string) => {
				return Object.hasOwn(values, name) ? String(values[name]) : placeholder;
			})
		: template;
}

const russianPlural = new Intl.PluralRules("ru");

/** Formats the undo-queue status while keeping the English fallback grammatical. */
export function restoredQueuedMessages(count: number): string {
	if (count === 1) return t("session.restoredSingle", "Restored {count} queued message to editor", { count });
	if (locale === "ru") {
		switch (russianPlural.select(count)) {
			case "one":
				return t("session.restoredOne", "Restored {count} queued messages to editor", { count });
			case "few":
				return t("session.restoredFew", "Restored {count} queued messages to editor", { count });
		}
	}
	return t("session.restoredMany", "Restored {count} queued messages to editor", { count });
}
