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

  <div class="player-hero-main">
    <div class="player-hero-top">
      <div class="player-hero-id">
        <p class="player-hero-kicker">
          <span>{kicker}</span>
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

      <div
        class="player-hero-ring"
        style={`--player-hero-ring-color:${ringColor}; --player-hero-ring-pct:${ringPct}%`}
        role="img"
        aria-label={`Overall rating ${overall}`}
      >
        <div class="player-hero-ring-inner">
          <span>OVR</span>
          <strong>{overall}</strong>
        </div>
      </div>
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
  </div>

  {#if stats.length > 0}
    <aside class="player-hero-stats">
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
  .player-hero {
    display: grid;
    gap: 0.9rem;
    padding: 0.9rem 1rem;
    border: 1px solid var(--rw-line-strong, rgb(255 255 255 / 0.2));
    border-radius: 0.3rem;
    color: var(--rw-ink, #f8f9fb);
    background:
      radial-gradient(
        60% 120% at 8% 10%,
        color-mix(in oklab, var(--rw-accent, #1968b8) 28%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(135deg, #1b1d25 0%, #111218 100%);
  }

  @media (min-width: 880px) {
    .player-hero {
      grid-template-columns: 9.5rem minmax(0, 1fr) 11.5rem;
      align-items: center;
    }
  }

  .player-hero-portrait {
    position: relative;
    height: 10.5rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    border-bottom: 2px solid var(--rw-lime, #d4f536);
    background: radial-gradient(
      85% 95% at 50% 85%,
      color-mix(in oklab, var(--rw-accent, #1968b8) 34%, #222530) 0%,
      transparent 76%
    );
    overflow: hidden;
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

  .player-hero-main {
    display: grid;
    gap: 0.7rem;
    min-width: 0;
  }

  .player-hero-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .player-hero-id {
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
    margin: 0.15rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.85rem, 4vw, 2.85rem);
    font-weight: 800;
    line-height: 0.9;
    text-transform: uppercase;
  }

  .player-hero-vitals {
    margin: 0.35rem 0 0;
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
  }
  .player-hero-vitals b {
    color: #ffffff;
  }
  .player-hero-vitals span {
    margin-inline: 0.25rem;
    color: var(--rw-dim, #6e7584);
  }

  /* Signature OVR ring gauge */
  .player-hero-ring {
    flex: none;
    display: grid;
    place-items: center;
    width: 4.9rem;
    height: 4.9rem;
    border-radius: 999px;
    background: conic-gradient(
      var(--player-hero-ring-color) 0 var(--player-hero-ring-pct),
      #2a2d3a var(--player-hero-ring-pct) 100%
    );
    padding: 0.42rem;
    box-shadow: 0 8px 20px -8px rgb(0 0 0 / 0.8);
  }

  .player-hero-ring-inner {
    display: grid;
    place-items: center;
    align-content: center;
    width: 100%;
    height: 100%;
    border-radius: 999px;
    background: #14151c;
    line-height: 1;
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
    font-size: 1.85rem;
  }

  .player-hero-attrs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.35rem 1rem;
  }

  @media (max-width: 520px) {
    .player-hero-attrs {
      grid-template-columns: 1fr;
    }
  }

  .player-hero-attr {
    display: grid;
    grid-template-columns: 5.8rem minmax(0, 1fr) 1.7rem;
    align-items: center;
    gap: 0.45rem;
  }

  .player-hero-attr-label {
    color: var(--rw-muted, #9ca3b0);
    font-size: 0.6875rem;
    text-transform: uppercase;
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
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .player-hero-stat {
    display: grid;
    gap: 0.1rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--rw-line-soft, rgb(255 255 255 / 0.06));
    border-radius: 0.2rem;
    background: #101116;
  }
  .player-hero-stat span {
    color: var(--rw-dim, #6e7584);
    font-size: 0.6875rem;
    font-weight: 800;
  }
  .player-hero-stat strong {
    font-size: 1.08rem;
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
</style>
