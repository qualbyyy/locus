# Locus MCP Server

Локальный **Model Context Protocol (MCP)** сервер для векторного редактора **Locus**. Позволяет нейросетям (Antigravity, T3 Code, Claude Desktop / Claude Code, Cursor и другим MCP-клиентам) создавать, редактировать, визуально проверять и экспортировать векторную графику.

## Как работает (гибридный режим)

1. **Live-режим (когда открыто окно Locus):**
   - Десктопный Locus при запуске поднимает локальный HTTP-мост строго на `127.0.0.1` со случайным портом и одноразовым Bearer-токеном (файл `mcp-bridge.json` в кэше ОС с правами `0600`, удаляется при закрытии).
   - Все изменения появляются прямо на открытом холсте в реальном времени, работает `Ctrl+Z` (весь `locus_batch` сворачивается в 1 шаг Undo), используются системные шрифты и WebView-рендер.
   - В режиме практикума (`--classroom` / `classroom_mode`) и веб-демо мост отключён.
2. **Headless-режим (когда Locus закрыт или передан `--headless`):**
   - MCP-сервер автоматически переключается на встроенный Node.js-движок Locus (`jsdom` + `@napi-rs/canvas`), работает с `.locus` / `.svg` / `.ai` / `.fig` файлами на диске, рендерит PNG-превью и экспортирует в любой поддерживаемый формат.

## Сборка

```bash
npm run mcp:build
```

Соберёт единый исполняемый ESM-бандл [mcp/dist/server.mjs](./dist/server.mjs).

## Подключение к MCP-клиентам

### Antigravity / T3 Code / Claude Desktop / Cursor

```json
{
  "mcpServers": {
    "locus": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/locus/mcp/dist/server.mjs"]
    }
  }
}
```

### Полезные флаги CLI

| Флаг / ENV | Что делает |
| --- | --- |
| `--compact` / `LOCUS_MCP_COMPACT=1` | Вместо 58 инструментов отдаёт 11 (10 системных + `locus_run_tool`) — удобно для клиентов с лимитом на число тулов |
| `--headless` / `LOCUS_MCP_HEADLESS=1` | Всегда работает в автономном Node-режиме, даже если окно Locus открыто |
| `LOCUS_BRIDGE_FILE=/path/to.json` | Переопределяет путь к discovery-файлу `mcp-bridge.json` |

## Инструменты и ресурсы

### Ресурсы (Resources)
- `locus://scene` — актуальное дерево сцены (`artboard`, `artboards`, `swatches`, `guides`, `snapshots`, `selectedIds`, `layers` с `bbox`).
- `locus://tools` — полный JSON-каталог всех 48 векторных инструментов.

### Системные инструменты (10)
- `locus_status` — режим (`live` / `headless`), версия, размеры документа, число слоёв, `canUndo` / `canRedo`.
- `locus_get_scene` — дерево сцены (поддерживает `compact: true` и фильтр `layerIds`).
- `locus_render_preview` — рендерит артборд или выделение и возвращает **PNG-картинку прямо в MCP** (`image` block), чтобы нейросеть видела результат глазами.
- `locus_new_document` — создать новый документ (`name`, `width`, `height`, `dpi`, `background`).
- `locus_open_file` — открыть `.locus`, `.svg`, `.ai` или `.fig` с диска.
- `locus_save_file` — сохранить проект в `.locus`.
- `locus_export` — экспорт в `svg`, `png`, `jpg`, `webp`, `ai`, `fig`, `psd` (на диск; для `svg` можно вернуть строкой через `returnSvgText: true`).
- `locus_undo` / `locus_redo` — отмена / повтор (1..50 шагов).
- `locus_batch` — пакетное выполнение до 100 векторных команд за **1 вызов и 1 шаг Undo**, с подстановкой ссылок `"$0.layerId"` / `"$prev.layerId"` между шагами.

### Векторные инструменты (48)
Автоматически проксируются из [src/ai/tools/](../src/ai/tools/index.ts) с префиксом `locus_`:
- **Создание:** `locus_create_shape`, `locus_create_blob`, `locus_create_text`, `locus_create_line`, `locus_create_frame`
- **Слои и автолейаут:** `locus_update_layers`, `locus_delete_layers`, `locus_duplicate_layers`, `locus_reorder_layers`, `locus_group_layers`, `locus_ungroup_layers`, `locus_set_clip_mask`, `locus_set_auto_layout`, `locus_split_text`, `locus_text_case`, `locus_select_layers`, `locus_get_layer_geometry`
- **Трансформации:** `locus_align_layers`, `locus_flip_layers`, `locus_rotate_layers`, `locus_mirror_duplicate`, `locus_repeat_layer`, `locus_place_in_bounds`, `locus_tidy_up_layers`
- **Эффекты и цвет:** `locus_set_effects`, `locus_set_gradient`, `locus_apply_palette`, `locus_recolor_palette`, `locus_extract_image_palette`
- **Вектор и кривые:** `locus_boolean_op`, `locus_offset_path`, `locus_outline_stroke`, `locus_combine_compound`, `locus_split_compound`, `locus_simplify_path`, `locus_round_corners`, `locus_smooth_path`, `locus_randomize_anchors`, `locus_expand_appearance`, `locus_text_on_path`, `locus_trace_image`
- **Документ:** `locus_set_artboard`, `locus_manage_artboards`, `locus_manage_guides`, `locus_manage_swatches`, `locus_manage_snapshots`, `locus_preflight_check`, `locus_set_view_mode`
