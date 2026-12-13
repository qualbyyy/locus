import { beforeEach, describe, expect, it } from 'vitest';
import { createCanvas as createNapiCanvas, loadImage } from '@napi-rs/canvas';
import { registerAssetFromBytes } from '../src/core/assets';
import {
  cancelImageCrop,
  commitImageCrop,
  createImageLayer,
  resetDocument,
  startImageCrop,
  undoCommand,
  updateArtboardById,
  updateImageCropLive,
  updateLayers,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import {
  computeLayerWorldBBox,
  getImageLocalCropRect,
  normalizeImageCrop,
} from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import type { ImageLayer } from '../src/core/types';
import {
  computeCenteredCropForAspect,
  computeCropDragUpdate,
} from '../src/engine/overlay/cropOverlay';
import { buildLocusArchive, parseLocusArchive } from '../src/export/projectFile';
import { drawCroppedImage } from '../src/export/raster/paintTree';
import { sceneToSvg } from '../src/export/toSvg';

async function createSplitColorPngBytes(width = 100, height = 100): Promise<Uint8Array> {
  const c = createNapiCanvas(width, height);
  const ctx = c.getContext('2d');
  // Left half red, right half blue
  ctx.fillStyle = '#ff0000';
  ctx.fillRect(0, 0, width / 2, height);
  ctx.fillStyle = '#0000ff';
  ctx.fillRect(width / 2, 0, width / 2, height);
  const buf = c.toBuffer('image/png');
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe('Image crop (non-destructive) — math, undo, SVG/Raster exports, .locus round-trip', () => {
  beforeEach(() => {
    resetDocument({
      name: 'CropTest',
      width: 400,
      height: 300,
      dpi: 72,
      background: '#ffffff',
    });
  });

  it('normalizes out-of-range crop values into [0..1] with min size 0.02', () => {
    expect(
      normalizeImageCrop({ x: -0.25, y: 0.99, width: 1.5, height: 0.001 })
    ).toEqual({
      x: 0,
      y: 0.98,
      width: 1,
      height: 0.02,
    });

    expect(
      normalizeImageCrop({ x: 0.6, y: 0.5, width: 0.8, height: 0.9 })
    ).toEqual({
      x: 0.6,
      y: 0.5,
      width: 0.4,
      height: 0.5,
    });
  });

  it('computes local crop rect and world bbox from cropped bounds', () => {
    const baseImg: ImageLayer = {
      id: 'img_1',
      name: 'Photo',
      type: 'image',
      visible: true,
      locked: false,
      x: 200,
      y: 150,
      rotation: 0,
      scaleX: 2,
      scaleY: 2,
      opacity: 1,
      assetId: 'asset_1',
      width: 100,
      height: 80,
      crop: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 },
    };

    const local = getImageLocalCropRect(baseImg);
    expect(local.x).toBeCloseTo(-25, 4);
    expect(local.y).toBeCloseTo(0, 4);
    expect(local.width).toBeCloseTo(50, 4);
    expect(local.height).toBeCloseTo(20, 4);

    const world = computeLayerWorldBBox(baseImg);
    expect(world.x).toBeCloseTo(150, 4);
    expect(world.y).toBeCloseTo(150, 4);
    expect(world.width).toBeCloseTo(100, 4);
    expect(world.height).toBeCloseTo(40, 4);
  });

  it('computes centered aspect ratio crop and drag updates accurately', () => {
    const squareFromWide = computeCenteredCropForAspect(200, 100, 1);
    expect(squareFromWide.x).toBeCloseTo(0.25, 4);
    expect(squareFromWide.y).toBeCloseTo(0, 4);
    expect(squareFromWide.width).toBeCloseTo(0.5, 4);
    expect(squareFromWide.height).toBeCloseTo(1, 4);

    const movedInside = computeCropDragUpdate(
      { x: 0.1, y: 0.1, width: 0.4, height: 0.4 },
      'inside',
      { x: 50, y: -20 },
      100,
      100,
      null
    );
    expect(movedInside.x).toBeCloseTo(0.6, 4);
    expect(movedInside.y).toBeCloseTo(0, 4);
    expect(movedInside.width).toBeCloseTo(0.4, 4);
    expect(movedInside.height).toBeCloseTo(0.4, 4);
  });

  it('commits crop session as 1 Undo step and rolls back cleanly on cancel', async () => {
    const bytes = await createSplitColorPngBytes(100, 100);
    const asset = await registerAssetFromBytes({
      bytes,
      name: 'split.png',
      mimeType: 'image/png',
    });
    const img = createImageLayer({
      assetId: asset.id,
      width: 100,
      height: 100,
      x: 200,
      y: 150,
    });

    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    expect(startImageCrop(img.id)).toBe(true);
    updateImageCropLive(img.id, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 });
    updateImageCropLive(img.id, { x: 0.2, y: 0.2, width: 0.6, height: 0.6 });
    expect(commitImageCrop()).toBe(true);

    expect(useEditorStore.getState().croppingImageId).toBeNull();
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);
    const committed = findLayerById(useEditorStore.getState().scene.layers, img.id) as ImageLayer;
    expect(committed.crop).toEqual({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 });

    // Start another crop session and cancel it -> 0 new Undo steps & restored crop
    expect(startImageCrop(img.id)).toBe(true);
    updateImageCropLive(img.id, { x: 0.4, y: 0.4, width: 0.3, height: 0.3 });
    expect(cancelImageCrop()).toBe(true);
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);
    const afterCancel = findLayerById(useEditorStore.getState().scene.layers, img.id) as ImageLayer;
    expect(afterCancel.crop).toEqual({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 });

    // Single Undo reverts entire first crop session
    undoCommand();
    const afterUndo = findLayerById(useEditorStore.getState().scene.layers, img.id) as ImageLayer;
    expect(afterUndo.crop).toBeUndefined();
  });

  it('exports cropped image to SVG clipPath, raster pixels, and .locus round-trip', async () => {
    const bytes = await createSplitColorPngBytes(100, 100);
    const asset = await registerAssetFromBytes({
      bytes,
      name: 'split.png',
      mimeType: 'image/png',
    });
    const img = createImageLayer({
      assetId: asset.id,
      width: 100,
      height: 100,
      x: 200,
      y: 150,
    });
    // Keep only the right (blue) half: local x in [0, 50], world x in [200, 250]
    updateLayers([img.id], {
      crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
    });
    updateArtboardById('artboard_1', { compositionOverlay: 'thirds' });

    const scene = useEditorStore.getState().scene;

    // 1. SVG export includes <clipPath id="crop-..."> and clips <image>
    const svg = await sceneToSvg(scene, { embedLocusProject: false });
    expect(svg).toContain(`<clipPath id="crop-${img.id}"><rect x="0" y="-50" width="50" height="100"/></clipPath>`);
    expect(svg).toContain(`clip-path="url(#crop-${img.id})"`);

    // 2. Raster export draws only the blue right half via 9-arg drawImage; left side stays white background
    const realImg = await loadImage(Buffer.from(bytes));
    const canvas = createNapiCanvas(400, 300);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 400, 300);
    ctx.save();
    ctx.translate(200, 150);
    const updatedImg = findLayerById(scene.layers, img.id) as ImageLayer;
    drawCroppedImage(
      ctx as unknown as CanvasRenderingContext2D,
      realImg as unknown as HTMLImageElement,
      updatedImg
    );
    ctx.restore();
    const leftPixel = ctx.getImageData(175, 150, 1, 1).data; // would be red if uncropped
    const rightPixel = ctx.getImageData(225, 150, 1, 1).data; // cropped visible blue region
    expect(leftPixel[0]).toBeGreaterThan(240);
    expect(leftPixel[1]).toBeGreaterThan(240);
    expect(leftPixel[2]).toBeGreaterThan(240);
    expect(rightPixel[0]).toBeLessThan(20);
    expect(rightPixel[2]).toBeGreaterThan(230);

    // 3. .locus archive round-trip preserves crop and compositionOverlay
    const archive = await buildLocusArchive(scene);
    const parsed = await parseLocusArchive(archive);
    const loadedImg = findLayerById(parsed.scene.layers, img.id) as ImageLayer;
    expect(loadedImg.crop).toEqual({ x: 0.5, y: 0, width: 0.5, height: 1 });
    expect(parsed.scene.artboards?.[0]?.compositionOverlay).toBe('thirds');
  });
});
