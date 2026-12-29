<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { ArrowDown, ArrowUp, BarChart3 } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    formatSigned,
    lastTenRecord,
    rewriteStandings,
    rewriteTeamStats,
    tierLabel,
    userTeamOf,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  const team = $derived(userTeamOf(scenario));
  const stats = $derived(rewriteTeamStats(run, scenario.teamId));
  const standings = $derived(rewriteStandings(run, scenario));
  const userRow = $derived(
    [...standings.east, ...standings.west].find((row) => row.teamId === scenario.teamId) ?? null,
  );
  const lastTen = $derived(lastTenRecord(run, scenario));

  const hasPlayoffGames = $derived(
    run.games.some(
      (game) =>
        game.phase === 'playoff' &&
        (game.homeTeamId === scenario.teamId || game.awayTeamId === scenario.teamId),
    ),
  );

  let phaseFilter = $state<'regular' | 'playoff'>('regular');
  let displayMode = $state<'per-game' | 'totals' | 'shooting'>('per-game');
  type SortKey =
    | 'gp'
    | 'min'
    | 'pts'
    | 'reb'
    | 'ast'
    | 'stl'
    | 'blk'
    | 'tov'
    | 'fgPct'
    | 'tpPct'
    | 'ftPct'
    | 'tsPct';
  let sortKey = $state<SortKey>('pts');
  let sortDir = $state<'desc' | 'asc'>('desc');
  let selectedPlayerId = $state<string | null>(null);

  function toggleSort(key: SortKey): void {
    if (sortKey === key) {
      sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      sortKey = key;
      sortDir = key === 'tov' ? 'asc' : 'desc';
    }
  }

  interface AggRow {
    readonly playerId: string;
    readonly displayName: string;
    readonly playerExternalId: string;
    readonly pos: string;
    readonly tier: string;
    readonly gp: number;
    readonly seconds: number;
    readonly points: number;
    readonly rebounds: number;
    readonly assists: number;
    readonly steals: number;
    readonly blocks: number;
    readonly turnovers: number;
    readonly fgm: number;
    readonly fga: number;
    readonly tpm: number;
    readonly tpa: number;
    readonly ftm: number;
    readonly fta: number;
    // Per game / percentages
    readonly min: number;
    readonly pts: number;
    readonly reb: number;
    readonly ast: number;
    readonly stl: number;
    readonly blk: number;
    readonly tov: number;
    readonly fgPct: number;
    readonly tpPct: number;
    readonly ftPct: number;
    readonly tsPct: number;
  }

  const aggregated = $derived.by(() => {
    const byId = new Map<
      string,
      {
        gp: number;
        seconds: number;
        points: number;
        rebounds: number;
        assists: number;
        steals: number;
        blocks: number;
        turnovers: number;
        fgm: number;
        fga: number;
        tpm: number;
        tpa: number;
        ftm: number;
        fta: number;
      }
    >();

    for (const player of team.roster) {
      byId.set(player.playerId, {
        gp: 0,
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
      });
    }

    let teamGames = 0;
    let teamReb = 0;
    let teamAst = 0;
    let teamStl = 0;
    let teamBlk = 0;
    let teamTov = 0;
    let teamFgm = 0;
    let teamFga = 0;
    let teamTpm = 0;
    let teamTpa = 0;
    let teamFtm = 0;
    let teamFta = 0;

    const targetPhase = hasPlayoffGames && phaseFilter === 'playoff' ? 'playoff' : 'regular';
    for (const game of run.games) {
      if (game.phase !== targetPhase) continue;
      const isHome = game.homeTeamId === scenario.teamId;
      const isAway = game.awayTeamId === scenario.teamId;
      if (!isHome && !isAway) continue;
      teamGames += 1;
      const box = isHome ? game.home : game.away;
      for (const line of box.players) {
        if (line.seconds <= 0) continue;
        const acc = byId.get(line.playerId);
        if (acc) {
          acc.gp += 1;
          acc.seconds += line.seconds;
          acc.points += line.points;
          acc.rebounds += line.rebounds;
          acc.assists += line.assists;
          acc.steals += line.steals;
          acc.blocks += line.blocks;
          acc.turnovers += line.turnovers;
          acc.fgm += line.fgm;
          acc.fga += line.fga;
          acc.tpm += line.tpm;
          acc.tpa += line.tpa;
          acc.ftm += line.ftm;
          acc.fta += line.fta;
        }
        teamReb += line.rebounds;
        teamAst += line.assists;
        teamStl += line.steals;
        teamBlk += line.blocks;
        teamTov += line.turnovers;
        teamFgm += line.fgm;
        teamFga += line.fga;
        teamTpm += line.tpm;
        teamTpa += line.tpa;
        teamFtm += line.ftm;
        teamFta += line.fta;
      }
    }

    const rows: AggRow[] = team.roster.map((player) => {
      const a = byId.get(player.playerId)!;
      const g = Math.max(1, a.gp);
      const tsa = a.fga + 0.44 * a.fta;
      return {
        playerId: player.playerId,
        displayName: player.displayName,
        playerExternalId: player.playerExternalId,
        pos: player.positions.playable[0] ?? 'SF',
        tier: tierLabel(run.coaching.tiers[player.playerId] ?? 'bench'),
        gp: a.gp,
        seconds: a.seconds,
        points: a.points,
        rebounds: a.rebounds,
        assists: a.assists,
        steals: a.steals,
        blocks: a.blocks,
        turnovers: a.turnovers,
        fgm: a.fgm,
        fga: a.fga,
        tpm: a.tpm,
        tpa: a.tpa,
        ftm: a.ftm,
        fta: a.fta,
        min: a.gp === 0 ? 0 : a.seconds / 60 / g,
        pts: a.gp === 0 ? 0 : a.points / g,
        reb: a.gp === 0 ? 0 : a.rebounds / g,
        ast: a.gp === 0 ? 0 : a.assists / g,
        stl: a.gp === 0 ? 0 : a.steals / g,
        blk: a.gp === 0 ? 0 : a.blocks / g,
        tov: a.gp === 0 ? 0 : a.turnovers / g,
        fgPct: a.fga === 0 ? 0 : (a.fgm / a.fga) * 100,
        tpPct: a.tpa === 0 ? 0 : (a.tpm / a.tpa) * 100,
        ftPct: a.fta === 0 ? 0 : (a.ftm / a.fta) * 100,
        tsPct: tsa === 0 ? 0 : (a.points / (2 * tsa)) * 100,
      };
    });

    const teamTotals = {
      games: teamGames,
      rebPg: teamGames === 0 ? 0 : teamReb / teamGames,
      astPg: teamGames === 0 ? 0 : teamAst / teamGames,
      stlPg: teamGames === 0 ? 0 : teamStl / teamGames,
      blkPg: teamGames === 0 ? 0 : teamBlk / teamGames,
      tovPg: teamGames === 0 ? 0 : teamTov / teamGames,
      fgPct: teamFga === 0 ? 0 : (teamFgm / teamFga) * 100,
      tpPct: teamTpa === 0 ? 0 : (teamTpm / teamTpa) * 100,
      ftPct: teamFta === 0 ? 0 : (teamFtm / teamFta) * 100,
    };

    return { rows, teamTotals };
  });

  const sortedRows = $derived.by(() => {
    const mult = sortDir === 'desc' ? -1 : 1;
    const valueOf = (row: AggRow): number => {
      if (displayMode === 'totals') {
        if (sortKey === 'min') return row.seconds;
        if (sortKey === 'pts') return row.points;
        if (sortKey === 'reb') return row.rebounds;
        if (sortKey === 'ast') return row.assists;
        if (sortKey === 'stl') return row.steals;
        if (sortKey === 'blk') return row.blocks;
        if (sortKey === 'tov') return row.turnovers;
      }
      return row[sortKey];
    };
    return [...aggregated.rows].sort((a, b) => {
      const diff = (valueOf(a) - valueOf(b)) * mult;
      if (diff !== 0) return diff;
      return b.points - a.points;
    });
  });

  const ppg = $derived(stats.games === 0 ? 0 : stats.pointsFor / stats.games);
  const oppPpg = $derived(stats.games === 0 ? 0 : stats.pointsAgainst / stats.games);
  const realStats = $derived(team.realStats);
  const streakLabel = $derived(
    !userRow || userRow.streak === 0
      ? '—'
      : userRow.streak > 0
        ? `W${userRow.streak}`
        : `L${Math.abs(userRow.streak)}`,
  );
  const winPctLabel = $derived(
    stats.games === 0 ? '.000' : (stats.wins / stats.games).toFixed(3).replace(/^0/, ''),
  );

  function fmtPct(v: number): string {
    return `${v.toFixed(1)}%`;
  }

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

  function sortIcon(key: SortKey): 'up' | 'down' | null {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? 'up' : 'down';
  }
</script>

<div class="rw-tstats">
  <!-- Top Team Identity & Broadcast Splits (Screenshot 5 sidebar turned into crisp header grid!) -->
  <header class="rw-ts-hero">
    <div class="rw-ts-team">
      <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="lg" eager />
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

  <!-- Core Broadcast Team Stat Tiles -->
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
      <span>REB</span><strong
        >{stats.games === 0 ? '—' : aggregated.teamTotals.rebPg.toFixed(1)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>AST</span><strong
        >{stats.games === 0 ? '—' : aggregated.teamTotals.astPg.toFixed(1)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>FG%</span><strong
        >{stats.games === 0 ? '—' : fmtPct(aggregated.teamTotals.fgPct)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>3P%</span><strong
        >{stats.games === 0 ? '—' : fmtPct(aggregated.teamTotals.tpPct)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>FT%</span><strong
        >{stats.games === 0 ? '—' : fmtPct(aggregated.teamTotals.ftPct)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>STL</span><strong
        >{stats.games === 0 ? '—' : aggregated.teamTotals.stlPg.toFixed(1)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>BLK</span><strong
        >{stats.games === 0 ? '—' : aggregated.teamTotals.blkPg.toFixed(1)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>TOV</span><strong
        >{stats.games === 0 ? '—' : aggregated.teamTotals.tovPg.toFixed(1)}</strong
      >
    </div>
    <div class="rw-ts-tile">
      <span>PACE</span><strong>{stats.games === 0 ? '—' : stats.pace.toFixed(1)}</strong>
    </div>
  </section>

  <!-- Sim vs Real Team Identity Bars -->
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

  <!-- Sortable Player Season Stats Table -->
  <section class="rw-ts-panel" aria-labelledby="rw-ts-players-title">
    <div class="rw-ts-panel-head">
      <div>
        <p class="rw-kicker">
          <BarChart3 size={12} aria-hidden="true" />
          PLAYER STATS · TAP HEADER TO SORT
        </p>
        <h3 id="rw-ts-players-title">{team.displayName} Roster Ledger</h3>
      </div>
      <div class="rw-ts-controls">
        {#if hasPlayoffGames}
          <SegmentedControl
            label="Stats phase"
            value={phaseFilter}
            options={[
              { value: 'regular', label: 'Regular' },
              { value: 'playoff', label: 'Playoffs' },
            ]}
            onchange={(next) => (phaseFilter = next)}
          />
        {/if}
        <SegmentedControl
          label="Stat mode"
          value={displayMode}
          options={[
            { value: 'per-game', label: 'Per game' },
            { value: 'totals', label: 'Totals' },
            { value: 'shooting', label: 'Shooting' },
          ]}
          onchange={(next) => (displayMode = next)}
        />
      </div>
    </div>

    <div class="rw-ts-wrap">
      <table class="rw-ts-table">
        <thead>
          <tr>
            <th scope="col">PLAYER</th>
            <th scope="col" class="rw-c">
              <button type="button" class="rw-sort" onclick={() => toggleSort('gp')}>
                GP {#if sortIcon('gp') === 'down'}<ArrowDown
                    size={10}
                  />{:else if sortIcon('gp') === 'up'}<ArrowUp size={10} />{/if}
              </button>
            </th>
            <th scope="col" class="rw-r">
              <button type="button" class="rw-sort" onclick={() => toggleSort('min')}>
                MIN {#if sortIcon('min') === 'down'}<ArrowDown
                    size={10}
                  />{:else if sortIcon('min') === 'up'}<ArrowUp size={10} />{/if}
              </button>
            </th>
            {#if displayMode === 'shooting'}
              <th scope="col" class="rw-r"
                ><button type="button" class="rw-sort" onclick={() => toggleSort('fgPct')}
                  >FG%</button
                ></th
              >
              <th scope="col" class="rw-r">FGM/A</th>
              <th scope="col" class="rw-r"
                ><button type="button" class="rw-sort" onclick={() => toggleSort('tpPct')}
                  >3P%</button
                ></th
              >
              <th scope="col" class="rw-r">3PM/A</th>
              <th scope="col" class="rw-r"
                ><button type="button" class="rw-sort" onclick={() => toggleSort('ftPct')}
                  >FT%</button
                ></th
              >
              <th scope="col" class="rw-r">FTM/A</th>
              <th scope="col" class="rw-r"
                ><button type="button" class="rw-sort" onclick={() => toggleSort('tsPct')}
                  >TS%</button
                ></th
              >
            {:else}
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('pts')}>
                  PTS {#if sortIcon('pts') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('pts') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('reb')}>
                  REB {#if sortIcon('reb') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('reb') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('ast')}>
                  AST {#if sortIcon('ast') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('ast') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('stl')}>
                  STL {#if sortIcon('stl') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('stl') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('blk')}>
                  BLK {#if sortIcon('blk') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('blk') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              <th scope="col" class="rw-r">
                <button type="button" class="rw-sort" onclick={() => toggleSort('tov')}>
                  TOV {#if sortIcon('tov') === 'down'}<ArrowDown
                      size={10}
                    />{:else if sortIcon('tov') === 'up'}<ArrowUp size={10} />{/if}
                </button>
              </th>
              {#if displayMode === 'per-game'}
                <th scope="col" class="rw-r"
                  ><button type="button" class="rw-sort" onclick={() => toggleSort('fgPct')}
                    >FG%</button
                  ></th
                >
                <th scope="col" class="rw-r"
                  ><button type="button" class="rw-sort" onclick={() => toggleSort('tpPct')}
                    >3P%</button
                  ></th
                >
              {/if}
            {/if}
          </tr>
        </thead>
        <tbody>
          {#each sortedRows as row (row.playerId)}
            {@const selected = selectedPlayerId === row.playerId}
            <tr
              data-selected={selected ? 'true' : undefined}
              onclick={() => (selectedPlayerId = selected ? null : row.playerId)}
            >
              <th scope="row">
                <div class="rw-pcell">
                  <RewritePlayerFace
                    player={{
                      playerId: row.playerId,
                      playerExternalId: row.playerExternalId,
                      displayName: row.displayName,
                    }}
                    size="sm"
                    ring={selected ? 'none' : 'soft'}
                  />
                  <div>
                    <strong>{row.displayName}</strong>
                    <span>{row.pos} · {row.tier}</span>
                  </div>
                </div>
              </th>
              <td class="rw-c rw-mono">{row.gp}</td>
              <td class="rw-r rw-mono">
                {displayMode === 'totals' ? Math.round(row.seconds / 60) : row.min.toFixed(1)}
              </td>
              {#if displayMode === 'shooting'}
                <td class="rw-r rw-val">{row.fga === 0 ? '—' : fmtPct(row.fgPct)}</td>
                <td class="rw-r rw-mono rw-muted">{row.fgm}/{row.fga}</td>
                <td class="rw-r rw-val">{row.tpa === 0 ? '—' : fmtPct(row.tpPct)}</td>
                <td class="rw-r rw-mono rw-muted">{row.tpm}/{row.tpa}</td>
                <td class="rw-r rw-val">{row.fta === 0 ? '—' : fmtPct(row.ftPct)}</td>
                <td class="rw-r rw-mono rw-muted">{row.ftm}/{row.fta}</td>
                <td class="rw-r rw-val">{row.fga + row.fta === 0 ? '—' : fmtPct(row.tsPct)}</td>
              {:else if displayMode === 'totals'}
                <td class="rw-r rw-val">{row.points}</td>
                <td class="rw-r rw-mono">{row.rebounds}</td>
                <td class="rw-r rw-mono">{row.assists}</td>
                <td class="rw-r rw-mono">{row.steals}</td>
                <td class="rw-r rw-mono">{row.blocks}</td>
                <td class="rw-r rw-mono">{row.turnovers}</td>
              {:else}
                <td class="rw-r rw-val">{row.gp === 0 ? '—' : row.pts.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.gp === 0 ? '—' : row.reb.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.gp === 0 ? '—' : row.ast.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.gp === 0 ? '—' : row.stl.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.gp === 0 ? '—' : row.blk.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.gp === 0 ? '—' : row.tov.toFixed(1)}</td>
                <td class="rw-r rw-mono">{row.fga === 0 ? '—' : fmtPct(row.fgPct)}</td>
                <td class="rw-r rw-mono">{row.tpa === 0 ? '—' : fmtPct(row.tpPct)}</td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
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

  .rw-muted {
    color: var(--rw-dim);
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

  /* 12 Stat Tiles */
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

  /* Panels */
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

  .rw-ts-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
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

  /* Compare Grid */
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

  /* Sortable Player Table */
  .rw-ts-wrap {
    overflow-x: auto;
    border: 1px solid var(--rw-line);
    border-radius: 0.22rem;
  }

  .rw-ts-table {
    width: 100%;
    min-width: 44rem;
    border-collapse: collapse;
    font-size: 0.76rem;
  }

  .rw-ts-table thead th {
    padding: 0.48rem 0.52rem;
    border-bottom: 1px solid var(--rw-line-strong);
    background: #0c0d11;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-align: left;
    white-space: nowrap;
  }

  .rw-sort {
    display: inline-flex;
    align-items: center;
    gap: 0.18rem;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .rw-sort:hover {
    color: #d4f536;
  }

  .rw-ts-table tbody tr {
    background: #171922;
    border-bottom: 1px solid rgb(255 255 255 / 0.09);
    cursor: pointer;
  }

  .rw-ts-table tbody tr:nth-child(even):not([data-selected='true']) {
    background: #12141b;
  }

  .rw-ts-table tbody tr:hover:not([data-selected='true']) {
    background: #222634;
  }

  .rw-ts-table tbody tr[data-selected='true'] {
    background: #d4f536 !important;
    color: #0b0d10 !important;
  }

  .rw-ts-table tbody tr[data-selected='true'] :global(.rw-face) {
    border: 2px solid #0b0d10 !important;
  }

  .rw-ts-table tbody tr[data-selected='true'] td,
  .rw-ts-table tbody tr[data-selected='true'] th,
  .rw-ts-table tbody tr[data-selected='true'] strong,
  .rw-ts-table tbody tr[data-selected='true'] span {
    color: #0b0d10 !important;
  }

  .rw-ts-table tbody th,
  .rw-ts-table tbody td {
    padding: 0.44rem 0.52rem;
    vertical-align: middle;
    white-space: nowrap;
  }

  .rw-c {
    text-align: center !important;
  }
  .rw-r {
    text-align: right !important;
  }

  .rw-pcell {
    display: flex;
    align-items: center;
    gap: 0.55rem;
  }

  .rw-pcell div {
    display: grid;
    line-height: 1.15;
  }

  .rw-pcell strong {
    font-weight: 700;
  }

  .rw-pcell span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    text-transform: uppercase;
  }

  .rw-mono {
    font-family: var(--font-mono);
    font-size: 0.65rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #c8cdd8;
  }

  .rw-val {
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #ffffff;
  }
</style>
