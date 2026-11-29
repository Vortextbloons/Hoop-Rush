/**
 * On-demand 2x ESRGAN Slim enhancement for large, low-resolution portraits.
 *
 * The published portrait library is 192 px square; builder and draft-night
 * frames render it at 250-500 px, where the source is visibly soft. The model
 * runtime is imported only after a visible large portrait asks for it, and the
 * original render stays on screen until an enhanced result is ready. Every
 * failure falls back to the original. Nothing here is part of a save.
 */

import { staticAsset } from '#lib/asset-url.js';
import { loadPortraitAsset } from '#lib/portraits/portrait-cache.js';
import { recolourJersey, type JerseyColor, type RgbaImage } from './portrait-recolour.js';

/** Model files pinned to `@upscalerjs/esrgan-slim@1.0.0` in `static/`. */
const MODEL_PATH = 'models/portrait-upscale/esrgan-slim/2x/model.json';
/** Below this rendered edge, a portrait is a list or card thumbnail. */
export const MIN_ENHANCEMENT_DISPLAY_PIXELS = 240;
/** Enhanced pixels are ~590 KB each; keep the working set small. */
export const ENHANCEMENT_CACHE_LIMIT = 4;

export interface PortraitEnhancementRequest {
  readonly portraitUrl: string;
  readonly maskUrl: string | null;
  readonly jersey: JerseyColor | null;
  /** Longest rendered edge in device pixels. */
  readonly displayPixels: number;
  readonly isCancelled?: () => boolean;
}

/**
 * Browser work behind the cache and cancellation policy. Tests replace it so
 * eligibility, alpha handling, and stale results stay covered without a GPU.
 */
export interface PortraitEnhancementRuntime {
  /** Decodes an asset into straight RGBA pixels. */
  loadPixels(url: string): Promise<RgbaImage>;
  /** Runs the model on the opaque source and returns the 2x RGB result. */
  upscale(source: RgbaImage): Promise<RgbaImage>;
  /** Smoothly resizes the jersey mask to the enhanced size. */
  resize(source: RgbaImage, width: number, height: number): Promise<RgbaImage>;
}

export interface PortraitEnhancer {
  enhance(request: PortraitEnhancementRequest): Promise<RgbaImage | null>;
  clear(): void;
}

/** A square portrait is already sharp enough for its rendered size. */
export function shouldEnhancePortrait(sourceWidth: number, displayPixels: number): boolean {
  if (sourceWidth <= 0 || displayPixels < MIN_ENHANCEMENT_DISPLAY_PIXELS) return false;
  return sourceWidth < displayPixels;
}

function sampleAlpha(
  source: RgbaImage,
  x: number,
  y: number,
  scaleX: number,
  scaleY: number,
): number {
  const sampleX = Math.min(Math.max((x + 0.5) * scaleX - 0.5, 0), source.width - 1);
  const sampleY = Math.min(Math.max((y + 0.5) * scaleY - 0.5, 0), source.height - 1);
  const x0 = Math.floor(sampleX);
  const y0 = Math.floor(sampleY);
  const x1 = Math.min(x0 + 1, source.width - 1);
  const y1 = Math.min(y0 + 1, source.height - 1);
  const fx = sampleX - x0;
  const fy = sampleY - y0;
  const alpha = (px: number, py: number): number =>
    source.data[(py * source.width + px) * 4 + 3] ?? 0;
  const top = alpha(x0, y0) + (alpha(x1, y0) - alpha(x0, y0)) * fx;
  const bottom = alpha(x0, y1) + (alpha(x1, y1) - alpha(x0, y1)) * fx;
  return top + (bottom - top) * fy;
}

/**
 * Keeps the model's RGB detail and the source silhouette. The model works in
 * RGB, so transparency is restored from the original with smooth sampling.
 */
export function composeEnhancedPortrait(source: RgbaImage, upscaled: RgbaImage): RgbaImage {
  const width = upscaled.width;
  const height = upscaled.height;
  const scaleX = source.width / width;
  const scaleY = source.height / height;
  const data = new Uint8ClampedArray(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      data[offset] = upscaled.data[offset] ?? 0;
      data[offset + 1] = upscaled.data[offset + 1] ?? 0;
      data[offset + 2] = upscaled.data[offset + 2] ?? 0;
      data[offset + 3] = Math.round(sampleAlpha(source, x, y, scaleX, scaleY));
    }
  }

  return { data, width, height };
}

function cacheKey(portraitUrl: string, jersey: JerseyColor | null): string {
  if (jersey === null) return `${portraitUrl}|neutral`;
  return `${portraitUrl}|${String(jersey.r)},${String(jersey.g)},${String(jersey.b)}`;
}

export function createPortraitEnhancer(runtime: PortraitEnhancementRuntime): PortraitEnhancer {
  const cache = new Map<string, RgbaImage>();
  const inFlight = new Map<string, Promise<RgbaImage | null>>();

  const remember = (key: string, image: RgbaImage): void => {
    cache.delete(key);
    cache.set(key, image);
    while (cache.size > ENHANCEMENT_CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  };

  const produce = async (request: PortraitEnhancementRequest): Promise<RgbaImage | null> => {
    const source = await runtime.loadPixels(request.portraitUrl);
    if (!shouldEnhancePortrait(source.width, request.displayPixels)) return null;

    const upscaled = await runtime.upscale(source);

    let enhanced = composeEnhancedPortrait(source, upscaled);
    if (request.jersey !== null && request.maskUrl !== null) {
      const mask = await runtime.loadPixels(request.maskUrl);
      const coverage = await runtime.resize(mask, enhanced.width, enhanced.height);
      enhanced = recolourJersey(enhanced, coverage, request.jersey);
    }
    return enhanced;
  };

  return {
    async enhance(request) {
      if (request.isCancelled?.() === true) return null;
      if (request.displayPixels < MIN_ENHANCEMENT_DISPLAY_PIXELS) return null;
      const key = cacheKey(request.portraitUrl, request.jersey);
      const cached = cache.get(key);
      if (cached !== undefined) {
        remember(key, cached);
        return cached;
      }

      let pending = inFlight.get(key);
      if (pending === undefined) {
        pending = produce(request).finally(() => {
          inFlight.delete(key);
        });
        inFlight.set(key, pending);
      }

      const result = await pending;
      if (request.isCancelled?.() === true) return null;
      if (result !== null) remember(key, result);
      return result;
    },
    clear() {
      cache.clear();
    },
  };
}

function nextIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(
        () => {
          resolve();
        },
        { timeout: 1500 },
      );
      return;
    }
    setTimeout(resolve, 0);
  });
}

function pixelsFromCanvas(canvas: HTMLCanvasElement): RgbaImage {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('2d context unavailable');
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return { data: image.data, width: image.width, height: image.height };
}

function canvasFromPixels(pixels: RgbaImage, opaque = false): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('2d context unavailable');
  const image = new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
  if (opaque) {
    for (let offset = 3; offset < image.data.length; offset += 4) image.data[offset] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

async function decodePortrait(url: string): Promise<RgbaImage> {
  const bitmap = await createImageBitmap(await loadPortraitAsset(url));
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('2d context unavailable');
    context.drawImage(bitmap, 0, 0);
    return pixelsFromCanvas(canvas);
  } finally {
    bitmap.close();
  }
}

function resizePixels(source: RgbaImage, width: number, height: number): RgbaImage {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('2d context unavailable');
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvasFromPixels(source), 0, 0, width, height);
  return pixelsFromCanvas(canvas);
}

interface Upscaler {
  readonly ready: Promise<void>;
  upscale(
    image: HTMLCanvasElement,
    options: { output: 'tensor' },
  ): Promise<{
    readonly shape: readonly number[];
    data(): Promise<ArrayLike<number>>;
    dispose(): void;
  }>;
}

let upscalerPromise: Promise<Upscaler> | null = null;

async function loadUpscaler(): Promise<Upscaler> {
  if (upscalerPromise === null) {
    upscalerPromise = (async () => {
      const [{ default: Upscaler }, { default: model }] = await Promise.all([
        import('upscaler'),
        import('@upscalerjs/esrgan-slim/2x'),
      ]);
      const upscaler = new Upscaler({
        model: { ...model, path: staticAsset(MODEL_PATH) },
      });
      await upscaler.ready;
      return upscaler as unknown as Upscaler;
    })().catch((error: unknown) => {
      // A failed model load must keep the original portrait reusable later.
      upscalerPromise = null;
      throw error;
    });
  }
  return upscalerPromise;
}

async function upscalePixels(source: RgbaImage): Promise<RgbaImage> {
  await nextIdle();
  const upscaler = await loadUpscaler();
  const tensor = await upscaler.upscale(canvasFromPixels(source, true), { output: 'tensor' });
  try {
    const [height, width] = tensor.shape;
    if (height === undefined || width === undefined) throw new Error('unexpected tensor shape');
    const values = await tensor.data();
    const data = new Uint8ClampedArray(width * height * 4);
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      const from = pixel * 3;
      const to = pixel * 4;
      data[to] = values[from] ?? 0;
      data[to + 1] = values[from + 1] ?? 0;
      data[to + 2] = values[from + 2] ?? 0;
      data[to + 3] = 255;
    }
    return { data, width, height };
  } finally {
    tensor.dispose();
  }
}

const BROWSER_RUNTIME: PortraitEnhancementRuntime = {
  loadPixels: decodePortrait,
  upscale: upscalePixels,
  resize: (source, width, height) => Promise.resolve(resizePixels(source, width, height)),
};

const enhancer = createPortraitEnhancer(BROWSER_RUNTIME);

/** 2x enhanced RGBA pixels, or null when the original should stay on screen. */
export async function enhancePortrait(
  request: PortraitEnhancementRequest,
): Promise<RgbaImage | null> {
  try {
    return await enhancer.enhance(request);
  } catch {
    return null;
  }
}
