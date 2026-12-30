<script lang="ts">
  import type { HotSeatPlayer } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight, ChevronLeft, ChevronRight, IdCard } from '@lucide/svelte';
  import { formatHeightLabel } from '#lib/components/basketball/player-hero.ts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatOverallRing from './HotSeatOverallRing.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { PlayerPerGame } from './hot-seat-league.ts';
  import { playerProfileProductionOf, playerProfileTagsOf } from './hot-seat-player-profile.ts';
  import { playerNameParts, rosterSlotLabelOf } from './hot-seat-roster-presenter.js';

  let {
    player,
    teamAbbreviation,
    starter,
    projectedMinutes,
    injured,
    injuryGamesRemaining,
    injurySeverity = null,
    developmentFocus = false,
    patienceValue,
    salaryLabel,
    perGame,
    positionLabel,
    cycleLabel,
    canShop,
    shopLockReason = null,
    onCycle,
    onOpenProfile,
    onShop,
  }: {
    player: HotSeatPlayer;
    teamAbbreviation: string;
    starter: boolean;
    projectedMinutes: number;
    injured: boolean;
    injuryGamesRemaining: number;
    injurySeverity?: 'day-to-day' | 'short-term' | 'long-term' | 'season-ending' | null;
    developmentFocus?: boolean;
    patienceValue: number | null;
    salaryLabel: string;
    perGame: PlayerPerGame | null;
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
  const tags = $derived(playerProfileTagsOf(player));
  const production = $derived(playerProfileProductionOf(perGame));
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

  {#key player.playerId}
    <div class="hs-spotlight-main hs-enter-fast">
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
                <Badge tone="negative">
                  {injurySeverity === 'season-ending'
                    ? 'Season-ending'
                    : `Out ${injuryGamesRemaining}G`}
                </Badge>
              {/if}
              {#if rosterSlotLabelOf(player) === 'Two-Way'}
                <Badge tone="accent">Two-Way</Badge>
              {:else if rosterSlotLabelOf(player) === '10-Day'}
                <Badge tone="accent">
                  10-Day{#if player.tenDayExpiresAtSlot != null}
                    · expires after G{player.tenDayExpiresAtSlot}{/if}
                </Badge>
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
          <span><b>{player.trajectory}</b> trajectory</span>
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
  {/key}

  {#key player.playerId}
    <div class="hs-spotlight-production hs-enter-fast" aria-label="Season production">
      <div class="hs-production-head">
        <div class="grid min-w-0 gap-0.5">
          <p class="hs-kicker">Season production</p>
          <h4 class="m-0 font-display text-[1.2rem] leading-none font-extrabold uppercase">
            Per-game output
          </h4>
        </div>
        <span class="hs-production-meta">
          {#if production !== null}
            {production.gamesPlayed} GP · {production.starts} GS
          {:else}
            No games played
          {/if}
        </span>
      </div>

      {#if production !== null}
        <div class="hs-prod-headline">
          {#each production.headline as stat (stat.key)}
            <div class="hs-prod-feature" title={stat.name}>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </div>
          {/each}
        </div>

        <div class="hs-prod-secondary">
          {#each production.secondary as stat (stat.key)}
            <div title={stat.name}>
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          {/each}
        </div>

        <div class="hs-prod-shooting" aria-label="Shooting splits">
          {#each production.shooting as split (split.key)}
            <div class="hs-prod-split">
              <span class="hs-prod-split-label">{split.label}</span>
              <span
                class="hs-prod-split-track"
                role="img"
                aria-label={`${split.name} ${split.value}`}
              >
                <i style:width={`${split.barWidth}%`}></i>
              </span>
              <strong>{split.value}</strong>
            </div>
          {/each}
        </div>
      {:else}
        <div class="hs-prod-empty">
          <strong>No games played yet</strong>
          <span>
            Season averages appear after tip-off. Projected for {projectedMinutes} minutes per game.
          </span>
        </div>
      {/if}
    </div>
  {/key}
</section>

<style>
  .hs-spotlight {
    display: grid;
    min-width: 0;
    height: 100%;
    grid-template-rows: auto auto 1fr;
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
    grid-template-columns: minmax(9.5rem, 12.75rem) minmax(0, 1fr);
    align-items: stretch;
    gap: 0.85rem;
    padding: 0.9rem 0.9rem 0.8rem;
  }

  .hs-spotlight-portrait {
    position: relative;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 14.5rem;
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
    height: 14rem;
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
    align-content: center;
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
    font-size: clamp(2.5rem, 5.4vw, 4.4rem);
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

  .hs-spotlight-production {
    display: grid;
    align-content: start;
    gap: 0.55rem;
    padding: 0.8rem 0.9rem 0.95rem;
    border-top: 1px solid var(--hs-line);
    background:
      radial-gradient(
        75% 100% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 9%, transparent) 0%,
        transparent 62%
      ),
      rgb(8 10 14 / 0.42);
  }

  .hs-production-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.4rem 0.85rem;
  }

  .hs-production-meta {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hs-prod-headline {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem;
  }

  .hs-prod-feature {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.5rem 0.58rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 78%, #ffffff);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        120% 140% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%,
        transparent 62%
      ),
      rgb(8 10 14 / 0.58);
  }

  .hs-prod-feature strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(1.55rem, 2.4vw, 2rem);
    font-weight: 800;
    letter-spacing: -0.015em;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  .hs-prod-feature span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }

  .hs-prod-secondary {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .hs-prod-secondary > div {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.32rem 0.42rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.26rem;
    background: rgb(8 10 14 / 0.4);
  }

  .hs-prod-secondary span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.07em;
  }

  .hs-prod-secondary strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-prod-shooting {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.45rem 0.7rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-prod-split {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-prod-split-label {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .hs-prod-split-track {
    display: block;
    height: 0.3rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(6 8 12 / 0.85);
  }

  .hs-prod-split-track i {
    display: block;
    height: 100%;
    border-radius: inherit;
    transition: width 300ms cubic-bezier(0.22, 1, 0.36, 1);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--hs-rim) 62%, #ffffff) 0%,
      var(--hs-rim) 100%
    );
  }

  .hs-prod-split strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-prod-empty {
    display: grid;
    gap: 0.18rem;
    padding: 0.75rem 0.85rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.35);
  }

  .hs-prod-empty strong {
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }

  .hs-prod-empty span {
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.4;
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

    .hs-prod-shooting {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 440px) {
    .hs-spotlight-surname {
      font-size: clamp(2.35rem, 13vw, 3.4rem);
    }

    .hs-prod-secondary {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-spotlight-top {
      gap: 0.61rem 1.037rem;
      padding: 0.854rem 1.098rem;
    }
    .hs-cycle-btn {
      width: 2.79rem;
      height: 2.79rem;
    }
    .hs-cycle-pos {
      font-size: 0.8731rem;
    }
    .hs-spotlight-main {
      gap: 1.037rem;
      padding: 1.098rem 1.098rem 0.976rem;
    }
    .hs-spotlight-cutout {
      padding-bottom: 0.427rem;
    }
    .hs-spotlight-role {
      padding: 0.1952rem 0.5124rem;
      font-size: 0.7937rem;
    }
    .hs-spotlight-info {
      gap: 0.671rem;
    }
    .hs-spotlight-heading {
      gap: 0.915rem;
    }
    .hs-spotlight-vitals {
      font-size: 0.8731rem;
    }
    .hs-spotlight-status {
      gap: 0.427rem;
    }
    .hs-status-cell {
      gap: 0.1708rem;
      padding: 0.5124rem 0.6344rem;
    }
    .hs-status-cell span {
      font-size: 0.7937rem;
    }
    .hs-status-cell strong {
      font-size: 1.344rem;
    }
    .hs-status-cell strong small {
      font-size: 0.7937rem;
    }
    .hs-spotlight-meta {
      gap: 0.427rem 0.915rem;
      font-size: 0.915rem;
    }
    .hs-spotlight-actions {
      gap: 0.549rem;
    }
    .hs-spotlight-production {
      gap: 0.671rem;
      padding: 0.976rem 1.098rem 1.159rem;
    }
    .hs-production-head {
      gap: 0.488rem 1.037rem;
    }
    .hs-production-meta {
      font-size: 0.7937rem;
    }
    .hs-prod-headline {
      gap: 0.549rem;
    }
    .hs-prod-feature {
      gap: 0.1464rem;
      padding: 0.61rem 0.7076rem 0.549rem;
    }
    .hs-prod-feature span {
      font-size: 0.7425rem;
    }
    .hs-prod-secondary {
      gap: 0.427rem;
    }
    .hs-prod-secondary > div {
      gap: 0.366rem;
      padding: 0.3904rem 0.5124rem;
    }
    .hs-prod-secondary span {
      font-size: 0.66rem;
    }
    .hs-prod-secondary strong {
      font-size: 1.2036rem;
    }
    .hs-prod-shooting {
      gap: 0.549rem 0.854rem;
      padding-top: 0.671rem;
    }
    .hs-prod-split {
      gap: 0.427rem;
    }
    .hs-prod-split-label {
      font-size: 0.7425rem;
    }
    .hs-prod-split strong {
      font-size: 0.8255rem;
    }
    .hs-prod-empty {
      gap: 0.2196rem;
      padding: 0.915rem 1.037rem;
    }
    .hs-prod-empty strong {
      font-size: 1.2096rem;
    }
    .hs-prod-empty span {
      font-size: 0.9144rem;
    }
  }
</style>
