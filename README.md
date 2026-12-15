<p align="center">
  <b>RU</b> | <a href="README.en.md">EN</a>
</p>
<p align="center">
  <a href="https://vega.codes">
    <img alt="Pion + VEGA" src="cover.webp">
  </a>
</p>
<p align="center">
  <a href="https://github.com/lingeniare/pion/releases/latest"><img alt="Релиз" src="https://img.shields.io/github/v/release/lingeniare/pion?style=flat-square&label=release" /></a>
  <a href="https://t.me/ingeniare"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-@ingeniare-2CA5E0?style=flat-square&logo=telegram&logoColor=white" /></a>
  <a href="https://vega.codes"><img alt="vega.codes" src="https://img.shields.io/badge/vega.codes-%D1%81%D0%B0%D0%B9%D1%82-6E56CF?style=flat-square" /></a>
  <a href="https://api.vega.chat"><img alt="api.vega.chat" src="https://img.shields.io/badge/api.vega.chat-%D0%BF%D1%80%D0%BE%D0%B2%D0%B0%D0%B9%D0%B4%D0%B5%D1%80-0EA5E9?style=flat-square" /></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-22C55E?style=flat-square" /></a>
</p>

# Pion + VEGA

**Pion** — быстрый и лёгкий агент-харнесс для терминала: оболочка вокруг ИИ-модели, которая даёт ей инструменты, контекст и рабочий цикл. Это форк [Pi](https://github.com/earendil-works/pi), адаптированный для разработчиков из России.

Главная идея: не вы подстраиваетесь под инструмент, а инструмент подстраивается под ваш рабочий процесс. Ядро намеренно компактное, а недостающие возможности добавляются расширениями, навыками и пакетами.

В этом документе **Pion** — форк и команда `pion`; **Pi** — апстримный проект и совместимая экосистема.

## Что добавляет форк

- **Интерфейс на русском языке** — русская локаль включена по умолчанию и переключается в `/settings`
- **Работа через VEGA без VPN** — запросы идут через `api.vega.chat`, доступный из России напрямую
- **Быстрое подключение моделей** — один ключ `sk-apivega-...` открывает доступный каталог VEGA без ручной настройки провайдеров. Вход: `/login` → «Войти в API VEGA» или переменная окружения `VEGA_API_KEY`
- **Веб-поиск, чтение ссылок и генерация изображений** — для VEGA по умолчанию включены `web_search`, `web_fetch` и `codemode`; изображения генерируются через `models.generateImages()`
- **Без обязательной подписки, аналитики и трекинга** — телеметрия и аналитика выключены по умолчанию; использование моделей оплачивается по правилам выбранного провайдера
- **Совместимость с Pi** — расширения, навыки, темы, шаблоны и провайдеры апстрима сохранены

## Установка

Инсталлер (managed-установка с пином зависимостей и `pion update`):

```bash
curl -fsSL https://github.com/lingeniare/pion/releases/latest/download/install.sh | sh
```

```powershell
powershell -c "irm https://github.com/lingeniare/pion/releases/latest/download/install.ps1 | iex"
```

Либо через пакетный менеджер по tarball-URL (нужен Node.js 22.19+):

```bash
npm install -g --ignore-scripts --allow-remote=all https://github.com/lingeniare/pion/releases/latest/download/pi-coding-agent-latest.tgz
# или: pnpm add -g / bun add -g — тот же URL
```

Релизы и все файлы установки лежат в [GitHub Releases](https://github.com/lingeniare/pion/releases). Обновление — `pion update` (managed-установка) или повторный запуск инсталлера. Схема раздачи и публикации релизов описана в [release-updates.md](release-updates.md).

Из исходников для разработки:

```bash
git clone https://github.com/lingeniare/pion.git
cd pion
npm install --ignore-scripts
npm run build
```

Запуск из исходников:

```bash
./pion-test.sh    # Linux / macOS
pion-test.bat     # Windows
```

## Быстрый старт

Запустите Pion, войдите в VEGA и выберите модель:

```bash
pion
/login   # → Войти в API VEGA → введите код на api.vega.chat/device
/model   # → выберите модель vega/<id>
```

Ключ можно вставить вручную (`/login` → API key → `sk-apivega-...`) или задать переменную окружения `VEGA_API_KEY`.

## Ключевые особенности

### Компактное ядро

Pion сохраняет компактный подход Pi к системному промпту: во внешних замерах для Pi получали примерно 491 токен против порядка 15 000 у Claude Code. Точное число зависит от версии, путей установки и включённых инструментов, но порядок разницы сохраняется: больше контекста остаётся под ваш проект, а не под инструкции самого агента.

### Расширения вместо раздувания ядра

В [каталоге пакетов Pi](https://pi.dev/packages) на момент написания около 6 000 пакетов: расширения, навыки, шаблоны и темы. Есть пакеты для управления через мессенджеры, суб-агентов, сжатия контекста, работы с браузером, базами данных и CI.

Установка пакета:

```bash
pion install npm:<package>
```

В каталоге команды показаны как `pi install`; в Pion используйте `pion install` — алиаса `pi` нет.

Основные механизмы: [расширения](packages/coding-agent/docs/extensions.md), [навыки](packages/coding-agent/docs/skills.md), [шаблоны промптов](packages/coding-agent/docs/prompt-templates.md) и [темы](packages/coding-agent/docs/themes.md); их можно собирать в [пакеты](packages/coding-agent/docs/packages.md) и распространять через npm или git.

Pion можно использовать [интерактивно](packages/coding-agent/docs/usage.md), в [print/JSON-режиме](packages/coding-agent/docs/cli.md), по [RPC](packages/coding-agent/docs/rpc.md) или через [TypeScript SDK](packages/coding-agent/docs/sdk.md).

Если готового расширения нет, попросите Pion написать его. Например: «хочу командовать тобой через мессенджер MAX». После проверки кода положите расширение в `.pion/extensions/` или `~/.pion/agent/extensions/`, выполните `/reload` и продолжайте работать — агент может менять собственную конфигурацию без пересборки. Помните, что расширения выполняются с правами вашего пользователя: перед установкой читайте код.

### Управление агентом во время работы

Пока Pion выполняет задачу, можно отправлять сообщения:

- `Enter` — направляющее сообщение: оно ждёт завершения текущего ответа и вызванных им инструментов, затем корректирует следующий шаг
- `Alt+Enter` — догоняющее сообщение: выполняется после завершения текущей задачи
- `Alt+Up` — вернуть сообщения из очереди в редактор
- `Escape` — остановить текущую задачу

В Windows Terminal `Alt+Enter` по умолчанию занят полноэкранным режимом, поэтому там используется `Ctrl+Q`; см. [terminal-setup.md](packages/coding-agent/docs/terminal-setup.md).

### MCP + codemode

`codemode` позволяет модели запускать JavaScript-скрипты, которые вызывают MCP-инструменты, ищут, фильтруют и объединяют данные. В контекст модели попадает только итоговый результат скрипта, а не каждый промежуточный ответ MCP. Это экономит контекст и бюджет, особенно при поиске и обработке больших выборок. Подробнее: [codemode.md](packages/coding-agent/docs/codemode.md) и [mcp.md](packages/coding-agent/docs/mcp.md).

## Для кого

| Роль | Типовые задачи |
|---|---|
| Разработчик | Реализовать фичу по описанию, разобрать чужой код, сделать рефакторинг, написать тесты, найти регрессию в diff, сгенерировать HTML-прототип, создать собственное расширение или навык |
| Тестировщик | Воспроизвести баг по логам, составить чек-лист исследовательского тестирования, сгенерировать регрессионные тесты, проверить типовые уязвимости собственного сайта, подготовить отчёт с шагами воспроизведения |
| DevOps | Разобрать инцидент по логам, сравнить конфигурации окружений, написать или исправить Dockerfile и CI-пайплайн, проверить инфраструктурный код, автоматизировать рутину через CLI, MCP или RPC |

## Видео-кейсы

Сюжеты для демонстрации:

1. **Быстрое подключение модели** — установка, `/login`, вход по коду, выбор модели в `/model`, первый запрос
2. **Аудит безопасности собственного сайта** — чтение страниц через `web_fetch`, проверка заголовков, форм, зависимостей и типовых ошибок конфигурации, итоговый отчёт с приоритетами
3. **Генерация HTML-сайта** — от текстового брифа до структуры страницы, стилей, изображений и локального предпросмотра; затем итеративные правки сообщениями агенту
4. **Расширение под себя** — запросить интеграцию с нужным мессенджером или сервисом, проверить созданный код, перезагрузить ресурсы через `/reload` и использовать новую команду

### Forks and the Google AI Ultra plan sign-in

pion's Google AI Ultra plan sign-in uses a Google OAuth client that Google approved for pion only (`PI_GOOGLE_AI_ULTRA_CLIENT` in [`packages/coding-agent/src/core/client-identity.ts`](packages/coding-agent/src/core/client-identity.ts)). Forks and other apps built on pion's packages must register their own Google OAuth client and replace pion's. `@earendil-works/pi-ai` ships no client; see "OAuth Providers" in [`packages/ai/README.md`](packages/ai/README.md#oauth-providers).

<p>
  <a href="packages/coding-agent/docs"><img alt="Документация" src="https://img.shields.io/badge/Pion-%D0%94%D0%BE%D0%BA%D1%83%D0%BC%D0%B5%D0%BD%D1%82%D0%B0%D1%86%D0%B8%D1%8F-1F2937?style=for-the-badge" /></a>
  <a href="https://vega.codes"><img alt="vega.codes" src="https://img.shields.io/badge/vega.codes-%D0%BE%D1%81%D0%BD%D0%BE%D0%B2%D0%BD%D0%BE%D0%B9_%D0%BF%D1%80%D0%BE%D0%B5%D0%BA%D1%82-6E56CF?style=for-the-badge" /></a>
  <a href="https://api.vega.chat"><img alt="api.vega.chat" src="https://img.shields.io/badge/api.vega.chat-%D0%98%D0%98_%D0%BF%D1%80%D0%BE%D0%B2%D0%B0%D0%B9%D0%B4%D0%B5%D1%80-0EA5E9?style=for-the-badge" /></a>
</p>
<p>
  <a href="https://t.me/ingeniare"><img alt="Telegram" src="https://img.shields.io/badge/Telegram-%D1%87%D0%B0%D1%82-2CA5E0?style=for-the-badge&logo=telegram&logoColor=white" /></a>
  <a href="mailto:mail@vega.chat"><img alt="Email" src="https://img.shields.io/badge/Email-mail%40vega.chat-DC2626?style=for-the-badge" /></a>
</p>

## Сообщество

Проект открытый: issues и pull requests приветствуются.

- Telegram: [@ingeniare](https://t.me/ingeniare) — вопросы, баги, идеи
- Email: [mail@vega.chat](mailto:mail@vega.chat)
- Документация: [packages/coding-agent/docs](packages/coding-agent/docs) — плюс [документы апстрима](https://github.com/earendil-works/pi/tree/main/docs)
- Управление с телефона (Matrix/Telegram, опционально): [messengers.md](messengers.md)
- Апстрим: [earendil-works/pi](https://github.com/earendil-works/pi) — форк регулярно синхронизируется с ним

## Разработка

```bash
npm install --ignore-scripts  # зависимости без lifecycle-скриптов
npm run build                 # собрать все пакеты
npm run check                 # линт, формат, типы
./test.sh                     # тесты (LLM-тесты пропускаются без ключей)
```

Правила для контрибьюторов — в [CONTRIBUTING.md](CONTRIBUTING.md) и [AGENTS.md](AGENTS.md).

## Лицензия

MIT. Форк [earendil-works/pi](https://github.com/earendil-works/pi).
