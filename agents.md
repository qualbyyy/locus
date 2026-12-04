# Locus — Руководство по архитектуре для агентов

Локальный десктопный векторный редактор (`Tauri v2` + `React 19` + `TypeScript` + `Paper.js` + `Tailwind CSS v4` + `Zustand`/`zundo`). Все проекты, шрифты и ассеты хранятся локально.

## 1. Команды и ограничения среды (3.6 GiB RAM)

- Всегда запускать Node/Vitest/Vite с лимитом памяти: `NODE_OPTIONS="--max-old-space-size=512"`.
- Rust/Tauri: `cargo check -j 2` / `cargo build -j 2`.
- Wayland (при чёрном WebView): `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev` (в релизном бинарнике выставляется автоматически).
- Проверка кода:
  - `npx tsc --noEmit` — типы TypeScript;
  - `npm test` — unit-тесты + реальный Canvas 2D рендер (`@napi-rs/canvas`, Vitest `vmThreads`);
  - `npm run build` — `tsc --noEmit && vite build`;
  - `npm run test:e2e` — Playwright E2E (требует собранный `dist/`).
- `git commit` и `git push` не делать без явного запроса пользователя. Секреты/ключи ИИ — только в `settings.json`, никогда в `.locus` или репозитории.

## 2. Интерфейс, темы и горячие клавиши

- **Стиль:** чистые поверхности без тяжёлых теней, декоративных градиентов и `backdrop-filter`/blur. 4 встроенные темы в `src/core/themes.ts` (`paper`, `studio`, `graphite`, `midnight`) на CSS-токенах из `src/index.css`. Минимальный размер окна `1024 × 680`.
- **Шрифты:** 6 встроенных семейств со статическими `.ttf` и поддержкой кириллицы в `public/fonts/`: `Regular 400` + `Bold 700` для всех (`Inter`, `Manrope`, `Golos Text`, `Playfair Display`, `JetBrains Mono`, `Unbounded`) и честные `Italic 400` + `BoldItalic 700` для `Inter`, `Playfair Display`, `JetBrains Mono` (для остальных семейств курсив не имитируется) + пользовательские шрифты в проекте.
  - Ограничение: для `pdf-lib` / `fontkit` и перевода в кривые нужны статические `.ttf`/`.otf` (не variable-шрифты).
- **Правило хоткеев:** однобуквенные клавиши и `Space`/`Delete`/`Backspace` игнорируются в `INPUT`, `TEXTAREA`, `SELECT` и `isContentEditable`. Настраиваемые шорткаты — в `src/core/shortcuts.ts`.
- **Ключевые сочетания:**
  - Инструменты: `V` (выделение), `A` (узлы), `P` (перо), `N` (карандаш), `B` (умная фигура), `M` (конструктор фигур), `C` (нож/ножницы), `T` (текст), `E` (пипетка), `I` (изображение).
  - Правка: `Ctrl+Z` (Undo), `Ctrl+Shift+Z` (Redo), `Ctrl+G` / `Ctrl+Shift+G` (группа), `Ctrl+8` / `Ctrl+Shift+8` (составной контур), `Ctrl+Shift+O` (текст в кривые), `Ctrl+Alt+C` / `Ctrl+Alt+V` (стиль), `Ctrl+Shift+C` (Copy as SVG).
  - Вид и сервисы: `Ctrl+Y` — **строго Outline/Wireframe Mode** (НЕ Redo), `Ctrl+R` (линейки), `Ctrl+'` (сетка), `Ctrl+0` (Fit Artboard), `Ctrl+K` (ИИ-ассистент), `F1` (Академия), `Ctrl+,` (Настройки).
- **Академия (`src/tutorial/`):** элементы интерфейса помечены `data-tour="..."` (реестр в `src/tutorial/targets.ts`) — не удалять и не ломать селекторы при правках UI.

## 3. Система координат и математика (`src/core/math.ts`)

1. `(0, 0)` — левый верхний угол артборда, `+X` вправо, `+Y` вниз, внутренние единицы — px артборда.
2. Матрица слоя: `M = T(x, y) · R(rotation°) · S(scaleX, scaleY)` (поворот по часовой в экранных координатах).
3. Опорные точки: `PathLayer` — центр локального bbox; `ImageLayer` — центр картинки (`±w/2, ±h/2`); `TextLayer` — верхняя точка блока с учётом `align`; `GroupLayer` — локальная система координат для `children`.
4. Метрика строк текста: `baselineY(i) = fontSize * 0.85 + i * fontSize * lineHeight` (`lineHeight = 1.2` по умолчанию).
5. Нормализация без «прыжка»: при правке узлов смещение локального центра `c_local` переносится в `layer.x/y` через мировую матрицу, `handleIn`/`handleOut` хранятся относительно `anchor`.

## 4. Критические архитектурные инварианты

1. **SSOT и команды:** Zustand (`src/core/store.ts`) хранит сериализуемую `Scene`; Paper.js отвечает только за рендер, `hitTest` и интерактивные жесты. Любые изменения сцены (UI, инструменты, ИИ) — только через команды в `src/core/commands/` (фасад `src/core/commands.ts`). Прямая мутация стора запрещена.
2. **История и 60 FPS:** во время drag изменения идут в Paper.js без `setState`, коммит — в `onMouseUp`. `zundo` хранит только `{ scene }` (`partialize`). Групповые операции и серии tool calls ИИ оборачиваются во вложенные `pauseHistory()`/`resumeHistory()` или `runCommandBatch()` = ровно 1 шаг Undo. Защита от гонок при смене документа — `documentSessionId`.
3. **AssetRegistry (`src/core/assets.ts`):** бинарники картинок (`Map<assetId, AssetEntry>`) живут вне Zustand и Undo. `URL.revokeObjectURL` при удалении слоя запрещён (нужен Undo); очистка — только в `clearAssets()` при смене документа. Загрузка `.locus` транзакционная (`prepareAssetFromBytes` → `commitLoadedAssets`).
4. **Платформа (`src/platform/io.ts`):** весь HTTP идёт через `@tauri-apps/plugin-http`, файлы/диалоги/настройки/drag&drop — через `io.ts` с проверкой `isTauri()` и браузерным/тестовым фолбэком, чтобы `npm test` и `npm run dev` в браузере не падали.
5. **Paper.js под React 19 StrictMode:** локальный `new paper.PaperScope()`, импорт строго `paper/dist/paper-core`, обязательный `scope.project.remove()` в cleanup. Три слоя: `artboardLayer`, `sceneLayer`, `overlayLayer` (overlay масштабируется на `1/zoom` и не попадает в экспорт/hitTest). `applyMatrix = false`, `pivot = (0, 0)`. Для headless-булевых операций — `new scope.Project(undefined as unknown as HTMLCanvasElement)`, для `evenodd` — `compound.reorient(false, true)`.
6. **Clipping Mask и ссылки:** `target.clipMaskId = mask.id`, `mask.isClipMask = true`; циклы, самомаскирование и кросс-скоуп маски запрещены. Любые операции клонирования/удаления/группировки должны прогоняться через `reconcileLayerRefs` / `cloneLayersWithRemappedRefs` (`src/core/layerTree.ts`).
7. **Drag & Drop:** в Tauri используется нативный `onDragDropEvent` (HTML5 `onDrop` перехватывается); PNG/JPEG/WebP → `ImageLayer`, `.svg` → редактируемые слои, `.locus` → открыть проект (через `guardUnsaved`).

## 5. Структура проекта

```text
src/
├── main.tsx, App.tsx, index.css
├── app/                # useAutosaveGuard, useFileHandlers, useGlobalShortcuts, useMenuModel
├── platform/io.ts      # Tauri/Browser адаптер: http, fs, dialog, drag&drop, settings
├── core/
│   ├── types.ts, math.ts, paint.ts, units.ts, colorCmyk.ts, preflight.ts, runtimePolicy.ts,
│   ├── artboards.ts, layerTree.ts, assets.ts, fonts.ts, store.ts, settings.ts,
│   ├── themes.ts, shortcuts.ts, typography.ts, clipboard.ts
│   └── commands/       # helpers, document, layerSelection, layerCrud, layerHierarchy,
│                       # layerTransform, vectorNodes, vectorBoolean, vectorPathOps, text
├── engine/
│   ├── PaperCanvas.tsx, sync.ts, hitTest.ts, liveDraftSync.ts, booleans.ts,
│   ├── geometry.ts, geometryBounds.ts, snapping.ts, textLayout.ts, textOnPath.ts, textOutlines.ts
│   ├── canvas/         # InlineTextEditor, usePaperRig, useCanvasViewport, useCanvasPointerRouter
│   ├── effects/        # warp, distort, effects3d, index
│   ├── overlay/        # shared, gridAndGuidesOverlay, gradientOverlay, textPathOverlay,
│   │                   # selectionOverlay, toolDraftsOverlay
│   └── tools/          # select(+select/*), node, pen, pencil, blob, shapeBuilder, knife, text, eyedropper
├── education/          # taskTypes, taskEvaluator, taskStore, builtinTasks, demoScenes
├── export/             # projectFile, importSvg(+svg/*), toSvg, toAi, toPsd,
│                       # rasterize(+raster/*), selectionScene, pathData
├── ai/                 # executor, context, preflight (реэкспорт), palette, taskStore, statusWords
│   ├── providers/      # http, openai, anthropic, gemini, ollama
│   └── tools/          # validation, documentTools, createTools, layerTools, transformTools, vectorTools
├── tutorial/           # content, targets, progress, search, store
└── ui/                 # TopBar, Toolbar, MenuBar, LayersPanel, CanvasRulers, CommandBar,
                        # StartModal, RasterExportModal, PrintExportModal, PreflightModal,
                        # UnsavedChangesModal, ContextMenu,
                        # inspector/*, settings/*, tutorial/*, education/*
src-tauri/
├── tauri.conf.json, Cargo.toml, capabilities/default.json
└── src/{main,lib}.rs   # плагины http/fs/dialog/opener + take_launch_file
```

## 6. Модель данных и форматы

- **Слои (`src/core/types.ts`):** `PathLayer` (`subpaths`, `fillRule`, `fill: Paint | null`, `stroke`, `isClipMask`), `TextLayer` (`fontSize`, `fontFamily`, `fontWeight`, `fontStyle`, `lineHeight`, `letterSpacing`, `align`, `pathId`/text-on-path), `ImageLayer` (`assetId`, `width`, `height`), `GroupLayer` (`children: Layer[]`). Общие: `x, y, rotation, scaleX, scaleY, opacity, blendMode, clipMaskId, effects`.
- **Сцена:** `Scene` (`version: 1`, `width`, `height`, `dpi`, `background`, `artboards?: Artboard[]`, `guides?: Guide[]`, `layers: Layer[]`). `Paint = string | GradientPaint`.
- **Форматы:**
  - `.locus` (`projectFile.ts`): ZIP (`scene.json` + `assets/*` + пользовательские шрифты), защита от path traversal и лимиты ZIP.
  - Импорт `.svg` (`importSvg.ts` + `svg/*`): инлайнинг CSS, нормализация цветов, контуры/маски/текст/растр в редактируемые слои.
  - Экспорт `.svg` (`toSvg.ts`), `.ai` векторный PDF (`toAi.ts` на `pdf-lib` + `fontkit`), многослойный `.psd` (`toPsd.ts` на `ag-psd`), растр `.png`/`.jpg` (`rasterize.ts` + `RasterExportModal.tsx`).
- **ИИ-слой (`src/ai/`):** BYOK (OpenAI-compatible, Anthropic, Gemini, Ollama), 31 инструмент в `src/ai/tools/` (`report_plan` первый), `AbortController`, валидация аргументов, 1 шаг Undo. При добавлении нового инструмента обновлять `src/ai/tools/` и тесты в `tests/ai.test.ts`.

## 7. Обновление Locus 2.0 (реализовано в рабочем дереве, готовится к релизу)

Цель 2.0 — полноценный редактор под внедрение в компьютерные классы колледжа (Windows без прав админа, офлайн, опционально без ИИ) и питч директору. Все 4 этапа из [docs/roadmap-2.0.md](docs/roadmap-2.0.md) реализованы в текущем рабочем дереве поверх `v1.1.0` и проходят ревью перед коммитом.

**Зафиксированные архитектурные решения (не пересматривать без причины):**
- **Обратная совместимость `.locus` v1:** все новые поля в `Scene`/`Artboard`/`TextLayer` опциональны с безопасными дефолтами.
- **Понятный русский UX:** рядом с полиграфическими терминами (вылеты, охранная зона, CMYK, кривые, Preflight) — короткие человеческие подсказки в 1 строку.
- **Честный CMYK:** вектор и текст в печатном PDF пишутся нативными `DeviceCMYK`-операторами `pdf-lib` (включая чистый чёрный `0/0/0/100`), а про растровые `ImageLayer` и градиенты (остаются в `DeviceRGB`) явно предупреждают окно экспорта и Preflight.
- **Честный курсив (без faux-italic):** `fontStyle: 'italic'` поддерживается для семейств с реальными italic `.ttf` (`Inter`, `Playfair Display`, `JetBrains Mono` и загруженные в проект курсивные шрифты). Для семейств без italic-файла (`Manrope`, `Golos Text`, `Unbounded`) курсив в UI недоступен и не синтезируется наклонной имитацией (`font-synthesis-style: none`).
- **Глобальные свотчи без ломки `Paint`:** хранятся в `scene.swatches?: ColorSwatch[]` (уникальный HEX + опциональный CMYK); изменение глобального свотча пакетно заменяет HEX по всей сцене за 1 шаг Undo.
- **Portable и «Классный режим» через Rust (`src-tauri/src/lib.rs`):** чтение `classroom.json` / `--classroom` и запись в `portableDataDir` (`./locus-data`) выполняются в Rust с авто-откатом в `%APPDATA%`, если папка программы read-only. Без бутафорского PIN: в классе работает `classroom.json`, в Настройках — тумблер «Скрыть ИИ» для показа на питче.
- **UI без переписывания с нуля:** точечная полировка существующих 4 тем (`themes.ts`) и переработка `StartModal` без ломки `data-tour` Академии и E2E.

**Реализованные вехи 2.0:**
1. **Этап 1 — Полиграфия, Prepress и автономный Preflight:** единицы `px`/`mm`/`cm` (`src/core/units.ts`), вылеты (`bleedMm`) и охранная зона (`safeMarginMm`) на холсте и в линейках, пресеты визитки/евробуклета/A5/A3, `src/core/colorCmyk.ts` + `HEX/CMYK` в `PaintEditor`, печатный PDF (`TrimBox`/`BleedBox`, метки реза, `DeviceCMYK`, `outlineText`, `PrintExportModal.tsx`), автономный `src/core/preflight.ts` (DPI растра, вылеты, охранная зона, составной чёрный) + `PreflightModal.tsx`.
2. **Этап 2 — Типографика, сетки и глобальные свотчи:** текстовые фреймы (`boxWidth` с переносом слов), `justify`, `textTransform` (`src/engine/textLayout.ts`), модульные сетки/колонки `Artboard.layoutGrid` со снаппингом, глобальные свотчи `scene.swatches` и выравнивание по артборду в `InspectorMultiSelect`.
3. **Этап 3 — Практикум (`.locus-task`), Классный режим и Portable:** формат заданий `src/education/{taskTypes,taskEvaluator,taskStore,builtinTasks}.ts`, `TaskPanel.tsx`, `TaskBuilderModal.tsx`, сдача работы в ZIP (`исходник + PDF + PNG + report.html`), Rust-команды `get_runtime_policy` / portable-хранилища в `lib.rs`, упаковка `Locus-Portable-win64.zip` в `.github/workflows/release.yml`.
4. **Этап 4 — Точечная полировка UI, `StartModal` и пакет для питча:** полировка токенов 4 тем, обновлённый `StartModal` (4 вкладки: Новый макет / Полиграфия / Практикум / Демо), 2 встроенных демо-макета (`src/education/demoScenes.ts`) и шпаргалка в `docs/pitch-guide.md`.

## 8. Правила безопасных правок

1. **Запрет тихих поломок:** после правок обязательно прогонять `NODE_OPTIONS="--max-old-space-size=512" npx tsc --noEmit && NODE_OPTIONS="--max-old-space-size=512" npm test` (и `cargo check -j 2` в `src-tauri/` при правках Rust).
2. **Изоляция рисков:** изменения не должны ломать обратную совместимость `.locus` v1, атрибуты `data-tour` Академии и существующие E2E-селекторы.
3. **Малые инкременты:** при фиксе багов править точечно и перечитывать затронутый модуль целиком вместо слепых догадок.


