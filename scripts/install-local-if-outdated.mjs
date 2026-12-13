#!/usr/bin/env node
/**
 * Проверяет, устарела ли локально установленная версия Locus (~/.local/opt/locus/locus).
 * Если программа не установлена, версия/коммит изменились или в исходниках есть
 * более свежие/незакоммиченные правки — собирает релизный бинарник с учётом лимитов RAM
 * (NODE_OPTIONS=--max-old-space-size=512, cargo build --release -j 2) и устанавливает
 * его через scripts/install-linux-launcher.mjs.
 *
 * Использование:
 *   npm run install:local
 *   node scripts/install-local-if-outdated.mjs --check
 *   node scripts/install-local-if-outdated.mjs --force
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { installLauncher } from './install-linux-launcher.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const HOME = process.env.HOME ?? homedir();
const INSTALLED_DIR = path.join(HOME, '.local', 'opt', 'locus');
const INSTALLED_BIN = path.join(INSTALLED_DIR, 'locus');
const STAMP_PATH = path.join(INSTALLED_DIR, '.installed-build.json');
const BUILT_BIN = path.join(ROOT, 'src-tauri', 'target', 'release', 'locus');

const CHECK_ONLY = process.argv.includes('--check');
const FORCE = process.argv.includes('--force');

function run(cmd, args, options = {}) {
  const { cwd = ROOT, env = process.env, inherit = false, allowFailure = false } = options;
  try {
    const out = execFileSync(cmd, args, {
      cwd,
      env,
      encoding: 'utf8',
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
    });
    return typeof out === 'string' ? out.trim() : '';
  } catch (err) {
    if (allowFailure) return null;
    const stderr = err?.stderr ? String(err.stderr).trim() : err.message;
    console.error(`\n[install:local] ОШИБКА при выполнении "${cmd} ${args.join(' ')}":\n${stderr}\n`);
    process.exit(1);
  }
}

function getSourceFingerprint() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const commit = run('git', ['rev-parse', 'HEAD'], { allowFailure: true }) ?? 'unknown';
  const shortCommit = commit === 'unknown' ? 'unknown' : commit.slice(0, 7);

  // Отслеживаем только файлы, влияющие на сборку приложения
  const relevantPaths = [
    'src',
    'src-tauri/src',
    'src-tauri/Cargo.toml',
    'src-tauri/Cargo.lock',
    'src-tauri/tauri.conf.json',
    'src-tauri/capabilities',
    'src-tauri/icons',
    'public',
    'index.html',
    'package.json',
    'vite.config.ts',
    'legal',
    'LICENSE',
  ];

  const porcelain = run('git', ['status', '--porcelain', '--', ...relevantPaths], { allowFailure: true }) ?? '';
  let dirtyHash = '';
  if (porcelain.length > 0) {
    const diffText = run('git', ['diff', 'HEAD', '--', ...relevantPaths], { allowFailure: true }) ?? '';
    const hash = createHash('sha256').update(porcelain).update('\n').update(diffText);
    // Учитываем и неотслеживаемые файлы (untracked)
    for (const line of porcelain.split('\n')) {
      if (line.startsWith('?? ')) {
        const rel = line.slice(3).trim();
        const abs = path.join(ROOT, rel);
        try {
          const st = statSync(abs);
          if (st.isFile()) {
            hash.update(rel).update(String(st.mtimeMs)).update(String(st.size));
          }
        } catch {
          // игнорируем
        }
      }
    }
    dirtyHash = hash.digest('hex').slice(0, 12);
  }

  return {
    version: pkg.version ?? 'unknown',
    commit,
    shortCommit,
    dirtyHash,
  };
}

function readInstalledStamp() {
  if (!existsSync(INSTALLED_BIN) || !existsSync(STAMP_PATH)) {
    return null;
  }
  try {
    return JSON.parse(readFileSync(STAMP_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function getOutdatedReason(current, stamp) {
  if (FORCE) return 'запрошена принудительная переустановка (--force)';
  if (!existsSync(INSTALLED_BIN)) return 'Locus ещё не установлен в ~/.local/opt/locus/locus';
  if (!stamp) return 'установлена более старая сборка (без метаданных версии)';
  if (stamp.version !== current.version) {
    return `версия устарела (на ПК: ${stamp.version}, в проекте: ${current.version})`;
  }
  if (stamp.commit !== current.commit) {
    return `есть новые коммиты (на ПК: ${stamp.commit?.slice(0, 7) ?? '?'}, в проекте: ${current.shortCommit})`;
  }
  if ((stamp.dirtyHash ?? '') !== current.dirtyHash) {
    return 'есть незакоммиченные изменения в исходниках приложения';
  }
  return null;
}

const current = getSourceFingerprint();
const stamp = readInstalledStamp();
const reason = getOutdatedReason(current, stamp);

if (!reason) {
  console.log(
    `\n✓ На ПК уже установлена актуальная версия Locus ${current.version} (${current.shortCommit}${current.dirtyHash ? '+dirty' : ''}). Обновление не требуется.\n`,
  );
  process.exit(0);
}

console.log(`\n[install:local] Требуется обновление на ПК: ${reason}`);
if (CHECK_ONLY) {
  console.log('[install:local] Режим --check: сборка и установка пропущены.\n');
  process.exit(0);
}

// 1. Сборка фронтенда (с лимитом памяти 512 МБ для 3.6 GiB RAM)
console.log('\n→ [1/3] Собираем фронтенд (npm run build)...');
run('npm', ['run', 'build'], {
  cwd: ROOT,
  env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=512' },
  inherit: true,
});

// 2. Сборка релизного бинарника Tauri со встроенным dist (tauri/custom-protocol)
console.log('\n→ [2/3] Собираем релизный бинарник Rust (cargo build --release --features tauri/custom-protocol -j 2)...');
run('cargo', ['build', '--release', '--features', 'tauri/custom-protocol', '-j', '2'], {
  cwd: path.join(ROOT, 'src-tauri'),
  inherit: true,
});

// 3. Установка бинарника, симлинка, иконки и ярлыка .desktop
console.log('\n→ [3/3] Устанавливаем Locus в ~/.local ...');
const installed = await installLauncher({
  binaryPath: BUILT_BIN,
  projectRoot: ROOT,
  homeDir: HOME,
});

const nextStamp = {
  version: current.version,
  commit: current.commit,
  dirtyHash: current.dirtyHash,
  installedAt: new Date().toISOString(),
};
writeFileSync(STAMP_PATH, `${JSON.stringify(nextStamp, null, 2)}\n`, 'utf8');

console.log(`
✓ Locus ${current.version} (${current.shortCommit}${current.dirtyHash ? '+dirty' : ''}) установлен на ПК!
  • Бинарник: ${installed.binaryPath}
  • Команда:  ${installed.cliPath}
  • Ярлык:    ${installed.desktopPath}
`);
