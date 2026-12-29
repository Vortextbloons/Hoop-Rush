<script lang="ts">
  import type { Snippet } from 'svelte';
  import { Trophy } from '@lucide/svelte';
  import {
    CAP_RUSH_CONFERENCE_ROUND_NAMES,
    type HoopRushManifest,
  } from '@hoop-rush/data-contracts';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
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

  type BracketVariant = 'standard' | 'broadcast';
  type TeamLogoSize = 'row' | 'champion';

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
    variant = 'standard',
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
    /** 'broadcast' renders the team-color-blocked card treatment with a highlighted Finals card. */
    variant?: BracketVariant;
    /** Explicit conference/order per series. Defaults to the Cap Rush slot scheme. */
    placementOf?: ((series: BracketSeries) => BracketPlacement | null) | null;
    /** Wins needed to close a series (e.g. a historical best-of-five first round). Defaults to four. */
    neededWinsOf?: ((series: BracketSeries) => number) | null;
    /** Explicit champion. Defaults to the Finals winner derived from `series`. */
    championTeamId?: string | null;
    /** Inline style (team color variables) applied to each team row in the broadcast variant. */
    teamStyleOf?: ((teamId: string) => string | null) | null;
    /** Custom team logo renderer; overrides the manifest logo in both variants. */
    teamLogo?: Snippet<[{ teamId: string; size: TeamLogoSize }]> | null;
    hideHeading?: boolean;
  } = $props();

  const broadcast = $derived(variant === 'broadcast');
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
  let selectedRound = $state<number | null>(null);
  let mobileConference = $state<'west' | 'east'>('west');
  let broadcastMobileView = $state<'west' | 'east' | 'finals'>('finals');
  const activeRound = $derived(selectedRound ?? latestRound);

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

  function broadcastRoundLabel(round: number, side: 'west' | 'east'): string {
    if (round === 1) return side === 'west' ? 'WEST R1' : 'EAST R1';
    if (round === 2) return 'SEMIS';
    return side === 'west' ? 'WCF' : 'ECF';
  }

  const mobileSeries = $derived(
    activeRound === 4 ? roundSeries(4, 'finals') : roundSeries(activeRound, mobileConference),
  );
  const broadcastFinals = $derived(roundSeries(4, 'finals'));
</script>

<Panel
  as="section"
  padding="none"
  class="bracket p-4 sm:p-6 {broadcast ? 'broadcast-variant' : ''}"
  aria-label={ariaLabel}
>
  {#if !hideHeading}
    <SectionHeading {eyebrow} {title} size="md">
      {#snippet actions()}
        {#if !broadcast}
          <SegmentedControl
            class="lg:hidden"
            label="Choose a playoff round"
            size="md"
            value={activeRound}
            onchange={(round) => (selectedRound = round)}
            options={roundNames.map((name, index) => ({ value: index + 1, label: name }))}
          />
        {/if}
      {/snippet}
    </SectionHeading>
  {/if}

  <div class="mt-4 hidden lg:block">
    {#if !broadcast}
      <div class="mb-2 grid grid-cols-[1fr_1fr_1fr_1.1fr_1fr_1fr_1fr] gap-2">
        <p class="bracket-side-label text-left">Western Conference</p>
        <span></span>
        <span></span>
        <p
          class="text-center font-mono text-[10px] font-bold tracking-[0.14em] text-accent uppercase"
        >
          Finals
        </p>
        <span></span>
        <span></span>
        <p class="bracket-side-label text-right">Eastern Conference</p>
      </div>
    {/if}
    <div
      class="grid grid-cols-[1fr_1fr_1fr_1.1fr_1fr_1fr_1fr] items-stretch gap-2 {broadcast
        ? 'broadcast-grid'
        : ''}"
    >
      {#each [1, 2, 3] as round (round)}
        {@const west = roundSeries(round, 'west')}
        <div class="bracket-col bracket-west">
          <p class="bracket-round-label">
            {broadcast ? broadcastRoundLabel(round, 'west') : roundNames[round - 1]}
          </p>
          <div class="bracket-col-body">
            {#each west as entry (entry.seriesId)}
              {@render seriesCard(entry, 'right')}
            {/each}
            {#if west.length === 0}
              <div class="awaiting">{broadcast ? 'TBD' : 'Awaiting'}</div>
            {/if}
          </div>
        </div>
      {/each}

      <div class="bracket-finals">
        {#if broadcast}
          <div class="bracket-finals-brand">
            <Trophy size={18} aria-hidden="true" />
            <span>FINALS</span>
          </div>
        {:else}
          <p class="bracket-round-label text-center">NBA Finals</p>
        {/if}
        {#if seriesAt(4, 0)}
          {@render seriesCard(seriesAt(4, 0) as BracketSeries, 'none')}
        {:else}
          <div class="awaiting">
            {broadcast ? 'Awaiting conference champions' : 'Conference champions meet here.'}
          </div>
        {/if}
        {#if broadcast}
          {#if championBanner !== null}
            <p class="champion-banner" class:champion-pending={championId === null}>
              {championBanner}
            </p>
          {/if}
        {:else}
          <div class="champion-plate" class:champion-live={championId !== null}>
            <p class="ui-label text-accent">Champion</p>
            {#if championId !== null}
              <div class="mt-2 flex min-w-0 flex-col items-center justify-center gap-1.5">
                {#if teamLogo !== null}
                  {@render teamLogo({ teamId: championId, size: 'champion' })}
                {:else if teamIdentityOf(championId) && manifest}
                  {@const identity = teamIdentityOf(championId)}
                  <TeamLogo
                    {manifest}
                    franchiseId={identity?.franchiseId ?? championId}
                    teamExternalId={identity?.teamExternalId ?? ''}
                    alt=""
                    className="h-8 w-8"
                  />
                {/if}
                <span class="champion-name font-display text-base font-extrabold uppercase">
                  {teamNameOf(championId)}
                </span>
              </div>
            {:else}
              <p class="mt-2 font-mono text-[9px] text-muted-foreground uppercase">Undecided</p>
            {/if}
          </div>
        {/if}
      </div>

      {#each [3, 2, 1] as round (round)}
        {@const east = roundSeries(round, 'east')}
        <div class="bracket-col bracket-east">
          <p class="bracket-round-label text-right">
            {broadcast ? broadcastRoundLabel(round, 'east') : roundNames[round - 1]}
          </p>
          <div class="bracket-col-body">
            {#each east as entry (entry.seriesId)}
              {@render seriesCard(entry, 'left')}
            {/each}
            {#if east.length === 0}
              <div class="awaiting">{broadcast ? 'TBD' : 'Awaiting'}</div>
            {/if}
          </div>
        </div>
      {/each}
    </div>
  </div>

  {#if broadcast}
    <div class="mt-4 flex flex-col gap-2 lg:hidden">
      <SegmentedControl
        class="w-full"
        label="Bracket conference"
        value={broadcastMobileView}
        onchange={(view) => (broadcastMobileView = view)}
        options={[
          { value: 'west', label: 'West' },
          { value: 'finals', label: 'Finals' },
          { value: 'east', label: 'East' },
        ]}
      />
      {#if broadcastMobileView === 'finals'}
        {#each broadcastFinals as entry (entry.seriesId)}
          {@render seriesCard(entry, 'none', true)}
        {/each}
        {#if broadcastFinals.length === 0}
          <p class="awaiting">Finals matchup pending conference rounds.</p>
        {:else if championId !== null}
          <p class="champion-banner">{teamNameOf(championId)} · Champions</p>
        {/if}
      {:else}
        {@const conf = broadcastMobileView}
        {#each [3, 2, 1] as round (round)}
          <p class="bracket-round-label">
            {round === 3
              ? conf === 'west'
                ? 'WESTERN CONFERENCE FINALS'
                : 'EASTERN CONFERENCE FINALS'
              : round === 2
                ? 'CONFERENCE SEMIFINALS'
                : 'FIRST ROUND'}
          </p>
          {@const mobileRound = roundSeries(round, conf)}
          {#each mobileRound as entry (entry.seriesId)}
            {@render seriesCard(entry, 'none', true)}
          {/each}
          {#if mobileRound.length === 0}
            <p class="awaiting">TBD</p>
          {/if}
        {/each}
      {/if}
    </div>
  {:else}
    <div class="mt-4 flex flex-col gap-2 lg:hidden">
      {#if activeRound !== 4}
        <SegmentedControl
          class="w-full"
          label="Choose a conference"
          value={mobileConference}
          onchange={(side) => (mobileConference = side)}
          options={[
            { value: 'west', label: 'West' },
            { value: 'east', label: 'East' },
          ]}
        />
      {/if}
      <p class="font-mono text-[10px] font-bold tracking-[0.12em] text-primary uppercase">
        {roundNames[activeRound - 1]}
      </p>
      {#each mobileSeries as entry (entry.seriesId)}
        {@render seriesCard(entry, 'none', true)}
      {/each}
      {#if activeRound === 4 && championId !== null}
        <div class="champion-plate mobile-champion">
          <p class="ui-label text-accent">Champion</p>
          <p class="champion-name font-display mt-1 text-xl font-extrabold uppercase">
            {teamNameOf(championId)}
          </p>
        </div>
      {/if}
      {#if mobileSeries.length === 0}
        <p
          class="rounded-xl border border-dashed border-line-soft p-3 text-xs text-muted-foreground"
        >
          Awaiting the previous round.
        </p>
      {/if}
    </div>
  {/if}
</Panel>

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
        class="absolute inset-0 z-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Open ${roundLabel(entry)}`}
        onclick={() => onSeriesSelect(entry)}
      ></button>
    {/if}
    <div class="relative z-10 pointer-events-none">
      {#each [entry.highTeamId, entry.lowTeamId] as teamId (teamId)}
        {@const identity = teamIdentityOf(teamId)}
        {@const won = winner === teamId}
        {@const lost = broadcast && winner !== null && !won}
        {@const isUser = userTeamId === teamId}
        {@const isFinals = entry.round === 4}
        <div
          class="team-row {won ? 'team-won' : ''} {isUser ? 'team-user' : ''} {lost
            ? 'team-lost'
            : ''}"
          style={broadcast ? (teamStyleOf?.(teamId) ?? undefined) : undefined}
        >
          <span class="seed">
            {broadcast ? `(${String(teamSeedOf(teamId))})` : teamSeedOf(teamId)}
          </span>
          {#if teamLogo !== null}
            <span class="team-logo-cell">{@render teamLogo({ teamId, size: 'row' })}</span>
          {:else if identity && manifest}
            <TeamLogo
              {manifest}
              franchiseId={identity.franchiseId}
              teamExternalId={identity.teamExternalId}
              alt=""
              className="h-4 w-4"
            />
          {:else}
            <span class="h-4 w-4 shrink-0 rounded-sm bg-surface-3" aria-hidden="true"></span>
          {/if}
          {#if onTeamSelect}
            <button
              type="button"
              class="team-name pointer-events-auto outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
              title={teamNameOf(teamId)}
              onclick={() => onTeamSelect(teamId)}
            >
              {mobile || !broadcast
                ? mobile
                  ? teamNameOf(teamId)
                  : shortNameOf(teamId)
                : isFinals
                  ? finalsNameOf(teamId)
                  : shortNameOf(teamId)}
            </button>
          {:else}
            <span class="team-name" title={teamNameOf(teamId)}>
              {mobile || !broadcast
                ? mobile
                  ? teamNameOf(teamId)
                  : shortNameOf(teamId)
                : isFinals
                  ? finalsNameOf(teamId)
                  : shortNameOf(teamId)}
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
  .bracket-side-label {
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--color-muted-foreground);
  }
  .bracket-col {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 6px;
  }
  .bracket-round-label {
    font-family: var(--font-mono);
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--color-muted-foreground);
  }
  .bracket-col-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: space-around;
    gap: 8px;
  }
  .bracket-finals {
    display: flex;
    min-width: 0;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    border-inline: 1px solid var(--color-line-soft);
    padding-inline: 6px;
  }
  .series-card {
    position: relative;
    border: 1px solid var(--color-line-soft);
    border-radius: 10px;
    background: var(--color-surface-1);
    padding: 8px;
    transition:
      border-color 180ms ease,
      background-color 180ms ease,
      transform 180ms ease;
  }
  .series-card:hover {
    border-color: var(--color-line-strong);
  }
  .series-user {
    border-color: color-mix(in srgb, var(--color-primary) 55%, transparent);
    background: color-mix(in srgb, var(--color-primary) 7%, var(--color-surface-1));
  }
  .series-selected {
    box-shadow: 0 0 0 1px var(--color-primary);
  }
  .series-mobile {
    padding: 12px;
  }
  .series-mobile .team-row {
    min-height: 40px;
    gap: 10px;
    font-size: 13px;
  }
  .series-mobile .seed {
    font-size: 10px;
  }
  .series-mobile .wins {
    font-size: 15px;
  }
  .team-row {
    display: flex;
    align-items: center;
    gap: 5px;
    padding-block: 2px;
    color: var(--color-muted-foreground);
    font-size: 10px;
  }
  .team-won {
    color: var(--color-foreground);
    font-weight: 700;
  }
  .team-won .wins {
    color: var(--color-accent);
  }
  .team-user .team-name {
    color: var(--color-primary);
    font-weight: 700;
  }
  .seed {
    width: 13px;
    flex-shrink: 0;
    text-align: center;
    font-family: var(--font-mono);
    font-size: 8px;
    font-variant-numeric: tabular-nums;
  }
  .team-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
    cursor: pointer;
  }
  .wins {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .awaiting {
    border: 1px dashed var(--color-line-soft);
    border-radius: 10px;
    padding: 10px;
    font-size: 9px;
    text-align: center;
    color: var(--color-muted-foreground);
  }
  .champion-plate {
    min-width: 0;
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
    padding: 10px;
    text-align: center;
  }
  .champion-name {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: break-word;
    text-wrap: balance;
    line-height: 1.15;
  }
  .mobile-champion {
    margin-top: 4px;
    padding: 16px;
  }
  .champion-live {
    animation: champion-in 420ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
  .connector-right::after,
  .connector-left::after {
    content: '';
    position: absolute;
    top: 50%;
    width: 8px;
    height: 1px;
    background: var(--color-line-strong);
  }
  .connector-right::after {
    right: -9px;
  }
  .connector-left::after {
    left: -9px;
  }
  @keyframes champion-in {
    from {
      transform: scale(0.97);
      opacity: 0;
    }
    to {
      transform: none;
      opacity: 1;
    }
  }

  /* Broadcast variant: team-color-blocked rows converging on a highlighted Finals card. */
  :global(.broadcast-variant) {
    background:
      radial-gradient(60% 80% at 50% 45%, rgb(25 104 184 / 0.14) 0%, transparent 72%), #101218;
  }
  :global(.broadcast-variant) .broadcast-grid {
    min-height: 21rem;
  }
  :global(.broadcast-variant) .series-card {
    padding: 0;
    overflow: hidden;
    border-radius: 4px;
    border-color: rgb(255 255 255 / 0.14);
    background: #1a1c24;
    box-shadow: 0 4px 12px -6px rgb(0 0 0 / 0.75);
  }
  :global(.broadcast-variant) .series-user {
    border-color: #d4f536;
    box-shadow: 0 0 0 1px #d4f536;
    background: #1a1c24;
  }
  :global(.broadcast-variant) .team-row {
    padding: 5px 6px;
    color: #f8f9fb;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--bracket-team-primary, #232633) 72%, #11131a) 0%,
      color-mix(in oklab, var(--bracket-team-primary, #232633) 34%, #151720) 100%
    );
  }
  :global(.broadcast-variant) .team-row + .team-row {
    border-top: 1px solid rgb(255 255 255 / 0.14);
  }
  :global(.broadcast-variant) .team-lost {
    filter: grayscale(0.65) brightness(0.62);
  }
  :global(.broadcast-variant) .team-won .wins {
    color: #d4f536;
  }
  :global(.broadcast-variant) .team-user .team-name {
    color: #ffffff;
  }
  :global(.broadcast-variant) .wins {
    font-family: var(--font-display);
    font-size: 17px;
    font-weight: 800;
    line-height: 1;
  }
  :global(.broadcast-variant) .seed {
    width: auto;
    color: rgb(255 255 255 / 0.72);
    font-size: 8px;
    font-weight: 700;
  }
  :global(.broadcast-variant) .team-name {
    font-family: var(--font-display);
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
    text-transform: uppercase;
  }
  :global(.broadcast-variant) .team-logo-cell {
    display: inline-flex;
    flex: none;
  }
  /* West / neutral rows: wins | (seed) ABBR | logo */
  :global(.broadcast-variant) .series-card:not(.connector-left) .team-row .wins {
    order: -3;
  }
  :global(.broadcast-variant) .series-card:not(.connector-left) .team-row .seed {
    order: -2;
  }
  :global(.broadcast-variant) .series-card:not(.connector-left) .team-row .team-name {
    order: -1;
  }
  /* East rows mirror: logo | (seed) ABBR | wins */
  :global(.broadcast-variant) .connector-left .team-row .team-logo-cell {
    order: -3;
  }
  :global(.broadcast-variant) .connector-left .team-row .seed {
    order: -2;
  }
  :global(.broadcast-variant) .connector-left .team-row .team-name {
    order: -1;
    text-align: right;
  }
  :global(.broadcast-variant) .series-mobile {
    padding: 0;
  }
  :global(.broadcast-variant) .series-mobile .team-row {
    min-height: 0;
    gap: 5px;
    font-size: 10px;
  }
  :global(.broadcast-variant) .bracket-finals {
    border-inline: 0;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] {
    border: 2px solid #f4f758;
    border-radius: 4px;
    background: linear-gradient(180deg, #dde628 0%, #c8d21e 100%);
    color: #0b0d10;
    box-shadow: 0 12px 28px -10px rgb(221 230 40 / 0.35);
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .team-row {
    padding: 9px 10px;
    background: transparent;
    color: #0b0d10;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .team-row + .team-row {
    border-top: 2px solid rgb(11 13 16 / 0.18);
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .team-lost {
    filter: none;
    opacity: 0.72;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .wins {
    font-size: 25px;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .team-won .wins {
    color: #0b0d10;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .team-name {
    font-size: 17px;
  }
  :global(.broadcast-variant) .series-card[data-round='4'] .seed {
    display: none;
  }
  .bracket-finals-brand {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 25px;
    font-style: italic;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-shadow: 0 2px 12px rgb(0 0 0 / 0.65);
  }
  .champion-banner {
    margin: 0;
    padding: 5px 8px;
    border-radius: 3px;
    background: #ffffff;
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 9px;
    font-weight: 800;
    text-align: center;
    text-transform: uppercase;
  }
  .champion-pending {
    background: #1a1c24;
    border: 1px solid #d4f536;
    color: #d4f536;
  }

  @media (prefers-reduced-motion: reduce) {
    .champion-live {
      animation: none;
    }
    .series-card {
      transition: none;
    }
  }
</style>
