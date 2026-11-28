<script lang="ts">
  import {
    CAP_RUSH_CONFERENCE_NAMES,
    CAP_RUSH_GAME_COUNT,
    POSITIONS,
    capRushConferenceStandingsEntries,
    franchiseAbbreviation,
    type CapRushDraftState,
    type CapRushPlayerSeasonLine,
    type CapRushStoredGame,
    type HavocParticipantLine,
    type HavocTeamResult,
  } from '@hoop-rush/data-contracts';
  import type { CapRushSeasonView } from '@hoop-rush/application/cap-rush';
  import { capRushPlayerSeasonLines } from '@hoop-rush/engine';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import PlayerStatsTable from '#lib/components/PlayerStatsTable.svelte';
  import type { PlayerStatColumn, PlayerStatsTotals } from '#lib/components/player-stats-table.js';
  import ScheduleGrid from '#lib/components/screens/ScheduleGrid.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { ScheduleCell } from '#lib/components/ui/types.js';
  import {
    formatAverage,
    formatMillions,
    formatShootingPercentage,
    recordLabel,
    trueShootingPct,
    usagePct,
    usagePossessions,
  } from '#lib/format.js';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { initialsOf, variantLabel } from './cap-rush-presentation.ts';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import Button from '#lib/components/ui/Button.svelte';

  let {
    draft,
    season,
    storedGames = [],
    art = null,
  }: {
    draft: CapRushDraftState;
    season: CapRushSeasonView;
    storedGames?: readonly CapRushStoredGame[];
    art?: CapRushArt | null;
  } = $props();

  let selectedGameNumber = $state<number | null>(null);

  const locked = $derived(draft.locked);
  const playoffStandings = $derived(draft.postseason?.standings ?? null);
  const userPlayoffEntry = $derived.by(() => {
    const standings = playoffStandings;
    const teamId = locked?.human.teamId;
    if (standings === null || teamId === undefined) return null;
    const entries = capRushConferenceStandingsEntries(standings);
    return entries.find((entry) => entry.teamId === teamId) ?? null;
  });
  const userConference = $derived(userPlayoffEntry?.conference ?? null);
  const userPlayoffSeed = $derived(
    userPlayoffEntry !== null && userPlayoffEntry.qualified ? userPlayoffEntry.seed : null,
  );
  const played = $derived(season.games.length);
  const latest = $derived(season.games.at(-1) ?? null);
  const remaining = $derived(Math.max(0, CAP_RUSH_GAME_COUNT - played));
  const hasBoxScores = $derived(storedGames.length > 0);
  const boxScoresComplete = $derived(played > 0 && storedGames.length === played);
  const gamesByNumber = $derived(new Map(storedGames.map((game) => [game.gameNumber, game])));
  const summaryByNumber = $derived(new Map(season.games.map((game) => [game.gameNumber, game])));
  const opponentTeams = $derived(
    new Map((locked?.opponents ?? []).map((entry) => [entry.opponentId, entry.team])),
  );
  const latestOpponent = $derived(
    latest === null ? null : (opponentTeams.get(latest.opponentId) ?? null),
  );
  const latestIdentity = $derived(
    latestOpponent === null || art === null ? null : art.teamFor(latestOpponent.teamId),
  );
  const picksBySlot = $derived(new Map(draft.picks.map((pick) => [pick.slot, pick])));
  const slotLines = $derived(
    locked === null
      ? []
      : capRushPlayerSeasonLines({ locked, games: storedGames })
          .slice()
          .sort((left, right) => POSITIONS.indexOf(left.slot) - POSITIONS.indexOf(right.slot)),
  );
  const teamUsagePossessions = $derived(
    usagePossessions(
      totalOf(slotLines, 'fieldGoalsAttempted'),
      totalOf(slotLines, 'freeThrowsAttempted'),
      totalOf(slotLines, 'turnovers'),
    ),
  );
  const seasonColumns: readonly PlayerStatColumn<CapRushPlayerSeasonLine>[] = [
    { key: 'points', label: 'Pts', value: (line) => formatAverage(line.points, line.gamesPlayed) },
    {
      key: 'rebounds',
      label: 'Reb',
      value: (line) => formatAverage(line.rebounds, line.gamesPlayed),
    },
    {
      key: 'assists',
      label: 'Ast',
      value: (line) => formatAverage(line.assists, line.gamesPlayed),
    },
    { key: 'steals', label: 'Stl', value: (line) => formatAverage(line.steals, line.gamesPlayed) },
    { key: 'blocks', label: 'Blk', value: (line) => formatAverage(line.blocks, line.gamesPlayed) },
    {
      key: 'turnovers',
      label: 'TO',
      value: (line) => formatAverage(line.turnovers, line.gamesPlayed),
    },
    {
      key: 'fieldGoalPct',
      label: 'FG%',
      value: (line) => formatShootingPercentage(line.fieldGoalsMade, line.fieldGoalsAttempted),
    },
    {
      key: 'freeThrowPct',
      label: 'FT%',
      value: (line) => formatShootingPercentage(line.freeThrowsMade, line.freeThrowsAttempted),
    },
    {
      key: 'threePct',
      label: '3P%',
      value: (line) => formatShootingPercentage(line.threesMade, line.threesAttempted),
    },
    {
      key: 'trueShooting',
      label: 'TS%',
      value: (line) =>
        trueShootingPct(line.points, line.fieldGoalsAttempted, line.freeThrowsAttempted),
    },
    {
      key: 'usage',
      label: 'USG%',
      value: (line) =>
        usagePct(
          usagePossessions(line.fieldGoalsAttempted, line.freeThrowsAttempted, line.turnovers),
          teamUsagePossessions,
        ),
    },
  ];
  const seasonTotals = $derived.by((): PlayerStatsTotals<CapRushPlayerSeasonLine> => ({
    label: 'Season totals',
    value: (column) => {
      switch (column.key) {
        case 'points':
          return totalOf(slotLines, 'points');
        case 'rebounds':
          return totalOf(slotLines, 'rebounds');
        case 'assists':
          return totalOf(slotLines, 'assists');
        case 'steals':
          return totalOf(slotLines, 'steals');
        case 'blocks':
          return totalOf(slotLines, 'blocks');
        case 'turnovers':
          return totalOf(slotLines, 'turnovers');
        case 'fieldGoalPct':
          return formatShootingPercentage(
            totalOf(slotLines, 'fieldGoalsMade'),
            totalOf(slotLines, 'fieldGoalsAttempted'),
          );
        case 'freeThrowPct':
          return formatShootingPercentage(
            totalOf(slotLines, 'freeThrowsMade'),
            totalOf(slotLines, 'freeThrowsAttempted'),
          );
        case 'threePct':
          return formatShootingPercentage(
            totalOf(slotLines, 'threesMade'),
            totalOf(slotLines, 'threesAttempted'),
          );
        case 'trueShooting':
          return trueShootingPct(
            totalOf(slotLines, 'points'),
            totalOf(slotLines, 'fieldGoalsAttempted'),
            totalOf(slotLines, 'freeThrowsAttempted'),
          );
        case 'usage':
          return usagePct(teamUsagePossessions, teamUsagePossessions);
        default:
          return '—';
      }
    },
  }));
  const selectedGame = $derived(
    selectedGameNumber === null ? null : (gamesByNumber.get(selectedGameNumber) ?? null),
  );
  const selectedSummary = $derived(
    selectedGameNumber === null ? null : (summaryByNumber.get(selectedGameNumber) ?? null),
  );
  const humanTeam = $derived(
    selectedGame === null
      ? null
      : selectedGame.summary.humanHome
        ? selectedGame.result.home
        : selectedGame.result.away,
  );
  const opponentTeam = $derived(
    selectedGame === null
      ? null
      : selectedGame.summary.humanHome
        ? selectedGame.result.away
        : selectedGame.result.home,
  );

  const cells = $derived(
    Array.from({ length: CAP_RUSH_GAME_COUNT }, (_, index) => {
      const gameNumber = index + 1;
      const summary = summaryByNumber.get(gameNumber) ?? null;
      const schedule = locked?.schedule[gameNumber - 1] ?? null;
      const opponentId = summary?.opponentId ?? schedule?.opponentId ?? null;
      const team = opponentId === null ? null : (opponentTeams.get(opponentId) ?? null);
      const identity = team === null || art === null ? null : art.teamFor(team.teamId);
      return {
        gameNumber,
        summary,
        stored: gamesByNumber.has(gameNumber),
        opponentLabel:
          identity?.abbreviation ??
          (team === null ? (opponentId ?? '—') : franchiseAbbreviation(team.teamId)),
        opponentName: team?.displayName ?? opponentId ?? 'Unknown opponent',
        humanHome: summary?.humanHome ?? schedule?.humanHome ?? false,
      };
    }),
  );
  const scheduleCells = $derived(
    cells.map((cell): ScheduleCell => {
      const summary = cell.summary;
      const resultText =
        summary === null
          ? 'not played'
          : `${summary.won ? 'win' : 'loss'} ${summary.humanPoints} to ${summary.opponentPoints}`;
      return {
        key: String(cell.gameNumber),
        label: `${cell.gameNumber} ${cell.opponentLabel}`,
        sublabel:
          summary === null
            ? cell.humanHome
              ? 'vs'
              : '@'
            : `${summary.won ? 'W' : 'L'} ${summary.humanPoints}–${summary.opponentPoints}`,
        state: summary === null ? 'upcoming' : summary.won ? 'win' : 'loss',
        selectable: cell.stored,
        selected: cell.stored && selectedGameNumber === cell.gameNumber,
        ariaLabel: `Game ${cell.gameNumber} vs ${cell.opponentName}, ${resultText}`,
        title:
          summary === null
            ? `Game ${cell.gameNumber} vs ${cell.opponentLabel} · not played`
            : `Game ${cell.gameNumber} vs ${cell.opponentLabel} · ${summary.won ? 'W' : 'L'} ${summary.humanPoints}–${summary.opponentPoints}`,
      };
    }),
  );

  function participantKindLabel(kind: HavocParticipantLine['kind']): string {
    return kind === 'starter' ? 'Starter' : kind === 'replacement' ? 'Replacement' : 'Clone';
  }

  function boxColumns(teamUsage: number): readonly PlayerStatColumn<HavocParticipantLine>[] {
    return [
      { key: 'minutes', label: 'Min', value: (line) => line.minutes },
      { key: 'points', label: 'Pts', value: (line) => line.points, cellClass: 'font-bold' },
      { key: 'rebounds', label: 'Reb', value: (line) => line.rebounds.total },
      { key: 'assists', label: 'Ast', value: (line) => line.assists },
      { key: 'steals', label: 'Stl', value: (line) => line.steals },
      { key: 'blocks', label: 'Blk', value: (line) => line.blocks },
      { key: 'turnovers', label: 'TO', value: (line) => line.turnovers },
      { key: 'fouls', label: 'PF', value: (line) => line.fouls },
      {
        key: 'trueShooting',
        label: 'TS%',
        value: (line) =>
          trueShootingPct(line.points, line.fieldGoals.attempted, line.freeThrows.attempted),
      },
      {
        key: 'usage',
        label: 'USG%',
        value: (line) =>
          usagePct(
            usagePossessions(line.fieldGoals.attempted, line.freeThrows.attempted, line.turnovers),
            teamUsage,
          ),
      },
    ];
  }

  function teamIdentityOf(team: HavocTeamResult) {
    return art === null ? null : art.teamFor(team.teamId);
  }

  function totalOf(
    lines: readonly CapRushPlayerSeasonLine[],
    field:
      | 'points'
      | 'rebounds'
      | 'assists'
      | 'steals'
      | 'blocks'
      | 'turnovers'
      | 'fieldGoalsMade'
      | 'fieldGoalsAttempted'
      | 'freeThrowsMade'
      | 'freeThrowsAttempted'
      | 'threesMade'
      | 'threesAttempted',
  ): number {
    return lines.reduce((total, line) => total + line[field], 0);
  }

  function selectGame(key: string): void {
    const gameNumber = Number(key);
    if (!gamesByNumber.has(gameNumber)) return;
    selectedGameNumber = selectedGameNumber === gameNumber ? null : gameNumber;
  }
</script>

<div class="flex flex-col gap-3">
  <Panel as="section" padding="md" aria-label="Season progress">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="min-w-0">
        <p class="ui-label">
          {variantLabel(draft.variant)} ·
          {season.completedAt === null ? 'Season in progress' : 'Season complete'}
        </p>
        <h2
          class="font-display mt-2 text-5xl leading-none font-extrabold tracking-tight tabular-nums sm:text-6xl"
        >
          {recordLabel(season.aggregate.wins, season.aggregate.losses)}
        </h2>
        <p class="ui-micro mt-2 text-muted-foreground">
          {played} of {CAP_RUSH_GAME_COUNT} games played
        </p>
      </div>
      <StatGrid
        columns={userPlayoffSeed !== null ? 4 : 3}
        mobile={userPlayoffSeed !== null ? 2 : 3}
        gap="md"
      >
        <StatTile label="Points for" size="md" surface="tile" value={season.aggregate.pointsFor} />
        <StatTile
          label="Points against"
          size="md"
          surface="tile"
          value={season.aggregate.pointsAgainst}
        />
        <StatTile label="Remaining" size="md" surface="tile" value={remaining} />
        {#if userPlayoffSeed !== null}
          <StatTile label="Playoff seed" size="md" surface="tile" tone="accent">
            {userConference === null
              ? `#${userPlayoffSeed}`
              : `${CAP_RUSH_CONFERENCE_NAMES[userConference].split(' ')[0]} #${userPlayoffSeed}`}
          </StatTile>
        {/if}
      </StatGrid>
    </div>

    {#if latest !== null}
      <Panel padding="sm" class="mt-5 border-line-strong">
        <p class="ui-micro font-bold">Latest ? Game {latest.gameNumber}</p>
        <GameScoreboard
          teams={[
            { key: 'you', label: 'Your five', score: latest.humanPoints, winner: latest.won },
            {
              key: 'opponent',
              label: opponentTeams.get(latest.opponentId)?.displayName ?? latest.opponentId,
              score: latest.opponentPoints,
              winner: !latest.won,
            },
          ]}
          label={`Game ${latest.gameNumber} score`}
          class="mt-2"
        >
          {#snippet team(entry)}
            <div class="ui-scoreboard-team" data-align="center" data-winner={entry.winner === true}>
              {#if entry.key === 'opponent' && latestIdentity !== null && art !== null}
                <TeamLogo
                  manifest={art.manifest}
                  franchiseId={latestIdentity.franchiseId}
                  teamExternalId={latestIdentity.teamExternalId}
                  className="mx-auto mb-1 h-9 w-9"
                  eager
                />
              {/if}
              <span class="ui-scoreboard-label">{entry.label}</span>
              {#key entry.score}<strong class="ui-scoreboard-score">{entry.score}</strong>{/key}
            </div>
          {/snippet}
        </GameScoreboard>
      </Panel>
    {/if}
    {#if season.completedAt !== null}
      <p class="mt-2 text-xs font-semibold text-positive">
        Season complete · {new Date(season.completedAt).toLocaleDateString()}
      </p>
    {/if}
  </Panel>

  <Panel as="section" padding="md" aria-label="Schedule results">
    <SectionHeading title="Schedule · 82 games" level={3} size="sm">
      {#snippet actions()}
        <p class="ui-micro">
          {hasBoxScores ? 'Select a stored game for its box score' : 'Results only'}
        </p>
      {/snippet}
    </SectionHeading>

    <ScheduleGrid
      class="mt-3"
      cells={scheduleCells}
      columns={8}
      label="Game results"
      onselect={selectGame}
    />
  </Panel>

  {#if selectedSummary !== null}
    <Panel as="section" padding="md" aria-label={`Game ${selectedSummary.gameNumber} box score`}>
      <div class="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p class="ui-label" data-tone="muted">
            Game {selectedSummary.gameNumber} · {selectedSummary.humanHome ? 'Home' : 'Away'}
            {#if selectedSummary.overtimePeriods > 0}
              · {selectedSummary.overtimePeriods} OT
            {/if}
          </p>
          <GameScoreboard
            teams={[
              {
                key: 'you',
                label: 'Your five',
                score: selectedSummary.humanPoints,
                winner: selectedSummary.won,
              },
              {
                key: 'opponent',
                label:
                  opponentTeams.get(selectedSummary.opponentId)?.displayName ??
                  selectedSummary.opponentId,
                score: selectedSummary.opponentPoints,
                winner: !selectedSummary.won,
              },
            ]}
            label={`Game ${selectedSummary.gameNumber} score`}
            class="mt-2"
          />
        </div>
        <Button
          size="sm"
          class="text-muted-foreground hover:text-foreground"
          onclick={() => (selectedGameNumber = null)}>Close box score</Button
        >
      </div>

      {#if humanTeam === null || opponentTeam === null}
        <p class="mt-3 text-xs text-muted-foreground">
          The full box score for this game is not available on this device.
        </p>
      {:else}
        <div class="mt-3 grid gap-3 lg:grid-cols-2">
          {#each [humanTeam, opponentTeam] as team (team.teamId)}
            {@const identity = teamIdentityOf(team)}
            {@const teamUsage = team.participants.reduce(
              (total, line) =>
                total +
                usagePossessions(
                  line.fieldGoals.attempted,
                  line.freeThrows.attempted,
                  line.turnovers,
                ),
              0,
            )}
            <div class="min-w-0 rounded-xl bg-surface-1 p-3">
              <div class="flex items-center gap-2">
                {#if identity !== null && art !== null}
                  <TeamLogo
                    manifest={art.manifest}
                    franchiseId={identity.franchiseId}
                    teamExternalId={identity.teamExternalId}
                    className="h-5 w-5"
                  />
                {/if}
                <p class="min-w-0 truncate text-sm font-bold">{team.displayName}</p>
                <span class="ml-auto font-mono text-sm font-extrabold tabular-nums"
                  >{team.points}</span
                >
              </div>
              <div class="mt-2 overflow-x-auto">
                <PlayerStatsTable
                  columns={boxColumns(teamUsage)}
                  rows={team.participants}
                  rowKey={(line) => line.instanceId}
                  caption={`Box score for ${team.displayName}`}
                  tableClass="text-[11px]"
                  statCellClass="font-mono"
                >
                  {#snippet identity(line)}
                    <span class="min-w-0">
                      <span class="block max-w-40 truncate font-semibold">{line.displayName}</span>
                      <span class="font-mono text-[9px] font-normal text-muted-foreground">
                        {line.slot} · {participantKindLabel(line.kind)}
                      </span>
                    </span>
                  {/snippet}
                </PlayerStatsTable>
              </div>
            </div>
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}

  <PlayerStatsSection
    title="Season averages"
    ariaLabel="Season player totals and averages"
    description={hasBoxScores && !boxScoresComplete
      ? `Only the ${storedGames.length} box scores accepted in this session are loaded, so the totals below cover those games rather than the full ${played}-game season.`
      : null}
    rows={hasBoxScores ? slotLines : null}
    columns={seasonColumns}
    rowKey={(line) => line.slot}
    totalsRow={seasonTotals}
    playerLabel="Slot"
    caption="Cap Rush season totals and averages for the five signed slots"
    tableClass="text-[11px]"
    statCellClass="font-mono"
    stickyIdentity
  >
    {#snippet actions()}
      <p class="ui-micro">
        {#if boxScoresComplete}
          {storedGames.length} stored {storedGames.length === 1 ? 'game' : 'games'}
        {:else if hasBoxScores}
          {storedGames.length} of {played} box scores
        {:else}
          No stored box scores
        {/if}
      </p>
    {/snippet}
    {#snippet identity(line)}
      {@const pick = picksBySlot.get(line.slot) ?? null}
      {@const face = art !== null && pick !== null ? art.faceFor(pick.card.source) : null}
      <span class="flex min-w-0 items-center gap-2">
        <span class="shrink-0 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] font-bold"
          >{line.slot}</span
        >
        {#if art !== null}
          {#if face !== null}
            <PlayerFace
              player={face}
              manifest={art.manifest}
              size="sm"
              fallbackInitials={initialsOf(line.displayName)}
            />
          {:else}
            <span
              class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
              aria-hidden="true">{initialsOf(line.displayName)}</span
            >
          {/if}
        {/if}
        <span class="min-w-0">
          <span class="block truncate text-xs font-bold">{line.displayName}</span>
          <span class="font-mono text-[9px] text-muted-foreground uppercase">
            {formatMillions(line.salaryDollars)}
          </span>
        </span>
      </span>
    {/snippet}
    {#snippet empty()}
      <p class="text-xs leading-relaxed text-muted-foreground">
        Season player totals need the stored box scores from this run. They appear as games are
        played and accepted in this session.
      </p>
    {/snippet}
  </PlayerStatsSection>
</div>
