import packageJson from '../../package.json';
import eulaText from '../../legal/EULA.md?raw';
import privacyText from '../../legal/PRIVACY.md?raw';
import thirdPartyNoticesText from '../../legal/THIRD_PARTY_NOTICES.md?raw';
import licenseText from '../../LICENSE?raw';

export interface AppContactLink {
  label: string;
  url: string;
}

export interface LegalDocument {
  id: 'eula' | 'license' | 'privacy' | 'third-party';
  title: string;
  subtitle: string;
  content: string;
}

export interface AppInfo {
  name: string;
  version: string;
  codename: string;
  build: string;
  license: string;
  licenseSummary: string;
  copyright: string;
  creator: string;
  contacts: string;
  contactsLinks: AppContactLink[];
  description: string;
  documentation: string;
  repository: string;
  issues: string;
  thirdParty: string;
}

const unavailable = 'Не указано';
const packageMetadata = packageJson as { version?: string; license?: string };
const repositoryUrl = 'https://github.com/qualbyy/locus';

export const APP_INFO: AppInfo = {
  name: 'Locus',
  version: packageMetadata.version || unavailable,
  codename: 'Baikal',
  build: 'Tauri / React',
  license: packageMetadata.license || unavailable,
  licenseSummary:
    'Бесплатно для личного некоммерческого использования. Организациям и учебным заведениям требуется коммерческая лицензия.',
  copyright: '© 2026 qualbyy. Все права защищены.',
  creator: 'qualbyy',
  contacts: 'qualbyyyy@yandex.ru',
  contactsLinks: [
    { label: 'qualbyyyy@yandex.ru', url: 'mailto:qualbyyyy@yandex.ru' },
  ],
  description: 'Локальный редактор векторной графики с автоматизацией рутинных задач.',
  documentation: `${repositoryUrl}#readme`,
  repository: repositoryUrl,
  issues: `${repositoryUrl}/issues`,
  thirdParty: 'React, Paper.js, Zustand, Tauri и другие компоненты с открытым исходным кодом.',
};

export const LEGAL_DOCUMENTS: LegalDocument[] = [
  {
    id: 'eula',
    title: 'Лицензионное соглашение (EULA) и правила использования',
    subtitle: 'Договор присоединения по ст. 1286 ГК РФ',
    content: eulaText,
  },
  {
    id: 'license',
    title: 'Лицензия PolyForm Noncommercial 1.0.0',
    subtitle: 'Условия некоммерческого использования исходного кода',
    content: licenseText,
  },
  {
    id: 'privacy',
    title: 'Политика конфиденциальности',
    subtitle: 'Обработка данных и локальная работа (152-ФЗ)',
    content: privacyText,
  },
  {
    id: 'third-party',
    title: 'Сторонние компоненты (Open-Source)',
    subtitle: 'Список библиотек и их лицензий',
    content: thirdPartyNoticesText,
  },
];

export interface RuntimeDiagnostics {
  appVersion: string;
  platform: string;
  userAgent: string;
  mode: string;
}

export function getRuntimeDiagnostics(): RuntimeDiagnostics {
  const nav = globalThis.navigator;
  const win = globalThis.window as (Window & { __TAURI_INTERNALS__?: unknown }) | undefined;
  return {
    appVersion: APP_INFO.version,
    platform: nav?.platform || unavailable,
    userAgent: nav?.userAgent || unavailable,
    mode: win && '__TAURI_INTERNALS__' in win ? 'Tauri' : 'Browser',
  };
}

export function formatDiagnostics(runtime: RuntimeDiagnostics): string {
  return [
    `Locus ${runtime.appVersion} ${APP_INFO.codename}`,
    `Платформа: ${runtime.platform}`,
    `Режим: ${runtime.mode}`,
    `User agent: ${runtime.userAgent}`,
  ].join('\n');
}
