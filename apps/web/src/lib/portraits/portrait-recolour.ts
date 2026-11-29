/**
 * Team recolouring of a portrait through its jersey mask.
 *
 * TypeScript mirror of `tools/portrait-factory/portrait_factory/imaging/recolour.py`,
 * which is the reference implementation. Keep the constants and the arithmetic
 * in step with it: the factory gallery and the game must tint identically.
 *
 * The mask is already cleaned by `extract_jersey_mask`, so nothing here derives
 * garment topology — a browser never pays for a flood fill per avatar.
 */

/** Darkest a fabric shadow may become, as a fraction of full team colour. */
export const SHADOW_FLOOR = 0.55;
/** Collar and armhole trim is dark and neutral; it keeps its original colour. */
export const TRIM_MAX_LUMINANCE = 0.34;
export const TRIM_MAX_CHROMA = 0.2;
/** Mask coverage ramp: below the low mark is background or skin. */
export const MASK_SOFT_LO = 0.45;
export const MASK_SOFT_HI = 0.8;

export interface RgbaImage {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
}

export interface JerseyColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return value < minimum ? minimum : value > maximum ? maximum : value;
}

function luminanceOf(red: number, green: number, blue: number): number {
  return (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
}

/** Linear-interpolated percentile, matching NumPy's default method. */
function percentile(sorted: readonly number[], fraction: number): number {
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  const lowValue = sorted[lower] ?? 0;
  const highValue = sorted[upper] ?? lowValue;
  return lowValue + (highValue - lowValue) * (position - lower);
}

/**
 * Applies `colour` inside the mask, preserving fabric shading and trim.
 * Returns the input untouched when nothing is confidently fabric.
 */
export function recolourJersey(
  portrait: RgbaImage,
  mask: RgbaImage,
  colour: JerseyColor,
): RgbaImage {
  const pixelCount = portrait.width * portrait.height;
  if (pixelCount === 0) return portrait;
  const source = portrait.data;
  const coverage = mask.data;

  const weight = new Float32Array(pixelCount);
  const luminance = new Float32Array(pixelCount);
  const fabric = new Float32Array(pixelCount);
  const region: number[] = [];

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const offset = pixel * 4;
    const rush = offset + 1;
    const blue = offset + 2;
    const coverageValue = luminanceOf(
      coverage[offset] ?? 0,
      coverage[rush] ?? 0,
      coverage[blue] ?? 0,
    );
    let ramp = clamp((coverageValue - MASK_SOFT_LO) / (MASK_SOFT_HI - MASK_SOFT_LO), 0, 1);
    ramp = ramp * ramp * (3 - 2 * ramp);
    weight[pixel] = ramp;

    const value = luminanceOf(source[offset] ?? 0, source[rush] ?? 0, source[blue] ?? 0);
    luminance[pixel] = value;

    const maximum = Math.max(source[offset] ?? 0, source[rush] ?? 0, source[blue] ?? 0) / 255;
    const minimum = Math.min(source[offset] ?? 0, source[rush] ?? 0, source[blue] ?? 0) / 255;
    const chroma = maximum > 0 ? (maximum - minimum) / Math.max(maximum, 1e-6) : 0;
    const trim = value < TRIM_MAX_LUMINANCE && chroma < TRIM_MAX_CHROMA ? 1 : 0;
    const fabricWeight = ramp * (1 - trim);
    fabric[pixel] = fabricWeight;
    if (fabricWeight > 0.5) region.push(value);
  }

  if (region.length === 0) return portrait;
  region.sort((left, right) => left - right);
  const low = percentile(region, 0.03);
  const high = percentile(region, 0.97);
  const span = Math.max(0.08, high - low);

  const base = {
    r: colour.r / 255,
    g: colour.g / 255,
    b: colour.b / 255,
  };

  const output = new Uint8ClampedArray(source);
  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const fabricWeight = fabric[pixel] ?? 0;
    if (fabricWeight <= 0) continue;
    const offset = pixel * 4;
    const value = luminance[pixel] ?? 0;
    const normalised = clamp((value - low) / span, 0, 1);
    const shade = SHADOW_FLOOR + (1 - SHADOW_FLOOR) * normalised;
    const detail = 1 + clamp((value - 0.5) * 0.22, -0.06, 0.06);
    const tint = {
      r: clamp(clamp(base.r * shade, 0, 1) * 255 * detail, 0, 255),
      g: clamp(clamp(base.g * shade, 0, 1) * 255 * detail, 0, 255),
      b: clamp(clamp(base.b * shade, 0, 1) * 255 * detail, 0, 255),
    };
    const keep = 1 - fabricWeight;
    output[offset] = (source[offset] ?? 0) * keep + tint.r * fabricWeight;
    output[offset + 1] = (source[offset + 1] ?? 0) * keep + tint.g * fabricWeight;
    output[offset + 2] = (source[offset + 2] ?? 0) * keep + tint.b * fabricWeight;
  }

  return { data: output, width: portrait.width, height: portrait.height };
}
