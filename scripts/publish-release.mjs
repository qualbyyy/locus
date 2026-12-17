#!/usr/bin/env node
/**
 * Однокнопочный релиз Locus (кнопка «Релиз + сайт» в T3 Code):
 * 1. Проверяет ветку master.
 * 2. Если тег v<version> из package.json уже существует — автоматически
 *    поднимает patch-версию (например 26.12.4 → 26.12.5) и синхронизирует все 5 манифестов
 *    и экран загрузки index.html:
 *    package.json, package-lock.json, src-tauri/tauri.conf.json,
 *    src-tauri/Cargo.toml, src-tauri/Cargo.lock, index.html.
 *    Если тега ещё нет — использует текущую версию и при необходимости синхронизирует манифесты.
 * 3. Если есть незакоммиченные изменения — делает commit.
 * 4. Пушит master, создаёт и пушит тег v<version> (GitHub Release: Linux + Windows + Portable).
 * 5. Переводит ветку web на HEAD (fast-forward) и пушит её (деплой locus.qualby.ru).
 *
 * Использование:
 *   npm run release:publish
 *   node scripts/publish-release.mjs --dry-run
 *   node scripts/publish-release.mjs --version 27.1.0
 */

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DRY_RUN = process.argv.includes('--dry-run');

function getExplicitVersionArg() {
  const idx = process.argv.indexOf('--version');
  if (idx !== -1 && process.argv[idx + 1]) {
    const version = process.argv[idx + 1].replace(/^v/, '').trim();
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      fail(`Некорректная версия "${version}". Ожидается формат X.Y.Z (например 26.12.11).`);
    }
    return version;
  }
  return null;
}

function git(args, options = {}) {
  const { allowFailure = false, inherit = false } = options;
  try {
    const out = execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });
    return typeof out === 'string' ? out.trim() : '';
  } catch (err) {
    if (allowFailure) return null;
    const stderr = err?.stderr ? String(err.stderr).trim() : err.message;
    fail(`git ${args.join(' ')} завершился с ошибкой:\n${stderr}`);
  }
}

function fail(message) {
  console.error(`\n[release:publish] ОШИБКА: ${message}\n`);
  process.exit(1);
}

function readCargoTomlVersion(path) {
  const text = readFileSync(path, 'utf8');
  const pkgMatch = text.match(/\[package\][\s\S]*?(?=\n\[|$)/);
  if (!pkgMatch) return null;
  const verMatch = pkgMatch[0].match(/^\s*version\s*=\s*"([^"]+)"/m);
  return verMatch ? verMatch[1] : null;
}

function readCargoLockVersion(path, pkgName) {
  const text = readFileSync(path, 'utf8');
  const blocks = text.split('[[package]]');
  for (const block of blocks) {
    if (new RegExp(`^\\s*name\\s*=\\s*"${pkgName}"\\s*$`, 'm').test(block)) {
      const verMatch = block.match(/^\s*version\s*=\s*"([^"]+)"/m);
      return verMatch ? verMatch[1] : null;
    }
  }
  return null;
}

const SPLASH_VERSION_RE = /(<div class="locus-splash-version">)([^<]*)(<\/div>)/;
const RELEASE_FILES = [
  'package.json',
  'package-lock.json',
  'src-tauri/tauri.conf.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'index.html',
];

function readIndexHtmlSplashVersion(path) {
  const text = readFileSync(path, 'utf8');
  const match = text.match(SPLASH_VERSION_RE);
  return match ? match[2] : null;
}

function readAllManifestVersions() {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(resolve(ROOT, 'package-lock.json'), 'utf8'));
  const tauriConf = JSON.parse(readFileSync(resolve(ROOT, 'src-tauri/tauri.conf.json'), 'utf8'));

  return [
    ['package.json', pkg.version],
    ['package-lock.json (version)', lock.version],
    ['package-lock.json (packages[""])', lock.packages?.['']?.version],
    ['src-tauri/tauri.conf.json', tauriConf.version],
    ['src-tauri/Cargo.toml', readCargoTomlVersion(resolve(ROOT, 'src-tauri/Cargo.toml'))],
    ['src-tauri/Cargo.lock (locus)', readCargoLockVersion(resolve(ROOT, 'src-tauri/Cargo.lock'), 'locus')],
    ['index.html (locus-splash-version)', readIndexHtmlSplashVersion(resolve(ROOT, 'index.html'))],
  ];
}

function writeAllManifestVersions(nextVersion) {
  const pkgPath = resolve(ROOT, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  pkg.version = nextVersion;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

  const lockPath = resolve(ROOT, 'package-lock.json');
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  lock.version = nextVersion;
  if (lock.packages?.['']) {
    lock.packages[''].version = nextVersion;
  }
  writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');

  const tauriPath = resolve(ROOT, 'src-tauri/tauri.conf.json');
  const tauriConf = JSON.parse(readFileSync(tauriPath, 'utf8'));
  tauriConf.version = nextVersion;
  writeFileSync(tauriPath, `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');

  const cargoTomlPath = resolve(ROOT, 'src-tauri/Cargo.toml');
  const cargoToml = readFileSync(cargoTomlPath, 'utf8');
  const updatedCargoToml = cargoToml.replace(
    /(\[package\][\s\S]*?^\s*version\s*=\s*")([^"]+)(")/m,
    `$1${nextVersion}$3`,
  );
  if (updatedCargoToml === cargoToml && readCargoTomlVersion(cargoTomlPath) !== nextVersion) {
    fail('Не удалось обновить version в src-tauri/Cargo.toml.');
  }
  writeFileSync(cargoTomlPath, updatedCargoToml, 'utf8');

  const cargoLockPath = resolve(ROOT, 'src-tauri/Cargo.lock');
  const cargoLock = readFileSync(cargoLockPath, 'utf8');
  const updatedCargoLock = cargoLock.replace(
    /(\[\[package\]\]\s*\nname\s*=\s*"locus"\s*\nversion\s*=\s*")([^"]+)(")/,
    `$1${nextVersion}$3`,
  );
  if (updatedCargoLock === cargoLock && readCargoLockVersion(cargoLockPath, 'locus') !== nextVersion) {
    fail('Не удалось обновить version для пакета locus в src-tauri/Cargo.lock.');
  }
  writeFileSync(cargoLockPath, updatedCargoLock, 'utf8');

  const indexHtmlPath = resolve(ROOT, 'index.html');
  const indexHtml = readFileSync(indexHtmlPath, 'utf8');
  if (!SPLASH_VERSION_RE.test(indexHtml)) {
    fail('Не удалось найти <div class="locus-splash-version"> в index.html.');
  }
  const updatedIndexHtml = indexHtml.replace(SPLASH_VERSION_RE, `$1${nextVersion}$3`);
  writeFileSync(indexHtmlPath, updatedIndexHtml, 'utf8');
  if (readIndexHtmlSplashVersion(indexHtmlPath) !== nextVersion) {
    fail('Не удалось обновить версию экрана загрузки в index.html.');
  }
}

function tagExists(tag) {
  const localTag = git(['rev-parse', '-q', '--verify', `refs/tags/${tag}`], { allowFailure: true });
  if (localTag) return true;
  const remoteTag = git(['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { allowFailure: true });
  return Boolean(remoteTag);
}

function bumpPatchVersion(version) {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-.+)?$/);
  if (!match) {
    fail(`Неподдерживаемый формат версии для авто-бампа: "${version}". Укажи версию через --version X.Y.Z.`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  let patch = Number(match[3]) + 1;
  while (tagExists(`v${major}.${minor}.${patch}`)) {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}

function runStep(label, args) {
  if (DRY_RUN) {
    console.log(`[dry-run] ${label}: git ${args.join(' ')}`);
    return;
  }
  console.log(`\n→ ${label}`);
  git(args, { inherit: true });
}

// 1. Проверка ветки и отсутствие неотслеживаемых файлов
const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
if (branch !== 'master') {
  fail(`Релиз можно запускать только с ветки master (сейчас: ${branch}).`);
}

const untracked = git(['ls-files', '--others', '--exclude-standard']);
if (untracked) {
  const list = untracked
    .split('\n')
    .filter(Boolean)
    .map((file) => `  - ${file}`)
    .join('\n');
  fail(
    `Обнаружены неотслеживаемые файлы (untracked). Добавь нужные через git add, удали лишние или внеси в .gitignore:\n${list}`,
  );
}

// 2. Определение целевой версии и обновление 5 манифестов при необходимости
const versionsBefore = readAllManifestVersions();
const currentVersion = versionsBefore[0][1];
if (!currentVersion) {
  fail('Не удалось прочитать version из package.json.');
}

const explicitVersion = getExplicitVersionArg();
let targetVersion = explicitVersion || currentVersion;

if (explicitVersion) {
  if (tagExists(`v${explicitVersion}`)) {
    fail(`Тег v${explicitVersion} уже существует.`);
  }
} else if (tagExists(`v${currentVersion}`)) {
  const statusBefore = git(['status', '--porcelain']);
  const headSha = git(['rev-parse', 'HEAD']);
  const tagSha = git(['rev-list', '-n', '1', `v${currentVersion}`], { allowFailure: true });
  if (statusBefore.length === 0 && tagSha && headSha === tagSha) {
    fail(`После тега v${currentVersion} нет новых коммитов и незакоммиченных изменений — релизить нечего.`);
  }
  targetVersion = bumpPatchVersion(currentVersion);
  console.log(`[release:publish] Тег v${currentVersion} уже существует → авто-поднятие версии до ${targetVersion}`);
}

const needsManifestSync = versionsBefore.some(([, v]) => v !== targetVersion);
if (needsManifestSync) {
  if (DRY_RUN) {
    console.log(`[dry-run] Обновление версии до ${targetVersion} в 5 манифестах и index.html`);
  } else {
    console.log(`→ Обновляем версию до ${targetVersion} в 5 манифестах и index.html...`);
    writeAllManifestVersions(targetVersion);
    const versionsAfter = readAllManifestVersions();
    const mismatches = versionsAfter.filter(([, v]) => v !== targetVersion);
    if (mismatches.length > 0) {
      const table = versionsAfter.map(([file, v]) => `  - ${file}: ${v ?? '<отсутствует>'}`).join('\n');
      fail(`После обновления обнаружен рассинхрон версий:\n${table}`);
    }
  }
}

const tag = `v${targetVersion}`;
console.log(`[release:publish] Подготовка релиза ${tag}${DRY_RUN ? ' (DRY RUN)' : ''}`);

// 3. Проверка безопасности fast-forward для ветки web
const hasLocalWeb = git(['rev-parse', '-q', '--verify', 'refs/heads/web'], { allowFailure: true });
if (hasLocalWeb) {
  const isAncestor = git(['merge-base', '--is-ancestor', 'web', 'HEAD'], { allowFailure: true });
  if (isAncestor === null) {
    fail('Локальная ветка web содержит коммиты, которых нет в master. Сначала синхронизируй ветки вручную.');
  }
}

// 4. Коммит незакоммиченных изменений (только отслеживаемые файлы, без untracked)
const changedTracked = (git(['diff', '--name-only', '-z', 'HEAD'], { allowFailure: true }) || '')
  .split('\0')
  .filter(Boolean);
if (changedTracked.length > 0 || (DRY_RUN && needsManifestSync)) {
  const filesToStage = Array.from(new Set([...changedTracked, ...RELEASE_FILES]));
  runStep('Индексируем изменения отслеживаемых файлов', ['add', '--', ...filesToStage]);
  runStep(`Создаём релизный коммит ${tag}`, ['commit', '-m', `feat: release ${targetVersion}`]);
} else {
  console.log('→ Нет изменений в отслеживаемых файлах, используем текущий HEAD master.');
}

// 5. Push master
runStep('Отправляем master в origin', ['push', 'origin', 'master']);

// 6. Тег и push тега (запуск .github/workflows/release.yml)
runStep(`Создаём аннотированный тег ${tag}`, ['tag', '-a', tag, '-m', `Release ${tag}`]);
runStep(`Отправляем тег ${tag} в origin (GitHub Release)`, ['push', 'origin', tag]);

// 7. Обновление ветки web и push (запуск .github/workflows/pages.yml)
runStep('Переводим ветку web на текущий релиз (fast-forward)', ['branch', '-f', 'web', 'HEAD']);
runStep('Отправляем ветку web в origin (деплой locus.qualby.ru)', ['push', 'origin', 'web']);

console.log(`
✓ Релиз ${tag} и обновление сайта ${DRY_RUN ? 'проверены (dry-run)' : 'запущены'}!
  • Сборки и деплой: https://github.com/qualbyyy/locus/actions
  • GitHub Releases: https://github.com/qualbyyy/locus/releases
  • Веб-демо:        https://locus.qualby.ru
`);
