import { TOOL_DEFINITIONS } from '../../src/ai/registry';
import type { ToolDefinition } from '../../src/ai/types';

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/** UI-специфичные инструменты встроенного чата, ненужные во внешнем MCP. */
const EXCLUDED_VECTOR_TOOLS = new Set(['report_plan']);

export function getVectorToolDefinitions(): ToolDefinition[] {
  return TOOL_DEFINITIONS.filter((tool) => !EXCLUDED_VECTOR_TOOLS.has(tool.name));
}

export const SYSTEM_TOOLS: McpToolSchema[] = [
  {
    name: 'locus_status',
    description:
      'Check Locus MCP connection mode (live open Locus desktop window vs headless Node engine), app version, active document dimensions, layer count, and undo/redo availability.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'locus_get_scene',
    description:
      'Inspect the current Locus document: artboards, swatches, guides, snapshots, selected layer IDs, and the full layer tree with world bounding boxes (bbox). Use compact=true for large documents.',
    inputSchema: {
      type: 'object',
      properties: {
        compact: {
          type: 'boolean',
          description: 'Return compact layer summaries (id, name, type, visible, locked, bbox, content) instead of full paint/effect details.',
        },
        layerIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of layer IDs to filter the returned layer tree.',
        },
      },
    },
  },
  {
    name: 'locus_render_preview',
    description:
      'Render the current canvas (artboard or selection) to a PNG/JPG/WebP image and return it directly as an image content block so you can visually inspect your design and fix layout/contrast issues.',
    inputSchema: {
      type: 'object',
      properties: {
        scope: {
          type: 'string',
          enum: ['artboard', 'selection'],
          description: 'Render the active artboard (default) or only the current selection.',
        },
        artboardId: {
          type: 'string',
          description: 'Optional artboard ID when scope="artboard".',
        },
        maxDimension: {
          type: 'integer',
          description: 'Maximum width/height in pixels for the preview (64..2048, default 1024).',
        },
        scale: {
          type: 'number',
          description: 'Optional raster scale factor (0.1..4), capped by maxDimension.',
        },
        transparent: {
          type: 'boolean',
          description: 'Render with transparent background (PNG/WebP only).',
        },
        format: {
          type: 'string',
          enum: ['png', 'jpg', 'webp'],
          description: 'Output image format (default "png").',
        },
      },
    },
  },
  {
    name: 'locus_new_document',
    description:
      'Create a fresh empty Locus document with the specified name, canvas size, DPI, and background color.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Document title.' },
        width: { type: 'integer', description: 'Artboard width in px (16..16000, default 1080).' },
        height: { type: 'integer', description: 'Artboard height in px (16..16000, default 1080).' },
        dpi: { type: 'integer', description: 'Document DPI (36..600, default 72).' },
        background: { type: 'string', description: 'Background hex color, e.g. "#ffffff" or "#0f172a".' },
      },
    },
  },
  {
    name: 'locus_open_file',
    description:
      'Open an existing .locus, .svg, .ai, or .fig file from the local filesystem into the active Locus window (or headless session).',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Absolute or relative path to a .locus, .svg, .ai, or .fig file.',
        },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'locus_save_file',
    description:
      'Save the current document as a .locus project archive to the local filesystem.',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Target path for the .locus file (if omitted in headless mode after opening/saving, reuses the last file path).',
        },
      },
    },
  },
  {
    name: 'locus_export',
    description:
      'Export the current Locus document to svg, png, jpg, webp, ai (Adobe Illustrator / Print PDF), fig (Figma), or psd (Photoshop). Can write to filePath and/or return inline SVG text.',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['svg', 'png', 'jpg', 'webp', 'ai', 'fig', 'psd'],
          description: 'Target export format.',
        },
        filePath: {
          type: 'string',
          description: 'Path where the exported file should be written. Optional for format="svg" when returnSvgText=true.',
        },
        scale: {
          type: 'number',
          description: 'Raster/PSD export scale (0.1..4, default 2 for raster, 1 for PSD).',
        },
        quality: {
          type: 'number',
          description: 'JPG/WebP quality (0.1..1, default 0.92).',
        },
        transparent: {
          type: 'boolean',
          description: 'Transparent background for PNG/WebP.',
        },
        scope: {
          type: 'string',
          enum: ['artboard', 'selection'],
          description: 'Export full artboard (default) or selection only (SVG/raster).',
        },
        artboardId: {
          type: 'string',
          description: 'Optional artboard ID for artboard-scoped export.',
        },
        embedRoundTrip: {
          type: 'boolean',
          description: 'Embed lossless Locus round-trip metadata (SVG/AI/FIG).',
        },
        textAsOutlines: {
          type: 'boolean',
          description: 'Convert text layers to vector outlines during SVG export.',
        },
        returnSvgText: {
          type: 'boolean',
          description: 'Include raw SVG markup in the tool response (only for format="svg").',
        },
      },
      required: ['format'],
    },
  },
  {
    name: 'locus_undo',
    description: 'Undo one or more editing steps in the active Locus document.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: {
          type: 'integer',
          description: 'Number of undo steps (1..50, default 1).',
        },
      },
    },
  },
  {
    name: 'locus_redo',
    description: 'Redo one or more previously undone editing steps.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: {
          type: 'integer',
          description: 'Number of redo steps (1..50, default 1).',
        },
      },
    },
  },
  {
    name: 'locus_batch',
    description:
      'Execute a sequence of Locus vector tools in a single call and a single Undo step. Supports referencing previous step results inside args via "$0.layerId", "$prev.layerId", or "$1.layerIds.0". Ideal for building full compositions quickly.',
    inputSchema: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'Ordered list of tool invocations (1..100).',
          items: {
            type: 'object',
            properties: {
              tool: {
                type: 'string',
                description: 'Vector tool name (with or without "locus_" prefix, e.g. "create_shape" or "locus_create_shape").',
              },
              args: {
                type: 'object',
                description: 'Arguments object for that tool. Strings like "$0.layerId" or "$prev.layerId" are resolved from earlier steps.',
              },
            },
            required: ['tool'],
          },
        },
        stopOnError: {
          type: 'boolean',
          description: 'Stop executing remaining steps if a step fails (default true).',
        },
        fitCamera: {
          type: 'boolean',
          description: 'Center/fit camera to the document after finishing the batch (live mode).',
        },
      },
      required: ['steps'],
    },
  },
];

export const COMPACT_RUN_TOOL: McpToolSchema = {
  name: 'locus_run_tool',
  description:
    'Run any of the 48 Locus vector tools by name (see resource locus://tools for full schemas). Available in compact mode.',
  inputSchema: {
    type: 'object',
    properties: {
      tool: {
        type: 'string',
        description: 'Exact vector tool name (e.g. "create_shape", "create_text", "set_effects", "boolean_op").',
      },
      args: {
        type: 'object',
        description: 'Arguments object matching the tool schema.',
      },
      fitCamera: {
        type: 'boolean',
        description: 'Fit camera to artboard after execution (live mode).',
      },
    },
    required: ['tool'],
  },
};

export function buildMcpToolList(compact: boolean): McpToolSchema[] {
  if (compact) {
    return [...SYSTEM_TOOLS, COMPACT_RUN_TOOL];
  }
  const vectorTools: McpToolSchema[] = getVectorToolDefinitions().map((tool) => ({
    name: `locus_${tool.name}`,
    description: tool.description,
    inputSchema: {
      type: 'object',
      properties: tool.parameters.properties as Record<string, unknown>,
      ...(tool.parameters.required?.length ? { required: tool.parameters.required } : {}),
    },
  }));
  return [...SYSTEM_TOOLS, ...vectorTools];
}
