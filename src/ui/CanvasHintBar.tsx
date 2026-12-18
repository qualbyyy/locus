import type { SmartShapePreset, ToolType } from '../core/types';

export function getToolHint(
  tool: ToolType,
  smartShapePreset: SmartShapePreset,
  selectedCount: number
): string {
  switch (tool) {
    case 'select':
      return selectedCount > 0
        ? 'Тяни — переместить · Alt + тяни — дублировать · Shift — ровно · Пробел + тяни — двигать холст'
        : 'Клик — выбрать слой · Пробел + тяни — двигать холст · Колесо — масштаб';
    case 'hand':
      return 'Тяни в любом месте — двигать холст · H или клик по Руке — вернуться к инструменту · Колесо — масштаб';
    case 'zoom':
      return 'Клик — приблизить · Alt + клик — отдалить · Рамка — увеличить область';
    case 'node':
      return 'Клик — выбрать узел · 2× клик по точке — удалить · Alt+2× — сгладить/угол · Delete — удалить';
    case 'frame':
      return 'Тяни — создать экран/фрейм · Удерживайте иконку на панели для готовых размеров';
    case 'pen':
      return 'Клик — острый угол · Клик и тяни — плавная дуга · Enter — завершить';
    case 'line':
      return 'Тяни — прямая линия · Shift — ровно по 45°';
    case 'pencil':
      return 'Рисуй линию от руки · Отпусти — контур сгладится автоматически';
    case 'blob':
      switch (smartShapePreset) {
        case 'rect':
          return 'Тяни — прямоугольник · Shift — ровный квадрат · Точка в углу — скруглить';
        case 'star':
          return 'Тяни — пятиконечная звезда · Shift — ровные пропорции';
        case 'polygon':
          return 'Тяни — многоугольник · Shift — ровно · Число сторон в Инспекторе';
        case 'capsule':
          return 'Тяни — капсула · Shift — ровные пропорции';
        case 'blob':
          return 'Тяни — органическая форма · Настройка плавности в Инспекторе';
        case 'ellipse':
        default:
          return 'Тяни — овал · Shift — ровный круг';
      }
    case 'shapeBuilder':
      return 'Проведи по пересекающимся фигурам, чтобы объединить · Alt + клик — вырезать кусок';
    case 'knife':
      return 'Проведи линию по фигуре, чтобы разрезать её на части';
    case 'text':
      return 'Клик — строка · Потяни рамку — блок с рыбой-текстом · 2× клик — редактировать';
    case 'eyedropper':
      return 'Клик — взять цвет заливки · Shift / Alt + клик — взять цвет обводки';
    default:
      return 'Пробел + тяни — двигать холст · Ctrl+Z — отменить';
  }
}

interface CanvasHintBarProps {
  activeTool: ToolType;
  smartShapePreset: SmartShapePreset;
  selectedCount: number;
}

export function CanvasHintBar({
  activeTool,
  smartShapePreset,
  selectedCount,
}: CanvasHintBarProps) {
  const hint = getToolHint(activeTool, smartShapePreset, selectedCount);
  return (
    <span
      key={hint}
      className="animate-fade-in hidden truncate text-[10.5px] text-paper-muted/90 md:inline"
    >
      {hint}
    </span>
  );
}
