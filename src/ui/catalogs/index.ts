import type { CatalogEntry, CatalogPackId, CatalogPackMeta } from './types';

export * from './types';
export * from './search';
export * from './geometry';

export const CATALOG_PACKS: ReadonlyArray<CatalogPackMeta> = [
  {
    id: 'lucide',
    label: 'Lucide (контурные)',
    shortLabel: 'Контур',
    license: 'ISC / MIT',
    author: 'Lucide Contributors (часть иконок: Feather, Cole Bemis)',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl: 'https://lucide.dev',
    licenseFile: 'legal/LUCIDE-ISC-MIT.txt',
    style: 'stroke',
    viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
    strokeWidth: 2,
  },
  {
    id: 'heroicons-solid',
    label: 'Heroicons (залитые)',
    shortLabel: 'Заливка',
    license: 'MIT',
    author: 'Tailwind Labs, Inc.',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl: 'https://github.com/tailwindlabs/heroicons',
    licenseFile: 'legal/HEROICONS-MIT.txt',
    style: 'fill',
    viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
  },
  {
    id: 'material-expressive',
    label: 'Material 3 Expressive',
    shortLabel: 'Фигуры M3',
    license: 'Apache 2.0',
    author: 'The Android Open Source Project',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl:
      'https://github.com/androidx/androidx/blob/080d2b3e5326ba80392d93442c4a51a02dc22650/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/MaterialShapes.kt',
    licenseFile: 'legal/APACHE-2.0.txt',
    style: 'fill',
    viewBox: { minX: 0, minY: 0, width: 1, height: 1 },
  },
];

const packCache = new Map<CatalogPackId, Promise<ReadonlyArray<CatalogEntry>>>();

/**
 * Лениво загружает данные выбранного набора каталога и кеширует результат в памяти.
 */
export function loadCatalogPack(packId: CatalogPackId): Promise<ReadonlyArray<CatalogEntry>> {
  const cached = packCache.get(packId);
  if (cached) {
    return cached;
  }

  let loader: Promise<ReadonlyArray<CatalogEntry>>;
  switch (packId) {
    case 'lucide':
      loader = import('./lucideData').then((m) => m.LUCIDE_CATALOG);
      break;
    case 'heroicons-solid':
      loader = import('./heroiconsSolidData').then((m) => m.HEROICONS_SOLID_CATALOG);
      break;
    case 'material-expressive':
      loader = import('./materialExpressiveData').then((m) => m.MATERIAL_EXPRESSIVE_CATALOG);
      break;
  }

  // При ошибке загрузки сбрасываем кеш, чтобы пользователь мог повторить попытку
  loader.catch(() => {
    packCache.delete(packId);
  });

  packCache.set(packId, loader);
  return loader;
}

export function getCatalogPackMeta(packId: CatalogPackId): CatalogPackMeta {
  const found = CATALOG_PACKS.find((p) => p.id === packId);
  if (!found) {
    throw new Error(`Unknown catalog pack: ${packId}`);
  }
  return found;
}
