<script lang="ts">
  import {
    buildFullCourtGameReport,
    fullCourtGameMomentsFromResult,
    unitNameForPlayerIds,
    type FullCourtCatalogIndex,
    type FullCourtGameHealthOutcome,
    type FullCourtGameResult,
  } from '@hoop-rush/engine';
  import type { FullCourtDraftState } from '@hoop-rush/data-contracts';
  import GamecastFeed, { type BroadcastFeedRow } from '#lib/gamecast/GamecastFeed.svelte';
  import GamecastLiveLayout from '#lib/gamecast/GamecastLiveLayout.svelte';
  import GamecastLivePanels, {
    type GamecastLivePanelRow,
    type GamecastLivePanelSide,
  } from '#lib/gamecast/GamecastLivePanels.svelte';
  import GamecastPlaybackControls from '#lib/gamecast/GamecastPlaybackControls.svelte';
  import {
    gamecastBoxScoreColumns,
    gamecastBoxScoreLineTotals,
    gamecastBoxScoreTotals,
  } from '#lib/gamecast/gamecast-box-score.js';
  import { gamecastPeriodLabel } from '#lib/gamecast/gamecast-broadcast-view.js';
  import { GamecastPlaybackLifecycle } from '#lib/gamecast/gamecast-playback-lifecycle.svelte.js';
  import { ArrowUpRight } from '@lucide/svelte';
  import { onMount } from 'svelte';
  import GameScoreboard from '#lib/components/GameScoreboard.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import PlayerStatsSection from '#lib/components/basketball/PlayerStatsSection.svelte';
  import type { PlayerStatColumn, PlayerStatsTotals } from '#lib/components/player-stats-table.js';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { formatClock } from '#lib/format.js';
  import FullCourtGameMomentsStrip from './FullCourtGameMomentsStrip.svelte';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import FullCourtPlayerScoutSheet from './FullCourtPlayerScoutSheet.svelte';
  import { fullCourtGameProfileStats } from './full-court-scout-profile.ts';
  import type { FullCourtArt } from './full-court-art.ts';
  import {
    fullCourtBestLineup,
    fullCourtGamecastFrames,
    fullCourtLiveBoxFold,
    fullCourtPossessionCursor,
    fullCourtRotationSummary,
    type FullCourtLiveLine,
  } from './full-court-gamecast.ts';

  let {
    game,
    userTeamId,
    label,
    note = null,
    art = null,
    draft = null,
    index = null,
    onclose,
  }: {
    game: Extract<FullCourtGameHealthOutcome, { kind: 'played' }>;
    userTeamId: string;
    label: string;
    note?: string | null;
    art?: FullCourtArt | null;
    draft?: FullCourtDraftState | null;
    index?: FullCourtCatalogIndex | null;
    onclose: () => void;
  } = $props();

  let scoutPlayerId = $state<string | null>(null);
  let boxOpen = $state(false);
  const canOpenProfile = $derived(index !== null);
  const scoutStats = $derived.by(() => {
    if (scoutPlayerId === null) return null;
    for (const team of [game.result.home, game.result.away]) {
      const line = team.players.find((player) => player.playerId === scoutPlayerId);
      if (line !== undefined) return fullCourtGameProfileStats(line);
    }
    return null;
  });

  function injuryExitLabel(injury: { inGame?: boolean; period?: number }): string {
    if (injury.inGame !== true || injury.period === undefined) return '';
    const period =
      injury.period >= 4 ? `OT${String(injury.period - 3)}` : `Q${String(injury.period + 1)}`;
    return ` left in ${period} and`;
  }

  type PlayerLine = FullCourtGameResult['home']['players'][number];
  type LineupReportRow = NonNullable<typeof lineupReport>['lineupRows'][number];
  const columns: PlayerStatColumn<PlayerLine>[] = [
    { key: 'minutes', label: 'MIN', value: (player) => player.minutes.toFixed(1) },
    ...(gamecastBoxScoreColumns([
      'points',
      'rebounds',
      'assists',
      'steals',
      'blocks',
      'turnovers',
      'fouls',
      'fieldGoals',
      'threes',
      'freeThrows',
      'fieldGoalPct',
      'trueShootingPct',
    ]) as PlayerStatColumn<PlayerLine>[]),
    {
      key: 'energy',
      label: 'ENERGY',
      value: (player) => `${String(Math.round(player.energyRemaining * 100))}%`,
    },
  ];

  function totalsForTeam(team: FullCourtGameResult['home']): PlayerStatsTotals<PlayerLine> {
    const lineTotals = gamecastBoxScoreLineTotals(team.players);
    const totals = gamecastBoxScoreTotals({
      ...lineTotals,
      points: team.box.points,
    }) as PlayerStatsTotals<PlayerLine>;
    return {
      label: 'Team',
      value: (column) =>
        column.key === 'minutes' ? lineTotals.minutes.toFixed(1) : totals.value(column),
    };
  }
  const lineupColumns: PlayerStatColumn<LineupReportRow>[] = [
    { key: 'min', label: 'MIN', value: (lineup) => lineup.minutes.toFixed(1) },
    { key: 'poss', label: 'POSS', value: (lineup) => lineup.pacePossessions },
    {
      key: 'net',
      label: 'NET RTG',
      value: (lineup) =>
        `${lineup.netRatingPer100?.toFixed(1) ?? '—'}${lineup.sampleMet ? '' : ' *'}`,
    },
  ];

  const homeIsUser = $derived(game.result.home.teamId === userTeamId);
  const userSide = $derived(homeIsUser ? 'home' : 'away');
  const userSideIndex = $derived(homeIsUser ? 0 : 1);
  const teams = $derived([
    game.result[userSide],
    game.result[homeIsUser ? 'away' : 'home'],
  ] as const);
  const frames = $derived(
    game.tape === null ? [] : fullCourtGamecastFrames(game.result, game.tape),
  );
  const totalFrames = $derived(Math.max(1, frames.length - 1));

  // The shared 100ms tick reveals 4% of the tape per step, so the whole game
  // plays in about two and a half seconds. The component owns the cursor; the
  // lifecycle owns cadence and controls.
  let cursor = $state(0);
  const playback = new GamecastPlaybackLifecycle(() => ({
    total: frames.length,
    maxCursor: Math.max(0, frames.length - 1),
    cursor,
    seek: (next) => {
      cursor = next;
    },
  }));
  const paused = $derived(playback.paused);
  const speed = playback.speed;

  // Reading a profile should not advance the tape underneath the dialog. Hold
  // the play state the reader had and give it back when the sheet closes.
  let resumePlayback = $state<boolean | null>(null);
  $effect(() => {
    if (scoutPlayerId !== null) {
      if (resumePlayback === null) {
        resumePlayback = !playback.paused;
        playback.pause();
      }
      return;
    }
    if (resumePlayback === true) playback.resume();
    resumePlayback = null;
  });

  const fold = $derived(fullCourtLiveBoxFold(game));
  const liveBox = $derived(fold.linesAt(cursor));
  const frame = $derived(frames[cursor]);
  const finished = $derived(playback.finished);
  const progress = $derived(playback.progress);

  const userBox = $derived(homeIsUser ? liveBox.home : liveBox.away);
  const opponentBox = $derived(homeIsUser ? liveBox.away : liveBox.home);
  const userScore = $derived(
    finished
      ? game.result[userSide].box.points
      : userSideIndex === 0
        ? (frame?.homeScore ?? 0)
        : (frame?.awayScore ?? 0),
  );
  const opponentScore = $derived(
    finished
      ? game.result[homeIsUser ? 'away' : 'home'].box.points
      : userSideIndex === 0
        ? (frame?.awayScore ?? 0)
        : (frame?.homeScore ?? 0),
  );
  const leader = $derived(
    userScore === opponentScore ? null : userScore > opponentScore ? 'local' : 'opponent',
  );
  const possession = $derived(
    frame?.kind !== 'trip' || frame.side === null
      ? null
      : frame.side === userSideIndex
        ? 'Your ball'
        : 'Opponent ball',
  );

  /**
   * The shared panel's rows. The sub-line reads like Cap Rush's `PG · starter`
   * so both broadcasts scan the same way, including Full Court's longer bench.
   */
  interface FullCourtPanelRow extends GamecastLivePanelRow {
    readonly playerId: string;
  }
  const onCourt = $derived({
    home: frame?.homeUnit ?? [],
    away: frame?.awayUnit ?? [],
  });
  const positionByPlayerId = $derived.by(() => {
    const positions = new Map<string, string>();
    if (draft !== null) {
      for (const pick of draft.picks) {
        const player = pick.player;
        if (player.positions.length > 0) {
          positions.set(player.playerId, player.positions.join('/'));
        }
      }
    }
    if (index !== null) {
      for (const [playerId, versions] of index.byPlayerId) {
        if (positions.has(playerId)) continue;
        const playerPositions = versions[0]?.positions ?? [];
        if (playerPositions.length > 0) positions.set(playerId, playerPositions.join('/'));
      }
    }
    return positions;
  });
  function rowDetail(
    line: FullCourtLiveLine,
    team: FullCourtGameResult['home'],
    onCourtIds: readonly string[],
  ): string {
    const unitName = onCourtIds.includes(line.playerId) ? unitNameFor(team, onCourtIds) : null;
    const role = unitName ?? (line.startedGame ? 'Starter' : 'Bench');
    const position = positionByPlayerId.get(line.playerId);
    return position === undefined ? role : `${position} · ${role}`;
  }
  const sides = $derived.by((): GamecastLivePanelSide<FullCourtPanelRow>[] => {
    const build = (
      team: FullCourtGameResult['home'],
      teamSide: 'home' | 'away',
      panelSide: 'home' | 'away',
      box: readonly FullCourtLiveLine[],
      label: string,
      score: number,
    ): GamecastLivePanelSide<FullCourtPanelRow> => ({
      side: panelSide,
      label,
      score,
      rows: box.map((line) => ({
        key: line.playerId,
        playerId: line.playerId,
        displayName: line.displayName,
        points: line.points,
        rebounds: line.rebounds,
        assists: line.assists,
        turnovers: line.turnovers,
        fieldGoalsMade: line.fieldGoalsMade,
        fieldGoalsAttempted: line.fieldGoalsAttempted,
        freeThrowsMade: line.freeThrowsMade,
        freeThrowsAttempted: line.freeThrowsAttempted,
        detail: rowDetail(line, team, onCourt[teamSide]),
      })),
    });
    const select = canOpenProfile
      ? (row: FullCourtPanelRow) => {
          scoutPlayerId = row.playerId;
        }
      : null;
    return [
      { ...build(userTeam, userSide, 'home', userBox, 'You', userScore), onselect: select },
      {
        ...build(
          game.result[homeIsUser ? 'away' : 'home'],
          homeIsUser ? 'away' : 'home',
          'away',
          opponentBox,
          'Opponent',
          opponentScore,
        ),
        onselect: select,
      },
    ];
  });

  const FEED_TAIL = 16;
  const feed = $derived.by((): BroadcastFeedRow[] => {
    const rows: BroadcastFeedRow[] = [];
    for (let position = cursor; position > 0 && rows.length < FEED_TAIL; position -= 1) {
      const item = frames[position];
      const previous = frames[position - 1];
      if (!item || !previous || item.caption === null || item.side === null) continue;
      const local = item.side === userSideIndex;
      rows.push({
        key: position,
        period: item.period + 1,
        clockSeconds: item.clockSeconds,
        side: local ? 'local' : 'opponent',
        team: local ? 'You' : 'Opp',
        tag:
          item.kind === 'substitution'
            ? 'SUB'
            : item.kind === 'technical'
              ? 'TECH'
              : item.side === 0
                ? item.homeScore > previous.homeScore
                  ? 'PTS'
                  : 'PLAY'
                : item.awayScore > previous.awayScore
                  ? 'PTS'
                  : 'PLAY',
        summary: item.caption,
        points:
          item.side === 0
            ? item.homeScore - previous.homeScore
            : item.awayScore - previous.awayScore,
      });
    }
    return rows;
  });

  const lineupReport = $derived.by(() => {
    if (!finished || game.tape === null) return null;
    try {
      const result = buildFullCourtGameReport({
        kind: 'played',
        gameId: game.result.seed,
        userSide,
        result: game.result,
        tape: game.tape,
      });
      return result.status === 'played' ? result : null;
    } catch {
      return null;
    }
  });

  const userTeam = $derived(game.result[userSide]);
  const rotation = $derived(fullCourtRotationSummary(userTeam, userSideIndex as 0 | 1, game.tape));
  const bestLineup = $derived(fullCourtBestLineup(lineupReport?.lineupRows ?? []));
  const gameMoments = $derived(
    finished
      ? fullCourtGameMomentsFromResult({
          result: game.result,
          userTeamId,
          gameId: game.result.seed,
          gameNumber: game.result.gameNumber,
        })
      : [],
  );

  onMount(() => playback.start());

  function step(direction: -1 | 1): void {
    playback.pause();
    playback.seek(fullCourtPossessionCursor(frames, cursor, direction));
  }

  function seek(value: number): void {
    playback.scrub(value);
  }

  function clockLabel(secondsRemaining: number): string {
    return formatClock(Math.max(0, Math.floor(secondsRemaining)));
  }

  function playerNameOf(team: FullCourtGameResult['home'], playerId: string): string {
    return team.players.find((player) => player.playerId === playerId)?.displayName ?? 'Player';
  }

  function namedUnitSeconds(team: FullCourtGameResult['home']): Map<string, number> {
    const secondsByUnit = new Map(
      team.units.filter((unit) => unit.plannedMinutes).map((unit) => [unit.name, 0]),
    );
    for (const stint of team.stints) {
      const name = unitNameFor(team, stint.playerIds);
      if (name !== null) secondsByUnit.set(name, (secondsByUnit.get(name) ?? 0) + stint.seconds);
    }
    return secondsByUnit;
  }

  function unitNameFor(
    team: FullCourtGameResult['home'],
    playerIds: readonly string[],
  ): string | null {
    return unitNameForPlayerIds(
      team.units,
      team.players.map((player) => player.playerId),
      playerIds,
    );
  }
</script>

<div class="broadcast">
  <GamecastLiveLayout
    label="Full Court gamecast"
    progress={finished ? 1 : progress}
    feedCountLabel={`${frame?.possession ?? 0} ${frame?.possession === 1 ? 'possession' : 'possessions'}`}
  >
    {#snippet scoreboard()}
      <GameScoreboard
        teams={[
          { key: 'local', label: 'You', score: userScore },
          { key: 'opponent', label: 'Opponent', score: opponentScore },
        ]}
        label={`${label} score`}
        class="bc-board"
      >
        {#snippet team(entry)}
          {@const team =
            entry.key === 'local' ? userTeam : game.result[homeIsUser ? 'away' : 'home']}
          {@const identity = art === null ? null : art.teamFor(team.teamId)}
          <div
            class={entry.key === 'local' ? 'bc-team you' : 'bc-team opp'}
            data-leading={entry.key === leader}
          >
            <span class="bc-team-label"
              >{entry.key === 'local' ? 'You' : 'Opponent'} &middot;
              {entry.key === 'local' ? userSide : homeIsUser ? 'away' : 'home'}</span
            >
            <span class="simcast-team-name">
              {#if identity !== null && art !== null}
                <TeamLogo
                  manifest={art.manifest}
                  franchiseId={identity.franchiseId}
                  teamExternalId={identity.teamExternalId}
                  alt=""
                  className="h-6 w-6"
                />
              {/if}
              {team.displayName}
            </span>
            {#if entry.key === leader}
              <span class="bc-leader">{finished ? 'Winner' : 'Leading'}</span>
            {:else}
              <span class="bc-leader invisible" aria-hidden="true">Leading</span>
            {/if}
            {#key entry.score}<span class="bc-score">{entry.score}</span>{/key}
          </div>
        {/snippet}
        {#snippet status()}
          <div class="bc-center">
            <span class="bc-live" data-tone={finished ? 'final' : 'live'}>
              <span class="bc-live-dot" aria-hidden="true"></span>
              {finished ? 'Final' : paused ? 'Paused' : 'Live'}
            </span>
            <span class="bc-clock">
              {gamecastPeriodLabel((frame?.period ?? 0) + 1)}
              &middot;
              {clockLabel(frame?.clockSeconds ?? 720)}
            </span>
            {#if !finished}
              <span class="bc-possession">{possession ?? 'Tip-off soon'}</span>
            {/if}
            <span class="bc-quarters" aria-hidden="true">
              {#each [1, 2, 3, 4] as quarter (quarter)}
                <span
                  class="bc-quarter"
                  class:done={quarter < (frame?.period ?? 0) + 1}
                  class:now={quarter === (frame?.period ?? 0) + 1}
                ></span>
              {/each}
            </span>
          </div>
        {/snippet}
      </GameScoreboard>
    {/snippet}

    {#snippet content()}
      <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2">
          {#if finished}
            <button
              class="min-h-11 rounded-xl border border-primary px-4 font-bold text-primary"
              onclick={onclose}>Continue</button
            >
          {/if}
          <GamecastPlaybackControls
            {paused}
            complete={finished}
            ontoggle={() => playback.toggle()}
            onskip={() => playback.skip()}
            onreplay={() => playback.replay()}
            size="md"
          >
            {#snippet trailing()}
              <span class="font-mono text-xs text-muted-foreground uppercase">{speed}× speed</span>
            {/snippet}
          </GamecastPlaybackControls>
        </div>
        <p class="min-w-0 text-xs text-muted-foreground">
          <span class="ui-label" data-tone="muted">{label}</span>
          {#if note !== null}
            <span class="ml-2 font-semibold">{note}</span>
          {/if}
        </p>
      </div>
      {#if !finished}
        <label class="mt-2 flex items-center gap-3 text-xs text-muted-foreground">
          <span class="shrink-0">Game timeline</span>
          <input
            class="ui-range w-full min-w-0"
            type="range"
            min="0"
            max={totalFrames}
            value={cursor}
            style={`--ui-range-progress: ${String(progress * 100)}%`}
            aria-label="Game timeline"
            oninput={(event) => seek(event.currentTarget.valueAsNumber)}
          />
        </label>
      {/if}

      <div class="mt-3">
        <GamecastLivePanels {sides}>
          {#snippet avatar(row)}
            <FullCourtPortrait
              player={{ playerId: row.playerId, displayName: row.displayName }}
              {art}
              size="sm"
              eager
            />
          {/snippet}
        </GamecastLivePanels>
      </div>
    {/snippet}
  </GamecastLiveLayout>

  {#if !finished}
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" tone="secondary" disabled={cursor === 0} onclick={() => step(-1)}>
        Previous possession
      </Button>
      <Button size="sm" tone="secondary" onclick={() => step(1)}>Next possession</Button>
      <Button class="ml-auto" tone="secondary" onclick={onclose}>Skip and continue</Button>
    </div>
  {/if}

  {#if finished}
    <details class="ui-panel p-4" data-padding="none" bind:open={boxOpen}>
      <summary class="cursor-pointer text-sm font-bold">Full final box score</summary>
      {#if boxOpen}
        {@const topShooter = userTeam.players.reduce<(typeof userTeam.players)[number] | undefined>(
          (leader, player) =>
            player.fieldGoals.attempted > (leader?.fieldGoals.attempted ?? 0) ? player : leader,
          undefined,
        )}
        {@const unitSeconds = namedUnitSeconds(userTeam)}
        {@const firstSubstitution = rotation.firstSubstitution}
        <div class="mt-3 grid gap-3">
          <Panel as="section" padding="sm" aria-label="How your team played">
            <SectionHeading level={3} size="sm" title="How your team played" />
            <div class="grid gap-1 text-sm">
              <p class="text-muted-foreground">
                {userTeam.box.possessions} possessions · {userTeam.box.threes.attempted} of
                {userTeam.box.fieldGoals.attempted} shots from three · {userTeam.box.assists} assists
                ·
                {userTeam.box.turnovers} turnovers
              </p>
              <p class="text-muted-foreground">
                {rotation.playersUsed} players used · {rotation.starterMinutes.toFixed(1)} starter minutes
                ·
                {rotation.benchMinutes.toFixed(1)} bench minutes{#if rotation.disqualifications > 0}
                  · {rotation.disqualifications} foul out{rotation.disqualifications === 1
                    ? ''
                    : 's'}{/if}
              </p>
              {#if rotation.foulTrouble.length > 0}
                <p class="text-muted-foreground">
                  Foul trouble: {rotation.foulTrouble
                    .map(
                      (player) =>
                        `${player.displayName} (${String(player.fouls)} PF${player.foulsOut ? ', fouled out' : ''})`,
                    )
                    .join(' · ')}
                </p>
              {/if}
              {#if topShooter !== undefined}
                <p class="text-muted-foreground">
                  {topShooter.displayName} led the team with {topShooter.fieldGoals.attempted} shot attempts.
                </p>
              {/if}
              {#if unitSeconds.size > 0}
                <ul class="mt-1 flex flex-wrap gap-2" aria-label="Lineup group minutes">
                  {#each unitSeconds as [name, seconds] (name)}
                    {@const planned = userTeam.units.find(
                      (unit) => unit.name === name,
                    )?.plannedMinutes}
                    <li class="rounded-md border border-line-soft px-2 py-1 text-xs">
                      {name} &middot; {(seconds / 60).toFixed(1)} min played
                      {#if planned !== undefined}
                        / {planned} planned{/if}
                    </li>
                  {/each}
                </ul>
              {/if}
              {#if rotation.substitutions.length > 0}
                <p class="text-muted-foreground">
                  {rotation.substitutions.length} substitution{rotation.substitutions.length === 1
                    ? ''
                    : 's'} · {rotation.reasonSummary}
                </p>
                {#if firstSubstitution !== null}
                  <p class="text-muted-foreground">
                    First change: {playerNameOf(userTeam, firstSubstitution.inPlayerId)} in for
                    {playerNameOf(userTeam, firstSubstitution.outPlayerId)} ·
                    {gamecastPeriodLabel(firstSubstitution.period + 1)}
                    {clockLabel(firstSubstitution.clockSeconds)}
                  </p>
                {/if}
              {:else}
                <p class="text-muted-foreground">No substitutions recorded.</p>
              {/if}
              {#if bestLineup !== null}
                <p class="text-muted-foreground">
                  Best qualifying lineup: {bestLineup.players
                    .map((player) => player.displayName)
                    .join(' · ')} · {bestLineup.netRatingPer100 !== null &&
                  bestLineup.netRatingPer100 > 0
                    ? '+'
                    : ''}{bestLineup.netRatingPer100?.toFixed(1) ?? '—'} NET RTG over
                  {Math.round(bestLineup.pacePossessions)} possessions.
                </p>
              {/if}
              <FullCourtGameMomentsStrip moments={gameMoments} {art} label="Game notable moments" />
            </div>
          </Panel>

          {#if lineupReport !== null}
            <PlayerStatsSection
              surface="none"
              title="Lineup Lab"
              description={`${lineupReport.bench.points} bench points${lineupReport.teamBonusPoints > 0 ? ` · ${lineupReport.teamBonusPoints} team bonus points` : ''}. Asterisk marks lineups below ${lineupReport.sampleThreshold} possessions.`}
              ariaLabel="Lineup Lab"
              caption="Lineup Lab"
              playerLabel="Lineup"
              stickyIdentity
              tableClass="min-w-[36rem] text-sm"
              statCellClass="font-mono"
              columns={lineupColumns}
              rows={lineupReport.lineupRows}
              rowKey={(lineup) => lineup.key}
            >
              {#snippet identity(lineup)}
                {@const unitName = unitNameFor(
                  lineupReport.userSide === 'home' ? game.result.home : game.result.away,
                  lineup.playerIds,
                )}
                <span class="ui-stats-player">
                  <span class="ui-stats-player-text">
                    <span class="ui-stats-player-name"
                      >{lineup.players
                        .map((player) => player.displayName)
                        .join(' · ')}{#if unitName !== null}<span class="text-accent">
                          · {unitName}</span
                        >{/if}</span
                    >
                  </span>
                </span>
              {/snippet}
            </PlayerStatsSection>
          {:else if game.tape !== null}
            <p class="text-xs text-muted-foreground">
              Lineup details are unavailable for this game.
            </p>
          {/if}

          {#if game.injuries.length > 0}
            <ul aria-label="Injuries" class="space-y-1 text-xs text-muted-foreground">
              {#each game.injuries as injury (`${injury.teamId}:${injury.playerId}`)}
                {@const player = teams
                  .find((team) => team.teamId === injury.teamId)
                  ?.players.find((entry) => entry.playerId === injury.playerId)}
                <li class="flex items-center gap-2">
                  {#if player !== undefined}
                    <FullCourtPortrait {player} {art} size="sm" />
                  {/if}
                  <span
                    >{player?.displayName ?? 'Player'}{injuryExitLabel(injury)} is expected to miss
                    {injury.gamesMissed} games.</span
                  >
                </li>
              {/each}
            </ul>
          {/if}

          {#each [game.result[userSide], game.result[homeIsUser ? 'away' : 'home']] as team (team.teamId)}
            {@const isUserTeam = team.teamId === userTeamId}
            <PlayerStatsSection
              surface="none"
              title={`${team.displayName} box score`}
              description={`${team.box.points} PTS · ${team.players.filter((player) => player.minutes > 0).length} played`}
              ariaLabel={`${team.displayName} box score`}
              caption={`${team.displayName} box score`}
              stickyIdentity
              tableClass="min-w-[1080px] text-sm"
              statCellClass="font-mono"
              totalsRow={totalsForTeam(team)}
              {columns}
              rows={team.players}
              rowKey={(player) => player.playerId}
              onrowselected={canOpenProfile
                ? (player) => {
                    scoutPlayerId = player.playerId;
                  }
                : null}
            >
              {#snippet identity(player)}
                {#if canOpenProfile}
                  <button
                    type="button"
                    class="ui-stats-player min-h-10 border-0 bg-transparent p-0 text-left outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-ring"
                    aria-haspopup="dialog"
                    aria-label={`View ${player.displayName} player profile`}
                    onclick={(event) => {
                      event.stopPropagation();
                      scoutPlayerId = player.playerId;
                    }}
                  >
                    <FullCourtPortrait {player} {art} size="sm" />
                    <span class="ui-stats-player-text">
                      <span class="ui-stats-player-name {isUserTeam ? 'text-primary' : ''}"
                        >{player.displayName}</span
                      >
                    </span>
                    <ArrowUpRight size={12} aria-hidden="true" class="text-muted-foreground" />
                  </button>
                {:else}
                  <span class="ui-stats-player">
                    <FullCourtPortrait {player} {art} size="sm" />
                    <span class="ui-stats-player-text">
                      <span class="ui-stats-player-name {isUserTeam ? 'text-primary' : ''}"
                        >{player.displayName}</span
                      >
                    </span>
                  </span>
                {/if}
              {/snippet}
            </PlayerStatsSection>
          {/each}
        </div>
      {/if}
    </details>
  {/if}

  <GamecastFeed
    rows={feed}
    countLabel={`${frame?.possession ?? 0} ${frame?.possession === 1 ? 'possession' : 'possessions'}`}
  />
</div>

{#if canOpenProfile && index !== null}
  <FullCourtPlayerScoutSheet
    {draft}
    {index}
    {art}
    playerId={scoutPlayerId}
    stats={scoutStats}
    onOpenChange={(open) => {
      if (!open) scoutPlayerId = null;
    }}
  />
{/if}

<style>
  .simcast-team-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 600;
    color: var(--color-muted-foreground);
  }
</style>
