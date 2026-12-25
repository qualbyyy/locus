import { CATALOG_CATEGORIES, type CatalogEntry } from './types';

const CATEGORY_LABEL_MAP = new Map<string, string>(
  CATALOG_CATEGORIES.map((cat) => [cat.id, cat.label])
);

/**
 * Нормализация текста для нечувствительного к регистру и букве «ё» поиска.
 */
export function normalizeSearchText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Фильтрует записи каталога по категории и всем токенам поискового запроса.
 * Ищет в `ru`, `name`, `id`, `tags` и русском названии категории.
 */
export function filterCatalogEntries(
  entries: ReadonlyArray<CatalogEntry>,
  query: string,
  category?: string
): CatalogEntry[] {
  const activeCategory = category && category !== 'all' ? category : undefined;
  const normalizedQuery = normalizeSearchText(query);
  const tokens = normalizedQuery ? normalizedQuery.split(' ') : [];

  const result: CatalogEntry[] = [];
  for (const entry of entries) {
    if (activeCategory && entry.category !== activeCategory) {
      continue;
    }
    if (tokens.length === 0) {
      result.push(entry);
      continue;
    }

    const categoryLabel = CATEGORY_LABEL_MAP.get(entry.category) ?? entry.category;
    const haystack = normalizeSearchText(
      [entry.ru, entry.name, entry.id, categoryLabel, ...entry.tags].join(' ')
    );

    let matchesAll = true;
    for (const token of tokens) {
      if (!haystack.includes(token)) {
        matchesAll = false;
        break;
      }
    }
    if (matchesAll) {
      result.push(entry);
    }
  }
  return result;
}
