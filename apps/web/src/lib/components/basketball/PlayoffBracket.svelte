<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Trophy } from '@lucide/svelte';
  import {
    CAP_RUSH_CONFERENCE_ROUND_NAMES,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import {
    bracketSeriesWins,
    bracketSeriesWinner,
    defaultBracketPlacement,
    type BracketPlacement,
    type BracketSeries,
    type BracketTeamIdentity,
  } from './playoff-bracket.js';

  type TeamLogoSize = 'row' | 'champion';
  type MobileBracketView = 'west' | 'finals' | 'east';
  type ConferenceSide = 'west' | 'east';
  type BracketFlow = 'west' | 'east' | 'center';

  const conferenceRounds = [
    { round: 3, span: 4, delay: 660, stagger: 0 },
    { round: 2, span: 2, delay: 440, stagger: 70 },
    { round: 1, span: 1, delay: 80, stagger: 65 },
  ] as const;
  const MERGE_RAIL_OUTER_LEFT = 'M 0 25 H 50 V 75 H 0 M 50 50 H 100';
  const MERGE_RAIL_OUTER_RIGHT = 'M 100 25 H 50 V 75 H 100 M 50 50 H 0';
  const STRAIGHT_RAIL = 'M 0 50 H 100';

  let {
    series,
    teamNameOf,
    teamSeedOf,
    teamIdentityOf,
    manifest = null,
    userTeamId = null,
    ariaLabel = 'Playoff bracket',
    eyebrow = null,
    title = 'Bracket',
    onTeamSelect,
    onSeriesSelect,
    selectedSeriesId = null,
    placementOf = null,
    neededWinsOf = null,
    championTeamId = undefined,
    teamStyleOf = null,
    teamLogo = null,
    hideHeading = false,
  }: {
    series: readonly BracketSeries[];
    teamNameOf: (teamId: string) => string;
    teamSeedOf: (teamId: string) => number;
    teamIdentityOf: (teamId: string) => BracketTeamIdentity | null;
    manifest?: HoopRushManifest | null;
    userTeamId?: string | null;
    ariaLabel?: string;
    eyebrow?: string | null;
    title?: string;
    onTeamSelect?: (teamId: string) => void;
    onSeriesSelect?: (series: BracketSeries) => void;
    selectedSeriesId?: string | null;
    /** Explicit conference/order per series. Defaults to the Cap Rush slot scheme. */
    placementOf?: ((series: BracketSeries) => BracketPlacement | null) | null;
    /** Wins needed to close a series (e.g. a historical best-of-five first round). Defaults to four. */
    neededWinsOf?: ((series: BracketSeries) => number) | null;
    /** Explicit champion. Defaults to the Finals winner derived from `series`. */
    championTeamId?: string | null;
    /** Inline style (team color variables) applied to each team row. */
    teamStyleOf?: ((teamId: string) => string | null) | null;
    /** Custom team logo renderer; overrides the manifest logo. */
    teamLogo?: Snippet<[{ teamId: string; size: TeamLogoSize }]> | null;
    hideHeading?: boolean;
  } = $props();

  const roundNames = CAP_RUSH_CONFERENCE_ROUND_NAMES;
  const latestRound = $derived(
    series.length === 0 ? 1 : Math.max(...series.map((entry) => entry.round)),
  );
  const finalsSeries = $derived(
    series.find((entry) => entry.round === 4 && placement(entry)?.conference === 'finals') ??
      series.find((entry) => entry.round === 4 && entry.seriesSlot === 0),
  );
  const championId = $derived(
    championTeamId !== undefined
      ? championTeamId
      : finalsSeries === undefined
        ? null
        : winnerOf(finalsSeries),
  );
  const championSeriesLine = $derived.by(() => {
    if (championId === null || finalsSeries === undefined) return null;
    const highWins = winsOf(finalsSeries, finalsSeries.highTeamId);
    const lowWins = winsOf(finalsSeries, finalsSeries.lowTeamId);
    return `Win series ${String(Math.max(highWins, lowWins))}–${String(Math.min(highWins, lowWins))}`;
  });

  function winsOf(entry: BracketSeries, teamId: string): number {
    return bracketSeriesWins(entry, teamId);
  }

  function winnerOf(entry: BracketSeries): string | null {
    return bracketSeriesWinner(entry, neededWinsOf ?? undefined);
  }

  function shortNameOf(teamId: string): string {
    return teamIdentityOf(teamId)?.abbreviation ?? teamNameOf(teamId);
  }

  function finalsNameOf(teamId: string): string {
    return teamNameOf(teamId).split(' ').at(-1) ?? teamNameOf(teamId);
  }

  function placement(entry: BracketSeries): BracketPlacement | null {
    return placementOf === null ? defaultBracketPlacement(entry) : placementOf(entry);
  }

  function slotSeries(
    round: 1 | 2 | 3,
    side: ConferenceSide,
    order: number,
  ): BracketSeries | undefined {
    return series.find((entry) => {
      if (entry.round !== round) return false;
      const slot = placement(entry);
      return slot?.conference === side && slot.order === order;
    });
  }

  function hasUser(entry: BracketSeries): boolean {
    return (
      userTeamId !== null && (entry.highTeamId === userTeamId || entry.lowTeamId === userTeamId)
    );
  }

  function roundLabel(entry: BracketSeries): string {
    return `${roundNames[entry.round - 1] ?? 'Round'} ${String(teamSeedOf(entry.highTeamId))} vs ${String(teamSeedOf(entry.lowTeamId))}`;
  }

  function roundColumnLabel(round: number, side: 'west' | 'east'): string {
    if (round === 1) return side === 'west' ? 'West R1' : 'East R1';
    if (round === 2) return 'Semis';
    return side === 'west' ? 'West finals' : 'East finals';
  }

  function mobileRoundLabel(round: number, side: 'west' | 'east'): string {
    if (round === 3) {
      return side === 'west' ? 'Western Conference Finals' : 'Eastern Conference Finals';
    }
    if (round === 2) return 'Conference Semifinals';
    return 'First Round';
  }

  function slotStyle(column: number, rowStart: number, rowSpan: number, delay: number): string {
    return `grid-column:${String(column)};grid-row:${String(rowStart)} / span ${String(rowSpan)};--br-delay:${String(delay)}ms`;
  }

  const userConference = $derived.by((): 'west' | 'east' | null => {
    if (userTeamId === null) return null;
    for (const entry of series) {
      if (entry.round === 4) continue;
      if (entry.highTeamId !== userTeamId && entry.lowTeamId !== userTeamId) continue;
      const conference = placement(entry)?.conference;
      if (conference === 'west' || conference === 'east') return conference;
    }
    return null;
  });
  let chosenMobileView = $state<MobileBracketView | null>(null);
  const mobileView = $derived<MobileBracketView>(
    chosenMobileView ?? userConference ?? (latestRound === 4 ? 'finals' : 'west'),
  );
</script>

<section class="bracket ui-panel" aria-label={ariaLabel} data-mobile-view={mobileView}>
  <div class="bracket-lights" aria-hidden="true"></div>

  {#if !hideHeading}
    <SectionHeading class="bracket-heading" {eyebrow} {title} size="md" />
  {/if}

  <div class="mobile-toolbar">
    <SegmentedControl
      class="w-full"
      label="Bracket view"
      value={mobileView}
      onchange={(view) => (chosenMobileView = view)}
      options={[
        { value: 'west', label: 'West' },
        { value: 'finals', label: 'Finals' },
        { value: 'east', label: 'East' },
      ]}
    />
  </div>

  <div class="bracket-board">
    {#each [0, 1] as pair (pair)}
      {@render rail(2, 2 + pair * 2, 2, 300 + pair * 70, MERGE_RAIL_OUTER_LEFT)}
    {/each}
    {@render rail(4, 2, 4, 570, MERGE_RAIL_OUTER_LEFT)}
    {@render rail(6, 2, 4, 750, STRAIGHT_RAIL)}
    {@render rail(8, 2, 4, 750, STRAIGHT_RAIL)}
    {@render rail(10, 2, 4, 570, MERGE_RAIL_OUTER_RIGHT)}
    {#each [0, 1] as pair (pair)}
      {@render rail(12, 2 + pair * 2, 2, 300 + pair * 70, MERGE_RAIL_OUTER_RIGHT)}
    {/each}

    {@render conference('west')}
    <div class="mobile-round mobile-round--finals" data-conference="finals" data-round="4">
      <div class="bracket-brand-cell" style="grid-column:7;grid-row:1">
        {@render brandLockup()}
      </div>
      <div
        class="series-cell finals-cell"
        data-flow="center"
        data-conference="finals"
        data-round="4"
        style={slotStyle(7, 2, 4, 840)}
      >
        {#if finalsSeries !== undefined}
          {@render seriesCard(finalsSeries, 'none')}
        {:else}
          <div class="awaiting awaiting-finals">
            <span class="awaiting-finals-short">Awaiting conference champions</span>
            <span class="awaiting-finals-full">Finals matchup pending conference rounds.</span>
          </div>
        {/if}
        {#if championId !== null || finalsSeries !== undefined}
          <div class="finals-plaque">{@render championPlaque(1030)}</div>
        {/if}
      </div>
    </div>

    {@render conference('east')}
  </div>
</section>

{#snippet brandLockup()}
  <div class="bracket-brand">
    <span class="bracket-brand-lockup">
      <span class="bracket-brand-crest" aria-hidden="true">
        <Trophy size={15} strokeWidth={2.4} />
      </span>
      <span class="bracket-brand-word">Playoffs</span>
    </span>
    <span class="bracket-brand-sub">The Finals</span>
  </div>
{/snippet}

{#snippet rail(column: number, rowStart: number, rowSpan: number, delay: number, path: string)}
  <svg
    class="bracket-rail"
    style={slotStyle(column, rowStart, rowSpan, delay)}
    viewBox="0 0 100 100"
    preserveAspectRatio="none"
    aria-hidden="true"
    focusable="false"
  >
    <path d={path} pathLength="1" />
  </svg>
{/snippet}

{#snippet conference(side: ConferenceSide)}
  {#each conferenceRounds as { round, span, delay, stagger } (round)}
    {@const column = side === 'west' ? round * 2 - 1 : 15 - round * 2}
    {@const label = mobileRoundLabel(round, side)}
    <p
      class="bracket-round-label"
      class:bracket-round-label--end={side === 'east'}
      style:grid-column={column}
      style:grid-row="1"
    >
      {roundColumnLabel(round, side)}
    </p>
    <section class="mobile-round" data-conference={side} aria-label={label}>
      <p class="mobile-round-label">{label}</p>
      {#each { length: 4 / span } as _, order (order)}
        {@const entry = slotSeries(round, side, order)}
        <div
          class="series-cell"
          class:series-cell--secondary-placeholder={entry === undefined && order > 0}
          data-flow={side}
          style={slotStyle(column, 2 + order * span, span, delay + order * stagger)}
        >
          {#if entry !== undefined}
            {@render seriesCard(entry, side === 'west' ? 'right' : 'left')}
          {:else}
            <div class="awaiting">TBD</div>
          {/if}
        </div>
      {/each}
    </section>
  {/each}
{/snippet}

{#snippet championPlaque(delay: number)}
  {#if championId !== null}
    <div class="champion-banner champion-won" role="status" style={`--br-delay:${String(delay)}ms`}>
      <span class="champion-medal" aria-hidden="true">
        <Trophy size={14} strokeWidth={2.4} />
      </span>
      <span class="champion-copy">
        <span class="champion-kicker">Champions</span>
        <span class="champion-team">{teamNameOf(championId)}</span>
        {#if championSeriesLine !== null}
          <span class="champion-result">{championSeriesLine}</span>
        {/if}
      </span>
    </div>
  {:else if finalsSeries !== undefined}
    <p
      class="champion-banner champion-pending"
      role="status"
      style={`--br-delay:${String(delay)}ms`}
    >
      Series in progress
    </p>
  {/if}
{/snippet}

{#snippet seriesCard(entry: BracketSeries, direction: 'left' | 'right' | 'none')}
  {@const winner = winnerOf(entry)}
  {@const userMatchup = hasUser(entry)}
  {@const selected = selectedSeriesId === entry.seriesId}
  {@const flow: BracketFlow =
    direction === 'right' ? 'west' : direction === 'left' ? 'east' : 'center'}
  <div
    class="series-card {direction === 'right'
      ? 'connector-right'
      : direction === 'left'
        ? 'connector-left'
        : ''} {userMatchup ? 'series-user' : ''} {selected ? 'series-selected' : ''}"
    data-round={entry.round}
    data-flow={flow}
  >
    {#if onSeriesSelect}
      <button
        type="button"
        class="series-select"
        aria-label={`Open ${roundLabel(entry)}`}
        onclick={() => onSeriesSelect(entry)}
      ></button>
    {/if}
    <div class="series-body">
      {#each [entry.highTeamId, entry.lowTeamId] as teamId (teamId)}
        {@const identity = teamIdentityOf(teamId)}
        {@const won = winner === teamId}
        {@const lost = winner !== null && !won}
        {@const isUser = userTeamId === teamId}
        {@const isFinals = entry.round === 4}
        <div
          class="team-row {won ? 'team-won' : ''} {isUser ? 'team-user' : ''} {lost
            ? 'team-lost'
            : ''}"
          style={teamStyleOf?.(teamId) ?? undefined}
        >
          <span class="seed">{String(teamSeedOf(teamId))}</span>
          {#if teamLogo !== null}
            <span class="team-logo-cell">{@render teamLogo({ teamId, size: 'row' })}</span>
          {:else if identity && manifest}
            <span class="team-logo-cell">
              <TeamLogo
                {manifest}
                franchiseId={identity.franchiseId}
                teamExternalId={identity.teamExternalId}
                alt=""
                className="h-full w-full"
              />
            </span>
          {:else}
            <span class="team-logo-cell team-logo-empty" aria-hidden="true"></span>
          {/if}
          {#if onTeamSelect}
            <button
              type="button"
              class="team-name team-name-button"
              title={teamNameOf(teamId)}
              onclick={() => onTeamSelect(teamId)}
            >
              <span class="team-name-full">{teamNameOf(teamId)}</span>
              <span class="team-name-short"
                >{isFinals ? finalsNameOf(teamId) : shortNameOf(teamId)}</span
              >
            </button>
          {:else}
            <span class="team-name" title={teamNameOf(teamId)}>
              <span class="team-name-full">{teamNameOf(teamId)}</span>
              <span class="team-name-short"
                >{isFinals ? finalsNameOf(teamId) : shortNameOf(teamId)}</span
              >
            </span>
          {/if}
          {#if won}<span class="sr-only">Series winner</span>{/if}
          {#key entry.games.length}
            <span class="wins">{winsOf(entry, teamId)}</span>
          {/key}
        </div>
      {/each}
    </div>
  </div>
{/snippet}

<style>
  .bracket {
    --br-ink: #f8f4e9;
    --br-ink-soft: #c5d4e9;
    --br-rail: rgb(220 235 255 / 0.86);
    --br-rail-soft: rgb(162 200 255 / 0.34);
    --br-row-base: #061226;
    --br-gold: #f5c465;
    --br-gold-bright: #ffe6ac;
    --br-gold-ink: #071427;
    --br-signal: var(--color-primary, #ff6a3d);
    --br-rail-w: clamp(1rem, 1.55vw, 1.7rem);
    --br-logo: clamp(1.6rem, 1.8vw, 1.92rem);
    --br-final-logo: clamp(1.85rem, 2.2vw, 2.2rem);
    --br-team-fallback: #31527b;
    --br-team-fallback-2: #9dc4ff;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    container-type: inline-size;
    min-width: 0;
    padding: clamp(0.85rem, 1.35vw, 1.3rem);
    border: 1px solid rgb(121 166 255 / 0.26);
    border-radius: var(--ui-panel-radius, 0.875rem);
    background:
      radial-gradient(64% 52% at 50% -8%, rgb(75 138 255 / 0.32), transparent 66%),
      radial-gradient(46% 54% at 50% 56%, rgb(25 74 158 / 0.4), transparent 72%),
      linear-gradient(180deg, #0b2448 0%, #071832 45%, #040c1c 100%);
    color: var(--br-ink);
    box-shadow:
      inset 0 1px 0 rgb(215 232 255 / 0.16),
      0 26px 54px -32px rgb(0 0 0 / 0.9);
  }

  /* Faint painted court under the bracket, matching a televised playoff board. */
  .bracket::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    background:
      radial-gradient(
        circle at 50% 53%,
        transparent 0 9.2%,
        rgb(160 200 255 / 0.13) 9.3% 9.48%,
        transparent 9.58%
      ),
      linear-gradient(
        90deg,
        transparent calc(50% - 0.6px),
        rgb(160 200 255 / 0.1) calc(50% - 0.6px) calc(50% + 0.6px),
        transparent calc(50% + 0.6px)
      ),
      radial-gradient(
        circle at -4% 53%,
        transparent 0 21.5%,
        rgb(160 200 255 / 0.09) 21.6% 21.8%,
        transparent 21.9%
      ),
      radial-gradient(
        circle at 104% 53%,
        transparent 0 21.5%,
        rgb(160 200 255 / 0.09) 21.6% 21.8%,
        transparent 21.9%
      ),
      repeating-linear-gradient(90deg, rgb(154 196 255 / 0.03) 0 1px, transparent 1px 64px),
      linear-gradient(116deg, transparent 24%, rgb(65 127 238 / 0.11) 41%, transparent 56%);
  }

  .bracket::after {
    content: '';
    position: absolute;
    inset: 0 7% auto 7%;
    z-index: 2;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      rgb(190 219 255 / 0.65) 22%,
      rgb(255 224 154 / 0.9) 50%,
      rgb(190 219 255 / 0.65) 78%,
      transparent
    );
    pointer-events: none;
  }

  .bracket-lights {
    position: absolute;
    inset: -25%;
    z-index: 0;
    pointer-events: none;
    background:
      radial-gradient(30% 42% at 30% 28%, rgb(72 138 255 / 0.2), transparent 70%),
      radial-gradient(30% 36% at 70% 68%, rgb(38 92 208 / 0.15), transparent 72%);
    filter: blur(6px);
    animation: bracket-lights-drift 18s ease-in-out infinite alternate;
  }

  .bracket > :global(.bracket-heading),
  .bracket-board,
  .mobile-toolbar {
    position: relative;
    z-index: 1;
  }

  .bracket > :global(.bracket-heading) {
    margin-bottom: 0.9rem;
  }

  .bracket-round-label {
    align-self: end;
    margin: 0 0 0.1rem;
    color: #a9c4ea;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.13em;
    line-height: 1;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .bracket-round-label--end {
    text-align: right;
  }

  .bracket-brand {
    display: flex;
    flex-direction: column;
    align-self: end;
    align-items: center;
    justify-content: flex-end;
    gap: 0.28rem;
    padding-bottom: 0.08rem;
    color: var(--br-ink);
    text-align: center;
    white-space: nowrap;
  }

  .bracket-brand-lockup {
    display: inline-flex;
    align-items: center;
    gap: 0.42rem;
  }

  .bracket-brand-crest {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid rgb(255 231 174 / 0.75);
    border-radius: 0.42rem 0.42rem 0.68rem 0.68rem;
    background: linear-gradient(160deg, #f9d98d 0%, #d89b31 55%, #a66a1c 100%);
    color: #08162e;
    box-shadow:
      0 4px 12px -4px rgb(0 0 0 / 0.8),
      inset 0 1px 0 rgb(255 255 255 / 0.6);
  }

  .bracket-brand-word {
    color: var(--br-ink);
    font-family: var(--font-display);
    font-size: 2rem;
    font-size: clamp(1.6rem, 2.7cqi, 2.25rem);
    font-style: italic;
    font-weight: 800;
    letter-spacing: 0.045em;
    line-height: 0.9;
    text-transform: uppercase;
    text-shadow: 0 2px 14px rgb(0 0 0 / 0.55);
  }

  .bracket-brand-sub {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    color: var(--br-gold-bright);
    font-family: var(--font-display);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.22em;
    line-height: 1;
    text-transform: uppercase;
  }

  .bracket-brand-sub::before,
  .bracket-brand-sub::after {
    content: '';
    width: 1.15rem;
    height: 1px;
    background: linear-gradient(90deg, transparent, var(--br-gold));
  }

  .bracket-brand-sub::after {
    transform: scaleX(-1);
  }

  .bracket-rail {
    display: block;
    align-self: stretch;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    z-index: 0;
  }

  .bracket-rail path {
    fill: none;
    stroke: var(--br-rail);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
    stroke-dasharray: 1;
    stroke-dashoffset: 1;
    filter: drop-shadow(0 0 4px rgb(123 176 255 / 0.42));
    animation: bracket-rail-draw 720ms cubic-bezier(0.6, 0, 0.3, 1) both;
    animation-delay: var(--br-delay, 0ms);
  }

  .series-cell {
    position: relative;
    z-index: 1;
    display: flex;
    align-self: center;
    min-width: 0;
  }

  .series-cell:hover {
    z-index: 4;
  }

  .series-cell > .series-card {
    width: 100%;
  }

  .finals-cell {
    width: 100%;
    z-index: 2;
  }

  .finals-plaque {
    position: absolute;
    inset: calc(100% + 0.7rem) 0 auto 0;
    z-index: 3;
  }

  .series-card {
    --br-card-border: rgb(183 214 255 / 0.24);
    --br-card-ring: 0 0 0 0 transparent;
    --br-card-glow: 0 12px 22px -16px rgb(0 0 0 / 0.95);
    --br-enter-x: 0px;
    --br-enter-y: 0px;
    --br-enter-scale: 1;
    position: relative;
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--br-card-border);
    border-radius: var(--br-card-radius, 0.42rem);
    background: #071328;
    color: var(--br-ink);
    box-shadow:
      var(--br-card-ring),
      var(--br-card-glow),
      inset 0 1px 0 rgb(255 255 255 / 0.07);
    transition:
      transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
      border-color 180ms ease,
      box-shadow 220ms ease;
    animation: bracket-card-in var(--br-card-duration, 600ms) cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: var(--br-delay, 0ms);
  }

  .series-cell[data-flow='west'] .series-card {
    --br-enter-x: -20px;
  }

  .series-cell[data-flow='east'] .series-card {
    --br-enter-x: 20px;
  }

  .series-cell[data-flow='center'] .series-card {
    --br-enter-x: 0px;
    --br-enter-y: 12px;
    --br-enter-scale: 0.94;
  }

  .series-card:has(.series-select),
  .series-card:has(.team-name-button) {
    cursor: pointer;
  }

  .series-card:has(.series-select):hover,
  .series-card:has(.team-name-button):hover {
    z-index: 3;
    transform: translateY(-3px);
    border-color: rgb(207 228 255 / 0.58);
    box-shadow:
      var(--br-card-ring),
      0 20px 30px -18px rgb(0 0 0 / 0.95),
      0 0 24px -12px rgb(105 166 255 / 0.55),
      inset 0 1px 0 rgb(255 255 255 / 0.12);
  }

  .series-user {
    --br-card-border: var(--br-signal);
    --br-card-ring: 0 0 0 1px var(--br-signal);
    --br-card-glow:
      0 16px 28px -18px rgb(0 0 0 / 0.95),
      0 0 24px -14px color-mix(in oklab, var(--br-signal) 80%, transparent);
  }

  .series-selected {
    --br-card-border: var(--br-gold-bright);
    --br-card-ring: 0 0 0 2px var(--br-gold);
    --br-card-glow: 0 18px 30px -18px rgb(0 0 0 / 0.95), 0 0 28px -12px rgb(245 196 101 / 0.55);
  }

  .series-select {
    position: absolute;
    inset: 0;
    z-index: 0;
    border: 0;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }

  .series-select:focus-visible {
    outline: 2px solid var(--br-gold-bright);
    outline-offset: -3px;
  }

  .series-body {
    position: relative;
    z-index: 1;
    pointer-events: none;
  }

  /* Hover glint sweeps across interactive cards without touching layout. */
  .series-body::after {
    content: '';
    position: absolute;
    inset: -20% -35%;
    z-index: 2;
    background: linear-gradient(
      104deg,
      transparent 40%,
      rgb(255 255 255 / 0.16) 50%,
      transparent 60%
    );
    translate: -115% 0;
    pointer-events: none;
  }

  .series-card:has(.series-select):hover .series-body::after,
  .series-card:has(.team-name-button):hover .series-body::after {
    animation: bracket-card-glint 700ms ease-out;
  }

  .team-row {
    --team-primary: var(--bracket-team-primary, var(--br-team-fallback));
    --team-secondary: var(--bracket-team-secondary, var(--br-team-fallback-2));
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--br-row-gap, clamp(0.2rem, 0.38vw, 0.4rem));
    min-height: var(--br-row-min-h, clamp(2.15rem, 2.3vw, 2.42rem));
    padding: var(--br-row-pad, 0.42rem 0.55rem 0.42rem 0.68rem);
    color: var(--br-ink);
    background: linear-gradient(
      var(--br-row-dir, 90deg),
      color-mix(in oklab, var(--team-primary) 42%, var(--br-row-base)) 0%,
      color-mix(in oklab, var(--team-primary) 27%, #08182f) 58%,
      color-mix(in oklab, var(--team-primary) 16%, #0a1c38) 100%
    );
    font-size: var(--br-row-font, 0.72rem);
    text-shadow: 0 1px 2px rgb(2 8 18 / 0.55);
    transition:
      color 180ms ease,
      background 200ms ease;
  }

  .team-row::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: var(--br-bar-start, 0);
    inset-inline-end: var(--br-bar-end, auto);
    width: 3px;
    background: linear-gradient(180deg, var(--team-primary), var(--team-secondary));
    box-shadow: 0 0 10px color-mix(in oklab, var(--team-primary) 55%, transparent);
    opacity: 0.95;
    transition:
      opacity 180ms ease,
      filter 180ms ease;
  }

  .team-row + .team-row {
    border-top: 1px solid rgb(3 10 24 / 0.65);
  }

  .series-card.connector-left .team-row {
    --br-row-dir: 270deg;
    --br-bar-start: auto;
    --br-bar-end: 0;
    --br-name-align: right;
    --br-east-order-logo: -3;
    --br-east-order-wins: 0;
    padding: 0.42rem 0.68rem 0.42rem 0.55rem;
  }

  .team-won {
    background: linear-gradient(
      var(--br-row-dir, 90deg),
      color-mix(in oklab, var(--team-primary) 46%, #07162e) 0%,
      color-mix(in oklab, var(--team-primary) 31%, #091a34) 58%,
      color-mix(in oklab, var(--team-primary) 19%, #0a1d3a) 100%
    );
  }

  .team-lost {
    background: linear-gradient(
      var(--br-row-dir, 90deg),
      color-mix(in oklab, var(--team-primary) 18%, #071326) 0%,
      #08172e 100%
    );
  }

  .team-lost::before {
    opacity: 0.46;
    filter: saturate(0.5);
  }

  .series-card:has(.series-select):hover .team-lost::before,
  .series-card:has(.team-name-button):hover .team-lost::before {
    opacity: 0.72;
  }

  .team-lost .team-name {
    color: #c7d4e7;
  }

  .team-won .team-name,
  .team-user .team-name {
    color: #fffdf6;
  }

  .wins {
    flex: none;
    color: #eef4ff;
    font-family: var(--font-display);
    font-size: var(--br-wins-font, clamp(1.22rem, 1.38vw, 1.55rem));
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 2px 6px rgb(0 0 0 / 0.42);
    animation: bracket-score-pop 480ms cubic-bezier(0.2, 1.4, 0.4, 1) both;
    transition: color 180ms ease;
  }

  .team-won .wins {
    color: var(--br-gold-bright);
    text-shadow: 0 0 14px rgb(245 196 101 / 0.33);
  }

  .team-lost .wins {
    color: #a2b5d0;
    text-shadow: none;
  }

  .seed {
    flex: none;
    color: #c6d6eb;
    font-family: var(--font-mono);
    font-size: var(--br-seed-font, clamp(0.52rem, 0.62vw, 0.64rem));
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .team-lost .seed {
    color: #a4b6cf;
  }

  .seed::before {
    content: '(';
  }
  .seed::after {
    content: ')';
  }

  .team-logo-cell {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: var(--br-logo-size, var(--br-logo));
    height: var(--br-logo-size, var(--br-logo));
    overflow: hidden;
    border-radius: 999px;
    background: radial-gradient(
      circle at 50% 45%,
      rgb(255 255 255 / 0.16) 0%,
      rgb(255 255 255 / 0.03) 60%,
      transparent 72%
    );
  }

  .team-logo-empty {
    background: rgb(255 255 255 / 0.08);
  }

  .team-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--br-ink);
    font-family: var(--font-display);
    font-size: var(--br-name-font, clamp(0.9rem, 1.15vw, 1.08rem));
    font-weight: 800;
    letter-spacing: 0.045em;
    line-height: 1;
    text-align: var(--br-name-align, left);
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .team-name > span {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .team-name .team-name-short {
    display: none;
  }

  .team-name-button {
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
  }

  .team-name-button:hover {
    color: var(--br-gold-bright);
  }

  .team-name-button:focus-visible {
    outline: 2px solid var(--br-gold-bright);
    outline-offset: 2px;
  }

  /* West / neutral cards: wins | (seed) ABBR | logo */
  .series-card:not(.connector-left) .team-row .wins {
    order: -3;
  }
  .series-card:not(.connector-left) .team-row .seed {
    order: -2;
  }
  .series-card:not(.connector-left) .team-row .team-name {
    order: -1;
  }

  /* East cards mirror: logo | (seed) ABBR | wins */
  .connector-left .team-row .team-logo-cell {
    order: var(--br-east-order-logo, -3);
  }
  .connector-left .team-row .seed {
    order: -2;
  }
  .connector-left .team-row .team-name {
    order: -1;
  }
  .connector-left .team-row .wins {
    order: var(--br-east-order-wins, 0);
  }

  /* Finals card: navy glass, gold rim, oversized scores. */
  .series-card[data-round='4'] {
    --br-card-border: rgb(255 224 154 / 0.74);
    --br-card-ring: 0 0 0 1px rgb(255 224 154 / 0.2);
    --br-card-glow: 0 22px 44px -20px rgb(0 0 0 / 0.95), 0 0 36px -16px rgb(245 196 101 / 0.5);
    --br-card-radius: 0.55rem;
    --br-logo-size: var(--br-final-logo);
    border-radius: var(--br-card-radius, 0.55rem);
    background:
      linear-gradient(180deg, rgb(255 213 128 / 0.16) 0%, transparent 46%),
      linear-gradient(155deg, #122b53 0%, #091730 55%, #060f22 100%);
  }

  .series-card[data-round='4'] .team-row {
    min-height: var(--br-final-row-min-h, clamp(2.7rem, 3vw, 3.1rem));
    padding: var(--br-final-row-pad, 0.55rem 0.7rem 0.55rem 0.82rem);
  }

  .series-card[data-round='4'] .team-row::before {
    width: 4px;
  }

  .series-card[data-round='4'] .team-row + .team-row {
    border-top-color: rgb(255 224 154 / 0.3);
  }

  .series-card[data-round='4'] .team-name {
    font-size: var(--br-final-name-font, clamp(1.05rem, 1.3vw, 1.32rem));
    letter-spacing: 0.03em;
  }

  .series-card[data-round='4'] .wins {
    font-size: var(--br-final-wins-font, clamp(1.75rem, 2vw, 2.15rem));
  }

  .series-card[data-round='4'] .team-lost .wins {
    color: #c7d6ea;
  }

  .series-card[data-round='4'] .seed {
    display: none;
  }

  .champion-banner {
    position: relative;
    margin: 0;
    overflow: hidden;
    border-radius: 0.45rem;
    font-family: var(--font-display);
    text-transform: uppercase;
  }

  .champion-won {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    padding: var(--br-champion-pad, 0.52rem 0.62rem 0.56rem);
    border: 1px solid rgb(255 245 214 / 0.7);
    background: linear-gradient(128deg, #ffe9b0 0%, #f6c55d 48%, #d99b33 100%);
    color: var(--br-gold-ink);
    box-shadow:
      0 14px 28px -16px rgb(0 0 0 / 0.95),
      0 0 26px -12px rgb(245 196 101 / 0.55),
      inset 0 1px 0 rgb(255 255 255 / 0.62);
    text-align: left;
    animation: bracket-plaque-in 520ms cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: var(--br-delay, 0ms);
  }

  .champion-won::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 0;
    background: linear-gradient(
      108deg,
      transparent 36%,
      rgb(255 255 255 / 0.55) 50%,
      transparent 64%
    );
    translate: -130% 0;
    animation: bracket-plaque-shine 5.8s ease-in-out 2.6s infinite;
    pointer-events: none;
  }

  .champion-medal {
    position: relative;
    z-index: 1;
    display: inline-grid;
    flex: none;
    place-items: center;
    width: var(--br-champion-medal, 2rem);
    height: var(--br-champion-medal, 2rem);
    border-radius: 999px;
    background: #08172f;
    color: var(--br-gold-bright);
    box-shadow:
      0 4px 10px -4px rgb(0 0 0 / 0.65),
      inset 0 0 0 1px rgb(255 227 160 / 0.35);
  }

  .champion-copy {
    position: relative;
    z-index: 1;
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.05rem;
    line-height: 1;
  }

  .champion-kicker {
    color: rgb(7 20 39 / 0.68);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.18em;
  }

  .champion-team {
    color: var(--br-gold-ink);
    font-size: var(--br-champion-team-font, clamp(0.9rem, 1.08vw, 1.08rem));
    font-weight: 800;
    letter-spacing: 0.025em;
    line-height: 1.02;
    text-wrap: balance;
  }

  .champion-result {
    margin-top: 0.12rem;
    color: rgb(7 20 39 / 0.76);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
  }

  .champion-pending {
    padding: var(--br-champion-pending-pad, 0.5rem 0.65rem);
    border: 1px solid rgb(245 196 101 / 0.42);
    background: rgb(6 17 36 / 0.72);
    color: var(--br-gold-bright);
    font-size: var(--br-champion-pending-font, 0.7rem);
    font-weight: 700;
    letter-spacing: 0.14em;
    text-align: center;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06);
    animation: bracket-plaque-in 480ms cubic-bezier(0.16, 1, 0.3, 1) both;
    animation-delay: var(--br-delay, 0ms);
  }

  .awaiting {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    min-height: 3.1rem;
    margin: 0;
    padding: 0.65rem 0.5rem;
    border: 1px dashed rgb(160 198 255 / 0.32);
    border-radius: 0.42rem;
    background: rgb(7 20 42 / 0.44);
    color: #9eb7db;
    font-family: var(--font-display);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    line-height: 1.25;
    text-align: center;
    text-transform: uppercase;
  }

  .awaiting-finals {
    min-height: var(--br-awaiting-final-min-h, 6rem);
  }

  .awaiting-finals-short {
    display: none;
  }

  .awaiting-finals-full {
    display: block;
  }

  /* Narrow layout: conference/finals switcher with a readable vertical ladder.
     The same board/sections/cards render on desktop; only placement changes. */
  .mobile-toolbar {
    display: flex;
    margin-bottom: 0.8rem;
  }

  .bracket-board {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding-left: 0.95rem;
  }

  .bracket-board::before {
    content: '';
    position: absolute;
    top: 0.45rem;
    bottom: 0.85rem;
    left: 0.28rem;
    width: 2px;
    border-radius: 999px;
    background: linear-gradient(
      180deg,
      transparent,
      var(--br-rail-soft) 8%,
      var(--br-rail-soft) 92%,
      transparent
    );
  }

  .bracket[data-mobile-view='finals'] .bracket-board {
    padding-left: 0;
  }

  .bracket[data-mobile-view='finals'] .bracket-board::before {
    display: none;
  }

  .bracket-board .bracket-round-label,
  .bracket-board .bracket-rail {
    display: none;
  }

  .bracket[data-mobile-view='west'] .mobile-round[data-conference='east'],
  .bracket[data-mobile-view='west'] .mobile-round[data-conference='finals'],
  .bracket[data-mobile-view='east'] .mobile-round[data-conference='west'],
  .bracket[data-mobile-view='east'] .mobile-round[data-conference='finals'],
  .bracket[data-mobile-view='finals'] .mobile-round[data-conference='west'],
  .bracket[data-mobile-view='finals'] .mobile-round[data-conference='east'] {
    display: none;
  }

  .series-cell--secondary-placeholder {
    display: none;
  }

  .bracket-board .finals-cell {
    flex-direction: column;
    gap: 0.7rem;
  }

  .bracket-board .finals-plaque {
    position: static;
  }

  .bracket-brand-cell {
    display: flex;
    justify-content: center;
  }

  .mobile-toolbar :global(.ui-segmented) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
    padding: 0.2rem;
    border-color: rgb(150 190 255 / 0.24);
    border-radius: 0.55rem;
    background: rgb(4 12 26 / 0.72);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05);
  }

  .mobile-toolbar :global(.ui-segmented button) {
    padding: 0.5rem 0.6rem;
    border-radius: 0.4rem;
    color: var(--br-ink-soft);
    font-family: var(--font-display);
    font-size: 0.82rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    transition:
      background-color 160ms ease,
      color 160ms ease,
      box-shadow 160ms ease;
  }

  .mobile-toolbar :global(.ui-segmented button[aria-pressed='true']) {
    background: linear-gradient(180deg, #f2f7ff, #c4d9f8);
    color: #07152c;
    box-shadow: 0 2px 10px -4px rgb(0 0 0 / 0.7);
  }

  .mobile-round {
    position: relative;
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.5rem;
    animation: bracket-panel-in 280ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  .mobile-round::before {
    content: '';
    position: absolute;
    top: 0.3rem;
    left: calc(-0.95rem + 0.28rem + 1px - 4px);
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #dbeaff;
    box-shadow:
      0 0 0 4px rgb(106 160 255 / 0.18),
      0 0 10px rgb(126 178 255 / 0.55);
  }

  .mobile-round-label {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    margin: 0 0 0.05rem;
    color: #b9d3f8;
    font-family: var(--font-display);
    font-size: 0.76rem;
    font-weight: 700;
    letter-spacing: 0.14em;
    line-height: 1.1;
    text-transform: uppercase;
  }

  .mobile-round-label::after {
    content: '';
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, rgb(164 200 255 / 0.32), transparent);
  }

  .mobile-round--finals {
    gap: 0.7rem;
  }

  .mobile-round--finals::before {
    display: none;
  }

  .mobile-round--finals .bracket-brand {
    align-self: center;
    margin: 0.1rem 0 0.25rem;
  }

  .mobile-round--finals .bracket-brand-word {
    font-size: 2rem;
  }

  .bracket-board .awaiting {
    width: 100%;
  }

  /* Mobile card sizing rides on the shared card variables; the desktop block
     below reassigns them. East cards drop their mirrored layout here. */
  .bracket-board .series-card {
    --br-enter-y: 8px;
    --br-card-radius: 0.5rem;
    --br-card-duration: 420ms;
    --br-row-gap: 0.45rem;
    --br-row-min-h: 3rem;
    --br-row-pad: 0.62rem 0.75rem 0.62rem 0.85rem;
    --br-row-font: 0.8rem;
    --br-name-font: 0.98rem;
    --br-wins-font: 1.55rem;
    --br-seed-font: 0.68rem;
    --br-logo-size: 2rem;
    animation-delay: 0ms;
  }

  .bracket-board .series-cell[data-flow='center'] .series-card {
    --br-enter-y: 8px;
  }

  .bracket-board .series-card .team-row::before {
    width: 4px;
  }

  .bracket-board .series-card .team-name {
    letter-spacing: 0.03em;
  }

  .bracket-board .connector-left .team-row {
    --br-row-dir: 90deg;
    --br-bar-start: 0;
    --br-bar-end: auto;
    --br-name-align: left;
    --br-east-order-logo: 0;
    --br-east-order-wins: -3;
    padding: var(--br-row-pad);
  }

  .bracket-board .series-card[data-round='4'] {
    --br-final-row-min-h: 3.5rem;
    --br-final-row-pad: 0.7rem 0.85rem 0.7rem 0.95rem;
    --br-final-name-font: 1.22rem;
    --br-final-wins-font: 1.85rem;
    --br-logo-size: 2.15rem;
  }

  .bracket-board .awaiting-finals {
    --br-awaiting-final-min-h: 3.1rem;
  }

  .bracket-board .champion-won {
    --br-champion-pad: 0.65rem 0.75rem;
    --br-champion-medal: 2.25rem;
    --br-champion-team-font: 1.05rem;
    animation-delay: 240ms;
  }

  .bracket-board .champion-pending {
    --br-champion-pending-pad: 0.65rem 0.75rem;
    --br-champion-pending-font: 0.78rem;
    animation-delay: 240ms;
  }

  @keyframes bracket-card-in {
    from {
      opacity: 0;
      translate: var(--br-enter-x) var(--br-enter-y);
      scale: var(--br-enter-scale);
    }
    to {
      opacity: 1;
      translate: 0 0;
      scale: 1;
    }
  }

  @keyframes bracket-rail-draw {
    from {
      stroke-dashoffset: 1;
    }
    to {
      stroke-dashoffset: 0;
    }
  }

  @keyframes bracket-score-pop {
    0% {
      scale: 0.72;
    }
    55% {
      scale: 1.16;
    }
    100% {
      scale: 1;
    }
  }

  @keyframes bracket-card-glint {
    from {
      translate: -115% 0;
    }
    to {
      translate: 115% 0;
    }
  }

  @keyframes bracket-plaque-in {
    from {
      opacity: 0;
      translate: 0 10px;
      scale: 0.96;
    }
    to {
      opacity: 1;
      translate: 0 0;
      scale: 1;
    }
  }

  @keyframes bracket-plaque-shine {
    0%,
    62% {
      translate: -130% 0;
    }
    100% {
      translate: 130% 0;
    }
  }

  @keyframes bracket-panel-in {
    from {
      opacity: 0;
      translate: 0 8px;
    }
    to {
      opacity: 1;
      translate: 0 0;
    }
  }

  @keyframes bracket-lights-drift {
    from {
      transform: translate3d(-2%, -1%, 0) scale(1);
      opacity: 0.8;
    }
    to {
      transform: translate3d(2%, 2%, 0) scale(1.06);
      opacity: 1;
    }
  }

  /* Desktop board: wide viewport AND a wide enough panel. Narrow desktop
     panels (for example the Rewrite report) keep the readable ladder instead
     of squeezing the seven-column board. Base styles above are the ladder;
     this block only reassigns placement and the shared card variables. */
  @media (min-width: 1024px) {
    @container (min-width: 55.01rem) {
      .bracket .mobile-toolbar {
        display: none;
      }

      .bracket .bracket-board {
        display: grid;
        grid-template-columns:
          minmax(0, 1fr) var(--br-rail-w) minmax(0, 1fr) var(--br-rail-w) minmax(0, 1fr)
          var(--br-rail-w) minmax(0, 1.45fr) var(--br-rail-w) minmax(0, 1fr) var(--br-rail-w)
          minmax(0, 1fr) var(--br-rail-w) minmax(0, 1fr);
        grid-template-rows: auto repeat(4, minmax(4.8rem, 1fr));
        gap: 0.68rem 0;
        reading-flow: grid-columns;
        min-height: 27.5rem;
        align-items: stretch;
        padding-left: 0;
      }

      .bracket .bracket-board::before {
        display: none;
      }

      .bracket .bracket-board .bracket-round-label,
      .bracket .bracket-board .bracket-rail {
        display: block;
      }

      .bracket[data-mobile-view] .mobile-round[data-conference] {
        display: contents;
      }

      .bracket .mobile-round-label {
        display: none;
      }

      .bracket .bracket-brand-cell {
        display: block;
        align-self: end;
        padding-bottom: 0.08rem;
      }

      .bracket .mobile-round--finals .bracket-brand {
        margin: 0;
      }

      .bracket .bracket-brand-word {
        font-size: clamp(1.6rem, 2.7cqi, 2.25rem);
      }

      .bracket .series-cell--secondary-placeholder {
        display: flex;
      }

      .bracket .finals-cell {
        flex-direction: row;
      }

      .bracket .finals-plaque {
        position: absolute;
      }

      .bracket .series-card {
        --br-enter-y: 0px;
        --br-card-radius: 0.42rem;
        --br-card-duration: 600ms;
        --br-row-gap: clamp(0.2rem, 0.38vw, 0.4rem);
        --br-row-min-h: clamp(2.15rem, 2.3vw, 2.42rem);
        --br-row-pad: 0.42rem 0.55rem 0.42rem 0.68rem;
        --br-row-font: 0.72rem;
        --br-name-font: clamp(0.9rem, 1.15vw, 1.08rem);
        --br-wins-font: clamp(1.22rem, 1.38vw, 1.55rem);
        --br-seed-font: clamp(0.6875rem, 0.8vw, 0.75rem);
        --br-logo-size: var(--br-logo);
        animation-delay: var(--br-delay, 0ms);
      }

      .bracket .series-cell[data-flow='center'] .series-card {
        --br-enter-y: 12px;
      }

      .bracket .series-card[data-round='4'] {
        --br-card-radius: 0.55rem;
        --br-final-row-min-h: clamp(2.7rem, 3vw, 3.1rem);
        --br-final-row-pad: 0.55rem 0.7rem 0.55rem 0.82rem;
        --br-final-name-font: clamp(1.05rem, 1.3vw, 1.32rem);
        --br-final-wins-font: clamp(1.75rem, 2vw, 2.15rem);
        --br-logo-size: var(--br-final-logo);
      }

      .bracket .series-card.connector-left .team-row {
        --br-row-dir: 270deg;
        --br-bar-start: auto;
        --br-bar-end: 0;
        --br-name-align: right;
        --br-east-order-logo: -3;
        --br-east-order-wins: 0;
        padding: 0.42rem 0.68rem 0.42rem 0.55rem;
      }

      .bracket .series-card .team-row::before {
        width: 3px;
      }

      .bracket .series-card[data-round='4'] .team-row::before {
        width: 4px;
      }

      .bracket .series-card .team-name {
        letter-spacing: 0.045em;
      }

      .bracket .series-card[data-round='4'] .team-name {
        letter-spacing: 0.03em;
      }

      .bracket .champion-won {
        --br-champion-pad: 0.52rem 0.62rem 0.56rem;
        --br-champion-medal: 2rem;
        --br-champion-team-font: clamp(0.9rem, 1.08vw, 1.08rem);
        animation-delay: var(--br-delay, 0ms);
      }

      .bracket .champion-pending {
        --br-champion-pending-pad: 0.5rem 0.65rem;
        --br-champion-pending-font: 0.7rem;
        animation-delay: var(--br-delay, 0ms);
      }

      .bracket .awaiting-finals {
        --br-awaiting-final-min-h: 6rem;
      }

      .bracket .awaiting-finals .awaiting-finals-short {
        display: block;
      }

      .bracket .awaiting-finals .awaiting-finals-full {
        display: none;
      }

      .bracket .team-name .team-name-short {
        display: block;
      }

      .bracket .team-name .team-name-full {
        display: none;
      }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .bracket-lights,
    .series-card,
    .series-body::after,
    .wins,
    .champion-won,
    .champion-won::after,
    .champion-pending,
    .mobile-round {
      animation: none !important;
      transition: none !important;
    }

    .bracket-rail path {
      animation: none !important;
      stroke-dashoffset: 0;
    }
  }

  :global([data-lite]) .bracket-lights,
  :global([data-lite]) .series-card,
  :global([data-lite]) .series-body::after,
  :global([data-lite]) .wins,
  :global([data-lite]) .champion-won,
  :global([data-lite]) .champion-pending,
  :global([data-lite]) .mobile-round {
    animation: none !important;
  }

  :global([data-lite]) .bracket-rail path {
    animation: none !important;
    stroke-dashoffset: 0;
  }

  :global([data-lite]) .champion-won::after {
    display: none;
  }
</style>
