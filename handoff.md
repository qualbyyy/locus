# HANDOFF: Locus 2.0 -> Next Model

- **Status**: Ready for continuation (рабочее дерево зелёное, без коммита)
- **Workspace**: `/home/qualbyy/Проекты/locus`
- **Branch**: `master` (uncommitted Locus 2.0 diff поверх `v1.1.0`; `git commit` / `git push` / `tag v2.0.0` НЕ делать без явного подтверждения пользователя; перед финальным коммитом удалить этот `handoff.md`)

## 1. Что уже сделано и проверено (PASS)
- Реализованы все 4 этапа Locus 2.0 (см. `agents.md` и `docs/roadmap-2.0.md`): полиграфия (`px/mm/cm`, вылеты, охранная зона, CMYK, печатный PDF с `TrimBox`/`BleedBox`/метками реза, автономный `PreflightModal`), типографика (`boxWidth`, `justify`, `textTransform`), модульные сетки, глобальные свотчи, Практикум (`.locus-task`, `TaskPanel`, `TaskBuilderModal`, ZIP-сдача), Классный режим + Portable в Rust (`src-tauri/src/lib.rs`), новый `StartModal`, `docs/pitch-guide.md`.
- Закрыты баги из аудита Opus 5.5:
  - Убраны тяжёлые тени (`shadow-xl`/`shadow-2xl`/`shadow-lg`/`shadow`) с меню/поповеров/модалок над `<canvas>`, убраны `animate-rise`/`animate-fade-in` с выпадающих меню `MenuBar.tsx:146,204` и `Toolbar.tsx:578`, добавлен `isolate` на контейнер `<canvas>` в `src/engine/PaperCanvas.tsx:209` (фикс артефактов теней в Tauri/WebKitGTK).
  - Добавлены лимиты ZIP (`MAX_TASK_ZIP_ENTRIES = 100`, `MAX_TASK_JSON_BYTES = 4 МБ`) и убран двойной `runPreflightCheck` в `src/education/taskEvaluator.ts`.
  - В `src/export/toAi.ts` добавлен `isInvisibleColor` и `Math.round` для процентных `rgb()` в CMYK.
- Добавлен **честный курсив (`Italic` / `BoldItalic`, без faux-italic)**:
  - 6 проверенных статических кириллических `.ttf` в `public/fonts/` (`Inter`, `Playfair Display`, `JetBrains Mono`), `@font-face` + `font-synthesis-style: none` в `src/index.css`.
  - `FontStyle` / `TextLayer.fontStyle`, `hasItalicFont`, `resolveEffectiveFontStyle`, `buildCanvasFontString` в `src/core/fonts.ts`, сохранение `style` в `.locus` (`src/export/projectFile.ts`), кнопка курсива в `src/ui/inspector/InspectorText.tsx`, проброс во все рендеры и экспорты (`sync.ts`, `textLayout.ts`, `textOnPath.ts`, `textOutlines.ts`, `InlineTextEditor.tsx`, `toSvg.ts`, `toAi.ts`, `paintTree.ts`, `toPsd.ts`).
- Исправлен баг React #185 (бесконечный ре-рендер): `useEditorStore((s) => s.scene.swatches) ?? []` в `src/ui/inspector/PaintEditor.tsx:142`.
- Версия поднята до `2.0.0` в `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`. Удалён временный `NOTES.md`.
- **Последняя верификация:**
  - `NODE_OPTIONS="--max-old-space-size=512" npx tsc --noEmit` — **PASS**
  - `NODE_OPTIONS="--max-old-space-size=512" npm test` — **PASS** (40 файлов, 235 тестов)
  - `NODE_OPTIONS="--max-old-space-size=512" npm run build` — **PASS**
  - `NODE_OPTIONS="--max-old-space-size=512" npm run test:e2e` — **PASS** (3/3)
  - `cargo check --manifest-path src-tauri/Cargo.toml -j 2` — **PASS**

## 2. Текущая открытая задача
После живой проверки в окне Tauri (`WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev`) пользователь сообщил:
> **«нет анимаций для новых функций»**

### Сделано (анимации 2.0)
- `src/index.css`: добавлен `locus-slide-left` + `.animate-slide-in-left` (уважает `prefers-reduced-motion` и `html[data-motion="off"]`).
- `TaskBuilderModal.tsx`: `animate-fade-in` на подложке, `animate-rise` на диалоге.
- `TaskPanel.tsx`: `animate-slide-in-left` на панели Практикума.
- `StartModal.tsx`: `animate-fade-in` на подложке и при переключении 4 вкладок (`key` + `animate-fade-in`).
- `PreflightModal.tsx`, `PrintExportModal.tsx`: `animate-fade-in` на подложке.
- `PaintEditor.tsx`: `animate-fade-in` на панели CMYK и на редакторе глобального свотча.
- `InspectorArtboard.tsx`: `animate-fade-in` на раскрытии модульной сетки.
- `tests/ui_features.test.ts`: версия больше не хардкодится (`packageJson.version`).

### Проверено
- `npx tsc --noEmit` — PASS; `npm test` — PASS (40 файлов, 235 тестов); `npm run build` — PASS; `npm run test:e2e` — PASS (3/3).
- Осталось: живая проверка в Tauri по желанию пользователя и (после явного подтверждения) удаление `handoff.md` + commit/push/tag `v2.0.0`.

### Где ещё анимаций нет (для справки)
- `src/tutorial/content.ts` не обновлялся под фичи 2.0 (уроки/подсветки Академии — только если пользователь это имел в виду).

## 3. Target Files
- `src/index.css`
- `src/ui/education/TaskBuilderModal.tsx`
- `src/ui/education/TaskPanel.tsx`
- `src/ui/StartModal.tsx`
- `src/ui/inspector/PaintEditor.tsx`
- `src/ui/inspector/InspectorArtboard.tsx`
- `src/ui/PreflightModal.tsx`
- `src/ui/PrintExportModal.tsx`
- (опционально, если речь об Академии) `src/tutorial/content.ts`, `src/tutorial/targets.ts`

## 4. Contract / Жёсткие инварианты
- **НЕ возвращать `shadow-xl`/`shadow-lg`/`shadow-2xl` и `transform`-анимации на выпадающие меню/поповеры поверх `<canvas>`** (`MenuBar.tsx`, `Toolbar.tsx`, `controls.tsx`, `InspectorEffects.tsx`), иначе в Tauri/WebKitGTK снова появятся мигающие прямоугольные артефакты теней.
- Все новые CSS-анимации должны уважать `html[data-motion="off"]` (уже глобально отключается в `src/index.css:227`, плюс использовать существующие `.animate-rise` / `.animate-fade-in` без тяжёлых теней/blur).
- Не ломать `data-tour="..."` селекторы Академии и E2E-селекторы (`e2e/smoke.spec.ts`).
- Ограничение ОЗУ (3.6 GiB RAM): запускать Node/Vitest/Vite строго с `NODE_OPTIONS="--max-old-space-size=512"`.

## 5. Next Discrete Step
1. Живая проверка анимаций в Tauri (`WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev`) — по желанию пользователя.
2. Если пользователь имел в виду не UI-анимации, а уроки Академии под 2.0 — отдельной задачей обновить `src/tutorial/content.ts` (новые шаги про вылеты, CMYK, свотчи, Практикум) и при необходимости `src/tutorial/targets.ts`.
3. После подтверждения — удалить `handoff.md`, сделать `git commit`, `git push` и тег `v2.0.0` **только после явного подтверждения**.

## 6. Verification Test Command
```bash
NODE_OPTIONS="--max-old-space-size=512" npx tsc --noEmit && NODE_OPTIONS="--max-old-space-size=512" npm test 2>&1 | tail -c 2500
```
Для проверки сборки и E2E:
```bash
NODE_OPTIONS="--max-old-space-size=512" npm run build 2>&1 | tail -c 1500 && NODE_OPTIONS="--max-old-space-size=512" npm run test:e2e 2>&1 | tail -c 2500
```
