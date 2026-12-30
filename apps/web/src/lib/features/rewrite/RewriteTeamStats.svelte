<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import {
    rewriteLastTenRecord,
    rewriteRosterStats,
    rewriteStandings,
    rewriteTeamStats,
    type RewriteRosterStatsRow,
  } from '@hoop-rush/engine';
  import { BarChart3 } from '@lucide/svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import type { PlayerStatColumn } from '#lib/components/player-stats-table.js';
  import {
    nextPlayerStatsSort,
    sortPlayerStatRows,
    type PlayerStatsSort,
  } from '#lib/components/player-stats-table.js';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { formatPct, formatSigned, tierLabel } from './rewrite-presentation.js';

  let {
    scenario,
    run,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  const team = $derived(scenario.teams.find((entry) => entry.teamId === scenario.teamId)!);
  const stats = $derived(rewriteTeamStats(run, scenario.teamId));
  const standings = $derived(rewriteStandings(run, scenario));
  const userRow = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const lastTen = $derived(rewriteLastTenRecord(run, scenario));
  const hasPlayoffGames = $derived(
    run.games.some(
      (game) =>
        game.phase === 'playoff' &&
        (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
    ),
  );

  let phaseFilter = $state<'regular' | 'playoff'>('regular');
  let displayMode = $state<'per-game' | 'totals' | 'shooting'>('per-game');
  let sort = $state<PlayerStatsSort>({ key: 'pts', dir: 'desc' });
  let selectedPlayerId = $state<string | null>(null);

  const activePhase = $derived(
    hasPlayoffGames && phaseFilter === 'playoff' ? 'playoff' : 'regular',
  );
  const rosterStats = $derived(
    rewriteRosterStats(run, scenario, scenario.teamId, { phase: activePhase }),
  );

  function buildColumns(
    mode: typeof displayMode,
  ): readonly PlayerStatColumn<RewriteRosterStatsRow>[] {
    const gp: PlayerStatColumn<RewriteRosterStatsRow> = {
      key: 'gp',
      label: 'GP',
      align: 'center',
      value: (row) => row.gamesPlayed,
      sortValue: (row) => row.gamesPlayed,
    };
    const min: PlayerStatColumn<RewriteRosterStatsRow> = {
      key: 'min',
      label: 'MIN',
      value: (row) =>
        mode === 'totals' ? Math.round(row.seconds / 60) : row.minutesPerGame.toFixed(1),
      sortValue: (row) => (mode === 'totals' ? row.seconds : row.minutesPerGame),
    };
    if (mode === 'shooting') {
      return [
        gp,
        min,
        {
          key: 'fgPct',
          label: 'FG%',
          value: (row) => (row.fga === 0 ? '—' : formatPct(row.fieldGoalPct, 1)),
          sortValue: (row) => row.fieldGoalPct,
        },
        { key: 'fgmA', label: 'FGM/A', value: (row) => `${String(row.fgm)}/${String(row.fga)}` },
        {
          key: 'tpPct',
          label: '3P%',
          value: (row) => (row.tpa === 0 ? '—' : formatPct(row.threePointPct, 1)),
          sortValue: (row) => row.threePointPct,
        },
        { key: 'tpmA', label: '3PM/A', value: (row) => `${String(row.tpm)}/${String(row.tpa)}` },
        {
          key: 'ftPct',
          label: 'FT%',
          value: (row) => (row.fta === 0 ? '—' : formatPct(row.freeThrowPct, 1)),
          sortValue: (row) => row.freeThrowPct,
        },
        { key: 'ftmA', label: 'FTM/A', value: (row) => `${String(row.ftm)}/${String(row.fta)}` },
        {
          key: 'tsPct',
          label: 'TS%',
          value: (row) => (row.fga + row.fta === 0 ? '—' : formatPct(row.trueShootingPct, 1)),
          sortValue: (row) => row.trueShootingPct,
        },
      ];
    }
    const counting = (
      key: string,
      label: string,
      total: (row: RewriteRosterStatsRow) => number,
      perGame: (row: RewriteRosterStatsRow) => number,
      sortDir?: 'asc' | 'desc',
    ): PlayerStatColumn<RewriteRosterStatsRow> => ({
      key,
      label,
      sortDir,
      value: (row) =>
        mode === 'totals' ? total(row) : row.gamesPlayed === 0 ? '—' : perGame(row).toFixed(1),
      sortValue: (row) => (mode === 'totals' ? total(row) : perGame(row)),
    });
    const columns: PlayerStatColumn<RewriteRosterStatsRow>[] = [
      gp,
      min,
      counting(
        'pts',
        'PTS',
        (r) => r.points,
        (r) => r.pointsPerGame,
      ),
      counting(
        'reb',
        'REB',
        (r) => r.rebounds,
        (r) => r.reboundsPerGame,
      ),
      counting(
        'ast',
        'AST',
        (r) => r.assists,
        (r) => r.assistsPerGame,
      ),
      counting(
        'stl',
        'STL',
        (r) => r.steals,
        (r) => r.stealsPerGame,
      ),
      counting(
        'blk',
        'BLK',
        (r) => r.blocks,
        (r) => r.blocksPerGame,
      ),
      counting(
        'tov',
        'TOV',
        (r) => r.turnovers,
        (r) => r.turnoversPerGame,
        'asc',
      ),
    ];
    if (mode === 'per-game') {
      columns.push(
        {
          key: 'fgPct',
          label: 'FG%',
          value: (row) => (row.fga === 0 ? '—' : formatPct(row.fieldGoalPct, 1)),
          sortValue: (row) => row.fieldGoalPct,
        },
        {
          key: 'tpPct',
          label: '3P%',
          value: (row) => (row.tpa === 0 ? '—' : formatPct(row.threePointPct, 1)),
          sortValue: (row) => row.threePointPct,
        },
      );
    }
    return columns;
  }

  const columns = $derived(buildColumns(displayMode));
  const sortedRows = $derived(
    sortPlayerStatRows(rosterStats.rows, columns, sort, (a, b) => b.points - a.points),
  );

  // Team totals share the row counting/rate shape, so the synthetic row only
  // supplies identity fields and maps team games onto the GP column.
  const totalsRow = $derived.by(() => {
    const synthetic: RewriteRosterStatsRow = {
      ...rosterStats.totals,
      playerId: '__team__',
      playerExternalId: '',
      displayName: 'Team',
      pos: '',
      gamesPlayed: rosterStats.totals.games,
      starts: 0,
    };
    return {
      label: 'Team',
      value: (column: PlayerStatColumn<RewriteRosterStatsRow>) => column.value(synthetic),
    };
  });

  function setDisplayMode(next: typeof displayMode): void {
    displayMode = next;
    const nextColumns = buildColumns(next);
    const stillSortable = nextColumns.some(
      (column) => column.key === sort.key && column.sortValue !== undefined,
    );
    if (!stillSortable) {
      const firstSortable = nextColumns.find((column) => column.sortValue !== undefined);
      if (firstSortable !== undefined) {
        sort = { key: firstSortable.key, dir: firstSortable.sortDir ?? 'desc' };
      }
    }
  }

  const ppg = $derived(stats.games === 0 ? 0 : stats.pointsFor / stats.games);
  const oppPpg = $derived(stats.games === 0 ? 0 : stats.pointsAgainst / stats.games);
  const streakLabel = $derived(
    !userRow || userRow.streak === 0
      ? '—'
      : userRow.streak > 0
        ? `W${String(userRow.streak)}`
        : `L${String(Math.abs(userRow.streak))}`,
  );
  const winPctLabel = $derived(
    stats.games === 0 ? '.000' : (stats.wins / stats.games).toFixed(3).replace(/^0/, ''),
  );

  const compareRows = $derived([
    {
      label: 'PACE',
      sim: stats.games === 0 ? '—' : stats.pace.toFixed(1),
      real: team.realStats.pace.toFixed(1),
      better: stats.games > 0 ? stats.pace >= team.realStats.pace : null,
      simPct: Math.min(100, (stats.pace / 112) * 100),
      realPct: Math.min(100, (team.realStats.pace / 112) * 100),
    },
    {
      label: 'OFF RTG',
      sim: stats.games === 0 ? '—' : stats.offRtg.toFixed(1),
      real: team.realStats.offRtg.toFixed(1),
      better: stats.games > 0 ? stats.offRtg >= team.realStats.offRtg : null,
      simPct: Math.min(100, Math.max(0, ((stats.offRtg - 90) / 40) * 100)),
      realPct: Math.min(100, Math.max(0, ((team.realStats.offRtg - 90) / 40) * 100)),
    },
    {
      label: 'DEF RTG',
      sim: stats.games === 0 ? '—' : stats.defRtg.toFixed(1),
      real: team.realStats.defRtg.toFixed(1),
      better: stats.games > 0 ? stats.defRtg <= team.realStats.defRtg : null,
      simPct: Math.min(100, Math.max(0, ((130 - stats.defRtg) / 40) * 100)),
      realPct: Math.min(100, Math.max(0, ((130 - team.realStats.defRtg) / 40) * 100)),
    },
    {
      label: 'BENCH PPG',
      sim: stats.games === 0 ? '—' : stats.benchScoring.toFixed(1),
      real: team.realStats.benchScoring.toFixed(1),
      better: stats.games > 0 ? stats.benchScoring >= team.realStats.benchScoring : null,
      simPct: Math.min(100, (stats.benchScoring / 55) * 100),
      realPct: Math.min(100, (team.realStats.benchScoring / 55) * 100),
    },
  ]);
</script>

<div class="grid gap-3.5 text-[var(--rw-ink)]">
  <header
    class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3.5 rounded border border-[var(--rw-line)] bg-[linear-gradient(95deg,color-mix(in_oklab,var(--rw-accent)_22%,#15161e)_0%,#14151c_55%)] px-4 py-3.5"
  >
    <div class="flex items-center gap-3">
      <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      <div>
        <p class="bcast-kicker">TEAM STATS &amp; BOX TOTALS · {scenario.seasonKey}</p>
        <h2
          class="mt-0.5 mb-0 font-display text-[clamp(1.5rem,3vw,2.2rem)] leading-[0.95] font-extrabold uppercase"
        >
          {team.displayName}
        </h2>
        <p
          class="mt-1 mb-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[0.6875rem] font-bold text-[var(--rw-muted)] [&>b]:text-[var(--rw-dim)]"
        >
          <span>{stats.games} GP</span>
          <b>·</b>
          <span class="text-[var(--rw-real)]">REAL {team.realWins}–{team.realLosses}</span>
          <b>·</b>
          <span>HOME {stats.homeWins}–{stats.homeLosses}</span>
          <b>·</b>
          <span>AWAY {stats.awayWins}–{stats.awayLosses}</span>
        </p>
      </div>
    </div>

    <div class="flex flex-wrap gap-2">
      <div
        class="grid min-w-[4.2rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#101116] px-2.5 py-1.5 leading-none [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:mt-0.5 [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[strk=down]:text-[#f87171] [&>strong]:data-[strk=up]:text-[#4ade80]"
      >
        <span>W–L</span>
        <strong>{stats.wins}–{stats.losses}</strong>
      </div>
      <div
        class="grid min-w-[4.2rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#101116] px-2.5 py-1.5 leading-none [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:mt-0.5 [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[strk=down]:text-[#f87171] [&>strong]:data-[strk=up]:text-[#4ade80]"
      >
        <span>PCT</span>
        <strong>{winPctLabel}</strong>
      </div>
      <div
        class="grid min-w-[4.2rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#101116] px-2.5 py-1.5 leading-none [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:mt-0.5 [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[strk=down]:text-[#f87171] [&>strong]:data-[strk=up]:text-[#4ade80]"
      >
        <span>LAST 10</span>
        <strong>{lastTen.wins}–{lastTen.losses}</strong>
      </div>
      <div
        class="grid min-w-[4.2rem] justify-items-center rounded-[0.22rem] border border-[var(--rw-line)] bg-[#101116] px-2.5 py-1.5 leading-none [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:mt-0.5 [&>strong]:font-display [&>strong]:text-[1.35rem] [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[strk=down]:text-[#f87171] [&>strong]:data-[strk=up]:text-[#4ade80]"
      >
        <span>STREAK</span>
        <strong
          data-strk={userRow && userRow.streak > 0
            ? 'up'
            : userRow && userRow.streak < 0
              ? 'down'
              : undefined}
        >
          {streakLabel}
        </strong>
      </div>
    </div>
  </header>

  <section
    class="grid grid-cols-3 gap-1.5 min-[640px]:grid-cols-6 min-[1080px]:grid-cols-12"
    aria-label="Team per-game averages"
  >
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>PPG</span><strong>{stats.games === 0 ? '—' : ppg.toFixed(1)}</strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>OPP PPG</span><strong>{stats.games === 0 ? '—' : oppPpg.toFixed(1)}</strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>NET RTG</span>
      <strong data-sign={stats.netRtg > 0 ? 'up' : stats.netRtg < 0 ? 'down' : undefined}>
        {stats.games === 0 ? '—' : formatSigned(stats.netRtg)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>REB</span><strong>
        {rosterStats.totals.games === 0 ? '—' : rosterStats.totals.reboundsPerGame.toFixed(1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>AST</span><strong>
        {rosterStats.totals.games === 0 ? '—' : rosterStats.totals.assistsPerGame.toFixed(1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>FG%</span><strong>
        {rosterStats.totals.games === 0 ? '—' : formatPct(rosterStats.totals.fieldGoalPct, 1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>3P%</span><strong>
        {rosterStats.totals.games === 0 ? '—' : formatPct(rosterStats.totals.threePointPct, 1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>FT%</span><strong>
        {rosterStats.totals.games === 0 ? '—' : formatPct(rosterStats.totals.freeThrowPct, 1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>STL</span><strong>
        {rosterStats.totals.games === 0 ? '—' : rosterStats.totals.stealsPerGame.toFixed(1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>BLK</span><strong>
        {rosterStats.totals.games === 0 ? '—' : rosterStats.totals.blocksPerGame.toFixed(1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>TOV</span><strong>
        {rosterStats.totals.games === 0 ? '—' : rosterStats.totals.turnoversPerGame.toFixed(1)}
      </strong>
    </div>
    <div
      class="grid gap-0.5 rounded-[0.22rem] border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-2 py-2 text-center [&>span]:font-mono [&>span]:text-[0.6875rem] [&>span]:font-extrabold [&>span]:tracking-[0.08em] [&>span]:text-[var(--rw-dim)] [&>strong]:font-display [&>strong]:text-[1.25rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:tabular-nums [&>strong]:data-[sign=down]:text-[#f87171] [&>strong]:data-[sign=up]:text-[#4ade80]"
    >
      <span>PACE</span><strong>{stats.games === 0 ? '—' : stats.pace.toFixed(1)}</strong>
    </div>
  </section>

  <Panel as="section" padding="sm" class="grid gap-3" aria-label="Simulated vs real team ratings">
    <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <p class="bcast-kicker">PROFILE COMPARISON</p>
        <h3 class="mt-0.5 mb-0 font-display text-[1.32rem] leading-none font-extrabold uppercase">
          Your Team vs Real {scenario.seasonKey}
        </h3>
      </div>
      <div
        class="flex gap-3.5 font-mono text-[0.6875rem] font-extrabold text-[var(--rw-muted)] [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&_i]:inline-block [&_i]:h-1.5 [&_i]:w-2.5 [&_i]:rounded-full"
      >
        <span><i class="bg-[#d4f536]" data-k="sim"></i>YOUR SIM</span>
        <span><i class="bg-[#f5b82e]" data-k="real"></i>REAL</span>
      </div>
    </div>

    <div class="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(12rem,1fr))]">
      {#each compareRows as r (r.label)}
        <div
          class="grid gap-1.5 rounded-[0.22rem] border border-[var(--rw-line-soft)] bg-[#111218] px-3 py-2.5"
        >
          <div class="flex items-baseline justify-between gap-2">
            <span
              class="font-mono text-[0.6875rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
            >
              {r.label}
            </span>
            <div
              class="flex items-baseline gap-1.5 font-mono text-[0.6875rem] [&>strong]:font-display [&>strong]:text-[1.15rem] [&>strong]:leading-none [&>strong]:font-extrabold [&>strong]:text-white [&>strong]:data-[better=false]:text-[#f87171] [&>strong]:data-[better=true]:text-[#4ade80]"
            >
              <strong
                data-better={r.better === true ? 'true' : r.better === false ? 'false' : undefined}
              >
                {r.sim}
              </strong>
              <span class="text-[var(--rw-real)]">vs {r.real}</span>
            </div>
          </div>
          <div class="grid gap-1" aria-hidden="true">
            <div class="h-1.5 overflow-hidden rounded-full bg-[#232632]">
              <span
                class="block h-full rounded-full bg-[#d4f536]"
                style:width={`${stats.games === 0 ? 0 : r.simPct}%`}
              ></span>
            </div>
            <div class="h-1.5 overflow-hidden rounded-full bg-[#232632]">
              <span class="block h-full rounded-full bg-[#f5b82e]" style:width={`${r.realPct}%`}
              ></span>
            </div>
          </div>
        </div>
      {/each}
    </div>
  </Panel>

  <Panel as="section" padding="sm" class="grid gap-3" aria-labelledby="rw-ts-players-title">
    <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <p class="bcast-kicker inline-flex items-center gap-1.5">
          <BarChart3 size={12} aria-hidden="true" />
          PLAYER STATS · TAP HEADER TO SORT
        </p>
        <h3
          id="rw-ts-players-title"
          class="mt-0.5 mb-0 font-display text-[1.32rem] leading-none font-extrabold uppercase"
        >
          {team.displayName} Roster Ledger
        </h3>
      </div>
    </div>

    <PlayerStatsSection
      surface="none"
      ariaLabel={`${team.displayName} player stats`}
      sideLabel="Stats phase"
      sideOptions={hasPlayoffGames
        ? [
            { value: 'regular', label: 'Regular' },
            { value: 'playoff', label: 'Playoffs' },
          ]
        : null}
      side={phaseFilter}
      onsidechange={(next) => (phaseFilter = next)}
      rows={sortedRows}
      {columns}
      {sort}
      onSortChange={(column) => (sort = nextPlayerStatsSort(columns, sort, column.key))}
      {totalsRow}
      rowKey={(row) => row.playerId}
      rowClass={(row) => (row.playerId === selectedPlayerId ? 'rw-row-selected' : '')}
      onrowselected={(row) =>
        (selectedPlayerId = selectedPlayerId === row.playerId ? null : row.playerId)}
      tableClass="min-w-[44rem]"
      statCellClass="font-mono"
      caption={`${activePhase === 'playoff' ? 'Playoff' : 'Regular-season'} player stats for ${team.displayName}`}
      note={`${displayMode === 'totals' ? 'Season totals' : displayMode === 'shooting' ? 'Shooting splits' : 'Per-game averages'} · ${rosterStats.totals.games} team games · tap a player to highlight`}
    >
      {#snippet actions()}
        <SegmentedControl
          label="Stat mode"
          value={displayMode}
          options={[
            { value: 'per-game', label: 'Per game' },
            { value: 'totals', label: 'Totals' },
            { value: 'shooting', label: 'Shooting' },
          ]}
          onchange={setDisplayMode}
        />
      {/snippet}
      {#snippet identity(row)}
        {@const selected = row.playerId === selectedPlayerId}
        <span class="ui-stats-player">
          <PlayerFace
            player={{
              playerId: row.playerId,
              playerExternalId: row.playerExternalId,
              displayName: row.displayName,
            }}
            size="sm"
            ring={selected ? 'none' : 'soft'}
            legacyMask
            class="rw-face"
          />
          <span class="ui-stats-player-text">
            <span class="ui-stats-player-name">{row.displayName}</span>
            <span class="ui-stats-player-meta">
              {row.pos} · {tierLabel(run.coaching.tiers[row.playerId] ?? 'bench')}
            </span>
          </span>
        </span>
      {/snippet}
      {#snippet cards()}
        {#each sortedRows as row (row.playerId)}
          {@const selected = row.playerId === selectedPlayerId}
          <article
            class="rounded-[0.3rem] border p-3 transition-colors {selected
              ? 'border-[var(--rw-lime)] bg-[var(--rw-lime)] text-[#0b0d10]'
              : 'border-[var(--rw-line)] bg-[#12141b]'}"
          >
            <button
              type="button"
              class="flex min-h-11 w-full items-center gap-2.5 border-0 bg-transparent p-0 text-left text-inherit outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-pressed={selected}
              onclick={() => (selectedPlayerId = selected ? null : row.playerId)}
            >
              <PlayerFace
                player={{
                  playerId: row.playerId,
                  playerExternalId: row.playerExternalId,
                  displayName: row.displayName,
                }}
                size="sm"
                ring={selected ? 'none' : 'soft'}
                legacyMask
                class="rw-face"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-display text-sm font-extrabold">
                  {row.displayName}
                </span>
                <span class="block font-mono text-[0.6875rem] opacity-80">
                  {row.pos} · {tierLabel(run.coaching.tiers[row.playerId] ?? 'bench')}
                </span>
              </span>
              <span class="shrink-0 text-right">
                <span class="block font-display text-xl font-extrabold tabular-nums">
                  {columns.find((column) => column.key === 'pts')?.value(row) ?? '—'}
                </span>
                <span class="font-mono text-[0.6875rem] uppercase opacity-70">PTS</span>
              </span>
            </button>
            <dl class="mt-2.5 grid grid-cols-3 gap-x-2 gap-y-1.5 border-t border-current/15 pt-2.5">
              {#each columns.filter( (column) => ['gp', 'min', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgPct', 'tpPct', 'ftPct', 'tsPct'].includes(column.key) ) as column (column.key)}
                <div class="min-w-0">
                  <dt class="font-mono text-[0.6875rem] tracking-[0.06em] uppercase opacity-70">
                    {column.label}
                  </dt>
                  <dd class="truncate font-mono text-xs font-bold tabular-nums">
                    {column.value(row)}
                  </dd>
                </div>
              {/each}
            </dl>
          </article>
        {/each}
      {/snippet}
    </PlayerStatsSection>
  </Panel>
</div>

<style>
  /* Selected-player highlight over the shared stats table (unique lime row). */
  :global(.rw-row-selected) {
    background: #d4f536 !important;
    color: #0b0d10 !important;
  }
  :global(.rw-row-selected th),
  :global(.rw-row-selected td),
  :global(.rw-row-selected .ui-stats-player-name),
  :global(.rw-row-selected .ui-stats-player-meta) {
    color: #0b0d10 !important;
  }
  :global(.rw-row-selected .rw-face) {
    border-color: #0b0d10 !important;
  }
</style>
