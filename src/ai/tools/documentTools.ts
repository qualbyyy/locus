import { getActiveArtboard } from '../../core/artboards';
import {
  addArtboard,
  addColorSwatch,
  addGuide,
  clearGuides,
  deleteArtboard,
  duplicateArtboard,
  removeColorSwatch,
  runCommandBatch,
  updateArtboard,
  updateArtboardById,
  updateGlobalSwatch,
  updateLayers,
} from '../../core/commands';
import { flattenLayers } from '../../core/layerTree';
import { useEditorStore } from '../../core/store';
import { recolorSceneWithPalette } from '../palette';
import { runPreflightCheck } from '../preflight';
import {
  LAYER_IDS_SCHEMA,
  type ToolSpec,
  fail,
  isLayerEffectivelyLocked,
  normalizeHexColor,
  optionalBoolean,
  optionalNumber,
  optionalString,
  readStringValue,
  requiredEnum,
  requiredNumber,
  resolveLayerIds,
} from './validation';

function reportPlan(args: Record<string, unknown>): Record<string, unknown> {
  const steps = Math.round(requiredNumber(args, 'steps', 1, 12));
  const summary = optionalString(args, 'summary', 500);
  return {
    summary: summary ? `План: ${summary}` : 'План готов',
    plannedSteps: steps,
  };
}

function applyPaletteTool(args: Record<string, unknown>): Record<string, unknown> {
  const rawColors = args.colors;
  if (!Array.isArray(rawColors) || rawColors.length === 0) {
    fail('colors: ожидается непустой массив hex-цветов');
  }
  if (rawColors.length > 12) {
    fail('colors: не больше 12 цветов');
  }
  const colors = rawColors.map((raw, index) => normalizeHexColor(raw, `colors[${index}]`));
  const includeBackground = optionalBoolean(args, 'includeBackground', false);
  const scene = useEditorStore.getState().scene;
  const flatLayers = flattenLayers(scene.layers);
  const requested =
    args.layerIds === undefined || args.layerIds === null
      ? flatLayers.filter((layer) => layer.type === 'path' || layer.type === 'text')
      : (() => {
          const ids = resolveLayerIds(args.layerIds, 'layerIds');
          const idSet = new Set(ids);
          return flatLayers.filter(
            (layer) =>
              idSet.has(layer.id) &&
              (layer.type === 'path' || layer.type === 'text')
          );
        })();

  const unlocked = requested.filter(
    (layer) => !isLayerEffectivelyLocked(scene.layers, layer.id)
  );

  if (unlocked.length === 0 && !includeBackground) {
    fail('Нет разблокированных слоёв для перекраски');
  }

  const colorById = new Map(
    unlocked.map((layer, index) => [layer.id, colors[index % colors.length]])
  );

  if (unlocked.length > 0) {
    updateLayers(
      unlocked.map((layer) => layer.id),
      (layer) => {
        const color = colorById.get(layer.id);
        if (!color) return layer;
        if (layer.type === 'path') return { ...layer, fill: color };
        if (layer.type === 'text') return { ...layer, fill: color };
        return layer;
      }
    );
  }

  if (includeBackground) {
    updateArtboard({ background: colors[0] });
  }

  return {
    summary: `Палитра применена: ${unlocked.length} сл.${includeBackground ? `, фон ${colors[0]}` : ''}`,
    colors,
    paintedLayerIds: unlocked.map((layer) => layer.id),
  };
}

function setArtboardTool(args: Record<string, unknown>): Record<string, unknown> {
  if (args.name !== undefined) {
    fail('set_artboard: менять имя документа и метаданные файла запрещено');
  }
  const patch: {
    width?: number;
    height?: number;
    dpi?: number;
    background?: string;
  } = {};
  if (args.width !== undefined) patch.width = optionalNumber(args, 'width', 64, 16000, 1080);
  if (args.height !== undefined) {
    patch.height = optionalNumber(args, 'height', 64, 16000, 1080);
  }
  if (args.dpi !== undefined) patch.dpi = optionalNumber(args, 'dpi', 72, 600, 72);
  if (args.background !== undefined) {
    patch.background = normalizeHexColor(args.background, 'background');
  }
  if (Object.keys(patch).length === 0) {
    fail('set_artboard: передайте хотя бы одно из полей width, height, dpi, background');
  }
  const scene = updateArtboard(patch);
  const activeAb = getActiveArtboard(scene, useEditorStore.getState().activeArtboardId);
  return {
    summary: `Артборд: ${activeAb.width}×${activeAb.height} px, DPI ${scene.dpi}, фон ${activeAb.background}`,
    artboard: {
      id: activeAb.id,
      name: activeAb.name,
      width: activeAb.width,
      height: activeAb.height,
      dpi: scene.dpi,
      background: activeAb.background,
    },
  };
}

function recolorPaletteTool(args: Record<string, unknown>): Record<string, unknown> {
  const rawPalette = args.palette;
  if (!Array.isArray(rawPalette) || rawPalette.length === 0) {
    fail('recolor_palette: нужен непустой массив palette из hex-цветов');
  }
  const palette = rawPalette.map((item, idx) =>
    readStringValue(item, `palette[${idx}]`, 32)
  );
  const layerIds =
    args.layerIds !== undefined && args.layerIds !== null
      ? resolveLayerIds(args.layerIds, 'layerIds')
      : undefined;
  let includeBackground: boolean | undefined;
  if (args.includeBackground !== undefined && args.includeBackground !== null) {
    if (typeof args.includeBackground !== 'boolean') {
      fail('includeBackground: ожидается true или false');
    }
    includeBackground = args.includeBackground;
  }
  const preserveContrast = optionalBoolean(args, 'preserveContrast', true);

  const res = recolorSceneWithPalette(palette, {
    layerIds,
    includeBackground,
    preserveContrast,
  });
  return {
    summary: `Перекрашено по палитре (${res.palette.slice(0, 4).join(', ')}): ${res.updatedLayers} сл.${res.updatedBackground && res.backgroundColor ? `, фон ${res.backgroundColor}` : ''}`,
    ...res,
  };
}

function preflightCheckTool(args: Record<string, unknown>): Record<string, unknown> {
  const artboardId = optionalString(args, 'artboardId', 128);
  const state = useEditorStore.getState();
  const report = runPreflightCheck(
    state.scene,
    artboardId ?? state.activeArtboardId
  );
  return {
    summary: report.summary,
    dpi: report.dpi,
    issueCount: report.issues.length,
    issues: report.issues,
  };
}

function manageArtboardsTool(args: Record<string, unknown>): Record<string, unknown> {
  const action = requiredEnum(args, 'action', ['add', 'duplicate', 'update', 'delete'] as const);
  const name = optionalString(args, 'name', 200);
  const background =
    args.background !== undefined ? normalizeHexColor(args.background, 'background') : undefined;
  const width = args.width !== undefined ? requiredNumber(args, 'width', 64, 16000) : undefined;
  const height = args.height !== undefined ? requiredNumber(args, 'height', 64, 16000) : undefined;
  const x = args.x !== undefined ? requiredNumber(args, 'x', -100000, 100000) : undefined;
  const y = args.y !== undefined ? requiredNumber(args, 'y', -100000, 100000) : undefined;
  const artboardId = optionalString(args, 'artboardId', 200);

  if (action === 'add') {
    const ab = addArtboard({
      ...(name ? { name } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(background ? { background } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(y !== undefined ? { y } : {}),
    });
    return {
      id: ab.id,
      name: ab.name,
      width: ab.width,
      height: ab.height,
      summary: `Добавлен артборд «${ab.name}» (${ab.width}×${ab.height})`,
    };
  }

  const targetId = artboardId ?? useEditorStore.getState().activeArtboardId;
  if (action === 'duplicate') {
    const copy = duplicateArtboard(targetId, optionalBoolean(args, 'includeLayers', true));
    if (!copy) fail('Не удалось продублировать артборд');
    return {
      id: copy.id,
      name: copy.name,
      summary: `Продублирован артборд «${copy.name}»`,
    };
  }
  if (action === 'update') {
    updateArtboardById(targetId, {
      ...(name ? { name } : {}),
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(background ? { background } : {}),
      ...(x !== undefined ? { x } : {}),
      ...(y !== undefined ? { y } : {}),
    });
    return { id: targetId, summary: `Артборд обновлён` };
  }
  if (!deleteArtboard(targetId)) {
    fail('Нельзя удалить единственный или несуществующий артборд');
  }
  return { deletedId: targetId, summary: 'Артборд удалён' };
}

function manageGuidesTool(args: Record<string, unknown>): Record<string, unknown> {
  const action = requiredEnum(args, 'action', ['add', 'grid', 'clear'] as const);
  if (action === 'clear') {
    clearGuides();
    return { summary: 'Направляющие очищены' };
  }
  if (action === 'add') {
    const orientation = requiredEnum(args, 'orientation', ['horizontal', 'vertical'] as const);
    const position = requiredNumber(args, 'position', -50000, 50000);
    const guide = addGuide(orientation, position);
    return {
      id: guide.id,
      summary: `Добавлена ${orientation === 'vertical' ? 'вертикальная' : 'горизонтальная'} направляющая (${position} px)`,
    };
  }

  const state = useEditorStore.getState();
  const ab = getActiveArtboard(state.scene, state.activeArtboardId);
  const columns = Math.round(optionalNumber(args, 'columns', 0, 24, 3));
  const rows = Math.round(optionalNumber(args, 'rows', 0, 24, 0));
  const margin = optionalNumber(args, 'margin', 0, 2000, Math.round(Math.min(ab.width, ab.height) * 0.06));
  const gutter = optionalNumber(args, 'gutter', 0, 500, 24);
  if (columns === 0 && rows === 0) {
    fail('Укажите columns или rows > 0 для сетки');
  }

  let added = 0;
  runCommandBatch(() => {
    if (optionalBoolean(args, 'replace', true)) {
      clearGuides();
    }
    if (columns > 0) {
      const innerW = Math.max(10, ab.width - margin * 2 - gutter * Math.max(0, columns - 1));
      const colW = innerW / columns;
      for (let i = 0; i < columns; i += 1) {
        const left = Math.round(ab.x + margin + i * (colW + gutter));
        const right = Math.round(left + colW);
        addGuide('vertical', left);
        addGuide('vertical', right);
        added += 2;
      }
    }
    if (rows > 0) {
      const innerH = Math.max(10, ab.height - margin * 2 - gutter * Math.max(0, rows - 1));
      const rowH = innerH / rows;
      for (let i = 0; i < rows; i += 1) {
        const top = Math.round(ab.y + margin + i * (rowH + gutter));
        const bottom = Math.round(top + rowH);
        addGuide('horizontal', top);
        addGuide('horizontal', bottom);
        added += 2;
      }
    }
  });

  return {
    added,
    summary: `Построена модульная сетка (${columns} кол., ${rows} стр., направляющих: ${added})`,
  };
}

function manageSwatchesTool(args: Record<string, unknown>): Record<string, unknown> {
  const action = requiredEnum(args, 'action', ['add', 'update', 'remove'] as const);
  if (action === 'add') {
    const colors: string[] = [];
    if (Array.isArray(args.colors)) {
      for (let i = 0; i < Math.min(args.colors.length, 16); i += 1) {
        colors.push(normalizeHexColor(args.colors[i], `colors[${i}]`));
      }
    } else if (args.color !== undefined) {
      colors.push(normalizeHexColor(args.color, 'color'));
    } else {
      fail('Укажите color или colors для добавления свотчей');
    }
    const baseName = optionalString(args, 'name', 120);
    const isGlobal = optionalBoolean(args, 'global', true);
    const createdIds: string[] = [];
    for (let i = 0; i < colors.length; i += 1) {
      const sw = addColorSwatch({
        color: colors[i],
        name: baseName && colors.length === 1 ? baseName : undefined,
        global: isGlobal,
      });
      if (sw) createdIds.push(sw.id);
    }
    return {
      added: createdIds.length,
      swatchIds: createdIds,
      summary: `Добавлено свотчей в палитру: ${createdIds.length}`,
    };
  }
  const swatchId = readStringValue(args.swatchId, 'swatchId', 200);
  if (action === 'remove') {
    if (!removeColorSwatch(swatchId)) fail('Свотч не найден');
    return { removedId: swatchId, summary: 'Свотч удалён' };
  }
  const nextColor = normalizeHexColor(args.color, 'color');
  const nextName = optionalString(args, 'name', 120);
  if (!updateGlobalSwatch(swatchId, nextColor, undefined, nextName)) {
    fail('Не удалось обновить свотч');
  }
  return { id: swatchId, color: nextColor, summary: `Свотч обновлён (${nextColor})` };
}

export const DOCUMENT_TOOLS: ToolSpec[] = [
  {
    label: 'План',
    handler: reportPlan,
    definition: {
      name: 'report_plan',
      description:
        'Зафиксировать план работы. Вызывай первым действием: steps — сколько всего ответов с инструментами понадобится (2–10), summary — план одной строкой. Не меняет сцену.',
      parameters: {
        type: 'object',
        properties: {
          steps: { type: 'integer', description: 'Сколько шагов планируется, 2–10' },
          summary: { type: 'string', description: 'Краткий план действий' },
        },
        required: ['steps'],
      },
    },
  },
  {
    label: 'Палитра',
    handler: applyPaletteTool,
    definition: {
      name: 'apply_palette',
      description:
        'Перекрасить слои (и при необходимости фон) в заданную палитру. Цвета распределяются по слоям по кругу.',
      parameters: {
        type: 'object',
        properties: {
          colors: { type: 'array', items: { type: 'string' }, description: 'Hex-цвета' },
          layerIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Необязательно; без него — все векторы и текст',
          },
          includeBackground: { type: 'boolean' },
        },
        required: ['colors'],
      },
    },
  },
  {
    label: 'Артборд',
    handler: setArtboardTool,
    definition: {
      name: 'set_artboard',
      description:
        'Изменить артборд: размер в px, DPI, цвет фона. Единственный способ залить фон холста. Метаданные и имя документа не меняет.',
      parameters: {
        type: 'object',
        properties: {
          width: { type: 'number', description: '64..16000 px' },
          height: { type: 'number', description: '64..16000 px' },
          dpi: { type: 'number', description: '72..600' },
          background: { type: 'string', description: 'Фон артборда, hex #rrggbb' },
        },
      },
    },
  },
  {
    label: 'Перекраска по палитре',
    handler: recolorPaletteTool,
    definition: {
      name: 'recolor_palette',
      description:
        'Перекрасить макет (фигуры, градиенты, фон и текст) в заданную hex-палитру с автоматической защитой контраста WCAG для текста.',
      parameters: {
        type: 'object',
        properties: {
          palette: {
            type: 'array',
            items: { type: 'string' },
            description: 'Массив hex-цветов референса (#rrggbb), 2–6 цветов',
          },
          layerIds: LAYER_IDS_SCHEMA,
          includeBackground: {
            type: 'boolean',
            description: 'Обновлять ли цвет фона артборда (по умолчанию true для всей сцены)',
          },
          preserveContrast: {
            type: 'boolean',
            description: 'Гарантировать читаемый контраст текста WCAG >= 4.5 (по умолчанию true)',
          },
        },
        required: ['palette'],
      },
    },
  },
  {
    label: 'Проверка макета',
    handler: preflightCheckTool,
    definition: {
      name: 'preflight_check',
      description:
        'Проверить макет (preflight): контраст текста WCAG, мелкий кегль для 300 dpi и слои, выходящие за края артборда.',
      parameters: {
        type: 'object',
        properties: {
          artboardId: {
            type: 'string',
            description: 'Опциональный ID артборда для проверки',
          },
        },
      },
    },
  },
  {
    label: 'Управление артбордами',
    handler: manageArtboardsTool,
    definition: {
      name: 'manage_artboards',
      description: 'Добавить (add), продублировать (duplicate), изменить (update) или удалить (delete) артборд.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'duplicate', 'update', 'delete'] },
          artboardId: { type: 'string', description: 'id артборда (по умолчанию активный)' },
          name: { type: 'string' },
          width: { type: 'number', description: '64..16000 px' },
          height: { type: 'number', description: '64..16000 px' },
          background: { type: 'string', description: 'hex #rrggbb' },
          x: { type: 'number' },
          y: { type: 'number' },
          includeLayers: { type: 'boolean', description: 'Для duplicate: копировать ли слои' },
        },
        required: ['action'],
      },
    },
  },
  {
    label: 'Направляющие и сетка',
    handler: manageGuidesTool,
    definition: {
      name: 'manage_guides',
      description: 'Добавить направляющую (add), построить модульную сетку (grid) или очистить (clear).',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'grid', 'clear'] },
          orientation: { type: 'string', enum: ['horizontal', 'vertical'] },
          position: { type: 'number', description: 'Координата для action=add' },
          columns: { type: 'integer', description: 'Число колонок для action=grid' },
          rows: { type: 'integer', description: 'Число строк для action=grid' },
          margin: { type: 'number', description: 'Отступ от краёв артборда, px' },
          gutter: { type: 'number', description: 'Межколонник, px' },
          replace: { type: 'boolean', description: 'Очистить старые перед сеткой (по умолчанию true)' },
        },
        required: ['action'],
      },
    },
  },
  {
    label: 'Свотчи палитры',
    handler: manageSwatchesTool,
    definition: {
      name: 'manage_swatches',
      description: 'Добавить (add), обновить (update) или удалить (remove) цвета палитры документа.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['add', 'update', 'remove'] },
          color: { type: 'string', description: 'hex #rrggbb' },
          colors: { type: 'array', items: { type: 'string' }, description: 'Массив hex-цветов для add' },
          name: { type: 'string' },
          swatchId: { type: 'string' },
          global: { type: 'boolean' },
        },
        required: ['action'],
      },
    },
  },
];
