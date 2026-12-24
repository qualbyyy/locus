export type ContextMenuArea =
  | 'canvas'
  | 'layer'
  | 'toolbar'
  | 'topbar'
  | 'app'
  | 'editable';

export type ContextMenuActionId =
  | 'paste'
  | 'selectAll'
  | 'deselect'
  | 'cut'
  | 'copy'
  | 'copySvg'
  | 'copyPng'
  | 'exportSelection'
  | 'duplicate'
  | 'delete'
  | 'group'
  | 'ungroup'
  | 'bringToFront'
  | 'bringForward'
  | 'sendBackward'
  | 'sendToBack'
  | 'recolor'
  | 'ai'
  | 'toolbarLeft'
  | 'toolbarRight'
  | 'toolbarFloat'
  | 'toolbarFlipOrientation'
  | 'toggleToolbar'
  | 'toggleLayers'
  | 'toggleInspector'
  | 'resetLayout'
  | 'openSettings';

export interface ContextMenuTarget {
  area: ContextMenuArea;
  layerIds: string[];
  hasCopiedLayers: boolean;
  hasGroupSelected?: boolean;
  hasCompoundPathSelected?: boolean;
  hasOutlinedTextSelected?: boolean;
  aiDisabled?: boolean;
  toolbarPosition?: 'left' | 'right' | 'floating';
  toolbarOrientation?: 'vertical' | 'horizontal';
  showToolbar?: boolean;
  showLayers?: boolean;
  showInspector?: boolean;
}

export interface ContextMenuItem {
  id: ContextMenuActionId;
  label: string;
  disabled?: boolean;
  separatorBefore?: boolean;
  emphasis?: 'normal' | 'accent';
}

export type ContextMenuModel = ContextMenuItem[];

export type ContextMenuActionKind = 'clipboard' | 'scene' | 'selection' | 'ai' | 'ui';

export const CONTEXT_MENU_ACTION_KINDS: Record<ContextMenuActionId, ContextMenuActionKind> = {
  cut: 'clipboard',
  copy: 'clipboard',
  copySvg: 'clipboard',
  copyPng: 'clipboard',
  paste: 'clipboard',
  selectAll: 'selection',
  deselect: 'selection',
  duplicate: 'scene',
  delete: 'scene',
  group: 'scene',
  ungroup: 'scene',
  bringToFront: 'scene',
  bringForward: 'scene',
  sendBackward: 'scene',
  sendToBack: 'scene',
  recolor: 'scene',
  exportSelection: 'scene',
  ai: 'ai',
  toolbarLeft: 'ui',
  toolbarRight: 'ui',
  toolbarFloat: 'ui',
  toolbarFlipOrientation: 'ui',
  toggleToolbar: 'ui',
  toggleLayers: 'ui',
  toggleInspector: 'ui',
  resetLayout: 'ui',
  openSettings: 'ui',
};

export function isObjectContextAction(action: ContextMenuActionId): boolean {
  return CONTEXT_MENU_ACTION_KINDS[action] === 'scene' || action === 'ai';
}

export function buildContextMenuModel(target: ContextMenuTarget): ContextMenuModel {
  if (target.area === 'editable') {
    return [
      { id: 'cut', label: 'Вырезать' },
      { id: 'copy', label: 'Копировать' },
      { id: 'paste', label: 'Вставить' },
      { id: 'selectAll', label: 'Выделить всё', separatorBefore: true },
    ];
  }

  if (target.area === 'toolbar') {
    return [
      {
        id: 'toolbarLeft',
        label: 'Закрепить слева',
        disabled: target.toolbarPosition === 'left',
      },
      {
        id: 'toolbarRight',
        label: 'Закрепить справа',
        disabled: target.toolbarPosition === 'right',
      },
      {
        id: 'toolbarFloat',
        label: 'Плавающая панель',
        disabled: target.toolbarPosition === 'floating',
      },
      ...(target.toolbarPosition === 'floating'
        ? [
            {
              id: 'toolbarFlipOrientation' as const,
              label:
                target.toolbarOrientation === 'horizontal'
                  ? 'Повернуть вертикально'
                  : 'Повернуть горизонтально',
            },
          ]
        : []),
      {
        id: 'toggleToolbar',
        label: 'Скрыть панель инструментов',
        separatorBefore: true,
      },
      { id: 'resetLayout', label: 'Сбросить расстановку панелей' },
    ];
  }

  if (target.area === 'topbar') {
    return [
      {
        id: 'toggleToolbar',
        label: target.showToolbar
          ? 'Скрыть панель инструментов'
          : 'Показать панель инструментов',
      },
      {
        id: 'toggleLayers',
        label: target.showLayers ? 'Скрыть панель слоёв' : 'Показать панель слоёв',
      },
      {
        id: 'toggleInspector',
        label: target.showInspector ? 'Скрыть инспектор' : 'Показать инспектор',
      },
      {
        id: 'resetLayout',
        label: 'Сбросить расстановку панелей',
        separatorBefore: true,
      },
      {
        id: 'openSettings',
        label: 'Настройки…',
        separatorBefore: true,
      },
    ];
  }

  if (target.layerIds.length > 0) {
    return [
      { id: 'cut', label: 'Вырезать' },
      { id: 'copy', label: 'Копировать' },
      { id: 'copySvg', label: 'Копировать как SVG' },
      { id: 'copyPng', label: 'Копировать как PNG' },
      { id: 'duplicate', label: 'Дублировать' },
      { id: 'delete', label: 'Удалить', separatorBefore: true },
      { id: 'group', label: 'Сгруппировать', separatorBefore: true },
      ...(target.hasGroupSelected
        ? [{ id: 'ungroup' as const, label: 'Разгруппировать' }]
        : target.hasOutlinedTextSelected
          ? [{ id: 'ungroup' as const, label: 'Разгруппировать по буквам' }]
          : target.hasCompoundPathSelected
            ? [{ id: 'ungroup' as const, label: 'Разгруппировать контуры' }]
            : []),
      { id: 'bringToFront', label: 'На передний план', separatorBefore: true },
      { id: 'bringForward', label: 'Переместить вперёд' },
      { id: 'sendBackward', label: 'Переместить назад' },
      { id: 'sendToBack', label: 'На задний план' },
      { id: 'recolor', label: 'Перекрасить макет…', separatorBefore: true },
      { id: 'exportSelection', label: 'Экспорт выделенного (PNG/JPG/WebP)…' },
      ...(target.aiDisabled
        ? []
        : [
            {
              id: 'ai' as const,
              label: 'ИИ…',
              disabled: false,
              separatorBefore: true,
              emphasis: 'accent' as const,
            },
          ]),
    ];
  }

  return [
    { id: 'paste', label: 'Вставить', disabled: !target.hasCopiedLayers },
    { id: 'selectAll', label: 'Выделить всё', separatorBefore: true },
    { id: 'deselect', label: 'Снять выделение' },
    { id: 'recolor', label: 'Перекрасить макет…', separatorBefore: true },
  ];
}

type EditableElement = HTMLInputElement | HTMLTextAreaElement | HTMLElement;

type TextAction = Extract<
  ContextMenuActionId,
  'cut' | 'copy' | 'paste' | 'selectAll'
>;

function isTextControl(element: EditableElement): element is HTMLInputElement | HTMLTextAreaElement {
  return element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
}

function replaceSelectedText(element: EditableElement, text: string): void {
  if (isTextControl(element)) {
    const start = element.selectionStart ?? element.value.length;
    const end = element.selectionEnd ?? start;
    const nextValue = `${element.value.slice(0, start)}${text}${element.value.slice(end)}`;
    const proto =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (nativeSetter) {
      nativeSetter.call(element, nextValue);
    } else {
      element.value = nextValue;
    }
    const caret = start + text.length;
    element.setSelectionRange(caret, caret);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }

  document.execCommand('insertText', false, text);
}

export async function runTextContextAction(
  action: TextAction,
  element: EditableElement
): Promise<void> {
  element.focus();

  if (action === 'paste') {
    try {
      const text = await globalThis.navigator?.clipboard?.readText?.();
      if (typeof text === 'string') replaceSelectedText(element, text);
    } catch {
      // Clipboard permissions may be unavailable outside a user gesture.
    }
    return;
  }

  const command = action === 'selectAll' ? 'selectAll' : action;
  try {
    if (document.execCommand(command)) return;
  } catch {
    // Use the direct input fallback below.
  }

  if (action === 'selectAll' && isTextControl(element)) {
    element.select();
  }
}
