<script lang="ts">
  import type {
    UniverseGameBoxScoreLine,
    UniverseGameCoachingNote,
    FranchiseUniverseTeam,
  } from '@hoop-rush/data-contracts';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import {
    nextPlayerStatsSort,
    sortPlayerStatRows,
    type PlayerStatColumn,
    type PlayerStatsSort,
    type PlayerStatsTotals,
  } from '#lib/components/player-stats-table.js';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import { isDarkLogoTeam, teamColorsOf, teamIdentityOf } from './universe-presentation.js';

  let {
    awayTeam,
    homeTeam,
    awayPoints,
    homePoints,
    overtimePeriods = 0,
    userTeamId,
    seasonKey,
    gameLabel,
    boxScore = null,
    coachingNotes = [],
    surface = 'none',
  }: {
    awayTeam: FranchiseUniverseTeam;
    homeTeam: FranchiseUniverseTeam;
    awayPoints: number;
    homePoints: number;
    overtimePeriods?: number;
    userTeamId: string;
    seasonKey: string;
    gameLabel: string;
    boxScore?: readonly UniverseGameBoxScoreLine[] | null;
    coachingNotes?: readonly UniverseGameCoachingNote[];
    surface?: 'panel' | 'none';
  } = $props();

  type Side = 'away' | 'home';

  const defaultSide = $derived<Side>(homeTeam.teamId === userTeamId ? 'home' : 'away');
  let chosenSide = $state<Side | null>(null);
  const side = $derived<Side>(chosenSide ?? defaultSide);

  let sort = $state<PlayerStatsSort>({ key: 'pts', dir: 'desc' });

  const hasBoxScore = $derived(boxScore !== null && boxScore !== undefined && boxScore.length > 0);
  const awayLines = $derived((boxScore ?? []).filter((line) => line.teamId === awayTeam.teamId));
  const homeLines = $derived((boxScore ?? []).filter((line) => line.teamId === homeTeam.teamId));
  const activeLines = $derived(side === 'home' ? homeLines : awayLines);
  const activeTeam = $derived(side === 'home' ? homeTeam : awayTeam);

  const awayWon = $derived(awayPoints > homePoints);
  const homeWon = $derived(homePoints > awayPoints);
  const otBadge = $derived(overtimePeriods <= 0 ? null : overtimePeriods === 1 ? 'OT' : `${String(overtimePeriods)}OT`);

  function formatMinutes(seconds: number): string {
    const wholeSeconds = Math.max(0, Math.round(seconds));
    const minutes = Math.floor(wholeSeconds / 60);
    const rem = wholeSeconds % 60;
    return `${String(minutes)}:${String(rem).padStart(2, '0')}`;
  }

  function shotLine(made: number, attempts: number): string {
    return `${String(made)}–${String(attempts)}`;
  }

  const columns: readonly PlayerStatColumn<UniverseGameBoxScoreLine>[] = [
    { key: 'min', label: 'MIN', value: (row) => formatMinutes(row.seconds), sortValue: (row) => row.seconds, align: 'end' },
    {
      key: 'pts',
      label: 'PTS',
      value: (row) => row.points,
      sortValue: (row) => row.points,
      align: 'end',
      cellClass: 'font-bold text-[var(--hs-ink)]',
    },
    { key: 'reb', label: 'REB', value: (row) => row.rebounds, sortValue: (row) => row.rebounds, align: 'end' },
    { key: 'ast', label: 'AST', value: (row) => row.assists, sortValue: (row) => row.assists, align: 'end' },
    { key: 'stl', label: 'STL', value: (row) => row.steals, sortValue: (row) => row.steals, align: 'end', hideBelow: 'sm' },
    { key: 'blk', label: 'BLK', value: (row) => row.blocks, sortValue: (row) => row.blocks, align: 'end', hideBelow: 'sm' },
    { key: 'tov', label: 'TO', value: (row) => row.turnovers, sortValue: (row) => row.turnovers, align: 'end', hideBelow: 'sm' },
    {
      key: 'fg',
      label: 'FG',
      value: (row) => shotLine(row.fgm, row.fga),
      sortValue: (row) => (row.fga > 0 ? row.fgm / row.fga : -1),
      align: 'end',
    },
    {
      key: 'tp',
      label: '3PT',
      value: (row) => shotLine(row.tpm, row.tpa),
      sortValue: (row) => (row.tpa > 0 ? row.tpm / row.tpa : -1),
      align: 'end',
      hideBelow: 'md',
    },
    {
      key: 'ft',
      label: 'FT',
      value: (row) => shotLine(row.ftm, row.fta),
      sortValue: (row) => (row.fta > 0 ? row.ftm / row.fta : -1),
      align: 'end',
      hideBelow: 'md',
    },
  ];

  const sortedRows = $derived(
    sortPlayerStatRows(
      activeLines,
      columns,
      sort,
      (left, right) => right.seconds - left.seconds || left.displayName.localeCompare(right.displayName),
    ),
  );

  const totals = $derived.by(() => {
    const sum = {
      seconds: 0,
      points: 0,
      rebounds: 0,
      assists: 0,
      steals: 0,
      blocks: 0,
      turnovers: 0,
      fgm: 0,
      fga: 0,
      tpm: 0,
      tpa: 0,
      ftm: 0,
      fta: 0,
    };
    for (const row of activeLines) {
      sum.seconds += row.seconds;
      sum.points += row.points;
      sum.rebounds += row.rebounds;
      sum.assists += row.assists;
      sum.steals += row.steals;
      sum.blocks += row.blocks;
      sum.turnovers += row.turnovers;
      sum.fgm += row.fgm;
      sum.fga += row.fga;
      sum.tpm += row.tpm;
      sum.tpa += row.tpa;
      sum.ftm += row.ftm;
      sum.fta += row.fta;
    }
    return sum;
  });

  const totalsRow = $derived<PlayerStatsTotals<UniverseGameBoxScoreLine>>({
    label: `${activeTeam.abbreviation} Totals`,
    value: (column) => {
      switch (column.key) {
        case 'min':
          return formatMinutes(totals.seconds);
        case 'pts':
          return totals.points;
        case 'reb':
          return totals.rebounds;
        case 'ast':
          return totals.assists;
        case 'stl':
          return totals.steals;
        case 'blk':
          return totals.blocks;
        case 'tov':
          return totals.turnovers;
        case 'fg':
          return shotLine(totals.fgm, totals.fga);
        case 'tp':
          return shotLine(totals.tpm, totals.tpa);
        case 'ft':
          return shotLine(totals.ftm, totals.fta);
        default:
          return '';
      }
    },
  });

  const awayAccent = $derived(teamColorsOf(awayTeam.teamId).primary);
  const homeAccent = $derived(teamColorsOf(homeTeam.teamId).primary);

  function handleSort(column: PlayerStatColumn<UniverseGameBoxScoreLine>): void {
    sort = nextPlayerStatsSort(columns, sort, column.key);
  }
</script>

<div class="hs-box" style="--ui-stats-line:var(--hs-line);--ui-stats-row-line:var(--hs-line-soft);--ui-stats-muted:var(--hs-muted);">
  <div class="hs-box-board">
    <div
      class="hs-box-side"
      data-winner={awayWon ? 'true' : undefined}
      data-user={awayTeam.teamId === userTeamId ? 'true' : undefined}
      style={`--team-accent:${awayAccent}`}
    >
      <span class={['shrink-0', isDarkLogoTeam(awayTeam.teamId) && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(awayTeam)} {seasonKey} size="sm" />
      </span>
      <div class="min-w-0">
        <span class="block truncate font-display text-lg leading-none font-extrabold uppercase">
          {awayTeam.abbreviation}
        </span>
        <span class="block truncate hs-type-label text-[var(--hs-muted)]">Away</span>
      </div>
      <strong class="hs-box-score-num font-extrabold tabular-nums text-[var(--hs-ink)]">{awayPoints}</strong>
    </div>

    <div class="hs-box-mid grid text-center whitespace-nowrap">
      <span class="hs-type-label font-semibold text-[var(--hs-muted)]">{gameLabel}</span>
      <div class="flex items-center gap-1.5">
        <Badge tone="neutral">Final</Badge>
        {#if otBadge !== null}
          <Badge tone="accent">{otBadge}</Badge>
        {/if}
      </div>
    </div>

    <div
      class="hs-box-side hs-box-side--home"
      data-winner={homeWon ? 'true' : undefined}
      data-user={homeTeam.teamId === userTeamId ? 'true' : undefined}
      style={`--team-accent:${homeAccent}`}
    >
      <strong class="hs-box-score-num font-extrabold tabular-nums text-[var(--hs-ink)]">{homePoints}</strong>
      <div class="min-w-0 text-right">
        <span class="block truncate font-display text-lg leading-none font-extrabold uppercase">
          {homeTeam.abbreviation}
        </span>
        <span class="block truncate hs-type-label text-[var(--hs-muted)]">Home</span>
      </div>
      <span class={['shrink-0', isDarkLogoTeam(homeTeam.teamId) && 'hs-logo-plate']}>
        <TeamLogo team={teamIdentityOf(homeTeam)} {seasonKey} size="sm" />
      </span>
    </div>
  </div>

  {#if !hasBoxScore}
    <EmptyState surface="none" title="Score only" message="Player box scores were not stored for this older saved game." />
  {:else}
    <PlayerStatsSection
      ariaLabel={`${awayTeam.abbreviation} at ${homeTeam.abbreviation} box score`}
      {surface}
      sideOptions={[
        { value: 'away', label: `${awayTeam.abbreviation} (${String(awayPoints)})` },
        { value: 'home', label: `${homeTeam.abbreviation} (${String(homePoints)})` },
      ]}
      {side}
      onsidechange={(next) => (chosenSide = next)}
      sideLabel="Team box score"
      rows={sortedRows}
      {columns}
      rowKey={(row) => row.playerId}
      stickyIdentity
      {totalsRow}
      {sort}
      onSortChange={handleSort}
      note={`${activeTeam.displayName} · ${String(activeLines.length)} players logged minutes`}
    >
      {#snippet identity(row)}
        <span class="ui-stats-player">
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">{row.displayName}</span>
            {#if row.injuredInGame === true}
              <span class="hs-box-inj inline-flex items-center font-bold" title="Left game with an injury">INJ</span>
            {/if}
          </span>
        </span>
      {/snippet}
    </PlayerStatsSection>
  {/if}

  {#if coachingNotes.length > 0}
    <section class="hs-box-coaching" aria-label="Coach's corner">
      <span class="hs-label text-[var(--hs-muted)]">Coach's corner</span>
      {#each coachingNotes as note (`${note.teamId}-${note.headline}`)}
        {@const noteTeam = note.teamId === awayTeam.teamId ? awayTeam : homeTeam}
        <p class="m-0 text-sm text-[var(--hs-muted)]">
          <strong class="text-[var(--hs-ink)]">{noteTeam.abbreviation}:</strong>
          {note.headline}. {note.detail}
        </p>
      {/each}
    </section>
  {/if}
</div>

<style>
  .hs-box {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
    max-width: 100%;
  }

  .hs-box-coaching {
    display: grid;
    gap: 0.35rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid var(--hs-rim);
    border-radius: 0.35rem;
    background: color-mix(in oklab, var(--hs-surface-2) 55%, transparent);
    line-height: 1.45;
  }

  .hs-box-board {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 0.65rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.35rem;
    background: linear-gradient(180deg, color-mix(in oklab, var(--hs-surface-2) 86%, transparent) 0%, var(--hs-surface-1) 100%);
  }

  .hs-box-side {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
    padding-left: 0.55rem;
    border-left: 3px solid color-mix(in oklab, var(--team-accent) 70%, transparent);
    opacity: 0.76;
  }

  .hs-box-side--home {
    justify-content: flex-end;
    padding-left: 0;
    padding-right: 0.55rem;
    border-left: 0;
    border-right: 3px solid color-mix(in oklab, var(--team-accent) 70%, transparent);
  }

  .hs-box-side[data-winner='true'],
  .hs-box-side[data-user='true'] {
    opacity: 1;
  }

  .hs-box-score-num {
    margin-left: auto;
    font-family: var(--font-display);
    font-size: clamp(1.65rem, 4vw, 2.35rem);
    line-height: 0.9;
  }

  .hs-box-side--home .hs-box-score-num {
    margin-left: 0;
    margin-right: auto;
  }

  .hs-box-side[data-winner='true'] .hs-box-score-num {
    color: #ffffff;
  }

  .hs-box-inj {
    margin-left: 0.35rem;
    padding: 0.08rem 0.3rem;
    border: 1px solid rgb(239 77 77 / 0.45);
    border-radius: 0.18rem;
    background: rgb(239 77 77 / 0.14);
    color: var(--hs-bad-ink);
    font-family: var(--hs-font-mono, monospace);
    font-size: 0.62rem;
    letter-spacing: 0.05em;
    line-height: 1.2;
    vertical-align: middle;
  }

  .hs-box-mid {
    justify-items: center;
    gap: 0.28rem;
  }

  @media (max-width: 480px) {
    .hs-box-board {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 0.5rem 0.65rem;
      padding: 0.6rem 0.65rem;
    }

    .hs-box-mid {
      grid-column: 1 / -1;
      order: -1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--hs-line-soft);
      padding-bottom: 0.4rem;
    }

    .hs-box-side {
      gap: 0.4rem;
      padding-left: 0.4rem;
    }

    .hs-box-side--home {
      padding-right: 0.4rem;
    }
  }
</style>
