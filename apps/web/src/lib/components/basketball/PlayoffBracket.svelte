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
    type BracketConference,
    type BracketPlacement,
    type BracketSeries,
    type BracketTeamIdentity,
  } from './playoff-bracket.js';

  type TeamLogoSize = 'row' | 'champion';
  type MobileBracketView = 'west' | 'finals' | 'east';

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
  const finalsSeries = $derived(seriesAt(4, 0));
  const championId = $derived(
    championTeamId !== undefined
      ? championTeamId
      : finalsSeries === undefined
        ? null
        : winnerOf(finalsSeries),
  );
  const championBanner = $derived.by(() => {
    if (championId === null) return finalsSeries === undefined ? null : 'Series in progress';
    if (finalsSeries === undefined) return `${teamNameOf(championId)} · Champions`;
    const highWins = winsOf(finalsSeries, finalsSeries.highTeamId);
    const lowWins = winsOf(finalsSeries, finalsSeries.lowTeamId);
    return `${teamNameOf(championId)} win series ${String(Math.max(highWins, lowWins))}–${String(Math.min(highWins, lowWins))}`;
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

  function roundSeries(round: number, side: BracketConference): BracketSeries[] {
    return series
      .filter((entry) => entry.round === round && placement(entry)?.conference === side)
      .sort((left, right) => {
        const orderDiff = (placement(left)?.order ?? 0) - (placement(right)?.order ?? 0);
        return orderDiff !== 0 ? orderDiff : left.seriesSlot - right.seriesSlot;
      });
  }

  function seriesAt(round: number, slot: number): BracketSeries | undefined {
    if (round === 4) {
      return (
        series.find((entry) => entry.round === 4 && placement(entry)?.conference === 'finals') ??
        series.find((entry) => entry.round === 4 && entry.seriesSlot === slot)
      );
    }
    return series.find((entry) => entry.round === round && entry.seriesSlot === slot);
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
    if (round === 1) return side === 'west' ? 'WEST R1' : 'EAST R1';
    if (round === 2) return 'SEMIS';
    return side === 'west' ? 'WCF' : 'ECF';
  }

  function mobileRoundLabel(round: number, side: 'west' | 'east'): string {
    if (round === 3) {
      return side === 'west' ? 'WESTERN CONFERENCE FINALS' : 'EASTERN CONFERENCE FINALS';
    }
    if (round === 2) return 'CONFERENCE SEMIFINALS';
    return 'FIRST ROUND';
  }

  const broadcastFinals = $derived(roundSeries(4, 'finals'));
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
    chosenMobileView ??
      userConference ??
      (latestRound === 4 || broadcastFinals.length > 0 ? 'finals' : 'west'),
  );
</script>

<section class="bracket ui-panel p-3 sm:p-5" aria-label={ariaLabel}>
  {#if !hideHeading}
    <SectionHeading {eyebrow} {title} size="md" />
  {/if}

  <div class="bracket-desktop {!hideHeading ? 'mt-4' : ''}">
    <div class="bracket-columns">
      {#each [1, 2, 3] as round (round)}
        {@const west = roundSeries(round, 'west')}
        <div class="bracket-col bracket-west">
          <p class="bracket-round-label">{roundColumnLabel(round, 'west')}</p>
          <div class="bracket-col-body">
            {#each west as entry (entry.seriesId)}
              {@render seriesCard(entry, 'right')}
            {/each}
            {#if west.length === 0}
              <div class="awaiting">TBD</div>
            {/if}
          </div>
        </div>
      {/each}

      <div class="bracket-finals">
        <div class="bracket-finals-brand">
          <Trophy size={18} aria-hidden="true" />
          <span>FINALS</span>
        </div>
        {#if seriesAt(4, 0)}
          {@render seriesCard(seriesAt(4, 0) as BracketSeries, 'none')}
        {:else}
          <div class="awaiting">Awaiting conference champions</div>
        {/if}
        {#if championBanner !== null}
          <p class="champion-banner" class:champion-pending={championId === null}>
            {championBanner}
          </p>
        {/if}
      </div>

      {#each [3, 2, 1] as round (round)}
        {@const east = roundSeries(round, 'east')}
        <div class="bracket-col bracket-east">
          <p class="bracket-round-label bracket-round-label--end">
            {roundColumnLabel(round, 'east')}
          </p>
          <div class="bracket-col-body">
            {#each east as entry (entry.seriesId)}
              {@render seriesCard(entry, 'left')}
            {/each}
            {#if east.length === 0}
              <div class="awaiting">TBD</div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  </div>

  <div class="bracket-mobile {!hideHeading ? 'mt-4' : ''}">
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
    {#if mobileView === 'finals'}
      <div class="bracket-mobile-rounds">
        {#each broadcastFinals as entry (entry.seriesId)}
          {@render seriesCard(entry, 'none', true)}
        {/each}
        {#if broadcastFinals.length === 0}
          <p class="awaiting">Finals matchup pending conference rounds.</p>
        {:else if championBanner !== null}
          <p class="champion-banner" class:champion-pending={championId === null}>
            {championBanner}
          </p>
        {/if}
      </div>
    {:else}
      {@const conf = mobileView}
      <div class="bracket-mobile-rounds">
        {#each [3, 2, 1] as round (round)}
          <p class="bracket-round-label">{mobileRoundLabel(round, conf)}</p>
          {@const mobileRoundSeries = roundSeries(round, conf)}
          {#each mobileRoundSeries as entry (entry.seriesId)}
            {@render seriesCard(entry, 'none', true)}
          {/each}
          {#if mobileRoundSeries.length === 0}
            <p class="awaiting">TBD</p>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</section>

{#snippet seriesCard(entry: BracketSeries, direction: 'left' | 'right' | 'none', mobile = false)}
  {@const winner = winnerOf(entry)}
  {@const userMatchup = hasUser(entry)}
  {@const selected = selectedSeriesId === entry.seriesId}
  <div
    class="series-card {direction === 'right'
      ? 'connector-right'
      : direction === 'left'
        ? 'connector-left'
        : ''} {userMatchup ? 'series-user' : ''} {selected ? 'series-selected' : ''} {mobile
      ? 'series-mobile'
      : ''}"
    data-round={entry.round}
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
                className="h-4 w-4"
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
              {mobile ? teamNameOf(teamId) : isFinals ? finalsNameOf(teamId) : shortNameOf(teamId)}
            </button>
          {:else}
            <span class="team-name" title={teamNameOf(teamId)}>
              {mobile ? teamNameOf(teamId) : isFinals ? finalsNameOf(teamId) : shortNameOf(teamId)}
            </span>
          {/if}
          {#if won}<span class="sr-only">Series winner</span>{/if}
          <span class="wins">{winsOf(entry, teamId)}</span>
        </div>
      {/each}
    </div>
  </div>
{/snippet}

<style>
  .bracket {
    --br-line: var(--color-border);
    --br-line-soft: var(
      --color-line-soft,
      color-mix(in oklab, var(--color-border) 65%, transparent)
    );
    --br-line-strong: var(--color-line-strong, var(--color-border-strong));
    --br-ink: var(--color-foreground);
    --br-muted: var(--color-muted-foreground);
    --br-bg: var(--color-background);
    --br-signal: var(--color-primary);
    --br-signal-ink: var(--color-primary-foreground);
    min-width: 0;
    background:
      radial-gradient(
        60% 80% at 50% 45%,
        color-mix(in oklab, var(--br-signal) 12%, transparent) 0%,
        transparent 72%
      ),
      var(--color-surface-1);
  }

  .bracket-desktop {
    display: none;
  }

  .bracket-columns {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr 1.1fr 1fr 1fr 1fr;
    align-items: stretch;
    gap: 0.5rem;
    min-height: 21rem;
  }

  .bracket-col {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 0.375rem;
  }

  .bracket-round-label {
    margin: 0;
    color: var(--br-muted);
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .bracket-round-label--end {
    text-align: right;
  }

  .bracket-col-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: space-around;
    gap: 0.5rem;
  }

  .bracket-finals {
    display: flex;
    min-width: 0;
    flex-direction: column;
    justify-content: center;
    gap: 0.625rem;
  }

  .bracket-finals-brand {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    color: var(--br-ink);
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-style: italic;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1;
    text-shadow: 0 2px 12px rgb(0 0 0 / 0.65);
  }

  .series-card {
    position: relative;
    min-width: 0;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--br-ink) 14%, transparent);
    border-radius: 4px;
    background: color-mix(in oklab, var(--color-surface-2) 82%, #000);
    box-shadow: 0 4px 12px -6px rgb(0 0 0 / 0.75);
    transition:
      border-color 160ms ease,
      box-shadow 160ms ease;
  }

  .series-card:hover {
    border-color: color-mix(in oklab, var(--br-ink) 30%, transparent);
  }

  .series-user {
    border-color: var(--br-signal);
    box-shadow: 0 0 0 1px var(--br-signal);
  }

  .series-selected {
    box-shadow: 0 0 0 2px var(--br-signal);
  }

  .series-select {
    position: absolute;
    inset: 0;
    z-index: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .series-select:focus-visible {
    outline: 2px solid var(--br-signal);
    outline-offset: -2px;
  }

  .series-body {
    position: relative;
    z-index: 1;
    pointer-events: none;
  }

  .team-row {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 5px 7px;
    color: var(--br-ink);
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--bracket-team-primary, var(--color-surface-3)) 72%, var(--br-bg)) 0%,
      color-mix(
          in oklab,
          var(--bracket-team-primary, var(--color-surface-3)) 34%,
          var(--color-surface-1)
        )
        100%
    );
    font-size: 10px;
  }

  .team-row + .team-row {
    border-top: 1px solid color-mix(in oklab, var(--br-ink) 14%, transparent);
  }

  .team-lost {
    filter: grayscale(0.65) brightness(0.62);
  }

  .team-won .wins {
    color: var(--br-signal);
  }

  .team-user .team-name {
    color: #ffffff;
  }

  .wins {
    flex: none;
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .seed {
    flex: none;
    color: color-mix(in oklab, var(--br-ink) 72%, transparent);
    font-family: var(--font-mono);
    font-size: 8px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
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
    width: 1.45rem;
    height: 1.45rem;
  }

  .team-logo-empty {
    border-radius: 2px;
    background: var(--color-surface-3);
  }

  .team-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    color: var(--br-ink);
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    text-align: left;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .team-name-button {
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    pointer-events: auto;
  }

  .team-name-button:hover {
    color: var(--br-signal);
  }

  .team-name-button:focus-visible {
    outline: 2px solid var(--br-signal);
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
    order: -3;
  }
  .connector-left .team-row .seed {
    order: -2;
  }
  .connector-left .team-row .team-name {
    order: -1;
    text-align: right;
  }

  .connector-right::after,
  .connector-left::after {
    content: '';
    position: absolute;
    top: 50%;
    z-index: 2;
    width: 6px;
    height: 1px;
    background: var(--br-line-strong);
  }

  .connector-right::after {
    right: 0;
  }

  .connector-left::after {
    left: 0;
  }

  /* Finals card: volt/signal block with dark ink and oversized wins. */
  .series-card[data-round='4'] {
    border: 2px solid color-mix(in oklab, var(--br-signal) 80%, #ffffff 12%);
    background: linear-gradient(
      180deg,
      color-mix(in oklab, var(--br-signal) 88%, #ffffff 5%) 0%,
      color-mix(in oklab, var(--br-signal) 80%, #000000 8%) 100%
    );
    color: var(--br-signal-ink);
    box-shadow: 0 12px 28px -10px color-mix(in oklab, var(--br-signal) 45%, transparent);
  }

  .series-card[data-round='4'] .team-row {
    padding: 9px 10px;
    background: transparent;
    color: var(--br-signal-ink);
  }

  .series-card[data-round='4'] .team-row + .team-row {
    border-top: 2px solid color-mix(in oklab, var(--br-signal-ink) 18%, transparent);
  }

  .series-card[data-round='4'] .team-lost {
    filter: none;
    opacity: 0.72;
  }

  .series-card[data-round='4'] .wins {
    font-size: 25px;
  }

  .series-card[data-round='4'] .team-won .wins {
    color: var(--br-signal-ink);
  }

  .series-card[data-round='4'] .team-name {
    color: var(--br-signal-ink);
    font-size: 17px;
  }

  .series-card[data-round='4'] .seed {
    display: none;
  }

  .champion-banner {
    margin: 0;
    padding: 5px 8px;
    border-radius: 3px;
    background: var(--br-ink);
    color: var(--br-bg);
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 800;
    text-align: center;
    text-transform: uppercase;
  }

  .champion-pending {
    border: 1px solid var(--br-signal);
    background: var(--color-surface-2);
    color: var(--br-signal);
  }

  .awaiting {
    margin: 0;
    padding: 10px 6px;
    border: 1px dashed var(--br-line);
    border-radius: 4px;
    color: var(--br-muted);
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-align: center;
    text-transform: uppercase;
  }

  /* Narrow layout: conference/finals switcher with readable stacked cards. */
  @media (max-width: 1023px) {
    .bracket-mobile {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }

    .bracket-mobile-rounds {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .series-mobile {
      border-radius: 6px;
    }

    .series-mobile .team-row {
      gap: 0.45rem;
      padding: 10px 12px;
      font-size: 13px;
    }

    .series-mobile .team-name {
      font-size: 15px;
    }

    .series-mobile .wins {
      font-size: 19px;
    }

    .series-mobile .seed {
      font-size: 10px;
    }

    .series-mobile .team-logo-cell {
      width: 1.75rem;
      height: 1.75rem;
    }

    .series-mobile[data-round='4'] .team-row {
      padding: 12px;
    }

    .series-mobile[data-round='4'] .team-name {
      font-size: 17px;
    }

    .series-mobile[data-round='4'] .wins {
      font-size: 26px;
    }

    .bracket-mobile .champion-banner {
      padding: 8px 10px;
      font-size: 10px;
    }
  }

  @media (min-width: 1024px) {
    .bracket-desktop {
      display: block;
    }

    .bracket-mobile {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .series-card {
      transition: none;
    }
  }
</style>
