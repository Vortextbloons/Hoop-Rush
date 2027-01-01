<script lang="ts">
  import { faceToSvgString, type FaceConfig } from 'facesjs';
  import type { PlayerAppearanceConfig } from '@hoop-rush/data-contracts';
  import { initialsOf } from '#lib/branding.js';

  /**
   * Renders a generated player's permanent Faces.js appearance as inline
   * SVG (fully local, no network). Framing is standardized: the 2:3
   * Faces.js canvas is sliced into the shared 4:5 portrait well so every
   * generated face sits at the same head scale on every screen — no
   * per-player crop, mirroring, or overlay alignment. `jerseyColors`
   * re-stamps the kit to the player's current club; the face itself is
   * never altered. This renderer is also the character creator's live
   * preview surface.
   */
  let {
    appearance,
    displayName = '',
    jerseyColors = undefined,
    showPlaceholderMeta = false,
    class: className = '',
  }: {
    appearance: PlayerAppearanceConfig;
    displayName?: string;
    jerseyColors?: readonly [string, string, string];
    showPlaceholderMeta?: boolean;
    class?: string;
  } = $props();

  const svgCache = new Map<string, string>();

  function svgFor(config: PlayerAppearanceConfig, colors: readonly [string, string, string] | undefined): string {
    const teamColors = colors ?? config.teamColors;
    const key = `${teamColors.join(',')}|${config.body.color}|${config.head.id}|${config.hair.id}|${config.hair.color}|${config.facialHair.id}|${config.eye.id}|${config.eyebrow.id}|${config.nose.id}|${config.mouth.id}|${config.body.id}|${config.jersey.id}|${config.fatness}`;
    const cached = svgCache.get(key);
    if (cached !== undefined) return cached;
    const face: FaceConfig = { ...config, teamColors: [...teamColors] as [string, string, string] };
    // Slice (cover-crop) instead of Faces.js's default letterboxed meet so
    // the head fills the well at a consistent scale in any frame shape.
    const svg = faceToSvgString(face).replace('xMinYMin meet', 'xMidYMin slice');
    if (svgCache.size > 200) svgCache.clear();
    svgCache.set(key, svg);
    return svg;
  }

  const svg = $derived(svgFor(appearance, jerseyColors));
  const initials = $derived(initialsOf(displayName.trim() === '' ? 'Player' : displayName));
</script>

<div
  class={['generated-portrait', className]}
  role="img"
  aria-label={displayName.trim() === '' ? 'Generated player portrait' : displayName}
>
  <div class="generated-well" aria-hidden="true">
    <span class="generated-monogram">{initials}</span>
  </div>
  <div class="generated-face" aria-hidden="true">
    <!-- Safe: svg is Faces.js output built solely from schema-validated enum ids and hex colors. -->
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    {@html svg}
  </div>
  {#if showPlaceholderMeta}
    <span class="generated-meta">{appearance.hair.id} · {appearance.facialHair.id}</span>
  {/if}
</div>

<style>
  .generated-portrait {
    position: relative;
    width: 100%;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    border-radius: 0.85rem;
    background: radial-gradient(circle at 50% 22%, #2b3142 0%, #12151d 82%);
    container-type: inline-size;
  }

  .generated-well {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  .generated-monogram {
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(2rem, 34cqw, 4.5rem);
    font-weight: 800;
    letter-spacing: 0.04em;
    color: rgb(243 241 235 / 0.72);
    text-shadow: 0 4px 16px rgb(0 0 0 / 0.65);
  }

  .generated-face {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .generated-face :global(svg) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .generated-meta {
    position: absolute;
    left: 0.5rem;
    bottom: 0.45rem;
    max-width: calc(100% - 1rem);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    border-radius: 999px;
    background: rgb(10 11 16 / 0.66);
    color: rgb(243 241 235 / 0.82);
    padding: 0.15rem 0.5rem;
    font-size: 0.625rem;
    font-weight: 600;
    letter-spacing: 0.03em;
  }
</style>
