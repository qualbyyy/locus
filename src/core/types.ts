import type { CmykColor } from './colorCmyk';

export type ToolType =
  | 'select'
  | 'hand'
  | 'zoom'
  | 'node'
  | 'frame'
  | 'pen'
  | 'line'
  | 'blob'
  | 'text'
  | 'eyedropper'
  | 'shapeBuilder'
  | 'pencil'
  | 'knife';

export type SmartShapePreset =
  | 'ellipse'
  | 'rect'
  | 'polygon'
  | 'star'
  | 'capsule'
  | 'blob';

export interface SmartShapeOptions {
  preset: SmartShapePreset;
  points: number;           // 3..24 (для blob, polygon, star)
  wobble: number;           // 0..1 (для blob)
  cornerRadius: number;     // px (для rect)
  innerRadiusRatio: number; // 0.1..0.9 (для star)
  styleMode?: 'fill' | 'outline';
  strokeWidth?: number;     // px (для режима контура)
}

export interface Point2D {
  x: number;
  y: number;
}

export interface AnchorPoint {
  x: number;
  y: number;
  handleIn: Point2D;  // Смещение относительно (x, y)
  handleOut: Point2D; // Смещение относительно (x, y)
  smooth: boolean;
}

export interface SubPath {
  closed: boolean;
  anchors: AnchorPoint[]; // В локальных координатах относительно центра (0, 0) PathLayer
}

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export interface GradientStop {
  offset: number;   // 0..1
  color: string;    // '#rrggbb'
  opacity?: number; // 0..1, по умолчанию 1
}

export interface GradientPaint {
  kind: 'linear' | 'radial';
  stops: GradientStop[]; // >= 2, отсортированы по offset
  /** Нормализованные координаты (0..1) относительно локального bbox слоя (могут выходить за 0..1). */
  start: Point2D;
  end: Point2D;
}

export type Paint = string | GradientPaint;

export type StrokeAlign = 'center' | 'inside' | 'outside';

export type StrokeMarkerType = 'arrow' | 'triangle' | 'circle' | 'square';

export interface StrokeMarker {
  type: StrokeMarkerType;
  /** Положительный масштаб относительно толщины обводки (по умолчанию 1). */
  scale?: number;
}

export interface StrokeStyle {
  color: Paint;
  width: number;
  lineCap?: 'butt' | 'round' | 'square';
  lineJoin?: 'miter' | 'round' | 'bevel';
  dashArray?: number[];
  dashOffset?: number;
  strokeAlign?: StrokeAlign;
  startMarker?: StrokeMarker;
  endMarker?: StrokeMarker;
}

export type WarpStyle =
  | 'flag'
  | 'wave'
  | 'arc'
  | 'arch'
  | 'bulge'
  | 'fisheye'
  | 'twist'
  | 'squeeze'
  | 'rise';

export interface WarpEffect {
  style: WarpStyle;
  bend: number;     // -100..100
  distortH: number; // -100..100
  distortV: number; // -100..100
}

export type DistortEffect =
  | { kind: 'zigzag'; size: number; ridges: number; smooth: boolean }
  | { kind: 'roughen'; size: number; detail: number; seed: number }
  | { kind: 'roundCorners'; radius: number }
  | { kind: 'puckerBloat'; amount: number } // -100..100%
  | { kind: 'tweak'; amountX: number; amountY: number; seed: number }
  | { kind: 'scribble'; angle: number; spacing: number; variation: number; seed: number };

export interface LiveTransformEffect {
  copies: number; // 1..24
  moveX: number;
  moveY: number;
  scaleX: number; // % 25..200
  scaleY: number; // % 25..200
  rotate: number; // deg -180..180
}

export interface LiveOffsetEffect {
  distance: number; // -80..80 px
  join: 'miter' | 'round' | 'bevel';
  keepOriginal: boolean;
}

export interface Effect3D {
  kind: 'rotate' | 'extrude';
  rotateX: number;     // -75..75 deg
  rotateY: number;     // -75..75 deg
  rotateZ: number;     // -180..180 deg
  perspective: number; // 0..100
  depth: number;       // 0..120 px
  shade: number;       // 0..1
}

export interface DropShadowEffect {
  color: string;
  opacity: number; // 0..1
  offsetX: number;
  offsetY: number;
  blur: number;
}

export interface OuterGlowEffect {
  color: string;
  opacity: number; // 0..1
  blur: number;
}

export interface InnerGlowEffect {
  color: string;
  opacity: number; // 0..1
  blur: number;
  source: 'edge' | 'center';
}

export interface FeatherEffect {
  radius: number; // 1..80 px
}

export interface GrainEffect {
  intensity: number; // 0..100
  size: number;      // 1..6 px
  monochrome: boolean;
  seed: number;
}

export interface PosterizeEffect {
  levels: number; // 2..16
}

export interface DuotoneEffect {
  shadowColor: string;
  highlightColor: string;
  intensity: number; // 0..1
}

export interface MotionBlurEffect {
  amount: number; // 1..100 px
  angle: number;  // 0..360 deg
}

export interface ColorAdjustEffect {
  brightness: number; // -100..100
  contrast: number;   // -100..100
  saturate: number;   // -100..100
  hue: number;        // -180..180 deg
}

export interface LayerEffects {
  warp?: WarpEffect;
  distort?: DistortEffect;
  liveTransform?: LiveTransformEffect;
  liveOffset?: LiveOffsetEffect;
  effect3d?: Effect3D;
  blur?: number; // px, 0..150
  motionBlur?: MotionBlurEffect;
  dropShadow?: DropShadowEffect;
  innerShadow?: DropShadowEffect;
  outerGlow?: OuterGlowEffect;
  innerGlow?: InnerGlowEffect;
  feather?: FeatherEffect;
  grain?: GrainEffect;
  posterize?: PosterizeEffect;
  duotone?: DuotoneEffect;
  colorAdjust?: ColorAdjustEffect;
}

export interface PaintEntry {
  id: string;
  paint: Paint;
  visible: boolean;
  opacity: number; // 0..1
  colorStyleId?: string;
}

export interface StrokeEntry {
  id: string;
  stroke: StrokeStyle;
  visible: boolean;
  opacity: number; // 0..1
  colorStyleId?: string;
}

export type HorizontalConstraint = 'left' | 'right' | 'left-right' | 'center' | 'scale';
export type VerticalConstraint = 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale';

export interface LayerConstraints {
  horizontal: HorizontalConstraint;
  vertical: VerticalConstraint;
}

export type CornerRadius = number | [number, number, number, number]; // [tl, tr, br, bl]

export type LayoutSizing = 'fixed' | 'hug' | 'fill';

export interface AutoLayoutConfig {
  enabled: boolean;
  direction: 'horizontal' | 'vertical';
  gap: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  alignItems: 'start' | 'center' | 'end';
  justifyContent: 'start' | 'center' | 'end' | 'space-between';
  wrap?: boolean;
}

export interface InstanceOverride {
  text?: string;
  fill?: Paint | null;
  stroke?: StrokeStyle | null;
  visible?: boolean;
  opacity?: number;
  assetId?: string;
  crop?: ImageCrop;
}

export interface TextStyle {
  id: string;
  name: string;
  fontFamily: FontFamily;
  fontSize: number;
  fontWeight: FontWeight;
  fontFaceId?: string;
  fontAxes?: Record<string, number>;
  fontStyle?: FontStyle;
  lineHeight: number;
  letterSpacing?: number;
  textTransform?: TextTransform;
  underline?: boolean;
}

export interface ColorStyle {
  id: string;
  name: string;
  paint: Paint;
}

export interface ReviewPin {
  id: string;
  x: number;
  y: number;
  text: string;
  createdAt: string;
  resolved?: boolean;
}

export interface BaseLayer {
  id: string;
  name: string;
  type: 'path' | 'text' | 'image' | 'group' | 'frame' | 'instance';
  visible: boolean;
  locked: boolean;
  x: number;
  y: number;
  rotation: number;   // Градусы по часовой стрелке
  scaleX: number;
  scaleY: number;
  opacity: number;    // 0..1
  blendMode?: BlendMode;
  clipMaskId?: string; // ID PathLayer, который обрезает этот слой
  effects?: LayerEffects;
  constraints?: LayerConstraints;
  sizingX?: LayoutSizing;
  sizingY?: LayoutSizing;
  sourceId?: string; // ID исходного узла внутри мастер-компонента
}

export interface PathLayer extends BaseLayer {
  type: 'path';
  subpaths: SubPath[];
  fillRule: 'nonzero' | 'evenodd';
  fill: Paint | null;
  stroke: StrokeStyle | null;
  fills?: PaintEntry[];
  strokes?: StrokeEntry[];
  isClipMask?: boolean;
  cornerRadius?: CornerRadius;
  /** Optional stroke/fill paint order (e.g. 'stroke' for outlined text with stroke so stroke stays behind fill). */
  paintOrder?: 'fill' | 'stroke';
  /** Optional glyph-to-subpath boundary metadata for outlined text so per-letter ungrouping keeps multi-part glyphs (й, ё, i, !, ?) intact. */
  glyphGroups?: Array<{ char: string; count: number }>;
}

export type BuiltinFontFamily =
  | 'Lytkin'
  | 'Inter'
  | 'Manrope'
  | 'Golos Text'
  | 'Playfair Display'
  | 'JetBrains Mono'
  | 'Unbounded';

export type FontFamily = BuiltinFontFamily | (string & {});
export type FontWeight = number;
export type FontStyle = 'normal' | 'italic';

export type TextAlign = 'left' | 'center' | 'right' | 'justify';
export type TextTransform = 'none' | 'uppercase' | 'lowercase';

export interface TextStyleSpan {
  start: number;
  end: number;
  fill?: Paint;
  fontSize?: number;
  fontWeight?: FontWeight;
  fontFaceId?: string;
  fontAxes?: Record<string, number>;
  fontStyle?: FontStyle;
  fontFamily?: FontFamily;
  letterSpacing?: number;
  underline?: boolean;
  textTransform?: TextTransform;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  content: string;
  fontSize: number;
  fontFamily: FontFamily;
  fontWeight: FontWeight;
  fontFaceId?: string;
  fontAxes?: Record<string, number>;
  fontStyle?: FontStyle;
  lineHeight: number;     // По умолчанию 1.2
  letterSpacing?: number; // px, по умолчанию 0
  fill: Paint;
  stroke?: StrokeStyle | null;
  fills?: PaintEntry[];
  strokes?: StrokeEntry[];
  textStyleId?: string;
  align: TextAlign;
  textTransform?: TextTransform;
  underline?: boolean;
  boxHeight?: number;     // Только для рамки. Без высоты блок растёт вместе с текстом.
  boxWidth?: number;      // Если задано — автоперенос слов внутри ширины блока
  spans?: TextStyleSpan[]; // Локальные переопределения стиля (цвет, кегль, начертание) для фрагментов текста
  pathId?: string;
  pathOffset?: number;         // 0..100%
  pathFlip?: boolean;
  pathBaselineOffset?: number; // px, -200..200 (+ наружу/над контуром, - внутрь)
  pathStretch?: boolean;       // Равномерно распределить по длине контура
}

export interface ImageCrop {
  x: number;      // 0..1 от исходной ширины
  y: number;      // 0..1 от исходной высоты
  width: number;  // (0..1], x + width <= 1
  height: number; // (0..1], y + height <= 1
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  assetId: string; // Ключ в AssetRegistry
  width: number;
  height: number;
  crop?: ImageCrop;
}

export interface GroupLayer extends BaseLayer {
  type: 'group';
  children: Layer[];
}

export interface FrameLayer extends BaseLayer {
  type: 'frame';
  width: number;
  height: number;
  fill: Paint | null;
  stroke: StrokeStyle | null;
  fills?: PaintEntry[];
  strokes?: StrokeEntry[];
  cornerRadius?: CornerRadius;
  clipContent: boolean;
  children: Layer[];
  autoLayout?: AutoLayoutConfig;
  isComponent?: boolean;
}

export interface InstanceLayer extends BaseLayer {
  type: 'instance';
  masterId: string;
  width: number;
  height: number;
  fill?: Paint | null;
  stroke?: StrokeStyle | null;
  fills?: PaintEntry[];
  strokes?: StrokeEntry[];
  cornerRadius?: CornerRadius;
  clipContent?: boolean;
  overrides?: Record<string, InstanceOverride>;
  children: Layer[];
}

export type Layer =
  | PathLayer
  | TextLayer
  | ImageLayer
  | GroupLayer
  | FrameLayer
  | InstanceLayer;

export interface LayoutGrid {
  enabled: boolean;
  columns: number;    // 1..24
  gutter: number;     // межколонник (px)
  marginX: number;    // боковые поля (px)
  marginY: number;    // верхнее/нижнее поля (px)
  color: string;      // оттенок сетки
}

export interface FoldLine {
  axis: 'x' | 'y';
  offsetMm: number;
}

export type CompositionOverlay = 'none' | 'thirds' | 'golden' | 'diagonals';

export interface Artboard {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  background: string;
  layoutGrid?: LayoutGrid;
  foldLines?: FoldLine[];
  compositionOverlay?: CompositionOverlay;
}

export interface Guide {
  id: string;
  orientation: 'horizontal' | 'vertical';
  position: number;
  /** Optional owning artboard ID so guides move with artboards in grid arrange & can be copied per artboard. */
  artboardId?: string;
}

export type DocumentUnit = 'px' | 'mm' | 'cm';

export interface PrintSettings {
  bleedMm: number;       // Вылеты под обрез (0, 2, 3, 5 мм)
  safeMarginMm: number;  // Охранная зона от края реза (обычно 3–5 мм)
  colorMode: 'rgb' | 'cmyk';
}

export interface ColorSwatch {
  id: string;
  name: string;        // «Фирменный синий», «Текст 100K»
  color: string;       // уникальный '#rrggbb' среди глобальных свотчей
  cmyk?: CmykColor;    // точные печатные каналы (используются в CMYK PDF)
  global: boolean;     // при изменении обновляет все совпадения в сцене
}

export interface WorkTelemetry {
  activeSeconds: number;
  commandCount: number;
  importedExternalVector: boolean;
}

export interface SceneSnapshot {
  id: string;
  name: string;
  createdAt: number;
  data: {
    width: number;
    height: number;
    dpi: number;
    background: string;
    unit?: DocumentUnit;
    print?: PrintSettings;
    artboards?: Artboard[];
    swatches?: ColorSwatch[];
    colorStyles?: ColorStyle[];
    textStyles?: TextStyle[];
    guides?: Guide[];
    reviewPins?: ReviewPin[];
    layers: Layer[];
  };
}

export interface Scene {
  version: 1;
  name: string;
  width: number;
  height: number;
  dpi: number;       // 72 по умолчанию, 300 для A4 Print
  background: string;
  unit?: DocumentUnit;
  print?: PrintSettings;
  swatches?: ColorSwatch[];
  colorStyles?: ColorStyle[];
  textStyles?: TextStyle[];
  artboards?: Artboard[];
  guides?: Guide[];
  reviewPins?: ReviewPin[];
  snapshots?: SceneSnapshot[];
  telemetry?: WorkTelemetry;
  layers: Layer[];   // Порядок отрисовки: снизу вверх (0 = самый нижний слой)
}

export interface DocumentPreset {
  id: string;
  label: string;
  width: number;
  height: number;
  dpi: number;
  unit?: DocumentUnit;
  print?: PrintSettings;
  foldLines?: FoldLine[];
  category?: 'digital' | 'ui' | 'print';
}

export interface AssetEntry {
  id: string;
  name: string;
  mimeType: string;
  blob: Blob;
  objectUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

export type AIProviderType = 'gemini' | 'anthropic' | 'ollama' | 'openai';

export interface AIConfig {
  provider: AIProviderType;
  geminiApiKey: string;
  geminiModel: string;     // по умолчанию 'gemini-4-hydrogen'
  anthropicApiKey: string;
  anthropicModel: string;  // по умолчанию 'claude-haiku-5-5'
  ollamaBaseUrl: string;   // по умолчанию 'http://localhost:11434'
  ollamaModel: string;     // по умолчанию 'qwen3.8'
  openaiBaseUrl: string;   // например 'https://api.openai.com/v1' или 'https://api.deepseek.com/v1'
  openaiApiKey: string;
  openaiModel: string;     // по умолчанию 'gpt-6-luna'
}

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SelectedNodeRef {
  layerId: string;
  subpathIndex: number;
  anchorIndex: number;
}

export const DOCUMENT_PRESETS: DocumentPreset[] = [
  {
    id: 'square',
    label: 'Square Post (Telegram / Instagram)',
    width: 1080,
    height: 1080,
    dpi: 72,
    category: 'digital',
  },
  {
    id: 'portrait_4_5',
    label: 'Портретный пост 4:5 (VK / Instagram)',
    width: 1080,
    height: 1350,
    dpi: 72,
    category: 'digital',
  },
  {
    id: 'stories',
    label: 'Stories / Reels',
    width: 1080,
    height: 1920,
    dpi: 72,
    category: 'digital',
  },
  {
    id: 'desktop',
    label: 'Desktop / YouTube',
    width: 1920,
    height: 1080,
    dpi: 72,
    category: 'digital',
  },
  {
    id: 'presentation_16_9',
    label: 'Слайд 16:9 (Презентация)',
    width: 1920,
    height: 1080,
    dpi: 72,
    category: 'digital',
  },
  {
    id: 'iphone_16',
    label: 'iPhone 16',
    width: 393,
    height: 852,
    dpi: 72,
    category: 'ui',
  },
  {
    id: 'android_compact',
    label: 'Android',
    width: 360,
    height: 800,
    dpi: 72,
    category: 'ui',
  },
  {
    id: 'ipad_air',
    label: 'iPad / Планшет',
    width: 834,
    height: 1194,
    dpi: 72,
    category: 'ui',
  },
  {
    id: 'web_desktop',
    label: 'Web Desktop',
    width: 1440,
    height: 900,
    dpi: 72,
    category: 'ui',
  },
  {
    id: 'a4',
    label: 'Афиша / Листовка A4 (210×297 мм)',
    width: 2480,
    height: 3508,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
  },
  {
    id: 'euro_booklet',
    label: 'Евробуклет 297×210 мм (3 фальца / 2 бига)',
    width: 3508,
    height: 2480,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    foldLines: [
      { axis: 'x', offsetMm: 99 },
      { axis: 'x', offsetMm: 198 },
    ],
  },
  {
    id: 'a4_bifold',
    label: 'Лифлет A4 пополам (297×210 мм)',
    width: 3508,
    height: 2480,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
    foldLines: [{ axis: 'x', offsetMm: 148.5 }],
  },
  {
    id: 'business_card_ru',
    label: 'Визитка РФ (90×50 мм)',
    width: 1063,
    height: 591,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 2, safeMarginMm: 4, colorMode: 'cmyk' },
  },
  {
    id: 'euro_flyer',
    label: 'Еврофлаер / Листовка (99×210 мм)',
    width: 1169,
    height: 2480,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
  },
  {
    id: 'a5_print',
    label: 'Открытка / Флаер A5 (148×210 мм)',
    width: 1748,
    height: 2480,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
  },
  {
    id: 'a3_print',
    label: 'Плакат / Афиша A3 (297×420 мм)',
    width: 3508,
    height: 4961,
    dpi: 300,
    unit: 'mm',
    category: 'print',
    print: { bleedMm: 3, safeMarginMm: 5, colorMode: 'cmyk' },
  },
];

export const UI_SCREEN_PRESETS: DocumentPreset[] = DOCUMENT_PRESETS.filter(
  (p) => p.category === 'ui'
);

export function createDefaultScene(
  init?: Partial<Pick<Scene, 'name' | 'width' | 'height' | 'dpi' | 'background' | 'unit' | 'print'>> & {
    screenCount?: number;
    foldLines?: FoldLine[];
  }
): Scene {
  const width = init?.width ?? 1080;
  const height = init?.height ?? 1080;
  const background = init?.background ?? '#ffffff';
  const count = Math.max(1, Math.min(8, Math.round(init?.screenCount ?? 1)));
  const clonedFolds =
    init?.foldLines && init.foldLines.length > 0
      ? init.foldLines.map((f) => ({ ...f }))
      : undefined;
  const artboards: Artboard[] | undefined =
    count > 1
      ? Array.from({ length: count }, (_, idx) => ({
          id: idx === 0 ? 'artboard_1' : `artboard_${idx + 1}`,
          name: `Экран ${idx + 1}`,
          x: idx * (width + 80),
          y: 0,
          width,
          height,
          background,
          ...(clonedFolds ? { foldLines: clonedFolds.map((f) => ({ ...f })) } : {}),
        }))
      : clonedFolds
        ? [
            {
              id: 'artboard_1',
              name: 'Артборд 1',
              x: 0,
              y: 0,
              width,
              height,
              background,
              foldLines: clonedFolds,
            },
          ]
        : undefined;

  return {
    version: 1,
    name: init?.name?.trim() || 'Без названия',
    width,
    height,
    dpi: init?.dpi ?? 72,
    background,
    ...(init?.unit !== undefined ? { unit: init.unit } : {}),
    ...(init?.print !== undefined ? { print: { ...init.print } } : {}),
    ...(artboards ? { artboards } : {}),
    layers: [],
  };
}
