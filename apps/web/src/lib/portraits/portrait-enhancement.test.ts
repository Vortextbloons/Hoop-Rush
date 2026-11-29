import { describe, expect, it } from 'bun:test';
import {
  ENHANCEMENT_CACHE_LIMIT,
  MIN_ENHANCEMENT_DISPLAY_PIXELS,
  composeEnhancedPortrait,
  createPortraitEnhancer,
  shouldEnhancePortrait,
  type PortraitEnhancementRuntime,
} from './portrait-enhancement.js';
import type { RgbaImage } from './portrait-recolour.js';

function image(
  width: number,
  height: number,
  pixel: (x: number, y: number) => number[],
): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [red, green, blue, alpha] = pixel(x, y);
      const offset = (y * width + x) * 4;
      data[offset] = red ?? 0;
      data[offset + 1] = green ?? 0;
      data[offset + 2] = blue ?? 0;
      data[offset + 3] = alpha ?? 255;
    }
  }
  return { data, width, height };
}

function solid(width: number, height: number, colour: number[]): RgbaImage {
  return image(width, height, () => colour);
}

function runtimeFor(
  source: RgbaImage,
  upscaled: RgbaImage,
  mask: RgbaImage = solid(upscaled.width, upscaled.height, [255, 255, 255, 255]),
): PortraitEnhancementRuntime & { upscaleCalls: number } {
  const runtime = {
    upscaleCalls: 0,
    loadPixels: (url: string) => Promise.resolve(url.includes('mask') ? mask : source),
    upscale: () => {
      runtime.upscaleCalls += 1;
      return Promise.resolve(upscaled);
    },
    resize: (_source: RgbaImage, width: number, height: number) =>
      Promise.resolve(solid(width, height, [255, 255, 255, 255])),
  };
  return runtime;
}

describe('portrait enhancement eligibility', () => {
  it('skips list and card thumbnails', () => {
    expect(MIN_ENHANCEMENT_DISPLAY_PIXELS).toBe(240);
    expect(shouldEnhancePortrait(192, 100)).toBe(false);
    expect(shouldEnhancePortrait(192, 192)).toBe(false);
  });

  it('enhances a low-resolution portrait that is rendered large', () => {
    expect(shouldEnhancePortrait(192, 300)).toBe(true);
    expect(shouldEnhancePortrait(192, 400)).toBe(true);
  });

  it('keeps an already sufficient source', () => {
    expect(shouldEnhancePortrait(512, 400)).toBe(false);
    expect(shouldEnhancePortrait(0, 400)).toBe(false);
  });
});

describe('enhanced portrait composition', () => {
  it('takes RGB from the model and alpha from the original', () => {
    const source = image(2, 2, (x, y) => [10, 20, 30, x === 0 && y === 0 ? 0 : 255]);
    const upscaled = solid(4, 4, [200, 100, 50, 255]);
    const enhanced = composeEnhancedPortrait(source, upscaled);

    expect(enhanced.width).toBe(4);
    expect(enhanced.height).toBe(4);
    const pixel = (x: number, y: number): number[] => [
      ...enhanced.data.slice((y * 4 + x) * 4, (y * 4 + x) * 4 + 4),
    ];
    expect(pixel(0, 0)).toEqual([200, 100, 50, 0]);
    expect(pixel(3, 3)).toEqual([200, 100, 50, 255]);
    expect(pixel(3, 0)[3]).toBe(255);
    expect(pixel(0, 3)[3]).toBe(255);
  });

  it('feathers the silhouette instead of hard-edging the transparent source', () => {
    const source = image(2, 2, (x) => [0, 0, 0, x === 0 ? 0 : 255]);
    const enhanced = composeEnhancedPortrait(source, solid(4, 4, [0, 0, 0, 255]));
    const alphaAt = (x: number): number => enhanced.data[x * 4 + 3] ?? 0;
    expect(alphaAt(0)).toBe(0);
    expect(alphaAt(1)).toBeGreaterThan(0);
    expect(alphaAt(1)).toBeLessThan(255);
    expect(alphaAt(3)).toBe(255);
  });
});

describe('portrait enhancer', () => {
  it('does not load the model for a small frame', async () => {
    const runtime = runtimeFor(solid(192, 192, [1, 2, 3, 255]), solid(384, 384, [1, 2, 3, 255]));
    const enhancer = createPortraitEnhancer(runtime);
    const result = await enhancer.enhance({
      portraitUrl: 'portrait.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 128,
    });

    expect(result).toBeNull();
    expect(runtime.upscaleCalls).toBe(0);
  });

  it('does not load the model when the source is already sharp enough', async () => {
    const runtime = runtimeFor(solid(512, 512, [1, 2, 3, 255]), solid(1024, 1024, [1, 2, 3, 255]));
    const enhancer = createPortraitEnhancer(runtime);
    const result = await enhancer.enhance({
      portraitUrl: 'portrait.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 400,
    });

    expect(result).toBeNull();
    expect(runtime.upscaleCalls).toBe(0);
  });

  it('runs the model once for repeated renders of one portrait', async () => {
    const runtime = runtimeFor(
      solid(192, 192, [10, 10, 10, 255]),
      solid(384, 384, [20, 20, 20, 255]),
    );
    const enhancer = createPortraitEnhancer(runtime);
    const request = {
      portraitUrl: 'portrait.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 400,
    };

    const first = await enhancer.enhance(request);
    const second = await enhancer.enhance(request);

    expect(runtime.upscaleCalls).toBe(1);
    expect(second).toBe(first);
    expect(first?.width).toBe(384);
  });

  it('keeps the working set bounded', async () => {
    let calls = 0;
    const runtime: PortraitEnhancementRuntime = {
      loadPixels: () => Promise.resolve(solid(192, 192, [1, 1, 1, 255])),
      upscale: () => {
        calls += 1;
        return Promise.resolve(solid(384, 384, [2, 2, 2, 255]));
      },
      resize: (_source, width, height) =>
        Promise.resolve(solid(width, height, [255, 255, 255, 255])),
    };
    const enhancer = createPortraitEnhancer(runtime);
    for (let index = 0; index <= ENHANCEMENT_CACHE_LIMIT; index += 1) {
      await enhancer.enhance({
        portraitUrl: `portrait-${String(index)}.webp`,
        maskUrl: null,
        jersey: null,
        displayPixels: 400,
      });
    }
    await enhancer.enhance({
      portraitUrl: 'portrait-0.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 400,
    });

    expect(calls).toBe(ENHANCEMENT_CACHE_LIMIT + 2);
  });

  it('drops a stale render without cancelling another render of the same portrait', async () => {
    let cancelled = false;
    const runtime: PortraitEnhancementRuntime = {
      loadPixels: () => Promise.resolve(solid(192, 192, [1, 1, 1, 255])),
      upscale: () => {
        cancelled = true;
        return Promise.resolve(solid(384, 384, [2, 2, 2, 255]));
      },
      resize: (_source, width, height) =>
        Promise.resolve(solid(width, height, [255, 255, 255, 255])),
    };
    const enhancer = createPortraitEnhancer(runtime);
    const request = {
      portraitUrl: 'portrait.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 400,
    };
    const [stale, active] = await Promise.all([
      enhancer.enhance({ ...request, isCancelled: () => cancelled }),
      enhancer.enhance(request),
    ]);

    expect(stale).toBeNull();
    expect(active?.width).toBe(384);
  });

  it('applies the franchise jersey to the enhanced pixels', async () => {
    const runtime = runtimeFor(
      solid(192, 192, [200, 200, 200, 255]),
      solid(384, 384, [200, 200, 200, 255]),
    );
    const enhancer = createPortraitEnhancer(runtime);
    const result = await enhancer.enhance({
      portraitUrl: 'portrait.webp',
      maskUrl: 'portrait-mask.webp',
      jersey: { r: 27, g: 95, b: 206 },
      displayPixels: 400,
    });

    expect(result).not.toBeNull();
    const [red, green, blue] = result?.data.slice(0, 3) ?? [];
    expect(blue).toBeGreaterThan(red ?? 0);
    expect(green).toBeGreaterThan(red ?? 0);
  });

  it('forgets cached pixels when cleared', async () => {
    const runtime = runtimeFor(solid(192, 192, [1, 1, 1, 255]), solid(384, 384, [2, 2, 2, 255]));
    const enhancer = createPortraitEnhancer(runtime);
    const request = {
      portraitUrl: 'portrait.webp',
      maskUrl: null,
      jersey: null,
      displayPixels: 400,
    };
    await enhancer.enhance(request);
    enhancer.clear();
    await enhancer.enhance(request);

    expect(runtime.upscaleCalls).toBe(2);
  });
});
