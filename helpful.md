# Полезные команды проекта

Команды выполняются из корня репозитория, если не указано иначе. На Windows команды `sh` выполняются в Git Bash, команды `powershell` — в PowerShell.

## Требования и подготовка

- Node.js 22.19 или новее для основного репозитория.
- Node.js 26.3.1 или новее для `apps/p3` и `apps/p4`.
- Node.js 26.5.1 или новее для TUI из `apps/p2`.
- Rust нужен для daemon `packages/env` и тестов/запуска `apps/p3` из исходников.

Установка зависимостей:

```bash
npm install --ignore-scripts
```

Чистая установка по lockfile:

```bash
npm ci --ignore-scripts
```

Подтягивание данных моделей после мержа upstream или когда они отсутствуют:

```bash
npm run hydrate:model-data
```

Полная первичная подготовка для разработки:

```bash
npm install --ignore-scripts
npm run build
```

## Запуск pion

### Установка пользовательского CLI

Рекомендуемый installer для Linux/macOS:

```bash
curl -fsSL https://github.com/lingeniare/pion/releases/latest/download/install.sh | sh
```

Рекомендуемый installer для Windows PowerShell:

```powershell
powershell -c "irm https://github.com/lingeniare/pion/releases/latest/download/install.ps1 | iex"
```

Установка через пакетный менеджер по tarball-URL:

```bash
npm install -g --ignore-scripts --allow-remote=all https://github.com/lingeniare/pion/releases/latest/download/pi-coding-agent-latest.tgz
pnpm add -g https://github.com/lingeniare/pion/releases/latest/download/pi-coding-agent-latest.tgz
bun add -g https://github.com/lingeniare/pion/releases/latest/download/pi-coding-agent-latest.tgz
```

### Установленный CLI

Интерактивный режим:

```bash
pion
```

Справка и версия:

```bash
pion --help
pion --version
```

Одноразовый запрос с выводом в stdout:

```bash
pion --print "Summarize this repository"
```

Передать вывод другой команды в prompt:

```bash
git diff | pion --print "Review this change"
```

JSONL-поток событий:

```bash
pion --mode json "Inspect this repository" > events.jsonl
```

RPC-режим:

```bash
pion --mode rpc --no-session
```

Продолжение и выбор сессий:

```bash
pion --continue
pion --resume
pion --session <path-or-id>
pion --fork <path-or-id>
pion --no-session
```

Выбор модели и провайдера:

```bash
pion --list-models
pion --list-models vega
pion --model <model>
pion --provider <provider> --model <model>
pion --model <model>:high
pion --thinking medium
```

Настройка инструментов на один запуск:

```bash
pion --tools read,grep,find,ls --print "Review this project"
pion --tools +codemode
pion --tools -write
pion --no-tools
pion --no-builtin-tools
pion --exclude-tools 'mcp__*'
```

Загрузка или отключение ресурсов:

```bash
pion --extension ./review.ts
pion --no-extensions
pion --skill ./skill.md
pion --no-skills
pion --prompt-template ./template.md
pion --no-prompt-templates
pion --theme ./theme.json
pion --use-theme <name>
pion --no-context-files
```

System prompt и режим терминала:

```bash
pion --system-prompt ./instructions.md
pion --append-system-prompt ./extra-instructions.md
pion --tui-mode fullscreen
pion --tui-mode regular
pion --offline
```

Аутентификация без входа в интерактивную сессию:

```bash
pion auth login vega
pion auth login vega --api-key
pion auth login vega --no-browser
pion auth logout vega
pion auth check --provider vega
pion auth check --provider vega --json
```

Внутри интерактивного режима доступны команды:

```text
/login
/model
/settings
/new
/resume
/session
/hotkeys
/debug
```

Сервисные команды CLI:

```bash
pion list
pion install <source>
pion remove <source>
pion uninstall <source>
pion config
pion update
pion update --all
pion update --extensions
pion update --models
```

### Запуск из исходников без сборки

Linux, macOS, Git Bash:

```bash
./pion-test.sh
./pion-test.sh --help
./pion-test.sh --no-env
./pion-test.sh --print "Hello"
```

Windows, cmd:

```cmd
pion-test.bat
pion-test.bat --help
pion-test.bat --no-env
```

Windows, PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File pion-test.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File pion-test.ps1 --help
powershell -NoProfile -ExecutionPolicy Bypass -File pion-test.ps1 --no-env
```

`--no-env` очищает API-ключи провайдеров из окружения для проверки логина с нуля. Остальные аргументы передаются в CLI как есть.

### Запуск собранного CLI из `dist`

После `npm run build`:

```bash
node packages/coding-agent/dist/bundle/cli.js --help
node packages/coding-agent/dist/bundle/cli.js
node packages/coding-agent/dist/bundle/cli.js --print "Hello"
```

## Удаление pion из системы

### Штатный способ

Повторно запустите installer. Если `pion` уже установлен, installer покажет меню; нажмите `u` для удаления.

Linux/macOS:

```bash
curl -fsSL https://github.com/lingeniare/pion/releases/latest/download/install.sh | sh
```

Windows PowerShell:

```powershell
powershell -c "irm https://github.com/lingeniare/pion/releases/latest/download/install.ps1 | iex"
```

Installer удаляет managed-установку или npm-пакет, но не удаляет пользовательские данные, сессии, настройки и записи в `PATH`.

### Удаление установки через npm/pnpm/bun

Проверить, что пакет установлен глобально:

```bash
npm ls -g --depth=0 @earendil-works/pi-coding-agent
```

Удалить через npm:

```bash
npm uninstall -g @earendil-works/pi-coding-agent
```

Если глобальный каталог npm требует root на Linux/macOS:

```bash
sudo npm uninstall -g @earendil-works/pi-coding-agent
```

Удалить через pnpm или bun, если установка делалась ими:

```bash
pnpm remove -g @earendil-works/pi-coding-agent
bun remove -g @earendil-works/pi-coding-agent
```

### Ручное удаление managed-установки

Сначала посмотрите, откуда запускается команда:

```bash
command -v pion
```

Windows PowerShell:

```powershell
Get-Command pion
```

Пути ниже относятся к managed-установке по умолчанию. Если использовался `PION_CODING_AGENT_DIR`, замените `~/.pion/agent` или `%USERPROFILE%\.pion\agent` на этот каталог.

Linux/macOS:

```bash
rm -f ~/.pion/agent/bin/pion
rm -rf ~/.pion/agent/install
```

Если `command -v pion` показывает symlink в другом каталоге, например `~/.local/bin/pion`, удалите и его после проверки, что он указывает на `~/.pion/agent/bin/pion`:

```bash
ls -l "$(command -v pion)"
rm -f ~/.local/bin/pion
```

Windows PowerShell:

```powershell
Remove-Item "$env:USERPROFILE\.pion\agent\bin\pion", "$env:USERPROFILE\.pion\agent\bin\pion.cmd", "$env:USERPROFILE\.pion\agent\bin\pion.ps1", "$env:USERPROFILE\.pion\agent\bin\pion-launcher.js" -Force -ErrorAction SilentlyContinue
Remove-Item "$env:USERPROFILE\.pion\agent\install" -Recurse -Force
```

### Полное удаление пользовательских данных

Удаляет настройки, логины, ключи, сессии, managed-установку и другие данные pion. Команды необратимы.

Linux/macOS:

```bash
rm -rf ~/.pion
```

Windows PowerShell:

```powershell
Remove-Item "$env:USERPROFILE\.pion" -Recurse -Force
```

Если installer ставил отдельный Node.js для pion и он больше не нужен:

```bash
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/pion-node"
```

Windows PowerShell:

```powershell
Remove-Item "$env:LOCALAPPDATA\pion-node" -Recurse -Force
```

Если использовались experimental-приложения, их данные хранятся отдельно:

```bash
rm -rf ~/.pi/p2
rm -rf ~/.pi/p3
rm -rf ~/.pi/p4
```

Windows PowerShell для p2:

```powershell
Remove-Item "$env:USERPROFILE\.pi\p2" -Recurse -Force
```

Локальные каталоги `.pion` внутри проектов этими командами не удаляются; удалите их в каждом проекте отдельно, если они не нужны.

### Очистка PATH

Installer не откатывает изменения `PATH` при удалении.

На Linux/macOS найдите добавленные строки в shell-конфигах:

```bash
grep -n '# Pion\|\.pion/agent/bin\|pion-node' ~/.profile ~/.bashrc ~/.zshrc ~/.config/fish/config.fish 2>/dev/null
```

Удалите найденные строки вручную в соответствующем файле, затем перезапустите shell.

На Windows посмотрите пользовательский `PATH`:

```powershell
[Environment]::GetEnvironmentVariable('Path', 'User') -split ';'
```

Если там есть записи ниже, удалите их через «Переменные среды» Windows и откройте новый терминал:

```text
%USERPROFILE%\.pion\agent\bin
%LOCALAPPDATA%\pion-node\current
```

## Запуск приложений `apps/*`

### p2

Подготовка и запуск сервера:

```bash
npm install --ignore-scripts
npm run hydrate:model-data
cd apps/p2
npm start
```

Открыть `http://127.0.0.1:8788` и ввести sign-in token, который сервер печатает при старте.

Другой порт и каталог данных:

```bash
PORT=9000 P2_DATA_DIR=/path/to/data npm start
```

PowerShell:

```powershell
$env:PORT="9000"; $env:P2_DATA_DIR="C:\path\to\data"; npm start
```

Демо с fake provider:

```bash
P2_FAKE=1 npm start
```

PowerShell:

```powershell
$env:P2_FAKE="1"; npm start
```

Остальные команды p2 из `apps/p2`:

```bash
npm run dev
npm run reload
npm run owner-link -- http://127.0.0.1:8788
npm run migrate-data
npm run radius:login
npm run tui
npm run tui -- https://your-domain
npm run tui -- https://your-domain --owner-link 'https://your-domain/owner#<token>'
npm run tui -- --radius
```

### p3

p3 не запускается на Windows; нужны POSIX-система и Node.js 26.3.1+.

Запуск сервера из исходников:

```bash
cd apps/p3
npm run build:daemon
node --conditions=source --disable-warning=ExperimentalWarning src/bin.ts server --dir <path>
```

Команды установленного или собранного `p3`:

```bash
p3
p3 server
p3 status
p3 stop
p3 restart
p3 apply
p3 list
```

Локальный release из корня репозитория:

```bash
npm run release:p3:local -- --out /tmp/p3-release --force
/tmp/p3-release/p3
```

С benchmark-тестами release:

```bash
npm run release:p3:local -- --out /tmp/p3-release --force --bench
```

### p4

p4 не запускается на Windows; нужны POSIX-система и Node.js 26.3.1+.

Запуск сервера из исходников:

```bash
cd apps/p4
node --conditions=source --disable-warning=ExperimentalWarning src/bin.ts server --dir <path>
```

Команды установленного или собранного `p4`:

```bash
p4
p4 server
p4 status
p4 stop
p4 restart
p4 apply
p4 list
```

Локальный release из корня репозитория:

```bash
npm run release:p4:local -- --out /tmp/p4-release --force
/tmp/p4-release/p4
```

С benchmark-тестами release:

```bash
npm run release:p4:local -- --out /tmp/p4-release --force --bench
```

## Сборка

### Вся монорепа

```bash
npm run build
```

Сборка без обращения за свежими данными моделей:

```bash
npm run build:offline
```

Очистка собранных файлов всех workspace-пакетов:

```bash
npm run clean
```

Полная пересборка:

```bash
npm run clean
npm run build
```

### Native-компоненты TUI

Windows:

```bash
npm run build:native:win32
```

Linux:

```bash
npm run build:native:linux
```

macOS:

```bash
npm run build:native:darwin
```

### Отдельные пакеты

Общий вариант для большинства пакетов:

```bash
cd packages/<package>
npm run build
```

Пакеты с обычной сборкой `npm run build`:

```text
packages/agent
packages/ai
packages/chord
packages/codemode
packages/coding-agent
packages/durable
packages/env
packages/mcp
packages/schema
packages/telemetry
packages/tui
```

Сборка `pi-ai` без сетевой генерации моделей:

```bash
cd packages/ai
npm run build:offline
```

Генерация моделей и каталогов `pi-ai`:

```bash
npm run generate:models
npm run hydrate:model-data
npm run check:model-data
npm run generate:model-catalog
npm run diff:model-catalog
npm run update:model-catalog-pin
npm run check:model-catalog
npm run check:model-catalog-compat
```

Сборка coding-agent:

```bash
cd packages/coding-agent
npm run build
npm run build:unbundled
npm run copy-assets
```

Бинарная сборка coding-agent через Bun:

```bash
cd packages/coding-agent
npm run build:binary
```

Генерация схем и reference-документов coding-agent:

```bash
cd packages/coding-agent
npm run generate:schemas
npm run generate:references
```

Daemon `packages/env`:

```bash
cd packages/env
npm run build:daemon
```

Сборка release-артефактов p3 и p4:

```bash
cd apps/p3
npm run build

cd ../p4
npm run build
```

Daemon для p3:

```bash
cd apps/p3
npm run build:daemon
```

Упаковка npm-пакетов:

```bash
npm run pack:packages
```

## Проверки

Основная проверка репозитория: форматирование, линт, типы, зависимости, install-lock, browser smoke. Важно: `npm run check` вызывает biome с `--write` и может исправлять файлы автоматически.

```bash
npm run check
```

Отдельные проверки из корня:

```bash
npm run check:browser-smoke
npm run check:pinned-deps
npm run check:runtime-deps
npm run check:package-install
npm run check:released-changelogs
npm run check:install-lock:coding-agent
npm run check:ts-imports
npm run check:entry-graphs
```

Проверки приложений:

```bash
cd apps/p2 && npm run check
cd apps/p3 && npm run check
cd apps/p4 && npm run check
```

Форматирование приложений:

```bash
cd apps/p2 && npm run format
cd apps/p3 && npm run format
cd apps/p4 && npm run format
```

## Тесты

### Рекомендуемый общий прогон

```bash
./test.sh
```

`test.sh` запускает `npm test` в изолированном домашнем каталоге, без пользовательских API-ключей и локальной конфигурации. Нужен bash. LLM-тесты без ключей пропускаются.

Прямой корневой прогон без изоляции:

```bash
npm test
```

Тесты только для скриптов репозитория:

```bash
npm run test:scripts
```

MCP conformance:

```bash
npm run test:mcp-conformance
```

### Один тестовый файл vitest

Выполнять из корня нужного пакета, например `packages/ai` или `packages/coding-agent`:

```bash
cd packages/coding-agent
node "$(git rev-parse --show-toplevel)/node_modules/vitest/dist/cli.js" --run test/specific.test.ts
```

Для `packages/coding-agent/test/suite/` используется `test/suite/harness.ts` и faux provider; реальные provider API, ключи и платные токены не нужны.

### Тесты отдельных пакетов

```bash
cd packages/agent && npm test
cd packages/ai && npm test
cd packages/chord && npm test
cd packages/codemode && npm test
cd packages/coding-agent && npm test
cd packages/env && npm test
cd packages/mcp && npm test
cd packages/schema && npm test
cd packages/telemetry && npm test
```

`packages/durable`:

```bash
cd packages/durable
npm test
npm run test:store
npm run test:workers
```

`packages/tui` использует `node:test`, не vitest:

```bash
cd packages/tui
npm test
node --test test/specific.test.ts
```

### Тесты приложений

p2 находится вне корневых check/test и проверяется отдельно:

```bash
cd apps/p2
npm run check
npm test
```

Для browser-тестов p2 нужен `CHROMIUM_BIN`. Для TUI-тестов p2 нужен Node 26.

p3:

```bash
cd apps/p3
npm test
npm run test:release
```

`npm test` в p3 сначала запускает `npm run build:daemon`; нужен Rust и Node 26.3.1+.

p4:

```bash
cd apps/p4
npm test
npm run test:release
```

Для p4 нужен Node 26.3.1+.

### Evals

Evals могут обращаться к провайдерам и использовать credentials; не запускайте их случайно на платных ключах.

Из корня:

```bash
npm run eval
```

Из `packages/evals`:

```bash
cd packages/evals
npm test
npm run eval
npm run eval:host
npm run eval:audit
npm run eval:docs
```

## Benchmarks

`packages/schema`:

```bash
cd packages/schema
npm run bench
```

`packages/durable`:

```bash
cd packages/durable
npm run bench:storage
npm run bench:storage:memory
npm run bench:tool-output
npm run bench:nested-tools
npm run bench:nested-images
npm run bench:scheduler-fanout
npm run bench:scheduler-memory
npm run bench:document-cache
npm run bench:document-append
npm run bench:codemode
npm run bench:observer-heap
npm run bench:conversation-view
```

`apps/p4`:

```bash
cd apps/p4
npm run bench:compare
```

## Частые сценарии

Первый запуск после clone:

```bash
npm install --ignore-scripts
npm run build
./pion-test.sh --help
```

На Windows вместо последней команды:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File pion-test.ps1 --help
```

Проверка перед коммитом:

```bash
npm run check
./test.sh
```

После мержа upstream:

```bash
npm install --ignore-scripts
npm run hydrate:model-data
npm run build
```

Запуск p2 для разработки:

```bash
npm install --ignore-scripts
npm run hydrate:model-data
cd apps/p2
npm start
```
