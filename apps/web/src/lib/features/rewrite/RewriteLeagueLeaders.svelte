<script lang="ts">
  import type {
    RewritePlayer,
    RewriteRunState,
    RewriteScenario,
    RewriteTeam,
  } from '@hoop-rush/data-contracts';
  import {
    rewriteLeaderboards,
    rewriteRosterStats,
    type RewriteRosterStatsRow,
  } from '@hoop-rush/engine';
  import PlayerHero from '#lib/components/basketball/PlayerHero.svelte';
  import {
    formatHeightLabel,
    keyAttributesForRatings,
    type PlayerHeroStat,
    type PlayerHeroTag,
    type PlayerHeroVital,
  } from '#lib/components/basketball/player-hero.ts';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { findPlayer, formatPct, teamOf } from './rewrite-presentation.js';

  type LeaderboardGroup = 'per-game' | 'efficiency' | 'totals' | 'more';
  type LeaderboardBoard = ReturnType<typeof rewriteLeaderboards>[number];
  type LeaderboardEntry = LeaderboardBoard['entries'][number];

  interface LeaderColumn {
    readonly key: string;
    readonly label: string;
    readonly boardId?: string;
    readonly value: (entry: LeaderboardEntry, row: RewriteRosterStatsRow | null) => string;
  }

  interface LeaderRow {
    readonly entry: LeaderboardEntry;
    readonly key: string;
    readonly player: RewritePlayer | null;
    readonly team: RewriteTeam;
    readonly stat: RewriteRosterStatsRow | null;
  }

  let {
    scenario,
    run,
    boardGroup,
    onBoardGroupChange,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
    boardGroup: LeaderboardGroup;
    onBoardGroupChange: (next: LeaderboardGroup) => void;
  } = $props();

  const groupOptions: readonly { readonly value: LeaderboardGroup; readonly label: string }[] = [
    { value: 'per-game', label: 'Per game' },
    { value: 'efficiency', label: 'Efficiency' },
    { value: 'totals', label: 'Totals' },
    { value: 'more', label: 'More' },
  ];

  const GROUP_TITLES: Readonly<Record<LeaderboardGroup, string>> = {
    'per-game': 'Per Game',
    efficiency: 'Efficiency',
    totals: 'Totals',
    more: 'More',
  };

  const BOARD_SHORT_LABELS: Readonly<Record<string, string>> = {
    'points-per-game': 'PTS',
    'rebounds-per-game': 'REB',
    'assists-per-game': 'AST',
    'steals-per-game': 'STL',
    'blocks-per-game': 'BLK',
    'threes-per-game': '3PM',
    'ts-pct': 'TS%',
    'efg-pct': 'eFG%',
    'tp-pct': '3P%',
    'ft-pct': 'FT%',
    'total-points': 'PTS',
    'total-rebounds': 'REB',
    'total-assists': 'AST',
    'total-threes': '3PM',
    'stocks-per-game': 'Stocks',
    'games-played': 'Games',
    'total-minutes': 'Minutes',
    'team-pace': 'Pace',
    'team-offensive-rating': 'Off Rtg',
    'team-defensive-rating': 'Def Rtg',
    'team-net-rating': 'Net Rtg',
    'team-bench-scoring': 'Bench',
    'team-home-record': 'Home',
    'team-away-record': 'Away',
  };

  let activeBoardId = $state('points-per-game');
  let selectedKey = $state<string | null>(null);

  const leaderboards = $derived(rewriteLeaderboards(run, scenario));
  const visibleBoards = $derived(
    boardGroup === 'more'
      ? leaderboards.filter((board) => !['per-game', 'efficiency', 'totals'].includes(board.group))
      : leaderboards.filter((board) => board.group === boardGroup),
  );
  const activeBoard = $derived(
    visibleBoards.find((board) => board.id === activeBoardId) ?? visibleBoards[0] ?? null,
  );

  // Engine-owned roster stats give the full stat sheet for each leaderboard row.
  const statRows = $derived.by(() => {
    const map = new Map<string, RewriteRosterStatsRow>();
    for (const team of scenario.teams) {
      const table = rewriteRosterStats(run, scenario, team.teamId, { phase: 'regular' });
      for (const row of table.rows) map.set(row.playerId, row);
    }
    return map;
  });

  function entryKey(entry: LeaderboardEntry): string {
    return entry.playerId ?? `team:${entry.teamId}`;
  }

  const rows = $derived.by((): LeaderRow[] =>
    (activeBoard?.entries ?? []).map((entry) => {
      const team = teamOf(scenario, entry.teamId);
      const player = entry.playerId ? (findPlayer(scenario, entry.playerId)?.player ?? null) : null;
      return {
        entry,
        key: entryKey(entry),
        player,
        team,
        stat: entry.playerId ? (statRows.get(entry.playerId) ?? null) : null,
      };
    }),
  );

  const selectedRow = $derived(rows.find((row) => row.key === selectedKey) ?? rows[0] ?? null);

  function shortLabel(board: LeaderboardBoard | null): string {
    if (board === null) return 'Value';
    return BOARD_SHORT_LABELS[board.id] ?? board.label;
  }

  function buildColumns(group: LeaderboardGroup): LeaderColumn[] {
    const numberValue = (value: number | undefined, digits = 1): string =>
      value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(digits);
    const gp: LeaderColumn = {
      key: 'gp',
      label: 'GP',
      value: (_entry, row) => (row ? String(row.gamesPlayed) : '—'),
    };
    const min: LeaderColumn = {
      key: 'min',
      label: 'MIN',
      value: (_entry, row) => (row ? numberValue(row.minutesPerGame) : '—'),
    };

    if (group === 'per-game') {
      const perGame = (
        key: string,
        label: string,
        boardId: string,
        read: (row: RewriteRosterStatsRow) => number,
      ): LeaderColumn => ({
        key,
        label,
        boardId,
        value: (_entry, row) =>
          row === null || row.gamesPlayed === 0 ? '—' : numberValue(read(row)),
      });
      return [
        gp,
        min,
        perGame('pts', 'PTS', 'points-per-game', (row) => row.pointsPerGame),
        perGame('reb', 'REB', 'rebounds-per-game', (row) => row.reboundsPerGame),
        perGame('ast', 'AST', 'assists-per-game', (row) => row.assistsPerGame),
        perGame('stl', 'STL', 'steals-per-game', (row) => row.stealsPerGame),
        perGame('blk', 'BLK', 'blocks-per-game', (row) => row.blocksPerGame),
        perGame('tpm', '3PM', 'threes-per-game', (row) =>
          row.gamesPlayed === 0 ? 0 : row.tpm / row.gamesPlayed,
        ),
        {
          key: 'tov',
          label: 'TOV',
          value: (_entry, row) =>
            row === null || row.gamesPlayed === 0 ? '—' : numberValue(row.turnoversPerGame),
        },
        {
          key: 'fgPct',
          label: 'FG%',
          value: (_entry, row) =>
            row === null || row.fga === 0 ? '—' : formatPct(row.fieldGoalPct, 1),
        },
      ];
    }

    if (group === 'efficiency') {
      return [
        gp,
        min,
        {
          key: 'pts',
          label: 'PTS',
          value: (_entry, row) =>
            row === null || row.gamesPlayed === 0 ? '—' : numberValue(row.pointsPerGame),
        },
        {
          key: 'fgPct',
          label: 'FG%',
          value: (_entry, row) =>
            row === null || row.fga === 0 ? '—' : formatPct(row.fieldGoalPct, 1),
        },
        {
          key: 'tpPct',
          label: '3P%',
          boardId: 'tp-pct',
          value: (_entry, row) =>
            row === null || row.tpa === 0 ? '—' : formatPct(row.threePointPct, 1),
        },
        {
          key: 'ftPct',
          label: 'FT%',
          boardId: 'ft-pct',
          value: (_entry, row) =>
            row === null || row.fta === 0 ? '—' : formatPct(row.freeThrowPct, 1),
        },
        {
          key: 'efgPct',
          label: 'eFG%',
          boardId: 'efg-pct',
          value: (_entry, row) =>
            row === null || row.fga === 0 ? '—' : formatPct((row.fgm + 0.5 * row.tpm) / row.fga, 1),
        },
        {
          key: 'tsPct',
          label: 'TS%',
          boardId: 'ts-pct',
          value: (_entry, row) =>
            row === null || row.fga + row.fta === 0 ? '—' : formatPct(row.trueShootingPct, 1),
        },
      ];
    }

    if (group === 'totals') {
      return [
        gp,
        {
          key: 'min',
          label: 'MIN',
          value: (_entry, row) => (row ? String(Math.round(row.seconds / 60)) : '—'),
        },
        {
          key: 'pts',
          label: 'PTS',
          boardId: 'total-points',
          value: (_entry, row) => (row ? String(row.points) : '—'),
        },
        {
          key: 'reb',
          label: 'REB',
          boardId: 'total-rebounds',
          value: (_entry, row) => (row ? String(row.rebounds) : '—'),
        },
        {
          key: 'ast',
          label: 'AST',
          boardId: 'total-assists',
          value: (_entry, row) => (row ? String(row.assists) : '—'),
        },
        {
          key: 'tpm',
          label: '3PM',
          boardId: 'total-threes',
          value: (_entry, row) => (row ? String(row.tpm) : '—'),
        },
        {
          key: 'stl',
          label: 'STL',
          value: (_entry, row) => (row ? String(row.steals) : '—'),
        },
        {
          key: 'blk',
          label: 'BLK',
          value: (_entry, row) => (row ? String(row.blocks) : '—'),
        },
        {
          key: 'tov',
          label: 'TOV',
          value: (_entry, row) => (row ? String(row.turnovers) : '—'),
        },
      ];
    }

    return [];
  }

  const columns = $derived(buildColumns(boardGroup));

  const heroVitals = $derived.by((): PlayerHeroVital[] => {
    const player = selectedRow?.player;
    if (player === null || player === undefined) return [];
    return [
      { label: 'HT', value: formatHeightLabel(player.heightInches) },
      { label: 'WT', value: String(player.weightLbs ?? '—') },
      { label: 'AGE', value: String(player.age) },
      { label: 'GP', value: selectedRow?.stat ? String(selectedRow.stat.gamesPlayed) : '—' },
    ];
  });

  const heroStats = $derived.by((): PlayerHeroStat[] => {
    const row = selectedRow;
    if (row === null || row.player === null) return [];
    return [
      {
        label: `LEADER ${shortLabel(activeBoard)}`,
        value: row.entry.displayValue,
        tone: 'accent',
      },
      { label: 'LEAGUE RANK', value: `#${row.entry.rank}` },
      { label: 'GAMES', value: row.stat ? String(row.stat.gamesPlayed) : '—' },
      {
        label: 'REAL PPG',
        value: row.player.anchors ? row.player.anchors.pointsPerGame.toFixed(1) : '—',
      },
    ];
  });

  const heroTags = $derived.by((): PlayerHeroTag[] => {
    if (selectedRow === null || selectedRow.entry.rank !== 1) return [];
    return [{ label: 'LEAGUE LEADER', tone: 'lime' }];
  });

  const heroAttributes = $derived(
    selectedRow?.player ? keyAttributesForRatings(selectedRow.player.detailedRatings) : [],
  );
  const heroKicker = $derived.by(() => {
    if (selectedRow?.player === null || selectedRow?.player === undefined) return '';
    return `${selectedRow.team.abbreviation} · ${formatPositions(selectedRow.player.positions.playable)}`;
  });
  const heroTeam = $derived(selectedRow?.team ?? null);
  const heroPlayer = $derived(selectedRow?.player ?? null);
</script>

<div class="grid gap-2.5 text-[var(--rw-ink)]">
  <div class="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
    <div>
      <p class="bcast-kicker">LEAGUE LEADERS · {scenario.seasonKey}</p>
      <h3
        class="mt-0.5 mb-0 font-display text-[clamp(1.3rem,2.6vw,1.75rem)] leading-none font-extrabold uppercase"
      >
        League Leaders: {GROUP_TITLES[boardGroup]}
      </h3>
    </div>
    <SegmentedControl
      label="Leaderboard group"
      value={boardGroup}
      options={groupOptions}
      onchange={(next) => onBoardGroupChange(next)}
    />
  </div>

  <div class="rw-lb-boardstrip" role="group" aria-label="Leaderboard category">
    {#each visibleBoards as board (board.id)}
      <button
        type="button"
        class="rw-lb-boardtab"
        aria-pressed={activeBoard?.id === board.id}
        title={board.label}
        onclick={() => (activeBoardId = board.id)}
      >
        {shortLabel(board)}
      </button>
    {/each}
  </div>

  {#if activeBoard === null || selectedRow === null}
    <Panel as="section" padding="sm" class="grid gap-1.5" aria-label="No leaders yet">
      <p class="m-0 font-display text-[1.05rem] font-extrabold uppercase">
        No qualified leaders yet
      </p>
      <p class="m-0 text-[0.74rem] text-[var(--rw-muted)]">
        Sim games to populate the league leaderboards. Qualification thresholds kick in as teams
        build up their schedule.
      </p>
    </Panel>
  {:else}
    <!-- 2K-style selected leader band: portrait, OVR ring, vitals, key attributes, production. -->
    {#if heroPlayer !== null && heroTeam !== null}
      <div
        style={`--rw-accent:${heroTeam.colors.primary};--rw-accent-2:${heroTeam.colors.secondary};`}
      >
        <PlayerHero
          player={heroPlayer}
          overall={heroPlayer.summaryRatings.overallRating}
          kicker={heroKicker}
          tags={heroTags}
          vitals={heroVitals}
          attributes={heroAttributes}
          stats={heroStats}
          legacyMask
        />
      </div>
    {:else}
      <section
        class="rw-team-leader"
        style={`--rw-accent:${selectedRow.team.colors.primary};--rw-accent-2:${selectedRow.team.colors.secondary};`}
        aria-label={`Team leader: ${selectedRow.team.displayName}`}
      >
        <div class="rw-team-leader-logo">
          <TeamLogo team={selectedRow.team} seasonKey={scenario.seasonKey} size="xl" eager />
        </div>
        <div class="rw-team-leader-id">
          <p class="bcast-kicker">
            TEAM LEADER ·
            {activeBoard.label.toUpperCase()}
          </p>
          <h3>{selectedRow.team.displayName}</h3>
          <p>
            REAL {selectedRow.team.realWins}–{selectedRow.team.realLosses}
            <span aria-hidden="true">/</span>
            {selectedRow.entry.secondary} THIS SEASON
          </p>
        </div>
        <div class="rw-team-leader-value">
          <span>#{selectedRow.entry.rank} IN LEAGUE</span>
          <strong>{selectedRow.entry.displayValue}</strong>
          <em>{shortLabel(activeBoard)}</em>
        </div>
      </section>
    {/if}

    <div class="overflow-x-auto rounded-[0.22rem] border border-[var(--rw-line)]">
      <table class="rw-lb-table" class:rw-lb-table--simple={columns.length === 0}>
        <thead>
          <tr>
            <th scope="col" class="rw-lb-rank">#</th>
            <th scope="col">
              {columns.length === 0 && activeBoard.group === 'team' ? 'Team' : 'Player / Team'}
            </th>
            <th scope="col">
              {columns.length === 0 && activeBoard.group === 'team' ? 'Record' : 'Team'}
            </th>
            {#if columns.length > 0}
              {#each columns as column (column.key)}
                {@const activeCol =
                  column.boardId !== undefined && column.boardId === activeBoard.id}
                <th scope="col" class="rw-lb-num" data-active-col={activeCol ? 'true' : undefined}>
                  {#if column.boardId !== undefined}
                    <button
                      type="button"
                      class="rw-lb-sort"
                      aria-pressed={activeCol}
                      title={`Rank by ${column.label}`}
                      onclick={() => {
                        if (column.boardId !== undefined) activeBoardId = column.boardId;
                      }}
                    >
                      {column.label}
                    </button>
                  {:else}
                    {column.label}
                  {/if}
                </th>
              {/each}
            {:else}
              <th scope="col" class="rw-lb-num" data-active-col="true">
                {shortLabel(activeBoard)}
              </th>
            {/if}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.key)}
            {@const selected = selectedRow.key === row.key}
            <tr
              data-selected={selected ? 'true' : undefined}
              onclick={() => (selectedKey = row.key)}
            >
              <td class="rw-lb-rank">{row.entry.rank}</td>
              <th scope="row">
                <div class="rw-lb-player">
                  {#if row.player}
                    <PlayerFace
                      player={row.player}
                      size="xs"
                      ring={selected ? 'none' : 'soft'}
                      legacyMask
                    />
                  {:else}
                    <TeamLogo team={row.team} seasonKey={scenario.seasonKey} size="xs" />
                  {/if}
                  <span class="rw-lb-player-text">
                    <strong>{row.entry.name}</strong>
                    <em>
                      {row.player
                        ? formatPositions(row.player.positions.playable)
                        : `Real ${row.team.realWins}–${row.team.realLosses}`}
                    </em>
                  </span>
                </div>
              </th>
              {#if columns.length > 0}
                <td class="rw-lb-team">
                  <span class="rw-lb-team-inner">
                    <TeamLogo team={row.team} seasonKey={scenario.seasonKey} size="xs" />
                    <span>{row.team.abbreviation}</span>
                  </span>
                </td>
                {#each columns as column (column.key)}
                  {@const activeCol =
                    column.boardId !== undefined && column.boardId === activeBoard.id}
                  <td class="rw-lb-num" data-active-col={activeCol ? 'true' : undefined}>
                    {column.value(row.entry, row.stat)}
                  </td>
                {/each}
              {:else}
                <td class="rw-lb-team">
                  <span class="rw-lb-team-inner">{row.entry.secondary}</span>
                </td>
                <td class="rw-lb-num" data-active-col="true">{row.entry.displayValue}</td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>

    <p class="m-0 text-[0.72rem] text-[var(--rw-muted)]">
      Tap a row to preview that leader above. Click a stat header to re-rank the board; use the
      board tabs for every league leaderboard.
    </p>
  {/if}
</div>

<style>
  .rw-lb-boardstrip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }

  .rw-lb-boardtab {
    min-height: 2rem;
    padding: 0.28rem 0.6rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.16rem;
    background: #111218;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.06em;
    line-height: 1;
    text-transform: uppercase;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease,
      border-color 120ms ease;
  }
  .rw-lb-boardtab:hover:not([aria-pressed='true']) {
    border-color: var(--rw-line-strong);
    color: #ffffff;
  }
  .rw-lb-boardtab[aria-pressed='true'] {
    border-color: #f4f1e8;
    background: #f4f1e8;
    color: #0b0d10;
  }
  .rw-lb-boardtab:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 1px;
  }

  .rw-lb-table {
    width: 100%;
    min-width: 62rem;
    border-collapse: collapse;
    font-size: 0.76rem;
  }
  .rw-lb-table--simple {
    min-width: 34rem;
  }

  .rw-lb-table thead th {
    padding: 0.45rem 0.5rem;
    border-bottom: 1px solid var(--rw-line-strong);
    background: #0d0e13;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .rw-lb-table thead th.rw-lb-num {
    text-align: right;
  }
  .rw-lb-table thead th[data-active-col='true'] {
    background: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-lb-table tbody tr {
    cursor: pointer;
    border-bottom: 1px solid rgb(255 255 255 / 0.11);
    background: #171922;
    transition: background-color 110ms ease;
  }
  .rw-lb-table tbody tr:nth-child(even):not([data-selected='true']) {
    background: #12141b;
  }
  .rw-lb-table tbody tr:hover:not([data-selected='true']) {
    background: #232735;
  }
  .rw-lb-table tbody td,
  .rw-lb-table tbody th {
    padding: 0.42rem 0.5rem;
    text-align: left;
    vertical-align: middle;
  }

  .rw-lb-rank {
    width: 2.25rem;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 800;
    text-align: center !important;
    font-variant-numeric: tabular-nums;
  }

  .rw-lb-player {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 10rem;
  }
  .rw-lb-player-text {
    display: grid;
    min-width: 0;
    line-height: 1.12;
  }
  .rw-lb-player-text strong {
    overflow: hidden;
    color: var(--rw-ink);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rw-lb-player-text em {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
  }

  .rw-lb-team-inner {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .rw-lb-table tbody td.rw-lb-team {
    white-space: nowrap;
  }

  .rw-lb-table tbody td.rw-lb-num {
    color: #c9ced8;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    text-align: right;
    white-space: nowrap;
  }
  .rw-lb-table tbody td.rw-lb-num[data-active-col='true'] {
    background: rgb(212 245 54 / 0.08);
    color: var(--rw-lime);
    font-weight: 800;
  }

  .rw-lb-sort {
    padding: 0.12rem 0.08rem;
    border: 0;
    border-radius: 0.12rem;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    cursor: pointer;
  }
  .rw-lb-sort:hover {
    color: #ffffff;
  }
  .rw-lb-table thead th[data-active-col='true'] .rw-lb-sort:hover {
    color: #0b0d10;
  }
  .rw-lb-sort:focus-visible {
    outline: 2px solid var(--rw-lime);
    outline-offset: 1px;
  }

  /* Selected row uses the Rewrite lime highlight; the active stat column deepens inside it. */
  .rw-lb-table tbody tr[data-selected='true'] {
    background: var(--rw-lime) !important;
    color: #0b0d10 !important;
    border-bottom: 2px solid #0b0d10 !important;
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.45);
  }
  .rw-lb-table tbody tr[data-selected='true'] :is(td, th, span, strong, em) {
    color: #0b0d10 !important;
  }
  .rw-lb-table tbody tr[data-selected='true'] td.rw-lb-num[data-active-col='true'] {
    background: #c5e62e !important;
  }
  .rw-lb-table tbody tr[data-selected='true'] :global(.player-face) {
    border: 2px solid #0b0d10 !important;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
  }

  .rw-team-leader {
    display: grid;
    grid-template-columns: 7.5rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.95rem;
    padding: 0.8rem 0.95rem;
    border: 1px solid var(--rw-line-strong);
    border-top: 2px solid color-mix(in oklab, var(--rw-accent) 72%, #ffffff);
    border-radius: 0.3rem;
    background:
      radial-gradient(
        62% 145% at 6% 12%,
        color-mix(in oklab, var(--rw-accent) 34%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(105deg, #1c1e26 0%, #111218 62%, #0f1015 100%);
  }
  .rw-team-leader-logo {
    display: grid;
    place-items: center;
    height: 6.2rem;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-bottom: 2px solid var(--rw-lime);
    border-radius: 0.2rem;
    background: radial-gradient(
      92% 95% at 50% 85%,
      color-mix(in oklab, var(--rw-accent) 44%, #222530) 0%,
      transparent 78%
    );
  }
  .rw-team-leader-id {
    display: grid;
    min-width: 0;
    gap: 0.28rem;
  }
  .rw-team-leader-id p {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.08em;
  }
  .rw-team-leader-id h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2.15rem);
    font-weight: 800;
    line-height: 0.94;
    text-transform: uppercase;
  }
  .rw-team-leader-id > p:last-child {
    color: var(--rw-muted);
  }
  .rw-team-leader-id > p:last-child span {
    margin-inline: 0.2rem;
    color: var(--rw-dim);
  }
  .rw-team-leader-value {
    display: grid;
    justify-items: end;
    gap: 0.15rem;
    padding-left: 1rem;
    border-left: 1px solid var(--rw-line-soft);
    text-align: right;
  }
  .rw-team-leader-value span,
  .rw-team-leader-value em {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    font-style: normal;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .rw-team-leader-value strong {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 2.5rem;
    font-weight: 800;
    line-height: 0.9;
    font-variant-numeric: tabular-nums;
  }

  @media (max-width: 680px) {
    .rw-team-leader {
      grid-template-columns: 5rem minmax(0, 1fr);
      gap: 0.7rem;
      padding: 0.65rem 0.7rem;
    }
    .rw-team-leader-logo {
      height: 4.8rem;
    }
    .rw-team-leader-value {
      grid-column: 1 / -1;
      grid-template-columns: auto auto auto;
      align-items: baseline;
      justify-content: start;
      gap: 0.6rem;
      padding: 0.55rem 0 0;
      border-top: 1px solid var(--rw-line-soft);
      border-left: 0;
      text-align: left;
    }
    .rw-team-leader-value strong {
      font-size: 1.8rem;
    }
  }
</style>
