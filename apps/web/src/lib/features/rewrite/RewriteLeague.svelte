<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import { rewriteAwards, rewriteLeaderboards, rewriteStandings } from '@hoop-rush/engine';
  import { Crown, Trophy } from '@lucide/svelte';
  import ConferenceStandingsTable from '#lib/components/basketball/ConferenceStandingsTable.svelte';
  import type { StandingsExtraColumn } from '#lib/components/basketball/standings.ts';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import { findPlayer, teamOf } from './rewrite-presentation.js';

  type StandingsRows = ReturnType<typeof rewriteStandings>['east'];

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

  function gamesBack(
    leader: { wins: number; losses: number },
    row: { wins: number; losses: number },
  ): string {
    const gb = (leader.wins - row.wins + (row.losses - leader.losses)) / 2;
    if (gb <= 0) return '—';
    return gb.toFixed(1);
  }

  function formatStreak(streak: number): string {
    if (streak === 0) return '—';
    return streak > 0 ? `W${streak}` : `L${Math.abs(streak)}`;
  }

  function formatPct(pct: number, games: number): string {
    if (games === 0) return '.000';
    return pct.toFixed(3).replace(/^0/, '');
  }

  function winPace(row: StandingsRows[number]): number {
    return row.gamesPlayed === 0 ? 0 : (row.wins / row.gamesPlayed) * 82;
  }

  function standingsColumns(
    rows: StandingsRows,
    compact: boolean,
  ): readonly StandingsExtraColumn<StandingsRows[number]>[] {
    const leader = rows[0] ?? { wins: 0, losses: 0 };
    const columns: StandingsExtraColumn<StandingsRows[number]>[] = [
      {
        key: 'pct',
        label: 'PCT',
        hideBelow: 'sm',
        value: (row) => formatPct(row.winPct, row.gamesPlayed),
      },
      {
        key: 'gb',
        label: 'GB',
        hideBelow: 'sm',
        tone: () => 'muted',
        value: (row) => gamesBack(leader, row),
      },
    ];
    if (!compact) {
      columns.push(
        {
          key: 'ppg-diff',
          label: 'PPG±',
          hideBelow: 'md',
          tone: (row) => {
            const avg = row.gamesPlayed === 0 ? 0 : row.pointDifferential / row.gamesPlayed;
            return avg > 0.2 ? 'positive' : avg < -0.2 ? 'negative' : 'muted';
          },
          value: (row) =>
            row.gamesPlayed === 0
              ? '—'
              : `${row.pointDifferential / row.gamesPlayed > 0 ? '+' : ''}${(row.pointDifferential / row.gamesPlayed).toFixed(1)}`,
        },
        {
          key: 'streak',
          label: 'STRK',
          align: 'center',
          hideBelow: 'sm',
          tone: (row) => (row.streak > 0 ? 'positive' : row.streak < 0 ? 'negative' : 'muted'),
          value: (row) => formatStreak(row.streak),
        },
      );
    }
    columns.push(
      {
        key: 'pace',
        label: 'PACE',
        hideBelow: 'sm',
        value: (row) => (row.gamesPlayed === 0 ? '—' : winPace(row).toFixed(1)),
      },
      {
        key: 'real',
        label: 'REAL',
        tone: () => 'accent',
        value: (row) => `${String(row.realWins)}–${String(row.realLosses)}`,
      },
      {
        key: 'vs-real',
        label: 'VS REAL',
        tone: (row) => {
          const diff = winPace(row) - row.realWins;
          return diff > 0.5 ? 'positive' : diff < -0.5 ? 'negative' : 'muted';
        },
        value: (row) => {
          if (row.gamesPlayed === 0) return '—';
          const diff = winPace(row) - row.realWins;
          return `${diff > 0 ? '+' : ''}${diff.toFixed(1)}`;
        },
      },
    );
    return columns;
  }
</script>

{#snippet StandingsTable(title: string, rows: StandingsRows, compact: boolean)}
  <Panel as="section" padding="none" class="overflow-hidden" aria-label={`${title} standings`}>
    <div
      class="flex items-center justify-between border-b border-[var(--rw-line)] bg-[#101116] px-3.5 py-2.5"
    >
      <h3 class="m-0 font-display text-[1.05rem] font-extrabold tracking-wide">{title}</h3>
      <span class="font-mono text-[0.52rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]">
        TOP 8 QUALIFY
      </span>
    </div>
    <ConferenceStandingsTable
      conferenceLabel=""
      caption={`${title} standings`}
      {rows}
      userTeamId={scenario.teamId}
      cutoffSeed={8}
      extraColumns={standingsColumns(rows, compact)}
      showFullTeamName={!compact}
      viewportClass="overflow-x-auto px-2 pb-2"
    >
      {#snippet teamLogo(row)}
        <TeamLogo
          team={teamOf(scenario, row.teamId)}
          seasonKey={scenario.seasonKey}
          size="sm"
          className="rw-logo"
        />
      {/snippet}
    </ConferenceStandingsTable>
  </Panel>
{/snippet}

<div class="grid gap-3.5 text-[var(--rw-ink)]">
  <!-- Clean Top League Sub-Navigation Bar (eliminates endless scroll & void!) -->
  <header
    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded border border-[var(--rw-line)] bg-[var(--rw-bg-elev)] px-3.5 py-3"
  >
    <div class="rw-lg-bar-left">
      <p class="bcast-kicker text-[var(--rw-dim)]">LEAGUE CENTRAL · {scenario.seasonKey}</p>
      <h2
        class="mt-0.5 font-display text-[clamp(1.45rem,3vw,2rem)] leading-none font-extrabold uppercase"
      >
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
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span
        class="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono text-[0.58rem] font-bold tracking-[0.05em] text-[var(--rw-muted)] uppercase"
      >
        <i class="inline-block h-2 w-2 rounded-[0.12rem] bg-[#f8f9fb]"></i><span>
          White is your sim
        </span>
        <b class="ml-1.5 inline-block h-2 w-2 rounded-[0.12rem] bg-[var(--rw-real)]"></b><span
          class="text-[var(--rw-real)]"
        >
          Gold is real {scenario.seasonKey}
        </span>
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
      <div class="grid gap-3.5 min-[1080px]:grid-cols-2 min-[1080px]:items-start">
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
    <section
      class="grid gap-3.5 min-[720px]:grid-cols-2 min-[1120px]:grid-cols-3"
      aria-label="Individual award races"
    >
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
            <div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              <span
                class="absolute bottom-[-0.25em] left-1.5 font-display text-[8.5rem] leading-[0.75] font-extrabold text-white/[0.055] select-none"
              >
                {award.decided ? '★' : '1'}
              </span>
              {#if heroTeam}
                <span class="absolute -top-[0.6rem] -right-2 scale-125 opacity-20 blur-[0.4px]">
                  <TeamLogo
                    team={heroTeam}
                    seasonKey={scenario.seasonKey}
                    size="xl"
                    className="rw-logo"
                  />
                </span>
              {/if}
            </div>

            <div class="relative z-[2] grid min-w-0 self-stretch content-start gap-1.5">
              <div class="flex flex-wrap items-center gap-1.5">
                <span
                  class="font-mono text-[0.56rem] font-extrabold tracking-[0.09em] text-[var(--rw-real)] uppercase"
                >
                  {award.title}
                </span>
                {#if award.decided}
                  <Badge
                    tone="accent"
                    class="border-transparent bg-[var(--rw-real)] text-[#0b0d10] rounded-[0.12rem] px-1 py-0.5 text-[0.48rem] tracking-[0.08em]"
                  >
                    <Crown size={10} aria-hidden="true" /> WINNER
                  </Badge>
                {:else if hero?.isUserTeam}
                  <Badge
                    tone="primary"
                    class="border-transparent bg-[var(--rw-lime)] text-[#0b0d10] rounded-[0.12rem] px-1 py-0.5 text-[0.48rem] tracking-[0.08em]"
                  >
                    YOUR TEAM
                  </Badge>
                {:else}
                  <Badge class="rounded-[0.12rem] px-1 py-0.5 text-[0.48rem] tracking-[0.08em]">
                    LIVE
                  </Badge>
                {/if}
              </div>

              {#if hero !== null}
                <div
                  class="inline-flex items-center gap-1.5 font-mono text-[0.56rem] font-bold text-[#c8cdd8] uppercase"
                >
                  {#if heroTeam}
                    <TeamLogo
                      team={heroTeam}
                      seasonKey={scenario.seasonKey}
                      size="xs"
                      className="rw-logo"
                    />
                    <span>{heroTeam.displayName}</span>
                  {/if}
                </div>
                <h3
                  class="rw-aw-hero-name m-0 font-display text-[clamp(1.45rem,2.4vw,1.95rem)] leading-[0.92] font-extrabold tracking-[0.01em] text-white uppercase [text-shadow:0_3px_14px_rgb(0_0_0/0.65)]"
                >
                  {hero.displayName}
                </h3>

                <!-- Crisp Big Stat Pills -->
                {#if heroChips.length > 0}
                  <div class="mt-1 flex flex-wrap gap-1.5">
                    {#each heroChips as chip, ci (ci)}
                      <span
                        class="rw-aw-chip inline-flex items-baseline gap-1 rounded-[0.18rem] border border-white/20 bg-[rgb(9_10_14/0.72)] px-1.5 py-1 leading-none backdrop-blur-sm [&>em]:font-mono [&>em]:text-[0.48rem] [&>em]:font-extrabold [&>em]:text-[var(--rw-muted)] [&>em]:not-italic [&>strong]:font-display [&>strong]:text-[1.05rem] [&>strong]:font-extrabold [&>strong]:text-white tabular-nums"
                      >
                        <strong>{chip.value}</strong>
                        {#if chip.label}<em>{chip.label}</em>{/if}
                      </span>
                    {/each}
                  </div>
                {:else}
                  <p class="m-0 font-mono text-[0.6rem] text-[var(--rw-muted)]">{hero.statLine}</p>
                {/if}
              {:else}
                <h3
                  class="rw-aw-hero-name m-0 font-display text-[clamp(1.45rem,2.4vw,1.95rem)] leading-[0.92] font-extrabold tracking-[0.01em] text-[var(--rw-dim)] uppercase"
                >
                  Pending
                </h3>
                <p class="m-0 font-mono text-[0.6rem] text-[var(--rw-muted)]">
                  No qualified candidates yet.
                </p>
              {/if}
            </div>

            {#if hero !== null}
              <div
                class="rw-aw-stage-cutout relative z-[1] -mb-3 flex h-[8.1rem] items-end justify-center"
                aria-hidden="true"
              >
                {#if heroPlayer}
                  <PlayerFace
                    player={heroPlayer}
                    size="fill"
                    variant="cutout"
                    eager
                    legacyMask
                    class="rw-face"
                  />
                {:else if heroTeam}
                  <TeamLogo
                    team={heroTeam}
                    seasonKey={scenario.seasonKey}
                    size="xl"
                    eager
                    className="rw-logo"
                  />
                {/if}
              </div>
            {/if}
          </div>

          <!-- Readable Runners-Up Race Strip with Stats & Gap Bars -->
          {#if runners.length > 0}
            <ol
              class="m-0 grid list-none p-0 [&>li]:grid [&>li]:grid-cols-[1.25rem_2.35rem_minmax(0,1fr)_auto] [&>li]:items-center [&>li]:gap-2 [&>li]:border-b [&>li]:border-white/[0.07] [&>li]:bg-[#14151c] [&>li]:px-3 [&>li]:py-2 [&>li:nth-child(even)]:bg-[#101218] [&>li:last-child]:border-b-0 [&>li[data-user=true]]:bg-[rgb(212_245_54/0.14)] [&>li[data-user=true]]:shadow-[inset_3px_0_0_var(--rw-lime)]"
            >
              {#each runners as cand, i (cand.playerId ?? `${cand.displayName}-${i}`)}
                {@const rFace = findPlayer(scenario, cand.playerId)?.player ?? null}
                {@const rTeam = teamOf(scenario, cand.teamId)}
                {@const gapPct = Math.min(100, Math.max(12, (cand.score / topScore) * 100))}
                <li data-user={cand.isUserTeam ? 'true' : undefined}>
                  <span
                    class="text-center font-mono text-[0.68rem] font-extrabold text-[var(--rw-dim)]"
                  >
                    {i + 2}
                  </span>
                  <div class="rw-aw-r-face">
                    {#if rFace}
                      <PlayerFace
                        player={rFace}
                        size="sm"
                        ring={cand.isUserTeam ? 'lime' : 'none'}
                        legacyMask
                        class="rw-face"
                      />
                    {:else}
                      <TeamLogo
                        team={rTeam}
                        seasonKey={scenario.seasonKey}
                        size="sm"
                        className="rw-logo"
                      />
                    {/if}
                  </div>
                  <div class="grid min-w-0 gap-0.5">
                    <div class="flex min-w-0 items-baseline gap-1.5">
                      <strong
                        class="overflow-hidden text-[0.8rem] font-bold whitespace-nowrap text-ellipsis text-[#f8f9fb]"
                      >
                        {cand.displayName}
                      </strong>
                      <span
                        class="flex-none font-mono text-[0.5rem] font-extrabold text-[var(--rw-dim)]"
                      >
                        {rTeam.abbreviation}
                      </span>
                    </div>
                    <span
                      class="overflow-hidden font-mono text-[0.58rem] font-semibold whitespace-nowrap text-ellipsis text-[#b4bbc8]"
                    >
                      {compactStatLine(cand.statLine)}
                    </span>
                    <div
                      class="mt-0.5 h-[2.5px] overflow-hidden rounded-full bg-white/[0.08]"
                      aria-hidden="true"
                    >
                      <span
                        class="block h-full rounded-full bg-[color-mix(in_oklab,var(--aw-color,#f5b82e)_82%,#ffffff_10%)]"
                        style:width={`${gapPct}%`}
                      ></span>
                    </div>
                  </div>
                  <span
                    class="font-display text-[1.05rem] font-extrabold tabular-nums text-[#dcdfe6]"
                  >
                    {cand.score.toFixed(1)}
                  </span>
                </li>
              {/each}
            </ol>
          {/if}
        </article>
      {/each}
    </section>

    {#if pendingPlayoffAwards.length > 0}
      <div
        class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded border border-dashed border-white/20 bg-[#101116] px-3.5 py-2.5"
      >
        <span
          class="inline-flex items-center gap-1.5 font-mono text-[0.56rem] font-extrabold tracking-[0.1em] text-[var(--rw-real)]"
        >
          <Trophy size={13} aria-hidden="true" /> DECIDED IN PLAYOFFS
        </span>
        <div
          class="flex flex-wrap gap-1.5 [&>span]:rounded-[0.16rem] [&>span]:border [&>span]:border-white/[0.12] [&>span]:px-2 [&>span]:py-0.5 [&>span]:font-mono [&>span]:text-[0.54rem] [&>span]:font-bold [&>span]:text-[var(--rw-muted)] [&>span]:uppercase"
        >
          {#each pendingPlayoffAwards as pa (pa.id)}
            <span>{pa.title}</span>
          {/each}
        </div>
      </div>
    {/if}

    <!-- Positional All-League Honors (Readable 2-Line Rows with Full Stats) -->
    {#if lineupAwards.length > 0}
      <div
        class="mt-1.5 flex items-center gap-1.5 font-mono text-[0.6rem] font-extrabold tracking-[0.1em] text-[var(--rw-real)]"
      >
        <Trophy size={14} aria-hidden="true" />
        <span>ALL-LEAGUE POSITIONAL HONORS</span>
      </div>
      <section class="grid gap-3.5 min-[900px]:grid-cols-3" aria-label="All-League team selections">
        {#each lineupAwards as award (award.id)}
          <article class="rw-aw-card gap-2.5 p-3">
            <header class="flex items-start justify-between gap-2">
              <div>
                <h3 class="m-0 font-display text-[1.2rem] leading-none font-extrabold uppercase">
                  {award.title}
                </h3>
                <p class="mt-0.5 mb-0 text-[0.66rem] text-[var(--rw-dim)]">{award.subtitle}</p>
              </div>
              <Badge class="rounded-[0.12rem] px-1 py-0.5 text-[0.48rem] tracking-[0.08em]">
                {award.decided ? 'FINAL' : 'LIVE'}
              </Badge>
            </header>
            <ol
              class="m-0 grid list-none gap-1 p-0 [&>li]:grid [&>li]:grid-cols-[1.45rem_2.35rem_minmax(0,1fr)] [&>li]:items-center [&>li]:gap-2 [&>li]:rounded-[0.18rem] [&>li]:bg-[#101218] [&>li]:px-1.5 [&>li]:py-1 [&>li[data-user=true]]:bg-[rgb(212_245_54/0.14)] [&>li[data-user=true]]:shadow-[inset_3px_0_0_var(--rw-lime)]"
            >
              {#each award.candidates.slice(0, 5) as cand, i (cand.playerId ?? `${cand.displayName}-${i}`)}
                {@const face = findPlayer(scenario, cand.playerId)?.player ?? null}
                {@const lTeam = teamOf(scenario, cand.teamId)}
                <li data-user={cand.isUserTeam ? 'true' : undefined}>
                  <span
                    class="grid h-5.5 place-items-center rounded-[0.16rem] bg-[#232632] font-mono text-[0.58rem] font-extrabold text-[var(--rw-real)]"
                  >
                    {['G', 'G', 'F', 'F', 'C'][i] ?? ''}
                  </span>
                  {#if face}
                    <PlayerFace
                      player={face}
                      size="sm"
                      ring={cand.isUserTeam ? 'lime' : 'soft'}
                      legacyMask
                      class="rw-face"
                    />
                  {/if}
                  <div class="grid min-w-0 gap-0.5 leading-[1.18]">
                    <div class="flex items-baseline gap-1.5">
                      <strong
                        class="overflow-hidden text-[0.78rem] whitespace-nowrap text-ellipsis"
                      >
                        {cand.displayName}
                      </strong>
                      <em
                        class="font-mono text-[0.5rem] font-extrabold text-[var(--rw-dim)] not-italic"
                      >
                        {lTeam.abbreviation}
                      </em>
                    </div>
                    <span
                      class="overflow-hidden font-mono text-[0.56rem] whitespace-nowrap text-ellipsis text-[#b4bbc8]"
                    >
                      {compactStatLine(cand.statLine)}
                    </span>
                  </div>
                </li>
              {/each}
            </ol>
          </article>
        {/each}
      </section>
    {/if}
  {:else if section === 'leaders'}
    <!-- Full-Width Balanced Leaderboard Grid with #1 Portrait Spotlight! -->
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span
        class="font-mono text-[0.58rem] font-bold tracking-[0.06em] text-[var(--rw-muted)] uppercase"
      >
        {visibleBoards.length} boards · top 10 qualified leaders
      </span>
      <SegmentedControl
        label="Leaderboard group"
        value={boardGroup}
        options={groupOptions}
        onchange={(next) => (boardGroup = next)}
      />
    </div>

    <section
      class="grid gap-3.5 min-[720px]:grid-cols-2 min-[1200px]:grid-cols-3"
      aria-label="Statistical leaderboards"
    >
      {#each visibleBoards as board (board.id)}
        {@const entries = board.entries.slice(0, 10)}
        {@const top = entries[0] ?? null}
        {@const topPlayer = top?.playerId
          ? (findPlayer(scenario, top.playerId)?.player ?? null)
          : null}
        {@const topTeam = top ? teamOf(scenario, top.teamId) : null}
        <Panel as="article" padding="sm" class="grid content-start gap-2.5">
          <header
            class="flex items-center justify-between gap-2 border-b border-[var(--rw-line)] pb-2"
          >
            <h3 class="m-0 font-display text-[1.12rem] font-extrabold tracking-[0.03em] uppercase">
              {board.label}
            </h3>
            <span
              class="font-mono text-[0.5rem] font-extrabold tracking-[0.08em] text-[var(--rw-dim)]"
            >
              {board.group === 'team' ? 'TEAM' : board.group.toUpperCase()}
            </span>
          </header>

          {#if top === null}
            <p class="m-0 text-[0.74rem] text-[var(--rw-dim)]">No qualified players yet.</p>
          {:else}
            <div
              class="flex items-center gap-2.5 rounded-[0.22rem] border border-[rgb(245_184_46/0.35)] bg-[linear-gradient(95deg,rgb(245_184_46/0.1)_0%,#101116_65%)] px-2.5 py-2 data-[user=true]:border-[rgb(212_245_54/0.55)] data-[user=true]:bg-[linear-gradient(95deg,rgb(212_245_54/0.14)_0%,#101116_65%)]"
              data-user={top.teamId === scenario.teamId ? 'true' : undefined}
            >
              <div class="rw-ld-spot-media">
                {#if topPlayer}
                  <PlayerFace
                    player={topPlayer}
                    size="md"
                    ring={top.teamId === scenario.teamId ? 'lime' : 'soft'}
                    legacyMask
                    class="rw-face"
                  />
                {:else if topTeam}
                  <TeamLogo
                    team={topTeam}
                    seasonKey={scenario.seasonKey}
                    size="md"
                    className="rw-logo"
                  />
                {/if}
              </div>
              <div class="grid min-w-0 flex-1 leading-[1.15]">
                <span
                  class="font-mono text-[0.48rem] font-extrabold tracking-[0.08em] text-[var(--rw-real)]"
                >
                  #1 LEADER · {topTeam?.abbreviation ?? ''}
                </span>
                <strong
                  class="mt-0.5 overflow-hidden font-display text-[1.1rem] font-extrabold whitespace-nowrap text-ellipsis uppercase"
                >
                  {top.name}
                </strong>
                <span
                  class="overflow-hidden font-mono text-[0.52rem] whitespace-nowrap text-ellipsis text-[var(--rw-muted)]"
                >
                  {top.secondary}
                </span>
              </div>
              <span
                class="font-display text-[1.75rem] leading-none font-extrabold text-white tabular-nums"
              >
                {top.displayValue}
              </span>
            </div>

            <ol
              class="m-0 grid list-none gap-0.5 p-0 [&>li]:grid [&>li]:grid-cols-[1.35rem_1.45rem_minmax(0,1fr)_auto] [&>li]:items-center [&>li]:gap-1.5 [&>li]:rounded-[0.14rem] [&>li]:bg-[#13151c] [&>li]:px-1.5 [&>li]:py-1 [&>li:nth-child(even)]:bg-[#101117] [&>li[data-user=true]]:bg-[rgb(212_245_54/0.14)] [&>li[data-user=true]]:shadow-[inset_2px_0_0_var(--rw-lime)]"
            >
              {#each entries.slice(1) as entry (entry.rank)}
                <li data-user={entry.teamId === scenario.teamId ? 'true' : undefined}>
                  <span
                    class="text-center font-mono text-[0.58rem] font-extrabold text-[var(--rw-dim)]"
                  >
                    {entry.rank}
                  </span>
                  <TeamLogo
                    team={teamOf(scenario, entry.teamId)}
                    seasonKey={scenario.seasonKey}
                    size="xs"
                    className="rw-logo"
                  />
                  <span class="grid min-w-0 leading-[1.1]">
                    <strong class="overflow-hidden text-[0.74rem] whitespace-nowrap text-ellipsis">
                      {entry.name}
                    </strong>
                    <em
                      class="overflow-hidden font-mono text-[0.5rem] whitespace-nowrap text-ellipsis text-[var(--rw-dim)] not-italic"
                    >
                      {entry.secondary}
                    </em>
                  </span>
                  <span class="font-mono text-[0.66rem] font-extrabold tabular-nums text-[#f8f9fb]">
                    {entry.displayValue}
                  </span>
                </li>
              {/each}
            </ol>
          {/if}
        </Panel>
      {/each}
    </section>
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
  /* Broadcast awards board: featured-span grids + team-lit hero stage (genuinely unique) */
  @media (min-width: 1120px) {
    .rw-aw-card[data-featured='true'] {
      grid-column: span 2;
    }
  }
  .rw-aw-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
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
        58% 82% at 86% 78%,
        color-mix(in oklab, var(--aw-color, #f5b82e) 46%, transparent) 0%,
        transparent 72%
      ),
      radial-gradient(
        90% 130% at 88% 100%,
        color-mix(in oklab, var(--aw-color, #f5b82e) 24%, transparent) 0%,
        transparent 70%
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
  .rw-aw-card[data-featured='true'] .rw-aw-hero-name {
    font-size: clamp(2rem, 3.6vw, 2.95rem);
  }
  .rw-aw-card[data-featured='true'] .rw-aw-chip strong {
    font-size: 1.32rem;
    color: #d4f536;
  }
  .rw-aw-card[data-featured='true'] .rw-aw-stage-cutout {
    height: 10.6rem;
    margin-bottom: -0.9rem;
    mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
  }
  @media (max-width: 520px) {
    .rw-aw-card[data-featured='true'] .rw-aw-stage-cutout {
      height: 8.2rem;
    }
  }
</style>
