import {
  commitLoadedAssets,
  disposePreparedAssets,
  getAllAssets,
  prepareAssetFromBytes,
  type PreparedAsset,
} from '../core/assets';
import {
  commitLoadedProjectFonts,
  getProjectFonts,
  prepareProjectFontEntry,
  type ProjectFontEntry,
} from '../core/fonts';
import { escapeXml } from './pathData';
import { collectUsedAssetIds, migrateScene } from './projectFile';
import type { FontStyle, Scene } from '../core/types';

export const LOCUS_ROUNDTRIP_FILENAME = 'locus-project.json';
export const LOCUS_SVG_NS = 'https://locus.app/ns';

export interface LocusRoundTripAsset {
  id: string;
  name: string;
  mimeType: string;
  base64: string;
}

export interface LocusRoundTripFont {
  id: string;
  family: string;
  fileName: string;
  weight: 400 | 700;
  style?: FontStyle;
  mimeType: string;
  base64: string;
}

export interface LocusRoundTripBundle {
  format: 'locus-project';
  version: 1;
  scene: Scene;
  assets?: LocusRoundTripAsset[];
  fonts?: LocusRoundTripFont[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sanitizeSceneForRoundTrip(scene: Scene): Scene {
  return {
    version: 1,
    name: scene.name,
    width: scene.width,
    height: scene.height,
    dpi: scene.dpi,
    background: scene.background,
    ...(scene.unit !== undefined ? { unit: scene.unit } : {}),
    ...(scene.print !== undefined ? { print: scene.print } : {}),
    ...(scene.swatches && scene.swatches.length > 0 ? { swatches: scene.swatches } : {}),
    ...(scene.textStyles && scene.textStyles.length > 0
      ? { textStyles: scene.textStyles }
      : {}),
    ...(scene.artboards && scene.artboards.length > 0
      ? { artboards: scene.artboards }
      : {}),
    ...(scene.guides && scene.guides.length > 0 ? { guides: scene.guides } : {}),
    ...(scene.telemetry !== undefined ? { telemetry: scene.telemetry } : {}),
    layers: scene.layers,
  };
}

export async function buildRoundTripBundle(
  scene: Scene
): Promise<LocusRoundTripBundle> {
  const usedIds = collectUsedAssetIds(scene);
  const assets: LocusRoundTripAsset[] = [];
  for (const entry of getAllAssets()) {
    if (!usedIds.has(entry.id)) continue;
    const buf = await entry.blob.arrayBuffer();
    assets.push({
      id: entry.id,
      name: entry.name,
      mimeType: entry.mimeType,
      base64: bytesToBase64(new Uint8Array(buf)),
    });
  }

  const fonts: LocusRoundTripFont[] = getProjectFonts().map((font) => ({
    id: font.id,
    family: font.family,
    fileName: font.fileName,
    weight: font.weight,
    ...(font.style ? { style: font.style } : {}),
    mimeType: font.mimeType,
    base64: bytesToBase64(font.bytes),
  }));

  return {
    format: 'locus-project',
    version: 1,
    scene: sanitizeSceneForRoundTrip(scene),
    ...(assets.length > 0 ? { assets } : {}),
    ...(fonts.length > 0 ? { fonts } : {}),
  };
}

export async function serializeRoundTripJson(scene: Scene): Promise<string> {
  const bundle = await buildRoundTripBundle(scene);
  return JSON.stringify(bundle);
}

export async function serializeRoundTripBytes(scene: Scene): Promise<Uint8Array> {
  return new TextEncoder().encode(await serializeRoundTripJson(scene));
}

export async function buildSvgRoundTripMetadata(scene: Scene): Promise<string> {
  const bytes = await serializeRoundTripBytes(scene);
  const b64 = bytesToBase64(bytes);
  return `<metadata><locus:project xmlns:locus="${escapeXml(LOCUS_SVG_NS)}" version="1" encoding="base64">${b64}</locus:project></metadata>`;
}

function isValidRoundTripBundle(raw: unknown): raw is LocusRoundTripBundle {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Partial<LocusRoundTripBundle>;
  if (obj.format !== 'locus-project' || obj.version !== 1) return false;
  if (!obj.scene || typeof obj.scene !== 'object') return false;
  const s = obj.scene as Partial<Scene>;
  return (
    s.version === 1 &&
    typeof s.name === 'string' &&
    typeof s.width === 'number' &&
    typeof s.height === 'number' &&
    Array.isArray(s.layers)
  );
}

export function parseRoundTripBytes(
  bytes: Uint8Array
): LocusRoundTripBundle | null {
  try {
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = JSON.parse(text) as unknown;
    return isValidRoundTripBundle(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractSvgRoundTripMetadata(
  svgText: string
): LocusRoundTripBundle | null {
  const match = svgText.match(
    /<locus:project([^>]*)>([\s\S]*?)<\/locus:project>/i
  );
  if (!match) return null;
  const attrs = match[1] ?? '';
  const body = (match[2] ?? '').trim();
  if (!body) return null;
  try {
    const isBase64 = /encoding\s*=\s*["']base64["']/i.test(attrs);
    const jsonText = isBase64
      ? new TextDecoder('utf-8').decode(base64ToBytes(body))
      : body;
    const parsed = JSON.parse(jsonText) as unknown;
    return isValidRoundTripBundle(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function restoreRoundTripBundle(
  bundle: LocusRoundTripBundle
): Promise<Scene> {
  const preparedAssets: PreparedAsset[] = [];
  const preparedFonts: ProjectFontEntry[] = [];
  try {
    for (const asset of bundle.assets ?? []) {
      if (!asset?.id || !asset.base64) continue;
      preparedAssets.push(
        await prepareAssetFromBytes({
          id: asset.id,
          name: asset.name || `${asset.id}.png`,
          mimeType: asset.mimeType || 'image/png',
          bytes: base64ToBytes(asset.base64),
        })
      );
    }

    for (const font of bundle.fonts ?? []) {
      if (!font?.id || !font.family || !font.base64) continue;
      preparedFonts.push(
        await prepareProjectFontEntry({
          id: font.id,
          family: font.family,
          fileName: font.fileName || `${font.family}.ttf`,
          weight: font.weight === 700 ? 700 : 400,
          style: font.style,
          bytes: base64ToBytes(font.base64),
        })
      );
    }
  } catch (err) {
    disposePreparedAssets(preparedAssets);
    throw err;
  }

  commitLoadedAssets(preparedAssets);
  await commitLoadedProjectFonts(preparedFonts);
  return migrateScene(bundle.scene);
}
