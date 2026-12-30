<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ChevronLeft, ChevronRight } from '@lucide/svelte';
  import type {
    SpotlightAttribute,
    SpotlightBadge,
    SpotlightPlayer,
    SpotlightProduction,
    SpotlightStatusCell,
  } from '#lib/ui/player-view.js';
  import { splitPlayerName } from '#lib/ui/player-view.js';
  import { formatHeightLabel, ratingBarColor } from './player-hero.ts';
  import Badge from '../ui/Badge.svelte';
  import PlayerPortrait from './PlayerPortrait.svelte';
  import RatingRing from './RatingRing.svelte';

  let {
    player,
    teamAbbreviation,
    kicker = 'Roster viewer',
    roleLabel,
    roleStarter = false,
    badges = [],
    statusCells = [],
    meta = null,
    actions = null,
    production = null,
    attributes = [],
    footer = null,
    cycleLabel = null,
    onCycle = null,
    class: className = '',
  }: {
    player: SpotlightPlayer;
    teamAbbreviation: string;
    kicker?: string;
    roleLabel: string;
    roleStarter?: boolean;
    badges?: readonly SpotlightBadge[];
    statusCells?: readonly SpotlightStatusCell[];
    meta?: Snippet | null;
    actions?: Snippet | null;
    production?: SpotlightProduction | null;
    attributes?: readonly SpotlightAttribute[];
    /** Extra detail panel (e.g. contract) rendered after production/attributes. */
    footer?: Snippet | null;
    cycleLabel?: string | null;
    onCycle?: ((delta: number) => void) | null;
    class?: string;
  } = $props();

  const name = $derived.by(() => {
    const fallback = splitPlayerName(player.name);
    return {
      firstName: player.firstName ?? fallback.firstName,
      lastName: player.lastName ?? fallback.lastName,
    };
  });

  const vitals = $derived.by((): string[] => {
    const parts: string[] = [];
    if (player.age !== null && player.age !== undefined && player.age !== '') {
      parts.push(`${String(player.age)} yrs`);
    }
    if (player.heightInches !== null && player.heightInches !== undefined) {
      parts.push(formatHeightLabel(player.heightInches));
    }
    if (player.weightLbs !== null && player.weightLbs !== undefined) {
      parts.push(`${String(player.weightLbs)} lbs`);
    }
    if (player.potential !== null && player.potential !== undefined) {
      parts.push(`Pot ${String(Math.round(player.potential))}`);
    }
    return parts;
  });

  const hasProduction = $derived(production !== null && production.headline.length > 0);
  const showDetail = $derived(production !== null || attributes.length > 0 || footer !== null);
  /** Two-column detail layout on wide screens once a second panel exists. */
  const splitDetail = $derived(
    (production !== null && attributes.length > 0) ||
      (footer !== null && (production !== null || attributes.length > 0)),
  );

  function handleKeydown(event: KeyboardEvent): void {
    if (onCycle === null) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target as HTMLElement | null;
    if (
      (target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)) ||
      (target !== null && target.closest('[role="dialog"]') !== null)
    ) {
      return;
    }
    event.preventDefault();
    onCycle(event.key === 'ArrowLeft' ? -1 : 1);
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<section
  class={['player-spotlight ui-enter-fast', className]}
  aria-label={`Selected player: ${player.name}`}
>
  <p class="sr-only" aria-live="polite">{player.name} selected</p>

  <div class="spotlight-top">
    <div class="spotlight-title">
      <p class="spotlight-kicker">{kicker}</p>
      <p class="spotlight-org">
        {teamAbbreviation} <span>·</span>
        {player.positionLabel}
      </p>
    </div>
    {#if onCycle !== null}
      <div class="spotlight-cycle">
        <button
          type="button"
          class="spotlight-cycle-btn"
          aria-label="Previous player"
          onclick={() => onCycle(-1)}
        >
          <ChevronLeft size={17} aria-hidden="true" />
        </button>
        <span class="spotlight-cycle-pos" aria-hidden="true">{cycleLabel ?? ''}</span>
        <button
          type="button"
          class="spotlight-cycle-btn"
          aria-label="Next player"
          onclick={() => onCycle(1)}
        >
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      </div>
    {/if}
  </div>

  {#key player.id}
    <div class="spotlight-main ui-enter-fast">
      <div class="spotlight-portrait" data-starter={roleStarter ? 'true' : undefined}>
        <span class="spotlight-watermark" aria-hidden="true">{teamAbbreviation}</span>
        <span class="spotlight-grid" aria-hidden="true"></span>
        <span class="spotlight-cutout">
          <PlayerPortrait
            playerId={player.portraitId ?? player.id}
            descriptor={player.portrait}
            displayName={player.name}
            variant="cutout"
            frame="hero"
            eager
          />
        </span>
        <span class="spotlight-role" data-starter={roleStarter ? 'true' : undefined}>
          {roleLabel}
        </span>
      </div>

      <div class="spotlight-info">
        <div class="spotlight-heading">
          <div class="spotlight-name-block">
            {#if name.firstName !== ''}
              <p class="spotlight-first">{name.firstName}</p>
            {/if}
            <h3 class="spotlight-surname">{name.lastName}</h3>
            {#if badges.length > 0}
              <div class="spotlight-badges">
                {#each badges as badge (badge.label)}
                  <Badge tone={badge.tone ?? 'neutral'}>{badge.label}</Badge>
                {/each}
              </div>
            {/if}
          </div>

          <RatingRing overall={player.overall} size="lg" />
        </div>

        {#if vitals.length > 0}
          <p class="spotlight-vitals">
            {#each vitals as vital, index (vital)}
              {#if index > 0}<span>·</span>{/if}
              <span>{vital}</span>
            {/each}
          </p>
        {/if}

        {#if statusCells.length > 0}
          <div class="spotlight-status">
            {#each statusCells as cell (cell.label)}
              <div class="spotlight-status-cell">
                <span>{cell.label}</span>
                <strong>
                  {#if cell.dotColor}
                    <i class="spotlight-dot" style:background={cell.dotColor} aria-hidden="true"
                    ></i>
                  {/if}
                  {cell.value}{#if cell.unit}<small> {cell.unit}</small>{/if}
                </strong>
              </div>
            {/each}
          </div>
        {/if}

        {#if meta !== null}
          <div class="spotlight-meta">{@render meta()}</div>
        {/if}

        {#if actions !== null}
          <div class="spotlight-actions">{@render actions()}</div>
        {/if}
      </div>
    </div>
  {/key}

  {#if showDetail}
    <div class={['spotlight-detail ui-enter-fast', splitDetail && 'spotlight-detail--split']}>
      {#if production !== null}
        <div class="spotlight-production">
          <div class="spotlight-detail-head">
            <div class="spotlight-detail-titles">
              <p class="spotlight-kicker">{production.sectionKicker ?? 'Season production'}</p>
              <h4>{production.sectionTitle ?? 'Per-game output'}</h4>
            </div>
            <span class="spotlight-detail-meta">{production.meta}</span>
          </div>

          {#if hasProduction}
            <div class="spotlight-headline">
              {#each production.headline as stat (stat.key)}
                <div class="spotlight-feature" title={stat.name}>
                  <strong>{stat.value}</strong>
                  <span>{stat.label}</span>
                </div>
              {/each}
            </div>

            {#if production.secondary !== undefined && production.secondary.length > 0}
              <div class="spotlight-secondary">
                {#each production.secondary as stat (stat.key)}
                  <div title={stat.name}>
                    <span>{stat.label}</span>
                    <strong>{stat.value}</strong>
                  </div>
                {/each}
              </div>
            {/if}

            {#if production.splits !== undefined && production.splits.length > 0}
              <div class="spotlight-splits" aria-label="Shooting splits">
                {#each production.splits as split (split.key)}
                  <div class="spotlight-split">
                    <span class="spotlight-split-label">{split.label}</span>
                    <span
                      class="spotlight-split-track"
                      role="img"
                      aria-label={`${split.name ?? split.label} ${split.value}`}
                    >
                      <i style:width={`${split.barWidth}%`}></i>
                    </span>
                    <strong>{split.value}</strong>
                  </div>
                {/each}
              </div>
            {/if}
          {:else}
            <div class="spotlight-detail-empty">
              <strong>{production.emptyTitle ?? 'No games played yet'}</strong>
              <span>{production.emptyCopy ?? ''}</span>
            </div>
          {/if}
        </div>
      {/if}

      {#if attributes.length > 0}
        <div class="spotlight-production" aria-label="Key attributes">
          <div class="spotlight-detail-head">
            <div class="spotlight-detail-titles">
              <p class="spotlight-kicker">Scouting report</p>
              <h4>Key attributes</h4>
            </div>
          </div>
          <div class="spotlight-splits">
            {#each attributes as attribute (attribute.label)}
              {@const value = Math.max(0, Math.min(100, Math.round(attribute.value)))}
              <div class="spotlight-split">
                <span class="spotlight-split-label">{attribute.label}</span>
                <span
                  class="spotlight-split-track"
                  role="img"
                  aria-label={`${attribute.label} ${value}`}
                >
                  <i style:width={`${value}%`} style:background={ratingBarColor(value)}></i>
                </span>
                <strong>{value}</strong>
              </div>
            {/each}
          </div>
        </div>
      {/if}

      {#if footer !== null}
        <div class="spotlight-production spotlight-detail-footer">
          {@render footer()}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .player-spotlight {
    display: grid;
    min-width: 0;
    height: 100%;
    grid-template-rows: auto auto 1fr;
    overflow: hidden;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-top: 2px solid color-mix(in oklab, var(--ui-accent) 82%, #f3f1eb);
    border-radius: var(--ui-radius, 0.375rem);
    color: var(--ui-ink, #f3f1eb);
    background:
      radial-gradient(
        115% 78% at 8% 12%,
        color-mix(in oklab, var(--ui-accent) 24%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        90% 70% at 96% 0%,
        color-mix(in oklab, var(--ui-accent-2) 13%, transparent) 0%,
        transparent 58%
      ),
      linear-gradient(
        180deg,
        color-mix(in oklab, var(--ui-surface-2) 68%, var(--ui-surface-1)) 0%,
        var(--ui-surface-1) 100%
      );
    box-shadow:
      inset 0 1px 0 rgb(243 241 235 / 0.065),
      var(--ui-shadow-panel, 0 20px 48px -30px rgb(0 0 0 / 0.92));
  }

  .spotlight-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.85rem;
    padding: 0.7rem 0.9rem;
    border-bottom: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
  }

  .spotlight-title {
    display: grid;
    min-width: 0;
    gap: 0.125rem;
  }

  .spotlight-kicker {
    margin: 0;
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: var(--ui-text-label, 0.75rem);
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.3;
  }

  .spotlight-org {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    line-height: 1;
    text-transform: uppercase;
  }

  .spotlight-org span {
    color: var(--ui-muted, #a8b0be);
  }

  .spotlight-cycle {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 0.375rem;
  }

  .spotlight-cycle-btn {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 1px solid var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 0.28rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 70%, transparent);
    color: var(--ui-ink, #f3f1eb);
    cursor: pointer;
    outline: none;
  }

  .spotlight-cycle-btn:hover {
    border-color: var(--ui-accent);
    background: var(--ui-accent);
    color: var(--ui-accent-ink, #f7f9fc);
  }

  .spotlight-cycle-btn:focus-visible {
    outline: 2px solid var(--ui-accent);
    outline-offset: 2px;
  }

  .spotlight-cycle-pos {
    min-width: 4.2rem;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: center;
    text-transform: uppercase;
  }

  .spotlight-main {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(9.5rem, 12.75rem) minmax(0, 1fr);
    align-items: stretch;
    gap: 0.85rem;
    padding: 0.9rem 0.9rem 0.8rem;
  }

  .spotlight-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 14.5rem;
    overflow: hidden;
    border: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    border-bottom: 3px solid color-mix(in oklab, var(--ui-accent) 82%, #f3f1eb);
    border-radius: 0.35rem;
    background:
      linear-gradient(160deg, rgb(255 255 255 / 0.05) 0%, transparent 42%),
      radial-gradient(
        85% 70% at 50% 92%,
        color-mix(in oklab, var(--ui-accent) 42%, #1f2530) 0%,
        transparent 75%
      ),
      #10141c;
  }

  .spotlight-portrait[data-starter='true'] {
    border-bottom-color: var(--ui-select-bg, #ffda46);
  }

  .spotlight-watermark {
    position: absolute;
    top: 0.3rem;
    right: 0.15rem;
    left: 0;
    overflow: hidden;
    color: rgb(243 241 235 / 0.07);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(3.8rem, 7vw, 5.6rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 0.9;
    text-align: center;
    user-select: none;
  }

  .spotlight-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.035) 1px, transparent 1px);
    background-size: 1.6rem 1.6rem;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.85) 0%, transparent 80%);
    pointer-events: none;
  }

  .spotlight-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    width: 100%;
    height: 14rem;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 0.35rem;
  }

  .spotlight-cutout :global(.player-portrait) {
    width: 100%;
    height: 100%;
    max-height: 100%;
  }

  .spotlight-role {
    position: absolute;
    z-index: 2;
    bottom: 0.45rem;
    left: 0.45rem;
    padding: 0.16rem 0.42rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    border-radius: 0.16rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 82%, transparent);
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .spotlight-role[data-starter='true'] {
    border-color: var(--ui-select-bg, #ffda46);
    background: var(--ui-select-bg, #ffda46);
    color: var(--ui-select-fg, #13160b);
  }

  .spotlight-info {
    display: grid;
    min-width: 0;
    align-content: center;
    gap: 0.55rem;
  }

  .spotlight-heading {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .spotlight-name-block {
    min-width: 0;
  }

  .spotlight-first {
    margin: 0 0 0.12rem;
    color: var(--ui-accent-text, var(--ui-accent));
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(0.95rem, 1.4vw, 1.2rem);
    font-weight: 700;
    letter-spacing: 0.055em;
    line-height: 1;
    text-transform: uppercase;
  }

  .spotlight-surname {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(2.5rem, 5.4vw, 4.4rem);
    font-weight: 800;
    letter-spacing: -0.022em;
    line-height: 0.82;
    text-transform: uppercase;
    text-shadow: 0 10px 28px rgb(0 0 0 / 0.45);
  }

  .spotlight-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem;
    margin-top: 0.5rem;
  }

  .spotlight-vitals {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin: 0;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.6875rem;
    line-height: 1.4;
  }

  .spotlight-status {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .spotlight-status-cell {
    display: grid;
    min-width: 0;
    gap: 0.14rem;
    padding: 0.42rem 0.52rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 50%, transparent);
  }

  .spotlight-status-cell span {
    overflow: hidden;
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.625rem;
    font-weight: 600;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .spotlight-status-cell strong {
    overflow: hidden;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .spotlight-status-cell strong small {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-body, var(--font-sans));
    font-size: 0.625rem;
    font-weight: 600;
  }

  .spotlight-dot {
    display: inline-block;
    width: 0.42rem;
    height: 0.42rem;
    margin-right: 0.1rem;
    border-radius: 999px;
    vertical-align: middle;
  }

  .spotlight-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.75rem;
    color: var(--ui-muted, #a8b0be);
    font-size: 0.75rem;
  }

  .spotlight-meta :global(b) {
    color: var(--ui-ink, #f3f1eb);
    font-weight: 700;
  }

  .spotlight-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-top: 0.1rem;
  }

  .spotlight-detail {
    display: grid;
    align-content: start;
  }

  .spotlight-production {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    padding: 0.8rem 0.9rem 0.95rem;
    border-top: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    background:
      radial-gradient(
        75% 100% at 100% 0%,
        color-mix(in oklab, var(--ui-accent) 9%, transparent) 0%,
        transparent 62%
      ),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 42%, transparent);
  }

  .spotlight-detail-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.4rem 0.85rem;
  }

  .spotlight-detail-titles {
    display: grid;
    min-width: 0;
    gap: 0.125rem;
  }

  .spotlight-detail-titles h4 {
    margin: 0;
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .spotlight-detail-meta {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .spotlight-headline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .spotlight-feature {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.5rem 0.58rem 0.45rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-top: 2px solid color-mix(in oklab, var(--ui-accent) 78%, #ffffff);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        120% 140% at 0% 0%,
        color-mix(in oklab, var(--ui-accent) 16%, transparent) 0%,
        transparent 62%
      ),
      color-mix(in oklab, var(--ui-surface-well, #080a0e) 58%, transparent);
  }

  .spotlight-feature strong {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: clamp(1.55rem, 2.4vw, 2rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .spotlight-feature span {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .spotlight-secondary {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .spotlight-secondary > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.32rem 0.42rem;
    border: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
    border-radius: 0.26rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 40%, transparent);
  }

  .spotlight-secondary span {
    color: var(--ui-dim, #818a9a);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.07em;
  }

  .spotlight-secondary strong {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .spotlight-splits {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem 0.7rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--ui-line-soft, rgb(243 241 235 / 0.065));
  }

  .spotlight-split {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .spotlight-split-label {
    color: var(--ui-muted, #a8b0be);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .spotlight-split-track {
    display: block;
    height: 0.3rem;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 85%, black);
  }

  .spotlight-split-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    transition: width 300ms cubic-bezier(0.22, 1, 0.36, 1);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--ui-accent) 62%, #ffffff) 0%,
      var(--ui-accent) 100%
    );
  }

  .spotlight-split strong {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-mono, var(--font-mono));
    font-size: 0.65rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .spotlight-detail-empty {
    display: grid;
    gap: 0.18rem;
    padding: 0.75rem 0.85rem;
    border: 1px dashed var(--ui-line-strong, rgb(243 241 235 / 0.22));
    border-radius: 0.3rem;
    background: color-mix(in oklab, var(--ui-surface-well, #080a0e) 35%, transparent);
  }

  .spotlight-detail-empty strong {
    color: var(--ui-ink, #f3f1eb);
    font-family: var(--ui-font-display, var(--font-display));
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .spotlight-detail-empty span {
    color: var(--ui-muted, #a8b0be);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  @media (max-width: 639px) {
    .spotlight-main {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.65rem;
    }

    .spotlight-portrait {
      min-height: 11.5rem;
      max-height: 14rem;
    }

    .spotlight-cutout {
      height: 11.3rem;
    }

    .spotlight-status {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .spotlight-splits {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 440px) {
    .spotlight-surname {
      font-size: clamp(2.35rem, 13vw, 3.4rem);
    }

    .spotlight-secondary {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .spotlight-split-track i {
      transition: none;
    }
  }

  /* Shared desktop scale-up (>=1024px) — keeps the Hot Seat density. */
  @media (min-width: 1024px) {
    .spotlight-top {
      gap: 0.61rem 1.037rem;
      padding: 0.854rem 1.098rem;
    }
    .spotlight-cycle-btn {
      width: 2.79rem;
      height: 2.79rem;
    }
    .spotlight-cycle-pos {
      font-size: 0.8731rem;
    }
    .spotlight-main {
      gap: 1.037rem;
      padding: 1.098rem 1.098rem 0.976rem;
    }
    .spotlight-cutout {
      padding-bottom: 0.427rem;
    }
    .spotlight-role {
      padding: 0.1952rem 0.5124rem;
      font-size: 0.7937rem;
    }
    .spotlight-info {
      gap: 0.671rem;
    }
    .spotlight-heading {
      gap: 0.915rem;
    }
    .spotlight-vitals {
      font-size: 0.8731rem;
    }
    .spotlight-status {
      gap: 0.427rem;
    }
    .spotlight-status-cell {
      gap: 0.1708rem;
      padding: 0.5124rem 0.6344rem;
    }
    .spotlight-status-cell span {
      font-size: 0.7937rem;
    }
    .spotlight-status-cell strong {
      font-size: 1.344rem;
    }
    .spotlight-status-cell strong small {
      font-size: 0.7937rem;
    }
    .spotlight-meta {
      gap: 0.427rem 0.915rem;
      font-size: 0.915rem;
    }
    .spotlight-actions {
      gap: 0.549rem;
    }
    .spotlight-production {
      gap: 0.671rem;
      padding: 0.976rem 1.098rem 1.159rem;
    }
    .spotlight-detail-head {
      gap: 0.488rem 1.037rem;
    }
    .spotlight-detail-meta {
      font-size: 0.7937rem;
    }
    .spotlight-headline {
      gap: 0.549rem;
    }
    .spotlight-feature {
      gap: 0.1464rem;
      padding: 0.61rem 0.7076rem 0.549rem;
    }
    .spotlight-feature span {
      font-size: 0.7425rem;
    }
    .spotlight-secondary {
      gap: 0.427rem;
    }
    .spotlight-secondary > div {
      gap: 0.366rem;
      padding: 0.3904rem 0.5124rem;
    }
    .spotlight-secondary span {
      font-size: 0.66rem;
    }
    .spotlight-secondary strong {
      font-size: 1.2036rem;
    }
    .spotlight-splits {
      gap: 0.549rem 0.854rem;
      padding-top: 0.671rem;
    }
    .spotlight-split {
      gap: 0.427rem;
    }
    .spotlight-split-label {
      font-size: 0.7425rem;
    }
    .spotlight-split strong {
      font-size: 0.8255rem;
    }
    .spotlight-detail-empty {
      gap: 0.2196rem;
      padding: 0.915rem 1.037rem;
    }
    .spotlight-detail-empty strong {
      font-size: 1.2096rem;
    }
    .spotlight-detail-empty span {
      font-size: 0.9144rem;
    }

    /* Wide-panel hero scale-up: the spotlight column can be 2-3x the
       roster list width, so the portrait and name grow into it. */
    .spotlight-main {
      grid-template-columns: minmax(13rem, 16.5rem) minmax(0, 1fr);
    }
    .spotlight-cutout {
      height: 18rem;
    }
    .spotlight-watermark {
      font-size: clamp(4.6rem, 6.5vw, 7.2rem);
    }
    .spotlight-first {
      font-size: clamp(1.15rem, 1.6vw, 1.45rem);
    }
    .spotlight-surname {
      font-size: clamp(3.05rem, 4.4vw, 5.3rem);
    }
    .spotlight-feature strong {
      font-size: clamp(1.8rem, 2.6vw, 2.4rem);
    }

    /* Detail panels side by side on wide screens; a third panel (footer)
       spans the full width underneath. */
    .spotlight-detail--split {
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
      border-top: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    }
    .spotlight-detail--split > * {
      min-width: 0;
      border-top: none;
    }
    .spotlight-detail--split > :nth-child(2) {
      border-left: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
    }
    .spotlight-detail--split:has(> :nth-child(3)) > :nth-child(3) {
      grid-column: 1 / -1;
      border-top: 1px solid var(--ui-line, rgb(243 241 235 / 0.11));
      border-left: none;
    }
  }
</style>
