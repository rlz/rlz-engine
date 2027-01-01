# TODO

Future work, kept separate from current behavior. Add only agreed or clearly actionable items and update the list as work is completed.

- [x] Accept HTTP/2 `:authority` in same-origin checks, retaining host and protocol validation.

- [x] Improve development console formatting of Fastify errors serialized in the `err` field: render their stack traces across readable lines instead of displaying escaped newlines inside an object.

- [x] Reduce audit query blocking: index distinct event types and avoid a full sort for the default trace filter. Production latency still needs verification with the actual dataset.

- [x] Enable Oxlint's type-aware `typescript/no-deprecated` rule and update deprecated API usages found by it.

- [x] Подготовлен `rlz-engine@1.0.69`: `AdminApp` использует круглую иконку выхода, меньшие отступы основной области и всю доступную ширину контента. Публикация остаётся за пользователем.
- [x] Подготовлен `rlz-engine@1.0.70`: Certificate admin RPC принимает строку либо sync/async domain provider, вычисляя домен при запросе статуса. Публикация остаётся за пользователем.
- [x] Подготовлен `rlz-engine@1.0.71`: первая версия новой админ-навигации на React Router и улучшенный модуль аудит-логов. Публикация остаётся за пользователем.
- [x] Подготовлен `rlz-engine@1.0.72`: диалог выбора диапазона даты/времени вынесен в `DateTimeRangePicker`; audit-log и certificate RPC даты используют ISO datetime и Luxon `DateTime` в сгенерированных клиентах. Публикация остаётся за пользователем.
- [x] Подготовлен `rlz-engine@1.0.73`: улучшены фильтры, график и работа с JSON в журнале аудита, добавлен RPC для вариантов фильтров и обновлено системное логирование. Публикация остаётся за пользователем.
- [x] Опубликован `rlz-engine@1.0.74`: `@fastify/static` 11 больше не отдаёт скрытые файлы из `staticDir`; такие запросы получают SPA fallback.
- [x] Опубликован `rlz-engine@1.0.75`: снижена нагрузка запросов журнала аудита.
- [x] В `rlz-engine@1.0.68` RPC-клиент начал генерировать Luxon `DateTime<true>` для ISO date/datetime и `Duration` для duration; сгенерированные методы содержат явные преобразования полей по Zod-схеме, ISO time остаётся строкой.

- Replace the TypeScript 6 Compiler API compatibility package with TypeScript 7 when TypeScript 7 exposes a suitable API and `zod-to-ts` supports it.
- Add a reusable project scaffold and refresh utility for the canonical application setup, including managed Oxlint/Oxfmt settings that preserve unrelated project configuration.
- [x] Add JSON copy actions to the audit-log interface for one entry, all visible entries, or selected entries.
- [x] Provide a reusable standalone modal for displaying complete formatted JSON, opened when a user clicks a JSON cell in the audit-log table.
- [x] Extend the audit-log API to expose all available modules and entry types, then add convenient interface filters for modules and entry types without requiring manual text entry.
- [x] Add a timeline bar chart to the audit-log interface showing the number of matching entries and their distribution over time.
- [x] Refresh displayed audit entries immediately when filters change.
- Replace text-labeled audit controls with icon buttons.
- [x] Make the audit filter interface more compact by moving module and event type checkboxes into a responsive dialog.
- Allow the audit-log interface to use custom row renderers selected by module and entry type.
- Let users reorder and hide audit-log fields in the interface, and persist those display preferences in the browser.
- Keep the audit-log table header fixed while scrolling vertically.
- Make audit-log table columns resizable on mobile devices.
- Preserve relative date ranges selected in the audit-log interface and recalculate them when refreshing. Previous/next navigation should convert the range to absolute dates, stepping from the range currently displayed rather than from the time of the button click.
