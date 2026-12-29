<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { Crown, Trophy } from '@lucide/svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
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

  const hasPlayoffs = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  type LeagueSection = 'standings' | 'awards' | 'leaders' | 'playoffs';
  let section = $state<LeagueSection>('standings');

  type ConfView = 'west' | 'east' | 'both';
  // svelte-ignore state_referenced_locally
  let confView = $state<ConfView>(scenario.conference);

  type LeaderboardGroup = 'per-game' | 'efficiency' | 'totals' | 'more';
  const groupOptions: readonly { readonly value: LeaderboardGroup; readonly label: string }[] = [
    { value: 'per-game', label: 'Per game' },
    { value: 'efficiency', label: 'Efficiency' },
    { value: 'totals', label: 'Totals' },
    { value: 'more', label: 'More' },
  ];
  let boardGroup = $state<LeaderboardGroup>('per-game');

  const sectionOptions = $derived<
    readonly { readonly value: LeagueSection; readonly label: string }[]
  >([
    { value: 'standings', label: 'Standings' },
    { value: 'awards', label: 'Awards' },
    { value: 'leaders', label: 'Leaders' },
    ...(hasPlayoffs ? [{ value: 'playoffs' as const, label: 'Playoffs' }] : []),
  ]);

  const standings = $derived(rewriteStandings(run, scenario));
  const awards = $derived(rewriteAwards(run, scenario).awards);
  const leaderboards = $derived(rewriteLeaderboards(run, scenario));
  const visibleBoards = $derived(
    boardGroup === 'more'
      ? leaderboards.filter((board) => !['per-game', 'efficiency', 'totals'].includes(board.group))
      : leaderboards.filter((board) => board.group === boardGroup),
  );

  const LINEUP_AWARDS = new Set(['all-league', 'all-defensive', 'all-rookie']);
  const PLAYOFF_AWARDS = new Set(['ecf-mvp', 'wcf-mvp', 'finals-mvp']);
  const activeMajorAwards = $derived(
    awards.filter(
      (a) =>
        !LINEUP_AWARDS.has(a.id) &&
        (!PLAYOFF_AWARDS.has(a.id) || a.decided || a.candidates.length > 0),
    ),
  );
  const pendingPlayoffAwards = $derived(
    awards.filter((a) => PLAYOFF_AWARDS.has(a.id) && !a.decided && a.candidates.length === 0),
  );
  const lineupAwards = $derived(awards.filter((a) => LINEUP_AWARDS.has(a.id)));

  /** Splits "25.8 PTS · 6.4 REB · 4.6 AST" into structured stat pills for crisp display. */
  function parseStatChips(statLine: string): { value: string; label: string }[] {
    return statLine
      .split('·')
      .map((part) => part.trim())
      .filter(Boolean)
      .slice(0, 4)
      .map((part) => {
        const match = part.match(/^([+-]?\d+(?:\.\d+)?%?)\s+(.+)$/);
        if (match) return { value: match[1] ?? part, label: (match[2] ?? '').toUpperCase() };
        return { value: part, label: '' };
      });
  }

  function compactStatLine(statLine: string): string {
    return statLine
      .split('·')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' · ');
  }

  function isLineupAward(award: RewriteAwardBoard): boolean {
    return LINEUP_AWARDS.has(award.id);
  }

  function gamesBack(
    leader: { wins: number; losses: number },
    row: { wins: number; losses: number },
  ): string {
    const gb = (leader.wins - row.wins + (row.losses - leader.losses)) / 2;
    if (gb <= 0) return '—';
    return gb.toFixed(1).replace(/\.0$/, '.0');
  }

  function formatStreak(streak: number): string {
    if (streak === 0) return '—';
    return streak > 0 ? `W${streak}` : `L${Math.abs(streak)}`;
  }

  function formatPct(pct: number, games: number): string {
    if (games === 0) return '.000';
    return pct.toFixed(3).replace(/^0/, '');
  }

  function leaderboardEntries(
    board: RewriteLeaderboard,
  ): readonly RewriteLeaderboard['entries'][number][] {
    return board.entries.slice(0, 10);
  }

  const teamStatsNote = $derived(
    visibleBoards.some((board) => board.group === 'team')
      ? 'Team ratings use estimated possessions derived from box scores.'
      : null,
  );
</script>

{#snippet StandingsTable(title: string, rows: typeof standings.east, compact: boolean)}
  {@const leader = rows[0] ?? { wins: 0, losses: 0 }}
  <section class="rw-st-card" aria-label={`${title} standings`}>
    <div class="rw-st-card-head">
      <h3>{title}</h3>
      <span>TOP 8 QUALIFY</span>
    </div>
    <div class="rw-st-wrap">
      <table class="rw-st-table" data-compact={compact ? 'true' : undefined}>
        <thead>
          <tr>
            <th scope="col" class="rw-c">#</th>
            <th scope="col">TEAM</th>
            <th scope="col" class="rw-r">W–L</th>
            <th scope="col" class="rw-r rw-hide-sm">PCT</th>
            <th scope="col" class="rw-r rw-hide-sm">GB</th>
            {#if !compact}
              <th scope="col" class="rw-r rw-hide-md">PPG±</th>
              <th scope="col" class="rw-c rw-hide-sm">STRK</th>
            {/if}
            <th scope="col" class="rw-r rw-hide-xs">PACE</th>
            <th scope="col" class="rw-r rw-gold">REAL</th>
            <th scope="col" class="rw-r">VS REAL</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.teamId)}
            {@const team = teamOf(scenario, row.teamId)}
            {@const pace = row.gamesPlayed === 0 ? 0 : (row.wins / row.gamesPlayed) * 82}
            {@const diff = pace - row.realWins}
            {@const avgDiff = row.gamesPlayed === 0 ? 0 : row.pointDifferential / row.gamesPlayed}
            <tr
              data-user={row.isUserTeam ? 'true' : undefined}
              data-out={!row.qualified && row.gamesPlayed >= 20 ? 'true' : undefined}
            >
              <td class="rw-c rw-seed">{row.seed}</td>
              <th scope="row">
                <div class="rw-team-cell">
                  <RewriteTeamLogo {team} seasonKey={scenario.seasonKey} size="sm" />
                  <span class="rw-team-abbr">{row.abbreviation}</span>
                  {#if !compact}
                    <span class="rw-team-name">{row.displayName}</span>
                  {/if}
                </div>
              </th>
              <td class="rw-r rw-wl">{row.wins}–{row.losses}</td>
              <td class="rw-r rw-mono rw-hide-sm">{formatPct(row.winPct, row.gamesPlayed)}</td>
              <td class="rw-r rw-mono rw-muted rw-hide-sm">{gamesBack(leader, row)}</td>
              {#if !compact}
                <td
                  class="rw-r rw-mono rw-hide-md"
                  data-sign={avgDiff > 0.2 ? 'up' : avgDiff < -0.2 ? 'down' : 'even'}
                >
                  {row.gamesPlayed === 0 ? '—' : `${avgDiff > 0 ? '+' : ''}${avgDiff.toFixed(1)}`}
                </td>
                <td class="rw-c rw-hide-sm">
                  {#if row.streak !== 0}
                    <span class="rw-strk" data-won={row.streak > 0 ? 'true' : 'false'}>
                      {formatStreak(row.streak)}
                    </span>
                  {:else}
                    <span class="rw-muted">—</span>
                  {/if}
                </td>
              {/if}
              <td class="rw-r rw-mono rw-hide-xs">
                {row.gamesPlayed === 0 ? '—' : pace.toFixed(1)}
              </td>
              <td class="rw-r rw-mono rw-gold">{row.realWins}–{row.realLosses}</td>
              <td class="rw-r">
                {#if row.gamesPlayed === 0}
                  <span class="rw-muted">—</span>
                {:else}
                  <span
                    class="rw-diff-pill"
                    data-sign={diff > 0.5 ? 'up' : diff < -0.5 ? 'down' : 'even'}
                  >
                    {diff > 0 ? '+' : ''}{diff.toFixed(1)}
                  </span>
                {/if}
              </td>
            </tr>
            {#if row.seed === 8}
              <tr class="rw-cutoff-row" aria-hidden="true">
                <td colspan={compact ? 7 : 10}>
                  <span>PLAYOFF CUTOFF</span>
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/snippet}

<div class="rw-league">
  <!-- Clean Top League Sub-Navigation Bar (eliminates endless scroll & void!) -->
  <header class="rw-lg-bar">
    <div class="rw-lg-bar-left">
      <p class="rw-kicker">LEAGUE CENTRAL · {scenario.seasonKey}</p>
      <h2 class="rw-lg-title">
        {#if section === 'standings'}
          Standings &amp; Pace
        {:else if section === 'awards'}
          Live Award Races
        {:else if section === 'leaders'}
          Statistical Leaders
        {:else}
          Playoff Bracket
        {/if}
      </h2>
    </div>

    <div class="rw-lg-bar-right">
      <SegmentedControl
        label="League section"
        value={section}
        options={sectionOptions}
        onchange={(next) => (section = next)}
      />
    </div>
  </header>

  {#if section === 'standings'}
    <!-- Standings View with East / West / Both switcher -->
    <div class="rw-lg-toolbar">
      <span class="rw-lg-legend">
        <i></i><span>White is your sim</span>
        <b class="rw-gold-dot"></b><span class="rw-gold">Gold is real {scenario.seasonKey}</span>
      </span>
      <SegmentedControl
        label="Conference filter"
        value={confView}
        options={[
          { value: 'east', label: 'East' },
          { value: 'west', label: 'West' },
          { value: 'both', label: 'Both' },
        ]}
        onchange={(next) => (confView = next)}
      />
    </div>

    {#if confView === 'both'}
      <div class="rw-st-dual">
        {@render StandingsTable('WESTERN CONFERENCE', standings.west, true)}
        {@render StandingsTable('EASTERN CONFERENCE', standings.east, true)}
      </div>
    {:else if confView === 'west'}
      {@render StandingsTable('WESTERN CONFERENCE', standings.west, false)}
    {:else}
      {@render StandingsTable('EASTERN CONFERENCE', standings.east, false)}
    {/if}
  {:else if section === 'awards'}
    <!-- Dramatic Broadcast Awards Board: MVP featured wide + balanced 3-col active races -->
    <section class="rw-aw-grid" aria-label="Individual award races">
      {#each activeMajorAwards as award (award.id)}
        {@const hero = award.winner ?? award.candidates[0] ?? null}
        {@const heroPlayer = hero ? (findPlayer(scenario, hero.playerId)?.player ?? null) : null}
        {@const heroTeam = hero ? teamOf(scenario, hero.teamId) : null}
        {@const heroChips = hero ? parseStatChips(hero.statLine) : []}
        {@const topScore = Math.max(0.1, hero?.score ?? 1)}
        {@const isFeatured = award.id === 'mvp'}
        {@const runners =
          award.decided && award.finalists.length > 1
            ? award.finalists.slice(1, 5)
            : award.candidates.slice(1, 5)}
        <article
          class="rw-aw-card"
          data-featured={isFeatured ? 'true' : undefined}
          data-decided={award.decided ? 'true' : undefined}
          data-user={hero?.isUserTeam ? 'true' : undefined}
          style={heroTeam
            ? `--aw-color:${heroTeam.colors.primary};--aw-color-2:${heroTeam.colors.secondary};`
            : undefined}
        >
          <!-- Dramatic Team-Lit Hero Stage -->
          <div class="rw-aw-stage">
            <div class="rw-aw-stage-bg" aria-hidden="true">
              <span class="rw-aw-rank-ghost">{award.decided ? '★' : '1'}</span>
              {#if heroTeam}
                <span class="rw-aw-logo-ghost">
                  <RewriteTeamLogo team={heroTeam} seasonKey={scenario.seasonKey} size="xl" />
                </span>
              {/if}
            </div>

            <div class="rw-aw-stage-copy">
              <div class="rw-aw-stage-meta">
                <span class="rw-aw-kicker">{award.title}</span>
                {#if award.decided}
                  <span class="rw-aw-badge" data-final="true">
                    <Crown size={10} aria-hidden="true" /> WINNER
                  </span>
                {:else if hero?.isUserTeam}
                  <span class="rw-aw-badge" data-you="true">YOUR TEAM</span>
                {:else}
                  <span class="rw-aw-badge">LIVE</span>
                {/if}
              </div>

              {#if hero !== null}
                <div class="rw-aw-leader-meta">
                  {#if heroTeam}
                    <RewriteTeamLogo team={heroTeam} seasonKey={scenario.seasonKey} size="xs" />
                    <span>{heroTeam.displayName}</span>
                  {/if}
                </div>
                <h3 class="rw-aw-hero-name">{hero.displayName}</h3>

                <!-- Crisp Big Stat Pills -->
                {#if heroChips.length > 0}
                  <div class="rw-aw-chips">
                    {#each heroChips as chip, ci (ci)}
                      <span class="rw-aw-chip">
                        <strong>{chip.value}</strong>
                        {#if chip.label}<em>{chip.label}</em>{/if}
                      </span>
                    {/each}
                  </div>
                {:else}
                  <p class="rw-aw-hero-fallback">{hero.statLine}</p>
                {/if}
              {:else}
                <h3 class="rw-aw-hero-name rw-aw-empty-name">Pending</h3>
                <p class="rw-aw-hero-fallback">No qualified candidates yet.</p>
              {/if}
            </div>

            {#if hero !== null}
              <div class="rw-aw-stage-cutout" aria-hidden="true">
                {#if heroPlayer}
                  <RewritePlayerFace player={heroPlayer} size="fill" variant="cutout" eager />
                {:else if heroTeam}
                  <RewriteTeamLogo team={heroTeam} seasonKey={scenario.seasonKey} size="xl" eager />
                {/if}
              </div>
            {/if}
          </div>

          <!-- Readable Runners-Up Race Strip with Stats & Gap Bars -->
          {#if runners.length > 0}
            <ol class="rw-aw-runners">
              {#each runners as cand, i (cand.playerId ?? `${cand.displayName}-${i}`)}
                {@const rFace = findPlayer(scenario, cand.playerId)?.player ?? null}
                {@const rTeam = teamOf(scenario, cand.teamId)}
                {@const gapPct = Math.min(100, Math.max(12, (cand.score / topScore) * 100))}
                <li data-user={cand.isUserTeam ? 'true' : undefined}>
                  <span class="rw-aw-rank">{i + 2}</span>
                  <div class="rw-aw-r-face">
                    {#if rFace}
                      <RewritePlayerFace
                        player={rFace}
                        size="sm"
                        ring={cand.isUserTeam ? 'lime' : 'none'}
                      />
                    {:else}
                      <RewriteTeamLogo team={rTeam} seasonKey={scenario.seasonKey} size="sm" />
                    {/if}
                  </div>
                  <div class="rw-aw-r-copy">
                    <div class="rw-aw-r-top">
                      <strong>{cand.displayName}</strong>
                      <span class="rw-aw-r-team">{rTeam.abbreviation}</span>
                    </div>
                    <span class="rw-aw-r-stats">{compactStatLine(cand.statLine)}</span>
                    <div class="rw-aw-r-bar" aria-hidden="true">
                      <span style:width={`${gapPct}%`}></span>
                    </div>
                  </div>
                  <span class="rw-aw-r-score">{cand.score.toFixed(1)}</span>
                </li>
              {/each}
            </ol>
          {/if}
        </article>
      {/each}
    </section>

    {#if pendingPlayoffAwards.length > 0}
      <div class="rw-aw-pending-strip">
        <span class="rw-aw-pending-label">
          <Trophy size={13} aria-hidden="true" /> DECIDED IN PLAYOFFS
        </span>
        <div class="rw-aw-pending-chips">
          {#each pendingPlayoffAwards as pa (pa.id)}
            <span>{pa.title}</span>
          {/each}
        </div>
      </div>
    {/if}

    <!-- Positional All-League Honors (Readable 2-Line Rows with Full Stats) -->
    {#if lineupAwards.length > 0}
      <div class="rw-subhead">
        <Trophy size={14} aria-hidden="true" />
        <span>ALL-LEAGUE POSITIONAL HONORS</span>
      </div>
      <section class="rw-aw-lineup-grid" aria-label="All-League team selections">
        {#each lineupAwards as award (award.id)}
          {#if isLineupAward(award)}
            <article class="rw-aw-card rw-aw-lineup-card">
              <header class="rw-aw-lineup-head">
                <div>
                  <h3 class="rw-aw-lineup-title">{award.title}</h3>
                  <p class="rw-aw-sub">{award.subtitle}</p>
                </div>
                <span class="rw-aw-badge">{award.decided ? 'FINAL' : 'LIVE'}</span>
              </header>
              <ol class="rw-lineup">
                {#each award.candidates.slice(0, 5) as cand, i (cand.playerId ?? `${cand.displayName}-${i}`)}
                  {@const face = findPlayer(scenario, cand.playerId)?.player ?? null}
                  {@const lTeam = teamOf(scenario, cand.teamId)}
                  <li data-user={cand.isUserTeam ? 'true' : undefined}>
                    <span class="rw-slot">{['G', 'G', 'F', 'F', 'C'][i] ?? ''}</span>
                    {#if face}
                      <RewritePlayerFace
                        player={face}
                        size="sm"
                        ring={cand.isUserTeam ? 'lime' : 'soft'}
                      />
                    {/if}
                    <div class="rw-lineup-copy">
                      <div class="rw-lineup-name-row">
                        <strong>{cand.displayName}</strong>
                        <em>{lTeam.abbreviation}</em>
                      </div>
                      <span>{compactStatLine(cand.statLine)}</span>
                    </div>
                  </li>
                {/each}
              </ol>
            </article>
          {/if}
        {/each}
      </section>
    {/if}
  {:else if section === 'leaders'}
    <!-- Full-Width Balanced Leaderboard Grid with #1 Portrait Spotlight! -->
    <div class="rw-lg-toolbar">
      <span class="rw-lg-subtext">
        {visibleBoards.length} boards · top 10 qualified leaders
      </span>
      <SegmentedControl
        label="Leaderboard group"
        value={boardGroup}
        options={groupOptions}
        onchange={(next) => (boardGroup = next)}
      />
    </div>

    <section class="rw-ld-grid" aria-label="Statistical leaderboards">
      {#each visibleBoards as board (board.id)}
        {@const entries = leaderboardEntries(board)}
        {@const top = entries[0] ?? null}
        {@const topPlayer = top?.playerId
          ? (findPlayer(scenario, top.playerId)?.player ?? null)
          : null}
        {@const topTeam = top ? teamOf(scenario, top.teamId) : null}
        <article class="rw-ld-card">
          <header class="rw-ld-head">
            <h3>{board.label}</h3>
            <span>{board.group === 'team' ? 'TEAM' : board.group.toUpperCase()}</span>
          </header>

          {#if top === null}
            <p class="rw-aw-empty">No qualified players yet.</p>
          {:else}
            <div
              class="rw-ld-spotlight"
              data-user={top.teamId === scenario.teamId ? 'true' : undefined}
            >
              <div class="rw-ld-spot-media">
                {#if topPlayer}
                  <RewritePlayerFace
                    player={topPlayer}
                    size="md"
                    ring={top.teamId === scenario.teamId ? 'lime' : 'soft'}
                  />
                {:else if topTeam}
                  <RewriteTeamLogo team={topTeam} seasonKey={scenario.seasonKey} size="md" />
                {/if}
              </div>
              <div class="rw-ld-spot-copy">
                <span class="rw-ld-spot-kicker">#1 LEADER · {topTeam?.abbreviation ?? ''}</span>
                <strong>{top.name}</strong>
                <span>{top.secondary}</span>
              </div>
              <span class="rw-ld-spot-val">{top.displayValue}</span>
            </div>

            <ol class="rw-ld-list">
              {#each entries.slice(1) as entry (entry.rank)}
                <li data-user={entry.teamId === scenario.teamId ? 'true' : undefined}>
                  <span class="rw-ld-rank">{entry.rank}</span>
                  <RewriteTeamLogo
                    team={teamOf(scenario, entry.teamId)}
                    seasonKey={scenario.seasonKey}
                    size="xs"
                  />
                  <span class="rw-ld-name">
                    <strong>{entry.name}</strong>
                    <em>{entry.secondary}</em>
                  </span>
                  <span class="rw-ld-val">{entry.displayValue}</span>
                </li>
              {/each}
            </ol>
          {/if}
        </article>
      {/each}
    </section>

    {#if teamStatsNote}
      <p class="rw-ld-note">{teamStatsNote}</p>
    {/if}
  {:else}
    <!-- Dedicated Full-Width Symmetrical Playoff Bracket -->
    <RewriteBracket
      {scenario}
      series={run.playoffs.series}
      championTeamId={run.playoffs.championTeamId}
    />
  {/if}
</div>

<style>
  .rw-kicker {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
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

  .rw-league {
    display: grid;
    gap: 0.85rem;
    color: var(--rw-ink);
  }

  /* Header Bar */
  .rw-lg-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.65rem 1rem;
    padding: 0.75rem 0.95rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-lg-title {
    margin: 0.12rem 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 3vw, 2rem);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-lg-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.55rem 1rem;
  }

  .rw-lg-legend {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .rw-lg-legend i,
  .rw-gold-dot {
    display: inline-block;
    width: 0.55rem;
    height: 0.55rem;
    border-radius: 0.12rem;
    background: #f8f9fb;
  }

  .rw-gold-dot {
    margin-left: 0.4rem;
    background: var(--rw-real);
  }

  .rw-lg-subtext {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  /* STANDINGS */
  .rw-st-dual {
    display: grid;
    gap: 0.85rem;
  }

  @media (min-width: 1080px) {
    .rw-st-dual {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      align-items: start;
    }
  }

  .rw-st-card {
    min-width: 0;
    overflow: hidden;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-st-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.65rem 0.85rem;
    border-bottom: 1px solid var(--rw-line);
    background: #101116;
  }

  .rw-st-card-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    letter-spacing: 0.05em;
  }

  .rw-st-card-head span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-st-wrap {
    overflow-x: auto;
  }

  .rw-st-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.78rem;
  }

  .rw-st-table thead th {
    padding: 0.52rem 0.6rem;
    border-bottom: 1px solid var(--rw-line-strong);
    background: #0d0e13;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    white-space: nowrap;
    text-align: left;
  }

  .rw-st-table tbody tr {
    background: #161820;
    border-bottom: 1px solid rgb(255 255 255 / 0.08);
  }

  .rw-st-table tbody tr:nth-child(4n + 2),
  .rw-st-table tbody tr:nth-child(4n + 4) {
    background: #12141b;
  }

  .rw-st-table tbody tr:hover:not(.rw-cutoff-row):not([data-user='true']) {
    background: #20232f;
  }

  .rw-st-table tbody tr[data-user='true'] {
    background: rgb(212 245 54 / 0.16) !important;
    box-shadow: inset 4px 0 0 #d4f536;
  }

  .rw-st-table tbody tr[data-out='true']:not([data-user='true']) {
    opacity: 0.72;
  }

  .rw-st-table tbody th,
  .rw-st-table tbody td {
    padding: 0.48rem 0.6rem;
    vertical-align: middle;
    white-space: nowrap;
  }

  .rw-r {
    text-align: right !important;
  }
  .rw-c {
    text-align: center !important;
  }

  .rw-seed {
    width: 2rem;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.64rem;
    font-weight: 800;
  }

  .rw-team-cell {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-width: 0;
  }

  .rw-team-abbr {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    letter-spacing: 0.04em;
  }

  .rw-team-name {
    color: var(--rw-muted);
    font-size: 0.74rem;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .rw-wl {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-mono {
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    color: #c8cdd8;
  }

  .rw-mono[data-sign='up'] {
    color: #4ade80;
  }
  .rw-mono[data-sign='down'] {
    color: #f87171;
  }

  .rw-strk {
    display: inline-block;
    padding: 0.1rem 0.34rem;
    border-radius: 0.14rem;
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 800;
  }

  .rw-strk[data-won='true'] {
    background: rgb(34 197 94 / 0.2);
    color: #4ade80;
  }

  .rw-strk[data-won='false'] {
    background: rgb(239 68 68 / 0.2);
    color: #f87171;
  }

  .rw-diff-pill {
    display: inline-block;
    min-width: 2.8rem;
    padding: 0.12rem 0.38rem;
    border-radius: 0.14rem;
    background: #232632;
    color: #c8cdd8;
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  .rw-diff-pill[data-sign='up'] {
    background: rgb(34 197 94 / 0.18);
    color: #4ade80;
  }

  .rw-diff-pill[data-sign='down'] {
    background: rgb(239 68 68 / 0.18);
    color: #f87171;
  }

  .rw-cutoff-row td {
    padding: 0.2rem 0.6rem !important;
    background: rgb(245 184 46 / 0.1) !important;
    border-top: 1px solid rgb(245 184 46 / 0.48);
    border-bottom: 1px solid rgb(245 184 46 / 0.48);
    text-align: center;
  }

  .rw-cutoff-row span {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.16em;
  }

  @media (max-width: 780px) {
    .rw-hide-md {
      display: none;
    }
  }
  @media (max-width: 600px) {
    .rw-hide-sm {
      display: none;
    }
    .rw-team-name {
      display: none;
    }
  }
  @media (max-width: 440px) {
    .rw-hide-xs {
      display: none;
    }
  }

  /* DRAMATIC AWARDS BOARD — MVP featured wide + team-lit cutout stages + readable runner stats */
  .rw-aw-grid {
    display: grid;
    gap: 0.9rem;
  }

  @media (min-width: 720px) {
    .rw-aw-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1120px) {
    .rw-aw-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .rw-aw-card[data-featured='true'] {
      grid-column: span 2;
    }
  }

  .rw-aw-lineup-grid {
    display: grid;
    gap: 0.9rem;
  }

  @media (min-width: 900px) {
    .rw-aw-lineup-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .rw-aw-card {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-width: 0;
    border: 1px solid rgb(255 255 255 / 0.14);
    border-radius: 0.3rem;
    background: #14151c;
    box-shadow: 0 14px 32px -18px rgb(0 0 0 / 0.85);
  }

  .rw-aw-card[data-user='true'] {
    border-color: rgb(212 245 54 / 0.55);
  }

  .rw-aw-card[data-decided='true'] {
    border-color: rgb(245 184 46 / 0.6);
  }

  /* Team-Lit Dramatic Hero Stage */
  .rw-aw-stage {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 7.4rem;
    align-items: end;
    gap: 0.45rem;
    min-height: 9.2rem;
    padding: 0.85rem 0.7rem 0.75rem 0.9rem;
    overflow: hidden;
    border-bottom: 2px solid color-mix(in oklab, var(--aw-color, #f5b82e) 75%, #000);
    background:
      radial-gradient(
        85% 130% at 88% 100%,
        color-mix(in oklab, var(--aw-color, #f5b82e) 58%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(125deg, #171923 0%, #0e0f15 100%);
  }

  .rw-aw-card[data-featured='true'] .rw-aw-stage {
    grid-template-columns: minmax(0, 1fr) 11.5rem;
    min-height: 11.2rem;
    padding: 1.05rem 1.1rem 0.9rem 1.2rem;
  }

  @media (max-width: 520px) {
    .rw-aw-card[data-featured='true'] .rw-aw-stage {
      grid-template-columns: minmax(0, 1fr) 7.4rem;
      min-height: 9.6rem;
    }
  }

  .rw-aw-stage-bg {
    position: absolute;
    inset: 0;
    pointer-events: none;
    overflow: hidden;
  }

  .rw-aw-rank-ghost {
    position: absolute;
    left: 0.4rem;
    bottom: -0.25em;
    color: rgb(255 255 255 / 0.055);
    font-family: var(--font-display);
    font-size: 8.5rem;
    font-weight: 800;
    line-height: 0.75;
    user-select: none;
  }

  .rw-aw-logo-ghost {
    position: absolute;
    top: -0.6rem;
    right: -0.5rem;
    opacity: 0.16;
    filter: blur(0.4px);
    transform: scale(1.25);
  }

  .rw-aw-stage-copy {
    position: relative;
    z-index: 2;
    display: grid;
    gap: 0.34rem;
    align-self: stretch;
    align-content: start;
    min-width: 0;
  }

  .rw-aw-stage-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }

  .rw-aw-kicker {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.09em;
    text-transform: uppercase;
  }

  .rw-aw-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 0.2rem;
    padding: 0.12rem 0.34rem;
    border-radius: 0.12rem;
    background: rgb(255 255 255 / 0.12);
    color: #e4e7ee;
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-aw-badge[data-you='true'] {
    background: var(--rw-lime);
    color: #0b0d10;
  }

  .rw-aw-badge[data-final='true'] {
    background: var(--rw-real);
    color: #0b0d10;
  }

  .rw-aw-leader-meta {
    display: inline-flex;
    align-items: center;
    gap: 0.32rem;
    color: #c8cdd8;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-aw-hero-name {
    margin: 0;
    color: #ffffff;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 2.4vw, 1.95rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.92;
    text-transform: uppercase;
    text-shadow: 0 3px 14px rgb(0 0 0 / 0.65);
  }

  .rw-aw-card[data-featured='true'] .rw-aw-hero-name {
    font-size: clamp(2rem, 3.6vw, 2.95rem);
  }

  .rw-aw-empty-name {
    color: var(--rw-dim);
  }

  .rw-aw-empty {
    margin: 0;
    color: var(--rw-dim);
    font-size: 0.74rem;
  }

  .rw-aw-hero-fallback {
    margin: 0;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.6rem;
  }

  /* Crisp Readable Stat Pills on Award Leader */
  .rw-aw-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    margin-top: 0.25rem;
  }

  .rw-aw-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.2rem;
    padding: 0.22rem 0.42rem;
    border: 1px solid rgb(255 255 255 / 0.16);
    border-radius: 0.18rem;
    background: rgb(9 10 14 / 0.72);
    backdrop-filter: blur(4px);
    line-height: 1;
  }

  .rw-aw-chip strong {
    color: #ffffff;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .rw-aw-card[data-featured='true'] .rw-aw-chip strong {
    font-size: 1.32rem;
    color: #d4f536;
  }

  .rw-aw-chip em {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-aw-stage-cutout {
    position: relative;
    z-index: 1;
    height: 8.1rem;
    margin-bottom: -0.75rem;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .rw-aw-card[data-featured='true'] .rw-aw-stage-cutout {
    height: 10.6rem;
    margin-bottom: -0.9rem;
  }

  @media (max-width: 520px) {
    .rw-aw-card[data-featured='true'] .rw-aw-stage-cutout {
      height: 8.2rem;
    }
  }

  /* Runners-Up with VISIBLE Stats + Relative Race Gap Bar */
  .rw-aw-runners {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-aw-runners li {
    display: grid;
    grid-template-columns: 1.25rem 2.35rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    padding: 0.5rem 0.72rem;
    border-bottom: 1px solid rgb(255 255 255 / 0.07);
    background: #14151c;
  }

  .rw-aw-runners li:nth-child(even) {
    background: #101218;
  }

  .rw-aw-runners li:last-child {
    border-bottom: 0;
  }

  .rw-aw-runners li[data-user='true'] {
    background: rgb(212 245 54 / 0.14);
    box-shadow: inset 3px 0 0 var(--rw-lime);
  }

  .rw-aw-rank {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.68rem;
    font-weight: 800;
    text-align: center;
  }

  .rw-aw-r-copy {
    display: grid;
    gap: 0.14rem;
    min-width: 0;
  }

  .rw-aw-r-top {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .rw-aw-r-top strong {
    color: #f8f9fb;
    font-size: 0.8rem;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-aw-r-team {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    flex: none;
  }

  .rw-aw-r-stats {
    color: #b4bbc8;
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-aw-r-bar {
    height: 2.5px;
    border-radius: 999px;
    background: rgb(255 255 255 / 0.08);
    overflow: hidden;
    margin-top: 0.08rem;
  }

  .rw-aw-r-bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: color-mix(in oklab, var(--aw-color, #f5b82e) 82%, #ffffff 10%);
  }

  .rw-aw-r-score {
    color: #dcdfe6;
    font-family: var(--font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  /* Compact Pending Postseason Awards Strip */
  .rw-aw-pending-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.6rem 0.85rem;
    border: 1px dashed rgb(255 255 255 / 0.16);
    border-radius: 0.25rem;
    background: #101116;
  }

  .rw-aw-pending-label {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.56rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-aw-pending-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }

  .rw-aw-pending-chips span {
    padding: 0.18rem 0.5rem;
    border: 1px solid rgb(255 255 255 / 0.12);
    border-radius: 0.16rem;
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.54rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .rw-subhead {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-top: 0.35rem;
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.6rem;
    font-weight: 800;
    letter-spacing: 0.1em;
  }

  .rw-aw-lineup-card {
    padding: 0.8rem;
    gap: 0.6rem;
  }

  .rw-aw-lineup-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .rw-aw-lineup-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .rw-aw-sub {
    margin: 0.16rem 0 0;
    color: var(--rw-dim);
    font-size: 0.66rem;
  }

  .rw-lineup {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-lineup li {
    display: grid;
    grid-template-columns: 1.45rem 2.35rem minmax(0, 1fr);
    align-items: center;
    gap: 0.5rem;
    padding: 0.34rem 0.45rem;
    border-radius: 0.18rem;
    background: #101218;
  }

  .rw-lineup li[data-user='true'] {
    background: rgb(212 245 54 / 0.14);
    box-shadow: inset 3px 0 0 var(--rw-lime);
  }

  .rw-slot {
    display: grid;
    place-items: center;
    height: 1.45rem;
    border-radius: 0.16rem;
    background: #232632;
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
  }

  .rw-lineup-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    line-height: 1.18;
  }

  .rw-lineup-name-row {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
  }

  .rw-lineup-name-row strong {
    font-size: 0.78rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-lineup-name-row em {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    font-weight: 800;
  }

  .rw-lineup-copy span {
    color: #b4bbc8;
    font-family: var(--font-mono);
    font-size: 0.56rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* LEADERBOARDS (Full-width balanced 2x2 / 3-col!) */
  .rw-ld-grid {
    display: grid;
    gap: 0.85rem;
  }

  @media (min-width: 720px) {
    .rw-ld-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (min-width: 1200px) {
    .rw-ld-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .rw-ld-card {
    display: grid;
    gap: 0.6rem;
    align-content: start;
    min-width: 0;
    padding: 0.85rem;
    border: 1px solid var(--rw-line);
    border-radius: 0.28rem;
    background: var(--rw-bg-elev);
  }

  .rw-ld-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--rw-line);
  }

  .rw-ld-head h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.12rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  .rw-ld-head span {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-ld-spotlight {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid rgb(245 184 46 / 0.35);
    border-radius: 0.22rem;
    background: linear-gradient(95deg, rgb(245 184 46 / 0.1) 0%, #101116 65%);
  }

  .rw-ld-spotlight[data-user='true'] {
    border-color: rgb(212 245 54 / 0.55);
    background: linear-gradient(95deg, rgb(212 245 54 / 0.14) 0%, #101116 65%);
  }

  .rw-ld-spot-copy {
    display: grid;
    flex: 1;
    min-width: 0;
    line-height: 1.15;
  }

  .rw-ld-spot-kicker {
    color: var(--rw-real);
    font-family: var(--font-mono);
    font-size: 0.48rem;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .rw-ld-spot-copy strong {
    margin-top: 0.08rem;
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
    text-transform: uppercase;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-ld-spot-copy span:last-child {
    color: var(--rw-muted);
    font-family: var(--font-mono);
    font-size: 0.52rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-ld-spot-val {
    font-family: var(--font-display);
    font-size: 1.75rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
    color: #ffffff;
  }

  .rw-ld-list {
    display: grid;
    gap: 0.18rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .rw-ld-list li {
    display: grid;
    grid-template-columns: 1.35rem 1.45rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.42rem;
    padding: 0.3rem 0.42rem;
    border-radius: 0.14rem;
    background: #13151c;
  }

  .rw-ld-list li:nth-child(even) {
    background: #101117;
  }

  .rw-ld-list li[data-user='true'] {
    background: rgb(212 245 54 / 0.14);
    box-shadow: inset 2px 0 0 var(--rw-lime);
  }

  .rw-ld-rank {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 800;
    text-align: center;
  }

  .rw-ld-name {
    display: grid;
    min-width: 0;
    line-height: 1.1;
  }

  .rw-ld-name strong {
    font-size: 0.74rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-ld-name em {
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.5rem;
    font-style: normal;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rw-ld-val {
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    color: #f8f9fb;
  }

  .rw-ld-note {
    margin: 0;
    color: var(--rw-dim);
    font-family: var(--font-mono);
    font-size: 0.56rem;
  }
</style>
