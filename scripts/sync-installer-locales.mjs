import { readFileSync, writeFileSync } from "node:fs";

const folder = new URL("../install/", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL("ru.json", folder), "utf8"));
const quoteShell = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const asciiJson = JSON.stringify(catalog, null, 2).replace(/[^\x00-\x7f]/g, (character) => {
	return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
});
const installers = [
	{
		file: "install.sh",
		call: /installer_text '([^']+)'/g,
		lines: Object.entries(catalog).map(([en, ru]) => `    ${quoteShell(en)}) printf '%s' ${quoteShell(ru)} ;;`),
	},
	{
		file: "install.ps1",
		call: /Get-InstallerText '([^']+)'/g,
		// Windows PowerShell 5.1 can read an ASCII script without a byte-order mark.
		lines: ["$InstallerRussian = ConvertFrom-Json @'", asciiJson, "'@"],
	},
];

const used = new Set();
for (const { file, call, lines } of installers) {
	const path = new URL(file, folder);
	const source = readFileSync(path, "utf8");
	const newline = source.includes("\r\n") ? "\r\n" : "\n";
	const marker = /^([ \t]*# BEGIN GENERATED LOCALE)\r?\n[\s\S]*?^([ \t]*# END GENERATED LOCALE)$/m;
	if (!marker.test(source)) throw new Error(`Missing generated locale markers in ${file}`);
	for (const [, en] of source.matchAll(call)) {
		used.add(en);
		if (!Object.hasOwn(catalog, en)) {
			console.error(`${file}: missing Russian translation for ${en}`);
			process.exitCode = 1;
		}
	}
	const updated = source.replace(marker, (_, start, end) => [start, ...lines.join("\n").split("\n"), end].join(newline));
	if (updated !== source) {
		if (process.argv.includes("--write")) writeFileSync(path, updated);
		else {
			console.error(`${file}: run node scripts/sync-installer-locales.mjs --write`);
			process.exitCode = 1;
		}
	}
}
for (const en of Object.keys(catalog)) {
	if (!used.has(en)) {
		console.error(`install/ru.json: unused translation for ${en}`);
		process.exitCode = 1;
	}
}
