import { PRIMARY_ARTBOARD_ID } from '../core/artboards';
import type { PathLayer, Scene, TextLayer } from '../core/types';
import { mmToPx } from '../core/units';
import type { LocusTask } from './taskTypes';

function makeRectPath(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string
): PathLayer {
  const hw = w / 2;
  const hh = h / 2;
  return {
    id,
    name,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    fill,
    fillRule: 'nonzero',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

function makeTextLayer(
  id: string,
  name: string,
  x: number,
  y: number,
  content: string,
  fontSize: number,
  fill: string,
  fontWeight: 400 | 700 = 400,
  boxWidth?: number
): TextLayer {
  return {
    id,
    name,
    type: 'text',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    content,
    fontSize,
    fontFamily: 'Inter',
    fontWeight,
    letterSpacing: 0,
    lineHeight: 1.25,
    fill,
    align: 'left',
    ...(boxWidth ? { boxWidth } : {}),
  };
}

const cardW = mmToPx(90, 300);
const cardH = mmToPx(50, 300);

const businessCardStarter: Scene = {
  version: 1,
  name: 'Визитка — задание',
  width: cardW,
  height: cardH,
  dpi: 300,
  background: '#ffffff',
  unit: 'mm',
  print: {
    bleedMm: 0,
    safeMarginMm: 4,
    colorMode: 'cmyk',
  },
  swatches: [
    { id: 'sw_black', name: 'Текст 100% Black', color: '#000000', cmyk: { c: 0, m: 0, y: 0, k: 100 }, global: true },
    { id: 'sw_accent', name: 'Акцент', color: '#1d4ed8', global: true },
  ],
  artboards: [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Визитка 90×50',
      x: 0,
      y: 0,
      width: cardW,
      height: cardH,
      background: '#ffffff',
    },
  ],
  layers: [],
};

const a4W = mmToPx(210, 300);
const a4H = mmToPx(297, 300);

const posterStarter: Scene = {
  version: 1,
  name: 'Афиша A4 — задание',
  width: a4W,
  height: a4H,
  dpi: 300,
  background: '#fafaf9',
  unit: 'mm',
  print: {
    bleedMm: 3,
    safeMarginMm: 10,
    colorMode: 'cmyk',
  },
  artboards: [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Афиша A4',
      x: 0,
      y: 0,
      width: a4W,
      height: a4H,
      background: '#fafaf9',
      layoutGrid: {
        enabled: true,
        columns: 12,
        gutter: 32,
        marginX: 120,
        marginY: 120,
        color: '#ef4444',
      },
    },
  ],
  layers: [],
};

const logoStarter: Scene = {
  version: 1,
  name: 'Логотип — задание',
  width: 1000,
  height: 1000,
  dpi: 300,
  background: '#ffffff',
  unit: 'px',
  swatches: [
    { id: 'sw_logo_1', name: 'Основной', color: '#0f172a', global: true },
    { id: 'sw_logo_2', name: 'Акцент', color: '#f97316', global: true },
  ],
  artboards: [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Монтажная область',
      x: 0,
      y: 0,
      width: 1000,
      height: 1000,
      background: '#ffffff',
    },
  ],
  layers: [],
};

const prepressFixW = mmToPx(148, 72);
const prepressFixH = mmToPx(210, 72);

const prepressFixStarter: Scene = {
  version: 1,
  name: 'Флаер A5 — исправление',
  width: prepressFixW,
  height: prepressFixH,
  dpi: 72,
  background: '#ffffff',
  unit: 'mm',
  print: {
    bleedMm: 0,
    safeMarginMm: 5,
    colorMode: 'cmyk',
  },
  artboards: [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Флаер A5',
      x: 0,
      y: 0,
      width: prepressFixW,
      height: prepressFixH,
      background: '#ffffff',
    },
  ],
  layers: [
    makeRectPath('bg_panel', 'Подложка', prepressFixW / 2, prepressFixH / 2, prepressFixW - 40, prepressFixH - 40, '#e5e7eb'),
    makeTextLayer(
      'title_edge',
      'Заголовок у края',
      prepressFixW / 2,
      10,
      'ВЫСТАВКА ПЛАКАТА',
      28,
      '#9ca3af',
      700
    ),
    makeTextLayer(
      'body_rich_black',
      'Мелкий текст',
      prepressFixW / 2,
      prepressFixH / 2,
      'Вход свободный с 12:00 до 20:00',
      11,
      '#111111',
      400,
      260
    ),
  ],
};

export const BUILTIN_TASKS: LocusTask[] = [
  {
    version: 1,
    id: 'builtin_card_90x50',
    title: 'Визитка 90×50 мм к печати',
    course: 'Допечатная подготовка',
    author: 'Locus',
    brief:
      'Сверстайте двустороннюю или одностороннюю визитку 90×50 мм при 300 DPI. Включите вылеты под обрез от 2 мм, добавьте минимум 3 слоя (фон, логотип, контакты) и убедитесь, что в проверке к печати нет ошибок.',
    starterScene: businessCardStarter,
    criteria: [
      {
        id: 'card_size',
        title: 'Формат артборда 90×50 мм',
        kind: 'artboard_size_mm',
        params: { widthMm: 90, heightMm: 50, toleranceMm: 1 },
      },
      {
        id: 'card_dpi',
        title: 'Разрешение не ниже 300 DPI',
        kind: 'min_dpi',
        params: { minDpi: 300 },
      },
      {
        id: 'card_bleed',
        title: 'Вылеты под обрез от 2 мм',
        kind: 'bleed_required',
        params: { minBleedMm: 2 },
      },
      {
        id: 'card_layers',
        title: 'Минимум 3 графических/текстовых слоя',
        kind: 'min_layers',
        params: { count: 3 },
      },
      {
        id: 'card_preflight',
        title: 'Проверка к печати без ошибок',
        kind: 'preflight_no_errors',
      },
    ],
  },
  {
    version: 1,
    id: 'builtin_poster_a4',
    title: 'Афиша A4 по 12-колонной сетке',
    course: 'Типографика и композиция',
    author: 'Locus',
    brief:
      'Оформите афишу формата A4 (210×297 мм, 300 DPI) с опорой на 12-колонную модульную сетку. Используйте минимум 4 слоя (фон, крупный заголовок, текстовый блок, акцентный знак) и заложите вылеты под обрез от 3 мм.',
    starterScene: posterStarter,
    criteria: [
      {
        id: 'poster_size',
        title: 'Формат A4 (210×297 мм)',
        kind: 'artboard_size_mm',
        params: { widthMm: 210, heightMm: 297, toleranceMm: 1 },
      },
      {
        id: 'poster_dpi',
        title: 'Печатное качество от 300 DPI',
        kind: 'min_dpi',
        params: { minDpi: 300 },
      },
      {
        id: 'poster_bleed',
        title: 'Вылеты под обрез от 3 мм',
        kind: 'bleed_required',
        params: { minBleedMm: 3 },
      },
      {
        id: 'poster_layers',
        title: 'Минимум 4 слоя композиции',
        kind: 'min_layers',
        params: { count: 4 },
      },
      {
        id: 'poster_grid_selfcheck',
        title: 'Заголовок и наборный блок выровнены по колонкам сетки',
        kind: 'custom_checklist',
      },
    ],
  },
  {
    version: 1,
    id: 'builtin_vector_logo',
    title: 'Векторный логотип (до 3 цветов, текст в кривых)',
    course: 'Фирменный стиль',
    author: 'Locus',
    brief:
      'Создайте знак и шрифтовую часть логотипа не более чем в 3 цветах. Перед сдачей переведите весь текст в кривые (контуры) через кнопку «В кривые» в инспекторе текста, чтобы макет не зависел от шрифтов.',
    starterScene: logoStarter,
    criteria: [
      {
        id: 'logo_layers',
        title: 'Минимум 2 векторных объекта в знаке',
        kind: 'min_layers',
        params: { count: 2 },
      },
      {
        id: 'logo_colors',
        title: 'Не более 3 цветов в макете',
        kind: 'swatches_limit',
        params: { maxColors: 3 },
      },
      {
        id: 'logo_outlined',
        title: 'Весь текст переведён в кривые',
        kind: 'text_outlined',
      },
    ],
  },
  {
    version: 1,
    id: 'builtin_prepress_fix',
    title: 'Допечатная правка готового макета A5',
    course: 'Допечатная подготовка',
    author: 'Locus',
    brief:
      'В стартовом флаере A5 допущены типовые ошибки: низкое разрешение 72 DPI, нулевые вылеты, заголовок стоит слишком близко к краю и имеет низкий контраст, а мелкий текст набран составным чёрным. Откройте «Проверку к печати» и доведите макет до готовности.',
    starterScene: prepressFixStarter,
    criteria: [
      {
        id: 'fix_dpi',
        title: 'Повысить разрешение до 300 DPI',
        kind: 'min_dpi',
        params: { minDpi: 300 },
      },
      {
        id: 'fix_bleed',
        title: 'Задать вылеты под обрез от 2 мм',
        kind: 'bleed_required',
        params: { minBleedMm: 2 },
      },
      {
        id: 'fix_preflight',
        title: 'Исправить все ошибки проверки к печати',
        kind: 'preflight_no_errors',
      },
      {
        id: 'fix_black_check',
        title: 'Мелкий текст переведён в чистый 100% Black',
        kind: 'custom_checklist',
      },
    ],
  },
];
