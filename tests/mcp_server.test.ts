import { mkdtemp, readFile, rm, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDocument } from '../src/core/commands';
import { useEditorStore } from '../src/core/store';
import { base64ToBytes, dispatchMcpMethod } from '../src/mcp/bridgeDispatch';
import { createMcpHandler } from '../mcp/src/protocol';

describe('Locus MCP bridgeDispatch', () => {
  beforeEach(() => {
    resetDocument({
      name: 'MCP Test',
      width: 600,
      height: 400,
      dpi: 72,
      background: '#ffffff',
    });
  });

  it('executes a multi-step batch with $refs in a single Undo step', async () => {
    const batch = await dispatchMcpMethod('execute_batch', {
      steps: [
        {
          tool: 'create_shape',
          args: {
            name: 'Base Card',
            preset: 'rect',
            x: 300,
            y: 200,
            width: 320,
            height: 180,
            cornerRadius: 20,
            fill: '#1e293b',
          },
        },
        {
          tool: 'locus_create_text',
          args: {
            name: 'Headline',
            content: 'Hello Locus',
            x: 300,
            y: 200,
            fontSize: 36,
            fill: '#f8fafc',
          },
        },
        {
          tool: 'set_effects',
          args: {
            layerId: '$0.layerId',
            dropShadow: {
              color: '#000000',
              opacity: 0.3,
              offsetX: 0,
              offsetY: 8,
              blur: 16,
            },
          },
        },
        {
          tool: 'group_layers',
          args: {
            name: 'Hero Group',
            layerIds: ['$0.layerId', '$1.layerId'],
          },
        },
      ],
    });

    expect(batch.completed).toBe(4);
    expect(batch.failed).toBe(0);
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    expect(useEditorStore.getState().scene.layers[0].type).toBe('group');

    // Один шаг Undo должен откатить всю пачку целиком.
    await dispatchMcpMethod('undo', { steps: 1 });
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);

    // Один шаг Redo возвращает сгруппированную сцену.
    await dispatchMcpMethod('redo', { steps: 1 });
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    expect(useEditorStore.getState().scene.layers[0].name).toBe('Hero Group');
  });

  it('renders a valid PNG preview capped by maxDimension', async () => {
    await dispatchMcpMethod('execute_tool', {
      tool: 'create_shape',
      args: {
        name: 'Accent Circle',
        preset: 'ellipse',
        x: 300,
        y: 200,
        width: 160,
        height: 160,
        fill: '#da7756',
      },
    });

    const preview = await dispatchMcpMethod('render_preview', {
      maxDimension: 240,
      format: 'png',
    });

    expect(preview.mimeType).toBe('image/png');
    expect(Number(preview.width)).toBeLessThanOrEqual(240);
    expect(Number(preview.height)).toBeLessThanOrEqual(240);
    const bytes = base64ToBytes(String(preview.base64));
    // PNG magic header: 89 50 4E 47
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('round-trips .locus bytes and exports SVG', async () => {
    await dispatchMcpMethod('execute_tool', {
      tool: 'create_shape',
      args: {
        name: 'Badge',
        preset: 'star',
        x: 300,
        y: 200,
        width: 140,
        height: 140,
        fill: '#f59e0b',
      },
    });

    const built = await dispatchMcpMethod('build_locus_bytes', {});
    expect(Number(built.byteLength)).toBeGreaterThan(100);

    await dispatchMcpMethod('new_document', { name: 'Blank', width: 200, height: 200 });
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);

    const reopened = await dispatchMcpMethod('open_file_bytes', {
      fileName: 'project.locus',
      base64: String(built.base64),
    });
    const summary = reopened.summary as { name: string; layerCount: number };
    expect(summary.name).toBe('MCP Test');
    expect(summary.layerCount).toBe(1);

    const svgExport = await dispatchMcpMethod('export_bytes', { format: 'svg' });
    expect(svgExport.mimeType).toBe('image/svg+xml');
    expect(String(svgExport.text)).toContain('<svg');
    expect(String(svgExport.text)).toContain('</svg>');
  });

  it('keeps document dirty after build_locus_bytes and rejects oversized raster exports', async () => {
    await dispatchMcpMethod('execute_tool', {
      tool: 'create_shape',
      args: { preset: 'rect', x: 100, y: 100, width: 80, height: 60, fill: '#0ea5e9' },
    });
    useEditorStore.getState().setDirty(true);
    const built = await dispatchMcpMethod('build_locus_bytes', {});
    expect(Number(built.byteLength)).toBeGreaterThan(0);
    expect(useEditorStore.getState().isDirty).toBe(true);

    await dispatchMcpMethod('new_document', { name: 'Huge Side', width: 9000, height: 100 });
    await expect(
      dispatchMcpMethod('export_bytes', { format: 'png', scale: 2 })
    ).rejects.toThrow(/Слишком большой экспорт/);

    await dispatchMcpMethod('new_document', { name: 'Huge Area', width: 5000, height: 5000 });
    await expect(
      dispatchMcpMethod('export_bytes', { format: 'png', scale: 2 })
    ).rejects.toThrow(/Слишком большой экспорт/);
  });
});

describe('Locus MCP JSON-RPC protocol handler', () => {
  beforeEach(() => {
    resetDocument({ name: 'Protocol Test', width: 500, height: 500, background: '#ffffff' });
  });

  it('negotiates initialize, lists 58 full tools and 11 compact tools, and serves resources/prompts', async () => {
    const full = createMcpHandler({ headlessOnly: true, compact: false });
    const compact = createMcpHandler({ headlessOnly: true, compact: true });

    const init = await full.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26' },
    });
    expect((init?.result as { protocolVersion: string }).protocolVersion).toBe('2025-03-26');

    const notif = await full.handleMessage({
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });
    expect(notif).toBeNull();

    const fullList = await full.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    const fullTools = (fullList?.result as { tools: Array<{ name: string }> }).tools;
    expect(fullTools.length).toBe(58);
    expect(fullTools.some((t) => t.name === 'locus_create_shape')).toBe(true);
    expect(fullTools.some((t) => t.name === 'locus_batch')).toBe(true);

    const compactList = await compact.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    const compactTools = (compactList?.result as { tools: Array<{ name: string }> }).tools;
    expect(compactTools.length).toBe(11);
    expect(compactTools.some((t) => t.name === 'locus_run_tool')).toBe(true);

    const toolsRes = await full.handleMessage({
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'locus://tools' },
    });
    const resText = (toolsRes?.result as { contents: Array<{ text: string }> }).contents[0].text;
    expect(JSON.parse(resText).length).toBe(48);

    const promptRes = await full.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'prompts/get',
      params: { name: 'locus_design_workflow', arguments: { brief: 'minimal geometric badge' } },
    });
    const promptMsg = (promptRes?.result as { messages: Array<{ content: { text: string } }> })
      .messages[0].content.text;
    expect(promptMsg).toContain('minimal geometric badge');
  });

  it('routes calls to live bridge when open and falls back to headless when closed', async () => {
    const liveCalls: Array<{ method: string; params: Record<string, unknown> }> = [];
    const liveHandler = createMcpHandler({
      probeLive: async () => ({
        pid: process.pid,
        port: 49999,
        token: 'secret-test',
        version: '26.12.10',
        discoveryPath: '/tmp/fake.json',
      }),
      callLive: async (_conn, method, params) => {
        liveCalls.push({ method, params });
        return { name: 'Live Window Doc', width: 1080, height: 1080, layerCount: 3 };
      },
    });

    const liveStatus = await liveHandler.handleMessage({
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'locus_status', arguments: {} },
    });
    const livePayload = JSON.parse(
      (liveStatus?.result as { content: Array<{ text: string }> }).content[0].text
    );
    expect(livePayload.mode).toBe('live');
    expect(livePayload.document.name).toBe('Live Window Doc');
    expect(liveCalls).toHaveLength(1);

    const fallbackHandler = createMcpHandler({
      probeLive: async () => null,
    });
    const headlessStatus = await fallbackHandler.handleMessage({
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'locus_status', arguments: {} },
    });
    const headlessPayload = JSON.parse(
      (headlessStatus?.result as { content: Array<{ text: string }> }).content[0].text
    );
    expect(headlessPayload.mode).toBe('headless');
    expect(headlessPayload.document.name).toBe('Protocol Test');
  });

  it('saves, reopens .locus, exports SVG to disk, and returns preview image blocks', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'locus-mcp-test-'));
    try {
      const handler = createMcpHandler({ headlessOnly: true, compact: true });

      const createRes = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 20,
        method: 'tools/call',
        params: {
          name: 'locus_run_tool',
          arguments: {
            tool: 'create_shape',
            args: {
              name: 'Poster BG',
              preset: 'rect',
              x: 250,
              y: 250,
              width: 400,
              height: 400,
              fill: '#0ea5e9',
            },
          },
        },
      });
      expect((createRes?.result as { isError?: boolean }).isError).toBeUndefined();

      const previewRes = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 21,
        method: 'tools/call',
        params: { name: 'locus_render_preview', arguments: { maxDimension: 180 } },
      });
      const previewBlocks = (
        previewRes?.result as { content: Array<{ type: string; mimeType?: string; data?: string }> }
      ).content;
      expect(previewBlocks[0].type).toBe('image');
      expect(previewBlocks[0].mimeType).toBe('image/png');
      expect((previewBlocks[0].data ?? '').length).toBeGreaterThan(100);

      const locusPath = path.join(tmpDir, 'poster.locus');
      const saveRes = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 22,
        method: 'tools/call',
        params: { name: 'locus_save_file', arguments: { filePath: locusPath } },
      });
      const savePayload = JSON.parse(
        (saveRes?.result as { content: Array<{ text: string }> }).content[0].text
      );
      expect(savePayload.saved).toBe(true);

      const svgPath = path.join(tmpDir, 'poster.svg');
      const exportRes = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 23,
        method: 'tools/call',
        params: {
          name: 'locus_export',
          arguments: { format: 'svg', filePath: svgPath, returnSvgText: true },
        },
      });
      const exportPayload = JSON.parse(
        (exportRes?.result as { content: Array<{ text: string }> }).content[0].text
      );
      expect(exportPayload.svg).toContain('<svg');
      const svgOnDisk = await readFile(svgPath, 'utf8');
      expect(svgOnDisk).toContain('<svg');

      // Ошибка на несуществующем инструменте возвращает isError: true
      const errRes = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 24,
        method: 'tools/call',
        params: { name: 'locus_nonexistent_tool', arguments: {} },
      });
      expect((errRes?.result as { isError?: boolean }).isError).toBe(true);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects unsupported/oversized files in locus_open_file and empty export payloads in locus_export', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'locus-mcp-guard-'));
    try {
      const handler = createMcpHandler({ headlessOnly: true, compact: true });

      const txtPath = path.join(tmpDir, 'notes.txt');
      await writeFile(txtPath, 'hello');
      const badExt = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 30,
        method: 'tools/call',
        params: { name: 'locus_open_file', arguments: { filePath: txtPath } },
      });
      expect((badExt?.result as { isError?: boolean }).isError).toBe(true);
      expect(
        (badExt?.result as { content: Array<{ text: string }> }).content[0].text
      ).toContain('Неподдерживаемый формат');

      const bigPath = path.join(tmpDir, 'big.locus');
      await writeFile(bigPath, '');
      await truncate(bigPath, 24 * 1024 * 1024 + 1);
      const tooBig = await handler.handleMessage({
        jsonrpc: '2.0',
        id: 31,
        method: 'tools/call',
        params: { name: 'locus_open_file', arguments: { filePath: bigPath } },
      });
      expect((tooBig?.result as { isError?: boolean }).isError).toBe(true);
      expect(
        (tooBig?.result as { content: Array<{ text: string }> }).content[0].text
      ).toContain('слишком большой');

      const liveHandler = createMcpHandler({
        probeLive: async () => ({
          pid: process.pid,
          port: 49999,
          token: 'secret-test',
          version: '26.12.11',
          discoveryPath: '/tmp/fake.json',
        }),
        callLive: async () => ({ base64: '' }),
      });
      const outPath = path.join(tmpDir, 'empty.png');
      const emptyExport = await liveHandler.handleMessage({
        jsonrpc: '2.0',
        id: 32,
        method: 'tools/call',
        params: { name: 'locus_export', arguments: { format: 'png', filePath: outPath } },
      });
      expect((emptyExport?.result as { isError?: boolean }).isError).toBe(true);
      expect(
        (emptyExport?.result as { content: Array<{ text: string }> }).content[0].text
      ).toContain('Не удалось получить данные экспорта');
      await expect(readFile(outPath)).rejects.toThrow();
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
