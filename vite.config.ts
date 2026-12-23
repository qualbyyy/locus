import path from 'node:path';
import type { Plugin } from 'vitest/config';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const isWebDemo = process.env.VITE_WEB_DEMO === 'true';

const WEB_DEMO_PKG_STUBS: Record<string, string> = {
  'ag-psd': 'export default {};',
  'pdf-lib': 'export default {};',
  fzstd: 'export const decompress = () => { throw new Error("Недоступно в веб-демо"); };',
};

const WEB_DEMO_SRC_STUBS: Record<string, string> = {
  '/src/ui/PrintExportModal': 'export const PrintExportModal = () => null;',
  '/src/ui/CommandBar': 'export const CommandBar = () => null;',
  '/src/ui/AiTaskIndicator': 'export const AiTaskIndicator = () => null;',
  '/src/ui/settings/AiTab': 'export const AiTab = () => null;',
  '/src/ui/education/SubmitWorkModal': 'export const SubmitWorkModal = () => null;',
  '/src/ui/education/TaskBuilderModal': 'export const TaskBuilderModal = () => null;',
  '/src/ui/education/TaskPanel': 'export const TaskPanel = () => null;',
  '/src/ui/education/TeacherReviewPanel': 'export const TeacherReviewPanel = () => null;',
  '/src/ai/taskStore':
    'const s = { status: "idle", prompt: "", log: [], answer: "", streamText: "", error: null, errorRetryable: false, promptHistory: [], step: null, minimized: false, canUndo: false, attachments: [], addAttachment: () => {}, updateAttachmentPalette: () => {}, removeAttachment: () => {}, clearAttachments: () => {}, start: async () => {}, retry: async () => {}, stop: () => {}, clearResult: () => {}, revertLastRun: () => {}, minimize: () => {}, restore: () => {}, reset: () => {} }; export const useAiTaskStore = (sel) => (typeof sel === "function" ? sel(s) : s); useAiTaskStore.getState = () => s;',
  '/src/ai/modelsStore':
    'const s = { fetchedModelsMap: {}, fetchingProvider: null, fetchError: null, setFetchedModels: () => {}, setFetchedModelsMap: () => {}, fetchModels: async () => [], clearFetchError: () => {} }; export const useAiModelsStore = (sel) => (typeof sel === "function" ? sel(s) : s); useAiModelsStore.getState = () => s;',
  '/src/ai/statusWords':
    'export const AI_STATUS_WORDS = []; export const pickStatusWordIndex = () => 0;',
  '/src/export/toPsd':
    'export const sceneToPsdBytes = async () => { throw new Error("Недоступно в веб-демо"); };',
  '/src/export/toAi':
    'export const sceneToAiBytes = async () => { throw new Error("Недоступно в веб-демо"); }; export const inspectSceneForPrintExport = () => ({ warnings: [], errors: [] });',
  '/src/export/printRaster':
    'export const createPrintMemoryBudget = () => ({ accumulatedBytes: 0, maxJobBytes: 0, maxScratchBytes: 0 }); export const rasterizeLayerForPrintPdf = async () => null;',
  '/src/export/importAi':
    'export const importAiBytes = async () => { throw new Error("Недоступно в веб-демо"); };',
  '/src/export/importFig':
    'export const importFigBytes = async () => { throw new Error("Недоступно в веб-демо"); };',
  '/src/export/toFig':
    'export const sceneToFigBytes = async () => { throw new Error("Недоступно в веб-демо"); };',
  '/src/app/useMcpBridge': 'export const useMcpBridge = () => {};',
  '/src/mcp/bridgeDispatch':
    'export const dispatchMcpMethod = async () => { throw new Error("Недоступно в веб-демо"); };',
};

const WEB_DEMO_FORBIDDEN_MODULE_PATTERNS: RegExp[] = [
  /node_modules\/pdf-lib\//,
  /node_modules\/ag-psd\//,
  /node_modules\/fzstd\//,
  /\/src\/export\/(?:toAi|printRaster|importAi|toFig|importFig|toPsd)\./,
  /\/src\/ui\/(?:PrintExportModal|CommandBar|AiTaskIndicator)\./,
  /\/src\/ui\/settings\/AiTab\./,
  /\/src\/app\/useMcpBridge\./,
  /\/src\/mcp\/bridgeDispatch\./,
  /\/src\/ai\/(?!types\.ts)/,
];

function webDemoStripPlugin(): Plugin {
  const rootDir = path.resolve(import.meta.dirname).replace(/\\/g, '/');
  return {
    name: 'locus-web-demo-strip',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source in WEB_DEMO_PKG_STUBS) {
        return `\0web-demo-pkg:${source}`;
      }
      if (!importer || !source.startsWith('.')) return null;
      const resolved = path
        .resolve(path.dirname(importer), source)
        .replace(/\\/g, '/')
        .replace(/\.(tsx?|jsx?|mjs)$/, '');
      if (!resolved.startsWith(rootDir)) return null;
      const rel = resolved.slice(rootDir.length);
      if (rel in WEB_DEMO_SRC_STUBS) {
        return `\0web-demo-src:${rel}`;
      }
      return null;
    },
    load(id) {
      if (id.startsWith('\0web-demo-pkg:')) {
        return WEB_DEMO_PKG_STUBS[id.slice('\0web-demo-pkg:'.length)] ?? null;
      }
      if (id.startsWith('\0web-demo-src:')) {
        return WEB_DEMO_SRC_STUBS[id.slice('\0web-demo-src:'.length)] ?? null;
      }
      return null;
    },
    generateBundle(_options, bundle) {
      const leaks: string[] = [];
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        for (const moduleId of output.moduleIds) {
          if (moduleId.startsWith('\0web-demo-')) continue;
          const norm = moduleId.replace(/\\/g, '/');
          if (WEB_DEMO_FORBIDDEN_MODULE_PATTERNS.some((re) => re.test(norm))) {
            leaks.push(`${output.fileName} -> ${norm}`);
          }
        }
      }
      if (leaks.length > 0) {
        this.error(
          `Web demo bundle leaked forbidden desktop modules:\n${leaks.slice(0, 12).join('\n')}`
        );
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE || './',
  plugins: [...(isWebDemo ? [webDemoStripPlugin()] : []), react(), tailwindcss()],
  clearScreen: false,
  build: {
    chunkSizeWarningLimit: 850,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules\/(react|react-dom|scheduler)\//,
              priority: 30,
            },
            {
              name: 'vendor-paper',
              test: /node_modules\/paper\//,
              priority: 25,
            },
            {
              name: 'vendor-jszip',
              test: /node_modules\/jszip\//,
              priority: 20,
            },
            {
              name: 'vendor-tauri',
              test: /node_modules\/@tauri-apps\//,
              priority: 15,
            },
            {
              name: 'vendor-ui',
              test: /node_modules\/(lucide-react|zustand|zundo)\//,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  test: {
    environment: 'jsdom',
    pool: 'vmThreads',
    setupFiles: ['./tests/setup.ts'],
    // Рабочая папка harness (артефакты запусков) не является частью проекта.
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/e2e/**',
      '**/.zwork/**',
      '**/.worktrees/**',
      '**/.superpowers/**',
      '**/.agents/**',
      '**/src-tauri/**',
    ],
    // Тяжёлые тесты (fontkit, булевы операции, pdf-lib/ag-psd) на 3.6 GiB RAM
    // могут превышать дефолтные 5 с при параллельной загрузке.
    testTimeout: 20000,
  },
});
