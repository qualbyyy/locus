import { PRIMARY_ARTBOARD_ID } from '../core/artboards';
import type { PathLayer, Scene, TextLayer } from '../core/types';
import { mmToPx } from '../core/units';
import { BUILTIN_TASKS } from './builtinTasks';
import type { LocusTask } from './taskTypes';

export type DemoPackageItem =
  | {
      kind: 'scene';
      id: string;
      title: string;
      subtitle: string;
      badges: string[];
      scene: Scene;
    }
  | {
      kind: 'task';
      id: string;
      title: string;
      subtitle: string;
      badges: string[];
      task: LocusTask;
    };

function rectLayer(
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

function textLayer(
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

const posterW = mmToPx(210, 300);
const posterH = mmToPx(297, 300);
const bleedPx = mmToPx(3, 300);

const demoPosterScene: Scene = {
  version: 1,
  name: 'Афиша выставки A4 (Демо)',
  width: posterW,
  height: posterH,
  dpi: 300,
  background: '#f8fafc',
  unit: 'mm',
  print: {
    bleedMm: 3,
    safeMarginMm: 5,
    colorMode: 'cmyk',
  },
  swatches: [
    { id: 'demo_sw_navy', name: 'Глубокий синий', color: '#0f172a', global: true },
    { id: 'demo_sw_coral', name: 'Акцент терракота', color: '#da7756', global: true },
    {
      id: 'demo_sw_k100',
      name: 'Текст 100% Black',
      color: '#000000',
      cmyk: { c: 0, m: 0, y: 0, k: 100 },
      global: true,
    },
  ],
  artboards: [
    {
      id: PRIMARY_ARTBOARD_ID,
      name: 'Плакат A4',
      x: 0,
      y: 0,
      width: posterW,
      height: posterH,
      background: '#f8fafc',
      layoutGrid: {
        enabled: true,
        columns: 12,
        gutter: 32,
        marginX: 140,
        marginY: 140,
        color: '#ef4444',
      },
    },
  ],
  layers: [
    rectLayer(
      'demo_bg_hero',
      'Шапка под обрез',
      posterW / 2,
      (1650 - bleedPx) / 2,
      posterW + bleedPx * 2,
      1650 + bleedPx,
      '#0f172a'
    ),
    rectLayer('demo_accent_bar', 'Акцентная плашка', 460, 1650, 640, 56, '#da7756'),
    textLayer(
      'demo_title',
      'Заголовок выставки',
      920,
      540,
      'ШРИФТ И ФОРМА\nПОКАЗ РАБОТ',
      148,
      '#ffffff',
      700,
      1560
    ),
    textLayer(
      'demo_body',
      'Основной абзац',
      940,
      2040,
      'Ежегодный просмотр проектов студентов отделения графического дизайна: типографика, плакат, многостраничная вёрстка и подготовка макетов в типографию.',
      46,
      '#000000',
      400,
      1600
    ),
    // Намеренно задан составной чёрный #111111 для демонстрации 1-клик исправления в Preflight
    textLayer(
      'demo_rich_black_note',
      'Подпись (составной чёрный)',
      740,
      2740,
      'Вход свободный · Выставочный зал колледжа',
      38,
      '#111111',
      400,
      1200
    ),
    // Намеренно поставлен близко к нижнему обрезу для показа предупреждения охранной зоны
    textLayer(
      'demo_edge_badge',
      'Метка у края реза',
      2210,
      posterH - 22,
      'АУД. 304',
      32,
      '#0f172a',
      700
    ),
  ],
};

export const DEMO_ITEMS: DemoPackageItem[] = [
  {
    kind: 'scene',
    id: 'demo_poster_a4',
    title: 'Афиша выставки A4 — демо допечатной проверки',
    subtitle:
      'Готовый плакат A4 300 DPI с 12-колонной сеткой, глобальными цветами и 2 учебными ошибками для быстрого показа «Проверки к печати» и Печатного PDF.',
    badges: ['A4 · 300 DPI', 'CMYK + вылеты 3 мм', 'Сетка 12 колонок'],
    scene: demoPosterScene,
  },
  {
    kind: 'task',
    id: 'demo_practicum_a5',
    title: 'Практикум: допечатная правка флаера A5',
    subtitle:
      'Стартовый макет со списком критериев слева: студент исправляет DPI, вылеты и контраст по живому чек-листу и сдаёт работу в .locus преподавателю.',
    badges: ['.locus-task', '4 критерия', 'Сдача в .locus'],
    task: BUILTIN_TASKS[3],
  },
];
