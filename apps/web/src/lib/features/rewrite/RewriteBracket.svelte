<script lang="ts">
  import type { RewritePlayoffSeries, RewriteScenario } from '@hoop-rush/data-contracts';
  import { Trophy } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import { teamAccentStyle, teamOf, themeVars } from './rewrite-presentation.js';

  let {
    scenario,
    series,
    championTeamId = null,
  }: {
    scenario: RewriteScenario;
    series: readonly RewritePlayoffSeries[];
    championTeamId?: string | null;
  } = $props();

  let mobileView = $state<'west' | 'east' | 'finals'>('finals');

  function winsOf(seriesEntry: RewritePlayoffSeries, teamId: string): number {
    return seriesEntry.games.filter((game) => game.winnerTeamId === teamId).length;
  }

  function seriesWinner(seriesEntry: RewritePlayoffSeries): string | null {
    const needed = seriesEntry.round === 1 && scenario.firstRoundBestOf === 5 ? 3 : 4;
    if (winsOf(seriesEntry, seriesEntry.highTeamId) >= needed) return seriesEntry.highTeamId;
    if (winsOf(seriesEntry, seriesEntry.lowTeamId) >= needed) return seriesEntry.lowTeamId;
    return null;
  }

  function confOf(teamId: string): 'east' | 'west' {
    return teamOf(scenario, teamId).conference;
  }

  function byRoundAndConf(round: number, conf: 'west' | 'east'): RewritePlayoffSeries[] {
    return series
      .filter((entry) => entry.round === round && confOf(entry.highTeamId) === conf)
      .sort((a, b) => a.seriesSlot - b.seriesSlot);
  }

  const westR1 = $derived(byRoundAndConf(1, 'west'));
  const westR2 = $derived(byRoundAndConf(2, 'west'));
  const westCF = $derived(byRoundAndConf(3, 'west'));
  const eastR1 = $derived(byRoundAndConf(1, 'east'));
  const eastR2 = $derived(byRoundAndConf(2, 'east'));
  const eastCF = $derived(byRoundAndConf(3, 'east'));
  const finals = $derived(series.find((entry) => entry.round === 4) ?? null);
  const champion = $derived(championTeamId ? teamOf(scenario, championTeamId) : null);

  function isUserSeries(entry: RewritePlayoffSeries): boolean {
    return entry.highTeamId === scenario.teamId || entry.lowTeamId === scenario.teamId;
  }
</script>

{#snippet SeriesBox(entry: RewritePlayoffSeries, flip: boolean = false)}
  {@const high = teamOf(scenario, entry.highTeamId)}
  {@const low = teamOf(scenario, entry.lowTeamId)}
  {@const highWins = winsOf(entry, entry.highTeamId)}
  {@const lowWins = winsOf(entry, entry.lowTeamId)}
  {@const winner = seriesWinner(entry)}
  <article
    class="rw-b-series"
    data-user={isUserSeries(entry) ? 'true' : undefined}
    data-flip={flip ? 'true' : undefined}
  >
    <div
      class="rw-b-team"
      data-won={winner === entry.highTeamId ? 'true' : undefined}
      data-lost={winner !== null && winner !== entry.highTeamId ? 'true' : undefined}
      style={teamAccentStyle(high)}
      title={high.displayName}
    >
      <span class="rw-b-wins">{highWins}</span>
      <span class="rw-b-id">
        <em class="rw-b-seed">({entry.highSeed})</em>
        <strong class="rw-b-abbr">{high.abbreviation}</strong>
      </span>
      <RewriteTeamLogo team={high} seasonKey={scenario.seasonKey} size="xs" />
    </div>
    <div
      class="rw-b-team"
      data-won={winner === entry.lowTeamId ? 'true' : undefined}
      data-lost={winner !== null && winner !== entry.lowTeamId ? 'true' : undefined}
      style={teamAccentStyle(low)}
      title={low.displayName}
    >
      <span class="rw-b-wins">{lowWins}</span>
      <span class="rw-b-id">
        <em class="rw-b-seed">({entry.lowSeed})</em>
        <strong class="rw-b-abbr">{low.abbreviation}</strong>
      </span>
      <RewriteTeamLogo team={low} seasonKey={scenario.seasonKey} size="xs" />
    </div>
  </article>
{/snippet}

<div class="rw-bracket-shell" style={themeVars(scenario)} aria-label="Playoff bracket">
  <!-- Mobile Conference Switcher -->
  <div class="rw-b-mobile-nav">
    <SegmentedControl
      label="Bracket conference"
      value={mobileView}
      options={[
        { value: 'west', label: 'West' },
        { value: 'finals', label: 'Finals' },
        { value: 'east', label: 'East' },
      ]}
      onchange={(v) => (mobileView = v)}
    />
  </div>

  <!-- Desktop Symmetrical Converging Bracket (Screenshot 3!) -->
  <div class="rw-b-desktop">
    <!-- WEST R1 -->
    <div class="rw-b-col" aria-label="Western Conference First Round">
      <h4 class="rw-b-col-head">WEST R1</h4>
      <div class="rw-b-stack">
        {#each westR1 as entry (entry.seriesId)}
          {@render SeriesBox(entry, false)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>

    <!-- WEST SEMIS -->
    <div class="rw-b-col" aria-label="Western Conference Semifinals">
      <h4 class="rw-b-col-head">SEMIS</h4>
      <div class="rw-b-stack rw-b-stack-2">
        {#each westR2 as entry (entry.seriesId)}
          {@render SeriesBox(entry, false)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>

    <!-- WEST FINALS -->
    <div class="rw-b-col" aria-label="Western Conference Finals">
      <h4 class="rw-b-col-head">WCF</h4>
      <div class="rw-b-stack rw-b-stack-1">
        {#each westCF as entry (entry.seriesId)}
          {@render SeriesBox(entry, false)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>

    <!-- CENTER FINALS (Signature Electric Yellow/Gold Block from Screenshot 3!) -->
    <div class="rw-b-center" aria-label="Championship Finals">
      <div class="rw-b-finals-brand">
        <Trophy size={18} aria-hidden="true" />
        <span>FINALS</span>
      </div>

      {#if finals !== null}
        {@const high = teamOf(scenario, finals.highTeamId)}
        {@const low = teamOf(scenario, finals.lowTeamId)}
        {@const highWins = winsOf(finals, finals.highTeamId)}
        {@const lowWins = winsOf(finals, finals.lowTeamId)}
        {@const winner = seriesWinner(finals)}
        <div class="rw-b-finals-card">
          <div class="rw-b-finals-row" data-won={winner === finals.highTeamId ? 'true' : undefined}>
            <strong class="rw-b-finals-score">{highWins}</strong>
            <span class="rw-b-finals-name">{high.displayName.split(' ').at(-1)}</span>
            <RewriteTeamLogo team={high} seasonKey={scenario.seasonKey} size="md" />
          </div>
          <div class="rw-b-finals-divider" aria-hidden="true"></div>
          <div class="rw-b-finals-row" data-won={winner === finals.lowTeamId ? 'true' : undefined}>
            <strong class="rw-b-finals-score">{lowWins}</strong>
            <span class="rw-b-finals-name">{low.displayName.split(' ').at(-1)}</span>
            <RewriteTeamLogo team={low} seasonKey={scenario.seasonKey} size="md" />
          </div>
        </div>
        {#if champion !== null}
          <p class="rw-b-finals-banner">
            {champion.displayName} win series {Math.max(highWins, lowWins)}–{Math.min(
              highWins,
              lowWins,
            )}
          </p>
        {:else}
          <p class="rw-b-finals-banner rw-b-finals-live">Series in progress</p>
        {/if}
      {:else}
        <div class="rw-b-finals-card rw-b-finals-empty">
          <span>AWAITING CONFERENCE CHAMPIONS</span>
        </div>
      {/if}
    </div>

    <!-- EAST FINALS -->
    <div class="rw-b-col" aria-label="Eastern Conference Finals">
      <h4 class="rw-b-col-head">ECF</h4>
      <div class="rw-b-stack rw-b-stack-1">
        {#each eastCF as entry (entry.seriesId)}
          {@render SeriesBox(entry, true)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>

    <!-- EAST SEMIS -->
    <div class="rw-b-col" aria-label="Eastern Conference Semifinals">
      <h4 class="rw-b-col-head">SEMIS</h4>
      <div class="rw-b-stack rw-b-stack-2">
        {#each eastR2 as entry (entry.seriesId)}
          {@render SeriesBox(entry, true)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>

    <!-- EAST R1 -->
    <div class="rw-b-col" aria-label="Eastern Conference First Round">
      <h4 class="rw-b-col-head">EAST R1</h4>
      <div class="rw-b-stack">
        {#each eastR1 as entry (entry.seriesId)}
          {@render SeriesBox(entry, true)}
        {:else}
          <p class="rw-b-wait">TBD</p>
        {/each}
      </div>
    </div>
  </div>

  <!-- Mobile Stacked View -->
  <div class="rw-b-mobile">
    {#if mobileView === 'finals'}
      <div class="rw-b-m-group">
        <div class="rw-b-finals-brand">
          <Trophy size={16} aria-hidden="true" /><span>FINALS</span>
        </div>
        {#if finals !== null}
          {@const high = teamOf(scenario, finals.highTeamId)}
          {@const low = teamOf(scenario, finals.lowTeamId)}
          {@const highWins = winsOf(finals, finals.highTeamId)}
          {@const lowWins = winsOf(finals, finals.lowTeamId)}
          <div class="rw-b-finals-card">
            <div
              class="rw-b-finals-row"
              data-won={seriesWinner(finals) === finals.highTeamId ? 'true' : undefined}
            >
              <strong class="rw-b-finals-score">{highWins}</strong>
              <span class="rw-b-finals-name">{high.displayName}</span>
              <RewriteTeamLogo team={high} seasonKey={scenario.seasonKey} size="sm" />
            </div>
            <div class="rw-b-finals-divider" aria-hidden="true"></div>
            <div
              class="rw-b-finals-row"
              data-won={seriesWinner(finals) === finals.lowTeamId ? 'true' : undefined}
            >
              <strong class="rw-b-finals-score">{lowWins}</strong>
              <span class="rw-b-finals-name">{low.displayName}</span>
              <RewriteTeamLogo team={low} seasonKey={scenario.seasonKey} size="sm" />
            </div>
          </div>
          {#if champion !== null}
            <p class="rw-b-finals-banner">{champion.displayName} · Champions</p>
          {/if}
        {:else}
          <p class="rw-b-wait">Finals matchup pending conference rounds.</p>
        {/if}
      </div>
    {:else}
      {@const conf = mobileView}
      {@const r1 = conf === 'west' ? westR1 : eastR1}
      {@const r2 = conf === 'west' ? westR2 : eastR2}
      {@const cf = conf === 'west' ? westCF : eastCF}
      <div class="rw-b-m-group">
        <h4 class="rw-b-col-head">{conf === 'west' ? 'WEST' : 'EAST'} CONFERENCE FINALS</h4>
        <div class="rw-b-stack">
          {#each cf as entry (entry.seriesId)}{@render SeriesBox(entry, false)}{:else}<p
              class="rw-b-wait"
            >
              TBD
            </p>{/each}
        </div>
        <h4 class="rw-b-col-head">CONFERENCE SEMIFINALS</h4>
        <div class="rw-b-stack">
          {#each r2 as entry (entry.seriesId)}{@render SeriesBox(entry, false)}{:else}<p
              class="rw-b-wait"
            >
              TBD
            </p>{/each}
        </div>
        <h4 class="rw-b-col-head">FIRST ROUND</h4>
        <div class="rw-b-stack">
          {#each r1 as entry (entry.seriesId)}{@render SeriesBox(entry, false)}{:else}<p
              class="rw-b-wait"
            >
              TBD
            </p>{/each}
        </div>
      </div>
    {/if}
  </div>
</div>

<style>
  .rw-bracket-shell {
    display: grid;
    gap: 0.75rem;
    padding: 0.85rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background:
      radial-gradient(60% 80% at 50% 45%, rgb(25 104 184 / 0.14) 0%, transparent 72%), #101218;
  }

  .rw-b-mobile-nav {
    display: flex;
    justify-content: center;
  }

  .rw-b-desktop {
    display: none;
  }

  .rw-b-mobile {
    display: block;
  }

  @media (min-width: 1080px) {
    .rw-b-mobile-nav,
    .rw-b-mobile {
      display: none;
    }
    .rw-b-desktop {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) minmax(
          11.5rem,
          1.3fr
        ) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);
      gap: 0.55rem;
      align-items: stretch;
      min-height: 21rem;
    }
  }

  .rw-b-col {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    min-width: 0;
  }

  .rw-b-col-head {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-align: center;
  }

  .rw-b-stack {
    display: flex;
    flex-direction: column;
    justify-content: space-around;
    gap: 0.45rem;
    flex: 1;
  }

  .rw-b-wait {
    margin: 0;
    padding: 0.65rem 0.5rem;
    border: 1px dashed var(--rw-line);
    border-radius: 0.2rem;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    text-align: center;
  }

  /* Series Card (Screenshot 3 style: color-blocked team bars + crisp score) */
  .rw-b-series {
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.18rem;
    background: #1a1c24;
    box-shadow: 0 4px 12px -6px rgb(0 0 0 / 0.75);
  }

  .rw-b-series[data-user='true'] {
    border-color: var(--rw-lime);
    box-shadow: 0 0 0 1px var(--rw-lime);
  }

  .rw-b-team {
    display: grid;
    grid-template-columns: 1.3rem minmax(0, 1fr) 1.45rem;
    align-items: center;
    gap: 0.3rem;
    padding: 0.32rem 0.38rem;
    background: linear-gradient(
      90deg,
      color-mix(in oklab, var(--rw-team-primary) 72%, #11131a) 0%,
      color-mix(in oklab, var(--rw-team-primary) 34%, #151720) 100%
    );
    color: #f8f9fb;
  }

  .rw-b-series[data-flip='true'] .rw-b-team {
    grid-template-columns: 1.45rem minmax(0, 1fr) 1.3rem;
  }

  .rw-b-series[data-flip='true'] .rw-b-wins {
    order: 3;
    text-align: right;
  }

  .rw-b-series[data-flip='true'] .rw-b-id {
    order: 2;
    justify-content: flex-end;
  }

  .rw-b-series[data-flip='true'] :global(.rw-logo) {
    order: 1;
  }

  .rw-b-team + .rw-b-team {
    border-top: 1px solid rgb(255 255 255 / 0.14);
  }

  .rw-b-team[data-lost='true'] {
    filter: grayscale(0.65) brightness(0.62);
  }

  .rw-b-team[data-won='true'] .rw-b-wins {
    color: #d4f536;
  }

  .rw-b-wins {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .rw-b-id {
    display: inline-flex;
    align-items: baseline;
    gap: 0.22rem;
    min-width: 0;
  }

  .rw-b-seed {
    color: rgb(255 255 255 / 0.72);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 700;
  }

  .rw-b-abbr {
    font-family: var(--font-display);
    font-size: 0.88rem;
    font-weight: 800;
    letter-spacing: 0.04em;
    line-height: 1;
  }

  /* CENTER ELECTRIC YELLOW FINALS BLOCK (Screenshot 3!) */
  .rw-b-center {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 0.65rem;
    padding-inline: 0.15rem;
  }

  .rw-b-finals-brand {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-style: italic;
    font-weight: 800;
    letter-spacing: 0.06em;
    text-shadow: 0 2px 12px rgb(0 0 0 / 0.65);
  }

  .rw-b-finals-card {
    overflow: hidden;
    border: 2px solid #f4f758;
    border-radius: 0.2rem;
    background: linear-gradient(180deg, #dde628 0%, #c8d21e 100%);
    color: #0b0d10;
    box-shadow: 0 12px 28px -10px rgb(221 230 40 / 0.35);
  }

  .rw-b-finals-empty {
    padding: 1.4rem 0.75rem;
    background: #1a1c24;
    border-color: var(--rw-line-strong);
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    text-align: center;
  }

  .rw-b-finals-row {
    display: grid;
    grid-template-columns: 1.8rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.4rem;
    padding: 0.55rem 0.65rem;
  }

  .rw-b-finals-divider {
    height: 2px;
    background: rgb(11 13 16 / 0.18);
  }

  .rw-b-finals-score {
    font-family: var(--font-display);
    font-size: 1.55rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-b-finals-name {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-b-finals-row[data-won='true'] {
    background: rgb(255 255 255 / 0.28);
  }

  .rw-b-finals-banner {
    margin: 0;
    padding: 0.32rem 0.5rem;
    border-radius: 0.16rem;
    background: #ffffff;
    color: #0b0d10;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    text-align: center;
    text-transform: uppercase;
  }

  .rw-b-finals-live {
    background: #1a1c24;
    border: 1px solid var(--rw-lime);
    color: var(--rw-lime);
  }

  .rw-b-m-group {
    display: grid;
    gap: 0.6rem;
  }
</style>
