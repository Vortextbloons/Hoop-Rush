<script lang="ts">
  import type { RewritePlayoffSeries, RewriteScenario } from '@hoop-rush/data-contracts';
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

  const rounds = [
    { round: 1, label: 'First Round' },
    { round: 2, label: 'Conference Semifinals' },
    { round: 3, label: 'Conference Finals' },
    { round: 4, label: 'Finals' },
  ] as const;

  function winsOf(seriesEntry: RewritePlayoffSeries, teamId: string): number {
    return seriesEntry.games.filter((game) => game.winnerTeamId === teamId).length;
  }

  function seriesWinner(seriesEntry: RewritePlayoffSeries): string | null {
    const highWins = winsOf(seriesEntry, seriesEntry.highTeamId);
    const lowWins = winsOf(seriesEntry, seriesEntry.lowTeamId);
    const highSeed = seriesEntry.highSeed;
    const lowSeed = seriesEntry.lowSeed;
    const needed = seriesEntry.round === 1 && scenario.firstRoundBestOf === 5 ? 3 : 4;
    if (highWins >= needed) return seriesEntry.highTeamId;
    if (lowWins >= needed) return seriesEntry.lowTeamId;
    void highSeed;
    void lowSeed;
    return null;
  }

  function seriesForRound(round: number): RewritePlayoffSeries[] {
    return [...series]
      .filter((entry) => entry.round === round)
      .sort((left, right) => left.seriesSlot - right.seriesSlot);
  }
</script>

<div class="rw-bracket" style={themeVars(scenario)} aria-label="Playoff bracket">
  {#each rounds as round (round.round)}
    {@const entries = seriesForRound(round.round)}
    <section class="rw-bracket-round" aria-label={round.label}>
      <h4 class="rw-bracket-round-title">{round.label}</h4>
      {#if entries.length === 0}
        <p class="rw-bracket-empty">Awaiting winners</p>
      {:else}
        <div class="rw-bracket-series-list">
          {#each entries as entry (entry.seriesId)}
            {@const high = teamOf(scenario, entry.highTeamId)}
            {@const low = teamOf(scenario, entry.lowTeamId)}
            {@const highWins = winsOf(entry, entry.highTeamId)}
            {@const lowWins = winsOf(entry, entry.lowTeamId)}
            {@const winner = seriesWinner(entry)}
            <div
              class="rw-bracket-series"
              data-user={entry.highTeamId === scenario.teamId || entry.lowTeamId === scenario.teamId
                ? 'true'
                : undefined}
            >
              <div
                class="rw-bracket-team"
                data-won={winner === entry.highTeamId || undefined}
                style={teamAccentStyle(high)}
              >
                <span class="rw-bracket-seed">{entry.highSeed}</span>
                <RewriteTeamLogo team={high} seasonKey={scenario.seasonKey} size="xs" />
                <span class="rw-bracket-abbr">{high.abbreviation}</span>
                <span class="rw-bracket-name">{high.displayName}</span>
                <span class="rw-bracket-wins">{highWins}</span>
              </div>
              <div
                class="rw-bracket-team"
                data-won={winner === entry.lowTeamId || undefined}
                style={teamAccentStyle(low)}
              >
                <span class="rw-bracket-seed">{entry.lowSeed}</span>
                <RewriteTeamLogo team={low} seasonKey={scenario.seasonKey} size="xs" />
                <span class="rw-bracket-abbr">{low.abbreviation}</span>
                <span class="rw-bracket-name">{low.displayName}</span>
                <span class="rw-bracket-wins">{lowWins}</span>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </section>
  {/each}
  {#if championTeamId !== null}
    {@const champion = teamOf(scenario, championTeamId)}
    <div class="rw-bracket-champion">
      <span class="rw-kicker">Champion</span>
      <strong>{champion.displayName}</strong>
    </div>
  {/if}
</div>

<style>
  .rw-kicker {
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-bracket {
    display: grid;
    gap: 0.85rem;
  }

  @media (min-width: 860px) {
    .rw-bracket {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      align-items: start;
    }
  }

  .rw-bracket-round {
    display: grid;
    gap: 0.5rem;
  }

  .rw-bracket-round-title {
    margin: 0;
    color: #a8b5c2;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .rw-bracket-empty {
    margin: 0;
    padding: 0.65rem;
    border: 1px dashed #2b3946;
    border-radius: 0.45rem;
    color: #6f8090;
    font-size: 0.72rem;
  }

  .rw-bracket-series-list {
    display: grid;
    gap: 0.45rem;
  }

  .rw-bracket-series {
    overflow: hidden;
    border: 1px solid #24313d;
    border-radius: 0.5rem;
    background: #0e151c;
  }

  .rw-bracket-series[data-user='true'] {
    border-color: color-mix(in oklab, var(--rw-accent) 60%, #24313d);
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--rw-accent) 22%, transparent);
  }

  .rw-bracket-team {
    display: grid;
    grid-template-columns: 1.1rem 1.35rem 1.9rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.35rem;
    padding: 0.38rem 0.45rem 0.38rem 0.35rem;
    color: #aab7c4;
    font-size: 0.72rem;
    box-shadow: inset 3px 0 0 color-mix(in oklab, var(--rw-team-primary) 78%, white 6%);
  }

  .rw-bracket-team + .rw-bracket-team {
    border-top: 1px solid #1d2832;
  }

  .rw-bracket-team[data-won='true'] {
    color: #f5f1e8;
    background: color-mix(in oklab, var(--rw-team-primary) 16%, #0e151c);
  }

  .rw-bracket-seed {
    color: #748595;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    text-align: center;
  }

  .rw-bracket-abbr {
    font-family: var(--font-display);
    font-size: 0.86rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-bracket-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-bracket-wins {
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-bracket-champion {
    display: grid;
    align-content: center;
    gap: 0.2rem;
    padding: 0.85rem;
    border: 1px solid color-mix(in oklab, #e7b04b 50%, #24313d);
    border-radius: 0.55rem;
    background: rgb(231 176 75 / 0.07);
  }

  .rw-bracket-champion strong {
    color: #f6d99e;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
</style>
