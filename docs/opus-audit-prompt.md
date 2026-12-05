# Locus `v2.1.0-beta1` — Low-Cost High-Signal Code Audit & Fix Prompt (Opus)

> **OUTPUT LANGUAGE (MANDATORY):** Reply **strictly in Russian** (keep code identifiers, file paths, and terminal commands as-is).
>
> **Run Mode** (pick one when sending):
> - `MODE: AUDIT` — report confirmed P0/P1/P2 bugs only (no file edits).
> - `MODE: FIX` — surgically fix confirmed P0/P1 bugs only, then verify with `npx tsc --noEmit && npm test`.

---

## 1. Context & Intentional Design Decisions (DO NOT flag as bugs)
- **Locus** is a vector graphics editor (React 19 + TypeScript + Tailwind CSS v4 + Zustand + Zundo + Paper.js + Tauri 2).
- `v2.1.0-beta1` (`master`, `521f04d`) merged a full UI redesign + Figma-style features (~5k new LOC). Baseline is green: `npm run build`, `npm test` (45/45 suites, 246 tests), `e2e/smoke.spec.ts` (3/3).
- **Target hardware**: 3.6 GiB RAM (avoid heavy parallel builds or running Playwright unless strictly necessary).
- **Intentional `2.1.0-beta1` design system** (Krita Next + Figma/Illustrator-inspired — preserve when fixing):
  - **Obsidian dark theme (default)**: 3 surface tiers `--color-ui-shell` → `--color-ui-control` → `--color-ui-elevated`, soft borders `--color-border-soft`, accent `#0070e7` (user-customizable in Settings).
  - **Two workspace modes**: `Dock` (default: docked panels + rounded `.dock-canvas-frame` around canvas) and `Island` (floating cards with outer margin/shadow). `Tab` toggles side-panel collapse.
  - **3-capsule `TopBar`**: left compact `Меню Locus` dropdown + doc title; center contextual action capsule based on current selection (align/boolean/frame/component); right zoom, `Dock/Island` switch, collapse toggle, export.
  - **Left column (`248px`)**: vertical `Toolbar` + unified panel with `Слои | Ассеты | Задание` tabs (`TaskPanel` rendered via `embedded`). In `LayersPanel`: search, `accent/18%` selection highlight, Eye/Lock icons shown on hover (or when hidden/locked), bottom mini-dock; components/instances marked with purple `❖`/`◇`.
  - **Inspector**: compact `ScrubPill` numeric capsules (horizontal drag + click for manual entry), Krita-Pro `ColorField` (`Палитра` / `Документ` tabs, editable `HEX/RGB/HSL/CMYK`, live CMYK preview, eyedropper), thin `5px` scrollbars.
  - **Do NOT** restyle the app into generic Tailwind defaults or alter palette/radii/layout concept; fix only genuine layout, contrast, z-index, scroll, and animation defects within this design system.

---

## 2. Strict Token-Saving Rules (MANDATORY)
1. **Skip noise**: never read `docs/`, `dist/`, `node_modules/`, `src-tauri/target/`, `public/`, `*.fig`, `handoff.md`, `package-lock.json`, or `Cargo.lock`.
2. **Targeted reads only**: `grep` for symbols/patterns first, then read specific line ranges from the hotspot map below. Never dump full files unnecessarily.
3. **Zero gratuitous refactoring**: no architecture rewrites, no new dependencies, no public type churn, no formatting-only diffs, no unrequested features.
4. **Hard invariants (do not break)**:
   - Keep all `data-tour` attributes intact (`tests/tutorial_content.test.ts` scans `.tsx` source text).
   - Keep `MenuBar` defaulting to `compact = false` (required by unit tests; `TopBar` passes `compact`).
   - Zustand selectors must never return fresh `[]`/`{}` references on every render (causes infinite render loops).
5. **Output cap**: max **12 findings** sorted P0 → P1 → P2. In `MODE: FIX`, patch P0/P1 with minimal diffs and add 1 compact regression test per non-trivial fix.

---

## 3. Priority Hotspot Map (inspect in this order)

### Tier 1 — Core Engine & Scene Sync (highest logic-bug risk)
- `src/core/commands/helpers.ts` — `commitScene`: `recomputeSceneAutoLayouts` → `syncAllInstances` order, undo/redo (`zundo`) interaction.
- `src/core/autoLayout.ts` — recursive bottom-up layout, `Fixed / Hug / Fill`, nested frames, zero/negative sizes, hidden children.
- `src/core/components.ts` — `createComponentFromSelection`, `createInstance`, `syncAllInstances`, `setInstanceOverride`, `resetInstanceOverrides`, `detachInstance`, cycles / deleted masters / nested instances.
- `src/core/constraints.ts` — `applyConstraintsOnFrameResize`, `scale`/`left-right`/`center`, `NaN`/divide-by-zero guards.
- `src/core/commands/layerHierarchy.ts` — `createFrameLayer`, `resizeFrameLayer`, `wrapSelectionInFrame`, clipping and tree invariants.

### Tier 2 — Canvas, Tools & Overlays (visual bugs & Paper.js leaks)
- `src/engine/sync.ts` — `FrameLayer` rendering (clipping, cornerRadius, paint stack), redraw cost.
- `src/engine/tools/selectTool.ts` — 4-corner handles (`Alt+drag`), pink Smart Selection gap handles, dragging into/out of Frame & Auto Layout.
- `src/engine/tools/frameTool.ts` — frame creation, cancel, zero-size guard.
- `src/engine/overlay/redlinesOverlay.ts` & `src/engine/overlay/selectionOverlay.ts` — `Alt`-hover redlines, Paper.js item leaks, cleanup on `blur` / `Alt` release.
- `src/core/smartSelection.ts` — row/column detection, `tidyUpLayers`, `setSmartSelectionGap`.

### Tier 3 — Export & Migration (data-loss risk)
- `src/export/projectFile.ts` — `migrateScene`, backward compatibility with older `.locus` files, validation of `frames`, `autoLayout`, `components`, `textStyles`, `fills/strokes`.
- `src/export/toSvg.ts` & `src/export/raster/paintTree.ts` — rendering parity for `Frame` (clipPath, cornerRadius) and `Paint Stack` (multiple `fills`/`strokes`, `opacity`, `visible`).
- `src/core/paint.ts` & `src/core/commands/text.ts` — `resolveLayerFills`/`resolveLayerStrokes`, `Text Styles` (apply/update/delete).

### Tier 4 — UI, Layout, Animations, State & Shortcuts
- `src/index.css` & `src/core/themes.ts` — `@theme` tokens, `.dock-canvas-frame`, `.smoothing-corners`, `5px` scrollbars, light/dark theme contrast, `transition`/`animation`.
- `src/App.tsx` — `Dock/Island` shell, `Tab` collapse (must not fire inside `<input>`/`<textarea>`/`contentEditable`), `Слои | Ассеты | Задание` tabs, overflow/clipping at `1024×680`.
- `src/ui/controls.tsx` — `ScrubPill` (pointer capture, `Escape`, `Shift`/`Alt` step, manual input, zero layout shift) and `ColorField` (popover viewport clamping, z-index, Zustand subscriptions, HEX/RGB/HSL/CMYK sync).
- `src/ui/TopBar.tsx`, `src/ui/MenuBar.tsx`, `src/ui/LayersPanel.tsx`, `src/ui/Inspector.tsx`, `src/ui/inspector/InspectorFrame.tsx`, `src/ui/inspector/InspectorAutoLayout.tsx`, `src/ui/inspector/InspectorAppearance.tsx`, `src/ui/inspector/InspectorText.tsx`, `src/ui/ContextMenu.tsx`, `src/ui/CommandBar.tsx`.

---

## 4. High-ROI Bug Checklist
1. **Data Corruption / Crashes (P0)**:
   - `NaN` / `Infinity` in geometry/sizing (`constraints`, `autoLayout`, `ScrubPill`, `cornerRadius`).
   - Lost instance overrides or dangling `componentId`/`styleId` refs on delete/copy/undo.
   - Broken migration of legacy `.locus` files or Canvas vs SVG vs Raster export mismatch.
2. **Logic & State (P1)**:
   - Unstable Zustand selectors (`?? []`, `.filter()`, `.map()` inside `useEditorStore(...)`).
   - Shortcuts (`F`, `Shift+A`, `Tab`, `Ctrl+Alt+K`, `Ctrl+Alt+B`, `Alt`-redlines) hijacking text inputs or sticking after `window.blur`.
   - Paper.js object leaks or redundant full-scene resyncs on every `pointermove`.
   - `Auto Layout` edge cases (`Fill` inside `Hug`, empty frame, hidden children, drag reorder).
3. **Layout, Layering & Responsiveness (P1/P2)**:
   - **Min viewport `1024×680`**: `TopBar` capsules colliding, clipped buttons, missing `min-w-0`/`truncate` on long layer/doc names.
   - **Popovers & z-index**: `ColorField`/`MenuBar`/`ContextMenu` clipped by parent `overflow-hidden`, overflowing bottom/right viewport edge, or covered by canvas/modals.
   - **`Dock` vs `Island` & `Tab` collapse**: double borders, width/alignment jumps, broken scrolling in `Inspector` / `LayersPanel` / `TaskPanel`.
   - **Themes & contrast**: hardcoded colors bypassing `--color-ui-*` tokens and breaking non-default themes; inconsistent units (`px/mm/cm`) between redlines and inspector.
4. **Animations & Transitions (P1/P2)**:
   - Heavy `transition-all` on large containers causing reflow/repaint jank on 3.6 GiB RAM / low-end CPU (prefer `transition-colors`/`transition-opacity`/`transform`).
   - Hover layout shift (e.g., Eye/Lock icons in `LayersPanel` or `ScrubPill` state change shifting sibling text).
   - Broken/janky panel collapse transitions, popover/tooltip flicker, stuck hover/active states after drag, or unguarded animations ignoring `prefers-reduced-motion`.

---

## 5. Response Format (strictly concise, in Russian only)
No preamble, no prompt restatement.

### For `MODE: AUDIT`:
Markdown table of confirmed bugs only:
```markdown
| # | Приоритет | Файл:строка | Суть бага | Как воспроизвести / влияние | Минимальный фикс (1-2 строки) |
```

### For `MODE: FIX`:
1. Fixed `P0`/`P1` list: `file:line` — root cause — change (1 line per bug).
2. Unfixed `P2` list (optional, max 5 items).
3. Verification result: `npx tsc --noEmit` and `npm test` (`PASS` or 1-line error).
4. **Do NOT run `git commit`, `git push`, or `git tag`** unless explicitly asked.
