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
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';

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
  const rows = $derived(rosterStats.rows);
  const totals = $derived(rosterStats.totals);

  const TIER_LABELS: Record<string, string> = {
    star: 'Star',
    rotation: 'Rotation',
    bench: 'Bench',
  };

  function formatPct(ratio: number): string {
    return `${(ratio * 100).toFixed(1)}%`;
  }

  function formatSigned(value: number): string {
    const rounded = Number(value.toFixed(1));
    return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
  }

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
          value: (row) => (row.fga === 0 ? '—' : formatPct(row.fieldGoalPct)),
          sortValue: (row) => row.fieldGoalPct,
        },
        { key: 'fgmA', label: 'FGM/A', value: (row) => `${String(row.fgm)}/${String(row.fga)}` },
        {
          key: 'tpPct',
          label: '3P%',
          value: (row) => (row.tpa === 0 ? '—' : formatPct(row.threePointPct)),
          sortValue: (row) => row.threePointPct,
        },
        { key: 'tpmA', label: '3PM/A', value: (row) => `${String(row.tpm)}/${String(row.tpa)}` },
        {
          key: 'ftPct',
          label: 'FT%',
          value: (row) => (row.fta === 0 ? '—' : formatPct(row.freeThrowPct)),
          sortValue: (row) => row.freeThrowPct,
        },
        { key: 'ftmA', label: 'FTM/A', value: (row) => `${String(row.ftm)}/${String(row.fta)}` },
        {
          key: 'tsPct',
          label: 'TS%',
          value: (row) => (row.fga + row.fta === 0 ? '—' : formatPct(row.trueShootingPct)),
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
          value: (row) => (row.fga === 0 ? '—' : formatPct(row.fieldGoalPct)),
          sortValue: (row) => row.fieldGoalPct,
        },
        {
          key: 'tpPct',
          label: '3P%',
          value: (row) => (row.tpa === 0 ? '—' : formatPct(row.threePointPct)),
          sortValue: (row) => row.threePointPct,
        },
      );
    }
    return columns;
  }

  const columns = $derived(buildColumns(displayMode));
  const sortedRows = $derived(
    sortPlayerStatRows(rows, columns, sort, (a, b) => b.points - a.points),
  );

  // Team totals share the row counting/rate shape, so the synthetic row only
  // supplies identity fields and maps team games onto the GP column.
  const totalsRow = $derived.by(() => {
    const synthetic: RewriteRosterStatsRow = {
      ...totals,
      playerId: '__team__',
      playerExternalId: '',
      displayName: 'Team',
      pos: '',
      gamesPlayed: totals.games,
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
  const realStats = $derived(team.realStats);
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
      real: realStats.pace.toFixed(1),
      better: stats.games > 0 ? stats.pace >= realStats.pace : null,
      simPct: Math.min(100, (stats.pace / 112) * 100),
      realPct: Math.min(100, (realStats.pace / 112) * 100),
    },
    {
      label: 'OFF RTG',
      sim: stats.games === 0 ? '—' : stats.offRtg.toFixed(1),
      real: realStats.offRtg.toFixed(1),
      better: stats.games > 0 ? stats.offRtg >= realStats.offRtg : null,
      simPct: Math.min(100, Math.max(0, ((stats.offRtg - 90) / 40) * 100)),
      realPct: Math.min(100, Math.max(0, ((realStats.offRtg - 90) / 40) * 100)),
    },
    {
      label: 'DEF RTG',
      sim: stats.games === 0 ? '—' : stats.defRtg.toFixed(1),
      real: realStats.defRtg.toFixed(1),
      better: stats.games > 0 ? stats.defRtg <= realStats.defRtg : null,
      simPct: Math.min(100, Math.max(0, ((130 - stats.defRtg) / 40) * 100)),
      realPct: Math.min(100, Math.max(0, ((130 - realStats.defRtg) / 40) * 100)),
    },
    {
      label: 'BENCH PPG',
      sim: stats.games === 0 ? '—' : stats.benchScoring.toFixed(1),
      real: realStats.benchScoring.toFixed(1),
      better: stats.games > 0 ? stats.benchScoring >= realStats.benchScoring : null,
      simPct: Math.min(100, (stats.benchScoring / 55) * 100),
      realPct: Math.min(100, (realStats.benchScoring / 55) * 100),
    },
  ]);
</script>

<div class="rw-tstats">
  <header class="rw-ts-hero">
    <div class="rw-ts-team">
      <TeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager className="rw-logo" />
      <div>
        <p class="rw-kicker">TEAM STATS &amp; BOX TOTALS · {scenario.seasonKey}</p>
        <h2 class="rw-ts-title">{team.displayName}</h2>
        <p class="rw-ts-sub">
          <span>{stats.games} GP</span>
          <b>·</b>
          <span class="rw-gold">REAL {team.realWins}–{team.realLosses}</span>
          <b>·</b>
          <span>HOME {stats.homeWins}–{stats.homeLosses}</span>
          <b>·</b>
          <span>AWAY {stats.awayWins}–{stats.awayLosses}</span>
        </p>
      </div>
    </div>

    <div class="rw-ts-quick">
      <div class="rw-ts-kpi">
        <span>W–L</span>
        <strong>{stats.wins}–{stats.losses}</strong>
      </div>
      <div class="rw-ts-kpi">
        <span>PCT</span>
        <strong>{winPctLabel}</strong>
      </div>
      <div class="rw-ts-kpi">
        <span>LAST 10</span>
        <strong>{lastTen.wins}–{lastTen.losses}</strong>
      </div>
      <div class="rw-ts-kpi">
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

  <section class="rw-ts-tiles" aria-label="Team per-game averages">
    <div class="rw-ts-tile">
      <span>PPG</span><strong>{stats.games === 0 ? '—' : ppg.toFixed(1)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>OPP PPG</span><strong>{stats.games === 0 ? '—' : oppPpg.toFixed(1)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>NET RTG</span>
      <strong data-sign={stats.netRtg > 0 ? 'up' : stats.netRtg < 0 ? 'down' : undefined}>
        {stats.games === 0 ? '—' : formatSigned(stats.netRtg)}
      </strong>
    </div>
    <div class="rw-ts-tile">
      <span>REB</span><strong>
        {totals.games === 0 ? '—' : totals.reboundsPerGame.toFixed(1)}
      </strong>
    </div>
    <div class="rw-ts-tile">
      <span>AST</span><strong>{totals.games === 0 ? '—' : totals.assistsPerGame.toFixed(1)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>FG%</span><strong>{totals.games === 0 ? '—' : formatPct(totals.fieldGoalPct)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>3P%</span><strong>{totals.games === 0 ? '—' : formatPct(totals.threePointPct)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>FT%</span><strong>{totals.games === 0 ? '—' : formatPct(totals.freeThrowPct)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>STL</span><strong>{totals.games === 0 ? '—' : totals.stealsPerGame.toFixed(1)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>BLK</span><strong>{totals.games === 0 ? '—' : totals.blocksPerGame.toFixed(1)}</strong>
    </div>
    <div class="rw-ts-tile">
      <span>TOV</span><strong>
        {totals.games === 0 ? '—' : totals.turnoversPerGame.toFixed(1)}
      </strong>
    </div>
    <div class="rw-ts-tile">
      <span>PACE</span><strong>{stats.games === 0 ? '—' : stats.pace.toFixed(1)}</strong>
    </div>
  </section>

  <section class="rw-ts-panel" aria-label="Simulated vs real team ratings">
    <div class="rw-ts-panel-head">
      <div>
        <p class="rw-kicker">PROFILE COMPARISON</p>
        <h3>Your Team vs Real {scenario.seasonKey}</h3>
      </div>
      <div class="rw-ts-legend">
        <span><i data-k="sim"></i>YOUR SIM</span>
        <span><i data-k="real"></i>REAL</span>
      </div>
    </div>

    <div class="rw-cmp-grid">
      {#each compareRows as r (r.label)}
        <div class="rw-cmp-card">
          <div class="rw-cmp-top">
            <span class="rw-cmp-label">{r.label}</span>
            <div class="rw-cmp-vals">
              <strong
                data-better={r.better === true ? 'true' : r.better === false ? 'false' : undefined}
              >
                {r.sim}
              </strong>
              <span class="rw-gold">vs {r.real}</span>
            </div>
          </div>
          <div class="rw-cmp-bars" aria-hidden="true">
            <div class="rw-cmp-track">
              <span class="rw-cmp-sim" style:width={`${stats.games === 0 ? 0 : r.simPct}%`}></span>
            </div>
            <div class="rw-cmp-track">
              <span class="rw-cmp-real" style:width={`${r.realPct}%`}></span>
            </div>
          </div>
        </div>
      {/each}
    </div>
  </section>

  <section class="rw-ts-panel" aria-labelledby="rw-ts-players-title">
    <div class="rw-ts-panel-head">
      <div>
        <p class="rw-kicker">
          <BarChart3 size={12} aria-hidden="true" />
          PLAYER STATS · TAP HEADER TO SORT
        </p>
        <h3 id="rw-ts-players-title">{team.displayName} Roster Ledger</h3>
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
      note={`${displayMode === 'totals' ? 'Season totals' : displayMode === 'shooting' ? 'Shooting splits' : 'Per-game averages'} · ${totals.games} team games · tap a player to highlight`}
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
              {row.pos} · {TIER_LABELS[run.coaching.tiers[row.playerId] ?? 'bench'] ?? 'Bench'}
            </span>
          </span>
        </span>
      {/snippet}
    </PlayerStatsSection>
  </section>
</div>

<style>
  .rw-kicker {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }

  .rw-gold {
    color: var(--rw-real) !important;
  }

  .rw-tstats {
    display: grid;
    gap: 0.85rem;
    color: var(--rw-ink);
  }

  .rw-ts-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.85rem 1.25rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: linear-gradient(
      95deg,
      color-mix(in oklab, var(--rw-accent) 22%, #15161e) 0%,
      #14151c 55%
    );
  }

  .rw-ts-team {
    display: flex;
    align-items: center;
    gap: 0.8rem;
  }

  .rw-ts-title {
    margin: 0.1rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2.2rem);
    font-weight: 800;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .rw-ts-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.2rem 0.45rem;
    margin: 0.25rem 0 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
  }

  .rw-ts-sub b {
    color: var(--rw-dim);
  }

  .rw-ts-quick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .rw-ts-kpi {
    display: grid;
    justify-items: center;
    min-width: 4.2rem;
    padding: 0.4rem 0.65rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.22rem;
    background: #101116;
    line-height: 1;
  }

  .rw-ts-kpi span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-ts-kpi strong {
    margin-top: 0.16rem;
    font-family: var(--font-display);
    font-size: 1.35rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-ts-kpi strong[data-strk='up'] {
    color: #4ade80;
  }
  .rw-ts-kpi strong[data-strk='down'] {
    color: #f87171;
  }

  .rw-ts-tiles {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.4rem;
  }

  @media (min-width: 640px) {
    .rw-ts-tiles {
      grid-template-columns: repeat(6, minmax(0, 1fr));
    }
  }

  @media (min-width: 1080px) {
    .rw-ts-tiles {
      grid-template-columns: repeat(12, minmax(0, 1fr));
    }
  }

  .rw-ts-tile {
    display: grid;
    gap: 0.12rem;
    padding: 0.52rem 0.55rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.22rem;
    background: var(--rw-bg-elev);
    text-align: center;
  }

  .rw-ts-tile span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-ts-tile strong {
    font-family: var(--font-display);
    font-size: 1.25rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .rw-ts-tile strong[data-sign='up'] {
    color: #4ade80;
  }
  .rw-ts-tile strong[data-sign='down'] {
    color: #f87171;
  }

  .rw-ts-panel {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem 1rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-ts-panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.55rem 1rem;
  }

  .rw-ts-panel-head h3 {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: 1.32rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-ts-legend {
    display: flex;
    gap: 0.85rem;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    color: var(--rw-muted);
  }

  .rw-ts-legend span {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }

  .rw-ts-legend i {
    display: inline-block;
    width: 0.65rem;
    height: 0.3rem;
    border-radius: 999px;
  }

  .rw-ts-legend i[data-k='sim'] {
    background: #d4f536;
  }
  .rw-ts-legend i[data-k='real'] {
    background: #f5b82e;
  }

  .rw-cmp-grid {
    display: grid;
    gap: 0.6rem;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  }

  .rw-cmp-card {
    display: grid;
    gap: 0.42rem;
    padding: 0.6rem 0.72rem;
    border: 1px solid var(--rw-line-soft);
    border-radius: 0.22rem;
    background: #111218;
  }

  .rw-cmp-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rw-cmp-label {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-cmp-vals {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
    font-family: var(--font-mono);
    font-size: 0.56rem;
  }

  .rw-cmp-vals strong {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
  }

  .rw-cmp-vals strong[data-better='true'] {
    color: #4ade80;
  }
  .rw-cmp-vals strong[data-better='false'] {
    color: #f87171;
  }

  .rw-cmp-bars {
    display: grid;
    gap: 0.22rem;
  }

  .rw-cmp-track {
    height: 0.32rem;
    border-radius: 999px;
    background: #232632;
    overflow: hidden;
  }

  .rw-cmp-sim {
    display: block;
    height: 100%;
    background: #d4f536;
    border-radius: 999px;
  }

  .rw-cmp-real {
    display: block;
    height: 100%;
    background: #f5b82e;
    border-radius: 999px;
  }

  /* Selected-player highlight over the shared stats table. */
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
