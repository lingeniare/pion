import { afterEach, describe, expect, it } from "vitest";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { getHtmlUiMessages, restoredQueuedMessages, setUiLocale, t } from "../src/i18n/ui.ts";

afterEach(() => setUiLocale("en"));

describe("UI localization", () => {
	it("uses the original English text for missing or stale translations", () => {
		setUiLocale("ru");
		expect(t("session.resumed", "Resumed session")).toBe("Сеанс возобновлён");
		expect(t("session.resumed", "Session reopened")).toBe("Session reopened");
		expect(t("session.newLabel", "New upstream label")).toBe("New upstream label");
	});

	it("interpolates values without changing URLs, paths, or dollar signs", () => {
		setUiLocale("ru");
		expect(t("cli.exported", "Exported to: {path}", { path: "$1/{path}.html" })).toBe(
			"Экспортировано в: $1/{path}.html",
		);
	});

	it("includes only offline viewer translations in the HTML catalog", () => {
		setUiLocale("ru");
		expect(getHtmlUiMessages()["html.title"]?.ru).toBe("Экспорт сеанса");
		expect(getHtmlUiMessages()["session.resumed"]).toBeUndefined();
		setUiLocale("en");
		expect(getHtmlUiMessages()).toEqual({});
	});

	it("uses the correct Russian forms for queue counts", () => {
		setUiLocale("ru");
		expect(restoredQueuedMessages(1)).toContain("1 сообщение");
		expect(restoredQueuedMessages(2)).toContain("2 сообщения");
		expect(restoredQueuedMessages(5)).toContain("5 сообщений");
		expect(restoredQueuedMessages(21)).toContain("21 сообщение");
		setUiLocale("en");
		expect(restoredQueuedMessages(21)).toBe("Restored 21 queued messages to editor");
	});

	it("resolves the language from global settings independently of overrides", () => {
		const settings = SettingsManager.inMemory();
		expect(settings.getLocale()).toBe("ru");
		settings.setLocale("en");
		settings.applyOverrides({ locale: "ru" });
		expect(settings.getLocale()).toBe("en");
	});
});
