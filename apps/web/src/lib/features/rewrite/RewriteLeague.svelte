<script module lang="ts">
  function teamStatsNote(boards: readonly RewriteLeaderboard[]): string | null {
    if (boards.some((board) => board.group === 'team')) {
      return 'Team ratings use an estimated possession count from the recorded box scores.';
    }
    return null;
  }
</script>

<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { Award, BarChart3, Crown, ListOrdered, Trophy } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewritePlayerFace from './RewritePlayerFace.svelte';
  import RewriteTeamLogo from './RewriteTeamLogo.svelte';
  import {
    findPlayer,
    rewriteAwards,
    rewriteLeaderboards,
    rewriteStandings,
    teamOf,
    type RewriteAwardBoard,
    type RewriteLeaderboard,
  } from './rewrite-presentation.js';

  let {
    scenario,
    run,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  type LeaderboardGroup = 'per-game' | 'efficiency' | 'totals' | 'more';
  const groupOptions: readonly { readonly value: LeaderboardGroup; readonly label: string }[] = [
    { value: 'per-game', label: 'Per game' },
    { value: 'efficiency', label: 'Efficiency' },
    { value: 'totals', label: 'Totals' },
    { value: 'more', label: 'More boards' },
  ];
  let boardGroup = $state<LeaderboardGroup>('per-game');
  // svelte-ignore state_referenced_locally
  let conference = $state<'east' | 'west'>(scenario.conference);

  const standings = $derived(rewriteStandings(run, scenario));
  const table = $derived(conference === 'east' ? standings.east : standings.west);
  const awards = $derived(rewriteAwards(run, scenario).awards);
  const leaderboards = $derived(rewriteLeaderboards(run, scenario));
  const visibleBoards = $derived(
    boardGroup === 'more'
      ? leaderboards.filter((board) => !['per-game', 'efficiency', 'totals'].includes(board.group))
      : leaderboards.filter((board) => board.group === boardGroup),
  );

  const LINEUP_AWARDS = new Set(['all-league', 'all-defensive', 'all-rookie']);

  function isLineupAward(award: RewriteAwardBoard): boolean {
    return LINEUP_AWARDS.has(award.id);
  }

  function movementLabel(index: number): string {
    if (index === 0) return 'Leading';
    return `#${index + 1}`;
  }

  function leaderboardEntries(
    board: RewriteLeaderboard,
  ): readonly RewriteLeaderboard['entries'][number][] {
    return board.entries.slice(0, 10);
  }
</script>

<div class="rw-league">
  <section class="rw-standings-card" aria-labelledby="rw-standings-title">
    <div class="rw-card-head">
      <div>
        <p class="rw-kicker">League · {scenario.seasonKey}</p>
        <h2 id="rw-standings-title" class="rw-card-title">Standings with real pace</h2>
      </div>
      <SegmentedControl
        label="Conference standings"
        value={conference}
        options={[
          { value: 'east', label: 'East' },
          { value: 'west', label: 'West' },
        ]}
        onchange={(value) => (conference = value)}
      />
    </div>
    <p class="rw-card-desc">
      Your simulated record is white. The real team’s win pace is gold. The top eight in each
      conference qualify for the playoffs.
    </p>
    <div class="rw-standings-wrap">
      <table class="rw-standings-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Team</th>
            <th scope="col" class="rw-num">Sim</th>
            <th scope="col" class="rw-num">Pace</th>
            <th scope="col" class="rw-num">Real</th>
            <th scope="col" class="rw-num">Diff</th>
          </tr>
        </thead>
        <tbody>
          {#each table as row (row.teamId)}
            {@const team = teamOf(scenario, row.teamId)}
            {@const pace = row.gamesPlayed === 0 ? 0 : (row.wins / row.gamesPlayed) * 82}
            {@const diff = pace - row.realWins}
            <tr
              data-user={row.isUserTeam ? 'true' : undefined}
              data-cutoff={row.seed === 8 ? 'true' : undefined}
              data-out={!row.qualified && row.gamesPlayed >= 20 ? 'true' : undefined}
            >
              <td class="rw-seed-cell">{row.seed}</td>
              <th scope="row">
                <span class="rw-standings-team">
                  <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="sm" />
                  <span class="rw-standings-team-copy">
                    <span class="rw-standings-abbr">{row.abbreviation}</span>
                    <span class="rw-standings-name">{row.displayName}</span>
                  </span>
                </span>
              </th>
              <td class="rw-num rw-sim-cell">{row.wins}–{row.losses}</td>
              <td class="rw-num rw-pace-cell">
                {row.gamesPlayed === 0 ? '—' : pace.toFixed(1)}
              </td>
              <td class="rw-num rw-real-cell">{row.realWins}–{row.realLosses}</td>
              <td
                class="rw-num rw-diff-cell"
                data-sign={diff > 0.5 ? 'up' : diff < -0.5 ? 'down' : 'even'}
              >
                {row.gamesPlayed === 0 ? '—' : `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <div class="rw-league-grid">
    <section class="rw-awards-card" aria-labelledby="rw-league-awards-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">Awards board</p>
          <h2 id="rw-league-awards-title" class="rw-card-title">Live races</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><Trophy size={16} /></span>
      </div>
      <div class="rw-award-grid">
        {#each awards as award (award.id)}
          {@const lineup = isLineupAward(award)}
          <article
            class="rw-award-card"
            data-decided={award.decided ? 'true' : undefined}
            data-lineup={lineup ? 'true' : undefined}
          >
            <div class="rw-award-head">
              <div>
                <h3 class="rw-award-title">{award.title}</h3>
                <p class="rw-award-subtitle">{award.subtitle}</p>
              </div>
              {#if award.decided}
                <span class="rw-award-status" data-final="true"
                  ><Crown size={12} aria-hidden="true" /> Final</span
                >
              {:else}
                <span class="rw-award-status">In progress</span>
              {/if}
            </div>
            <p class="rw-award-desc">{award.description}</p>

            {#if award.candidates.length === 0}
              <p class="rw-award-pending">
                {award.decided ? 'No qualified candidates.' : 'Decided after the postseason.'}
              </p>
            {:else if lineup}
              <ol class="rw-lineup-list">
                {#each award.candidates.slice(0, 5) as candidate, index (candidate.playerId ?? `${candidate.displayName}-${index}`)}
                  {@const lineupFace = findPlayer(scenario, candidate.playerId)?.player ?? null}
                  <li>
                    <span class="rw-lineup-slot">{['G', 'G', 'F', 'F', 'C'][index] ?? ''}</span>
                    {#if lineupFace}
                      <RewritePlayerFace player={lineupFace} size="sm" ring="soft" />
                    {:else}
                      <span class="rw-lineup-slot rw-lineup-slot-empty" aria-hidden="true">·</span>
                    {/if}
                    <span class="rw-lineup-copy">
                      <strong>{candidate.displayName}</strong>
                      <span>{candidate.teamName} · {candidate.statLine}</span>
                    </span>
                  </li>
                {/each}
              </ol>
            {:else if award.decided && award.winner}
              {@const winnerFace = findPlayer(scenario, award.winner.playerId)?.player ?? null}
              <div class="rw-award-winner">
                {#if winnerFace}
                  <RewritePlayerFace player={winnerFace} size="md" ring="soft" eager />
                {/if}
                <div class="rw-award-winner-copy">
                  <span class="rw-award-winner-tag">Winner</span>
                  <p class="rw-award-winner-name">{award.winner.displayName}</p>
                  <p class="rw-award-winner-meta">{award.winner.teamName}</p>
                  <p class="rw-award-winner-line">{award.winner.statLine}</p>
                  <p class="rw-award-winner-summary">{award.winner.summary}</p>
                </div>
              </div>
              {#if award.finalists.length > 1}
                <ol class="rw-finalist-list">
                  {#each award.finalists.slice(1) as candidate, index (candidate.playerId ?? `${candidate.displayName}-${index}`)}
                    {@const finalistFace = findPlayer(scenario, candidate.playerId)?.player ?? null}
                    <li>
                      <span class="rw-finalist-rank">{index + 2}</span>
                      {#if finalistFace}
                        <RewritePlayerFace player={finalistFace} size="xs" />
                      {:else}
                        <span class="rw-finalist-rank" aria-hidden="true">·</span>
                      {/if}
                      <span class="rw-finalist-name">{candidate.displayName}</span>
                      <span class="rw-finalist-line">{candidate.statLine}</span>
                    </li>
                  {/each}
                </ol>
              {/if}
            {:else}
              <ol class="rw-candidate-list">
                {#each award.candidates.slice(0, 5) as candidate, index (candidate.playerId ?? `${candidate.displayName}-${index}`)}
                  {@const candidateFace = findPlayer(scenario, candidate.playerId)?.player ?? null}
                  <li data-user={candidate.isUserTeam ? 'true' : undefined}>
                    <span class="rw-candidate-rank">{movementLabel(index)}</span>
                    {#if candidateFace}
                      <RewritePlayerFace player={candidateFace} size="xs" ring="soft" />
                    {:else}
                      <span class="rw-candidate-rank" aria-hidden="true">·</span>
                    {/if}
                    <span class="rw-candidate-copy">
                      <strong>{candidate.displayName}</strong>
                      <span>{candidate.teamName} · {candidate.statLine}</span>
                    </span>
                    <span class="rw-candidate-score">{candidate.score.toFixed(1)}</span>
                  </li>
                {/each}
              </ol>
            {/if}
          </article>
        {/each}
      </div>
    </section>

    <section class="rw-boards-card" aria-labelledby="rw-boards-title">
      <div class="rw-card-head">
        <div>
          <p class="rw-kicker">League leaderboards</p>
          <h2 id="rw-boards-title" class="rw-card-title">The number chase</h2>
        </div>
        <span class="rw-card-icon" aria-hidden="true"><BarChart3 size={16} /></span>
      </div>
      <SegmentedControl
        label="Leaderboard group"
        value={boardGroup}
        options={groupOptions}
        onchange={(value) => (boardGroup = value)}
      />
      <div class="rw-board-grid">
        {#each visibleBoards as board (board.id)}
          <article class="rw-board">
            <div class="rw-board-head">
              <h3 class="rw-board-title">{board.label}</h3>
              {#if board.group === 'team'}
                <span class="rw-board-group">Team</span>
              {:else if board.group === 'counting'}
                <span class="rw-board-group">Count</span>
              {:else if board.group === 'efficiency'}
                <span class="rw-board-group">Qualified</span>
              {:else if board.group === 'totals'}
                <span class="rw-board-group">Total</span>
              {:else if board.group === 'per-game'}
                <span class="rw-board-group">Per game</span>
              {:else}
                <span class="rw-board-group">{board.group}</span>
              {/if}
            </div>
            {#if board.entries.length === 0}
              <p class="rw-award-pending">No qualified players yet.</p>
            {:else}
              <ol class="rw-board-list">
                {#each leaderboardEntries(board) as entry (entry.rank)}
                  <li data-user={entry.teamId === scenario.teamId ? 'true' : undefined}>
                    <span class="rw-board-rank">{entry.rank}</span>
                    <span class="rw-board-name">
                      <strong>{entry.name}</strong>
                      <span>{entry.secondary}</span>
                    </span>
                    <span class="rw-board-value">{entry.displayValue}</span>
                  </li>
                {/each}
              </ol>
            {/if}
          </article>
        {/each}
      </div>
      {#if teamStatsNote(visibleBoards)}
        <p class="rw-card-desc rw-board-note">
          <ListOrdered size={13} aria-hidden="true" />
          {teamStatsNote(visibleBoards)}
        </p>
      {/if}
    </section>
  </div>
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: #93a2b1;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.11em;
    line-height: 1.4;
    text-transform: uppercase;
  }

  .rw-league {
    display: grid;
    gap: 1rem;
    color: #f3efe6;
  }

  .rw-standings-card,
  .rw-awards-card,
  .rw-boards-card {
    min-width: 0;
    padding: 1.05rem 1.1rem;
    border: 1px solid #26323e;
    border-radius: 0.8rem;
    background: #10161d;
  }

  .rw-card-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.65rem;
  }

  .rw-card-title {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.5rem, 3vw, 2rem);
    font-weight: 800;
    letter-spacing: 0.015em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-card-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border: 1px solid #2a3845;
    border-radius: 0.45rem;
    color: #9eacba;
    background: #0d141b;
  }

  .rw-card-desc {
    margin: 0 0 0.75rem;
    color: #93a2b1;
    font-size: 0.78rem;
    line-height: 1.5;
  }

  .rw-standings-wrap {
    overflow-x: auto;
    border: 1px solid #22303c;
    border-radius: 0.55rem;
  }

  .rw-standings-table {
    width: 100%;
    min-width: 41rem;
    border-collapse: collapse;
    font-size: 0.78rem;
  }

  .rw-standings-table thead th {
    padding: 0.55rem 0.65rem;
    border-bottom: 1px solid #24313d;
    background: #0c1319;
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.55rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .rw-standings-table tbody th,
  .rw-standings-table tbody td {
    padding: 0.5rem 0.65rem;
    border-bottom: 1px solid #1b2731;
    text-align: left;
    vertical-align: middle;
  }

  .rw-standings-table tbody tr:last-child th,
  .rw-standings-table tbody tr:last-child td {
    border-bottom: 0;
  }

  .rw-standings-table tbody tr[data-cutoff='true'] th,
  .rw-standings-table tbody tr[data-cutoff='true'] td {
    border-bottom-color: color-mix(in oklab, #e7b04b 55%, #1b2731);
  }

  .rw-standings-table tbody tr[data-user='true'] {
    background: color-mix(in oklab, var(--rw-accent) 18%, #0e151c);
  }

  .rw-standings-table tbody tr[data-out='true'] {
    opacity: 0.72;
  }

  .rw-standings-table .rw-num {
    text-align: right;
  }

  .rw-seed-cell {
    width: 2rem;
    color: #8192a2;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    text-align: center !important;
  }

  .rw-standings-team {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .rw-standings-team-copy {
    display: inline-flex;
    align-items: baseline;
    gap: 0.4rem;
    min-width: 0;
  }

  .rw-standings-abbr {
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-standings-name {
    overflow: hidden;
    color: #8f9eac;
    font-size: 0.72rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-sim-cell {
    color: #f5f1e8;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-pace-cell {
    color: #c9d4de;
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-real-cell {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-diff-cell {
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #9ba8b5;
  }

  .rw-diff-cell[data-sign='up'] {
    color: #8bd8b4;
  }

  .rw-diff-cell[data-sign='down'] {
    color: #e1a29d;
  }

  .rw-league-grid {
    display: grid;
    gap: 1rem;
  }

  @media (min-width: 1080px) {
    .rw-league-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }

  .rw-award-grid {
    display: grid;
    gap: 0.65rem;
  }

  @media (min-width: 640px) and (max-width: 1079px) {
    .rw-award-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-award-card {
    padding: 0.8rem 0.85rem;
    border: 1px solid #22303c;
    border-radius: 0.6rem;
    background: #0d141b;
  }

  .rw-award-card[data-decided='true'] {
    border-color: color-mix(in oklab, #e7b04b 38%, #22303c);
    background:
      radial-gradient(90% 120% at 100% 0%, rgb(231 176 75 / 0.09) 0%, transparent 55%), #0d141b;
  }

  .rw-award-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .rw-award-title {
    margin: 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.16rem;
    font-weight: 800;
    letter-spacing: 0.025em;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .rw-award-subtitle {
    margin: 0.2rem 0 0;
    color: #8f9eac;
    font-size: 0.7rem;
    line-height: 1.4;
  }

  .rw-award-status {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.25rem;
    padding: 0.16rem 0.4rem;
    border: 1px solid #2d3d4b;
    border-radius: 999px;
    color: #9eacba;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-award-status[data-final='true'] {
    border-color: rgb(231 176 75 / 0.45);
    color: #f0cf91;
    background: rgb(231 176 75 / 0.08);
  }

  .rw-award-desc {
    margin: 0.45rem 0 0.55rem;
    color: #8f9eac;
    font-size: 0.71rem;
    line-height: 1.45;
  }

  .rw-award-pending {
    margin: 0;
    color: #8192a2;
    font-size: 0.73rem;
    line-height: 1.45;
  }

  .rw-award-winner {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    padding: 0.55rem 0.6rem;
    border-left: 2px solid #e7b04b;
    background: rgb(255 255 255 / 0.03);
  }

  .rw-award-winner-copy {
    min-width: 0;
  }

  .rw-award-winner-tag {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .rw-award-winner-name {
    margin: 0.2rem 0 0;
    color: #fff7e8;
    font-family: var(--font-display);
    font-size: 1.45rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-award-winner-meta {
    margin: 0.2rem 0 0;
    color: #c9d4de;
    font-size: 0.72rem;
  }

  .rw-award-winner-line {
    margin: 0.25rem 0 0;
    color: #e7edf2;
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-award-winner-summary {
    margin: 0.25rem 0 0;
    color: #93a2b1;
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .rw-finalist-list,
  .rw-candidate-list,
  .rw-lineup-list {
    display: grid;
    gap: 0.35rem;
    margin: 0.55rem 0 0;
    padding: 0;
    list-style: none;
  }

  .rw-finalist-list li {
    display: grid;
    grid-template-columns: 1.2rem 1.5rem minmax(0, 1fr) auto;
    gap: 0.4rem;
    align-items: center;
    color: #9eacba;
    font-size: 0.72rem;
  }

  .rw-finalist-rank {
    color: #7f90a0;
    font-family: var(--font-mono);
    font-size: 0.6rem;
  }

  .rw-finalist-name {
    color: #d5dde5;
    font-weight: 600;
  }

  .rw-finalist-line {
    color: #8f9eac;
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }

  .rw-candidate-list li {
    display: grid;
    grid-template-columns: 2.6rem 1.5rem minmax(0, 1fr) auto;
    gap: 0.45rem;
    align-items: center;
    color: #aebbc7;
    font-size: 0.73rem;
  }

  .rw-candidate-list li[data-user='true'] .rw-candidate-copy strong {
    color: #fff;
  }

  .rw-candidate-rank {
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .rw-candidate-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .rw-candidate-copy strong {
    overflow: hidden;
    color: #e7edf2;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-candidate-copy span {
    overflow: hidden;
    color: #8b9baa;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-candidate-score {
    color: #c9d4de;
    font-family: var(--font-mono);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
  }

  .rw-lineup-list li {
    display: grid;
    grid-template-columns: 1.5rem 2.25rem minmax(0, 1fr);
    gap: 0.45rem;
    align-items: center;
  }

  .rw-lineup-slot {
    display: grid;
    place-items: center;
    height: 1.3rem;
    border-radius: 0.25rem;
    background: #1a2631;
    color: #e7b04b;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }

  .rw-lineup-copy {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
  }

  .rw-lineup-copy strong {
    color: #f3efe6;
    font-size: 0.78rem;
    font-weight: 700;
  }

  .rw-lineup-copy span {
    overflow: hidden;
    color: #8f9eac;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-board-grid {
    display: grid;
    gap: 0.65rem;
    margin-top: 0.7rem;
  }

  @media (min-width: 640px) {
    .rw-board-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .rw-board {
    padding: 0.75rem 0.8rem;
    border: 1px solid #22303c;
    border-radius: 0.55rem;
    background: #0d141b;
  }

  .rw-board-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.45rem;
  }

  .rw-board-title {
    margin: 0;
    color: #f3efe6;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-board-group {
    color: #8293a3;
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-board-list {
    display: grid;
    gap: 0.28rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-board-list li {
    display: grid;
    grid-template-columns: 1.2rem minmax(0, 1fr) auto;
    align-items: baseline;
    gap: 0.4rem;
    font-size: 0.72rem;
  }

  .rw-board-list li[data-user='true'] .rw-board-name strong {
    color: #fff;
  }

  .rw-board-rank {
    color: #8192a2;
    font-family: var(--font-mono);
    font-size: 0.58rem;
  }

  .rw-board-name {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .rw-board-name strong {
    overflow: hidden;
    color: #e7edf2;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-board-name span {
    flex: none;
    color: #8596a6;
    font-family: var(--font-mono);
    font-size: 0.54rem;
  }

  .rw-board-value {
    color: #f5f1e8;
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .rw-board-note {
    display: flex;
    align-items: flex-start;
    gap: 0.4rem;
    margin: 0.75rem 0 0;
  }
</style>
