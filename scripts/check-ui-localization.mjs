import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { isCallExpression, isIdentifier, isPropertyAccessExpression, isStringLiteral } from "typescript/unstable/ast/is";
import { API } from "typescript/unstable/sync";

const root = resolve(import.meta.dirname, "..");
const src = join(root, "packages/coding-agent/src");
const catalogPath = join(src, "i18n/ru.json");
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const template = join(src, "core/export-html/template.html");
const browser = join(src, "core/export-html/template.js");
const usedKeys = new Set();
const failures = [];
const untranslated = [];

function checkEntry(key, en, location) {
	usedKeys.add(key);
	const entry = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
	if (!entry) {
		failures.push(`${location}: missing translation for ${key}`);
		return;
	}
	if (entry.en !== en) {
		failures.push(`${location}: English text changed for ${key}`);
	}
	if (typeof entry.ru !== "string" || !entry.ru.trim()) {
		failures.push(`${location}: empty Russian text for ${key}`);
		return;
	}
	const placeholders = (text) => new Set(text.match(/\{[A-Za-z][A-Za-z0-9]*\}/g) ?? []);
	const source = placeholders(en);
	const translation = placeholders(entry.ru);
	if (source.size !== translation.size || [...source].some((token) => !translation.has(token))) {
		failures.push(`${location}: placeholder mismatch for ${key}`);
	}
}

const files = readdirSync(src, { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts"))
	.map((entry) => join(entry.parentPath, entry.name));
files.push(browser);
const configPath = join(root, "tsconfig.check-ui-localization.json");
const config = JSON.stringify({
	compilerOptions: { noResolve: true, noLib: true, allowJs: true, types: [] },
	files,
});
const api = new API({
	cwd: root,
	fs: {
		fileExists: (file) => (resolve(file) === configPath ? true : undefined),
		readFile: (file) => (resolve(file) === configPath ? config : undefined),
	},
});
try {
	const program = api.updateSnapshot({ openProjects: [configPath] }).getProject(configPath).program;
	for (const file of files.sort()) {
		const source = program.getSourceFile(file);
		const filePath = relative(root, file);
		const isInteractive = filePath.endsWith("interactive-mode.ts");
		const isCli = filePath.endsWith("main.ts") || filePath.endsWith("package-manager-cli.ts");
		const locationOf = (node) => {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
			return `${filePath}:${line + 1}`;
		};
		function visit(node) {
			if (isCallExpression(node)) {
				const [first, second] = node.arguments;
				const expression = node.expression;
				const translator = file === browser ? "htmlText" : "t";
				if (
					isIdentifier(expression) && expression.text === translator &&
					first && isStringLiteral(first) && /^[a-z]+\./i.test(first.text)
				) {
					if (second && isStringLiteral(second)) checkEntry(first.text, second.text, locationOf(node));
					else failures.push(`${locationOf(node)}: English source for ${first.text} must be a string literal`);
				}
				if (
					first && isStringLiteral(first) && /[A-Za-z]{2} [A-Za-z]{2}/.test(first.text) &&
					isPropertyAccessExpression(expression) &&
					((isInteractive && ["showStatus", "showError", "showWarning"].includes(expression.name.text)) ||
						(isCli && isIdentifier(expression.expression) && expression.expression.text === "console"))
				) {
					untranslated.push(`${locationOf(node)}: ${first.text}`);
				}
			}
			node.forEachChild(visit);
		}
		visit(source);
	}
} finally {
	api.close();
}

const html = readFileSync(template, "utf8");
for (const match of html.matchAll(/data-i18n="([^"]+)"([^>]*)(?:>([^<]*))?/g)) {
	const [, key, attributes, text] = match;
	const attribute = attributes.match(/data-i18n-attribute="([a-z-]+)"/)?.[1];
	const en = attribute ? attributes.match(new RegExp(`\\s${attribute}="([^"]*)"`))?.[1] : text;
	const line = html.slice(0, match.index).split("\n").length;
	checkEntry(key, en ?? "", `${relative(root, template)}:${line}`);
}

for (const key of Object.keys(catalog)) {
	if (!usedKeys.has(key)) failures.push(`${relative(root, catalogPath)}: unused translation ${key}`);
}
for (const message of untranslated) console.warn(`Untranslated UI candidate: ${message}`);
for (const failure of failures) console.error(failure);
if (failures.length) process.exitCode = 1;
else console.log(`Checked ${usedKeys.size} UI translations.`);
