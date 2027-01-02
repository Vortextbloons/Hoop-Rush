<script lang="ts">
  import type { FaceIndex, FaceIndexEntry, HoopRushManifest } from '@hoop-rush/data-contracts';
  import { getFaceIndex, getManifest } from '../../data.ts';
  import { cachedImageObjectUrl } from '../../assets/image-cache.ts';
  import { colorsForName, faceEntryFor, headshotUrlsFor, initialsFor, type PlayerFaceSize } from '../../players/player-face.ts';

  const STALL_TIMEOUT_MS = 2500;

  let {
    displayName = '',
    faceEntry: faceEntryProp = undefined,
    playerId = undefined,
    playerVersionId: playerVersionIdProp = undefined,
    size = 'md',
    className = '',
    actionLabel = undefined,
    manifest = undefined,
    faceIndex = undefined,
    decorative = false,
    framed = false,
  }: {
    displayName: string;
    /** Explicit entry wins; `undefined` lazily resolves via the face index; `null` means none. */
    faceEntry?: FaceIndexEntry | null;
    playerId?: string;
    playerVersionId?: string;
    size?: PlayerFaceSize;
    className?: string;
    /** Accessible name for the portrait when it stands alone (defaults to displayName). */
    actionLabel?: string;
    manifest?: HoopRushManifest | null;
    faceIndex?: FaceIndex | null;
    decorative?: boolean;
    /** Framed well (PlayerFace) instead of the default circle. */
    framed?: boolean;
  } = $props();

  let fetchedManifest = $state<HoopRushManifest | null>(null);
  let fetchedFaceIndex = $state<FaceIndex | null>(null);
  let attempt = $state(0);
  let failed = $state(false);
  let loaded = $state(false);
  let displaySrc = $state('');

  const effectiveManifest = $derived(manifest ?? fetchedManifest);
  const effectiveFaceIndex = $derived(faceIndex ?? fetchedFaceIndex);
  const resolvedEntry = $derived.by((): FaceIndexEntry | null => {
    if (faceEntryProp !== undefined) return faceEntryProp;
    return faceEntryFor(effectiveFaceIndex, { playerId, playerVersionId: playerVersionIdProp, displayName });
  });
  const urls = $derived.by(() => headshotUrlsFor(resolvedEntry, effectiveManifest));
  const src = $derived(!failed && attempt < urls.length ? (urls[attempt] ?? '') : '');
  const urlsKey = $derived(urls.join('\n'));

  const shouldFetchFaceIndex = $derived(faceEntryProp === undefined && faceIndex === undefined);
  const shouldFetchManifest = $derived(
    manifest === undefined && ((faceEntryProp !== undefined && faceEntryProp !== null) || shouldFetchFaceIndex),
  );

  $effect(() => {
    if (typeof window === 'undefined') return;
    if (!shouldFetchManifest && !shouldFetchFaceIndex) return;
    let alive = true;
    void (async () => {
      try {
        const [loadedManifest, loadedFaceIndex] = await Promise.all([
          shouldFetchManifest ? getManifest() : Promise.resolve(null),
          shouldFetchFaceIndex ? getFaceIndex().catch(() => null) : Promise.resolve(null),
        ]);
        if (!alive) return;
        if (loadedManifest !== null) fetchedManifest = loadedManifest;
        if (loadedFaceIndex !== null) fetchedFaceIndex = loadedFaceIndex;
      } catch {
        // Art is optional: the initials fallback below renders instead.
      }
    })();
    return () => {
      alive = false;
    };
  });

  let lastUrlsKey = '';
  $effect(() => {
    if (urlsKey === lastUrlsKey) return;
    lastUrlsKey = urlsKey;
    attempt = 0;
    failed = false;
    loaded = false;
  });

  function advance(): void {
    loaded = false;
    if (attempt + 1 < urls.length) {
      attempt += 1;
    } else {
      failed = true;
    }
  }

  $effect(() => {
    const current = src;
    displaySrc = current;
    if (current === '') return;
    let alive = true;
    void cachedImageObjectUrl(current).then((objectUrl) => {
      if (alive && objectUrl !== null && !loaded) displaySrc = objectUrl;
    });
    const timer = window.setTimeout(() => {
      if (alive && !loaded) advance();
    }, STALL_TIMEOUT_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  });

  const initials = $derived(initialsFor(displayName || resolvedEntry?.displayName));
  const nameColors = $derived(colorsForName(displayName || resolvedEntry?.displayName || playerId || '?'));
  const accessibleLabel = $derived(decorative ? undefined : (actionLabel ?? (displayName || undefined)));
</script>

<span
  class={['player-portrait', className]}
  data-size={size}
  data-framed={framed || undefined}
  role={decorative ? undefined : 'img'}
  aria-label={accessibleLabel}
  aria-hidden={decorative || undefined}
  title={decorative ? undefined : (actionLabel ?? (displayName || undefined))}
>
  <span class="player-portrait-fallback" aria-hidden="true" style="--face-bg: {nameColors.background}; --face-fg: {nameColors.foreground}">
    {initials}
  </span>
  {#if src !== ''}
    <img
      src={displaySrc || src}
      alt=""
      aria-hidden="true"
      class="player-portrait-img"
      data-loaded={loaded || undefined}
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
      draggable={false}
      onload={() => (loaded = true)}
      onerror={advance}
    />
  {/if}
</span>

<style>
  .player-portrait {
    position: relative;
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 2.5rem;
    height: 2.5rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--color-surface-3);
    container-type: inline-size;
    user-select: none;
  }
  .player-portrait[data-framed] {
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
  }
  .player-portrait[data-size='xs'] {
    width: 1.5rem;
    height: 1.5rem;
  }
  .player-portrait[data-size='sm'] {
    width: 2rem;
    height: 2rem;
  }
  .player-portrait[data-size='lg'] {
    width: 3.5rem;
    height: 3.5rem;
  }
  .player-portrait[data-size='xl'] {
    width: 5rem;
    height: 5rem;
  }
  .player-portrait-fallback {
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    background: var(--face-bg, var(--color-surface-3));
    color: var(--face-fg, var(--color-muted-foreground));
    font-family: var(--font-display);
    font-size: 40cqw;
    font-weight: 800;
    line-height: 1;
  }
  .player-portrait-img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 14%;
    opacity: 0;
    transition: opacity 180ms ease;
    pointer-events: none;
  }
  .player-portrait-img[data-loaded] {
    opacity: 1;
  }
</style>
