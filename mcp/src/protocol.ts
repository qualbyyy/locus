import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import packageJson from '../../package.json';
import { callHeadless } from './headless';
import { callLiveBridge, probeLiveBridge, type LiveBridgeConnection } from './liveClient';
import { buildMcpToolList, getVectorToolDefinitions } from './toolsCatalog';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type McpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface McpServerOptions {
  /** Всегда работать в headless Node-режиме (не подключаться к окну Locus). */
  headlessOnly?: boolean;
  /** Компактный набор тулов (10 системных + locus_run_tool вместо 48 отдельных). */
  compact?: boolean;
  /** Инъекция тестового live-моста (для unit-тестов). */
  probeLive?: () => Promise<LiveBridgeConnection | null>;
  callLive?: (
    conn: LiveBridgeConnection,
    method: string,
    params: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2024-11-05',
  '2025-03-26',
  '2025-06-18',
]);
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const OPEN_FILE_EXTENSION = /\.(locus|svg|ai|fig)$/i;
const MAX_OPEN_FILE_BYTES = 24 * 1024 * 1024;

const SERVER_VERSION =
  typeof (packageJson as { version?: string }).version === 'string'
    ? (packageJson as { version: string }).version
    : '0.0.0';

const SERVER_INSTRUCTIONS = [
  'Locus MCP controls the Locus vector graphics editor (live open desktop window if running, otherwise seamless headless Node engine).',
  'Workflow tips:',
  '1. Call locus_status or locus_get_scene to see the active artboard size, mode (live/headless), and existing layers.',
  '2. Use locus_batch to create/style multiple layers in ONE call and ONE Undo step; reference previous step results with "$0.layerId" or "$prev.layerId".',
  '3. Call locus_render_preview after major changes to visually inspect the rendered PNG and fix overlaps, alignment, or contrast.',
  '4. Save with locus_save_file (.locus) or export with locus_export (svg, png, jpg, webp, ai, fig, psd).',
].join('\n');

const PROMPTS = [
  {
    name: 'locus_design_workflow',
    description:
      'Step-by-step best practices for designing posters, icons, logos, or UI layouts in Locus via MCP.',
    arguments: [
      {
        name: 'brief',
        description: 'What to design (e.g., minimalist cat logo, coffee shop poster 1080x1350).',
        required: true,
      },
    ],
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textResult(data: unknown): { content: McpContentBlock[] } {
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  return { content: [{ type: 'text', text }] };
}

function errorResult(message: string): { content: McpContentBlock[]; isError: true } {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

export function createMcpHandler(options: McpServerOptions = {}) {
  const headlessOnly = Boolean(options.headlessOnly);
  const compact = Boolean(options.compact);
  const probeFn = options.probeLive ?? probeLiveBridge;
  const callLiveFn = options.callLive ?? callLiveBridge;

  const tools = buildMcpToolList(compact);
  const vectorToolNames = new Set(getVectorToolDefinitions().map((t) => t.name));

  let lastFilePath: string | null = null;

  async function invokeEngine(
    method: string,
    params: Record<string, unknown> = {}
  ): Promise<{ mode: 'live' | 'headless'; data: Record<string, unknown>; live?: LiveBridgeConnection }> {
    if (!headlessOnly) {
      const live = await probeFn();
      if (live) {
        const data = await callLiveFn(live, method, params);
        return { mode: 'live', data, live };
      }
    }
    const data = await callHeadless(method, params);
    return { mode: 'headless', data };
  }

  async function callTool(
    name: string,
    rawArgs: Record<string, unknown>
  ): Promise<{ content: McpContentBlock[]; isError?: boolean }> {
    try {
      if (name === 'locus_status') {
        const res = await invokeEngine('get_status', {});
        return textResult({
          mode: res.mode,
          serverVersion: SERVER_VERSION,
          ...(res.live
            ? {
                liveBridge: {
                  pid: res.live.pid,
                  port: res.live.port,
                  appVersion: res.live.version,
                },
              }
            : {}),
          ...(lastFilePath ? { lastFilePath } : {}),
          document: res.data,
        });
      }

      if (name === 'locus_get_scene') {
        const res = await invokeEngine('get_scene', rawArgs);
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name === 'locus_render_preview') {
        const res = await invokeEngine('render_preview', rawArgs);
        const base64 = typeof res.data.base64 === 'string' ? res.data.base64 : '';
        const mimeType =
          typeof res.data.mimeType === 'string' ? res.data.mimeType : 'image/png';
        if (!base64) {
          return errorResult('Не удалось отрендерить превью холста');
        }
        return {
          content: [
            {
              type: 'image',
              data: base64,
              mimeType,
            },
            {
              type: 'text',
              text: JSON.stringify({
                mode: res.mode,
                width: res.data.width,
                height: res.data.height,
                mimeType,
              }),
            },
          ],
        };
      }

      if (name === 'locus_new_document') {
        const res = await invokeEngine('new_document', rawArgs);
        lastFilePath = null;
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name === 'locus_open_file') {
        const filePathRaw = typeof rawArgs.filePath === 'string' ? rawArgs.filePath.trim() : '';
        if (!filePathRaw) {
          return errorResult('Параметр filePath обязателен');
        }
        const resolvedPath = path.resolve(filePathRaw);
        if (!OPEN_FILE_EXTENSION.test(resolvedPath)) {
          return errorResult(
            'Неподдерживаемый формат файла: откройте .locus, .svg, .ai или .fig'
          );
        }
        const fileInfo = (await stat(resolvedPath)) as unknown as {
          isFile: () => boolean;
          size: number;
        };
        if (!fileInfo.isFile()) {
          return errorResult(`Путь не является файлом: ${resolvedPath}`);
        }
        if (fileInfo.size > MAX_OPEN_FILE_BYTES) {
          return errorResult(
            `Файл слишком большой (${(fileInfo.size / (1024 * 1024)).toFixed(1)} МБ): лимит 24 МБ`
          );
        }
        const buf = await readFile(resolvedPath);
        const fileName = path.basename(resolvedPath);
        const res = await invokeEngine('open_file_bytes', {
          fileName,
          base64: buf.toString('base64'),
        });
        if (/\.locus$/i.test(resolvedPath)) {
          lastFilePath = resolvedPath;
        } else {
          lastFilePath = null;
        }
        return textResult({
          mode: res.mode,
          filePath: resolvedPath,
          ...res.data,
        });
      }

      if (name === 'locus_save_file') {
        const filePathRaw =
          typeof rawArgs.filePath === 'string' && rawArgs.filePath.trim()
            ? rawArgs.filePath.trim()
            : lastFilePath;
        if (!filePathRaw) {
          return errorResult('Укажите filePath (например /path/to/project.locus)');
        }
        const normalizedPath = /\.locus$/i.test(filePathRaw)
          ? path.resolve(filePathRaw)
          : path.resolve(`${filePathRaw}.locus`);
        const res = await invokeEngine('build_locus_bytes', {});
        const base64 = typeof res.data.base64 === 'string' ? res.data.base64 : '';
        if (!base64) {
          return errorResult('Не удалось собрать архив .locus');
        }
        await mkdir(path.dirname(normalizedPath), { recursive: true });
        const bytes = Buffer.from(base64, 'base64');
        await writeFile(normalizedPath, bytes);
        lastFilePath = normalizedPath;
        return textResult({
          mode: res.mode,
          saved: true,
          filePath: normalizedPath,
          byteLength: bytes.byteLength,
        });
      }

      if (name === 'locus_export') {
        const format = typeof rawArgs.format === 'string' ? rawArgs.format.toLowerCase().trim() : '';
        if (!format) {
          return errorResult('Параметр format обязателен (svg, png, jpg, webp, ai, fig, psd)');
        }
        const filePathRaw =
          typeof rawArgs.filePath === 'string' && rawArgs.filePath.trim()
            ? rawArgs.filePath.trim()
            : null;
        const returnSvgText = Boolean(rawArgs.returnSvgText);
        if (!filePathRaw && !(format === 'svg' && returnSvgText)) {
          return errorResult(
            'Укажите filePath для сохранения файла (или returnSvgText: true для format="svg")'
          );
        }

        const res = await invokeEngine('export_bytes', rawArgs);
        const base64 = typeof res.data.base64 === 'string' ? res.data.base64 : '';
        if (!base64) {
          return errorResult('Не удалось получить данные экспорта');
        }
        let writtenPath: string | undefined;
        if (filePathRaw) {
          const resolvedPath = path.resolve(filePathRaw);
          await mkdir(path.dirname(resolvedPath), { recursive: true });
          await writeFile(resolvedPath, Buffer.from(base64, 'base64'));
          writtenPath = resolvedPath;
        }
        return textResult({
          mode: res.mode,
          format,
          mimeType: res.data.mimeType,
          byteLength: res.data.byteLength,
          ...(res.data.width !== undefined ? { width: res.data.width, height: res.data.height } : {}),
          ...(writtenPath ? { filePath: writtenPath } : {}),
          ...(format === 'svg' && returnSvgText && typeof res.data.text === 'string'
            ? { svg: res.data.text }
            : {}),
        });
      }

      if (name === 'locus_undo') {
        const res = await invokeEngine('undo', rawArgs);
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name === 'locus_redo') {
        const res = await invokeEngine('redo', rawArgs);
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name === 'locus_batch') {
        const res = await invokeEngine('execute_batch', rawArgs);
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name === 'locus_run_tool') {
        const rawTool = typeof rawArgs.tool === 'string' ? rawArgs.tool.trim() : '';
        const vectorName = rawTool.replace(/^locus_/, '');
        if (!vectorToolNames.has(vectorName)) {
          return errorResult(
            `Неизвестный векторный инструмент «${rawTool}». Прочитайте ресурс locus://tools для полного списка.`
          );
        }
        const args = isRecord(rawArgs.args) ? rawArgs.args : {};
        const res = await invokeEngine('execute_tool', {
          tool: vectorName,
          args,
          fitCamera: rawArgs.fitCamera === true,
        });
        return textResult({ mode: res.mode, ...res.data });
      }

      if (name.startsWith('locus_')) {
        const vectorName = name.slice('locus_'.length);
        if (vectorToolNames.has(vectorName)) {
          const res = await invokeEngine('execute_tool', {
            tool: vectorName,
            args: rawArgs,
          });
          return textResult({ mode: res.mode, ...res.data });
        }
      }

      return errorResult(`Неизвестный MCP-инструмент «${name}»`);
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleMessage(msg: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const hasId = msg.id !== undefined && msg.id !== null;
    const id = msg.id ?? null;

    if (msg.method === 'notifications/initialized' || msg.method === 'notifications/cancelled') {
      return null;
    }

    const params = isRecord(msg.params) ? msg.params : {};

    try {
      switch (msg.method) {
        case 'initialize': {
          const clientVer =
            typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
          const negotiated = SUPPORTED_PROTOCOL_VERSIONS.has(clientVer)
            ? clientVer
            : DEFAULT_PROTOCOL_VERSION;
          return hasId
            ? {
                jsonrpc: '2.0',
                id,
                result: {
                  protocolVersion: negotiated,
                  capabilities: {
                    tools: {},
                    resources: {},
                    prompts: {},
                  },
                  serverInfo: {
                    name: 'locus',
                    version: SERVER_VERSION,
                  },
                  instructions: SERVER_INSTRUCTIONS,
                },
              }
            : null;
        }

        case 'ping':
          return hasId ? { jsonrpc: '2.0', id, result: {} } : null;

        case 'tools/list':
          return hasId ? { jsonrpc: '2.0', id, result: { tools } } : null;

        case 'tools/call': {
          const toolName = typeof params.name === 'string' ? params.name : '';
          const toolArgs = isRecord(params.arguments) ? params.arguments : {};
          const result = await callTool(toolName, toolArgs);
          return hasId ? { jsonrpc: '2.0', id, result } : null;
        }

        case 'resources/list':
          return hasId
            ? {
                jsonrpc: '2.0',
                id,
                result: {
                  resources: [
                    {
                      uri: 'locus://scene',
                      name: 'Current Locus Scene',
                      description: 'Live JSON representation of the active artboard, swatches, guides, and layer tree.',
                      mimeType: 'application/json',
                    },
                    {
                      uri: 'locus://tools',
                      name: 'Locus Vector Tool Catalog',
                      description: 'Full catalog of all 48 Locus vector editing tools and their JSON schemas.',
                      mimeType: 'application/json',
                    },
                  ],
                },
              }
            : null;

        case 'resources/read': {
          const uri = typeof params.uri === 'string' ? params.uri : '';
          if (uri === 'locus://scene') {
            const res = await invokeEngine('get_scene', {});
            return hasId
              ? {
                  jsonrpc: '2.0',
                  id,
                  result: {
                    contents: [
                      {
                        uri,
                        mimeType: 'application/json',
                        text: JSON.stringify({ mode: res.mode, ...res.data }, null, 2),
                      },
                    ],
                  },
                }
              : null;
          }
          if (uri === 'locus://tools') {
            return hasId
              ? {
                  jsonrpc: '2.0',
                  id,
                  result: {
                    contents: [
                      {
                        uri,
                        mimeType: 'application/json',
                        text: JSON.stringify(getVectorToolDefinitions(), null, 2),
                      },
                    ],
                  },
                }
              : null;
          }
          return hasId
            ? {
                jsonrpc: '2.0',
                id,
                error: { code: -32602, message: `Unknown resource URI: ${uri}` },
              }
            : null;
        }

        case 'prompts/list':
          return hasId ? { jsonrpc: '2.0', id, result: { prompts: PROMPTS } } : null;

        case 'prompts/get': {
          const promptName = typeof params.name === 'string' ? params.name : '';
          if (promptName !== 'locus_design_workflow') {
            return hasId
              ? {
                  jsonrpc: '2.0',
                  id,
                  error: { code: -32602, message: `Unknown prompt: ${promptName}` },
                }
              : null;
          }
          const promptArgs = isRecord(params.arguments) ? params.arguments : {};
          const brief =
            typeof promptArgs.brief === 'string' && promptArgs.brief.trim()
              ? promptArgs.brief.trim()
              : 'a clean vector graphic';
          return hasId
            ? {
                jsonrpc: '2.0',
                id,
                result: {
                  description: 'Recommended workflow for creating vector designs in Locus',
                  messages: [
                    {
                      role: 'user',
                      content: {
                        type: 'text',
                        text: [
                          `Create the following design in Locus: ${brief}.`,
                          'Follow this workflow:',
                          '1. Call locus_status to check the active mode and canvas size (or locus_new_document if a specific size is needed).',
                          '2. Plan hierarchy (background, focal vector shapes, typography, accents) and build layers in 1-2 locus_batch calls using "$0.layerId" / "$prev.layerId" references.',
                          '3. Call locus_render_preview to visually inspect the rendered PNG and refine alignment, spacing, or contrast if needed.',
                          '4. Save (.locus) or export (.svg/.png/.ai/.fig) when finished.',
                        ].join('\n'),
                      },
                    },
                  ],
                },
              }
            : null;
        }

        default:
          return hasId
            ? {
                jsonrpc: '2.0',
                id,
                error: { code: -32601, message: `Method not found: ${msg.method}` },
              }
            : null;
      }
    } catch (err) {
      return hasId
        ? {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32603,
              message: err instanceof Error ? err.message : String(err),
            },
          }
        : null;
    }
  }

  return {
    handleMessage,
    tools,
  };
}
