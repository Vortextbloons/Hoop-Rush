<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import type { UniversePlayerGameRecordCategory, UniverseState } from '@hoop-rush/data-contracts';
  import { Flame, Trophy, TrendingDown, TrendingUp } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseSectionPanel from './FranchiseUniverseSectionPanel.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import {
    buildUniverseRecordBookView,
    recentGameLabel,
    type RecordBookPlayerGameEntry,
    type RecordBookSeasonLeaderCategory,
    type RecordBookSeasonLeaderEntry,
  } from './universe-record-book.ts';
  import { teamColorsOf, teamIdentityOf } from './universe-presentation.js';
  import type { FranchiseUniverseTeam } from '@hoop-rush/data-contracts';

  let { run }: { run: UniverseState } = $props();

  const view = $derived(buildUniverseRecordBookView(run));
  const comeback = $derived(view.franchiseGames.biggestComeback);
  const blowout = $derived(view.franchiseGames.largestBlowout);
  const winStreak = $derived(view.franchiseStreaks.longestWinStreak);
  const lossStreak = $derived(view.franchiseStreaks.longestLossStreak);
  const mostPoints = $derived(view.franchiseGames.mostPoints);
  const fewestAllowed = $derived(view.franchiseGames.fewestPointsAllowed);
  const highestScoring = $derived(view.franchiseGames.highestScoringGame);
  const teamById = $derived(
    new Map<string, FranchiseUniverseTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  let profilePlayerId = $state<string | null>(null);
  const profilePlayer = $derived(
    profilePlayerId === null
      ? null
      : (run.players.find((player) => player.playerId === profilePlayerId) ?? null),
  );

  const categories: readonly {
    readonly key: UniversePlayerGameRecordCategory;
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
      teamId: teamId as FranchiseUniverseTeam['teamId'],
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
        variant="circle"
      />
    </Button>
  {:else}
    <span class="hs-record-player">
      <PlayerPortrait
        playerId={entry.record.playerId}
        displayName={entry.record.displayName}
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
  <strong
    class="hs-record-season-value text-[var(--hs-ink)] font-mono hs-type-body font-bold tabular-nums"
  >
    {entry.displayValue}
  </strong>
{/snippet}

<div class="hs-record-book grid min-w-0 gap-4">
  <FranchiseUniverseSectionPanel
    class="hs-glass hs-record-wall"
    aria-label="Franchise record wall"
    eyebrow="Franchise record book"
    title="Record wall"
  >
    {#snippet actions()}
      <Badge tone={view.archivedSeasons > 0 ? 'accent' : 'neutral'}>
        {view.archivedSeasons} archived {view.archivedSeasons === 1 ? 'season' : 'seasons'}
      </Badge>
    {/snippet}

    <div class="hs-record-wall-grid">
      <article class="hs-record-card" data-empty={comeback === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span
            class="hs-record-icon inline-grid place-items-center rounded-full text-[var(--hs-muted)]"
            data-tone="comeback"
          >
            <Flame size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Biggest comeback</span>
        </div>
        <strong
          class="hs-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
        >
          {comeback !== null ? `+${String(comeback.value)}` : '—'}
        </strong>
        <span class="hs-record-unit text-[var(--hs-muted)] hs-type-label font-bold uppercase"
          >deficit overcome</span
        >
        <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
          {#if comeback !== null}
            {recentGameLabel(comeback.game, comeback.seasonKey)}
          {:else}
            No comeback data yet — new games track the largest deficit overcome.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={blowout === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span
            class="hs-record-icon inline-grid place-items-center rounded-full text-[var(--hs-muted)]"
            data-tone="blowout"
          >
            <TrendingUp size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Largest blowout</span>
        </div>
        <strong
          class="hs-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
        >
          {blowout !== null ? `+${String(blowout.value)}` : '—'}
        </strong>
        <span class="hs-record-unit text-[var(--hs-muted)] hs-type-label font-bold uppercase"
          >point margin</span
        >
        <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
          {#if blowout !== null}
            {recentGameLabel(blowout.game, blowout.seasonKey)}
          {:else}
            Win a game to set the franchise blowout mark.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={winStreak === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span
            class="hs-record-icon inline-grid place-items-center rounded-full text-[var(--hs-muted)]"
            data-tone="streak"
          >
            <Trophy size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Longest win streak</span>
        </div>
        <strong
          class="hs-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
        >
          {winStreak !== null ? `${String(winStreak.value)}W` : '—'}
        </strong>
        <span class="hs-record-unit text-[var(--hs-muted)] hs-type-label font-bold uppercase"
          >consecutive wins</span
        >
        <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
          {#if winStreak !== null}
            {winStreak.seasonKey} · {winStreak.value === 1 ? '1 straight win' : 'unbeaten run'}
          {:else}
            No wins recorded yet this run.
          {/if}
        </p>
      </article>

      <article class="hs-record-card" data-empty={lossStreak === null ? 'true' : undefined}>
        <div class="hs-record-card-top">
          <span
            class="hs-record-icon inline-grid place-items-center rounded-full text-[var(--hs-muted)]"
            data-tone="skid"
          >
            <TrendingDown size={16} aria-hidden="true" />
          </span>
          <span class="hs-kicker">Longest losing skid</span>
        </div>
        <strong
          class="hs-record-value text-[var(--hs-ink)] font-display font-extrabold tabular-nums"
        >
          {lossStreak !== null ? `${String(lossStreak.value)}L` : '—'}
        </strong>
        <span class="hs-record-unit text-[var(--hs-muted)] hs-type-label font-bold uppercase"
          >consecutive losses</span
        >
        <p class="hs-record-detail text-[var(--hs-muted)] hs-type-ui">
          {#if lossStreak !== null}
            {lossStreak.seasonKey} · {lossStreak.value === 1 ? '1 straight loss' : 'rough patch'}
          {:else}
            No losing skids recorded yet.
          {/if}
        </p>
      </article>
    </div>
  </FranchiseUniverseSectionPanel>

  <div class="hs-record-columns">
    <FranchiseUniverseSectionPanel
      class="hs-glass grid content-start gap-3"
      aria-label="Team game records"
      eyebrow="Team single-game marks"
      title="Scoreboard records"
    >
      <div class="grid gap-2.5">
        <article class="hs-record-line" data-empty={mostPoints === null ? 'true' : undefined}>
          <div
            class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label"
          >
            <span class="hs-kicker">Most points</span>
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
          <div
            class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label"
          >
            <span class="hs-kicker">Fewest points allowed</span>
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
          <div
            class="hs-record-line-main flex flex-wrap items-baseline justify-between text-[var(--hs-muted)] hs-type-label"
          >
            <span class="hs-kicker">Highest-scoring game</span>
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

    <FranchiseUniverseSectionPanel
      class="hs-glass grid content-start gap-3"
      aria-label="All-time season leaders"
      eyebrow="All-time single-season leaders"
      title="Season leaderboards"
    >
      {#snippet actions()}
        <Badge tone="neutral">Top 5 each</Badge>
      {/snippet}

      <div class="hs-record-season-grid">
        {#each seasonColumns as column (column.key)}
          {@const rows = view.seasonLeaders[column.key].slice(0, 5)}
          <div class="hs-record-season-col">
            <div
              class="hs-record-season-col-head flex items-baseline justify-between text-[var(--hs-muted)] hs-type-label"
            >
              <span class="hs-kicker">{column.label}</span>
              <span>{column.unit}</span>
            </div>
            {#if rows.length === 0}
              <p class="m-0 text-[var(--hs-muted)] hs-type-label">
                No season averages recorded yet.
              </p>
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
                      <div
                        class="hs-record-season-row"
                        data-user={entry.teamId === run.userTeamId ? 'true' : undefined}
                      >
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
  </div>

  <FranchiseUniverseSectionPanel
    class="hs-glass grid content-start gap-3"
    aria-label="Franchise single-game player highs"
    eyebrow="Franchise single-game highs"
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
            <span class="hs-kicker">{category.label}</span>
            <strong
              class="hs-record-player-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums"
              >—</strong
            >
            <p class="m-0 text-[var(--hs-muted)] hs-type-label">No recorded box scores yet.</p>
          </article>
        {:else}
          <article class="hs-record-player-card">
            <div
              class="hs-record-player-top flex items-center justify-between text-[var(--hs-muted)] hs-type-label"
            >
              <span class="hs-kicker">{category.label}</span>
              <span class="hs-record-player-unit text-[var(--hs-dim)] font-mono"
                >{category.short}</span
              >
            </div>
            <div class="hs-record-player-main">
              {@render profileTrigger(entry)}
              <div class="min-w-0">
                <strong
                  class="hs-record-player-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums"
                >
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
  </FranchiseUniverseSectionPanel>
</div>

<FranchiseUniversePlayerProfileDialog
  {run}
  player={profilePlayer}
  onClose={() => (profilePlayerId = null)}
/>

<style>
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
    color: #86efac;
  }
  .hs-record-icon[data-tone='skid'] {
    background: rgb(239 77 77 / 0.14);
    color: #fca5a5;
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
