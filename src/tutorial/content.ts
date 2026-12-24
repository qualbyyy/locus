import type { ShortcutActionId } from '../core/shortcuts';
import type { TutorialTargetId } from './targets';

export type TutorialChapterIcon =
  | 'start'
  | 'shapes'
  | 'select'
  | 'curves'
  | 'color'
  | 'text'
  | 'layers'
  | 'paths'
  | 'effects'
  | 'automation'
  | 'ai'
  | 'export'
  | 'education';

export interface TutorialStep {
  id: string;
  title: string;
  body: string;
  tip?: string;
  target?: TutorialTargetId;
  shortcutActionId?: ShortcutActionId;
}

export interface TutorialLesson {
  id: string;
  title: string;
  summary: string;
  durationMin: number;
  steps: TutorialStep[];
}

export interface TutorialChapter {
  id: string;
  title: string;
  summary: string;
  icon: TutorialChapterIcon;
  lessons: TutorialLesson[];
}

export const TUTORIAL_CHAPTERS: TutorialChapter[] = [
  {
    id: 'start',
    title: 'Старт',
    summary: 'Артборд, панели, зум и восстановление черновика.',
    icon: 'start',
    lessons: [
      {
        id: 'start.interface',
        title: 'Интерфейс за минуту',
        summary: 'Где холст, где инструменты и где свойства.',
        durationMin: 2,
        steps: [
          {
            id: 'start.interface.artboard',
            title: 'Артборд',
            body: 'Белый лист в центре — это артборд. Всё, что на нём, попадёт в экспорт; серое вокруг — рабочая область.',
            target: 'canvas.root',
          },
          {
            id: 'start.interface.panels',
            title: 'Панели и верхняя полоса',
            body: 'Слева тулбар и панель с вкладками «Слои / Ассеты / Задание / Проверка», справа Инспектор. Сверху — меню Locus, имя макета, контекстная панель активного инструмента, зум, настройки и кнопка «Экспорт». Панели можно скрыть кнопкой в шапке или через меню «Окно».',
            target: 'toolbar.root',
          },
          {
            id: 'start.interface.inspector',
            title: 'Инспектор',
            body: 'Нижняя правая панель показывает свойства выделенного. Без выделения там настройки артборда.',
            target: 'inspector.root',
          },
        ],
      },
      {
        id: 'start.navigate',
        title: 'Зум и панорама',
        summary: 'Двигаться по холсту, не теряя артборд.',
        durationMin: 2,
        steps: [
          {
            id: 'start.navigate.pan',
            title: 'Панорама',
            body: 'На тачпаде веди двумя пальцами по холсту. Мышью — зажми Space или среднюю кнопку и потяни.',
            target: 'canvas.root',
          },
          {
            id: 'start.navigate.zoom',
            title: 'Зум',
            body: 'Щипок двумя пальцами на тачпаде или колесо мыши над холстом меняют масштаб к курсору, не трогая интерфейс.',
            target: 'canvas.root',
          },
          {
            id: 'start.navigate.fit',
            title: 'Вписать артборд',
            body: 'Ctrl+0 вписывает артборд в окно, Ctrl+1 возвращает масштаб 100%, а двойной клик по пустому месту артборда сразу приближает его для работы.',
            shortcutActionId: 'view.fitArtboard',
            target: 'toolbar.fit',
          },
        ],
      },
      {
        id: 'start.drafts',
        title: 'Автосохранение и черновик',
        summary: 'Как не потерять макет при случайном закрытии.',
        durationMin: 2,
        steps: [
          {
            id: 'start.drafts.autosave',
            title: 'Тихое автосохранение',
            body: 'Locus автоматически сохраняет локальный черновик сцены каждые 45 секунд, если в документе есть правки.',
          },
          {
            id: 'start.drafts.restore',
            title: 'Восстановление при старте',
            body: 'Если приложение закрылось без сохранения, на стартовом экране появится карточка «Найден несохранённый черновик» с кнопкой «Восстановить».',
          },
          {
            id: 'start.drafts.settings',
            title: 'Настройки черновика',
            body: 'Отключить автосохранение, поменять интервал (15–300 сек) или восстановить последний черновик вручную можно в настройках.',
            shortcutActionId: 'app.openSettings',
            target: 'topbar.settings',
          },
        ],
      },
      {
        id: 'start.printSetup',
        title: 'Параметры листа и печать',
        summary: 'Единицы в мм/см, CMYK, вылеты, модульная сетка и линии сгиба.',
        durationMin: 3,
        steps: [
          {
            id: 'start.printSetup.units',
            title: 'Единицы и форматы',
            body: 'Без выделения Инспектор показывает настройки артборда: переключай единицы (px, мм, см) или выбирай готовые пресеты при старте — например «Визитка 90×50 мм», «Евробуклет 297×210 мм», «Афиша A4» или «Пост 1080×1080».',
            target: 'inspector.root',
          },
          {
            id: 'start.printSetup.cmyk',
            title: 'CMYK, вылеты и охранная зона',
            body: 'Включи «Полиграфия (CMYK)», чтобы задать 300 DPI, вылеты под обрез (мм) и безопасные поля. Рамки обреза и полей подсвечиваются на холсте и учитываются при проверке макета.',
            target: 'inspector.root',
          },
          {
            id: 'start.printSetup.gridFolds',
            title: 'Сетка, композиция, сгибы и Trim View',
            body: 'Секция «Модульная сетка» строит колонки, «Композиция» включает сетку третей/золотое сечение/диагонали, «Разложить сеткой» выравнивает артборды, а Shift+W (Trim View) или кнопка Trim внизу обрезают всё лишнее за краями артборда.',
            target: 'inspector.root',
            shortcutActionId: 'view.toggleTrimView',
          },
        ],
      },
      {
        id: 'start.performance',
        title: 'Производительность и «Картошка»',
        summary: 'Плавная работа на любом железе без потери качества при экспорте.',
        durationMin: 2,
        steps: [
          {
            id: 'start.performance.profiles',
            title: 'Четыре режима',
            body: 'В настройках и быстрых параметрах доступны профили «Авто», «Картошка», «Баланс» и «Качество». «Авто» сам подберёт режим под объём ОЗУ и экран.',
            target: 'topbar.settings',
          },
          {
            id: 'start.performance.potato',
            title: 'Что делает «Картошка»',
            body: 'Снижает плотность холста, ограничивает кэш размытия и временно упрощает тяжёлые тени при перетаскивании. Ползунки настроек применяются в момент отпускания курсора, чтобы интерфейс оставался плавным.',
          },
          {
            id: 'start.performance.export',
            title: 'Экспорт всегда 100%',
            body: 'Профиль производительности влияет только на предпросмотр на экране — в PNG, JPG, SVG, AI, PDF и FIG всё выгружается в полном качестве.',
            target: 'topbar.export',
          },
        ],
      },
    ],
  },
  {
    id: 'shapes',
    title: 'Фигуры',
    summary: 'Умные примитивы и векторизация растра (Image Trace).',
    icon: 'shapes',
    lessons: [
      {
        id: 'shapes.create',
        title: 'Нарисовать фигуру',
        summary: 'Инструмент B, протягивание и Shift.',
        durationMin: 3,
        steps: [
          {
            id: 'shapes.create.tool',
            title: 'Инструмент B и меню фигур',
            body: 'Нажми B — или удерживай кнопку фигуры слева (либо открой кнопку «…» внизу), чтобы сразу выбрать Эллипс/Круг, Прямоугольник, Звезду или Многоугольник.',
            shortcutActionId: 'tool.blob',
            target: 'tool.blob',
          },
          {
            id: 'shapes.create.drag',
            title: 'Протяни',
            body: 'Зажми кнопку на холсте и протяни. Фигура создаётся сразу и остаётся редактируемой.',
            target: 'canvas.root',
          },
          {
            id: 'shapes.create.shift',
            title: 'Shift',
            body: 'С зажатым Shift эллипс становится кругом, а прямоугольник — квадратом.',
          },
        ],
      },
      {
        id: 'shapes.tune',
        title: 'Настроить фигуру',
        summary: 'Пресеты, ползунки и заливка в инспекторе.',
        durationMin: 3,
        steps: [
          {
            id: 'shapes.tune.presets',
            title: 'Пять пресетов и звезда с 5 лучами',
            body: 'В инспекторе и в верхней контекстной панели инструмента переключай круг, прямоугольник, многоугольник, 5-конечную звезду и капсулу.',
            target: 'inspector.root',
          },
          {
            id: 'shapes.tune.params',
            title: 'Скругление углов и живые параметры',
            body: 'У прямоугольника задавай скругление углов в px прямо перед рисованием или после в инспекторе, а для звезды и многоугольника крути число лучей, вершин и внутренний радиус.',
          },
          {
            id: 'shapes.tune.fill',
            title: 'Заливка',
            body: 'Цвет заливки задаётся здесь же. Кнопка «Без заливки» оставляет только контур.',
            target: 'inspector.appearance',
          },
        ],
      },
      {
        id: 'shapes.trace',
        title: 'Векторизация (Image Trace)',
        summary: 'Перевести растровую картинку в редактируемый вектор.',
        durationMin: 3,
        steps: [
          {
            id: 'shapes.trace.image',
            title: 'Выдели изображение или обрежь',
            body: 'Вставь картинку (при дропе 2+ фото они лягут сеткой). Дабл-клик по фото включает и завершает обрезку (Crop) с сеткой третей и пресетами 1:1, 4:5, 16:9; ниже в инспекторе — «Векторизация (Image Trace)».',
            shortcutActionId: 'action.placeImage',
            target: 'inspector.root',
          },
          {
            id: 'shapes.trace.mode',
            title: 'Режим и детали',
            body: 'Выбери «Силуэт (Ч/Б)» или «Цвета», а также качество «Быстро» (до 8 цветов) или «Высокое» (до 12 цветов и точные кривые для логотипов). Ползунок «Сглаживание» убирает лишние узлы.',
          },
          {
            id: 'shapes.trace.run',
            title: 'Векторизовать',
            body: 'Нажми «Векторизовать» в инспекторе (или «Объект → Векторизовать изображение») — получится обычный Path-слой.',
            target: 'menu.object',
          },
        ],
      },
    ],
  },
  {
    id: 'select',
    title: 'Выделение',
    summary: 'Выбирать, двигать, масштабировать и дублировать.',
    icon: 'select',
    lessons: [
      {
        id: 'select.basics',
        title: 'Выделять и двигать',
        summary: 'Клик, рамка и Shift.',
        durationMin: 3,
        steps: [
          {
            id: 'select.basics.pick',
            title: 'Клик',
            body: 'Инструментом V кликни по фигуре. Shift добавляет или убирает слой из выделения.',
            shortcutActionId: 'tool.select',
            target: 'tool.select',
          },
          {
            id: 'select.basics.marquee',
            title: 'Рамка',
            body: 'Протяни по пустому месту, чтобы выделить всё в рамке.',
            target: 'canvas.root',
          },
          {
            id: 'select.basics.move',
            title: 'Двигать',
            body: 'Тяни выделенное мышью или сдвигай стрелками — при удержании шаг плавно ускоряется. Shift+стрелка двигает крупнее.',
          },
        ],
      },
      {
        id: 'select.transform',
        title: 'Масштаб и поворот',
        summary: 'Ручки, поворот и дублирование.',
        durationMin: 3,
        steps: [
          {
            id: 'select.transform.scale',
            title: 'Ручки',
            body: 'Тяни угловую ручку. Shift сохраняет пропорции.',
          },
          {
            id: 'select.transform.rotate',
            title: 'Поворот',
            body: 'Наведи на угол и потяни за круглую ручку. Shift фиксирует угол по 45°.',
          },
          {
            id: 'select.transform.duplicate',
            title: 'Дублировать',
            body: 'Ctrl+D копирует выделение со сдвигом. Ctrl+C и Ctrl+V работают как обычно.',
            shortcutActionId: 'edit.duplicate',
          },
        ],
      },
    ],
  },
  {
    id: 'curves',
    title: 'Кривые',
    summary: 'Перо, карандаш, узлы и усики.',
    icon: 'curves',
    lessons: [
      {
        id: 'curves.pen',
        title: 'Перо P',
        summary: 'Построить контур по точкам.',
        durationMin: 4,
        steps: [
          {
            id: 'curves.pen.start',
            title: 'Первый узел',
            body: 'Нажми P и кликни по холсту. Контур начался.',
            shortcutActionId: 'tool.pen',
            target: 'tool.pen',
          },
          {
            id: 'curves.pen.handles',
            title: 'Усики',
            body: 'Потяни при клике — появятся усики. Они задают изгиб кривой.',
            target: 'canvas.root',
          },
          {
            id: 'curves.pen.close',
            title: 'Замкнуть',
            body: 'Клик по первой точке замыкает контур. Enter или Escape завершает открытый.',
          },
        ],
      },
      {
        id: 'curves.pencil',
        title: 'Карандаш N',
        summary: 'Свободное рисование с авто-сглаживанием.',
        durationMin: 3,
        steps: [
          {
            id: 'curves.pencil.draw',
            title: 'Линия от руки',
            body: 'Нажми N или выбери «Карандаш» и проведи по холсту — штрих сам превратится в плавную кривую Безье.',
            shortcutActionId: 'tool.pencil',
            target: 'tool.pencil',
          },
          {
            id: 'curves.pencil.close',
            title: 'Замкнуть фигуру',
            body: 'Верни курсор к начальной точке в конце штриха — контур замкнётся автоматически и получит заливку.',
            target: 'canvas.root',
          },
          {
            id: 'curves.pencil.smooth',
            title: 'Авто-сглаживание',
            body: 'Ползунок «Авто-сглаживание» в инспекторе меняет точность: меньше — ближе к движению руки, больше — меньше узлов.',
            target: 'inspector.root',
          },
        ],
      },
      {
        id: 'curves.nodes',
        title: 'Узлы A',
        summary: 'Прямое редактирование контура.',
        durationMin: 4,
        steps: [
          {
            id: 'curves.nodes.select',
            title: 'Прямое выделение',
            body: 'Нажми A и кликни по контуру: видны узлы и усики.',
            shortcutActionId: 'tool.node',
            target: 'tool.node',
          },
          {
            id: 'curves.nodes.move',
            title: 'Двигать узел',
            body: 'Тяни узел или усик. Shift фиксирует угол.',
          },
          {
            id: 'curves.nodes.smooth',
            title: 'Сгладить',
            body: 'Двойной клик по узлу переключает сглаживание. Delete удаляет узел, если их больше двух.',
          },
        ],
      },
    ],
  },
  {
    id: 'color',
    title: 'Цвет',
    summary: 'Заливка, обводка, пипетка и глобальные свотчи.',
    icon: 'color',
    lessons: [
      {
        id: 'color.paint',
        title: 'Заливка и обводка',
        summary: 'Стиль слоя без палитр и градиентов.',
        durationMin: 3,
        steps: [
          {
            id: 'color.paint.fill',
            title: 'Заливка',
            body: 'В инспекторе выбери цвет заливки или сними её кнопкой «Без заливки».',
            target: 'inspector.appearance',
          },
          {
            id: 'color.paint.stroke',
            title: 'Обводка',
            body: 'Задай цвет, толщину и окончания линии. «Без обводки» убирает контур.',
          },
          {
            id: 'color.paint.opacity',
            title: 'Прозрачность',
            body: 'Ползунок прозрачности работает для всего слоя.',
          },
        ],
      },
      {
        id: 'color.pick',
        title: 'Пипетка E',
        summary: 'Брать цвет с холста и из палитры.',
        durationMin: 3,
        steps: [
          {
            id: 'color.pick.tool',
            title: 'Пипетка',
            body: 'Нажми E и кликни по любому месту холста.',
            shortcutActionId: 'tool.eyedropper',
            target: 'tool.eyedropper',
          },
          {
            id: 'color.pick.apply',
            title: 'Куда',
            body: 'Пипетка берёт цвет в заливку или обводку — смотри подсказку внизу.',
          },
          {
            id: 'color.pick.palette',
            title: 'Палитра документа',
            body: 'В инспекторе собраны цвета текущего макета. Клик применяет цвет.',
          },
        ],
      },
      {
        id: 'color.swatches',
        title: 'Глобальные свотчи',
        summary: 'Перекрашивать фирменный цвет сразу на всех слоях.',
        durationMin: 3,
        steps: [
          {
            id: 'color.swatches.add',
            title: 'Сохранить в палитру',
            body: 'В редакторе цвета нажми «В палитру» в блоке «Палитра документа (глоб.)» — текущий цвет сохранится как глобальный свотч.',
            target: 'inspector.appearance',
          },
          {
            id: 'color.swatches.apply',
            title: 'Применить к слоям',
            body: 'Клик по свотчу быстро окрашивает заливку или обводку выделенных фигур, текста и линий.',
          },
          {
            id: 'color.swatches.update',
            title: 'Обновить везде',
            body: 'Нажми карандаш рядом со свотчем, выбери новый оттенок и нажми «Обновить везде» — цвет синхронно поменяется во всём макете и сохранится в .locus.',
            target: 'inspector.appearance',
          },
          {
            id: 'color.swatches.fromImage',
            title: 'Палитра из фото и перекраска',
            body: 'Выдели картинку и нажми «Извлечь палитру» в инспекторе: оттенки можно добавить кнопками «В свотчи» или «На холст». Для быстрой смены цветов всего макета открой «Правка → Перекрасить макет…» или иконку палитры в шапке инспектора.',
            target: 'inspector.root',
          },
        ],
      },
    ],
  },
  {
    id: 'text',
    title: 'Текст',
    summary: 'Шрифты, обводка, текст по кругу и разбивка на буквы.',
    icon: 'text',
    lessons: [
      {
        id: 'text.create',
        title: 'Текст T',
        summary: 'Создать и отредактировать надпись.',
        durationMin: 3,
        steps: [
          {
            id: 'text.create.create',
            title: 'Клик',
            body: 'Нажми T и кликни по холсту. Удержание кнопки T слева (или меню «…») открывает режим «Текст по контуру» и пресет «Текст по кругу».',
            shortcutActionId: 'tool.text',
            target: 'tool.text',
          },
          {
            id: 'text.create.edit',
            title: 'Правка',
            body: 'Пиши прямо на холсте. Ctrl+Enter или Escape завершает, клик мимо — тоже.',
          },
          {
            id: 'text.create.align',
            title: 'Выравнивание',
            body: 'В инспекторе выбери слева, по центру или справа.',
            target: 'inspector.text',
          },
        ],
      },
      {
        id: 'text.style',
        title: 'Шрифт, трекинг и обводка',
        summary: 'Семейство, вес, обводка и перевод в кривые.',
        durationMin: 3,
        steps: [
          {
            id: 'text.style.family',
            title: 'Шесть шрифтов',
            body: 'В списке шесть семейств с кириллицей (и загрузка .ttf/.otf/.woff2). Вес — Regular или Bold.',
          },
          {
            id: 'text.style.tracking',
            title: 'Трекинг и обводка',
            body: 'Межбуквенное расстояние меняется числом, а блок «Обводка текста» добавляет контур позади заливки без искажения тонких букв.',
            target: 'inspector.text',
          },
          {
            id: 'text.style.outlines',
            title: 'Перевести текст в фигуры и на буквы',
            body: 'Кнопки «На буквы» и «На строки» делят текст на редактируемые слои, а «Перевести текст в фигуры» (Ctrl+Shift+O) превращает текст в векторные кривые.',
            shortcutActionId: 'vector.textToOutlines',
          },
        ],
      },
      {
        id: 'text.path',
        title: 'Текст по контуру и кругу',
        summary: 'Разместить надпись вокруг круга или вдоль любой фигуры.',
        durationMin: 4,
        steps: [
          {
            id: 'text.path.attach',
            title: 'Создать вокруг фигуры',
            body: 'Выдели круг/фигуру и нажми «Текст по контуру (вокруг)» в инспекторе, либо «Текст → Создать текст по кругу», либо удерживай T на панели слева.',
            target: 'toolbar.more',
          },
          {
            id: 'text.path.offset',
            title: 'Дуги и отступ от края',
            body: 'Кнопки «Сверху дугой» / «Снизу дугой», ползунок «Отступ от края (px)» и галочка «Растянуть по контуру» аккуратно ставят надпись снаружи или внутри окружности.',
            target: 'inspector.text',
          },
          {
            id: 'text.path.detach',
            title: 'На буквы, открепить или в фигуры',
            body: 'Текст по кругу можно разбить «На буквы» (сохранив наклон каждого знака), открепить или «Перевести текст в фигуры» через Ctrl+Shift+O.',
            shortcutActionId: 'vector.textToOutlines',
          },
        ],
      },
    ],
  },
  {
    id: 'layers',
    title: 'Слои и маски',
    summary: 'Порядок, видимость, блокировка и Clipping Mask.',
    icon: 'layers',
    lessons: [
      {
        id: 'layers.stack',
        title: 'Порядок слоёв',
        summary: 'Кто выше и кто кого перекрывает.',
        durationMin: 3,
        steps: [
          {
            id: 'layers.stack.panel',
            title: 'Панель слоёв',
            body: 'Верхняя строка списка лежит поверх остальных. Меняй порядок стрелками или перетаскивай слои мышью, в том числе внутрь групп и фреймов или обратно наружу.',
            target: 'layers.root',
          },
          {
            id: 'layers.stack.visibility',
            title: 'Глаз и замок',
            body: 'Глаз скрывает слой, замок запрещает выделение и правку.',
          },
          {
            id: 'layers.stack.rename',
            title: 'Имя',
            body: 'Двойной клик по имени переименовывает слой.',
          },
        ],
      },
      {
        id: 'layers.mask',
        title: 'Маска по форме',
        summary: 'Показать только то, что попадает в контур.',
        durationMin: 4,
        steps: [
          {
            id: 'layers.mask.create',
            title: 'Создать',
            body: 'Выдели форму-маску и слой под ней, затем нажми «Маска по форме» в верхней панели, инспекторе или панели слоёв.',
            target: 'inspector.vectorOps',
          },
          {
            id: 'layers.mask.behavior',
            title: 'Как работает',
            body: 'Маска показывает только то, что попадает в её контур. Её собственная заливка не рисуется.',
          },
          {
            id: 'layers.mask.release',
            title: 'Снять',
            body: 'Кнопка «Снять маску» возвращает слой к обычному виду.',
          },
        ],
      },
    ],
  },
  {
    id: 'paths',
    title: 'Контуры',
    summary: 'Булевы операции, конструктор фигур, нож и составные контуры.',
    icon: 'paths',
    lessons: [
      {
        id: 'paths.boolean',
        title: 'Булевы операции',
        summary: 'Объединить, вычесть, пересечь и разделить.',
        durationMin: 4,
        steps: [
          {
            id: 'paths.boolean.unite',
            title: 'Объединить',
            body: 'Выдели два контура и нажми Unite в блоке «Работа с формой» (или в верхней панели) — получится один контур.',
            target: 'inspector.vectorOps',
          },
          {
            id: 'paths.boolean.subtract',
            title: 'Вычесть',
            body: 'Subtract вырезает верхний контур из нижнего.',
          },
          {
            id: 'paths.boolean.other',
            title: 'Остальные',
            body: 'Intersect оставляет общее, Exclude — необщее, Divide делит на части.',
          },
        ],
      },
      {
        id: 'paths.shapeBuilder',
        title: 'Конструктор фигур',
        summary: 'Объединять и вырезать пересечения прямо на холсте.',
        durationMin: 3,
        steps: [
          {
            id: 'paths.shapeBuilder.tool',
            title: 'Инструмент M',
            body: 'Выдели пересекающиеся контуры и нажми M — области подсветятся как отдельные фрагменты.',
            shortcutActionId: 'tool.shapeBuilder',
            target: 'tool.shapeBuilder',
          },
          {
            id: 'paths.shapeBuilder.merge',
            title: 'Объединить области',
            body: 'Проведи курсором через несколько фрагментов — они сольются в один контур.',
            target: 'canvas.root',
          },
          {
            id: 'paths.shapeBuilder.erase',
            title: 'Удалить фрагмент',
            body: 'Зажми Alt и кликни или проведи по области, чтобы вырезать её из пересечения.',
            tip: 'Если ничего не выделено, инструмент работает со всеми видимыми контурами в текущей группе или артборде.',
          },
        ],
      },
      {
        id: 'paths.knife',
        title: 'Нож и Ножницы C',
        summary: 'Разрезать фигуры линией или разомкнуть контур в точке.',
        durationMin: 3,
        steps: [
          {
            id: 'paths.knife.slice',
            title: 'Нож (протяжка)',
            body: 'Нажми C и проведи через фигуру — она разрежется на отдельные замкнутые части.',
            shortcutActionId: 'tool.knife',
            target: 'tool.knife',
          },
          {
            id: 'paths.knife.straight',
            title: 'Прямой срез',
            body: 'Зажми Shift во время протяжки, чтобы линия разреза оставалась ровной.',
            target: 'canvas.root',
          },
          {
            id: 'paths.knife.scissors',
            title: 'Ножницы (клик и выбор в меню)',
            body: 'Короткий клик по краю контура разрезает его в этой точке — либо удерживай кнопку Нож C на боковой панели (или открой «…»), чтобы переключить режим «Ножницы» постоянно.',
          },
        ],
      },
      {
        id: 'paths.compound',
        title: 'Составной контур',
        summary: 'Собрать части и сохранить дырки.',
        durationMin: 4,
        steps: [
          {
            id: 'paths.compound.combine',
            title: 'Ctrl+8',
            body: 'Собери выделенные контуры в один составной.',
            shortcutActionId: 'vector.combineCompound',
          },
          {
            id: 'paths.compound.holes',
            title: 'Дырки',
            body: 'Внутренний контур становится отверстием. Правило заливки переключается в инспекторе.',
          },
          {
            id: 'paths.compound.split',
            title: 'Ctrl+Shift+8',
            body: 'Разбивает составной контур обратно на части, сохраняя дырки в буквах.',
            shortcutActionId: 'vector.splitCompound',
          },
        ],
      },
    ],
  },
  {
    id: 'effects',
    title: 'Эффекты',
    summary: 'Живое редактирование в инспекторе: деформация, объём, тень и размытие.',
    icon: 'effects',
    lessons: [
      {
        id: 'effects.warp',
        title: 'Деформация и живой инспектор',
        summary: 'Неразрушающие эффекты прямо в правой панели.',
        durationMin: 3,
        steps: [
          {
            id: 'effects.warp.menu',
            title: 'Добавить эффект',
            body: 'Открой блок «Эффекты» в инспекторе и нажми «+ Добавить» — или выбери стиль в меню «Эффекты» (флаг, волна, дуга, арка и другие).',
            target: 'inspector.effects',
          },
          {
            id: 'effects.warp.dialog',
            title: 'Живая настройка',
            body: 'Крути ползунки прямо в карточке эффекта: результат на холсте обновляется сразу, без модальных окон, а эффект остаётся живым.',
            target: 'inspector.effects',
          },
          {
            id: 'effects.warp.expand',
            title: 'Разобрать оформление',
            body: 'Кнопка «Разобрать оформление» (Expand) под списком эффектов превращает векторные искажения в обычные узлы контура.',
            target: 'inspector.effects',
          },
        ],
      },
      {
        id: 'effects.depth',
        title: 'Объём и свет',
        summary: '3D, искажения, тень и свечение в инспекторе.',
        durationMin: 3,
        steps: [
          {
            id: 'effects.depth.3d',
            title: '3D и искажения',
            body: '«3D Поворот», «3D Выдавливание», «Зигзаг», «Загрубление» и «Скругление углов» настраиваются в своих карточках инспектора.',
            target: 'inspector.effects',
          },
          {
            id: 'effects.depth.shadow',
            title: 'Падающая тень',
            body: 'В карточке «Падающая тень» задай цвет, непрозрачность, смещение X/Y и размытие. Клик по заголовку сворачивает карточку.',
            target: 'inspector.effects',
          },
          {
            id: 'effects.depth.glow',
            title: 'Свечение и размытие',
            body: '«Внешнее свечение» и «Размытие по Гауссу» добавляются там же через «+ Добавить», а лишний эффект убирается крестиком или кнопкой «Очистить».',
            target: 'menu.effects',
          },
        ],
      },
      {
        id: 'effects.stylize',
        title: 'Стилизация и повтор (Illustrator)',
        summary: 'Штриховка, зерно, дуотон, растушёвка и повтор-трансформация.',
        durationMin: 3,
        steps: [
          {
            id: 'effects.stylize.vector',
            title: 'Повтор, сдвиг и штриховка',
            body: '«Повтор-трансформация», «Живой сдвиг контура», «Живой сдвиг (Tweak)» и «Штриховка (Scribble)» меняют геометрию недеструктивно — её можно в любой момент подкрутить или запечь через «Разобрать оформление».',
            target: 'inspector.effects',
          },
          {
            id: 'effects.stylize.light',
            title: 'Внутреннее свечение и Feather',
            body: '«Внутреннее свечение» подсвечивает объект от краёв или из центра, а «Растушёвка (Feather)» мягко растворяет границы формы и фото.',
            target: 'inspector.effects',
          },
          {
            id: 'effects.stylize.color',
            title: 'Зерно, постеризация и дуотон',
            body: 'В разделе «Цвет и стилизация» добавляются плёночное зерно (Grain), постеризация по уровням тона и двухцветный Дуотон — всё работает и на холсте, и при экспорте в SVG/растр.',
            target: 'menu.effects',
          },
        ],
      },
    ],
  },
  {
    id: 'automation',
    title: 'Автоматика',
    summary: 'Выравнивание, повтор и привязки.',
    icon: 'automation',
    lessons: [
      {
        id: 'automation.align',
        title: 'Выравнивание',
        summary: 'Края, центры и промежутки.',
        durationMin: 3,
        steps: [
          {
            id: 'automation.align.align',
            title: 'Кнопки',
            body: 'Выдели несколько слоёв и выровняй по левому, центру или правому краю.',
            target: 'inspector.root',
          },
          {
            id: 'automation.align.distribute',
            title: 'Распределение',
            body: 'Распределение уравнивает промежутки по горизонтали или вертикали.',
          },
          {
            id: 'automation.align.artboard',
            title: 'По артборду и Smart Gap',
            body: 'Отдельный режим центрирует выделение на артборде. А если выделить 3+ объекта с близкими промежутками, появятся розовые ручки Smart Gap — тяни их, чтобы менять зазор сразу с живым счётчиком в px.',
          },
        ],
      },
      {
        id: 'automation.snapshots',
        title: 'Снимки версий внутри .locus',
        summary: 'Сохраняй этапы работы прямо в файле без копий.',
        durationMin: 2,
        steps: [
          {
            id: 'automation.snapshots.create',
            title: 'Создать снимок',
            body: 'Открой «Файл → Снимки версий…» и сохрани контрольную точку. Картинки не дублируются — в архиве .locus записывается только лёгкая структура слоёв.',
            target: 'menu.file',
          },
          {
            id: 'automation.snapshots.restore',
            title: 'Переключение без риска',
            body: 'Кнопка «Открыть» применяет выбранный снимок как обычный шаг истории, поэтому вернуться обратно всегда можно по Ctrl+Z.',
          },
          {
            id: 'automation.snapshots.manage',
            title: 'Порядок в версиях',
            body: 'Снимки можно переименовывать и удалять — при сохранении проекта они остаются внутри того же файла .locus.',
          },
        ],
      },
      {
        id: 'automation.repeat',
        title: 'Повтор и зеркало',
        summary: 'Ряды, сетки, кольца и симметрия.',
        durationMin: 3,
        steps: [
          {
            id: 'automation.repeat.repeat',
            title: 'Повтор',
            body: 'Сделай ряд, столбец, сетку или кольцо копий с заданным шагом.',
          },
          {
            id: 'automation.repeat.mirror',
            title: 'Зеркало',
            body: 'Зеркальная копия относительно оси артборда — для симметричных пар.',
          },
          {
            id: 'automation.repeat.rotate',
            title: 'Поворот',
            body: 'Поверни каждый слой на точный угол, а не только на 90°.',
          },
        ],
      },
      {
        id: 'automation.guides',
        title: 'Линейки, направляющие и привязки',
        summary: 'Smart Guides, ручные направляющие, сетка и каркас.',
        durationMin: 3,
        steps: [
          {
            id: 'automation.guides.smart',
            title: 'Smart Guides',
            body: 'При перетаскивании появляются подсказки по краям и центрам соседних слоёв.',
          },
          {
            id: 'automation.guides.rulers',
            title: 'Линейки и направляющие',
            body: 'Ctrl+R включает линейки по краям холста. Потяни от верхней или левой линейки внутрь — появится направляющая, к которой липнут объекты.',
            shortcutActionId: 'view.toggleRulers',
            target: 'menu.view',
          },
          {
            id: 'automation.guides.grid',
            title: 'Сетка',
            body: 'Включи сетку и привязку к ней в настройках или внизу левой панели.',
            shortcutActionId: 'view.toggleGrid',
            target: 'toolbar.grid',
          },
          {
            id: 'automation.guides.outline',
            title: 'Каркас',
            body: 'Ctrl+Y показывает только контуры без заливок — удобно проверять стыки и геометрию.',
          },
        ],
      },
    ],
  },
  {
    id: 'ai',
    title: 'ИИ',
    summary: 'Командная строка, перекраска по референсу и проверка макета.',
    icon: 'ai',
    lessons: [
      {
        id: 'ai.chat',
        title: 'Командная строка',
        summary: 'Промпт вместо ручной рутины.',
        durationMin: 3,
        steps: [
          {
            id: 'ai.chat.open',
            title: 'Ctrl+K',
            body: 'Открой командную строку и напиши, что сделать.',
            shortcutActionId: 'app.commandBar',
            target: 'topbar.commandBar',
          },
          {
            id: 'ai.chat.describe',
            title: 'Промпт',
            body: 'Опиши результат словами: «сделай стикер с обводкой» или «выровняй по центру».',
          },
          {
            id: 'ai.chat.result',
            title: 'Результат',
            body: 'ИИ вызывает инструменты редактора. Всё остаётся вектором и редактируется.',
          },
        ],
      },
      {
        id: 'ai.tools',
        title: 'Перекраска и проверка макета',
        summary: 'Палитра с референса и автоматический Preflight.',
        durationMin: 3,
        steps: [
          {
            id: 'ai.tools.recolor',
            title: 'Перекраска по референсу',
            body: 'Прикрепи изображение в окне Ctrl+K — под ним появятся цвета палитры и кнопка «Перекрасить по референсу» для переноса оттенков на слои с сохранением контраста текста.',
            shortcutActionId: 'app.commandBar',
            target: 'topbar.commandBar',
          },
          {
            id: 'ai.tools.preflight',
            title: 'Проверка макета (Preflight)',
            body: 'Нажми «Проверка» в шапке (или «Окно → Проверить макет»). Поиск найдёт низкий DPI у картинок, слабый контраст текста, мелкий кегль, отсутствие CMYK/вылетов и выход за охранную зону.',
            target: 'topbar.preflight',
          },
          {
            id: 'ai.tools.fix',
            title: 'Новые команды и исправления',
            body: 'Клик по строке в отчёте выделяет проблемный слой, а ИИ теперь умеет ещё и раскладывать сетку (Tidy Up), тянуть палитру из фото, сохранять снимки версий и включать Trim View.',
          },
        ],
      },
      {
        id: 'ai.control',
        title: 'Контроль',
        summary: 'Провайдеры, вложения и откат.',
        durationMin: 3,
        steps: [
          {
            id: 'ai.control.providers',
            title: 'Провайдеры',
            body: 'Gemini, Anthropic, Ollama или OpenAI-совместимый API. Ключ хранится в настройках.',
            target: 'topbar.settings',
          },
          {
            id: 'ai.control.attachments',
            title: 'Вложения',
            body: 'Прикрепи PNG или JPEG, если модель понимает изображения.',
          },
          {
            id: 'ai.control.undo',
            title: 'Один Ctrl+Z',
            body: 'Серия действий ИИ откатывается одним шагом. «Стоп» прерывает задачу.',
          },
        ],
      },
    ],
  },
  {
    id: 'export',
    title: 'Экспорт',
    summary: 'Проект, Copy as SVG, экспорт выделенного, растр и PSD.',
    icon: 'export',
    lessons: [
      {
        id: 'export.vector',
        title: 'Векторный экспорт',
        summary: 'SVG, AI и рабочий файл.',
        durationMin: 3,
        steps: [
          {
            id: 'export.vector.svg',
            title: 'Сохранить как (.fig, .ai, .svg)',
            body: 'Ctrl+Shift+S открывает единое окно сохранения в .locus, .svg, .fig (Figma) и .ai (Illustrator с OCG-слоями). При желании можно встроить проект Locus для обратного открытия без потерь.',
            target: 'menu.file',
            shortcutActionId: 'file.saveAs',
          },
          {
            id: 'export.vector.ai',
            title: 'Чистый SVG и точность',
            body: 'В настройках SVG можно выбрать точность координат, минификацию, адаптивный viewBox и перевод текста в кривые.',
          },
          {
            id: 'export.vector.project',
            title: 'Проект .locus',
            body: 'Ctrl+S сохраняет рабочий файл .locus со сценой, шрифтами, картинками и снимками версий.',
            shortcutActionId: 'file.save',
          },
        ],
      },
      {
        id: 'export.selection',
        title: 'Copy as SVG и выделенное',
        summary: 'Забрать выбранные слои в буфер или в отдельный файл.',
        durationMin: 2,
        steps: [
          {
            id: 'export.selection.copySvg',
            title: 'Копировать как SVG',
            body: 'Выдели один или несколько слоёв и нажми Ctrl+Shift+C (или кнопку «Копировать SVG» в инспекторе) — чистый SVG-код попадёт в буфер обмена.',
            shortcutActionId: 'edit.copySvg',
            target: 'inspector.root',
          },
          {
            id: 'export.selection.svg',
            title: 'Выделенное в SVG',
            body: '«Файл → Экспорт → Выделенное в SVG…» сохраняет только выбранные слои с обрезкой по их границам.',
            target: 'menu.file',
          },
          {
            id: 'export.selection.raster',
            title: 'Выделенное в PNG/JPG',
            body: 'Кнопка «Экспорт PNG» в инспекторе или «Файл → Экспорт → Выделенное в PNG/JPG…» рендерит только выделенные слои с нужным масштабом.',
            target: 'inspector.export',
          },
        ],
      },
      {
        id: 'export.raster',
        title: 'Растр и PSD',
        summary: 'PNG, JPG и многослойный Photoshop.',
        durationMin: 3,
        steps: [
          {
            id: 'export.raster.png',
            title: 'PNG и кнопка «Экспорт»',
            body: 'Кнопка «Экспорт» в шапке открывает экспорт макета в PNG, JPG, SVG, AI или печатный PDF (с CMYK, вылетами под обрез и метками реза).',
            target: 'topbar.export',
          },
          {
            id: 'export.raster.jpg',
            title: 'JPG',
            body: 'Для фото и превью без прозрачности.',
          },
          {
            id: 'export.raster.psd',
            title: 'PSD, WebP и Пакетный экспорт',
            body: 'Многослойный PSD открывается в Photoshop со слоями и текстом. А «Файл → Экспорт → Пакетный экспорт (.zip)…» выгружает матрицу «артборды × форматы» (PNG, JPG, WebP, SVG, AI) с быстрыми пресетами одним архивом.',
          },
        ],
      },
    ],
  },
  {
    id: 'education',
    title: 'Практикум и проверка',
    summary: 'Задания .locus-task, «Калька / Эталон», сдача работ и проверка преподавателем.',
    icon: 'education',
    lessons: [
      {
        id: 'education.practicum',
        title: 'Задания и Калька / Эталон',
        summary: 'Как выполнять учебные задания с автопроверкой и референсом.',
        durationMin: 4,
        steps: [
          {
            id: 'education.practicum.open',
            title: 'Открыть .locus-task',
            body: 'Открой или перетащи на холст файл задания (.locus-task) — слева появится вкладка «Задание» с чек-листом критериев.',
            target: 'layers.root',
          },
          {
            id: 'education.practicum.hints',
            title: 'Живая проверка и «Как сделать?»',
            body: 'Критерии обновляются автоматически по мере работы, а кнопка «Как сделать?» под пунктом подскажет нужный инструмент или настройку.',
          },
          {
            id: 'education.practicum.tracing',
            title: 'Калька / Эталон',
            body: 'Внизу вкладки «Задание» можно загрузить референс или включить встроенный эталон задания, менять прозрачность (10%–90%) и режим «Под макетом / Поверх макета». Калька не мешает кликам и не попадает в экспорт.',
          },
          {
            id: 'education.practicum.builder',
            title: 'Конструктор заданий',
            body: 'Преподаватель может собрать свой .locus-task в Конструкторе заданий (меню «Файл → Образование»): задать формат, требования к CMYK/DPI, критерии и вшить эталон.',
            target: 'menu.file',
          },
        ],
      },
      {
        id: 'education.submit',
        title: 'Сдача работы в .locus',
        summary: 'Упаковка макета, ресурсов и данных студента в один файл.',
        durationMin: 3,
        steps: [
          {
            id: 'education.submit.form',
            title: 'Кнопка «Сдать работу»',
            body: 'Когда задание готово, нажми «Сдать работу» во вкладке «Задание» (или через меню «Файл»). Введи ФИО и группу — перед сохранением покажется итог проверки критериев.',
            target: 'layers.root',
          },
          {
            id: 'education.submit.bundle',
            title: 'Единый файл сдачи',
            body: 'Locus сохраняет файл <Название>_<Имя>.locus, внутри которого лежат сцена, картинки и отчёт о выполнении.',
          },
          {
            id: 'education.submit.classroom',
            title: 'Учебный режим (без ИИ)',
            body: 'Для контрольных и зачётов ИИ можно заблокировать паролем в «Настройки → Технические» — строка ИИ скроется до ввода пароля преподавателя.',
            target: 'topbar.settings',
          },
        ],
      },
      {
        id: 'education.review',
        title: 'Проверка преподавателем',
        summary: '«Рентген макета», пин-заметки, «Стопка работ» и ведомость CSV.',
        durationMin: 4,
        steps: [
          {
            id: 'education.review.open',
            title: 'Режим проверки',
            body: 'При открытии студенческого .locus слева открывается вкладка «Проверка» в режиме только чтения: видны ФИО, группа, критерии и сводка сборки (активное время, число команд и импорт внешнего вектора).',
            target: 'layers.root',
          },
          {
            id: 'education.review.xray',
            title: 'Рентген макета',
            body: 'Три тумблера быстро проверяют макет без прокликивания слоёв: «Каркас», «Зоны печати» (вылеты, поля, линии сгиба) и «Бейджи DPI» прямо на изображениях.',
          },
          {
            id: 'education.review.pins',
            title: 'Пин-заметки и вердикт',
            body: 'Ставь булавки-комментарии прямо на холсте, выбери статус («На проверке / Зачтено / На доработку») и сохрани .locus обратно студенту с правками.',
            target: 'canvas.root',
          },
          {
            id: 'education.review.batch',
            title: 'Стопка работ и ведомость (.csv / PDF)',
            body: 'Перетащи сразу несколько студенческих .locus или нажми «Стопка (.locus)» — появится навигатор «Пред. / След.» по всей группе, выгрузка «Ведомость CSV» для Excel и «Печатная (PDF)» — готовая таблица A4 со сводкой и подписью преподавателя.',
          },
        ],
      },
    ],
  },
  {
    id: 'whatsnew',
    title: 'Новое в 27.1 и 27.2',
    summary: 'Умное выделение, меню экспорта, повтор и переход (Blend), типограф, макросы и калькулятор полиграфиста.',
    icon: 'effects',
    lessons: [
      {
        id: 'whatsnew.select',
        title: 'Выделение, экспорт и настройки',
        summary: 'Подсветка под курсором, глубокий выбор Ctrl+Click, меню «Экспорт» и «Копировать как PNG».',
        durationMin: 3,
        steps: [
          {
            id: 'whatsnew.select.hover',
            title: 'Подсветка и глубокий выбор',
            body: 'Наведи курсор инструментом выбора — появится тонкий контур слоя. Зажми Ctrl (Cmd на Mac) и кликни по фигуре внутри группы или рамки, чтобы выделить именно её, не раскрывая слои.',
            target: 'canvas.root',
          },
          {
            id: 'whatsnew.select.marquee',
            title: 'Рамка поверх фона',
            body: 'Если под курсором большой фоновый слой, зажми Ctrl и потяни мышку — нарисуется рамка выделения вместо сдвига фона. По умолчанию рамка выбирает только полностью охваченные объекты; зажми Alt для режима пересечения.',
            target: 'canvas.root',
          },
          {
            id: 'whatsnew.select.export',
            title: 'Меню «Экспорт» и PNG в буфер',
            body: 'Кнопка «Экспорт» в верхней панели теперь открывает все форматы сразу: пакетный экспорт .zip, PNG / JPG / WebP, SVG, FIG, PSD, AI, печатный PDF и выделенное. В правом клике появился пункт «Копировать как PNG (2×)».',
            target: 'topbar.export',
          },
          {
            id: 'whatsnew.select.settings',
            title: 'Обновлённые настройки',
            body: 'Настройки переехали в удобную двухколоночную сетку с навигацией слева. Переключатели кликаются по всей строке, а иконки сброса появляются только у изменённых параметров.',
            target: 'topbar.settings',
          },
        ],
      },
      {
        id: 'whatsnew.vector',
        title: 'Повтор, зеркало и переход (Blend)',
        summary: 'Размножение сеткой/кругом, симметрия, интерполяция форм и обводки с маркерами.',
        durationMin: 3,
        steps: [
          {
            id: 'whatsnew.vector.repeat',
            title: 'Повтор и зеркало',
            body: 'Выдели объект и открой «Объект → Повтор и зеркало…». Можно размножить фигуру сеткой, в ряд, в колонку, по кругу или отразить зеркально относительно центра артборда за один шаг Undo.',
            target: 'menu.object',
          },
          {
            id: 'whatsnew.vector.blend',
            title: 'Переход (Blend)',
            body: 'Выдели ровно две векторные фигуры (Path) и открой «Объект → Переход (Blend)…». Locus построит плавный ряд промежуточных форм с перетеканием цвета, обводки и прозрачности (точный алгоритм де Кастельжо).',
            target: 'menu.object',
          },
          {
            id: 'whatsnew.vector.stroke',
            title: 'Положение обводки и стрелки',
            body: 'В инспекторе оформления можно выбрать выравнивание обводки (внутри, по центру, снаружи) и добавить стрелки или маркеры на концы открытых линий.',
            target: 'inspector.appearance',
          },
        ],
      },
      {
        id: 'whatsnew.text',
        title: 'Типографика 2.0, типограф и макросы',
        summary: 'Честные начертания, вшитые шрифты, русский типограф «—», недавние цвета и «Свои действия».',
        durationMin: 3,
        steps: [
          {
            id: 'whatsnew.text.fonts',
            title: 'Реальные начертания и переносимость',
            body: 'В списке шрифтов показываются только реально существующие начертания без «мыльной» имитации жирности. Все использованные шрифты автоматически вшиваются внутрь .locus — макет откроется на любом ПК.',
            target: 'inspector.text',
          },
          {
            id: 'whatsnew.text.typograf',
            title: 'Русский типограф «—»',
            body: 'Нажми кнопку «—» в инспекторе текста, чтобы заменить прямые кавычки на «ёлочки», дефисы на тире — и расставить неразрывные пробелы у коротких предлогов. Работает и на выделенном фрагменте.',
            target: 'inspector.text',
          },
          {
            id: 'whatsnew.text.macros',
            title: 'Свои действия (макросы) и цвета',
            body: 'В меню «Окно → Свои действия (макросы)…» есть готовые цепочки (включая типограф на весь макет) и конструктор своих рецептов. В палитре появилась полоска «Недавние» с 8 последними цветами, а в «Выделение → Выделить похожие» — поиск по шрифту.',
            target: 'menu.window',
          },
        ],
      },
      {
        id: 'whatsnew.print',
        title: 'Калькулятор полиграфиста и колледж',
        summary: 'Раскладка на листе SRA3–A4, проверка DPI, генератор classroom.json и печатная ведомость.',
        durationMin: 3,
        steps: [
          {
            id: 'whatsnew.print.calc',
            title: 'Калькулятор полиграфиста',
            body: 'Открой «Окно → Калькулятор полиграфиста…»: там есть форматы и вылеты (с кнопкой «Создать артборд» точно под DPI документа), раскладка на листе (SRA3/A3/A4/B2 с автоповоротом 90°) и проверка DPI фотографий.',
            target: 'menu.window',
          },
          {
            id: 'whatsnew.print.classroom',
            title: 'Генератор classroom.json',
            body: 'В десктоп-версии через «Окно → Генератор classroom.json…» можно без правки JSON настроить учебный режим, таймер экзамена и папку сдачи работ.',
            target: 'menu.window',
          },
          {
            id: 'whatsnew.print.pins',
            title: 'Универсальные пины и ведомость PDF',
            body: 'Пины с комментариями и галочкой «Исправлено» работают в любом .locus, а в панели преподавателя рядом с CSV появилась кнопка «Печатная (PDF)» с готовой таблицей A4.',
            target: 'layers.root',
          },
        ],
      },
    ],
  },
];

export const TUTORIAL_CHAPTER_BY_ID: Record<string, TutorialChapter> =
  Object.fromEntries(TUTORIAL_CHAPTERS.map((chapter) => [chapter.id, chapter]));

export const TUTORIAL_LESSON_BY_ID: Record<string, TutorialLesson> =
  Object.fromEntries(
    TUTORIAL_CHAPTERS.flatMap((chapter) =>
      chapter.lessons.map((lesson) => [lesson.id, lesson])
    )
  );

export const TUTORIAL_STEP_BY_ID: Record<string, TutorialStep> = Object.fromEntries(
  TUTORIAL_CHAPTERS.flatMap((chapter) =>
    chapter.lessons.flatMap((lesson) =>
      lesson.steps.map((step) => [step.id, step])
    )
  )
);

export const TUTORIAL_LESSONS_BY_CHAPTER: Record<string, TutorialLesson[]> =
  Object.fromEntries(
    TUTORIAL_CHAPTERS.map((chapter) => [chapter.id, chapter.lessons])
  );

export const TUTORIAL_STATS = {
  chapters: TUTORIAL_CHAPTERS.length,
  lessons: Object.keys(TUTORIAL_LESSON_BY_ID).length,
  steps: Object.keys(TUTORIAL_STEP_BY_ID).length,
};
