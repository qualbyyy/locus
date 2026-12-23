export interface CatalogIconEntry {
  id: string;
  name: string;
  ru: string;
  tags: string[];
  /** Чистый внутренний SVG-код внутри viewBox="0 0 24 24" (Lucide ISC). */
  body: string;
}

export const LUCIDE_ICON_CATALOG: ReadonlyArray<CatalogIconEntry> = [
  { id: 'arrow-right', name: 'Arrow Right', ru: 'Стрелка вправо', tags: ['arrow', 'next', 'далее', 'направление'], body: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>' },
  { id: 'arrow-left', name: 'Arrow Left', ru: 'Стрелка влево', tags: ['arrow', 'back', 'назад'], body: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>' },
  { id: 'arrow-up', name: 'Arrow Up', ru: 'Стрелка вверх', tags: ['arrow', 'up', 'верх'], body: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>' },
  { id: 'arrow-down', name: 'Arrow Down', ru: 'Стрелка вниз', tags: ['arrow', 'down', 'низ'], body: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>' },
  { id: 'chevron-right', name: 'Chevron Right', ru: 'Шеврон вправо', tags: ['chevron', 'далее'], body: '<path d="m9 18 6-6-6-6"/>' },
  { id: 'check', name: 'Check', ru: 'Галочка', tags: ['ok', 'done', 'готово', 'успех'], body: '<path d="M20 6 9 17l-5-5"/>' },
  { id: 'x', name: 'Close', ru: 'Крестик', tags: ['close', 'cancel', 'закрыть'], body: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>' },
  { id: 'plus', name: 'Plus', ru: 'Плюс', tags: ['add', 'добавить'], body: '<path d="M5 12h14"/><path d="M12 5v14"/>' },
  { id: 'minus', name: 'Minus', ru: 'Минус', tags: ['remove', 'убрать'], body: '<path d="M5 12h14"/>' },
  { id: 'search', name: 'Search', ru: 'Поиск', tags: ['find', 'лупа', 'найти'], body: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>' },
  { id: 'home', name: 'Home', ru: 'Домой', tags: ['house', 'главная', 'дом'], body: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' },
  { id: 'user', name: 'User', ru: 'Пользователь', tags: ['profile', 'аккаунт', 'профиль'], body: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' },
  { id: 'heart', name: 'Heart', ru: 'Сердце', tags: ['like', 'лайк', 'избранное'], body: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>' },
  { id: 'star', name: 'Star', ru: 'Звезда', tags: ['rating', 'рейтинг', 'избранное'], body: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>' },
  { id: 'mail', name: 'Mail', ru: 'Почта', tags: ['email', 'письмо', 'конверт'], body: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>' },
  { id: 'phone', name: 'Phone', ru: 'Телефон', tags: ['call', 'звонок', 'связь'], body: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>' },
  { id: 'map-pin', name: 'Map Pin', ru: 'Геометка', tags: ['location', 'адрес', 'карта'], body: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>' },
  { id: 'calendar', name: 'Calendar', ru: 'Календарь', tags: ['date', 'дата', 'событие'], body: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>' },
  { id: 'clock', name: 'Clock', ru: 'Часы', tags: ['time', 'время'], body: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },
  { id: 'bell', name: 'Bell', ru: 'Уведомление', tags: ['alert', 'колокольчик'], body: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>' },
  { id: 'settings', name: 'Settings', ru: 'Настройки', tags: ['gear', 'шестерёнка'], body: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>' },
  { id: 'shopping-bag', name: 'Shopping Bag', ru: 'Сумка покупок', tags: ['shop', 'store', 'магазин', 'корзина'], body: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>' },
  { id: 'shopping-cart', name: 'Cart', ru: 'Корзина', tags: ['shop', 'купить'], body: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>' },
  { id: 'credit-card', name: 'Credit Card', ru: 'Карта оплаты', tags: ['pay', 'оплата', 'банк'], body: '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>' },
  { id: 'camera', name: 'Camera', ru: 'Камера', tags: ['photo', 'фото'], body: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>' },
  { id: 'image', name: 'Image', ru: 'Картинка', tags: ['photo', 'галерея'], body: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>' },
  { id: 'play', name: 'Play', ru: 'Воспроизвести', tags: ['video', 'видео', 'старт'], body: '<polygon points="6 3 20 12 6 21 6 3"/>' },
  { id: 'music', name: 'Music', ru: 'Музыка', tags: ['audio', 'нота', 'звук'], body: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
  { id: 'share', name: 'Share', ru: 'Поделиться', tags: ['send', 'отправить'], body: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>' },
  { id: 'download', name: 'Download', ru: 'Скачать', tags: ['save', 'сохранить'], body: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>' },
  { id: 'upload', name: 'Upload', ru: 'Загрузить', tags: ['import', 'отправить'], body: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>' },
  { id: 'link', name: 'Link', ru: 'Ссылка', tags: ['url', 'цепь'], body: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' },
  { id: 'lock', name: 'Lock', ru: 'Замок', tags: ['security', 'защита', 'безопасность'], body: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' },
  { id: 'shield', name: 'Shield', ru: 'Щит', tags: ['security', 'гарантия', 'защита'], body: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>' },
  { id: 'sparkles', name: 'Sparkles', ru: 'Искры', tags: ['magic', 'ai', 'магия', 'новое'], body: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>' },
  { id: 'zap', name: 'Zap', ru: 'Молния', tags: ['fast', 'энергия', 'быстро'], body: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>' },
  { id: 'sun', name: 'Sun', ru: 'Солнце', tags: ['light', 'день', 'погода'], body: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>' },
  { id: 'moon', name: 'Moon', ru: 'Луна', tags: ['dark', 'ночь'], body: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>' },
  { id: 'globe', name: 'Globe', ru: 'Глобус', tags: ['web', 'мир', 'сайт', 'интернет'], body: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>' },
  { id: 'message-circle', name: 'Message', ru: 'Сообщение', tags: ['chat', 'чат', 'комментарий'], body: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>' },
  { id: 'bookmark', name: 'Bookmark', ru: 'Закладка', tags: ['save', 'сохранить'], body: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>' },
  { id: 'award', name: 'Award', ru: 'Награда', tags: ['badge', 'медаль', 'качество'], body: '<circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/>' },
  { id: 'gift', name: 'Gift', ru: 'Подарок', tags: ['present', 'бонус', 'акция'], body: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>' },
  { id: 'coffee', name: 'Coffee', ru: 'Кофе', tags: ['cafe', 'кафе', 'чашка'], body: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>' },
  { id: 'send', name: 'Send', ru: 'Телеграм / Отправить', tags: ['telegram', 'paper-plane', 'самолётик'], body: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>' },
  { id: 'menu', name: 'Menu', ru: 'Меню', tags: ['burger', 'список'], body: '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>' },
  { id: 'info', name: 'Info', ru: 'Информация', tags: ['help', 'справка'], body: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>' },
  { id: 'alert-circle', name: 'Alert', ru: 'Внимание', tags: ['warning', 'ошибка'], body: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>' },
];

export function buildCatalogIconSvg(entry: CatalogIconEntry, size = 48): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="#1c1b1a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${entry.body}</svg>`;
}
