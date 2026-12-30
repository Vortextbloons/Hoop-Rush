<script lang="ts">
  import type {
    HotSeatGameBoxScoreLine,
    HotSeatGameSummary,
    HotSeatState,
    HotSeatTeam,
    RewritePlayoffSeries,
  } from '@hoop-rush/data-contracts';
  import { seriesWinnerOf } from '@hoop-rush/engine';
  import { flip } from 'svelte/animate';
  import {
    AlertTriangle,
    ArrowRight,
    BarChart3,
    FastForward,
    Play,
    Trophy,
    X,
  } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { BracketSeries } from '#lib/components/basketball/playoff-bracket.js';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import type { SeasonSimLatestResult } from '#lib/components/basketball/season-calendar.js';
  import SeriesRecap from '#lib/components/screens/SeriesRecap.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { SeriesRecapGame } from '#lib/components/ui/types.js';
  import HotSeatBoxScore from './HotSeatBoxScore.svelte';
  import HotSeatBracket from './HotSeatBracket.svelte';
  import { buildHotSeatCalendar, type HotSeatCalendarGame } from './hot-seat-calendar.js';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    isDarkLogoTeam,
    phaseLabel,
    playoffFinishLabel,
    regularSeasonPacingOf,
    teamIdentityOf,
    userRecordOf,
    userTeamOf,
  } from './hot-seat-presentation.js';
  import { flipDurationMs } from './hot-seat-motion.js';

  const flipDuration = flipDurationMs();

  const CHAMPION_CONFETTI = [
    { x: 3, delay: 0, duration: 1900, rotate: 250, drift: -26, tone: 'gold' },
    { x: 9, delay: 180, duration: 2250, rotate: -280, drift: 18, tone: 'team' },
    { x: 15, delay: 70, duration: 1750, rotate: 310, drift: -14, tone: 'ink' },
    { x: 22, delay: 320, duration: 2400, rotate: -220, drift: 30, tone: 'gold' },
    { x: 29, delay: 120, duration: 2050, rotate: 270, drift: -20, tone: 'team' },
    { x: 36, delay: 410, duration: 2350, rotate: -340, drift: 16, tone: 'gold' },
    { x: 43, delay: 40, duration: 1850, rotate: 230, drift: -32, tone: 'ink' },
    { x: 50, delay: 260, duration: 2200, rotate: -250, drift: 24, tone: 'team' },
    { x: 57, delay: 90, duration: 2000, rotate: 300, drift: -18, tone: 'gold' },
    { x: 64, delay: 370, duration: 2450, rotate: -290, drift: 30, tone: 'ink' },
    { x: 71, delay: 160, duration: 1800, rotate: 330, drift: -24, tone: 'gold' },
    { x: 78, delay: 300, duration: 2300, rotate: -210, drift: 20, tone: 'team' },
    { x: 85, delay: 20, duration: 2100, rotate: 260, drift: -28, tone: 'gold' },
    { x: 91, delay: 240, duration: 1950, rotate: -320, drift: 16, tone: 'ink' },
    { x: 97, delay: 130, duration: 1850, rotate: 240, drift: -12, tone: 'team' },
  ] as const;

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const teamById = $derived(
    new Map<string, HotSeatTeam>(run.teams.map((team) => [team.teamId, team])),
  );
  const userTeam = $derived(userTeamOf(run));
  const record = $derived(userRecordOf(run));
  const pacing = $derived(regularSeasonPacingOf(run));
  const calendar = $derived(buildHotSeatCalendar(run));

  const teamRecords = $derived.by(() => {
    const records = new Map<string, { wins: number; losses: number }>();
    for (const team of run.teams) records.set(team.teamId, { wins: 0, losses: 0 });
    for (const game of run.season.games) {
      if (game.phase !== 'regular') continue;
      const home = records.get(game.homeTeamId) ?? { wins: 0, losses: 0 };
      const away = records.get(game.awayTeamId) ?? { wins: 0, losses: 0 };
      if (game.homePoints > game.awayPoints) {
        home.wins += 1;
        away.losses += 1;
      } else {
        away.wins += 1;
        home.losses += 1;
      }
      records.set(game.homeTeamId, home);
      records.set(game.awayTeamId, away);
    }
    return records;
  });

  const seedByTeamId = $derived.by(() => {
    const map = new Map<string, number>();
    const data = controller.standings;
    if (data !== null) {
      for (const row of [...data.west, ...data.east]) map.set(row.teamId, row.seed);
    }
    return map;
  });

  const userRegularGames = $derived.by(() =>
    run.season.games
      .filter(
        (game) =>
          game.phase === 'regular' &&
          (game.homeTeamId === run.userTeamId || game.awayTeamId === run.userTeamId),
      )
      .sort((a, b) => a.slot - b.slot || a.dayOffset - b.dayOffset),
  );

  const regularSummaryByGameId = $derived.by(() => {
    const map = new Map<string, HotSeatGameSummary>();
    for (const game of run.season.games) {
      if (game.phase === 'regular') map.set(game.gameId, game);
    }
    return map;
  });

  const playoffSummaryByKey = $derived.by(() => {
    const map = new Map<string, HotSeatGameSummary>();
    for (const game of run.season.games) {
      if (game.phase !== 'playoff') continue;
      map.set(game.gameId, game);
      if (game.seriesId !== null && game.gameOrdinal !== null) {
        map.set(`${game.seriesId}|${String(game.gameOrdinal)}`, game);
      }
    }
    return map;
  });

  function isUserWin(game: HotSeatGameSummary): boolean {
    const home = game.homeTeamId === run.userTeamId;
    return home ? game.homePoints > game.awayPoints : game.awayPoints > game.homePoints;
  }

  function otTag(periods: number): string | null {
    if (periods <= 0) return null;
    return periods === 1 ? 'OT' : `${String(periods)}OT`;
  }

  function recordText(teamId: string): string {
    const rec = teamRecords.get(teamId) ?? { wins: 0, losses: 0 };
    return `${String(rec.wins)}–${String(rec.losses)}`;
  }

  function teamOf(teamId: string): HotSeatTeam {
    return (
      teamById.get(teamId) ?? {
        teamId: teamId as HotSeatTeam['teamId'],
        displayName: teamId,
        abbreviation: teamId.slice(0, 3).toUpperCase(),
        conference: 'west',
        gmPersonality: 'balanced',
      }
    );
  }

  function standoutOf(
    game: HotSeatGameSummary | null,
    preferTeamId?: string,
  ): HotSeatGameBoxScoreLine | null {
    const lines = game?.boxScore;
    if (!lines || lines.length === 0) return null;
    const pool =
      preferTeamId !== undefined ? lines.filter((line) => line.teamId === preferTeamId) : lines;
    const candidates = pool.length > 0 ? pool : lines;
    const scoreOf = (line: HotSeatGameBoxScoreLine): number =>
      line.points +
      line.rebounds * 1.2 +
      line.assists * 1.5 +
      line.steals * 2 +
      line.blocks * 2 -
      line.turnovers;
    let best = candidates[0] ?? null;
    let bestScore = best === null ? -Infinity : scoreOf(best);
    for (const line of candidates.slice(1)) {
      const value = scoreOf(line);
      if (
        value > bestScore ||
        (value === bestScore &&
          best !== null &&
          (line.points > best.points ||
            (line.points === best.points && line.seconds > best.seconds)))
      ) {
        best = line;
        bestScore = value;
      }
    }
    return best;
  }

  function formatStandout(line: HotSeatGameBoxScoreLine): string {
    return `${String(line.points)} PTS · ${String(line.rebounds)} REB · ${String(line.assists)} AST`;
  }

  const lastTen = $derived.by(() => {
    const slice = userRegularGames.slice(-10);
    let wins = 0;
    let losses = 0;
    for (const game of slice) {
      if (isUserWin(game)) wins += 1;
      else losses += 1;
    }
    return { wins, losses, total: slice.length };
  });

  const recentForm = $derived.by(() =>
    userRegularGames.slice(-5).map((game) => ({
      gameId: game.gameId,
      slot: game.slot,
      won: isUserWin(game),
    })),
  );

  const streakLabel = $derived.by(() => {
    if (userRegularGames.length === 0) return '—';
    const last = userRegularGames.at(-1);
    if (last === undefined) return '—';
    const won = isUserWin(last);
    let count = 0;
    for (let i = userRegularGames.length - 1; i >= 0; i -= 1) {
      const game = userRegularGames[i];
      if (game === undefined || isUserWin(game) !== won) break;
      count += 1;
    }
    return `${won ? 'W' : 'L'}${String(count)}`;
  });

  const streakIsWin = $derived(streakLabel.startsWith('W'));
  const streakCount = $derived.by(() => {
    const match = /^[WL](\d+)$/.exec(streakLabel);
    return match === null ? 0 : Number(match[1]);
  });

  const latestRegular = $derived(userRegularGames.at(-1) ?? null);
  const latestRegularEntry = $derived(calendar.latestGame);
  const latestRegularSummary = $derived(latestRegularEntry?.playedGame ?? latestRegular ?? null);
  const latestRegularMeta = $derived.by(() => {
    const game = latestRegularSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const opp = teamOf(isHome ? game.awayTeamId : game.homeTeamId);
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      game,
      won: userPts > oppPts,
      isHome,
      opponent: opp,
      scoreLabel: `${String(userPts)}–${String(oppPts)}`,
      ot: otTag(game.overtimePeriods),
      standout: standoutOf(game, run.userTeamId),
    };
  });

  let selectedEntryKey = $state<string | null>(null);
  let inspectorDismissed = $state(false);
  let previousPlayedCount = $state(0);

  $effect(() => {
    const count = run.season.completedRegularSlots;
    if (count > previousPlayedCount) {
      previousPlayedCount = count;
      if (controller.busy || controller.batchSimulating) {
        selectedEntryKey = null;
        inspectorDismissed = false;
      }
    } else if (count < previousPlayedCount) {
      previousPlayedCount = count;
      selectedEntryKey = null;
      inspectorDismissed = false;
    }
  });

  const selectedKey = $derived(
    inspectorDismissed
      ? null
      : (selectedEntryKey ?? calendar.nextGame?.key ?? calendar.latestGame?.key ?? null),
  );

  const selectedEntry = $derived<HotSeatCalendarGame | null>(
    selectedKey === null
      ? null
      : (calendar.games.find((entry) => entry.key === selectedKey) ?? null),
  );

  const selectedSummary = $derived.by((): HotSeatGameSummary | null => {
    if (selectedEntry === null) return null;
    if (selectedEntry.playedGame !== null) {
      return (
        regularSummaryByGameId.get(selectedEntry.playedGame.gameId) ?? selectedEntry.playedGame
      );
    }
    return null;
  });

  const previewCeiling = $derived(
    pacing.beforeDeadline ? pacing.lastOpenTradeGame : pacing.totalGames,
  );
  const previewTargetSlot = $derived.by(() => {
    if (controller.busy || selectedEntry === null) return null;
    if (selectedEntry.playedGame !== null || selectedEntry.isNextGame) return null;
    if (pacing.atLastChance) return null;
    return Math.min(selectedEntry.slot, previewCeiling);
  });

  const calendarGames = $derived(
    calendar.games.map((entry) => ({
      ...entry,
      selected: selectedKey === entry.key,
      inPreview:
        previewTargetSlot !== null &&
        entry.playedGame === null &&
        entry.slot > pacing.gamesPlayed &&
        entry.slot <= previewTargetSlot,
      justPlayed: latestRegular?.gameId === entry.key,
    })),
  );

  const nextGame = $derived(calendar.nextGame);
  const nextOpponent = $derived(nextGame === null ? null : teamOf(nextGame.opponentTeamId));
  const nextAwayTeam = $derived(
    nextGame === null || nextOpponent === null ? null : nextGame.isHome ? nextOpponent : userTeam,
  );
  const nextHomeTeam = $derived(
    nextGame === null || nextOpponent === null ? null : nextGame.isHome ? userTeam : nextOpponent,
  );

  const nextMonthKey = $derived(nextGame?.monthKey ?? null);
  const nextMonth = $derived(calendar.months.find((month) => month.key === nextMonthKey) ?? null);
  const rawLastSlotInNextMonth = $derived(
    nextMonthKey === null
      ? 0
      : (calendar.games.filter((entry) => entry.monthKey === nextMonthKey).at(-1)?.slot ?? 0),
  );
  const monthTargetSlot = $derived(
    pacing.beforeDeadline
      ? Math.min(rawLastSlotInNextMonth, pacing.lastOpenTradeGame)
      : rawLastSlotInNextMonth,
  );
  const monthCappedByDeadline = $derived(
    pacing.beforeDeadline && rawLastSlotInNextMonth > pacing.lastOpenTradeGame,
  );
  const simMonthRemaining = $derived(
    nextMonthKey === null || pacing.atLastChance
      ? 0
      : Math.max(0, monthTargetSlot - pacing.gamesPlayed),
  );

  const selectedOpponent = $derived(
    selectedEntry === null ? null : teamOf(selectedEntry.opponentTeamId),
  );
  const selectedUserResult = $derived.by(() => {
    const game = selectedSummary;
    if (game === null) return null;
    const isHome = game.homeTeamId === run.userTeamId;
    const userPts = isHome ? game.homePoints : game.awayPoints;
    const oppPts = isHome ? game.awayPoints : game.homePoints;
    return {
      won: userPts > oppPts,
      userPts,
      oppPts,
      ot: otTag(game.overtimePeriods),
      userStandout: standoutOf(game, run.userTeamId),
      oppStandout: standoutOf(game, isHome ? game.awayTeamId : game.homeTeamId),
    };
  });

  const simLatest: SeasonSimLatestResult | null = $derived(
    latestRegularMeta === null
      ? null
      : {
          won: latestRegularMeta.won,
          label: latestRegularMeta.opponent.abbreviation,
          scoreLabel: `${latestRegularMeta.scoreLabel}${latestRegularMeta.ot ? ` ${latestRegularMeta.ot}` : ''}`,
        },
  );

  const simEyebrow = $derived(
    pacing.atLastChance
      ? `Trade deadline · G${String(pacing.gamesPlayed)}/${String(pacing.totalGames)}`
      : nextGame !== null
        ? `${nextGame.dateLabel} · G${String(nextGame.slot)} of ${String(pacing.totalGames)} · ${nextGame.isHome ? 'Home' : 'Away'}`
        : 'Regular season complete',
  );

  const simTitle = $derived.by(() => {
    if (nextAwayTeam === null || nextHomeTeam === null) {
      return `${userTeam.displayName} ${run.seasonKey}`;
    }
    const awaySeed = seedByTeamId.get(nextAwayTeam.teamId);
    const homeSeed = seedByTeamId.get(nextHomeTeam.teamId);
    const awayTag = awaySeed !== undefined ? `#${String(awaySeed)} ` : '';
    const homeTag = homeSeed !== undefined ? `#${String(homeSeed)} ` : '';
    return `${awayTag}${nextAwayTeam.abbreviation} ${recordText(nextAwayTeam.teamId)} @ ${homeTag}${nextHomeTeam.abbreviation} ${recordText(nextHomeTeam.teamId)}`;
  });

  const selectedCrossesDeadline = $derived(
    selectedEntry !== null &&
      selectedEntry.playedGame === null &&
      pacing.beforeDeadline &&
      selectedEntry.slot > pacing.lastOpenTradeGame,
  );

  function selectEntry(key: string): void {
    selectedEntryKey = key;
    inspectorDismissed = false;
  }

  // Playoff stage state
  const playoffs = $derived(run.playoffs);
  const userIsChampion = $derived(playoffs !== null && playoffs.championTeamId === run.userTeamId);
  const championTeam = $derived(playoffs?.championTeamId ? teamOf(playoffs.championTeamId) : null);

  function roundNameOf(round: number, totalRounds: number): string {
    if (round >= totalRounds) return 'NBA Finals';
    if (round === totalRounds - 1) return 'Conference Finals';
    if (round === totalRounds - 2) return 'Conference Semifinals';
    return 'First Round';
  }

  function seriesWinsFor(series: RewritePlayoffSeries, teamId: string): number {
    return series.games.filter((game) => game.winnerTeamId === teamId).length;
  }

  const userLatestSeries = $derived.by((): RewritePlayoffSeries | null => {
    if (playoffs === null) return null;
    const matches = playoffs.series.filter(
      (entry) => entry.highTeamId === run.userTeamId || entry.lowTeamId === run.userTeamId,
    );
    return matches.at(-1) ?? null;
  });

  const userEliminatedRound = $derived.by((): string | null => {
    if (playoffs === null || userIsChampion) return null;
    if (playoffs.userFinish === null || playoffs.userFinish === 'missed') return null;
    return playoffFinishLabel(playoffs.userFinish);
  });

  let selectedSeriesId = $state<string | null>(null);
  const activeSeries = $derived.by((): RewritePlayoffSeries | null => {
    if (playoffs === null || playoffs.series.length === 0) return null;
    if (selectedSeriesId !== null) {
      const found = playoffs.series.find((entry) => entry.seriesId === selectedSeriesId);
      if (found !== undefined) return found;
    }
    return userLatestSeries ?? playoffs.series.at(-1) ?? null;
  });

  const activeSeriesRecap = $derived.by((): SeriesRecapGame[] => {
    if (activeSeries === null) return [];
    const focusTeamId =
      activeSeries.highTeamId === run.userTeamId || activeSeries.lowTeamId === run.userTeamId
        ? run.userTeamId
        : activeSeries.highTeamId;
    return activeSeries.games.map((game) => {
      const summary =
        playoffSummaryByKey.get(game.gameId) ??
        playoffSummaryByKey.get(`${activeSeries.seriesId}|${String(game.gameOrdinal)}`) ??
        null;
      const focusHome = game.homeTeamId === focusTeamId;
      const focusPts = focusHome ? game.homePoints : game.awayPoints;
      const oppPts = focusHome ? game.awayPoints : game.homePoints;
      const standout = standoutOf(summary, focusTeamId);
      return {
        gameNumber: game.gameOrdinal,
        won: game.winnerTeamId === focusTeamId,
        score: `${String(focusPts)}–${String(oppPts)}`,
        overtime: (summary?.overtimePeriods ?? 0) > 0,
        standout: standout
          ? `${standout.displayName} ${String(standout.points)}/${String(standout.rebounds)}/${String(standout.assists)}`
          : null,
        note: focusHome ? 'HOME' : 'AWAY',
      };
    });
  });

  const activeSeriesWinnerId = $derived(
    activeSeries === null ? null : seriesWinnerOf(activeSeries, 4),
  );
  const activeSeriesNextVenue = $derived.by(() => {
    if (activeSeries === null || activeSeriesWinnerId !== null) return null;
    const ordinal = activeSeries.games.length + 1;
    if (ordinal > 7) return null;
    const highHome = [1, 2, 5, 7].includes(ordinal);
    const homeTeamId = highHome ? activeSeries.highTeamId : activeSeries.lowTeamId;
    return {
      ordinal,
      homeTeam: teamOf(homeTeamId),
      awayTeam: teamOf(
        homeTeamId === activeSeries.highTeamId ? activeSeries.lowTeamId : activeSeries.highTeamId,
      ),
    };
  });

  function handleSelectBracketSeries(entry: BracketSeries): void {
    selectedSeriesId = entry.seriesId;
  }

  // Box score modal state
  interface BoxScoreModalPayload {
    readonly awayTeam: HotSeatTeam;
    readonly homeTeam: HotSeatTeam;
    readonly awayPoints: number;
    readonly homePoints: number;
    readonly overtimePeriods: number;
    readonly gameLabel: string;
    readonly boxScore: readonly HotSeatGameBoxScoreLine[] | null;
  }

  let boxModal = $state<BoxScoreModalPayload | null>(null);

  function openSummaryBoxScore(game: HotSeatGameSummary, gameLabel: string): void {
    boxModal = {
      awayTeam: teamOf(game.awayTeamId),
      homeTeam: teamOf(game.homeTeamId),
      awayPoints: game.awayPoints,
      homePoints: game.homePoints,
      overtimePeriods: game.overtimePeriods,
      gameLabel,
      boxScore: game.boxScore ?? null,
    };
  }

  function openPlayoffGameBoxScore(series: RewritePlayoffSeries, gameOrdinal: number): void {
    const game = series.games.find((entry) => entry.gameOrdinal === gameOrdinal);
    if (game === undefined || playoffs === null) return;
    const summary =
      playoffSummaryByKey.get(game.gameId) ??
      playoffSummaryByKey.get(`${series.seriesId}|${String(game.gameOrdinal)}`) ??
      null;
    const label = `${roundNameOf(series.round, playoffs.totalRounds)} · G${String(game.gameOrdinal)}`;
    if (summary !== null) {
      openSummaryBoxScore(summary, label);
      return;
    }
    boxModal = {
      awayTeam: teamOf(game.awayTeamId),
      homeTeam: teamOf(game.homeTeamId),
      awayPoints: game.awayPoints,
      homePoints: game.homePoints,
      overtimePeriods: 0,
      gameLabel: label,
      boxScore: null,
    };
  }

  const showLocalFinish = $derived(
    pacing.afterDeadline && pacing.gamesLeftToSeasonEnd > 0 && pacing.gamesLeftToSeasonEnd <= 10,
  );
</script>

<div class="hs-gd grid w-full min-w-0 max-w-full gap-2.5 sm:gap-3">
  {#if run.phase === 'regular-season'}
    <SeasonSimSurface
      eyebrow={simEyebrow}
      title={simTitle}
      metrics={[]}
      statusLabel={null}
      recordLabel={`${String(record.wins)}–${String(record.losses)}`}
      latestResult={simLatest}
      months={calendar.months}
      games={calendarGames}
      label={`${userTeam.displayName} ${run.seasonKey} regular season schedule`}
      onSelectGame={selectEntry}
      simulating={controller.busy || controller.batchSimulating}
      onStop={controller.batchSimulating ? () => controller.requestStopSimulation() : undefined}
      stopRequested={controller.simStopRequested}
      stopLabel="Pause"
    >
      {#snippet headerLead()}
        {#if nextAwayTeam !== null && nextHomeTeam !== null}
          <div class="hs-gd-crests" aria-hidden="true">
            <span class={['shrink-0', isDarkLogoTeam(nextAwayTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo
                team={teamIdentityOf(nextAwayTeam)}
                seasonKey={run.seasonKey}
                size="sm"
                eager
              />
            </span>
            <span class="hs-gd-crest-sep">@</span>
            <span class={['shrink-0', isDarkLogoTeam(nextHomeTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo
                team={teamIdentityOf(nextHomeTeam)}
                seasonKey={run.seasonKey}
                size="sm"
                eager
              />
            </span>
          </div>
        {:else}
          <span class={['shrink-0', isDarkLogoTeam(userTeam.teamId) && 'hs-logo-plate']}>
            <TeamLogo team={teamIdentityOf(userTeam)} seasonKey={run.seasonKey} size="sm" eager />
          </span>
        {/if}
      {/snippet}

      {#snippet simActions()}
        {#if pacing.beforeDeadline}
          <Button
            tone="secondary"
            size="sm"
            loading={controller.busy && !controller.batchSimulating}
            disabled={controller.busy || controller.batchSimulating}
            onclick={() => void controller.advanceRegularGames(1)}
          >
            <Play size={13} aria-hidden="true" /> Sim 1
          </Button>
          {#if simMonthRemaining > 1 && nextMonth !== null}
            <Button
              tone="ghost"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(monthTargetSlot)}
            >
              {nextMonth.shortLabel} ({simMonthRemaining}G{monthCappedByDeadline ? ' cap' : ''})
            </Button>
          {/if}
          <Button
            tone="ghost"
            size="sm"
            disabled={controller.busy || controller.batchSimulating}
            onclick={() => void controller.simToDeadline()}
          >
            Deadline ({pacing.gamesLeftToLastChance})
          </Button>
          <Button tone="ghost" size="sm" onclick={() => controller.openFrontOffice('trade')}>
            Trade <ArrowRight size={12} aria-hidden="true" />
          </Button>
        {:else if !pacing.atLastChance}
          <Button
            tone="secondary"
            size="sm"
            loading={controller.busy && !controller.batchSimulating}
            disabled={controller.busy ||
              controller.batchSimulating ||
              pacing.gamesLeftToSeasonEnd === 0}
            onclick={() => void controller.advanceRegularGames(1)}
          >
            <Play size={13} aria-hidden="true" /> Sim 1
          </Button>
          {#if simMonthRemaining > 1 && nextMonth !== null}
            <Button
              tone="ghost"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(monthTargetSlot)}
            >
              {nextMonth.shortLabel} ({simMonthRemaining}G)
            </Button>
          {/if}
          {#if showLocalFinish}
            <Button
              tone="ghost"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.finishRegularSeason()}
            >
              <FastForward size={13} aria-hidden="true" /> Finish ({pacing.gamesLeftToSeasonEnd}G)
            </Button>
          {/if}
        {/if}
      {/snippet}

      {#snippet aboveCalendar()}
        {#if pacing.atLastChance}
          <div class="hs-gd-deadline" role="status">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong
                class="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#fcd34d] uppercase"
              >
                <AlertTriangle size={14} aria-hidden="true" />
                Trade deadline locks next game
              </strong>
              <Button
                tone="primary"
                size="sm"
                disabled={controller.busy || controller.batchSimulating}
                onclick={() => controller.openFrontOffice('trade')}
              >
                Open Trade Room <ArrowRight size={13} aria-hidden="true" />
              </Button>
            </div>
            <p class="m-0 text-xs text-[var(--hs-ink)]/85">
              Make final deals before G{pacing.deadlineGame}, or use <strong>Close deadline</strong> in
              the header above to lock trades and sim ahead.
            </p>
          </div>
        {/if}

        <div class="hs-gd-bar" aria-label="Team form and latest result">
          <div class="hs-gd-bar-group">
            <span class="hs-gd-bar-label">Form</span>
            {#if recentForm.length === 0}
              <span class="text-xs text-[var(--hs-muted)]">Opening night</span>
            {:else}
              <div class="flex items-center gap-1" aria-label="Last five results">
                {#each recentForm as entry (entry.gameId)}
                  <span
                    animate:flip={{ duration: flipDuration }}
                    class="hs-gd-form-pill"
                    data-won={entry.won ? 'true' : 'false'}
                    title={`Game ${String(entry.slot)}: ${entry.won ? 'Win' : 'Loss'}`}
                  >
                    {entry.won ? 'W' : 'L'}
                  </span>
                {/each}
              </div>
            {/if}
            <span class="hs-gd-stat-pair">
              L10
              <strong
                >{lastTen.total > 0
                  ? `${String(lastTen.wins)}–${String(lastTen.losses)}`
                  : '—'}</strong
              >
            </span>
            <span class="hs-gd-stat-pair">
              Strk
              <strong
                class={streakIsWin
                  ? 'text-[var(--hs-good)]'
                  : streakLabel.startsWith('L')
                    ? 'text-[var(--hs-bad)]'
                    : ''}
                data-hot={streakIsWin && streakCount >= 3 ? 'true' : undefined}
              >
                {streakLabel}
              </strong>
            </span>
          </div>

          {#if latestRegularMeta !== null}
            {#key latestRegularMeta.game.gameId}
              <div
                class="hs-gd-bar-group hs-gd-bar-last hs-gd-last-fresh"
                data-won={latestRegularMeta.won ? 'true' : 'false'}
              >
                <span class="hs-gd-bar-label">Last</span>
                <span class="hs-gd-last-wl" data-won={latestRegularMeta.won ? 'true' : 'false'}>
                  {latestRegularMeta.won ? 'W' : 'L'}
                </span>
                <strong class="hs-num hs-gd-last-score text-base font-extrabold leading-none">
                  {latestRegularMeta.scoreLabel}
                </strong>
                {#if latestRegularMeta.ot !== null}
                  <Badge tone="accent">{latestRegularMeta.ot}</Badge>
                {/if}
                <span class="text-xs text-[var(--hs-muted)]">
                  {latestRegularMeta.isHome ? 'vs' : '@'}
                  {latestRegularMeta.opponent.abbreviation}
                </span>
                <button
                  type="button"
                  class="hs-gd-box-btn"
                  onclick={() =>
                    openSummaryBoxScore(
                      latestRegularMeta.game,
                      `G${String(latestRegularMeta.game.slot)} · ${latestRegularEntry?.dateLabel ?? ''}`.trim(),
                    )}
                >
                  <BarChart3 size={12} aria-hidden="true" />
                  Box score
                </button>
              </div>
            {/key}
          {/if}
        </div>
      {/snippet}

      {#if selectedEntry !== null && selectedOpponent !== null}
        {#key `${selectedEntry.key}:${selectedEntry.playedGame?.gameId ?? 'upcoming'}`}
          <section class="hs-gd-inspector hs-enter-fast" aria-label="Selected game">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex min-w-0 items-center gap-3">
                <span class={['shrink-0', isDarkLogoTeam(userTeam.teamId) && 'hs-logo-plate']}>
                  <TeamLogo team={teamIdentityOf(userTeam)} seasonKey={run.seasonKey} size="md" />
                </span>
                <div class="grid min-w-0 gap-0.5">
                  <span class="text-xs font-semibold text-[var(--hs-muted)]">
                    {selectedEntry.dateLabel} · Game {selectedEntry.slot} of {pacing.totalGames} · {selectedEntry.isHome
                      ? 'Home'
                      : 'Away'}
                  </span>
                  <h3
                    class="m-0 truncate font-display text-2xl leading-none font-extrabold uppercase"
                  >
                    {selectedEntry.isHome ? 'vs' : '@'}
                    {selectedOpponent.displayName}
                  </h3>
                  {#if selectedUserResult !== null}
                    <div class="mt-0.5 flex flex-wrap items-baseline gap-2">
                      <span
                        class="hs-gd-last-wl"
                        data-won={selectedUserResult.won ? 'true' : 'false'}
                      >
                        {selectedUserResult.won ? 'WIN' : 'LOSS'}
                      </span>
                      <strong class="hs-num text-2xl leading-none font-extrabold">
                        {selectedUserResult.userPts}–{selectedUserResult.oppPts}
                      </strong>
                      {#if selectedUserResult.ot !== null}
                        <Badge tone="accent">{selectedUserResult.ot}</Badge>
                      {/if}
                    </div>
                  {:else}
                    <p class="m-0 text-xs text-[var(--hs-muted)]">
                      {selectedOpponent.displayName}:
                      <strong class="text-[var(--hs-ink)]"
                        >{recordText(selectedOpponent.teamId)}</strong
                      >
                      {#if seedByTeamId.get(selectedOpponent.teamId) !== undefined}
                        (#{seedByTeamId.get(selectedOpponent.teamId)})
                      {/if}
                    </p>
                  {/if}
                </div>
                <span
                  class={['shrink-0', isDarkLogoTeam(selectedOpponent.teamId) && 'hs-logo-plate']}
                >
                  <TeamLogo
                    team={teamIdentityOf(selectedOpponent)}
                    seasonKey={run.seasonKey}
                    size="md"
                  />
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                {#if selectedSummary !== null}
                  <Button
                    tone="primary"
                    size="sm"
                    onclick={() =>
                      openSummaryBoxScore(
                        selectedSummary,
                        `G${String(selectedEntry.slot)} · ${selectedEntry.dateLabel}`,
                      )}
                  >
                    <BarChart3 size={14} aria-hidden="true" /> Box score
                  </Button>
                {:else if selectedEntry.isNextGame}
                  {#if pacing.atLastChance}
                    <Button
                      tone="primary"
                      size="sm"
                      onclick={() => controller.openFrontOffice('trade')}
                    >
                      Open Trade Room <ArrowRight size={13} aria-hidden="true" />
                    </Button>
                  {:else}
                    <Button
                      tone="primary"
                      size="sm"
                      disabled={controller.busy || controller.batchSimulating}
                      onclick={() => void controller.advanceRegularGames(1)}
                    >
                      <Play size={14} aria-hidden="true" /> Sim next game
                    </Button>
                  {/if}
                {:else if selectedEntry.playedGame === null && selectedEntry.slot > pacing.gamesPlayed}
                  {#if pacing.atLastChance}
                    <Button
                      tone="primary"
                      size="sm"
                      onclick={() => controller.openFrontOffice('trade')}
                    >
                      Open Trade Room <ArrowRight size={13} aria-hidden="true" />
                    </Button>
                  {:else if selectedCrossesDeadline}
                    <Button
                      tone="secondary"
                      size="sm"
                      disabled={controller.busy || controller.batchSimulating}
                      onclick={() => void controller.simToDeadline()}
                    >
                      <FastForward size={14} aria-hidden="true" /> Sim to deadline (G{pacing.lastOpenTradeGame})
                    </Button>
                  {:else}
                    {#if selectedEntry.slot - 1 > pacing.gamesPlayed}
                      <Button
                        tone="primary"
                        size="sm"
                        disabled={controller.busy || controller.batchSimulating}
                        onclick={() => void controller.simRegularToSlot(selectedEntry.slot - 1)}
                      >
                        <FastForward size={14} aria-hidden="true" /> Sim to {selectedEntry.dateLabel}
                      </Button>
                    {/if}
                    <Button
                      tone="secondary"
                      size="sm"
                      disabled={controller.busy || controller.batchSimulating}
                      onclick={() => void controller.simRegularToSlot(selectedEntry.slot)}
                    >
                      Sim through G{selectedEntry.slot}
                    </Button>
                  {/if}
                {/if}
                <button
                  type="button"
                  class="hs-gd-close-btn"
                  aria-label="Hide selected game"
                  onclick={() => (inspectorDismissed = true)}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>

            {#if selectedCrossesDeadline}
              <p
                class="m-0 flex items-center gap-1.5 border-t border-[var(--hs-line-soft)] pt-2 text-xs font-medium text-[#fcd34d]"
              >
                <AlertTriangle size={14} aria-hidden="true" />
                Simulating stops at game {pacing.lastOpenTradeGame} so you can use the Trade Room before
                the deadline locks.
              </p>
            {:else if selectedEntry.playedGame === null && pacing.atLastChance}
              <p
                class="m-0 flex items-center gap-1.5 border-t border-[var(--hs-line-soft)] pt-2 text-xs font-medium text-[#fcd34d]"
              >
                <AlertTriangle size={14} aria-hidden="true" />
                Trade deadline is open now. Close the deadline at G{pacing.lastOpenTradeGame} before simulating
                ahead.
              </p>
            {/if}

            {#if selectedUserResult !== null}
              <div
                class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hs-line-soft)] pt-2 text-xs"
              >
                {#if selectedUserResult.userStandout !== null || selectedUserResult.oppStandout !== null}
                  <div class="flex flex-wrap gap-x-5 gap-y-1.5">
                    {#if selectedUserResult.userStandout !== null}
                      <span>
                        <strong class="text-[var(--hs-ink)]"
                          >{selectedUserResult.userStandout.displayName}</strong
                        >
                        <span class="ml-1 font-mono text-[0.7rem] text-[var(--hs-muted)]">
                          {formatStandout(selectedUserResult.userStandout)}
                        </span>
                      </span>
                    {/if}
                    {#if selectedUserResult.oppStandout !== null}
                      <span>
                        <strong class="text-[var(--hs-ink)]"
                          >{selectedUserResult.oppStandout.displayName}</strong
                        >
                        <span class="ml-1 font-mono text-[0.7rem] text-[var(--hs-muted)]">
                          {formatStandout(selectedUserResult.oppStandout)}
                        </span>
                      </span>
                    {/if}
                  </div>
                {:else}
                  <span class="text-[var(--hs-muted)]">
                    Score only — no player box score recorded for this saved game.
                  </span>
                {/if}
              </div>
            {/if}
          </section>
        {/key}
      {/if}

      {#snippet footer()}
        <div class="hs-gd-legend">
          <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--hs-muted)]">
            <span
              >Record <strong class="hs-mono-num text-[var(--hs-ink)]"
                >{record.wins}–{record.losses}</strong
              ></span
            >
            <span
              >L10 <strong class="hs-mono-num text-[var(--hs-ink)]"
                >{lastTen.total > 0
                  ? `${String(lastTen.wins)}–${String(lastTen.losses)}`
                  : '—'}</strong
              ></span
            >
            <span
              >Streak <strong class="hs-mono-num text-[var(--hs-ink)]">{streakLabel}</strong></span
            >
            <span>
              Deadline
              <strong
                class={[
                  'hs-mono-num',
                  pacing.atLastChance ? 'text-[#fcd34d]' : 'text-[var(--hs-ink)]',
                ]}
              >
                {pacing.afterDeadline
                  ? 'Passed'
                  : pacing.atLastChance
                    ? 'Open (G51)'
                    : `${String(pacing.gamesLeftToLastChance)}G left`}
              </strong>
            </span>
          </div>
          <div
            class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] font-semibold text-[var(--hs-muted)]"
          >
            <span class="hs-gd-key"><i style="background:var(--bcast-home,#0d4b8c)"></i>Home</span>
            <span class="hs-gd-key"><i style="background:var(--bcast-away,#8c1631)"></i>Away</span>
            <span class="hs-gd-key"
              ><i style="background:transparent;border:2px solid var(--hs-signal)"></i>Next</span
            >
            <span class="hs-gd-key"><i style="background:var(--hs-good)"></i>W</span>
            <span class="hs-gd-key"><i style="background:var(--hs-bad)"></i>L</span>
          </div>
        </div>
      {/snippet}
    </SeasonSimSurface>
  {:else if run.phase === 'playoffs' && playoffs !== null}
    <Panel
      as="section"
      padding="md"
      class={[
        'hs-glass grid min-w-0 gap-3',
        userIsChampion ? 'hs-gd-champion border-t-2 border-t-[var(--hs-gold)]' : 'hs-glass-rim',
      ]}
    >
      {#if userIsChampion}
        <div class="hs-gd-confetti" aria-hidden="true">
          {#each CHAMPION_CONFETTI as piece, index (index)}
            <i
              data-tone={piece.tone}
              style={`--x:${String(piece.x)}%;--delay:${String(piece.delay)}ms;--dur:${String(piece.duration)}ms;--rot:${String(piece.rotate)}deg;--drift:${String(piece.drift)}px;`}
            ></i>
          {/each}
        </div>
      {/if}
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="grid min-w-0 gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold text-[var(--hs-muted)]">
              Postseason · {run.seasonKey}
            </span>
            {#if userIsChampion}
              <span
                class="hs-gold-seal inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold"
              >
                <Trophy size={13} class="hs-gold-text" aria-hidden="true" /> NBA Champion
              </span>
            {:else if userEliminatedRound !== null}
              <Badge tone="negative">Eliminated · {userEliminatedRound}</Badge>
            {:else if playoffs.userFinish === 'missed'}
              <Badge tone="neutral">Missed playoffs</Badge>
            {:else if userLatestSeries !== null}
              <Badge tone="primary">
                {roundNameOf(userLatestSeries.round, playoffs.totalRounds)}
              </Badge>
            {/if}
          </div>

          <h2
            class={[
              'm-0 font-display text-2xl leading-none font-extrabold uppercase sm:text-3xl',
              userIsChampion && 'hs-gd-champion-title',
            ]}
          >
            {#if userIsChampion}
              {userTeam.displayName} win the title
            {:else if championTeam !== null}
              {championTeam.displayName} win the Finals
            {:else if userLatestSeries !== null && playoffs.userFinish === null}
              {@const oppId =
                userLatestSeries.highTeamId === run.userTeamId
                  ? userLatestSeries.lowTeamId
                  : userLatestSeries.highTeamId}
              {@const userWins = seriesWinsFor(userLatestSeries, run.userTeamId)}
              {@const oppWins = seriesWinsFor(userLatestSeries, oppId)}
              {userTeam.abbreviation} vs {teamOf(oppId).abbreviation} · {userWins}–{oppWins}
            {:else}
              Playoff bracket
            {/if}
          </h2>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          {#if playoffs.championTeamId === null}
            <Button
              tone="secondary"
              size="sm"
              loading={controller.busy}
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simPlayoffGame()}
            >
              <Play size={14} aria-hidden="true" /> Sim next game
            </Button>
          {/if}
          <Button tone="ghost" size="sm" onclick={() => controller.setTab('league')}>
            League &amp; history <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {#if userLatestSeries === null && playoffs.userFinish === 'missed'}
        <Alert tone="info" title="Out of the postseason">
          {userTeam.displayName} finished {record.wins}–{record.losses} and missed the bracket. Sim the
          postseason to reach the lottery and draft.
        </Alert>
      {/if}
    </Panel>

    <div class="min-w-0 max-w-full">
      <HotSeatBracket
        teams={run.teams}
        seasonKey={run.seasonKey}
        userTeamId={run.userTeamId}
        {playoffs}
        selectedSeriesId={activeSeries?.seriesId ?? null}
        onSeriesSelect={handleSelectBracketSeries}
        ariaLabel={`${run.seasonKey} playoff bracket`}
      />
    </div>

    {#if activeSeries !== null}
      {@const highTeam = teamOf(activeSeries.highTeamId)}
      {@const lowTeam = teamOf(activeSeries.lowTeamId)}
      {@const highWins = seriesWinsFor(activeSeries, activeSeries.highTeamId)}
      {@const lowWins = seriesWinsFor(activeSeries, activeSeries.lowTeamId)}
      <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2.5">
            <span class={['shrink-0', isDarkLogoTeam(highTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo team={teamIdentityOf(highTeam)} seasonKey={run.seasonKey} size="sm" />
            </span>
            <div class="min-w-0">
              <span class="block text-xs font-semibold text-[var(--hs-muted)]">
                {roundNameOf(activeSeries.round, playoffs.totalRounds)}
              </span>
              <h3 class="m-0 font-display text-xl leading-none font-extrabold uppercase">
                ({activeSeries.highSeed}) {highTeam.abbreviation}
                {highWins}–{lowWins}
                {lowTeam.abbreviation} ({activeSeries.lowSeed})
              </h3>
            </div>
            <span class={['shrink-0', isDarkLogoTeam(lowTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo team={teamIdentityOf(lowTeam)} seasonKey={run.seasonKey} size="sm" />
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            {#if activeSeriesWinnerId !== null}
              {#key `${activeSeries.seriesId}:${activeSeriesWinnerId}`}
                <span
                  class="hs-gd-advances"
                  data-user={activeSeriesWinnerId === run.userTeamId ? 'true' : undefined}
                >
                  <Badge tone={activeSeriesWinnerId === run.userTeamId ? 'positive' : 'neutral'}>
                    {teamOf(activeSeriesWinnerId).abbreviation} advances
                  </Badge>
                </span>
              {/key}
            {:else if activeSeriesNextVenue !== null}
              <span class="text-xs font-semibold text-[var(--hs-muted)]">
                Next: G{activeSeriesNextVenue.ordinal} · {activeSeriesNextVenue.awayTeam
                  .abbreviation} @ {activeSeriesNextVenue.homeTeam.abbreviation}
              </span>
            {/if}
          </div>
        </div>

        {#if activeSeriesRecap.length === 0}
          <p class="m-0 text-xs text-[var(--hs-muted)]">
            No games played in this series yet. Select Sim next game to tip off Game 1.
          </p>
        {:else}
          <SeriesRecap
            games={activeSeriesRecap}
            label={`${highTeam.abbreviation} vs ${lowTeam.abbreviation} series results`}
            onselect={(gameNumber) => openPlayoffGameBoxScore(activeSeries, gameNumber)}
          />
          <p class="m-0 text-[0.7rem] text-[var(--hs-muted)]">
            Select any game to open its box score.
          </p>
        {/if}
      </Panel>
    {/if}
  {:else}
    <Panel as="section" padding="md" class="hs-glass grid min-w-0 gap-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-xs font-semibold text-[var(--hs-muted)]">
            {phaseLabel(run.phase)} · {run.seasonKey}
          </p>
          <h2 class="m-0 font-display text-2xl font-extrabold uppercase">
            Season record {record.wins}–{record.losses}
          </h2>
        </div>
        <Button tone="ghost" size="sm" onclick={() => controller.setTab('league')}>
          League &amp; history <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
      {#if playoffs !== null && playoffs.series.length > 0}
        <HotSeatBracket
          teams={run.teams}
          seasonKey={run.seasonKey}
          userTeamId={run.userTeamId}
          {playoffs}
          selectedSeriesId={activeSeries?.seriesId ?? null}
          onSeriesSelect={handleSelectBracketSeries}
          ariaLabel={`${run.seasonKey} playoff bracket`}
        />
      {/if}
    </Panel>
  {/if}
</div>

<DialogShell
  open={boxModal !== null}
  onOpenChange={(open) => {
    if (!open) boxModal = null;
  }}
  layout="center"
  size="xl"
  contentClass="hs-dialog hs-theme"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close box score"
>
  {#snippet header()}
    {#if boxModal !== null}
      <div>
        <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">{boxModal.gameLabel}</p>
        <h3 class="m-0 font-display text-2xl font-extrabold uppercase">
          {boxModal.awayTeam.displayName} @ {boxModal.homeTeam.displayName}
        </h3>
      </div>
    {/if}
  {/snippet}
  {#if boxModal !== null}
    <HotSeatBoxScore
      awayTeam={boxModal.awayTeam}
      homeTeam={boxModal.homeTeam}
      awayPoints={boxModal.awayPoints}
      homePoints={boxModal.homePoints}
      overtimePeriods={boxModal.overtimePeriods}
      userTeamId={run.userTeamId}
      seasonKey={run.seasonKey}
      gameLabel={boxModal.gameLabel}
      boxScore={boxModal.boxScore}
    />
  {/if}
</DialogShell>

<style>
  /* Hide duplicate placeholder abbreviation squares inside calendar tiles until real art loads. */
  .hs-gd :global(.game .g-logo .team-logo:not([data-loaded='true']) .team-logo-fallback) {
    display: none;
  }

  .hs-gd :global(.season-sim-surface) {
    gap: 0.45rem;
  }

  .hs-gd :global(.sim-strip) {
    padding: 0.58rem 0.78rem;
    gap: 0.5rem 0.75rem;
    border-color: var(--hs-line);
    border-top: 2px solid color-mix(in oklab, var(--hs-rim) 78%, rgb(255 255 255 / 0.14));
    border-radius: 0.4rem;
    background: var(--hs-surface-1);
  }

  .hs-gd :global(.sim-title) {
    font-size: clamp(1.12rem, 2.2vw, 1.38rem);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
  }

  .hs-gd :global(.sim-eyebrow) {
    font-family: var(--font-sans);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.03em;
    color: var(--hs-muted);
    text-transform: none;
  }

  .hs-gd :global(.sim-actions) {
    gap: 0.3rem;
  }

  .hs-gd :global(.sim-actions .ui-btn) {
    min-height: 2rem;
    padding-inline: 0.58rem;
    font-size: 0.76rem;
    white-space: nowrap;
  }

  .hs-gd-crests {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
  }

  .hs-gd-crest-sep {
    font-family: var(--font-display);
    font-size: 0.85rem;
    font-weight: 800;
    color: var(--hs-muted);
    line-height: 1;
  }

  .hs-gd-deadline {
    display: grid;
    gap: 0.4rem;
    padding: 0.62rem 0.78rem;
    border: 1px solid rgb(245 158 11 / 0.58);
    border-radius: 0.35rem;
    background: linear-gradient(90deg, rgb(245 158 11 / 0.16) 0%, rgb(245 158 11 / 0.07) 100%);
  }

  .hs-gd-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.85rem;
    min-width: 0;
    padding: 0.42rem 0.72rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.32rem;
    background: rgb(14 16 22 / 0.78);
  }

  .hs-gd-bar-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.42rem;
    min-width: 0;
  }

  .hs-gd-bar-label {
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--hs-muted);
  }

  .hs-gd-box-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.28rem;
    min-height: 1.65rem;
    padding: 0.15rem 0.48rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.22rem;
    background: rgb(255 255 255 / 0.04);
    color: var(--hs-ink);
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    transition:
      border-color 120ms ease,
      background-color 120ms ease;
  }

  .hs-gd-box-btn:hover {
    border-color: var(--hs-line-strong);
    background: rgb(255 255 255 / 0.09);
  }

  .hs-gd-box-btn:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-gd-form-pill {
    display: inline-grid;
    place-items: center;
    width: 1.24rem;
    height: 1.24rem;
    border-radius: 0.18rem;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 800;
    line-height: 1;
  }

  .hs-gd-form-pill[data-won='true'] {
    background: color-mix(in oklab, var(--hs-good) 22%, transparent);
    color: #4ade80;
    border: 1px solid color-mix(in oklab, var(--hs-good) 50%, transparent);
  }

  .hs-gd-form-pill[data-won='false'] {
    background: color-mix(in oklab, var(--hs-bad) 20%, transparent);
    color: #f87171;
    border: 1px solid color-mix(in oklab, var(--hs-bad) 46%, transparent);
  }

  .hs-gd-form-pill {
    animation: hs-gd-pill-in 220ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  }

  @keyframes hs-gd-pill-in {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  .hs-gd-stat-pair {
    font-size: 0.74rem;
    color: var(--hs-muted);
    font-variant-numeric: tabular-nums;
  }

  .hs-gd-stat-pair strong {
    margin-left: 0.2rem;
    color: var(--hs-ink);
  }

  .hs-gd-last-wl {
    display: inline-flex;
    align-items: center;
    padding: 0.1rem 0.34rem;
    border-radius: 0.18rem;
    font-family: var(--font-mono);
    font-size: 0.66rem;
    font-weight: 800;
    line-height: 1.1;
  }

  .hs-gd-last-wl[data-won='true'] {
    background: var(--hs-good);
    color: #07140b;
  }

  .hs-gd-last-wl[data-won='false'] {
    background: var(--hs-bad);
    color: #ffffff;
  }

  .hs-gd-inspector {
    display: grid;
    gap: 0.55rem;
    padding: 0.72rem 0.85rem;
    border: 1px solid color-mix(in oklab, var(--hs-rim) 50%, var(--hs-line));
    border-radius: 0.35rem;
    background: linear-gradient(
      135deg,
      color-mix(in oklab, var(--hs-surface-2) 92%, var(--hs-rim) 8%) 0%,
      var(--hs-surface-1) 100%
    );
  }

  .hs-gd-close-btn {
    display: grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.25rem;
    background: transparent;
    color: var(--hs-muted);
    cursor: pointer;
  }

  .hs-gd-close-btn:hover {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
  }

  .hs-gd-close-btn:focus-visible {
    outline: 2px solid var(--hs-rim);
    outline-offset: 2px;
  }

  .hs-gd-legend {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 0.9rem;
    padding: 0.45rem 0.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.28rem;
    background: rgb(10 12 16 / 0.7);
  }

  .hs-gd-key {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }

  .hs-gd-key i {
    display: inline-block;
    width: 0.58rem;
    height: 0.58rem;
    border-radius: 0.12rem;
  }

  @media (max-width: 640px) {
    .hs-gd :global(.sim-strip) {
      padding: 0.48rem 0.6rem;
      gap: 0.4rem;
    }

    .hs-gd :global(.sim-head) {
      gap: 0.48rem;
    }

    .hs-gd :global(.sim-title) {
      font-size: 1.02rem;
    }

    .hs-gd :global(.sim-actions) {
      gap: 0.28rem;
      width: 100%;
    }

    .hs-gd :global(.sim-actions .ui-btn) {
      min-height: 2.15rem;
      padding-inline: 0.48rem;
      font-size: 0.72rem;
    }

    .hs-gd-crests :global(.team-logo[data-size='sm']) {
      width: 1.45rem;
      height: 1.45rem;
    }

    .hs-gd-bar {
      padding: 0.38rem 0.55rem;
      gap: 0.32rem 0.6rem;
    }

    .hs-gd-bar-last {
      width: 100%;
      border-top: 1px solid var(--hs-line-soft);
      padding-top: 0.32rem;
    }

    .hs-gd-box-btn {
      margin-left: auto;
    }

    .hs-gd-close-btn {
      width: 2.5rem;
      height: 2.5rem;
    }
  }

  /* Result stamp: the newest game lands with a W/L flash on the form bar. */
  .hs-gd-last-fresh {
    --hs-gd-flash: var(--hs-good);
    margin: -0.1rem -0.3rem;
    padding: 0.1rem 0.3rem;
    border-radius: 0.28rem;
    animation: hs-gd-last-in 560ms var(--hs-ease-out) backwards;
  }

  .hs-gd-last-fresh[data-won='false'] {
    --hs-gd-flash: var(--hs-bad);
  }

  .hs-gd-bar-last .hs-gd-last-wl,
  .hs-gd-inspector .hs-gd-last-wl {
    animation: hs-gd-stamp-in 420ms cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
  }

  .hs-gd-last-score {
    display: inline-block;
    animation: hs-gd-score-in 420ms var(--hs-ease-out) backwards;
  }

  .hs-gd-stat-pair strong[data-hot='true'] {
    animation: hs-gd-streak-hot 1.8s ease-in-out infinite alternate;
  }

  .hs-gd-advances {
    display: inline-flex;
    animation: hs-gd-advance-in 440ms cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
  }

  .hs-gd-advances[data-user='true'] {
    filter: drop-shadow(0 0 10px rgb(46 201 113 / 0.42));
  }

  /* Title celebration: golden sheen and a one-time confetti burst. */
  :global(.hs-gd-champion) {
    position: relative;
    overflow: hidden;
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.08),
      0 0 0 1px color-mix(in oklab, var(--hs-gold) 30%, transparent);
  }

  .hs-gd-champion-title {
    color: var(--hs-gold-bright);
    text-shadow: 0 0 28px rgb(230 179 75 / 0.38);
    animation: hs-gd-champion-title-in 680ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
  }

  .hs-gd-confetti {
    position: absolute;
    inset: 0;
    z-index: 1;
    overflow: hidden;
    pointer-events: none;
  }

  .hs-gd-confetti i {
    position: absolute;
    top: -0.9rem;
    left: var(--x);
    width: 0.42rem;
    height: 0.9rem;
    border-radius: 1px;
    opacity: 0;
    animation: hs-gd-confetti-fall var(--dur) cubic-bezier(0.2, 0.6, 0.35, 1) var(--delay) forwards;
  }

  .hs-gd-confetti i[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }

  .hs-gd-confetti i[data-tone='team'] {
    background: var(--hs-rim);
  }

  .hs-gd-confetti i[data-tone='ink'] {
    background: var(--hs-ink);
  }

  @keyframes hs-gd-last-in {
    0% {
      opacity: 0;
      transform: translateY(5px) scale(0.96);
      background-color: transparent;
      box-shadow: none;
    }
    38% {
      opacity: 1;
      transform: translateY(0) scale(1.03);
      background-color: color-mix(in oklab, var(--hs-gd-flash) 26%, transparent);
      box-shadow: 0 0 0 1px color-mix(in oklab, var(--hs-gd-flash) 48%, transparent);
    }
    100% {
      opacity: 1;
      transform: none;
      background-color: transparent;
      box-shadow: none;
    }
  }

  @keyframes hs-gd-stamp-in {
    0% {
      opacity: 0;
      transform: scale(1.9) rotate(-9deg);
    }
    58% {
      opacity: 1;
      transform: scale(0.93) rotate(2deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-gd-score-in {
    from {
      opacity: 0.4;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-gd-streak-hot {
    from {
      text-shadow: 0 0 0 transparent;
    }
    to {
      text-shadow: 0 0 12px color-mix(in oklab, var(--hs-good) 72%, transparent);
    }
  }

  @keyframes hs-gd-advance-in {
    0% {
      opacity: 0;
      transform: scale(1.35) rotate(-2deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes hs-gd-champion-title-in {
    0% {
      opacity: 0;
      transform: translateY(8px) scale(0.96);
      letter-spacing: 0.08em;
    }
    100% {
      opacity: 1;
      transform: none;
      letter-spacing: normal;
    }
  }

  @keyframes hs-gd-confetti-fall {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) rotate(0deg);
    }
    10% {
      opacity: 1;
    }
    78% {
      opacity: 1;
    }
    100% {
      opacity: 0;
      transform: translate3d(var(--drift), 14rem, 0) rotate(var(--rot));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-gd-last-fresh,
    .hs-gd-bar-last .hs-gd-last-wl,
    .hs-gd-inspector .hs-gd-last-wl,
    .hs-gd-last-score,
    .hs-gd-stat-pair strong[data-hot='true'],
    .hs-gd-advances,
    .hs-gd-champion-title,
    .hs-gd-confetti i {
      animation: none !important;
    }

    .hs-gd-confetti {
      display: none;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-gd :global(.season-sim-surface) {
      gap: 0.549rem;
    }
    .hs-gd :global(.sim-strip) {
      padding: 0.7076rem 0.9516rem;
      gap: 0.61rem 0.915rem;
    }
    .hs-gd :global(.sim-eyebrow) {
      font-size: 0.8731rem;
    }
    .hs-gd :global(.sim-actions) {
      gap: 0.366rem;
    }
    .hs-gd :global(.sim-actions .ui-btn) {
      padding-inline: 0.7076rem;
      font-size: 0.9272rem;
    }
    .hs-gd-crests {
      gap: 0.3416rem;
    }
    .hs-gd-crest-sep {
      font-size: 1.037rem;
    }
    .hs-gd-deadline {
      gap: 0.488rem;
      padding: 0.7564rem 0.9516rem;
    }
    .hs-gd-bar {
      gap: 0.488rem 1.037rem;
      padding: 0.5124rem 0.8784rem;
    }
    .hs-gd-bar-group {
      gap: 0.5124rem;
    }
    .hs-gd-bar-label {
      font-size: 0.9144rem;
    }
    .hs-gd-box-btn {
      gap: 0.3416rem;
      padding: 0.183rem 0.5856rem;
      font-size: 0.9144rem;
    }
    .hs-gd-form-pill {
      font-size: 0.8382rem;
    }
    .hs-gd-stat-pair {
      font-size: 0.9398rem;
    }
    .hs-gd-last-wl {
      padding: 0.122rem 0.4148rem;
      font-size: 0.8382rem;
    }
    .hs-gd-inspector {
      gap: 0.671rem;
      padding: 0.8784rem 1.037rem;
    }
    .hs-gd-close-btn {
      width: 2.79rem;
      height: 2.79rem;
    }
    .hs-gd-legend {
      gap: 0.488rem 1.098rem;
      padding: 0.549rem 0.854rem;
    }
    .hs-gd-key {
      gap: 0.366rem;
    }
    .hs-gd-last-fresh {
      padding: 0.122rem 0.366rem;
    }
  }
</style>
