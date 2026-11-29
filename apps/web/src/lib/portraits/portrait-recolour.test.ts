import { describe, expect, it } from 'bun:test';
import {
  MASK_SOFT_LO,
  SHADOW_FLOOR,
  recolourJersey,
  type JerseyColor,
  type RgbaImage,
} from './portrait-recolour.js';

const TEAM: JerseyColor = { r: 200, g: 24, b: 40 };
const WHITE_FABRIC = [242, 242, 240, 255] as const;
const SKIN = [188, 132, 96, 255] as const;
const TRIM = [20, 20, 22, 255] as const;

function image(pixels: readonly (readonly number[])[]): RgbaImage {
  const data = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach((pixel, index) => {
    data.set(pixel, index * 4);
  });
  return { data, width: pixels.length, height: 1 };
}

function mask(coverage: number, width = 1): RgbaImage {
  const data = new Uint8ClampedArray(width * 4);
  for (let index = 0; index < width; index += 1) {
    data.set([coverage, coverage, coverage, 255], index * 4);
  }
  return { data, width, height: 1 };
}

function pixelAt(result: RgbaImage, index: number): number[] {
  return [...result.data.slice(index * 4, index * 4 + 4)];
}

describe('recolourJersey', () => {
  it('tints confidently covered fabric with the team colour', () => {
    const result = recolourJersey(image([WHITE_FABRIC]), mask(255), TEAM);
    const [red, green, blue, alpha] = pixelAt(result, 0) as [number, number, number, number];
    expect(red).toBeGreaterThan(90);
    expect(red).toBeLessThanOrEqual(200);
    expect(blue).toBeGreaterThan(0);
    expect(blue).toBeLessThan(red);
    expect(green).toBeLessThan(red);
    expect(alpha).toBe(255);
  });

  it('shows the shadow floor on a flat fabric region', () => {
    // One fully covered pixel normalises to shade = SHADOW_FLOOR; the highlight
    // detail term is capped at +0.06, as in the reference implementation.
    const result = recolourJersey(image([WHITE_FABRIC]), mask(255), TEAM);
    const expected = Math.round(TEAM.r * SHADOW_FLOOR * (1 + 0.06));
    expect(pixelAt(result, 0)[0]).toBe(expected);
  });

  it('leaves skin outside the confident mask untouched', () => {
    const result = recolourJersey(image([SKIN]), mask(Math.round(MASK_SOFT_LO * 255)), TEAM);
    expect(pixelAt(result, 0)).toEqual([...SKIN]);
  });

  it('keeps dark neutral collar trim at its original colour', () => {
    const result = recolourJersey(image([TRIM]), mask(255), TEAM);
    expect(pixelAt(result, 0)).toEqual([...TRIM]);
  });

  it('keeps fabric shading relational rather than flat', () => {
    // Warm fabric samples so the neutral-trim rule does not apply.
    const result = recolourJersey(
      image([
        [60, 20, 20, 255],
        [140, 60, 50, 255],
        [250, 240, 235, 255],
      ]),
      mask(255, 3),
      TEAM,
    );
    const shaded = pixelAt(result, 0)[0] ?? 0;
    const lit = pixelAt(result, 2)[0] ?? 0;
    expect(lit).toBeGreaterThan(shaded);
    expect(shaded).toBeGreaterThan(0);
  });

  it('returns the portrait when no pixel is confidently fabric', () => {
    const portrait = image([SKIN]);
    const result = recolourJersey(portrait, mask(0), TEAM);
    expect(result).toBe(portrait);
  });
});
