<p align="center">
  <a href="README.md">RU</a> | <b>EN</b>
</p>
<p align="center">
  <a href="https://vega.codes">
    <img alt="Pion + VEGA" src="cover.webp">
  </a>
</p>
<p align="center">
  <a href="https://github.com/lingeniare/pion/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/lingeniare/pion?style=flat-square&label=release" /></a>
  <a href="https://t.me/ingeniare"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-@ingeniare-2CA5E0?style=flat-square&logo=telegram&logoColor=white" /></a>
  <a href="https://vega.codes"><img alt="vega.codes" src="https://img.shields.io/badge/vega.codes-website-6E56CF?style=flat-square" /></a>
  <a href="https://api.vega.chat"><img alt="api.vega.chat" src="https://img.shields.io/badge/api.vega.chat-provider-0EA5E9?style=flat-square" /></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-22C55E?style=flat-square" /></a>
</p>

# Pion + VEGA

**Pion** is a fast, lightweight agent harness for the terminal: a layer around an AI model that gives it tools, context, and a working loop. It is a fork of [Pi](https://github.com/earendil-works/pi), adapted for developers in Russia.

The core idea is that the tool should adapt to your workflow, not the other way around. The core is intentionally small; extensions, skills, and packages add everything else.

In this document, **Pion** means the fork and the `pion` command; **Pi** means the upstream project and the compatible ecosystem.

## What the fork adds

- **Russian interface** — Russian is the default UI language and can be changed in `/settings`
- **VEGA access without a VPN** — requests go through `api.vega.chat`, directly reachable from Russia
- **Fast model setup** — one `sk-apivega-...` key unlocks the available VEGA catalog without manual provider configuration. Sign in via `/login` → "Sign in to VEGA API" or set `VEGA_API_KEY`
- **Web search, link reading, and image generation** — `web_search`, `web_fetch`, and `codemode` are enabled by default for VEGA; images are generated through `models.generateImages()`
- **No mandatory subscription, analytics, or tracking** — telemetry and analytics are off by default; model usage is billed according to the selected provider's rules
- **Pi compatibility** — extensions, skills, themes, prompt templates, and upstream providers remain available

## Installation

Installer (managed install with pinned dependencies and `pion update`):

```bash
curl -fsSL https://github.com/lingeniare/pion/releases/latest/download/install.sh | sh
```

```powershell
powershell -c "irm https://github.com/lingeniare/pion/releases/latest/download/install.ps1 | iex"
```

Or with a package manager via tarball URL (requires Node.js 22.19+):

```bash
npm install -g --ignore-scripts --allow-remote=all https://github.com/lingeniare/pion/releases/latest/download/pi-coding-agent-latest.tgz
# or: pnpm add -g / bun add -g — same URL
```

Releases and all install artifacts live on [GitHub Releases](https://github.com/lingeniare/pion/releases). To update, run `pion update` (managed installs) or rerun the installer. The distribution and publishing scheme is documented in [release-updates.md](release-updates.md).

From source, for development:

```bash
git clone https://github.com/lingeniare/pion.git
cd pion
npm install --ignore-scripts
npm run build
```

Run from source:

```bash
./pion-test.sh    # Linux / macOS
pion-test.bat     # Windows
```

## Quick start

Start Pion, sign in to VEGA, and pick a model:

```bash
pion
/login   # → Sign in to VEGA API → enter the code at api.vega.chat/device
/model   # → pick a vega/<id> model
```

You can also paste the key manually (`/login` → API key → `sk-apivega-...`) or set the `VEGA_API_KEY` environment variable.

## Key features

### Compact core

Pion keeps Pi's compact system-prompt approach: external measurements of Pi report roughly 491 tokens versus about 15,000 for Claude Code. The exact number depends on the version, install paths, and enabled tools, but the order of magnitude holds: more context remains available for your project instead of the agent's own instructions.

### Extensions instead of core bloat

The [Pi package catalog](https://pi.dev/packages) contains about 6,000 packages at the time of writing: extensions, skills, prompt templates, and themes. There are packages for messenger control, subagents, context compression, browsers, databases, and CI.

Install a package with:

```bash
pion install npm:<package>
```

The catalog shows commands as `pi install`; in Pion, use `pion install` — there is no `pi` alias.

The main mechanisms are [extensions](packages/coding-agent/docs/extensions.md), [skills](packages/coding-agent/docs/skills.md), [prompt templates](packages/coding-agent/docs/prompt-templates.md), and [themes](packages/coding-agent/docs/themes.md); they can be bundled as [packages](packages/coding-agent/docs/packages.md) and shared through npm or git.

Use Pion [interactively](packages/coding-agent/docs/usage.md), in [print/JSON mode](packages/coding-agent/docs/cli.md), over [RPC](packages/coding-agent/docs/rpc.md), or through the [TypeScript SDK](packages/coding-agent/docs/sdk.md).

If no existing package fits, ask Pion to write one. For example: "I want to control you through the MAX messenger." After reviewing the code, place the extension in `.pion/extensions/` or `~/.pion/agent/extensions/`, run `/reload`, and keep working — the agent can change its own configuration without a rebuild. Extensions run with your operating-system permissions, so review the code before installing one.

### Control while the agent is working

While Pion is running a task, you can keep sending messages:

- `Enter` — a steering message: it waits for the current response and its tool calls to finish, then adjusts the next step
- `Alt+Enter` — a follow-up message: it runs after the current task finishes
- `Alt+Up` — return queued messages to the editor
- `Escape` — stop the current task

Windows Terminal reserves `Alt+Enter` for fullscreen mode, so Pion uses `Ctrl+Q` there by default; see [terminal-setup.md](packages/coding-agent/docs/terminal-setup.md).

### MCP + codemode

`codemode` lets the model run JavaScript scripts that call MCP tools, search, filter, and combine data. Only the script's final output enters the model context, not every intermediate MCP response. This saves context and budget, especially when searching and processing large result sets. See [codemode.md](packages/coding-agent/docs/codemode.md) and [mcp.md](packages/coding-agent/docs/mcp.md).

## Who it is for

| Role | Typical tasks |
|---|---|
| Developer | Implement a feature from a description, understand unfamiliar code, refactor, write tests, find a regression in a diff, generate an HTML prototype, create a custom extension or skill |
| Tester | Reproduce a bug from logs, build an exploratory-testing checklist, generate regression tests, check a site you own for common vulnerabilities, prepare a report with reproduction steps |
| DevOps | Analyze an incident from logs, compare environment configurations, write or fix a Dockerfile and CI pipeline, review infrastructure code, automate routine work through the CLI, MCP, or RPC |

## Video use cases

Demo scenarios:

1. **Fast model setup** — installation, `/login`, device-code sign-in, model selection in `/model`, first prompt
2. **Security audit of your own site** — read pages with `web_fetch`, check headers, forms, dependencies, and common configuration mistakes, then produce a prioritized report
3. **HTML site generation** — from a text brief to page structure, styles, images, and local preview, followed by iterative changes through agent messages
4. **A custom extension** — ask for an integration with a messenger or service, review the generated code, reload resources with `/reload`, and use the new command

<p>
  <a href="packages/coding-agent/docs"><img alt="Pion docs" src="https://img.shields.io/badge/Pion-Documentation-1F2937?style=for-the-badge" /></a>
  <a href="https://vega.codes"><img alt="vega.codes" src="https://img.shields.io/badge/vega.codes-main_project-6E56CF?style=for-the-badge" /></a>
  <a href="https://api.vega.chat"><img alt="api.vega.chat" src="https://img.shields.io/badge/api.vega.chat-AI_provider-0EA5E9?style=for-the-badge" /></a>
</p>
<p>
  <a href="https://t.me/ingeniare"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-chat-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" /></a>
  <a href="mailto:mail@vega.chat"><img alt="Email" src="https://img.shields.io/badge/Email-mail%40vega.chat-DC2626?style=for-the-badge" /></a>
</p>

## Community

The project is open: issues and pull requests are welcome.

- Telegram: [@ingeniare](https://t.me/ingeniare) — questions, bugs, ideas
- Email: [mail@vega.chat](mailto:mail@vega.chat)
- Docs: [packages/coding-agent/docs](packages/coding-agent/docs) — plus the [upstream docs](https://github.com/earendil-works/pi/tree/main/docs)
- Phone control via messengers (Matrix/Telegram, optional, RU): [messengers.md](messengers.md)
- Upstream: [earendil-works/pi](https://github.com/earendil-works/pi) — the fork stays in sync with it

## Development

```bash
npm install --ignore-scripts  # install deps without lifecycle scripts
npm run build                 # build all packages
npm run check                 # lint, format, type check
./test.sh                     # tests (LLM tests skip without keys)
```

Contributor rules: [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md).

## License

MIT. A fork of [earendil-works/pi](https://github.com/earendil-works/pi).
