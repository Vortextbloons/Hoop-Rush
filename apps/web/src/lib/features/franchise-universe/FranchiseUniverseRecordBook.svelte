<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniversePlayerGameRecordCategory, UniverseState } from '@hoop-rush/data-contracts';
  import { Flame, Trophy, TrendingDown, TrendingUp } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseBoxScoreDialog from './FranchiseUniverseBoxScoreDialog.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';
  import { teamOf } from './universe-presentation-teams.js';
  import FranchiseUniverseSectionPanel from './FranchiseUniverseSectionPanel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    buildUniverseRecordBookView,
    recentGameLabel,
    type RecordBookPlayerGameEntry,
    type RecordBookSeasonLeaderCategory,
    type RecordBookSeasonLeaderEntry,
  } from './universe-record-book.ts';
  import { appearanceByPlayerIdOf, teamColorsOf, teamIdentityOf } from './universe-presentation.js';
  import { buildFranchiseLegends, buildUniverseCareerLeaders, type CareerLeaderCategory } from './universe-record-watch.ts';
  import type { FranchiseUniverseTeam } from '@hoop-rush/data-contracts';

  let { run, highlightCategory = null }: { run: UniverseState; highlightCategory?: string | null } = $props();

  const view = $derived(buildUniverseRecordBookView(run));
  const careerLeaders = $derived(buildUniverseCareerLeaders(run));
  const legends = $derived(buildFranchiseLegends(run));
  const champions = $derived(
    run.history
      .filter((archive) => archive.championTeamId !== null)
      .map((archive) => ({ seasonKey: archive.seasonKey, teamName: archive.championTeamName ?? archive.championTeamId ?? '—' })),
  );
  let recordTab = $state<'franchise' | 'league' | 'career' | 'team'>('franchise');
  $effect(() => {
    if (highlightCategory !== null) recordTab = 'league';
  });
  let recordPhase = $state<'all' | 'regular' | 'playoff'>('all');
  const careerCategories: readonly { readonly key: CareerLeaderCategory; readonly label: string }[] = [
    { key: 'points', label: 'Career points' },
    { key: 'rebounds', label: 'Career rebounds' },
    { key: 'assists', label: 'Career assists' },
    { key: 'steals', label: 'Career steals' },
    { key: 'blocks', label: 'Career blocks' },
    { key: 'threes', label: 'Career 3-pointers' },
    { key: 'games', label: 'Games recorded' },
  ];
  const leagueEntriesOf = (category: UniversePlayerGameRecordCategory): readonly RecordBookPlayerGameEntry[] =>
    view.leagueGameHighs[category].filter((entry) => recordPhase === 'all' || entry.record.phase === recordPhase);
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const comeback = $derived(view.franchiseGames.biggestComeback);
  const blowout = $derived(view.franchiseGames.largestBlowout);
  const winStreak = $derived(view.franchiseStreaks.longestWinStreak);
  const lossStreak = $derived(view.franchiseStreaks.longestLossStreak);
  const mostPoints = $derived(view.franchiseGames.mostPoints);
  const fewestAllowed = $derived(view.franchiseGames.fewestPointsAllowed);
  const highestScoring = $derived(view.franchiseGames.highestScoringGame);
  const teamById = $derived(new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team])));
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : ([...run.players, ...run.freeAgentPlayers].find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const categories: readonly { readonly key: UniversePlayerGameRecordCategory; readonly label: string; readonly short: string }[] = [
    { key: 'points', label: 'Points', short: 'PTS' },
    { key: 'rebounds', label: 'Rebounds', short: 'REB' },
    { key: 'assists', label: 'Assists', short: 'AST' },
    { key: 'steals', label: 'Steals', short: 'STL' },
    { key: 'blocks', label: 'Blocks', short: 'BLK' },
    { key: 'threes', label: '3-Pointers', short: '3PM' },
  ];
  const seasonColumns: readonly { readonly key: RecordBookSeasonLeaderCategory; readonly label: string; readonly unit: string }[] = [
    { key: 'points', label: 'Scoring', unit: 'PPG' },
    { key: 'rebounds', label: 'Rebounding', unit: 'RPG' },
    { key: 'assists', label: 'Playmaking', unit: 'APG' },
  ];

  function playerExists(playerId: string | null): boolean {
    return (
      playerId !== null &&
      (run.players.some((player) => player.playerId === playerId) || run.freeAgentPlayers.some((player) => player.playerId === playerId))
    );
  }

  function openPlayer(playerId: string | null): void {
    if (playerId !== null && playerExists(playerId)) profilePlayerId = playerId;
  }

  function teamIdentity(teamId: string, fallbackAbbreviation: string) {
    const team = teamById.get(teamId);
    if (team !== undefined) return teamIdentityOf(team);
    return { teamId: teamId as FranchiseUniverseTeam['teamId'], abbreviation: fallbackAbbreviation, colors: teamColorsOf(teamId) };
  }

  function playerGameContext(entry: RecordBookPlayerGameEntry): string {
    const record = entry.record;
    const phase = record.phase === 'playoff' ? 'Playoffs' : 'Regular season';
    return `${entry.seasonKey} · ${phase} · vs ${record.opponentAbbreviation}`;
  }

  function seasonLeaderName(entry: { readonly playerId: string; readonly displayName: string }): string {
    return entry.displayName;
  }

  // Featured museum row: the three headline single-game highs (points,
  // rebounds, assists) with the record holder front and center.
  const featuredHighs = $derived(
    categories
      .slice(0, 3)
      .map((category) => ({ category, entry: view.franchisePlayerGameHighs[category.key] }))
      .filter((item) => item.entry !== null),
  );

  let boxModal = $state<UniverseBoxScoreModalPayload | null>(null);
  function gameSummaryById(gameId: string) {
    return run.season.games.find((game) => game.gameId === gameId) ?? null;
  }
  function openRecordGame(entry: RecordBookPlayerGameEntry): void {
    const summary = gameSummaryById(entry.record.gameId);
    if (summary === null) return;
    boxModal = {
      awayTeam: teamOf(teamById, summary.awayTeamId),
      homeTeam: teamOf(teamById, summary.homeTeamId),
      awayPoints: summary.awayPoints,
      homePoints: summary.homePoints,
      overtimePeriods: summary.overtimePeriods ?? 0,
      gameLabel: `${entry.seasonKey} · ${entry.record.phase === 'playoff' ? 'Playoffs' : 'Regular season'} · ${entry.record.displayName} record game`,
      boxScore: summary.boxScore ?? null,
      coachingNotes: summary.coachingNotes ?? [],
    };
  }
</script>

{#snippet profileTrigger(entry: RecordBookPlayerGameEntry)}
  {#if playerExists(entry.record.playerId)}
    <Button
      variant="surface"
      class="hs-record-player"
      aria-label={`View ${entry.record.displayName} profile`}
      aria-haspopup="dialog"
      onclick={() => openPlayer(entry.record.playerId)}
    >
      <PlayerPortrait
        playerId={entry.record.playerId}
        displayName={entry.record.displayName}
        appearance={appearanceByPlayerId.get(entry.record.playerId)}
        variant="circle"
      />
    </Button>
  {:else}
    <span class="hs-record-player">
      <PlayerPortrait
        playerId={entry.record.playerId}
        displayName={entry.record.displayName}
        appearance={appearanceByPlayerId.get(entry.record.playerId)}
        variant="circle"
      />
    </span>
  {/if}
{/snippet}

{#snippet seasonRowContent(entry: RecordBookSeasonLeaderEntry, index: number)}
  <span class="text-[var(--hs-dim)] font-mono hs-type-label">{index + 1}</span>
  <span class="hs-record-season-id">
    <strong>{seasonLeaderName(entry)}</strong>
    <span>{entry.teamName} · {entry.seasonKey}</span>
  </span>
  <strong class="hs-record-season-value text-[var(--hs-ink)] font-mono hs-type-body font-bold tabular-nums">
    {entry.displayValue}
  </strong>
{/snippet}

{#snippet flameIcon()}
  <Flame size={16} aria-hidden="true" />
{/snippet}

{#snippet blowoutIcon()}
  <TrendingUp size={16} aria-hidden="true" />
{/snippet}

{#snippet trophyIcon()}
  <Trophy size={16} aria-hidden="true" />
{/snippet}

{#snippet skidIcon()}
  <TrendingDown size={16} aria-hidden="true" />
{/snippet}

{#snippet recordCard(tone: string, label: string, value: string, unit: string, detail: string, icon: Snippet)}
  <article class="hs-record-card" data-empty={value === '—' ? 'true' : undefined}>
    <div class="hs-record-card-top">
      <span class="hs-record-icon inline-grid place-items-center rounded-full text-[var(--hs-muted)]" data-tone={tone}>
        {@render icon()}
      </span>
      <span class="ui-label">{label}</span>
    </div>
    <strong class="hs-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums">
      {value}
    </strong>
    <span class="hs-record-unit text-[var(--hs-muted)] hs-type-label font-bold uppercase">{unit}</span>
    <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">{detail}</p>
  </article>
{/snippet}

<div class="hs-record-book grid min-w-0 gap-4">
  <div class="hs-record-tabs" role="group" aria-label="Record book views">
    {#each [{ value: 'franchise', label: 'Franchise' }, { value: 'league', label: 'League' }, { value: 'career', label: 'Career' }, { value: 'team', label: 'Team history' }] as tabOption (tabOption.value)}
      <Button
        variant="chip"
        data-active={recordTab === tabOption.value ? 'true' : undefined}
        aria-pressed={recordTab === tabOption.value}
        onclick={() => (recordTab = tabOption.value as typeof recordTab)}
      >
        {tabOption.label}
      </Button>
    {/each}
    {#if recordTab === 'league'}
      <span class="hs-record-phase" role="group" aria-label="Record phase">
        {#each [{ value: 'all', label: 'All games' }, { value: 'regular', label: 'Regular season' }, { value: 'playoff', label: 'Playoffs' }] as phaseOption (phaseOption.value)}
          <Button
            variant="chip"
            data-active={recordPhase === phaseOption.value ? 'true' : undefined}
            aria-pressed={recordPhase === phaseOption.value}
            onclick={() => (recordPhase = phaseOption.value as typeof recordPhase)}
          >
            {phaseOption.label}
          </Button>
        {/each}
      </span>
    {/if}
  </div>

  {#if recordTab === 'franchise'}
    <FranchiseUniverseSectionPanel class="hs-glass hs-record-wall" aria-label="Franchise record wall" title="Record wall">
      {#snippet actions()}
        <Badge tone={view.archivedSeasons > 0 ? 'accent' : 'neutral'}>
          {view.archivedSeasons} archived {view.archivedSeasons === 1 ? 'season' : 'seasons'}
        </Badge>
      {/snippet}

      <div class="hs-record-wall-grid">
        {@render recordCard(
          'comeback',
          'Biggest comeback',
          comeback !== null ? `+${String(comeback.value)}` : '—',
          'deficit overcome',
          comeback !== null
            ? recentGameLabel(comeback.game, comeback.seasonKey)
            : 'No comeback data yet — new games track the largest deficit overcome.',
          flameIcon,
        )}
        {@render recordCard(
          'blowout',
          'Largest blowout',
          blowout !== null ? `+${String(blowout.value)}` : '—',
          'point margin',
          blowout !== null ? recentGameLabel(blowout.game, blowout.seasonKey) : 'Win a game to set the franchise blowout mark.',
          blowoutIcon,
        )}
        {@render recordCard(
          'streak',
          'Longest win streak',
          winStreak !== null ? `${String(winStreak.value)}W` : '—',
          'consecutive wins',
          winStreak !== null
            ? `${winStreak.seasonKey} · ${winStreak.value === 1 ? '1 straight win' : 'unbeaten run'}`
            : 'No wins recorded yet this run.',
          trophyIcon,
        )}
        {@render recordCard(
          'skid',
          'Longest losing skid',
          lossStreak !== null ? `${String(lossStreak.value)}L` : '—',
          'consecutive losses',
          lossStreak !== null
            ? `${lossStreak.seasonKey} · ${lossStreak.value === 1 ? '1 straight loss' : 'rough patch'}`
            : 'No losing skids recorded yet.',
          skidIcon,
        )}
      </div>
    </FranchiseUniverseSectionPanel>

    <div>
      <FranchiseUniverseSectionPanel class="hs-glass grid content-start gap-3" aria-label="Team game records" title="Scoreboard records">
        <div class="grid gap-2.5">
          <article class="hs-record-line" data-empty={mostPoints === null ? 'true' : undefined}>
            <div class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label">
              <span class="ui-label">Most points</span>
              <strong>{mostPoints !== null ? String(mostPoints.value) : '—'}</strong>
            </div>
            <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
              {#if mostPoints !== null}
                {recentGameLabel(mostPoints.game, mostPoints.seasonKey)}
              {:else}
                No games recorded.
              {/if}
            </p>
          </article>
          <article class="hs-record-line" data-empty={fewestAllowed === null ? 'true' : undefined}>
            <div class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label">
              <span class="ui-label">Fewest points allowed</span>
              <strong>{fewestAllowed !== null ? String(fewestAllowed.value) : '—'}</strong>
            </div>
            <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
              {#if fewestAllowed !== null}
                {recentGameLabel(fewestAllowed.game, fewestAllowed.seasonKey)}
              {:else}
                No games recorded.
              {/if}
            </p>
          </article>
          <article class="hs-record-line" data-empty={highestScoring === null ? 'true' : undefined}>
            <div class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label">
              <span class="ui-label">Highest-scoring game</span>
              <strong>{highestScoring !== null ? String(highestScoring.value) : '—'}</strong>
            </div>
            <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
              {#if highestScoring !== null}
                {recentGameLabel(highestScoring.game, highestScoring.seasonKey)}
              {:else}
                No games recorded.
              {/if}
            </p>
          </article>
        </div>
      </FranchiseUniverseSectionPanel>
    </div>

    {#if featuredHighs.length > 0}
      <section class="hs-record-featured-grid" aria-label="Featured franchise records">
        {#each featuredHighs as item (item.category.key)}
          {@const entry = item.entry}
          {@const gameFound = entry !== null && gameSummaryById(entry.record.gameId) !== null}
          {#if entry !== null}
            <article class="hs-record-featured">
              <span class="hs-record-featured-art" aria-hidden="true">
                <PlayerPortrait
                  playerId={entry.record.playerId}
                  displayName={entry.record.displayName}
                  appearance={appearanceByPlayerId.get(entry.record.playerId)}
                  variant="cutout"
                  frame="hero"
                />
              </span>
              <strong class="hs-record-featured-value">{entry.value}</strong>
              <span class="hs-record-featured-label">{item.category.label}</span>
              {#if playerExists(entry.record.playerId)}
                <button
                  type="button"
                  class="hs-record-featured-name"
                  aria-label={`View ${entry.record.displayName} profile`}
                  onclick={() => openPlayer(entry.record.playerId)}
                >
                  {entry.record.displayName}
                </button>
              {:else}
                <strong class="hs-record-featured-name-static">{entry.record.displayName}</strong>
              {/if}
              <span class="hs-record-featured-context">
                vs {entry.record.opponentAbbreviation} · {entry.seasonKey}{entry.record.phase === 'playoff' ? ' · Playoffs' : ''}
              </span>
              {#if gameFound}
                <button type="button" class="hs-record-featured-game" onclick={() => openRecordGame(entry)}> View the game </button>
              {/if}
            </article>
          {/if}
        {/each}
      </section>
    {/if}

    <FranchiseUniverseSectionPanel
      class="hs-glass grid content-start gap-3"
      aria-label="Franchise single-game player highs"
      title="Player record book"
    >
      {#snippet actions()}
        <Badge tone="neutral">Regular season + playoffs</Badge>
      {/snippet}
      <div class="hs-record-player-grid">
        {#each categories as category (category.key)}
          {@const entry = view.franchisePlayerGameHighs[category.key]}
          {#if entry === null}
            <article class="hs-record-player-card" data-empty="true">
              <span class="ui-label">{category.label}</span>
              <strong class="hs-record-player-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums">—</strong>
              <p class="m-0 text-[var(--hs-muted)] hs-type-label">No recorded box scores yet.</p>
            </article>
          {:else}
            <article class="hs-record-player-card">
              <div class="hs-record-player-top flex items-center justify-between text-[var(--hs-muted)] hs-type-label">
                <span class="ui-label">{category.label}</span>
                <span class="hs-record-player-unit text-[var(--hs-dim)] font-mono">{category.short}</span>
              </div>
              <div class="hs-record-player-main">
                {@render profileTrigger(entry)}
                <div class="min-w-0">
                  <strong class="hs-record-player-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums">
                    {entry.value}
                    <small>{category.short}</small>
                  </strong>
                  {#if playerExists(entry.record.playerId)}
                    <Button
                      variant="surface"
                      class="hs-record-player-name hs-record-link"
                      aria-label={`View ${entry.record.displayName} profile`}
                      aria-haspopup="dialog"
                      onclick={() => openPlayer(entry.record.playerId)}
                    >
                      {entry.record.displayName}
                    </Button>
                  {:else}
                    <span class="hs-record-player-name">{entry.record.displayName}</span>
                  {/if}
                  <span class="text-[var(--hs-muted)] hs-type-label">
                    <span class="hs-record-player-logo">
                      <TeamLogo
                        team={teamIdentity(entry.record.teamId, entry.record.teamId.slice(0, 3).toUpperCase())}
                        seasonKey={run.seasonKey}
                        size="xs"
                      />
                    </span>
                    {teamIdentity(entry.record.teamId, entry.record.teamId.slice(0, 3).toUpperCase()).abbreviation}
                    · {playerGameContext(entry)}
                  </span>
                </div>
              </div>
            </article>
          {/if}
        {/each}
      </div>
      {#if !view.hasHistoricalRecords && !view.hasCurrentSeason}
        <EmptyState
          surface="none"
          title="Record book is empty"
          message="Sim regular-season games to populate the record wall and all-time leaderboards."
        />
      {/if}
    </FranchiseUniverseSectionPanel>
  {:else if recordTab === 'league'}
    <FranchiseUniverseSectionPanel
      class="hs-glass grid content-start gap-3"
      aria-label="All-time season leaders"
      title="Season leaderboards"
    >
      {#snippet actions()}
        <Badge tone="neutral">Top 5 each</Badge>
      {/snippet}
      <div class="hs-record-season-grid">
        {#each seasonColumns as column (column.key)}
          {@const rows = view.seasonLeaders[column.key].slice(0, 5)}
          <div class="hs-record-season-col">
            <div class="hs-record-season-col-head flex items-baseline justify-between text-[var(--hs-muted)] hs-type-label">
              <span class="ui-label">{column.label}</span>
              <span>{column.unit}</span>
            </div>
            {#if rows.length === 0}
              <p class="m-0 text-[var(--hs-muted)] hs-type-label">No season averages recorded yet.</p>
            {:else}
              <ol class="hs-record-season-list grid m-0 p-0 list-none">
                {#each rows as entry, index (`${entry.seasonKey}:${entry.playerId}`)}
                  <li>
                    {#if playerExists(entry.playerId)}
                      <Button
                        variant="surface"
                        class="hs-record-season-row"
                        data-user={entry.teamId === run.userTeamId ? 'true' : undefined}
                        aria-label={`View ${entry.displayName} profile`}
                        aria-haspopup="dialog"
                        onclick={() => openPlayer(entry.playerId)}
                      >
                        {@render seasonRowContent(entry, index)}
                      </Button>
                    {:else}
                      <div class="hs-record-season-row" data-user={entry.teamId === run.userTeamId ? 'true' : undefined}>
                        {@render seasonRowContent(entry, index)}
                      </div>
                    {/if}
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
        {/each}
      </div>
    </FranchiseUniverseSectionPanel>

    <div class="hs-record-league-grid">
      {#each categories as category (category.key)}
        {@const entries = leagueEntriesOf(category.key).slice(0, 5)}
        <FranchiseUniverseSectionPanel
          class={`hs-glass grid content-start gap-2${category.key === highlightCategory ? ' hs-record-highlight' : ''}`}
          aria-label={`League single-game ${category.label} highs`}
          title={`${category.label} · one night`}
        >
          {#if entries.length === 0}
            <p class="m-0 text-[var(--hs-muted)] hs-type-label">No recorded marks yet — CPU games count now, so sim a slate.</p>
          {:else}
            <ol class="hs-record-season-list grid m-0 p-0 list-none">
              {#each entries as entry, index (entry.record.gameId + entry.record.playerId)}
                <li class="hs-record-league-row">
                  <span class="text-[var(--hs-dim)] font-mono hs-type-label">{index + 1}</span>
                  {@render profileTrigger(entry)}
                  <span class="hs-record-season-id">
                    {#if playerExists(entry.record.playerId)}
                      <Button
                        variant="surface"
                        class="hs-record-player-name hs-record-link"
                        aria-label={`View ${entry.record.displayName} profile`}
                        aria-haspopup="dialog"
                        onclick={() => openPlayer(entry.record.playerId)}
                      >
                        {entry.record.displayName}
                      </Button>
                    {:else}
                      <span class="hs-record-player-name">{entry.record.displayName}</span>
                    {/if}
                    <span>{playerGameContext(entry)}</span>
                  </span>
                  <strong class="hs-record-season-value">{entry.value}<small>{category.short}</small></strong>
                </li>
              {/each}
            </ol>
          {/if}
        </FranchiseUniverseSectionPanel>
      {/each}
    </div>
  {:else if recordTab === 'career'}
    <p class="m-0 text-[var(--hs-muted)] hs-type-label">
      Exact career totals folded season by season (including catalog baselines seeded at creation where available) — retired players stay in
      the books. Regular-season and playoff lines are tracked separately on each player's profile.
    </p>
    <div class="hs-record-career-grid">
      {#each careerCategories as category (category.key)}
        {@const entries = careerLeaders[category.key]}
        <FranchiseUniverseSectionPanel
          class="hs-glass grid content-start gap-2"
          aria-label={`${category.label} leaderboard`}
          title={category.label}
        >
          {#if entries.length === 0}
            <p class="m-0 text-[var(--hs-muted)] hs-type-label">No recorded totals yet — finish a season to fold the first lines.</p>
          {:else}
            <ol class="hs-record-season-list grid m-0 p-0 list-none">
              {#each entries as entry, index (entry.playerId)}
                <li class="hs-record-league-row">
                  <span class="text-[var(--hs-dim)] font-mono hs-type-label">{index + 1}</span>
                  <span class="hs-record-season-id">
                    {#if !entry.isRetired && playerExists(entry.playerId)}
                      <Button
                        variant="surface"
                        class="hs-record-player-name hs-record-link"
                        aria-label={`View ${entry.displayName} profile`}
                        aria-haspopup="dialog"
                        onclick={() => openPlayer(entry.playerId)}
                      >
                        {entry.displayName}
                      </Button>
                    {:else}
                      <span class="hs-record-player-name">{entry.displayName}</span>
                    {/if}
                    <span>
                      {entry.teamAbbreviation}{entry.isRetired ? ' · Retired' : ''}{entry.isUserPlayer ? ' · You' : ''}
                    </span>
                  </span>
                  <strong class="hs-record-season-value">{entry.value.toLocaleString()}</strong>
                </li>
              {/each}
            </ol>
          {/if}
        </FranchiseUniverseSectionPanel>
      {/each}
    </div>
  {:else}
    <FranchiseUniverseSectionPanel
      class="hs-glass grid content-start gap-3"
      aria-label="Franchise legends"
      title="Recognized automatically"
    >
      {#if legends.length === 0}
        <p class="m-0 text-[var(--hs-muted)] hs-type-label">
          No legends yet. Complete seasons with your franchise and its all-time names will surface here.
        </p>
      {:else}
        <div class="grid gap-2 sm:grid-cols-2">
          {#each legends as legend (legend.title)}
            <div class="hs-record-legend">
              <span class="ui-label">{legend.title}</span>
              {#if legend.playerId !== null && playerExists(legend.playerId)}
                <Button
                  variant="surface"
                  class="hs-record-player-name hs-record-link"
                  aria-label={`View ${legend.playerName} profile`}
                  aria-haspopup="dialog"
                  onclick={() => openPlayer(legend.playerId)}
                >
                  {legend.playerName}
                </Button>
              {:else}
                <strong class="text-[var(--hs-ink)] font-display text-lg uppercase">{legend.playerName}</strong>
              {/if}
              <span class="text-xs text-[var(--hs-muted)]">{legend.detail}</span>
            </div>
          {/each}
        </div>
      {/if}
    </FranchiseUniverseSectionPanel>

    <FranchiseUniverseSectionPanel class="hs-glass grid content-start gap-3" aria-label="Championship history" title="Champions by season">
      {#if champions.length === 0}
        <p class="m-0 text-[var(--hs-muted)] hs-type-label">No champion has been crowned in this save yet.</p>
      {:else}
        <ol class="hs-record-season-list grid m-0 p-0 list-none">
          {#each champions as champion (champion.seasonKey)}
            <li class="hs-record-league-row">
              <span class="hs-record-season-id">
                <strong>{champion.seasonKey}</strong>
                <span>{champion.teamName} · champion</span>
              </span>
            </li>
          {/each}
        </ol>
      {/if}
    </FranchiseUniverseSectionPanel>
  {/if}
</div>

<FranchiseUniversePlayerProfileDialog {run} player={profilePlayer} onClose={() => (profilePlayerId = null)} />

<FranchiseUniverseBoxScoreDialog {run} {boxModal} onClose={() => (boxModal = null)} animate />

<style>
  .hs-record-tabs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
  }
  .hs-record-featured-grid {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  }
  .hs-record-featured {
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    min-width: 0;
    padding: 0.9rem 1rem 1rem;
    overflow: hidden;
    border: 1px solid color-mix(in oklab, var(--hs-gold, #d8a93c) 35%, var(--hs-line));
    border-radius: 0.6rem;
    background:
      radial-gradient(80% 70% at 50% 0%, color-mix(in oklab, var(--hs-gold, #d8a93c) 14%, transparent) 0%, transparent 65%),
      linear-gradient(168deg, #171b24 0%, #0b0e14 100%);
    text-align: center;
  }
  .hs-record-featured-art {
    display: grid;
    place-items: end center;
    width: 6.5rem;
    height: 7rem;
    overflow: hidden;
    border-radius: 0.5rem;
    background: radial-gradient(70% 90% at 50% 100%, color-mix(in oklab, var(--hs-rim) 20%, transparent) 0%, transparent 72%);
  }
  .hs-record-featured-art :global(.player-portrait) {
    height: 100%;
  }
  .hs-record-featured-value {
    font-family: var(--hs-font-display);
    font-size: clamp(2.6rem, 6vw, 3.6rem);
    font-weight: 800;
    line-height: 0.95;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-record-featured-label {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--hs-gold-bright, #f0c75e);
  }
  .hs-record-featured-name,
  .hs-record-featured-name-static {
    overflow: hidden;
    max-width: 100%;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  button.hs-record-featured-name {
    cursor: pointer;
    padding: 0.1rem 0.3rem;
  }
  button.hs-record-featured-name:hover {
    text-decoration: underline;
  }
  .hs-record-featured-context {
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .hs-record-featured-game {
    margin-top: 0.45rem;
    min-height: 2.4rem;
    padding: 0.35rem 0.8rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(8 10 14 / 0.6);
    color: var(--hs-rim-text);
    font: inherit;
    font-size: 0.8rem;
    font-weight: 700;
    cursor: pointer;
  }
  .hs-record-featured-game:hover {
    border-color: var(--hs-select);
    color: var(--hs-ink);
  }
  :global(.hs-record-highlight) {
    box-shadow:
      0 0 0 2px var(--hs-gold-bright),
      var(--hs-shadow-panel);
  }
  .hs-record-phase {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin-left: auto;
  }
  .hs-record-league-grid,
  .hs-record-career-grid {
    display: grid;
    gap: 0.65rem;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .hs-record-league-row {
    display: grid;
    grid-template-columns: 1.4rem 2rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    padding: 0.45rem 0.3rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-record-league-row:last-child {
    border-bottom: 0;
  }
  .hs-record-legend {
    display: grid;
    gap: 0.15rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.5rem;
    background: rgb(8 10 14 / 0.45);
  }
  @media (max-width: 820px) {
    .hs-record-league-grid,
    .hs-record-career-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  :global(.hs-record-wall) {
    display: grid;
    gap: 0.55rem;
    min-width: 0;
  }
  .hs-record-wall-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.6rem;
  }
  .hs-record-card {
    display: grid;
    gap: 0.25rem;
    padding: 0.85rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-top: 3px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(150deg, rgb(23 28 38 / 0.92), rgb(10 13 18 / 0.94));
  }
  .hs-record-card:has(.hs-record-icon[data-tone='comeback']) {
    border-top-color: rgb(46 201 113 / 0.65);
  }
  .hs-record-card:has(.hs-record-icon[data-tone='blowout']) {
    border-top-color: color-mix(in oklab, var(--hs-gold) 70%, transparent);
  }
  .hs-record-card:has(.hs-record-icon[data-tone='streak']) {
    border-top-color: color-mix(in oklab, var(--hs-gold-bright) 75%, transparent);
  }
  .hs-record-card:has(.hs-record-icon[data-tone='skid']) {
    border-top-color: rgb(239 77 77 / 0.6);
  }
  .hs-record-card[data-empty='true'] {
    opacity: 0.72;
  }
  .hs-record-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }
  .hs-record-icon {
    width: 2.2rem;
    height: 2.2rem;
    background: rgb(243 241 235 / 0.06);
  }
  .hs-record-icon :global(svg) {
    transform: scale(1.3);
  }
  .hs-record-icon[data-tone='comeback'] {
    background: rgb(46 201 113 / 0.14);
    color: var(--hs-good-ink);
  }
  .hs-record-icon[data-tone='skid'] {
    background: rgb(239 77 77 / 0.14);
    color: var(--hs-bad-ink);
  }
  .hs-record-value {
    font-size: 2.5rem;
    line-height: 0.9;
  }
  .hs-record-card[data-empty='true'] .hs-record-value {
    color: var(--hs-dim);
  }
  .hs-record-unit {
    letter-spacing: 0.04em;
  }
  .hs-record-detail {
    line-height: 1.45;
  }
  .hs-record-columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.65rem;
  }
  .hs-record-line {
    display: grid;
    gap: 0.2rem;
  }
  .hs-record-line[data-empty='true'] {
    opacity: 0.7;
  }
  .hs-record-line-main {
    gap: 0.35rem;
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-record-line-main strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-record-season-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.55rem;
  }
  .hs-record-season-col {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
  }
  .hs-record-season-col-head {
    gap: 0.35rem;
  }
  .hs-record-season-col-head span:last-child {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
  }
  .hs-record-season-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-record-season-list li:last-child {
    border-bottom: 0;
  }
  :global(.hs-record-season-row) {
    display: grid;
    grid-template-columns: 1.4rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
    width: 100%;
    padding: 0.45rem 0.3rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
  }
  :global(button.hs-record-season-row) {
    cursor: pointer;
  }
  :global(button.hs-record-season-row:hover) {
    background: rgb(243 241 235 / 0.04);
  }
  :global(.hs-record-link:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  :global(.hs-record-season-row[data-user='true']) {
    background: color-mix(in oklab, var(--hs-select) 8%, transparent);
  }
  .hs-record-season-id {
    display: grid;
    gap: 0.04rem;
    min-width: 0;
  }
  .hs-record-season-id strong {
    overflow: hidden;
    font-size: 0.85rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-record-season-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.68rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-record-season-value {
    text-align: right;
  }
  .hs-record-player-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.4rem 1.4rem;
  }
  /* Borderless player-high rows divided by hairlines (no wells). */
  .hs-record-player-card {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    padding: 0.6rem 0.3rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }
  .hs-record-player-card[data-empty='true'] {
    opacity: 0.7;
  }
  .hs-record-player-top {
    gap: 0.35rem;
  }
  .hs-record-player-unit {
    font-size: 0.54rem;
  }
  .hs-record-player-main {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
  }
  :global(.hs-record-player) {
    display: grid;
    gap: 0.06rem;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
  }
  :global(button.hs-record-player) {
    cursor: pointer;
  }
  .hs-record-player-value {
    font-size: 1.75rem;
  }
  .hs-record-player-value small {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 500;
  }
  .hs-record-player-card[data-empty='true'] .hs-record-player-value {
    color: var(--hs-dim);
  }
  :global(.hs-record-player-name) {
    display: flex;
    align-items: center;
    gap: 0.28rem;
    overflow: hidden;
    font-size: 0.85rem;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :global(.hs-record-link) {
    color: var(--hs-ink);
    text-decoration: none;
  }
  :global(.hs-record-link:hover) {
    text-decoration: underline;
  }
  .hs-record-player-logo {
    display: inline-grid;
    place-items: center;
    width: 1.2rem;
    height: 1.2rem;
  }
  @media (max-width: 760px) {
    .hs-record-wall-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .hs-record-columns,
    .hs-record-season-grid,
    .hs-record-player-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
