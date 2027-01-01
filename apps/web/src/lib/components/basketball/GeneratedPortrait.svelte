<script lang="ts">
  import { display as displayFace, type FaceConfig } from 'facesjs';
  import type { PlayerAppearanceConfig } from '@hoop-rush/data-contracts';
  import { initialsOf } from '#lib/branding.js';

  /**
   * Renders a generated player's permanent Faces.js appearance as inline
   * SVG (fully local, no network).
   *
   * Framing is by intent, applied centrally here so dozens of wells share
   * it: `avatar` centers the whole face including the chin in square/circle
   * wells, `portrait` shows the full head with a little shoulder in 4:5
   * wells, and `bust` letterboxes the full head-and-jersey composition in
   * hero/landscape wells so proportions are never cropped. The previous
   * full-canvas `xMidYMin slice` anchored the 2:3 canvas to the top of any
   * squarer well and cut mouths/chins off entirely. `jerseyColors`
   * re-stamps the kit to the player's current club; the face itself is
   * never altered. This renderer is also the character creator's live
   * preview surface.
   */
  let {
    appearance,
    displayName = '',
    jerseyColors = undefined,
    showPlaceholderMeta = false,
    framing = 'portrait',
    class: className = '',
  }: {
    appearance: PlayerAppearanceConfig;
    displayName?: string;
    jerseyColors?: readonly [string, string, string];
    showPlaceholderMeta?: boolean;
    framing?: 'avatar' | 'portrait' | 'bust';
    class?: string;
  } = $props();

  const face = $derived<FaceConfig>({
    ...appearance,
    teamColors: [...(jerseyColors ?? appearance.teamColors)] as [string, string, string],
  });
  const initials = $derived(initialsOf(displayName.trim() === '' ? 'Player' : displayName));

  // Faces.js is rendered with `display()` into a real element instead of
  // `faceToSvgString()`: the string renderer swaps `globalThis.document`
  // for its pseudo-DOM, and `Window.document` is getter-only in browsers,
  // so the assignment throws and no face ever paints (it only worked
  // under Node/Bun, where `document` starts unset). Rendering into the
  // live DOM after mount keeps SSR to the monogram placeholder, which
  // also stays as the fallback if drawing ever fails.
  let faceEl = $state<HTMLElement | null>(null);
  let faceRendered = $state(false);

  // Faces.js canvas is 400x600; the face (mouth ~y448, chin ~y500) sits in
  // the upper middle. Cropping the viewBox around the whole head — instead
  // of slicing the full canvas anchored top — keeps chin/jaw in frame at
  // every well aspect. `bust` uses meet so landscape wells letterbox
  // instead of cropping proportions.
  const FRAMING: Readonly<Record<'avatar' | 'portrait' | 'bust', { readonly viewBox: string; readonly preserveAspectRatio: string }>> = {
    // `meet` at every intent preserves the complete face (including chin) in
    // square, circular and narrow wells instead of slicing it off. The viewBox
    // crops the unused outer canvas only.
    avatar: { viewBox: '22 28 356 540', preserveAspectRatio: 'xMidYMid meet' },
    portrait: { viewBox: '22 28 356 540', preserveAspectRatio: 'xMidYMid meet' },
    bust: { viewBox: '14 18 372 560', preserveAspectRatio: 'xMidYMid meet' },
  };

  $effect(() => {
    const node = faceEl;
    if (node === null) return;
    faceRendered = false;
    // Clear any previous SVG before drawing a new appearance; Faces.js
    // appends into the host node, so stale faces must never stack behind a
    // freshly rendered one (or behind the fallback monogram).
    node.replaceChildren();
    try {
      displayFace(node, face);
      const svg = node.firstElementChild;
      const frame = FRAMING[framing];
      if (svg === null) {
        faceRendered = false;
        return;
      }
      svg.setAttribute('viewBox', frame.viewBox);
      svg.setAttribute('preserveAspectRatio', frame.preserveAspectRatio);
      // The face painted: the monogram fallback must not show through the
      // SVG's transparent areas ever again.
      faceRendered = true;
    } catch {
      faceRendered = false;
      node.replaceChildren();
    }
  });
</script>

<div
  class={['generated-portrait', className]}
  data-framing={framing}
  data-rendered={faceRendered ? 'true' : undefined}
  role="img"
  aria-label={displayName.trim() === '' ? 'Generated player portrait' : displayName}
>
  <div class="generated-well" aria-hidden="true">
    <span class="generated-monogram">{initials}</span>
  </div>
  <div class="generated-face" aria-hidden="true" bind:this={faceEl}></div>
  {#if showPlaceholderMeta}
    <span class="generated-meta">{appearance.hair.id} · {appearance.facialHair.id}</span>
  {/if}
</div>

<style>
  .generated-portrait {
    position: relative;
    width: 100%;
    height: 100%;
    aspect-ratio: 4 / 5;
    overflow: hidden;
    border-radius: inherit;
    background: radial-gradient(circle at 50% 22%, #2b3142 0%, #12151d 82%);
    container-type: inline-size;
  }
  .generated-portrait[data-framing='avatar'] {
    background: transparent;
  }

  .generated-well {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  /* Once the SVG face is in, the monogram fallback is gone for good. */
  .generated-portrait[data-rendered='true'] .generated-well {
    display: none;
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
