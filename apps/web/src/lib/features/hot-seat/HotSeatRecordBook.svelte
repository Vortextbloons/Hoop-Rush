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
        <strong class="hs-record-value">
          {comeback !== null ? `+${String(comeback.value)}` : '—'}
        </strong>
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
        <strong class="hs-record-value">
          {blowout !== null ? `+${String(blowout.value)}` : '—'}
        </strong>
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
                  <span class="hs-record-player-logo">
                    <TeamLogo
                      team={teamIdentity(
                        entry.record.teamId,
                        entry.record.teamId.slice(0, 3).toUpperCase(),
                      )}
                      seasonKey={run.seasonKey}
                      size="xs"
                    />
                  </span>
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

<style>
  .hs-record-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem 1rem;
  }

  .hs-record-wall {
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 74%, var(--hs-gold));
    background:
      radial-gradient(
        50% 120% at 8% 0%,
        color-mix(in oklab, var(--hs-rim) 16%, transparent) 0%,
        transparent 62%
      ),
      radial-gradient(
        46% 110% at 94% 4%,
        color-mix(in oklab, var(--hs-gold) 12%, transparent) 0%,
        transparent 62%
      ),
      linear-gradient(180deg, var(--hs-surface-2) 0%, var(--hs-surface-1) 100%);
  }

  .hs-record-wall-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12.5rem), 1fr));
    gap: 0.7rem;
    margin-top: 0.85rem;
  }

  .hs-record-card {
    display: grid;
    align-content: start;
    gap: 0.15rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius);
    background: linear-gradient(160deg, rgb(22 26 34 / 0.9) 0%, rgb(9 12 17 / 0.85) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05);
  }

  .hs-record-card[data-empty='true'] {
    border-style: dashed;
    background: var(--hs-surface-well);
  }

  .hs-record-card-top {
    display: flex;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }

  .hs-record-icon {
    display: grid;
    place-items: center;
    width: 1.85rem;
    height: 1.85rem;
    flex: none;
    border: 1px solid var(--hs-line);
    border-radius: 0.32rem;
    background: var(--hs-surface-well);
    color: var(--hs-gold-bright);
  }

  .hs-record-icon[data-tone='comeback'] {
    color: var(--hs-good);
  }

  .hs-record-icon[data-tone='skid'] {
    color: var(--hs-bad);
  }

  .hs-record-value {
    margin-top: 0.35rem;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: clamp(1.9rem, 3.2vw, 2.55rem);
    font-weight: 800;
    line-height: 0.86;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
  }

  .hs-record-card[data-empty='true'] .hs-record-value {
    color: var(--hs-dim);
  }

  .hs-record-unit {
    color: var(--hs-muted);
    font-size: 0.68rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-record-detail {
    margin: 0.2rem 0 0;
    color: var(--hs-muted);
    font-size: 0.7rem;
    line-height: 1.4;
    font-variant-numeric: tabular-nums;
  }

  .hs-record-columns {
    display: grid;
    min-width: 0;
    align-items: start;
    gap: 1rem;
  }

  @media (min-width: 1000px) {
    .hs-record-columns {
      grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.35fr);
    }
  }

  .hs-record-line {
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid color-mix(in oklab, var(--hs-rim) 62%, var(--hs-line));
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-record-line[data-empty='true'] {
    border-left-color: var(--hs-line);
    opacity: 0.75;
  }

  .hs-record-line-main {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hs-record-line-main strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.85rem;
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }

  .hs-record-season-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.7rem;
  }

  .hs-record-season-col {
    min-width: 0;
    padding: 0.55rem 0.55rem 0.35rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }

  .hs-record-season-col-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.35rem;
    padding-bottom: 0.35rem;
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-record-season-col-head span:last-child {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.64rem;
    font-weight: 700;
  }

  .hs-record-season-list {
    display: grid;
    margin: 0.25rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hs-record-season-list li {
    border-bottom: 1px solid var(--hs-line-soft);
  }

  .hs-record-season-list li:last-child {
    border-bottom: 0;
  }

  .hs-record-season-row {
    display: grid;
    grid-template-columns: 1.1rem minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.4rem;
    width: 100%;
    min-width: 0;
    padding: 0.42rem 0.15rem;
    border: 0;
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    touch-action: manipulation;
  }

  button.hs-record-season-row {
    cursor: pointer;
    border-radius: var(--hs-radius-sm);
  }

  button.hs-record-season-row:hover {
    background: color-mix(in oklab, var(--hs-rim) 10%, transparent);
  }

  button.hs-record-season-row:focus-visible,
  .hs-record-player:focus-visible,
  .hs-record-link:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-record-season-row[data-user='true'] {
    box-shadow: inset 2px 0 0 var(--hs-rim);
    background: color-mix(in oklab, var(--hs-rim) 10%, transparent);
  }

  .hs-record-season-rank {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    text-align: center;
  }

  .hs-record-season-id {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }

  .hs-record-season-id strong {
    overflow: hidden;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-record-season-id span {
    overflow: hidden;
    color: var(--hs-muted);
    font-size: 0.65rem;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-record-season-value {
    color: var(--hs-rim-text);
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .hs-record-player-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13.5rem), 1fr));
    gap: 0.7rem;
  }

  .hs-record-player-card {
    display: grid;
    gap: 0.4rem;
    min-width: 0;
    padding: 0.75rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 58%, var(--hs-line));
    border-radius: var(--hs-radius);
    background: linear-gradient(170deg, rgb(21 25 33 / 0.82) 0%, rgb(10 13 18 / 0.86) 100%);
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.05);
  }

  .hs-record-player-card[data-empty='true'] {
    border-top-color: var(--hs-line);
    border-style: dashed;
    background: var(--hs-surface-well);
  }

  .hs-record-player-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hs-record-player-unit {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }

  .hs-record-player-main {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-record-player {
    display: grid;
    place-items: center;
    width: 2.7rem;
    height: 2.7rem;
    flex: none;
    overflow: hidden;
    padding: 0;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: radial-gradient(circle at 50% 25%, #2a3040 0%, #12151d 85%);
    color: var(--hs-ink);
  }

  button.hs-record-player {
    cursor: pointer;
  }

  .hs-record-player-value {
    display: flex;
    align-items: baseline;
    gap: 0.25rem;
    margin: 0;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.85rem;
    font-weight: 800;
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }

  .hs-record-player-value small {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.64rem;
    font-weight: 700;
  }

  .hs-record-player-card[data-empty='true'] .hs-record-player-value {
    color: var(--hs-dim);
  }

  .hs-record-player-name {
    display: block;
    overflow: hidden;
    max-width: 100%;
    margin: 0.1rem 0 0;
    color: var(--hs-ink);
    font-size: 0.82rem;
    font-weight: 700;
    line-height: 1.2;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-record-link {
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    cursor: pointer;
  }

  .hs-record-link:hover {
    color: var(--hs-rim-text);
    text-decoration: underline;
  }

  .hs-record-player-meta {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-top: 0.18rem;
    color: var(--hs-muted);
    font-size: 0.66rem;
    line-height: 1.35;
  }

  .hs-record-player-logo {
    display: inline-grid;
    place-items: center;
    width: 1.15rem;
    height: 1.15rem;
    flex: none;
  }

  .hs-record-empty {
    margin: 0;
    color: var(--hs-dim);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  @media (max-width: 680px) {
    .hs-record-season-grid {
      grid-template-columns: 1fr;
    }

    .hs-record-wall-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 400px) {
    .hs-record-wall-grid {
      grid-template-columns: 1fr;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-record-season-row {
      transition: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-record-head {
      gap: 0.732rem 1.22rem;
    }
    .hs-record-wall-grid {
      gap: 0.854rem;
    }
    .hs-record-card {
      gap: 0.183rem;
      padding: 0.976rem 1.037rem;
    }
    .hs-record-card-top {
      gap: 0.549rem;
    }
    .hs-record-icon {
      width: 2.294rem;
      height: 2.294rem;
    }
    .hs-record-unit {
      font-size: 0.8636rem;
    }
    .hs-record-detail {
      font-size: 0.889rem;
    }
    .hs-record-columns {
      gap: 1.22rem;
    }
    .hs-record-line {
      padding: 0.732rem 0.854rem;
    }
    .hs-record-line-main {
      gap: 0.915rem;
    }
    .hs-record-line-main strong {
      font-size: 1.9795rem;
    }
    .hs-record-season-grid {
      gap: 0.854rem;
    }
    .hs-record-season-col {
      padding: 0.671rem 0.671rem 0.427rem;
    }
    .hs-record-season-col-head {
      gap: 0.427rem;
      padding-bottom: 0.427rem;
    }
    .hs-record-season-col-head span:last-child {
      font-size: 0.8128rem;
    }
    .hs-record-season-row {
      gap: 0.488rem;
      padding: 0.5124rem 0.183rem;
    }
    .hs-record-season-rank {
      font-size: 0.8636rem;
    }
    .hs-record-season-id {
      gap: 0.0976rem;
    }
    .hs-record-season-id strong {
      font-size: 0.9516rem;
    }
    .hs-record-season-id span {
      font-size: 0.8255rem;
    }
    .hs-record-season-value {
      font-size: 1.232rem;
    }
    .hs-record-player-grid {
      gap: 0.854rem;
    }
    .hs-record-player-card {
      gap: 0.488rem;
      padding: 0.915rem 0.976rem;
    }
    .hs-record-player-top {
      gap: 0.61rem;
    }
    .hs-record-player-unit {
      font-size: 0.8184rem;
    }
    .hs-record-player-main {
      gap: 0.732rem;
    }
    .hs-record-player {
      width: 3.348rem;
      height: 3.348rem;
    }
    .hs-record-player-value {
      gap: 0.305rem;
      font-size: 1.9795rem;
    }
    .hs-record-player-value small {
      font-size: 0.8128rem;
    }
    .hs-record-player-name {
      font-size: 1.0004rem;
    }
    .hs-record-player-meta {
      gap: 0.366rem;
      font-size: 0.8382rem;
    }
    .hs-record-player-logo {
      width: 1.426rem;
      height: 1.426rem;
    }
    .hs-record-empty {
      font-size: 0.9144rem;
    }
  }
</style>
