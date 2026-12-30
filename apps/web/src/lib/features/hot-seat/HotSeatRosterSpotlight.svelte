<script lang="ts">
  import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronLeft, ChevronRight, IdCard } from '@lucide/svelte';
  import { formatHeightLabel } from '#lib/components/basketball/player-hero.ts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import { playerProfileTagsOf } from './hot-seat-player-profile.ts';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import {
    attributeComparisons,
    playerNameParts,
    ROSTER_ATTRIBUTE_BASELINE_LABEL,
  } from './hot-seat-roster-presenter.js';

  let {
    player,
    roster,
    teamAbbreviation,
    starter,
    projectedMinutes,
    injured,
    injuryGamesRemaining,
    developmentFocus = false,
    patienceValue,
    salaryLabel,
    statsShort,
    positionLabel,
    cycleLabel,
    canShop,
    shopLockReason = null,
    onCycle,
    onOpenProfile,
    onShop,
  }: {
    player: HotSeatPlayer;
    roster: readonly HotSeatPlayer[];
    teamAbbreviation: string;
    starter: boolean;
    projectedMinutes: number;
    injured: boolean;
    injuryGamesRemaining: number;
    developmentFocus?: boolean;
    patienceValue: number | null;
    salaryLabel: string;
    statsShort: string;
    positionLabel: string;
    cycleLabel: string;
    canShop: boolean;
    shopLockReason?: string | null;
    onCycle: (delta: number) => void;
    onOpenProfile: () => void;
    onShop: () => void;
  } = $props();

  const overall = $derived(
    Math.max(0, Math.min(100, Math.round(player.summaryRatings.overallRating))),
  );
  const name = $derived(playerNameParts(player.displayName));
  const attributes = $derived(attributeComparisons(player, roster));
  const tags = $derived(playerProfileTagsOf(player));
  const patienceTone = $derived(
    patienceValue === null
      ? 'neutral'
      : patienceValue >= 65
        ? 'positive'
        : patienceValue >= 45
          ? 'accent'
          : 'negative',
  );
  const patienceColor = $derived(
    patienceValue === null
      ? 'var(--hs-muted)'
      : patienceValue >= 65
        ? 'var(--hs-good)'
        : patienceValue >= 45
          ? 'var(--hs-warn)'
          : 'var(--hs-bad)',
  );

  function handleKeydown(event: KeyboardEvent): void {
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
  class="hs-spotlight hs-glass hs-glass-rim"
  aria-label={`Selected player: ${player.displayName}`}
>
  <p class="sr-only" aria-live="polite">{player.displayName} selected</p>

  <div class="hs-spotlight-top">
    <div class="grid min-w-0 gap-0.5">
      <p class="hs-kicker text-[var(--hs-rim-text)]">Roster viewer</p>
      <p
        class="m-0 font-display text-[1.05rem] leading-none font-extrabold tracking-[0.02em] text-[var(--hs-ink)] uppercase"
      >
        {teamAbbreviation} <span class="text-[var(--hs-muted)]">·</span>
        {positionLabel}
      </p>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-1.5">
      <button
        type="button"
        class="hs-cycle-btn"
        aria-label="Previous player"
        onclick={() => onCycle(-1)}
      >
        <ChevronLeft size={17} aria-hidden="true" />
      </button>
      <span class="hs-cycle-pos" aria-hidden="true">{cycleLabel}</span>
      <button
        type="button"
        class="hs-cycle-btn"
        aria-label="Next player"
        onclick={() => onCycle(1)}
      >
        <ChevronRight size={17} aria-hidden="true" />
      </button>
    </div>
  </div>

  <div class="hs-spotlight-main">
    <div class="hs-spotlight-portrait" data-starter={starter ? 'true' : undefined}>
      <span class="hs-spotlight-watermark" aria-hidden="true">{teamAbbreviation}</span>
      <span class="hs-spotlight-grid" aria-hidden="true"></span>
      <span class="hs-spotlight-cutout">
        <HotSeatPortrait
          playerId={player.playerId}
          displayName={player.displayName}
          variant="cutout"
          frame="hero"
          eager
        />
      </span>
      <span class="hs-spotlight-role" data-starter={starter ? 'true' : undefined}>
        {starter ? 'Starter' : 'Reserve'}
      </span>
    </div>

    <div class="hs-spotlight-info">
      <div class="hs-spotlight-heading">
        <div class="min-w-0">
          {#if name.firstName !== ''}
            <p class="hs-spotlight-first">{name.firstName}</p>
          {/if}
          <h3 class="hs-spotlight-surname">{name.lastName}</h3>
          <div class="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone="neutral">{formatPositions(player.positions.playable)}</Badge>
            {#if injured}
              <Badge tone="negative">Out {injuryGamesRemaining}G</Badge>
            {/if}
            {#if developmentFocus}
              <Badge tone="accent">Dev focus</Badge>
            {/if}
            {#each tags as tag (tag.label)}
              <Badge tone="neutral">{tag.label}</Badge>
            {/each}
          </div>
        </div>

        <HotSeatOverallRing {overall} size="lg" />
      </div>

      <p class="hs-spotlight-vitals">
        <span>{player.age} yrs</span>
        {#if player.heightInches !== null}
          <span>· {formatHeightLabel(player.heightInches)}</span>
        {/if}
        {#if player.weightLbs !== null}
          <span>· {player.weightLbs} lbs</span>
        {/if}
        <span>· Pot {Math.round(player.potentialOverall)}</span>
      </p>

      <div class="hs-spotlight-status">
        <div class="hs-status-cell">
          <span>Planned role</span>
          <strong>{starter ? 'Starter' : 'Reserve'}</strong>
        </div>
        <div class="hs-status-cell">
          <span>Projected</span>
          <strong>{projectedMinutes}<small> MIN</small></strong>
        </div>
        <div class="hs-status-cell">
          <span>Salary</span>
          <strong>{salaryLabel}</strong>
        </div>
        <div class="hs-status-cell">
          <span>Patience</span>
          <strong>
            <i class="hs-mood-dot mr-1.5" style:background={patienceColor} aria-hidden="true"></i>
            {patienceValue ?? player.starPatience}
          </strong>
        </div>
      </div>

      <div class="hs-spotlight-meta">
        <span><b>{player.contract.yearsRemaining}</b> yr left</span>
        <span><b>{statsShort}</b> this season</span>
        <Badge tone={patienceTone}>
          {patienceValue === null ? 'No patience read' : `Patience ${patienceValue}`}
        </Badge>
      </div>

      <div class="hs-spotlight-actions">
        <Button tone="secondary" size="sm" onclick={onOpenProfile}>
          <IdCard size={14} aria-hidden="true" /> Full profile
        </Button>
        <Button
          tone="ghost"
          size="sm"
          disabled={!canShop}
          title={shopLockReason ?? `Shop ${player.displayName} in Trade Room`}
          aria-label={canShop
            ? `Shop ${player.displayName} in Trade Room`
            : `Shop ${player.displayName} disabled: ${shopLockReason ?? 'shopping unavailable'}`}
          onclick={onShop}
        >
          <ArrowLeftRight size={14} aria-hidden="true" /> Shop player
        </Button>
      </div>
    </div>
  </div>

  <div class="hs-spotlight-attrs" aria-label="Attribute comparison">
    <div class="hs-attrs-head">
      <div class="grid min-w-0 gap-0.5">
        <p class="hs-kicker">Attribute profile</p>
        <h4 class="m-0 font-display text-[1.25rem] leading-none font-extrabold uppercase">
          Real ratings vs {ROSTER_ATTRIBUTE_BASELINE_LABEL}
        </h4>
      </div>
      <div class="hs-attrs-legend" aria-hidden="true">
        <span><i class="hs-legend-fill"></i>Player</span>
        <span><i class="hs-legend-base"></i>{ROSTER_ATTRIBUTE_BASELINE_LABEL}</span>
      </div>
    </div>

    <table class="hs-attr-table">
      <thead>
        <tr>
          <th scope="col">Attribute</th>
          <th scope="col" class="num">Rating</th>
          <th scope="col" class="num">{ROSTER_ATTRIBUTE_BASELINE_LABEL}</th>
          <th scope="col">Comparison</th>
        </tr>
      </thead>
      <tbody>
        {#each attributes as row (row.key)}
          <tr>
            <th scope="row">{row.label}</th>
            <td class="num hs-attr-value">{row.value}</td>
            <td class="num hs-attr-baseline">{row.baseline}</td>
            <td class="hs-attr-bar-cell">
              <div
                class="hs-attr-bars"
                role="img"
                aria-label={`${row.label}: player ${row.value}, ${ROSTER_ATTRIBUTE_BASELINE_LABEL} ${row.baseline}, ${row.delta >= 0 ? 'plus' : 'minus'} ${Math.abs(row.delta)}`}
              >
                <span class="hs-attr-bar hs-attr-bar-player">
                  <i style={`width:${row.value}%`}></i>
                </span>
                <span class="hs-attr-bar hs-attr-bar-base">
                  <i style={`width:${row.baseline}%`}></i>
                </span>
              </div>
              <span class="hs-attr-delta" data-sign={row.delta >= 0 ? 'up' : 'down'}>
                {row.delta > 0 ? '+' : ''}{row.delta}
              </span>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  .hs-spotlight {
    display: grid;
    min-width: 0;
    overflow: hidden;
    background:
      radial-gradient(
        115% 78% at 8% 12%,
        color-mix(in oklab, var(--hs-rim) 24%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        90% 70% at 96% 0%,
        color-mix(in oklab, var(--hs-rim-2) 13%, transparent) 0%,
        transparent 58%
      ),
      linear-gradient(180deg, #161b24 0%, #101319 100%);
  }

  .hs-spotlight-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.85rem;
    padding: 0.7rem 0.9rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-cycle-btn {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.28rem;
    background: rgb(9 11 15 / 0.7);
    color: var(--hs-ink);
    cursor: pointer;
    outline: none;
  }

  .hs-cycle-btn:hover {
    border-color: var(--hs-rim);
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
  }

  .hs-cycle-btn:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-cycle-pos {
    min-width: 4.2rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: center;
    text-transform: uppercase;
  }

  .hs-spotlight-main {
    display: grid;
    min-width: 0;
    grid-template-columns: minmax(9.5rem, 13.5rem) minmax(0, 1fr);
    align-items: stretch;
    gap: 0.75rem;
    padding: 0.9rem 0.9rem 0.7rem;
  }

  .hs-spotlight-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 15.5rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-bottom: 3px solid color-mix(in oklab, var(--hs-rim) 82%, #f3f1eb);
    border-radius: 0.35rem;
    background:
      linear-gradient(160deg, rgb(255 255 255 / 0.05) 0%, transparent 42%),
      radial-gradient(
        85% 70% at 50% 92%,
        color-mix(in oklab, var(--hs-rim) 42%, #1f2530) 0%,
        transparent 75%
      ),
      #10141c;
  }

  .hs-spotlight-portrait[data-starter='true'] {
    border-bottom-color: #ffda46;
  }

  .hs-spotlight-watermark {
    position: absolute;
    top: 0.3rem;
    right: 0.15rem;
    left: 0;
    overflow: hidden;
    color: rgb(243 241 235 / 0.07);
    font-family: var(--hs-font-display);
    font-size: clamp(3.8rem, 7vw, 5.6rem);
    font-weight: 800;
    letter-spacing: -0.03em;
    line-height: 0.9;
    text-align: center;
    user-select: none;
  }

  .hs-spotlight-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgb(243 241 235 / 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgb(243 241 235 / 0.035) 1px, transparent 1px);
    background-size: 1.6rem 1.6rem;
    mask-image: linear-gradient(180deg, rgb(0 0 0 / 0.85) 0%, transparent 80%);
    pointer-events: none;
  }

  .hs-spotlight-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    width: 100%;
    height: 15rem;
    align-items: flex-end;
    justify-content: center;
    padding-bottom: 0.35rem;
  }

  .hs-spotlight-cutout :global(.hs-portrait) {
    width: 100%;
    height: 100%;
    max-height: 100%;
  }

  .hs-spotlight-role {
    position: absolute;
    z-index: 2;
    bottom: 0.45rem;
    left: 0.45rem;
    padding: 0.16rem 0.42rem;
    border: 1px solid rgb(243 241 235 / 0.22);
    border-radius: 0.16rem;
    background: rgb(9 11 15 / 0.82);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    line-height: 1.15;
    text-transform: uppercase;
  }

  .hs-spotlight-role[data-starter='true'] {
    border-color: #ffda46;
    background: #ffda46;
    color: #13160b;
  }

  .hs-spotlight-info {
    display: grid;
    min-width: 0;
    align-content: start;
    gap: 0.55rem;
  }

  .hs-spotlight-heading {
    display: flex;
    min-width: 0;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hs-spotlight-first {
    margin: 0 0 0.12rem;
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: clamp(0.95rem, 1.4vw, 1.2rem);
    font-weight: 700;
    letter-spacing: 0.055em;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-spotlight-surname {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2.7rem, 6vw, 5rem);
    font-weight: 800;
    letter-spacing: -0.022em;
    line-height: 0.82;
    text-transform: uppercase;
    text-shadow: 0 10px 28px rgb(0 0 0 / 0.45);
  }

  .hs-spotlight-vitals {
    margin: 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6875rem;
    line-height: 1.4;
  }

  .hs-spotlight-status {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .hs-status-cell {
    display: grid;
    min-width: 0;
    gap: 0.14rem;
    padding: 0.42rem 0.52rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.26rem;
    background: rgb(8 10 14 / 0.5);
  }

  .hs-status-cell span {
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-status-cell strong {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.05;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .hs-status-cell strong small {
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-spotlight-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.75rem;
    color: var(--hs-muted);
    font-size: 0.75rem;
  }

  .hs-spotlight-meta b {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-spotlight-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    margin-top: 0.1rem;
  }

  .hs-spotlight-attrs {
    display: grid;
    gap: 0.5rem;
    padding: 0.8rem 0.9rem 0.95rem;
    border-top: 1px solid var(--hs-line);
    background: rgb(8 10 14 / 0.42);
  }

  .hs-attrs-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.4rem 0.85rem;
  }

  .hs-attrs-legend {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.7rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-attrs-legend span {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
  }

  .hs-legend-fill,
  .hs-legend-base {
    display: inline-block;
    width: 1.1rem;
    height: 0.32rem;
    border-radius: 999px;
  }

  .hs-legend-fill {
    background: var(--hs-rim);
  }

  .hs-legend-base {
    background: rgb(243 241 235 / 0.42);
  }

  .hs-attr-table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
    font-size: 0.75rem;
  }

  .hs-attr-table th,
  .hs-attr-table td {
    padding: 0.38rem 0.45rem;
    border-bottom: 1px solid rgb(243 241 235 / 0.07);
    text-align: left;
    vertical-align: middle;
  }

  .hs-attr-table thead th {
    border-bottom: 1px solid var(--hs-line);
    background: rgb(10 12 17 / 0.65);
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
  }

  .hs-attr-table tbody tr:last-child th,
  .hs-attr-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .hs-attr-table tbody th {
    overflow: hidden;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-attr-table thead th:first-child {
    width: 32%;
  }

  .hs-attr-table thead th:nth-child(2) {
    width: 3.5rem;
  }

  .hs-attr-table thead th:nth-child(3) {
    width: 4.75rem;
  }

  .hs-attr-table .num {
    text-align: right;
    font-family: var(--hs-font-mono);
    font-variant-numeric: tabular-nums;
  }

  .hs-attr-value {
    color: var(--hs-ink);
    font-weight: 800;
  }

  .hs-attr-baseline {
    color: var(--hs-muted);
    font-weight: 600;
  }

  .hs-attr-bar-cell {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }

  .hs-attr-bars {
    display: grid;
    flex: 1;
    gap: 0.2rem;
    min-width: 0;
  }

  .hs-attr-bar {
    display: block;
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }

  .hs-attr-bar i {
    display: block;
    height: 100%;
    border-radius: 999px;
  }

  .hs-attr-bar-player i {
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 72%, #ffffff) 0%,
      var(--hs-rim) 100%
    );
  }

  .hs-attr-bar-base i {
    background: rgb(243 241 235 / 0.4);
  }

  .hs-attr-delta {
    width: 1.9rem;
    flex: none;
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 800;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .hs-attr-delta[data-sign='up'] {
    color: var(--hs-good);
  }

  .hs-attr-delta[data-sign='down'] {
    color: var(--hs-bad);
  }

  @media (max-width: 639px) {
    .hs-spotlight-main {
      grid-template-columns: minmax(0, 1fr);
      gap: 0.65rem;
    }

    .hs-spotlight-portrait {
      min-height: 11.5rem;
      max-height: 14rem;
    }

    .hs-spotlight-cutout {
      height: 11.3rem;
    }

    .hs-spotlight-status {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-attr-table thead {
      display: none;
    }

    .hs-attr-table,
    .hs-attr-table tbody,
    .hs-attr-table tr {
      display: block;
      width: 100%;
    }

    .hs-attr-table tr {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      grid-template-areas:
        'label value baseline'
        'bar bar bar';
      align-items: center;
      gap: 0.2rem 0.5rem;
      padding: 0.35rem 0;
      border-bottom: 1px solid rgb(243 241 235 / 0.07);
    }

    .hs-attr-table tr:last-child {
      border-bottom: 0;
    }

    .hs-attr-table tbody th,
    .hs-attr-table tbody td {
      padding: 0;
      border: 0;
    }

    .hs-attr-table tbody th {
      grid-area: label;
    }

    .hs-attr-value {
      grid-area: value;
    }

    .hs-attr-baseline {
      grid-area: baseline;
    }

    .hs-attr-baseline::before {
      content: 'avg ';
      color: var(--hs-dim);
      font-size: 0.5625rem;
      font-weight: 600;
    }

    .hs-attr-bar-cell {
      grid-area: bar;
    }
  }

  @media (max-width: 440px) {
    .hs-spotlight-surname {
      font-size: clamp(2.35rem, 13vw, 3.4rem);
    }
  }
</style>
