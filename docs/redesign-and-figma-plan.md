# План развития Locus: Редизайн (Глава 1) + Функции из Figma (Глава 2)

> Этот документ предназначен для продолжения разработки (в том числе в другой сессии / с Claude Opus).
> Интерактивный визуальный референс для Главы 1: [`docs/redesign-demo.html`](./redesign-demo.html).

## Контекст проекта и ограничения

- **Стек**: React 19, TypeScript, Tailwind CSS v4 (`@theme` в `src/index.css`), Zustand (`src/core/store.ts`), Paper.js (`src/engine/`), Tauri 2 (`src-tauri/`).
- **Важно не сломать**:
  - Все `data-tour` атрибуты и `TutorialSpotlight` (`src/ui/tutorial/`).
  - Учебный режим `TaskPanel` (`src/education/`, `src/ui/education/`).
  - Допечатную подготовку: `PreflightModal`, `PrintExportModal`, единицы `mm/cm/px`, глобальные CMYK-свотчи (`src/core/colorCmyk.ts`, `src/core/preflight.ts`).
  - Существующие тесты (`npm test` и `npm run test:e2e`).
- **Сборка и проверка после каждого этапа**:
  ```bash
  npm run build
  npm test
  ```

---

# Глава 1. Редизайн интерфейса (Krita Next × Figma / Illustrator)

## Зафиксированные дизайн-решения (не менять без согласования)

1. **Компоновка**: оба режима **`Dock`** и **`Island`** с живым переключателем (в меню «Вид», Настройках и правой капсуле `TopBar`); по умолчанию **`Dock`** (цельная оболочка `#181818` с вогнутыми углами `smoothing-corners` по внешнему краю окна холста; `CanvasRulers` вписаны внутрь скруглённой рамки).
2. **Расположение панелей (как в Figma)**: слева — **Toolbar** + **LayersPanel** (`w-[248px]`); справа — **Inspector** (`w-[276px]`). При активном учебном задании `TaskPanel` открывается вкладкой **`Слои | Задание`** внутри левой панели (чтобы не зажимать холст на `1280–1366px`). Боковые панели сворачиваются по `Tab` и кнопке в углу.
3. **Тема и акцент по умолчанию**: новая тёмная тема **`obsidian`** (`#181818` оболочка, `#111112` фон холста, `#1e1e20` карточки, `#272728` контролы, `#343436` hover, `#ffffff`/`#afafb3`/`#838384` текст, `#ff6a6a` danger) с акцентом **`#0070e7`** по умолчанию. Прежние темы (`paper`, `studio`, `graphite`, `midnight`) остаются в Настройках.
4. **Цветовая дисциплина**: `#0070e7` на активном инструменте, переключателях и главных CTA + мягкая подсветка `accent/18%` на выделенных слоях в дереве (стиль Figma).
5. **Верхняя панель (`TopBar`)**: одна строка из **3 капсул**:
   - *Левая*: компактное выпадающее меню по иконке Locus (заменяет длинную текстовую строку `MenuBar`) + редактируемое имя документа (`isDirty`) + `Undo / Redo`.
   - *Центральная контекстная (стиль Figma, без дублирования Инспектора)*: действия с объектом — Булевы операции, Группа/Маска, «В кривые», Выравнивание (при выделении 1+ объектов) или формат и размеры артборда при пустом выделении.
   - *Правая*: индикатор задания / учебного режима, `Preflight`, ИИ `Ctrl+K`, Зум %, переключатель `Dock / Island`, Настройки.
6. **Поведение `ScrubPill`** (залитые пилюли-слайдеры из Krita Next): драг по пилюле меняет значение (`Shift` — точнее 0.1×), одиночный клик без сдвига открывает ручной ввод числа, двойной клик сбрасывает к дефолту.
7. **Цветовой поповер (`Krita-Pro`)**: свотчи Fill/Stroke в Инспекторе открывают поповер с цветовым полем/оттенком, вкладками `Палитра` / `Документ`, переключателем редактируемого формата `HEX / RGB / HSL / CMYK`, компактной строкой живого CMYK-превью снизу и кнопкой пипетки.
8. **Слои**: иконки глаза/замка появляются при наведении (если слой скрыт или заблокирован — видны всегда). В шапке — поиск по слоям; внизу — мини-док (`Группа`, `Маска`, `Порядок`, `Удалить`).

## Этапы Главы 1

### Этап 1. Токены, темы и примитивы контролов
- `src/core/themes.ts`: добавить пресет `'obsidian'`, добавить `#0070e7` в `ACCENT_PRESETS`, расширить `applyThemeToDom` токенами `--ui-control`, `--ui-elevated`, `--ui-border-soft`, `--ui-shell`.
- `src/index.css`: зарегистрировать токены в `@theme`, добавить стиль вогнутых углов `smoothing-corners` для `Dock` и тонкие скроллбары (`5px`).
- `src/core/settings.ts`: дефолты `themeId: 'obsidian'`, `accentColor: '#0070e7'`, добавить `workspaceLayout: 'dock' | 'island'` (дефолт `'dock'`).
- `src/ui/controls.tsx`, `src/ui/InspectorControls.tsx`: перевести контролы на безрамочные пилюли `bg-ui-control rounded-lg`, добавить `ScrubPill`, обновить поповер `ColorField` (вкладки `Палитра`/`Документ`, редактируемый `HEX/RGB/HSL/CMYK`, живое CMYK-превью, пипетка).

### Этап 2. Оболочка (`Dock` / `Island`) и 3-капсульный `TopBar`
- `src/App.tsx`: перенести `LayersPanel` налево, интегрировать `TaskPanel` вкладкой `Слои | Задание`, реализовать `Dock` (рамка `smoothing-corners` вокруг `PaperCanvas` + `CanvasRulers`) ↔ `Island` (full-bleed + плавающие карточки `rounded-2xl`) и сворачивание панелей по `Tab`.
- `src/ui/TopBar.tsx`, `src/ui/MenuBar.tsx`: компактное меню по иконке Locus, центральная капсула действий с объектом, переключатель `Dock / Island` в правой капсуле.

### Этап 3. Левый `Toolbar` и левый `LayersPanel`
- `src/ui/Toolbar.tsx`: вертикальная капсула (Вектор + Холст), залитая акцентная пилюля `#0070e7` на активном инструменте, поповер под-инструментов `rounded-xl`.
- `src/ui/LayersPanel.tsx`: карточка `w-[248px]`, поиск в шапке, пилюли слоёв с `accent/18%`, hover-иконки глаза/замка, нижний мини-док.

### Этап 4. Правый `Inspector`
- `src/ui/Inspector.tsx` и `src/ui/inspector/*`: модульная карточка `w-[276px]`, `ScrubPill` для прозрачности, обводки, скругления, эффектов; плотная 2-колоночная сетка `X / Y / W / H / Угол`.

### Этап 5. `StartModal`, Настройки и модальные окна
- `src/ui/StartModal.tsx`: галерея пресетов (левый навигационный рейл + правая сетка карточек + нижняя строка параметров).
- `src/ui/settings/AppearanceTab.tsx`: превью-переключатель `Dock / Island` и тема `Obsidian`.
- `src/ui/CommandBar.tsx`, `src/ui/SettingsModal.tsx`, `src/ui/ContextMenu.tsx`: унифицировать скругления (`rounded-2xl` / `rounded-xl`) и токены поверхностей.

---

# Глава 2. Функции из Figma (после завершения Главы 1)

### Этап 6. Фреймы (`FrameLayer`), Clip Content и Constraints
- **Модель** (`src/core/types.ts`, `src/core/layerTree.ts`, `src/export/projectFile.ts`):
  - `FrameLayer` (`type: 'frame'`) с `width`, `height`, `fill`, `stroke`, `cornerRadius` (единый или `[tl, tr, br, bl]`), `clipContent: boolean`, `children: Layer[]`.
  - `constraints?: { horizontal: 'left' | 'right' | 'left-right' | 'center' | 'scale'; vertical: 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale' }` на дочерних слоях.
- **Движок и экспорт** (`src/engine/sync.ts`, `src/export/toSvg.ts`, `src/export/raster/paintTree.ts`): обрезка по рамке фрейма при `clipContent`, пересчёт детей при ресайзе фрейма.
- **UI**: инструмент `Frame (F)`, иконка `#` в дереве слоёв, визуальная крестовина `Constraints` в Инспекторе.

### Этап 7. Auto Layout
- **Модель и движок** (`src/core/types.ts`, `src/core/autoLayout.ts`):
  - `autoLayout` на `FrameLayer`: `direction` (`horizontal` | `vertical`), `gap`, `padding` (`top/right/bottom/left`), `alignItems`, `justifyContent`, `wrap`.
  - Размеры `sizingX / sizingY: 'fixed' | 'hug' | 'fill'` для фрейма и детей.
  - Чистая функция пересчёта раскладки при изменении текста, размеров детей, отступов или порядка слоёв.
- **UI**: `Shift+A` (обернуть выделение во фрейм с Auto Layout), секция Auto Layout в Инспекторе (сетка 3×3 выравнивания + `ScrubPill` для `gap` и `padding`).

### Этап 8. Измерение расстояний по `Alt` (Redlines), Smart Selection и живые ручки скругления
- **Alt-измерения** (`src/engine/overlay.ts`): при зажатом `Alt` и наведении на другой слой/край артборда рисовать красные размерные линии в текущих единицах (`px` / `mm` / `cm`).
- **Smart Selection / Tidy Up**: розовые ручки интервала между 3+ объектами прямо на холсте + кнопка «Выровнять сеткой» в центральной капсуле `TopBar`.
- **Ручки скругления углов на холсте**: 4 круглые ручки внутри прямоугольника/фрейма (`драг` — все углы, `Alt+драг` — один угол).

### Этап 9. Компоненты и экземпляры (`Component` / `Instance`)
- **Модель** (`src/core/types.ts`, `src/core/components.ts`): мастер-компоненты и `InstanceLayer` (`masterId`, `overrides` для текста, заливки, видимости).
- **Операции**: `Ctrl+Alt+K` (Создать компонент), синхронное обновление экземпляров при правке мастера с сохранением overrides, `Detach Instance` (`Ctrl+Alt+B`), сброс overrides.
- **UI**: фиолетовый акцент и иконки `❖` / `◇` в дереве слоёв, быстрая вставка экземпляров через вкладку «Ассеты» или `Ctrl+K`.

### Этап 10. Стили текста и стек заливок/обводок (Paint Stack)
- **Стили текста** (`TextStyle` в `Scene`): по аналогии с глобальными `ColorSwatch` — правка стиля обновляет все привязанные текстовые слои.
- **Стек заливок/обводок**: массивы `fills` и `strokes` с индивидуальным `visible` и `opacity`, с автоматической миграцией старых `.locus`-файлов при загрузке.

## Проверка Главы 2
- Юнит-тесты в `tests/`: `autoLayout.test.ts`, `constraints.test.ts`, `components.test.ts`, миграция `.locus`.
- Финальный прогон `npm run build && npm test && npm run test:e2e`.
