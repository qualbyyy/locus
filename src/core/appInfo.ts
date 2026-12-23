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
  displayVersion: string;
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
const repositoryUrl = 'https://github.com/qualbyyy/locus';

export const APP_INFO: AppInfo = {
  name: 'Locus',
  version: packageMetadata.version || unavailable,
  displayVersion: (packageMetadata.version || unavailable).replace(/\.0$/, ''),
  codename: 'Valdai',
  build: 'Tauri / React',
  license: 'Locus Source-Available Noncommercial 1.0',
  licenseSummary:
    'Сборка предназначена только для личного некоммерческого использования. Организациям и учебным заведениям требуется платная образовательная или коммерческая лицензия.',
  copyright: '© 2026–2027 qualbyy',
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
    title: 'Соглашение (EULA)',
    subtitle: 'ст. 1286 ГК РФ',
    content: eulaText,
  },
  {
    id: 'license',
    title: 'Locus Source-Available Noncommercial 1.0',
    subtitle: 'Некоммерческая лицензия',
    content: licenseText,
  },
  {
    id: 'privacy',
    title: 'Конфиденциальность',
    subtitle: 'Локальная работа, 152-ФЗ',
    content: privacyText,
  },
  {
    id: 'third-party',
    title: 'Компоненты Open-Source',
    subtitle: 'Библиотеки и лицензии',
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
  const codename = runtime.mode === 'Tauri' ? APP_INFO.codename : 'Valdai Demo';
  return [
    `Locus ${runtime.appVersion} ${codename}`,
    `Платформа: ${runtime.platform}`,
    `Режим: ${runtime.mode}`,
    `User agent: ${runtime.userAgent}`,
  ].join('\n');
}
