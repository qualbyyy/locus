import apache20Text from '../../../legal/APACHE-2.0.txt?raw';
import heroiconsMitText from '../../../legal/HEROICONS-MIT.txt?raw';
import lucideLicenseText from '../../../legal/LUCIDE-ISC-MIT.txt?raw';
import type { CatalogPackId } from './types';

export interface CatalogLicenseInfo {
  packId: CatalogPackId;
  packName: string;
  author: string;
  license: string;
  summaryRu: string;
  attributionUrl: string;
  licenseFile: string;
  licenseText: string;
}

export const CATALOG_LICENSES: Record<CatalogPackId, CatalogLicenseInfo> = {
  lucide: {
    packId: 'lucide',
    packName: 'Lucide Icons',
    author: 'Lucide Icons and Contributors (часть иконок: Feather, Cole Bemis)',
    license: 'ISC / MIT (Feather)',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl: 'https://lucide.dev',
    licenseFile: 'legal/LUCIDE-ISC-MIT.txt',
    licenseText: lucideLicenseText,
  },
  'heroicons-solid': {
    packId: 'heroicons-solid',
    packName: 'Heroicons 24/solid',
    author: 'Tailwind Labs, Inc.',
    license: 'MIT',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl: 'https://github.com/tailwindlabs/heroicons',
    licenseFile: 'legal/HEROICONS-MIT.txt',
    licenseText: heroiconsMitText,
  },
  'material-expressive': {
    packId: 'material-expressive',
    packName: 'Material 3 Expressive Shapes',
    author: 'The Android Open Source Project',
    license: 'Apache 2.0',
    summaryRu: 'Можно использовать в учебных и коммерческих работах',
    attributionUrl:
      'https://github.com/androidx/androidx/blob/080d2b3e5326ba80392d93442c4a51a02dc22650/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/MaterialShapes.kt',
    licenseFile: 'legal/APACHE-2.0.txt',
    licenseText: apache20Text,
  },
};

export function getCatalogLicenseInfo(packId: CatalogPackId): CatalogLicenseInfo {
  return CATALOG_LICENSES[packId];
}
