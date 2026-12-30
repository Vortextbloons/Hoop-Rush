<script lang="ts">
  import type { HotSeatState, HotSeatTeam } from '@hoop-rush/data-contracts';
  import { ChevronRight, Info, Trophy } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import {
    LEADER_CATEGORY_META,
    buildLeaderBoard,
    categoriesForScope,
    resolveLeaderCategory,
    type LeaderBoardEntry,
    type LeaderCategory,
    type LeaderScope,
    type LeaderValueMode,
  } from './hot-seat-leaders.ts';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';

  let {
    run,
    onTeamSelect,
  }: {
    run: HotSeatState;
    onTeamSelect: (teamId: string) => void;
  } = $props();

  let scope = $state<LeaderScope>('players');
  let category = $state<LeaderCategory>('points');
  let valueMode = $state<LeaderValueMode>('per-game');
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
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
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
      teamId: entry.teamId as HotSeatTeam['teamId'],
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

{#snippet entryRowContent(entry: LeaderBoardEntry)}
  <span class="hs-leader-rank">{entry.rank}</span>
  <span class="hs-leader-face" data-team={scope === 'teams' ? 'true' : undefined}>
    {#if scope === 'teams'}
      <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xs" />
    {:else}
      <HotSeatPortrait
        playerId={entry.primaryId}
        displayName={entry.displayName}
        variant="circle"
      />
    {/if}
  </span>
  <span class="hs-leader-id">
    <span class="hs-leader-name">
      <strong>{entry.displayName}</strong>
      {#if entry.isUserTeam}
        <span class="hs-leader-you">You</span>
      {/if}
    </span>
    <span class="hs-leader-meta">{entry.detail}</span>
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

{#snippet spotlightContent(entry: LeaderBoardEntry)}
  <div class="hs-spotlight-copy">
    <div class="hs-spotlight-top">
      <span class="hs-spotlight-rank">#{entry.rank}</span>
      <span class="hs-spotlight-cat">{activeMeta.label} · {modeSummary}</span>
      {#if entry.isUserTeam}
        <Badge tone="primary">{scope === 'games' ? 'Your team' : 'Your franchise'}</Badge>
      {/if}
    </div>
    <div class="hs-spotlight-teamline">
      <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xs" />
      <span>{entry.teamName}</span>
    </div>
    <strong class="hs-spotlight-name">{entry.displayName}</strong>
    <p class="hs-spotlight-detail">{entry.detail}</p>
    <div class="hs-spotlight-value">
      <strong>{entry.displayValue}</strong>
      <span>{leaderUnit}</span>
    </div>
  </div>
  <div class="hs-spotlight-art" aria-hidden="true">
    <span class="hs-spotlight-watermark">{entry.teamAbbreviation}</span>
    {#if scope === 'teams'}
      <span class="hs-spotlight-logo">
        <TeamLogo team={teamIdentityFor(entry)} seasonKey={run.seasonKey} size="xl" />
      </span>
    {:else}
      <span class="hs-spotlight-cutout">
        <HotSeatPortrait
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
    <div class="hs-leader-controls-top">
      <div class="min-w-0">
        <p class="hs-kicker">League leaders · {run.seasonKey}</p>
        <h3 class="hs-heading m-0 mt-0.5">{scopeHeading}</h3>
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
          {activeMeta.blurb}
        </p>
      </div>
      <SegmentedControl
        label="Leaderboard scope"
        value={scope}
        onchange={changeScope}
        options={scopeOptions}
      />
    </div>

    <div class="ui-chip-strip hs-leader-cats" role="group" aria-label="Stat category">
      {#each categoryKeys as key (key)}
        <button
          type="button"
          class="ui-chip"
          aria-pressed={activeCategory === key}
          onclick={() => selectCategory(key)}
        >
          {LEADER_CATEGORY_META[key].chipLabel}
        </button>
      {/each}
    </div>

    <div class="hs-leader-controls-bottom">
      {#if showValueToggle}
        <SegmentedControl
          label="Stat values"
          value={valueMode}
          onchange={(next) => (valueMode = next)}
          options={valueOptions}
        />
      {/if}
      <span class="hs-leader-note">{board.note}</span>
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
          <button
            type="button"
            class="hs-leader-spotlight"
            style={`--team-primary:${teamColorsOf(leader.teamId).primary};--team-secondary:${teamColorsOf(leader.teamId).secondary}`}
            aria-label={entryAriaLabel(leader)}
            onclick={() => openEntry(leader)}
          >
            {@render spotlightContent(leader)}
          </button>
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
                <h4 class="hs-leader-board-title">The pursuit</h4>
              </div>
              <span class="hs-leader-board-note">{activeMeta.label}</span>
            </header>
            <ol class="hs-pursuit-list">
              {#each pursuit as entry (entry.key)}
                <li>
                  {#if canOpenEntry(entry)}
                    <button
                      type="button"
                      class="hs-pursuit-row"
                      data-user={entry.isUserTeam ? 'true' : undefined}
                      style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                      aria-label={entryAriaLabel(entry)}
                      onclick={() => openEntry(entry)}
                    >
                      <span class="hs-pursuit-rank">#{entry.rank}</span>
                      <span class="hs-pursuit-face">
                        {#if scope === 'teams'}
                          <TeamLogo
                            team={teamIdentityFor(entry)}
                            seasonKey={run.seasonKey}
                            size="xs"
                          />
                        {:else}
                          <HotSeatPortrait
                            playerId={entry.primaryId}
                            displayName={entry.displayName}
                            variant="circle"
                          />
                        {/if}
                      </span>
                      <span class="hs-pursuit-id">
                        <strong>{entry.displayName}</strong>
                        <span>{entry.detail}</span>
                      </span>
                      <span class="hs-pursuit-gap">
                        <strong>{entry.displayValue}</strong>
                        <span>{pursuitGap(entry)}</span>
                      </span>
                    </button>
                  {:else}
                    <div
                      class="hs-pursuit-row"
                      data-user={entry.isUserTeam ? 'true' : undefined}
                      style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                    >
                      <span class="hs-pursuit-rank">#{entry.rank}</span>
                      <span class="hs-pursuit-face">
                        {#if scope === 'teams'}
                          <TeamLogo
                            team={teamIdentityFor(entry)}
                            seasonKey={run.seasonKey}
                            size="xs"
                          />
                        {:else}
                          <HotSeatPortrait
                            playerId={entry.primaryId}
                            displayName={entry.displayName}
                            variant="circle"
                          />
                        {/if}
                      </span>
                      <span class="hs-pursuit-id">
                        <strong>{entry.displayName}</strong>
                        <span>{entry.detail}</span>
                      </span>
                      <span class="hs-pursuit-gap">
                        <strong>{entry.displayValue}</strong>
                        <span>{pursuitGap(entry)}</span>
                      </span>
                    </div>
                  {/if}
                </li>
              {/each}
            </ol>
          </Panel>
        {:else}
          <Panel as="section" padding="sm" class="hs-glass hs-pursuit-card">
            <p class="hs-leader-board-empty">
              One qualified leader so far — sim more games to build the chase pack.
            </p>
          </Panel>
        {/if}
      </div>

      <Panel as="section" padding="sm" class="hs-glass hs-leader-board">
        <header class="hs-leader-board-head">
          <div>
            <p class="hs-kicker">{activeMeta.label}</p>
            <h4 class="hs-leader-board-title">Top {board.entries.length}</h4>
          </div>
          <span class="hs-leader-board-note">{modeSummary}</span>
        </header>

        {#if chasers.length === 0}
          <p class="hs-leader-board-empty">
            Only one qualified leader so far — sim more games to build the board.
          </p>
        {:else}
          <ol class="hs-leader-list">
            {#each chasers as entry (entry.key)}
              <li>
                {#if canOpenEntry(entry)}
                  <button
                    type="button"
                    class="hs-leader-row"
                    data-user={entry.isUserTeam ? 'true' : undefined}
                    style={`--team-primary:${teamColorsOf(entry.teamId).primary}`}
                    aria-label={entryAriaLabel(entry)}
                    onclick={() => openEntry(entry)}
                  >
                    {@render entryRowContent(entry)}
                  </button>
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
            <span class="hs-userbest-label">Your top {userTeamAbbreviation}</span>
            {#if canOpenEntry(userBest)}
              <button
                type="button"
                class="hs-userbest-link"
                aria-label={entryAriaLabel(userBest)}
                onclick={() => openEntry(userBest)}
              >
                <strong>#{userBest.rank} {userBest.displayName}</strong>
                <span>{userBest.displayValue} {leaderUnit}</span>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            {:else}
              <span class="hs-userbest-line">
                <strong>#{userBest.rank} {userBest.displayName}</strong>
                <span>{userBest.displayValue} {leaderUnit}</span>
              </span>
            {/if}
          </footer>
        {:else}
          <footer class="hs-leader-userbest">
            <span class="hs-userbest-label">Your top {userTeamAbbreviation}</span>
            <span class="hs-userbest-line hs-userbest-empty">
              No {userTeamAbbreviation} entry qualifies for this board yet.
            </span>
          </footer>
        {/if}
      </Panel>
    </div>

    <p class="hs-leader-footnote">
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

<HotSeatPlayerProfileDialog {run} player={profilePlayer} onClose={() => (profilePlayerId = null)} />

<style>
  .hs-leaders {
    min-width: 0;
  }

  .hs-leader-controls {
    display: grid;
    gap: 0.85rem;
  }

  .hs-leader-controls-top {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hs-leader-controls-top :global(.ui-segmented) {
    max-width: 100%;
    overflow-x: auto;
  }

  .hs-leader-cats {
    padding-bottom: 0.12rem;
  }

  .hs-leader-controls-bottom {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
  }

  .hs-leader-note {
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
    font-variant-numeric: tabular-nums;
  }

  .hs-leaders-grid {
    display: grid;
    min-width: 0;
    align-items: start;
    gap: 1rem;
  }

  .hs-leader-left {
    display: grid;
    align-content: start;
    gap: 1rem;
    min-width: 0;
  }

  @media (min-width: 920px) {
    .hs-leaders-grid {
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.36fr);
    }
  }

  .hs-pursuit-card {
    min-width: 0;
  }

  .hs-pursuit-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-pursuit-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-pursuit-list li:last-child {
    border-bottom: 0;
  }

  .hs-pursuit-row {
    display: grid;
    grid-template-columns: 1.5rem 2rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    min-width: 0;
    padding: 0.48rem 0.35rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
  }

  button.hs-pursuit-row {
    cursor: pointer;
  }

  button.hs-pursuit-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  button.hs-pursuit-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-pursuit-rank {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    text-align: center;
  }

  .hs-pursuit-face {
    display: grid;
    place-items: center;
    width: 2rem;
    height: 2rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 50% 25%, #2a3040 0%, #12151d 85%);
  }

  .hs-pursuit-id {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-pursuit-id strong {
    overflow: hidden;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-pursuit-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.68rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-pursuit-gap {
    display: grid;
    justify-items: end;
    gap: 0.05rem;
    line-height: 1;
    white-space: nowrap;
  }

  .hs-pursuit-gap strong {
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-pursuit-gap span {
    color: var(--hs-dim);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
  }

  .hs-leader-spotlight {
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
        color-mix(in oklab, var(--team-primary) 42%, transparent) 0%,
        transparent 70%
      ),
      radial-gradient(
        50% 90% at 10% 0%,
        color-mix(in oklab, var(--team-secondary) 18%, transparent) 0%,
        transparent 65%
      ),
      linear-gradient(128deg, #1a202b 0%, #0d1016 68%, #090c11 100%);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    box-shadow: var(--hs-shadow-panel);
  }

  button.hs-leader-spotlight {
    cursor: pointer;
    touch-action: manipulation;
  }

  button.hs-leader-spotlight:hover {
    border-color: color-mix(in oklab, var(--team-primary) 64%, var(--hs-line));
  }

  button.hs-leader-spotlight:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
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
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-weight: 700;
  }

  .hs-spotlight-cat {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
  }

  .hs-spotlight-teamline {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-width: 0;
    color: #d2d6de;
    font-size: 0.75rem;
    font-weight: 600;
  }

  .hs-spotlight-teamline span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-spotlight-name {
    margin: 0;
    overflow-wrap: anywhere;
    font-family: var(--hs-font-display);
    font-size: clamp(1.85rem, 3.4vw, 2.55rem);
    font-weight: 800;
    line-height: 0.94;
    letter-spacing: -0.005em;
    text-transform: uppercase;
    color: #fff8e7;
    text-shadow: 0 4px 18px rgb(0 0 0 / 0.65);
  }

  .hs-spotlight-detail {
    margin: 0;
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.75rem;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-spotlight-value {
    display: flex;
    align-items: baseline;
    gap: 0.4rem;
    margin-top: 0.2rem;
  }

  .hs-spotlight-value strong {
    font-family: var(--hs-font-display);
    font-size: clamp(2.4rem, 4.8vw, 3.45rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    color: var(--hs-gold-bright);
    text-shadow: 0 3px 16px rgb(0 0 0 / 0.5);
  }

  .hs-spotlight-value span {
    color: #d2d6de;
    font-size: 0.76rem;
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .hs-spotlight-art {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    align-self: end;
    height: 11.2rem;
    min-width: 0;
    margin: -1rem -1.05rem -1rem 0;
    pointer-events: none;
  }

  .hs-spotlight-watermark {
    position: absolute;
    right: 0.2rem;
    bottom: -0.3rem;
    font-family: var(--hs-font-display);
    font-size: 5.4rem;
    font-weight: 800;
    line-height: 0.75;
    color: rgb(255 255 255 / 0.07);
    user-select: none;
  }

  .hs-spotlight-cutout {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: flex-end;
    justify-content: center;
    width: 100%;
    height: 100%;
    mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
    -webkit-mask-image: linear-gradient(to top, transparent 0%, #000 16%, #000 100%);
  }

  .hs-spotlight-logo {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 100%;
    height: 100%;
    padding-bottom: 0.6rem;
    filter: drop-shadow(0 12px 20px rgb(0 0 0 / 0.55));
  }

  .hs-leader-board {
    min-width: 0;
  }

  .hs-leader-board-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.25rem 0.75rem;
    padding: 0.15rem 0.4rem 0.5rem;
    border-bottom: 1px solid var(--hs-line);
  }

  .hs-leader-board-title {
    margin: 0;
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .hs-leader-board-note {
    color: var(--hs-dim);
    font-size: var(--hs-text-label);
  }

  .hs-leader-board-empty {
    margin: 0;
    padding: 0.9rem 0.5rem 0.4rem;
    color: var(--hs-muted);
    font-size: 0.8rem;
  }

  .hs-leader-list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-leader-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-leader-list li:last-child {
    border-bottom: 0;
  }

  .hs-leader-row {
    display: grid;
    grid-template-columns: 1.65rem 2.25rem minmax(0, 1fr) auto 1rem;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    min-width: 0;
    padding: 0.5rem 0.4rem;
    border: 0;
    border-left: 3px solid transparent;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
    transition: background-color 120ms ease;
  }

  button.hs-leader-row {
    cursor: pointer;
  }

  button.hs-leader-row:hover {
    background: color-mix(in oklab, var(--team-primary) 9%, transparent);
  }

  button.hs-leader-row:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: -2px;
  }

  .hs-leader-row[data-user='true'] {
    border-left-color: var(--team-primary);
    background: color-mix(in oklab, var(--team-primary) 10%, transparent);
  }

  .hs-leader-rank {
    text-align: center;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.78rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .hs-leader-face {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 50% 25%, #2a3040 0%, #12151d 85%);
  }

  .hs-leader-face[data-team='true'] {
    padding: 0.2rem;
    border-radius: 0.32rem;
    background: var(--hs-surface-well);
  }

  .hs-leader-id {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }

  .hs-leader-name {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-width: 0;
  }

  .hs-leader-name strong {
    overflow: hidden;
    font-size: 0.875rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-leader-row[data-user='true'] .hs-leader-name strong {
    color: var(--hs-rim-text);
    font-weight: 800;
  }

  .hs-leader-you {
    flex: none;
    padding: 0.02rem 0.28rem;
    border-radius: 0.16rem;
    background: var(--hs-rim);
    color: var(--hs-rim-ink);
    font-size: 0.6rem;
    font-weight: 700;
    line-height: 1.3;
  }

  .hs-leader-meta {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-leader-bar {
    display: block;
    height: 2px;
    margin-top: 0.08rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.07);
  }

  .hs-leader-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: color-mix(in oklab, var(--team-primary) 75%, #f3f1eb);
  }

  .hs-leader-value {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 0.05rem;
    line-height: 1;
    white-space: nowrap;
  }

  .hs-leader-value strong {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    font-variant-numeric: tabular-nums;
  }

  .hs-leader-value span {
    color: var(--hs-dim);
    font-size: 0.62rem;
    font-weight: 600;
  }

  .hs-leader-chevron {
    color: var(--hs-dim);
    transition:
      transform 120ms ease,
      color 120ms ease;
  }

  button.hs-leader-row:hover .hs-leader-chevron {
    color: var(--hs-ink);
    transform: translateX(2px);
  }

  .hs-leader-chevron-space {
    width: 15px;
    height: 15px;
  }

  .hs-leader-userbest {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    margin-top: 0.15rem;
    padding: 0.65rem 0.55rem 0.25rem;
    border-top: 1px solid var(--hs-line);
  }

  .hs-userbest-label {
    color: var(--hs-muted);
    font-size: var(--hs-text-label);
    font-weight: 600;
  }

  .hs-userbest-link,
  .hs-userbest-line {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
    color: var(--hs-ink);
    font-size: 0.78rem;
  }

  .hs-userbest-link {
    padding: 0.2rem 0.35rem;
    border: 0;
    border-radius: var(--hs-radius-sm);
    background: transparent;
    font: inherit;
    cursor: pointer;
  }

  .hs-userbest-link:hover {
    background: rgb(243 241 235 / 0.06);
  }

  .hs-userbest-link:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-userbest-link strong,
  .hs-userbest-line strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-userbest-link span,
  .hs-userbest-line span {
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hs-userbest-empty {
    color: var(--hs-dim);
  }

  .hs-leader-footnote {
    display: flex;
    align-items: flex-start;
    gap: 0.45rem;
    margin: 0;
    padding: 0 0.2rem;
    color: var(--hs-dim);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hs-leader-footnote svg {
    flex: none;
    margin-top: 0.1rem;
  }

  @media (max-width: 640px) {
    .hs-leader-spotlight {
      grid-template-columns: minmax(0, 1fr) 6.4rem;
      min-height: 12.3rem;
      padding: 0.85rem 0.85rem 0.85rem 0.95rem;
    }

    .hs-spotlight-name {
      font-size: clamp(1.55rem, 8vw, 2.1rem);
    }

    .hs-spotlight-value strong {
      font-size: clamp(2.2rem, 12vw, 3rem);
    }

    .hs-spotlight-art {
      height: 9.4rem;
      margin: -0.85rem -0.85rem -0.85rem 0;
    }

    .hs-spotlight-watermark {
      font-size: 4rem;
    }

    .hs-leader-row {
      grid-template-columns: 1.35rem 2rem minmax(0, 1fr) auto 0.9rem;
      gap: 0.45rem;
      padding: 0.52rem 0.25rem;
    }

    .hs-leader-face {
      width: 2rem;
      height: 2rem;
    }

    .hs-leader-value strong {
      font-size: 1.1rem;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-leader-row,
    .hs-leader-chevron {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-leader-controls {
      gap: 1.037rem;
    }
    .hs-leader-controls-top {
      gap: 0.915rem;
    }
    .hs-leader-cats {
      padding-bottom: 0.1464rem;
    }
    .hs-leader-controls-bottom {
      gap: 0.61rem 0.915rem;
    }
    .hs-leaders-grid {
      gap: 1.22rem;
    }
    .hs-leader-left {
      gap: 1.22rem;
    }
    .hs-pursuit-row {
      gap: 0.671rem;
      padding: 0.5856rem 0.427rem;
    }
    .hs-pursuit-rank {
      font-size: 0.889rem;
    }
    .hs-pursuit-face {
      width: 2.48rem;
      height: 2.48rem;
    }
    .hs-pursuit-id {
      gap: 0.0976rem;
    }
    .hs-pursuit-id strong {
      font-size: 0.976rem;
    }
    .hs-pursuit-id span {
      font-size: 0.8636rem;
    }
    .hs-pursuit-gap {
      gap: 0.061rem;
    }
    .hs-pursuit-gap strong {
      font-size: 1.239rem;
    }
    .hs-pursuit-gap span {
      font-size: 0.8184rem;
    }
    .hs-leader-spotlight {
      padding: 1.22rem 1.281rem 1.22rem 1.403rem;
    }
    .hs-spotlight-copy {
      gap: 0.427rem;
    }
    .hs-spotlight-top {
      gap: 0.488rem 0.732rem;
    }
    .hs-spotlight-rank {
      font-size: 0.9516rem;
    }
    .hs-spotlight-teamline {
      gap: 0.488rem;
      font-size: 0.915rem;
    }
    .hs-spotlight-detail {
      font-size: 0.915rem;
    }
    .hs-spotlight-value {
      gap: 0.488rem;
    }
    .hs-spotlight-value span {
      font-size: 0.9272rem;
    }
    .hs-spotlight-logo {
      padding-bottom: 0.732rem;
    }
    .hs-leader-board-head {
      gap: 0.305rem 0.915rem;
      padding: 0.183rem 0.488rem 0.61rem;
    }
    .hs-leader-board-title {
      font-size: 1.4rem;
    }
    .hs-leader-board-empty {
      padding: 1.098rem 0.61rem 0.488rem;
      font-size: 0.976rem;
    }
    .hs-leader-row {
      gap: 0.732rem;
      padding: 0.61rem 0.488rem;
    }
    .hs-leader-rank {
      font-size: 0.9516rem;
    }
    .hs-leader-face {
      width: 2.79rem;
      height: 2.79rem;
    }
    .hs-leader-face[data-team='true'] {
      padding: 0.244rem;
    }
    .hs-leader-id {
      gap: 0.1464rem;
    }
    .hs-leader-name {
      gap: 0.427rem;
    }
    .hs-leader-name strong {
      font-size: 1.0675rem;
    }
    .hs-leader-you {
      padding: 0.0244rem 0.3416rem;
      font-size: 0.792rem;
    }
    .hs-leader-meta {
      font-size: 0.9144rem;
    }
    .hs-leader-value {
      gap: 0.061rem;
    }
    .hs-leader-value strong {
      font-size: 1.4rem;
    }
    .hs-leader-value span {
      font-size: 0.8184rem;
    }
    .hs-leader-userbest {
      gap: 0.427rem 0.915rem;
      padding: 0.793rem 0.671rem 0.305rem;
    }
    .hs-userbest-link,
    .hs-userbest-line {
      gap: 0.549rem;
      font-size: 0.9516rem;
    }
    .hs-userbest-link {
      padding: 0.244rem 0.427rem;
    }
    .hs-leader-footnote {
      gap: 0.549rem;
      padding: 0 0.244rem;
      font-size: 0.9144rem;
    }
  }
</style>
