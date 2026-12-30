<script lang="ts">
  import PlayerFace, { type PlayerFacePlayer } from '../PlayerFace.svelte';
  import {
    clampRating,
    overallRingColor,
    ratingBarColor,
    type PlayerHeroAttribute,
    type PlayerHeroStat,
    type PlayerHeroTag,
    type PlayerHeroVital,
  } from './player-hero.ts';

  let {
    player,
    overall,
    kicker,
    tags = [],
    vitals = [],
    tierLabel = null,
    tierHighlight = false,
    attributes = [],
    stats = [],
    legacyMask = false,
  }: {
    /** Face subject; `PlayerFace` resolves headshots (incl. franchise/season) from it. */
    player: PlayerFacePlayer & { readonly displayName: string };
    overall: number;
    /** Eyebrow line above the name, e.g. "LAL · PG, SG". */
    kicker: string;
    tags?: readonly PlayerHeroTag[];
    vitals?: readonly PlayerHeroVital[];
    tierLabel?: string | null;
    /** Volt-lime tier badge instead of the dark one (star-tier treatment). */
    tierHighlight?: boolean;
    attributes?: readonly PlayerHeroAttribute[];
    stats?: readonly PlayerHeroStat[];
    /** Soften/mask legacy basketball-reference portraits. */
    legacyMask?: boolean;
  } = $props();

  const ringColor = $derived(overallRingColor(overall));
  const ringPct = $derived(Math.min(100, Math.max(20, overall)));
</script>

<section class="player-hero" aria-label={`Selected player: ${player.displayName}`}>
  <div class="player-hero-portrait">
    <PlayerFace {player} size="fill" variant="cutout" eager {legacyMask} />
    {#if tierLabel !== null}
      <span class="player-hero-tier" data-highlight={tierHighlight ? 'true' : undefined}>
        {tierLabel}
      </span>
    {/if}
  </div>

  <div
    class="player-hero-rating"
    style={`--player-hero-ring-color:${ringColor}; --player-hero-ring-pct:${ringPct}%`}
    role="img"
    aria-label={`Overall rating ${overall}`}
  >
    <div class="player-hero-ring-inner">
      <span>OVR</span>
      <strong>{overall}</strong>
    </div>
  </div>

  <div class="player-hero-id">
    <p class="player-hero-kicker">
      <span class="player-hero-pos">{kicker}</span>
      {#each tags as tag (tag.label)}
        <span class="player-hero-tag" data-tone={tag.tone ?? 'neutral'}>{tag.label}</span>
      {/each}
    </p>
    <h3 class="player-hero-name">{player.displayName}</h3>
    {#if vitals.length > 0}
      <p class="player-hero-vitals">
        {#each vitals as vital, index (vital.label)}
          {#if index > 0}<span aria-hidden="true">/</span>{/if}
          {vital.label} <b>{vital.value}</b>
        {/each}
      </p>
    {/if}
  </div>

  {#if attributes.length > 0}
    <div class="player-hero-attrs" aria-label="Key attributes">
      {#each attributes as attribute (attribute.label)}
        {@const value = clampRating(attribute.value)}
        <div class="player-hero-attr">
          <span class="player-hero-attr-label">{attribute.label}</span>
          <div class="player-hero-attr-track">
            <span style:width={`${value}%`} style:background={ratingBarColor(value)}></span>
          </div>
          <span class="player-hero-attr-val">{value}</span>
        </div>
      {/each}
    </div>
  {/if}

  {#if stats.length > 0}
    <aside class="player-hero-stats" aria-label="Player status and production">
      {#each stats as stat (stat.label)}
        <div class="player-hero-stat">
          <span>{stat.label}</span>
          <strong data-tone={stat.tone ?? 'default'}>
            {stat.value}{#if stat.subValue}<em>/ {stat.subValue}</em>{/if}
          </strong>
        </div>
      {/each}
    </aside>
  {/if}
</section>

<style>
  /* Compact 2K-style player band: portrait, OVR ring, nameplate, stats rail. */
  .player-hero {
    display: grid;
    grid-template-columns: 8.5rem 5.7rem minmax(0, 1fr) minmax(10.5rem, 12.5rem);
    grid-template-areas:
      'portrait rating id stats'
      'portrait rating attrs stats';
    align-items: center;
    gap: 0.35rem 0.95rem;
    padding: 0.65rem 0.9rem;
    border: 1px solid var(--rw-line-strong, rgb(255 255 255 / 0.2));
    border-top: 2px solid color-mix(in oklab, var(--rw-accent, #1968b8) 72%, #ffffff);
    border-radius: 0.3rem;
    color: var(--rw-ink, #f8f9fb);
    background:
      radial-gradient(
        62% 145% at 6% 12%,
        color-mix(in oklab, var(--rw-accent, #1968b8) 34%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(105deg, #1c1e26 0%, #111218 62%, #0f1015 100%);
  }

  .player-hero-portrait {
    grid-area: portrait;
    position: relative;
    align-self: stretch;
    min-height: 8.25rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-bottom: 2px solid var(--rw-lime, #d4f536);
    border-radius: 0.2rem;
    background:
      radial-gradient(
        92% 95% at 50% 85%,
        color-mix(in oklab, var(--rw-accent, #1968b8) 44%, #222530) 0%,
        transparent 78%
      ),
      #14161c;
  }

  .player-hero-portrait :global(.player-face) {
    height: 100%;
  }

  .player-hero-tag,
  .player-hero-tier {
    padding: 0.08rem 0.32rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .player-hero-tier {
    position: absolute;
    z-index: 2;
    bottom: 0.35rem;
    left: 0.35rem;
    padding: 0.14rem 0.42rem;
    background: #0b0d10;
    color: #f8f9fb;
    font-size: 0.6875rem;
  }
  .player-hero-tier[data-highlight='true'] {
    background: var(--rw-lime, #d4f536);
    color: #0b0d10;
  }

  .player-hero-rating {
    grid-area: rating;
    justify-self: center;
    display: grid;
    place-items: center;
    width: 5.6rem;
    height: 5.6rem;
    padding: 0.4rem;
    border-radius: 999px;
    background: conic-gradient(
      var(--player-hero-ring-color) 0 var(--player-hero-ring-pct),
      #2a2d3a var(--player-hero-ring-pct) 100%
    );
    box-shadow: 0 8px 20px -8px rgb(0 0 0 / 0.85);
  }

  .player-hero-ring-inner {
    display: grid;
    place-items: center;
    align-content: center;
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: #12131a;
    line-height: 1;
  }

  .player-hero-id {
    grid-area: id;
    align-self: end;
    min-width: 0;
  }

  .player-hero-kicker,
  .player-hero-vitals,
  .player-hero-attr-label,
  .player-hero-ring-inner span,
  .player-hero-stat span {
    font-family: var(--font-mono);
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .player-hero-kicker {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
  }

  .player-hero-pos {
    display: inline-flex;
    align-items: center;
    padding: 0.12rem 0.4rem;
    border-left: 2px solid var(--rw-lime, #d4f536);
    background: #0b0d10;
    color: #ffffff;
    font-weight: 800;
    letter-spacing: 0.06em;
  }

  .player-hero-tag {
    background: #252834;
    color: #f8f9fb;
    font-size: 0.6875rem;
  }
  .player-hero-tag[data-tone='lime'] {
    background: var(--rw-lime, #d4f536);
    color: #0b0d10;
  }
  .player-hero-tag[data-tone='red'] {
    background: var(--rw-bad, #ef4444);
    color: #ffffff;
  }

  .player-hero-name {
    margin: 0.18rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.6rem, 2.9vw, 2.5rem);
    font-weight: 800;
    line-height: 0.92;
    text-transform: uppercase;
  }

  .player-hero-vitals {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.08rem 0.3rem;
    margin: 0.28rem 0 0;
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
  }
  .player-hero-vitals b {
    color: #ffffff;
  }
  .player-hero-vitals span {
    color: var(--rw-dim, #6e7584);
  }

  .player-hero-ring-inner span {
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
    font-weight: 800;
  }
  .player-hero-ring-inner strong,
  .player-hero-stat strong {
    font-family: var(--font-display);
    font-weight: 800;
  }
  .player-hero-ring-inner strong {
    color: #ffffff;
    font-size: 2.05rem;
  }

  .player-hero-attrs {
    grid-area: attrs;
    align-self: start;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.28rem 0.9rem;
    width: 100%;
  }

  .player-hero-attr {
    display: grid;
    grid-template-columns: 5.4rem minmax(0, 1fr) 1.6rem;
    align-items: center;
    gap: 0.4rem;
  }

  .player-hero-attr-label {
    overflow: hidden;
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .player-hero-attr-track {
    height: 0.34rem;
    border-radius: 999px;
    background: #272a36;
    overflow: hidden;
  }
  .player-hero-attr-track span {
    display: block;
    height: 100%;
    border-radius: 999px;
  }

  .player-hero-attr-val {
    color: #ffffff;
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    text-align: right;
  }

  .player-hero-stats {
    grid-area: stats;
    align-self: stretch;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: center;
    gap: 0.3rem 0.75rem;
    padding-left: 0.85rem;
    border-left: 1px solid var(--rw-line-soft, rgb(255 255 255 / 0.08));
  }

  .player-hero-stat {
    display: grid;
    gap: 0.12rem;
    padding: 0.28rem 0;
  }
  .player-hero-stat span {
    color: var(--rw-dim, #6e7584);
    font-size: 0.6875rem;
    font-weight: 800;
  }
  .player-hero-stat strong {
    font-size: 1.05rem;
    line-height: 1.05;
    text-transform: uppercase;
  }
  .player-hero-stat strong em {
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.72em;
    font-style: normal;
  }
  .player-hero-stat strong[data-tone='positive'] {
    color: var(--rw-good, #22c55e);
  }
  .player-hero-stat strong[data-tone='warning'] {
    color: var(--rw-warn, #f59e0b);
  }
  .player-hero-stat strong[data-tone='negative'] {
    color: var(--rw-bad, #ef4444);
  }
  .player-hero-stat strong[data-tone='accent'] {
    color: var(--rw-real, #f5b82e);
  }

  @media (min-width: 760px) and (max-width: 1059px) {
    .player-hero {
      grid-template-columns: 7.2rem 5.1rem minmax(0, 1fr);
      grid-template-areas:
        'portrait rating id'
        'portrait rating attrs'
        'stats stats stats';
      gap: 0.35rem 0.85rem;
    }

    .player-hero-portrait {
      min-height: 7.4rem;
    }

    .player-hero-rating {
      width: 5rem;
      height: 5rem;
      padding: 0.36rem;
    }

    .player-hero-ring-inner strong {
      font-size: 1.85rem;
    }

    .player-hero-stats {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      margin-top: 0.15rem;
      padding: 0.5rem 0 0;
      border-top: 1px solid var(--rw-line-soft, rgb(255 255 255 / 0.08));
      border-left: 0;
    }
  }

  @media (max-width: 759px) {
    .player-hero {
      grid-template-columns: 5.4rem 4.35rem minmax(0, 1fr);
      grid-template-areas:
        'portrait rating id'
        'attrs attrs attrs'
        'stats stats stats';
      gap: 0.55rem 0.65rem;
      padding: 0.6rem 0.65rem;
    }

    .player-hero-portrait {
      align-self: center;
      width: 100%;
      height: 5.4rem;
      min-height: 5.4rem;
    }

    .player-hero-rating {
      width: 4.1rem;
      height: 4.1rem;
      padding: 0.3rem;
    }

    .player-hero-ring-inner strong {
      font-size: 1.5rem;
    }

    .player-hero-id {
      align-self: center;
    }

    .player-hero-name {
      font-size: clamp(1.35rem, 6.5vw, 1.8rem);
      line-height: 0.95;
    }

    .player-hero-stats {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin-top: 0.1rem;
      padding: 0.5rem 0 0;
      border-top: 1px solid var(--rw-line-soft, rgb(255 255 255 / 0.08));
      border-left: 0;
    }
  }

  @media (max-width: 520px) {
    .player-hero-attrs {
      grid-template-columns: 1fr;
    }
  }
</style>
