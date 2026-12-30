<script lang="ts">
  import type { HotSeatPlayerGameRecordCategory, HotSeatState } from '@hoop-rush/data-contracts';
  import { Flame, Trophy, TrendingDown, TrendingUp } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HotSeatPlayerProfileDialog from './HotSeatPlayerProfileDialog.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import {
    buildHotSeatRecordBookView,
    recentGameLabel,
    type RecordBookPlayerGameEntry,
    type RecordBookSeasonLeaderCategory,
  } from './hot-seat-record-book.ts';
  import { teamColorsOf, teamIdentityOf } from './hot-seat-presentation.js';
  import type { HotSeatTeam } from '@hoop-rush/data-contracts';

  let { run }: { run: HotSeatState } = $props();

  const view = $derived(buildHotSeatRecordBookView(run));
  const comeback = $derived(view.franchiseGames.biggestComeback);
  const blowout = $derived(view.franchiseGames.largestBlowout);
  const winStreak = $derived(view.franchiseStreaks.longestWinStreak);
  const lossStreak = $derived(view.franchiseStreaks.longestLossStreak);
  const mostPoints = $derived(view.franchiseGames.mostPoints);
  const fewestAllowed = $derived(view.franchiseGames.fewestPointsAllowed);
  const highestScoring = $derived(view.franchiseGames.highestScoringGame);
  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const categories: readonly {
    readonly key: HotSeatPlayerGameRecordCategory;
    readonly label: string;
    readonly short: string;
  }[] = [
    { key: 'points', label: 'Points', short: 'PTS' },
    { key: 'rebounds', label: 'Rebounds', short: 'REB' },
    { key: 'assists', label: 'Assists', short: 'AST' },
    { key: 'steals', label: 'Steals', short: 'STL' },
    { key: 'blocks', label: 'Blocks', short: 'BLK' },
    { key: 'threes', label: '3-Pointers', short: '3PM' },
  ];
  const seasonColumns: readonly {
    readonly key: RecordBookSeasonLeaderCategory;
    readonly label: string;
    readonly unit: string;
  }[] = [
    { key: 'points', label: 'Scoring', unit: 'PPG' },
    { key: 'rebounds', label: 'Rebounding', unit: 'RPG' },
    { key: 'assists', label: 'Playmaking', unit: 'APG' },
  ];

  function playerExists(playerId: string | null): boolean {
    return playerId !== null && run.players.some((player) => player.playerId === playerId);
  }

  function openPlayer(playerId: string | null): void {
    if (playerId !== null && playerExists(playerId)) profilePlayerId = playerId;
  }

  function teamIdentity(teamId: string, fallbackAbbreviation: string) {
    const team = teamById.get(teamId);
    if (team !== undefined) return teamIdentityOf(team);
    return {
      teamId: teamId as HotSeatTeam['teamId'],
      abbreviation: fallbackAbbreviation,
      colors: teamColorsOf(teamId),
    };
  }

  function playerGameContext(entry: RecordBookPlayerGameEntry): string {
    const record = entry.record;
    const phase = record.phase === 'playoff' ? 'Playoffs' : 'Regular season';
    return `${entry.seasonKey} · ${phase} · vs ${record.opponentAbbreviation}`;
  }

  function seasonLeaderName(entry: {
    readonly playerId: string;
    readonly displayName: string;
  }): string {
    return entry.displayName;
  }
</script>

{#snippet profileTrigger(entry: RecordBookPlayerGameEntry)}
  {#if playerExists(entry.record.playerId)}
    <button
      type="button"
      class="hs-record-player"
      aria-label={`View ${entry.record.displayName} profile`}
      aria-haspopup="dialog"
      onclick={() => openPlayer(entry.record.playerId)}
    >
      <HotSeatPortrait
        playerId={entry.record.playerId}
        displayName={entry.record.displayName}
        variant="circle"
      />
    </button>
  {:else}
    <span class="hs-record-player">
      <HotSeatPortrait
        playerId={entry.record.playerId}
        displayName={entry.record.displayName}
        variant="circle"
      />
    </span>
  {/if}
{/snippet}

<div class="hs-record-book grid min-w-0 gap-4">
  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-record-wall"
    aria-label="Franchise record wall"
  >
    <header class="hs-record-head">
      <div class="min-w-0">
        <p class="hs-kicker">Franchise record book</p>
        <h3 class="hs-heading m-0 mt-0.5">Record wall</h3>
        <p class="m-0 mt-1 max-w-prose text-xs text-[var(--hs-muted)]">
          All-time single-season and single-game marks from your franchise, combining archived
          seasons and the current campaign.
        </p>
      </div>
      <Badge tone={view.archivedSeasons > 0 ? 'accent' : 'neutral'}>
        {view.archivedSeasons} archived {view.archivedSeasons === 1 ? 'season' : 'seasons'}
      </Badge>
    </header>

    <div class="hs-record-wall-grid">
      <article class="hs-record-card" data-empty={comeback === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span class="hs-record-icon" data-tone="comeback">
            <Flame size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Biggest comeback</span>
        </div>
        <strong class="hs-record-value"
          >{comeback !== null ? `+${String(comeback.value)}` : '—'}</strong
        >
        <span class="hs-record-unit">deficit overcome</span>
        <p class="hs-record-detail">
          {#if comeback !== null}
            {recentGameLabel(comeback.game, comeback.seasonKey)}
          {:else}
            No comeback data yet — new games track the largest deficit overcome.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={blowout === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span class="hs-record-icon" data-tone="blowout">
            <TrendingUp size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Largest blowout</span>
        </div>
        <strong class="hs-record-value"
          >{blowout !== null ? `+${String(blowout.value)}` : '—'}</strong
        >
        <span class="hs-record-unit">point margin</span>
        <p class="hs-record-detail">
          {#if blowout !== null}
            {recentGameLabel(blowout.game, blowout.seasonKey)}
          {:else}
            Win a game to set the franchise blowout mark.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={winStreak === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span class="hs-record-icon" data-tone="streak">
            <Trophy size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Longest win streak</span>
        </div>
        <strong class="hs-record-value">
          {winStreak !== null ? `${String(winStreak.value)}W` : '—'}
        </strong>
        <span class="hs-record-unit">consecutive wins</span>
        <p class="hs-record-detail">
          {#if winStreak !== null}
            {winStreak.seasonKey} · {winStreak.value === 1 ? '1 straight win' : 'unbeaten run'}
          {:else}
            No wins recorded yet this run.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={lossStreak === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span class="hs-record-icon" data-tone="skid">
            <TrendingDown size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Longest losing skid</span>
        </div>
        <strong class="hs-record-value">
          {lossStreak !== null ? `${String(lossStreak.value)}L` : '—'}
        </strong>
        <span class="hs-record-unit">consecutive losses</span>
        <p class="hs-record-detail">
          {#if lossStreak !== null}
            {lossStreak.seasonKey} · {lossStreak.value === 1 ? '1 straight loss' : 'rough patch'}
          {:else}
            No losing skids recorded yet.
          {/if}
        </p>
      </article>
    </div>
  </Panel>

  <div class="hs-record-columns">
    <Panel
      as="section"
      padding="md"
      class="hs-glass grid content-start gap-3"
      aria-label="Team game records"
    >
      <header class="hs-record-head">
        <div>
          <p class="hs-kicker">Team single-game marks</p>
          <h3 class="hs-heading m-0 mt-0.5">Scoreboard records</h3>
        </div>
      </header>
      <div class="grid gap-2.5">
        <article class="hs-record-line" data-empty={mostPoints === null ? 'true' : undefined}>
          <div class="hs-record-line-main">
            <span class="hs-kicker">Most points</span>
            <strong>{mostPoints !== null ? String(mostPoints.value) : '—'}</strong>
          </div>
          <p class="hs-record-detail">
            {#if mostPoints !== null}
              {recentGameLabel(mostPoints.game, mostPoints.seasonKey)}
            {:else}
              No games recorded.
            {/if}
          </p>
        </article>
        <article class="hs-record-line" data-empty={fewestAllowed === null ? 'true' : undefined}>
          <div class="hs-record-line-main">
            <span class="hs-kicker">Fewest points allowed</span>
            <strong>{fewestAllowed !== null ? String(fewestAllowed.value) : '—'}</strong>
          </div>
          <p class="hs-record-detail">
            {#if fewestAllowed !== null}
              {recentGameLabel(fewestAllowed.game, fewestAllowed.seasonKey)}
            {:else}
              No games recorded.
            {/if}
          </p>
        </article>
        <article class="hs-record-line" data-empty={highestScoring === null ? 'true' : undefined}>
          <div class="hs-record-line-main">
            <span class="hs-kicker">Highest-scoring game</span>
            <strong>{highestScoring !== null ? String(highestScoring.value) : '—'}</strong>
          </div>
          <p class="hs-record-detail">
            {#if highestScoring !== null}
              {recentGameLabel(highestScoring.game, highestScoring.seasonKey)}
            {:else}
              No games recorded.
            {/if}
          </p>
        </article>
      </div>
    </Panel>

    <Panel
      as="section"
      padding="md"
      class="hs-glass grid content-start gap-3"
      aria-label="All-time season leaders"
    >
      <header class="hs-record-head">
        <div>
          <p class="hs-kicker">All-time single-season leaders</p>
          <h3 class="hs-heading m-0 mt-0.5">Season leaderboards</h3>
        </div>
        <Badge tone="neutral">Top 5 each</Badge>
      </header>

      <div class="hs-record-season-grid">
        {#each seasonColumns as column (column.key)}
          {@const rows = view.seasonLeaders[column.key].slice(0, 5)}
          <div class="hs-record-season-col">
            <div class="hs-record-season-col-head">
              <span class="hs-kicker">{column.label}</span>
              <span>{column.unit}</span>
            </div>
            {#if rows.length === 0}
              <p class="hs-record-empty">No season averages recorded yet.</p>
            {:else}
              <ol class="hs-record-season-list">
                {#each rows as entry, index (`${entry.seasonKey}:${entry.playerId}`)}
                  <li>
                    {#if playerExists(entry.playerId)}
                      <button
                        type="button"
                        class="hs-record-season-row"
                        data-user={entry.teamId === run.userTeamId ? 'true' : undefined}
                        aria-label={`View ${entry.displayName} profile`}
                        aria-haspopup="dialog"
                        onclick={() => openPlayer(entry.playerId)}
                      >
                        <span class="hs-record-season-rank">{index + 1}</span>
                        <span class="hs-record-season-id">
                          <strong>{seasonLeaderName(entry)}</strong>
                          <span>{entry.teamName} · {entry.seasonKey}</span>
                        </span>
                        <strong class="hs-record-season-value">
                          {entry.displayValue}
                        </strong>
                      </button>
                    {:else}
                      <div
                        class="hs-record-season-row"
                        data-user={entry.teamId === run.userTeamId ? 'true' : undefined}
                      >
                        <span class="hs-record-season-rank">{index + 1}</span>
                        <span class="hs-record-season-id">
                          <strong>{seasonLeaderName(entry)}</strong>
                          <span>{entry.teamName} · {entry.seasonKey}</span>
                        </span>
                        <strong class="hs-record-season-value">
                          {entry.displayValue}
                        </strong>
                      </div>
                    {/if}
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
        {/each}
      </div>
    </Panel>
  </div>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid content-start gap-3"
    aria-label="Franchise single-game player highs"
  >
    <header class="hs-record-head">
      <div>
        <p class="hs-kicker">Franchise single-game highs</p>
        <h3 class="hs-heading m-0 mt-0.5">Player record book</h3>
      </div>
      <Badge tone="neutral">Regular season + playoffs</Badge>
    </header>
    <div class="hs-record-player-grid">
      {#each categories as category (category.key)}
        {@const entry = view.franchisePlayerGameHighs[category.key]}
        {#if entry === null}
          <article class="hs-record-player-card" data-empty="true">
            <span class="hs-kicker">{category.label}</span>
            <strong class="hs-record-player-value">—</strong>
            <p class="hs-record-empty">No recorded box scores yet.</p>
          </article>
        {:else}
          <article class="hs-record-player-card">
            <div class="hs-record-player-top">
              <span class="hs-kicker">{category.label}</span>
              <span class="hs-record-player-unit">{category.short}</span>
            </div>
            <div class="hs-record-player-main">
              {@render profileTrigger(entry)}
              <div class="min-w-0">
                <strong class="hs-record-player-value">
                  {entry.value}
                  <small>{category.short}</small>
                </strong>
                {#if playerExists(entry.record.playerId)}
                  <button
                    type="button"
                    class="hs-record-player-name hs-record-link"
                    aria-label={`View ${entry.record.displayName} profile`}
                    aria-haspopup="dialog"
                    onclick={() => openPlayer(entry.record.playerId)}
                  >
                    {entry.record.displayName}
                  </button>
                {:else}
                  <span class="hs-record-player-name">{entry.record.displayName}</span>
                {/if}
                <span class="hs-record-player-meta">
                  {teamIdentity(entry.record.teamId, entry.record.teamId.slice(0, 3).toUpperCase())
                    .abbreviation}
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
  </Panel>
</div>

<HotSeatPlayerProfileDialog {run} player={profilePlayer} onClose={() => (profilePlayerId = null)} />
