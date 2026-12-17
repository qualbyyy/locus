#!/usr/bin/env node
/**
 * Собирает MCP-сервер Locus (mcp/src/server.ts -> mcp/dist/server.mjs)
 * в автономный Node ESM-модуль через встроенный Vite/Rolldown.
 */
import { chmodSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'vite';

const ROOT = path.resolve(import.meta.dirname, '..');
const ENTRY = path.join(ROOT, 'mcp', 'src', 'server.ts');
const OUT_DIR = path.join(ROOT, 'mcp', 'dist');
const OUT_FILE = path.join(OUT_DIR, 'server.mjs');
const PUBLIC_FONTS_DIR = path.join(ROOT, 'public', 'fonts');
const OUT_FONTS_DIR = path.join(OUT_DIR, 'fonts');

await build({
  root: ROOT,
  configFile: false,
  logLevel: 'warn',
  define: {
    'import.meta.env.VITE_WEB_DEMO': JSON.stringify('false'),
  },
  ssr: {
    target: 'node',
  },
  build: {
    ssr: ENTRY,
    outDir: OUT_DIR,
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    sourcemap: false,
    rolldownOptions: {
      output: {
        format: 'es',
        entryFileNames: 'server.mjs',
        codeSplitting: false,
      },
    },
  },
});

const built = readFileSync(OUT_FILE, 'utf8');
if (!built.startsWith('#!/usr/bin/env node')) {
  writeFileSync(OUT_FILE, `#!/usr/bin/env node\n${built}`, 'utf8');
}
if (process.platform !== 'win32') {
  chmodSync(OUT_FILE, 0o755);
}
if (existsSync(PUBLIC_FONTS_DIR)) {
  cpSync(PUBLIC_FONTS_DIR, OUT_FONTS_DIR, { recursive: true });
  console.log(`[mcp:build] Copied fonts to ${path.relative(ROOT, OUT_FONTS_DIR)}`);
}

console.log(`[mcp:build] Built ${path.relative(ROOT, OUT_FILE)} (${Math.round(built.length / 1024)} KiB)`);
