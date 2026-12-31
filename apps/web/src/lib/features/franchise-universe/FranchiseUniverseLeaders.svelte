<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
  import { ChevronRight, Info, Trophy } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    LEADER_CATEGORY_META,
    buildLeaderBoard,
    categoriesForScope,
    resolveLeaderCategory,
    type LeaderBoardEntry,
    type LeaderCategory,
    type LeaderScope,
    type LeaderValueMode,
  } from './universe-leaders.ts';
  import { teamColorsOf, teamIdentityOf } from './universe-presentation.js';
  import {
    isRecord,
    pickEnum,
    readViewPrefs,
    viewPrefKey,
    writeViewPrefs,
  } from './universe-view-prefs.js';

  let {
    run,
    onTeamSelect,
  }: {
    run: UniverseState;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  // View prefs only (scope/category/value mode) — restored across visits,
  // never part of the run/save.
  const LEADER_PREFS_KEY = viewPrefKey('leaders');
  const LEADER_SCOPES: readonly LeaderScope[] = [
    'players',
    'rookies',
    'sophomores',
    'teams',
    'games',
    'records',
  ];
  const LEADER_CATEGORIES = Object.keys(LEADER_CATEGORY_META) as LeaderCategory[];
  const leaderPrefs = readViewPrefs(
    LEADER_PREFS_KEY,
    {
      scope: 'players' as LeaderScope,
      category: 'points' as LeaderCategory,
      valueMode: 'per-game' as LeaderValueMode,
    },
    (raw) => {
      if (!isRecord(raw)) return null;
      return {
        scope: pickEnum(raw.scope, LEADER_SCOPES, 'players'),
        category: pickEnum(raw.category, LEADER_CATEGORIES, 'points'),
        valueMode: pickEnum(raw.valueMode, ['per-game', 'totals'] as const, 'per-game'),
      };
    },
  );

  let scope = $state<LeaderScope>(leaderPrefs.scope);
  let category = $state<LeaderCategory>(leaderPrefs.category);
  let valueMode = $state<LeaderValueMode>(leaderPrefs.valueMode);

  $effect(() => {
    writeViewPrefs(LEADER_PREFS_KEY, { scope, category, valueMode });
  });
  let profilePlayerId = $state<string | null>(null);

  const activeCategory = $derived(resolveLeaderCategory(scope, category));
  const activeMeta = $derived(LEADER_CATEGORY_META[activeCategory]);
  const categoryKeys = $derived(categoriesForScope(scope));
  const showValueToggle = $derived(
    scope !== 'games' && !activeMeta.percentage && activeMeta.totalsUnit !== null,
  );
  const effectiveMode = $derived<LeaderValueMode>(showValueToggle ? valueMode : 'per-game');
  const board = $derived(buildLeaderBoard(run, scope, activeCategory, effectiveMode));
  const teamById = $derived(
    new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const leader = $derived(board.entries[0] ?? null);
  const chasers = $derived(board.entries.slice(1));
  const pursuit = $derived(board.entries.slice(1, 4));
  const userTeamAbbreviation = $derived(
    run.teams.find((team) => team.teamId === run.userTeamId)?.abbreviation ?? 'Your team',
  );
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const scopeOptions = [
    { value: 'players' as const, label: 'Players' },
    { value: 'rookies' as const, label: 'Rookies' },
    { value: 'sophomores' as const, label: 'Sophomores' },
    { value: 'teams' as const, label: 'Teams' },
    { value: 'games' as const, label: 'Game highs' },
    { value: 'records' as const, label: 'Records' },
  ];
  const valueOptions = [
    { value: 'per-game' as const, label: 'Per game' },
    { value: 'totals' as const, label: 'Totals' },
  ];

  const scopeHeading = $derived(
    scope === 'players'
      ? 'Player leaders'
      : scope === 'rookies'
        ? 'Rookie watch'
        : scope === 'sophomores'
          ? 'Sophomore leap'
          : scope === 'teams'
            ? 'Team rankings'
            : scope === 'games'
              ? 'Single-game highs'
              : 'Record book leaders',
  );
  const modeSummary = $derived.by(() => {
    if (scope === 'games') return 'Single game';
    if (scope === 'records') return 'All-time';
    if (activeMeta.key === 'ladder') return 'Rookie ladder';
    if (activeMeta.key === 'leap') return 'Efficiency leap';
    if (activeMeta.percentage) return 'Season percentage';
    if (activeMeta.key === 'impact') return 'Per 100 possessions';
    return valueMode === 'totals' ? 'Season totals' : 'Per game';
  });
  const leaderUnit = $derived.by(() => {
    if (scope === 'games') return activeMeta.totalsUnit ?? activeMeta.perGameUnit;
    if (activeMeta.percentage) return activeMeta.perGameUnit;
    if (activeMeta.totalsUnit === null) return activeMeta.perGameUnit;
    return valueMode === 'totals'
      ? (activeMeta.totalsUnit ?? activeMeta.perGameUnit)
      : activeMeta.perGameUnit;
  });
  const emptyTitle = $derived(
    scope === 'games'
      ? 'No recorded games yet'
      : scope === 'teams'
        ? 'No team games yet'
        : scope === 'rookies'
          ? 'No rookie leaders yet'
          : scope === 'sophomores'
            ? 'No sophomore leap yet'
            : scope === 'records'
              ? 'No record book marks yet'
              : 'No player leaders yet',
  );

  function changeScope(next: LeaderScope): void {
    scope = next;
    category = resolveLeaderCategory(next, category);
  }

  function selectCategory(next: LeaderCategory): void {
    category = next;
  }

  function canOpenEntry(entry: LeaderBoardEntry): boolean {
    if (scope === 'teams') return true;
    return entry.player !== null;
  }

  function openEntry(entry: LeaderBoardEntry): void {
    if (scope === 'teams') {
      onTeamSelect(entry.teamId);
      return;
    }
    if (entry.player !== null) profilePlayerId = entry.player.playerId;
  }

  function teamIdentityFor(entry: LeaderBoardEntry) {
    const team = teamById.get(entry.teamId);
    if (team !== undefined) return teamIdentityOf(team);
    return {
      teamId: entry.teamId as FranchiseUniverseTeam['teamId'],
      abbreviation: entry.teamAbbreviation,
      colors: teamColorsOf(entry.teamId),
    };
  }

  function entryAriaLabel(entry: LeaderBoardEntry): string {
    if (scope === 'teams') return `Open ${entry.displayName} team sheet`;
    return `View ${entry.displayName} player profile`;
  }

  function pursuitGap(entry: LeaderBoardEntry): string {
    if (leader === null) return '';
    const raw = activeMeta.lowerIsBetter ? entry.value - leader.value : leader.value - entry.value;
    const diff = activeMeta.percentage ? raw * 100 : raw;
    if (diff <= 0) return 'Even';
    const integer = scope === 'games' || activeMeta.key.startsWith('game');
    return `${diff.toFixed(integer ? 0 : 1)} ${activeMeta.percentage ? 'pts' : leaderUnit} back`;
  }
</script>

{#snippet leaderFace(entry: LeaderBoardEntry, faceClass: string)}
  <span class={faceClass} data-team={scope === 'teams' ? 'true' : undefined}>
    {#if scope === 'teams'}
      <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xs" />
    {:else}
      <PlayerPortrait playerId={entry.primaryId} displayName={entry.displayName} variant="circle" />
    {/if}
  </span>
{/snippet}

{#snippet entryRowContent(entry: LeaderBoardEntry)}
  <span class="text-[var(--hs-dim)] font-mono hs-type-label font-bold text-center"
    >{entry.rank}</span
  >
  {@render leaderFace(entry, 'hs-leader-face')}
  <span class="hs-leader-id">
    <span class="hs-leader-name">
      <strong>{entry.displayName}</strong>
      {#if entry.isUserTeam}
        <span class="hs-leader-you flex-none rounded-full font-extrabold uppercase">You</span>
      {/if}
    </span>
    <span class="hs-leader-meta text-[var(--hs-muted)] hs-type-label truncate">{entry.detail}</span>
    <span class="hs-leader-bar" aria-hidden="true">
      <i style:width={`${entry.barPercent}%`}></i>
    </span>
  </span>
  <span class="hs-leader-value">
    <strong>{entry.displayValue}</strong>
    <span>{leaderUnit}</span>
  </span>
  {#if canOpenEntry(entry)}
    <ChevronRight size={15} class="hs-leader-chevron" aria-hidden="true" />
  {:else}
    <span class="hs-leader-chevron-space" aria-hidden="true"></span>
  {/if}
{/snippet}

{#snippet pursuitRowContent(entry: LeaderBoardEntry)}
  <span class="hs-pursuit-rank">#{entry.rank}</span>
  {@render leaderFace(entry, 'hs-pursuit-face')}
  <span class="hs-pursuit-id">
    <strong>{entry.displayName}</strong>
    <span>{entry.detail}</span>
  </span>
  <span class="hs-pursuit-gap">
    <strong>{entry.displayValue}</strong>
    <span>{pursuitGap(entry)}</span>
  </span>
{/snippet}

{#snippet spotlightContent(entry: LeaderBoardEntry)}
  <div class="hs-spotlight-copy">
    <div class="hs-spotlight-top">
      <span class="hs-spotlight-rank font-mono hs-type-ui font-bold">#{entry.rank}</span>
      <span class="hs-spotlight-cat text-[var(--hs-muted)] font-semibold"
        >{activeMeta.label} · {modeSummary}</span
      >
      {#if entry.isUserTeam}
        <Badge tone="primary">{scope === 'games' ? 'Your team' : 'Your franchise'}</Badge>
      {/if}
    </div>
    <div class="hs-spotlight-teamline flex items-center min-w-0 hs-type-label font-semibold">
      <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xs" />
      <span>{entry.teamName}</span>
    </div>
    <strong
      class="hs-spotlight-name overflow-hidden text-[var(--hs-ink)] font-display font-extrabold text-ellipsis uppercase"
      >{entry.displayName}</strong
    >
    <p class="m-0 text-[var(--hs-muted)] hs-type-label truncate">{entry.detail}</p>
    <div class="hs-spotlight-value">
      <strong>{entry.displayValue}</strong>
      <span>{leaderUnit}</span>
    </div>
  </div>
  <div class="hs-spotlight-art" aria-hidden="true">
    <span class="hs-spotlight-watermark font-display font-extrabold">{entry.teamAbbreviation}</span>
    {#if scope === 'teams'}
      <span class="hs-spotlight-logo">
        <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xl" />
      </span>
    {:else}
      <span class="hs-spotlight-cutout">
        <PlayerPortrait
          playerId={entry.primaryId}
          displayName={entry.displayName}
          variant="cutout"
          eager
        />
      </span>
    {/if}
  </div>
{/snippet}

<div class="hs-leaders hs-grid-safe grid w-full min-w-0 gap-4">
  <Panel as="section" padding="md" class="hs-glass hs-leader-controls">
    <div class="hs-leader-controls-top flex flex-wrap items-center justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">League leaders · {run.seasonKey}</p>
        <h3 class="hs-heading m-0 mt-0.5">{scopeHeading}</h3>
      </div>
      <SegmentedControl
        label="Leaderboard scope"
        value={scope}
        onchange={changeScope}
        options={scopeOptions}
      />
    </div>

    <div class="hs-leader-controls-row2">
      <div class="ui-chip-strip hs-leader-cats" role="group" aria-label="Stat category">
        {#each categoryKeys as key (key)}
          <Button
            variant="chip"
            aria-pressed={activeCategory === key}
            onclick={() => selectCategory(key)}
          >
            {LEADER_CATEGORY_META[key].chipLabel}
          </Button>
        {/each}
      </div>
      <div class="hs-leader-controls-side">
        {#if showValueToggle}
          <SegmentedControl
            label="Stat values"
            value={valueMode}
            onchange={(next) => (valueMode = next)}
            options={valueOptions}
          />
        {/if}
        <span class="hs-leader-note text-[var(--hs-dim)] tabular-nums">{board.note}</span>
      </div>
    </div>
  </Panel>

  {#if leader === null}
    <Panel as="section" padding="lg" class="hs-glass">
      <EmptyState
        surface="none"
        title={emptyTitle}
        message={board.emptyMessage ?? 'League leaders will populate as games are played.'}
      />
    </Panel>
  {:else}
    <div class="hs-leaders-grid">
      <div class="hs-leader-left">
        {#if canOpenEntry(leader)}
          <Button
            variant="surface"
            class="hs-leader-spotlight"
            style={`--team-primary:${teamColorsOf(leader.teamId).primary};--team-secondary:${teamColorsOf(leader.teamId).secondary}`}
            aria-label={entryAriaLabel(leader)}
            onclick={() => openEntry(leader)}
          >
            {@render spotlightContent(leader)}
          </Button>
        {:else}
          <article
            class="hs-leader-spotlight"
            style={`--team-primary:${teamColorsOf(leader.teamId).primary};--team-secondary:${teamColorsOf(leader.teamId).secondary}`}
          >
            {@render spotlightContent(leader)}
          </article>
        {/if}

        {#if pursuit.length > 0}
          <Panel as="section" padding="sm" class="hs-glass hs-pursuit-card">
            <header class="hs-leader-board-head">
              <div>
                <p class="hs-kicker">Chasing #{leader.rank}</p>
                <h4
                  class="hs-leader-board-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase"
                >
                  The pursuit
                </h4>
              </div>
              <span class="text-[var(--hs-muted)] font-mono hs-type-micro font-semibold"
                >{activeMeta.label}</span
              >
            </header>
            <ol class="hs-pursuit-list">
              {#each pursuit as entry (entry.key)}
                <li>
                  {#if canOpenEntry(entry)}
                    <Button
                      variant="surface"
                      class="hs-pursuit-row"
                      data-user={entry.isUserTeam ? 'true' : undefined}
                      style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                      aria-label={entryAriaLabel(entry)}
                      onclick={() => openEntry(entry)}
                    >
                      {@render pursuitRowContent(entry)}
                    </Button>
                  {:else}
                    <div
                      class="hs-pursuit-row"
                      data-user={entry.isUserTeam ? 'true' : undefined}
                      style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                    >
                      {@render pursuitRowContent(entry)}
                    </div>
                  {/if}
                </li>
              {/each}
            </ol>
          </Panel>
        {:else}
          <Panel as="section" padding="sm" class="hs-glass hs-pursuit-card">
            <p class="hs-leader-board-empty m-0 text-[var(--hs-muted)] hs-type-label">
              One qualified leader so far — sim more games to build the chase pack.
            </p>
          </Panel>
        {/if}
      </div>

      <Panel as="section" padding="sm" class="hs-glass hs-leader-board">
        <header class="hs-leader-board-head">
          <div>
            <p class="hs-kicker">{activeMeta.label}</p>
            <h4
              class="hs-leader-board-title text-[var(--hs-ink)] font-display font-extrabold leading-none uppercase"
            >
              Top {board.entries.length}
            </h4>
          </div>
          <span class="text-[var(--hs-muted)] font-mono hs-type-micro font-semibold"
            >{modeSummary}</span
          >
        </header>

        {#if chasers.length === 0}
          <p class="hs-leader-board-empty m-0 text-[var(--hs-muted)] hs-type-label">
            Only one qualified leader so far — sim more games to build the board.
          </p>
        {:else}
          <ol class="hs-leader-list grid m-0 p-0 list-none">
            {#each chasers as entry (entry.key)}
              <li>
                {#if canOpenEntry(entry)}
                  <Button
                    variant="surface"
                    class="hs-leader-row"
                    data-user={entry.isUserTeam ? 'true' : undefined}
                    style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                    aria-label={entryAriaLabel(entry)}
                    onclick={() => openEntry(entry)}
                  >
                    {@render entryRowContent(entry)}
                  </Button>
                {:else}
                  <div
                    class="hs-leader-row"
                    data-user={entry.isUserTeam ? 'true' : undefined}
                    style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                  >
                    {@render entryRowContent(entry)}
                  </div>
                {/if}
              </li>
            {/each}
          </ol>
        {/if}

        {#if board.userBest !== null}
          {@const userBest = board.userBest}
          <footer class="hs-leader-userbest">
            <span class="hs-userbest-label text-[var(--hs-dim)] hs-type-micro font-bold uppercase"
              >Your top {userTeamAbbreviation}</span
            >
            {#if canOpenEntry(userBest)}
              <Button
                variant="surface"
                class="hs-userbest-link"
                aria-label={entryAriaLabel(userBest)}
                onclick={() => openEntry(userBest)}
              >
                <strong>#{userBest.rank} {userBest.displayName}</strong>
                <span>{userBest.displayValue} {leaderUnit}</span>
                <ChevronRight size={14} aria-hidden="true" />
              </Button>
            {:else}
              <span class="hs-userbest-line">
                <strong>#{userBest.rank} {userBest.displayName}</strong>
                <span>{userBest.displayValue} {leaderUnit}</span>
              </span>
            {/if}
          </footer>
        {:else}
          <footer class="hs-leader-userbest">
            <span class="hs-userbest-label text-[var(--hs-dim)] hs-type-micro font-bold uppercase"
              >Your top {userTeamAbbreviation}</span
            >
            <span class="hs-userbest-line hs-userbest-empty">
              No {userTeamAbbreviation} entry qualifies for this board yet.
            </span>
          </footer>
        {/if}
      </Panel>
    </div>

    <p class="hs-leader-footnote flex m-0 text-[var(--hs-muted)] hs-type-micro">
      <Info size={14} aria-hidden="true" />
      <span>
        {#if scope === 'games'}
          Single-game highs come from recorded box scores in user games. Multi-game sims only keep
          team scores.
        {:else if scope === 'records'}
          Record-book leaderboards combine archived season leaders and saved single-game records
          with the current season.
        {:else if scope === 'rookies'}
          Rookie Watch filters the leaderboards to first-year players. Ladder score blends
          efficiency, scoring, playmaking, defense, and minutes.
        {:else if scope === 'sophomores'}
          Sophomore Leap compares second-year players against their prior-season
          {run.season.priorRegularStats === undefined
            ? 'baseline (unlocks after Year 1)'
            : 'efficiency per game'}.
        {:else if activeMeta.key === 'efficiency'}
          Efficiency = PTS + REB + AST + STL + BLK − missed FG − missed FT − TO.
        {:else if activeMeta.key === 'impact'}
          Impact uses recorded lineup pairs from your games: EPM, LEBRON, and DARKO averaged into
          points added per 100 possessions. See the roster Team stats screen for the full breakdown.
        {:else}
          Regular-season leaders update as games finish. Percentage categories require minimum
          attempts.
        {/if}
      </span>
    </p>
  {/if}
</div>

<FranchiseUniversePlayerProfileDialog
  {run}
  player={profilePlayer}
  onClose={() => (profilePlayerId = null)}
/>

<style>
  .hs-leaders {
    min-width: 0;
  }
  .hs-leader-controls {
    display: grid;
    gap: 0.7rem;
  }
  .hs-leader-controls-top :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }
  /* One aligned controls row: category chips take the left, the
     value toggle + qualifier note stack right-aligned beside them. */
  .hs-leader-controls-row2 {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 0.6rem 1rem;
  }
  .hs-leader-cats {
    flex: 1 1 16rem;
    min-width: 0;
    padding-bottom: 0.12rem;
  }
  .hs-leader-controls-side {
    display: grid;
    flex: none;
    justify-items: end;
    gap: 0.35rem;
    margin-left: auto;
  }
  .hs-leader-note {
    font-size: var(--hs-text-label);
    text-align: right;
  }
  .hs-leaders-grid {
    display: grid;
    min-width: 0;
    gap: 1rem;
  }
  /* Left column stretches to the board's height; the pursuit card flexes
     to fill it and its rows distribute — no dead void under the chase. */
  .hs-leader-left {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    height: 100%;
  }
  .hs-pursuit-card {
    display: flex;
    flex: 1;
    flex-direction: column;
  }
  .hs-pursuit-list {
    flex: 1;
  }
  .hs-pursuit-list li {
    display: flex;
    flex: 1;
  }
  .hs-pursuit-list :global(.hs-pursuit-row) {
    flex: 1;
  }
  @media (min-width: 920px) {
    .hs-leaders-grid {
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.36fr);
    }
  }
  .hs-pursuit-card,
  .hs-leader-board {
    min-width: 0;
  }
  .hs-leader-board-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem;
    padding-bottom: 0.45rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-leader-board-title {
    margin: 0.12rem 0 0;
    font-size: 1.2rem;
  }
  .hs-leader-board-empty {
    padding: 0.55rem 0.15rem;
  }
  .hs-pursuit-list,
  .hs-pursuit-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-pursuit-list li:last-child {
    border-bottom: 0;
  }
  :global(.hs-pursuit-row),
  :global(.hs-leader-row) {
    display: grid;
    align-items: center;
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
  }
  :global(.hs-pursuit-row) {
    grid-template-columns: 1.5rem 2rem minmax(0, 1fr) auto;
    gap: 0.55rem;
    padding: 0.48rem 0.35rem;
  }
  :global(.hs-leader-row) {
    grid-template-columns: 1.6rem 2.25rem minmax(0, 1fr) auto 1rem;
    gap: 0.55rem;
    padding: 0.52rem 0.4rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-leader-list li:last-child :global(.hs-leader-row) {
    border-bottom: 0;
  }
  :global(button.hs-pursuit-row),
  :global(button.hs-leader-row),
  :global(button.hs-leader-spotlight) {
    cursor: pointer;
  }
  :global(button.hs-pursuit-row:hover),
  :global(button.hs-leader-row:hover) {
    background: color-mix(in oklab, var(--team-primary, var(--hs-rim)) 9%, transparent);
  }
  :global(button.hs-pursuit-row:focus-visible),
  :global(button.hs-leader-row:focus-visible),
  :global(button.hs-leader-spotlight:focus-visible),
  :global(.hs-userbest-link:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }
  :global(.hs-leader-row[data-user='true']),
  :global(.hs-pursuit-row[data-user='true']) {
    background: color-mix(in oklab, var(--hs-select) 8%, transparent);
  }
  .hs-pursuit-rank,
  .hs-pursuit-face,
  .hs-leader-face {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(25 30 40 / 0.9);
  }
  .hs-leader-face {
    width: 2.25rem;
    height: 2.25rem;
  }
  .hs-leader-face[data-team='true'],
  .hs-pursuit-face[data-team='true'] {
    border: 0;
    border-radius: 0;
    background: transparent;
    padding: 0;
    overflow: visible;
  }

  .hs-leader-face[data-team='true'] :global(.team-logo),
  .hs-pursuit-face[data-team='true'] :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-pursuit-id,
  .hs-leader-id {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }
  .hs-pursuit-id strong,
  .hs-leader-name strong {
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-pursuit-id span,
  .hs-leader-meta {
    line-height: 1.25;
  }
  .hs-leader-name {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-leader-you {
    padding: 0.08rem 0.32rem;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-size: 0.56rem;
    letter-spacing: 0.04em;
  }
  .hs-leader-bar {
    display: block;
    height: 0.24rem;
    margin-top: 0.18rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .hs-leader-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--team-primary, var(--hs-rim));
  }
  .hs-pursuit-gap,
  .hs-leader-value {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
    white-space: nowrap;
  }
  .hs-pursuit-gap strong,
  .hs-leader-value strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .hs-leader-value strong {
    font-size: 1.1rem;
  }
  .hs-pursuit-gap span,
  .hs-leader-value span {
    color: var(--hs-dim);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
  }
  .hs-leader-chevron {
    color: var(--hs-dim);
  }
  .hs-leader-chevron-space {
    width: 1rem;
  }
  :global(.hs-leader-spotlight) {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(6.4rem, 9.4rem);
    align-items: end;
    width: 100%;
    min-width: 0;
    min-height: 14.5rem;
    padding: 1rem 1.05rem 1rem 1.15rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--team-primary) 44%, var(--hs-line));
    border-top: 3px solid var(--team-primary);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        58% 95% at 84% 80%,
        color-mix(in oklab, var(--team-primary) 34%, transparent) 0%,
        transparent 70%
      ),
      linear-gradient(128deg, #1a202b 0%, #0d1016 68%, #090c11 100%);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    box-shadow: var(--hs-shadow-panel);
  }
  :global(button.hs-leader-spotlight:hover) {
    border-color: color-mix(in oklab, var(--team-primary) 64%, var(--hs-line));
  }
  .hs-spotlight-copy {
    position: relative;
    z-index: 2;
    display: grid;
    align-content: start;
    gap: 0.35rem;
    min-width: 0;
  }
  .hs-spotlight-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.6rem;
  }
  .hs-spotlight-rank {
    color: var(--hs-gold-bright);
  }
  .hs-spotlight-cat {
    font-size: var(--hs-text-label);
  }
  .hs-spotlight-teamline {
    gap: 0.4rem;
    color: #d2d6de;
  }
  .hs-spotlight-teamline span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-spotlight-name {
    font-size: clamp(1.7rem, 3.2vw, 2.5rem);
    line-height: 0.92;
    letter-spacing: -0.01em;
    text-wrap: balance;
  }
  .hs-spotlight-value {
    display: flex;
    align-items: baseline;
    gap: 0.32rem;
    margin-top: 0.25rem;
  }
  .hs-spotlight-value strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: clamp(2rem, 4vw, 3.1rem);
    font-weight: 800;
    line-height: 0.85;
    font-variant-numeric: tabular-nums;
  }
  .hs-spotlight-value span {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
  }
  .hs-spotlight-art {
    position: relative;
    align-self: stretch;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    min-height: 11rem;
    pointer-events: none;
  }
  .hs-spotlight-watermark {
    position: absolute;
    right: -0.2rem;
    bottom: -0.1rem;
    color: rgb(243 241 235 / 0.06);
    font-size: clamp(3.6rem, 6vw, 5.6rem);
    line-height: 0.8;
    letter-spacing: -0.04em;
  }
  .hs-spotlight-logo {
    position: relative;
    z-index: 1;
    width: 5.5rem;
    height: 5.5rem;
  }
  .hs-spotlight-logo :global(.team-logo) {
    width: 100%;
    height: 100%;
  }
  .hs-spotlight-cutout {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 11.5rem;
  }
  .hs-spotlight-cutout :global(.hs-portrait) {
    width: 100%;
    height: 100%;
  }
  .hs-leader-userbest {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: 0.6rem;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-userbest-label {
    letter-spacing: 0.05em;
  }
  :global(.hs-userbest-link) {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.72rem;
    cursor: pointer;
  }
  .hs-userbest-line {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.72rem;
  }
  :global(.hs-userbest-link) strong,
  .hs-userbest-line strong {
    color: var(--hs-ink);
  }
  .hs-userbest-empty {
    font-size: 0.68rem;
  }
  .hs-leader-footnote {
    align-items: flex-start;
    gap: 0.4rem;
    line-height: 1.45;
  }
  .hs-leader-footnote :global(svg) {
    flex: none;
    margin-top: 0.12rem;
  }
  @media (max-width: 640px) {
    :global(.hs-leader-spotlight) {
      grid-template-columns: minmax(0, 1fr) 5.5rem;
      min-height: 12rem;
      padding: 0.8rem 0.75rem;
    }
    .hs-spotlight-art {
      min-height: 9rem;
    }
    .hs-spotlight-cutout {
      height: 9rem;
    }
    .hs-spotlight-logo {
      width: 4rem;
      height: 4rem;
    }
    :global(.hs-leader-row) {
      grid-template-columns: 1.2rem 2rem minmax(0, 1fr) auto 0.9rem;
      gap: 0.4rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.hs-leader-row),
    :global(.hs-leader-spotlight) {
      animation: none;
    }
  }
</style>
