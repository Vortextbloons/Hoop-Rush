<script lang="ts">
  import type { RewriteRunState, RewriteScenario } from '@hoop-rush/data-contracts';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import RewriteBracket from './RewriteBracket.svelte';
  import RewriteLeagueAwards from './RewriteLeagueAwards.svelte';
  import RewriteLeagueLeaders from './RewriteLeagueLeaders.svelte';
  import RewriteLeagueStandings from './RewriteLeagueStandings.svelte';
  import RewriteTeamStats from './RewriteTeamStats.svelte';

  let {
    scenario,
    run,
  }: {
    scenario: RewriteScenario;
    run: RewriteRunState;
  } = $props();

  const hasPlayoffs = $derived(run.completedRegularSlots >= 82 || run.playoffs.series.length > 0);

  type LeagueSection = 'standings' | 'awards' | 'leaders' | 'stats' | 'playoffs';
  let section = $state<LeagueSection>('standings');

  type ConfView = 'west' | 'east' | 'both';
  // svelte-ignore state_referenced_locally
  let confView = $state<ConfView>(scenario.conference);

  type LeaderboardGroup = 'per-game' | 'efficiency' | 'totals' | 'more';
  let boardGroup = $state<LeaderboardGroup>('per-game');

  const sectionOptions = $derived<
    readonly { readonly value: LeagueSection; readonly label: string }[]
  >([
    { value: 'standings', label: 'Standings' },
    { value: 'leaders', label: 'Leaders' },
    { value: 'stats', label: 'Stats' },
    { value: 'awards', label: 'Awards' },
    ...(hasPlayoffs ? [{ value: 'playoffs' as const, label: 'Playoffs' }] : []),
  ]);
</script>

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
        {:else if section === 'leaders'}
          Around the League
        {:else if section === 'stats'}
          Team Profile
        {:else if section === 'awards'}
          Live Award Races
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
    <RewriteLeagueStandings
      {scenario}
      {run}
      {confView}
      onConfViewChange={(next) => (confView = next)}
    />
  {:else if section === 'stats'}
    <RewriteTeamStats {scenario} {run} />
  {:else if section === 'awards'}
    <RewriteLeagueAwards {scenario} {run} />
  {:else if section === 'leaders'}
    <RewriteLeagueLeaders
      {scenario}
      {run}
      {boardGroup}
      onBoardGroupChange={(next) => (boardGroup = next)}
    />
  {:else}
    <!-- Dedicated Full-Width Symmetrical Playoff Bracket -->
    <RewriteBracket
      {scenario}
      series={run.playoffs.series}
      championTeamId={run.playoffs.championTeamId}
    />
  {/if}
</div>
