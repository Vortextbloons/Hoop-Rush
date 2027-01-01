<script lang="ts">
  import type { UniverseGameSummary, UniverseState, FranchiseUniverseTeam, LeaguePlayoffSeries } from '@hoop-rush/data-contracts';
  import { seriesWinnerOf } from '@hoop-rush/engine';
  import { AlertTriangle, ArrowRight, BarChart3, FastForward, Play, Trophy, X } from '@lucide/svelte';
  import TeamLogo from '#lib/components/TeamLogo.svelte';
  import type { BracketSeries } from '#lib/components/basketball/playoff-bracket.js';
  import SeasonSimSurface from '#lib/components/basketball/SeasonSimSurface.svelte';
  import SeriesRecap from '#lib/components/screens/SeriesRecap.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import type { SeriesRecapGame } from '#lib/components/ui/types.js';
  import FranchiseUniverseBoxScoreDialog from './FranchiseUniverseBoxScoreDialog.svelte';
  import type { UniverseBoxScoreModalPayload } from './universe-box-score.js';
  import FranchiseUniverseBracket from './FranchiseUniverseBracket.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    buildUniverseGameDayModel,
    universeFormatStandout as formatStandout,
    universeRecordText,
    universeStandoutOf as standoutOf,
    universeTeamOf,
  } from './universe-game-day-model.js';
  import { isDarkLogoTeam, phaseLabel, playoffFinishLabel, teamIdentityOf } from './universe-presentation.js';
  import { rebuildRushRivalryForState } from './variants/rebuild-rush/rebuild-rush-presentation.js';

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

  let { run, showCalendar = true }: { run: UniverseState; showCalendar?: boolean } = $props();

  const controller = useUniverseController();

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

  const {
    teamById,
    userTeam,
    record,
    pacing,
    calendar,
    teamRecords,
    seedByTeamId,
    playoffSummaryByKey,
    selectedEntry,
    selectedSummary,
    calendarGames,
    nextAwayTeam,
    nextHomeTeam,
    selectedOpponent,
    selectedUserResult,
    nextStorylines,
    selectedStorylines,
    simLatest,
    simEyebrow,
    simTitle,
    selectedCrossesDeadline,
  } = $derived(
    buildUniverseGameDayModel({ run, standings: controller.standings, busy: controller.busy, selectedEntryKey, inspectorDismissed }),
  );

  const rivalry = $derived(rebuildRushRivalryForState(run));
  const nextIsRivalry = $derived(
    rivalry !== null &&
      nextAwayTeam !== null &&
      nextHomeTeam !== null &&
      (nextAwayTeam.teamId === rivalry.teamId || nextHomeTeam.teamId === rivalry.teamId),
  );

  function teamOf(teamId: string): FranchiseUniverseTeam {
    return universeTeamOf(teamById, teamId);
  }

  function recordText(teamId: string): string {
    return universeRecordText(teamRecords, teamId);
  }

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

  function seriesWinsFor(series: LeaguePlayoffSeries, teamId: string): number {
    return series.games.filter((game) => game.winnerTeamId === teamId).length;
  }

  const userLatestSeries = $derived.by((): LeaguePlayoffSeries | null => {
    if (playoffs === null) return null;
    const matches = playoffs.series.filter((entry) => entry.highTeamId === run.userTeamId || entry.lowTeamId === run.userTeamId);
    return matches.at(-1) ?? null;
  });

  /** True while your own series is still undecided — the only state where "Sim series" applies. */
  const userSeriesLive = $derived(
    userLatestSeries !== null && playoffs?.userFinish === null && seriesWinnerOf(userLatestSeries, 4) === null,
  );

  const userEliminatedRound = $derived.by((): string | null => {
    if (playoffs === null || userIsChampion) return null;
    if (playoffs.userFinish === null || playoffs.userFinish === 'missed') return null;
    return playoffFinishLabel(playoffs.userFinish);
  });

  let selectedSeriesId = $state<string | null>(null);
  const activeSeries = $derived.by((): LeaguePlayoffSeries | null => {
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
      activeSeries.highTeamId === run.userTeamId || activeSeries.lowTeamId === run.userTeamId ? run.userTeamId : activeSeries.highTeamId;
    return activeSeries.games.map((game) => {
      const summary =
        playoffSummaryByKey.get(game.gameId) ?? playoffSummaryByKey.get(`${activeSeries.seriesId}|${String(game.gameOrdinal)}`) ?? null;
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

  const activeSeriesWinnerId = $derived(activeSeries === null ? null : seriesWinnerOf(activeSeries, 4));
  const activeSeriesNextVenue = $derived.by(() => {
    if (activeSeries === null || activeSeriesWinnerId !== null) return null;
    const ordinal = activeSeries.games.length + 1;
    if (ordinal > 7) return null;
    const highHome = [1, 2, 5, 7].includes(ordinal);
    const homeTeamId = highHome ? activeSeries.highTeamId : activeSeries.lowTeamId;
    return {
      ordinal,
      homeTeam: teamOf(homeTeamId),
      awayTeam: teamOf(homeTeamId === activeSeries.highTeamId ? activeSeries.lowTeamId : activeSeries.highTeamId),
    };
  });

  function handleSelectBracketSeries(entry: BracketSeries): void {
    selectedSeriesId = entry.seriesId;
  }

  // Box score modal state
  let boxModal = $state<UniverseBoxScoreModalPayload | null>(null);

  function openSummaryBoxScore(game: UniverseGameSummary, gameLabel: string): void {
    boxModal = {
      awayTeam: teamOf(game.awayTeamId),
      homeTeam: teamOf(game.homeTeamId),
      awayPoints: game.awayPoints,
      homePoints: game.homePoints,
      overtimePeriods: game.overtimePeriods,
      gameLabel,
      boxScore: game.boxScore ?? null,
      coachingNotes: game.coachingNotes ?? [],
    };
  }

  function openPlayoffGameBoxScore(series: LeaguePlayoffSeries, gameOrdinal: number): void {
    const game = series.games.find((entry) => entry.gameOrdinal === gameOrdinal);
    if (game === undefined || playoffs === null) return;
    const summary =
      playoffSummaryByKey.get(game.gameId) ?? playoffSummaryByKey.get(`${series.seriesId}|${String(game.gameOrdinal)}`) ?? null;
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
      {showCalendar}
    >
      {#snippet headerLead()}
        {#if nextAwayTeam !== null && nextHomeTeam !== null}
          <div class="hs-gd-crests" aria-hidden="true">
            <span class={['shrink-0', isDarkLogoTeam(nextAwayTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo team={teamIdentityOf(nextAwayTeam)} seasonKey={run.seasonKey} size="sm" eager />
            </span>
            <span class="text-[var(--hs-dim)] hs-type-micro">@</span>
            <span class={['shrink-0', isDarkLogoTeam(nextHomeTeam.teamId) && 'hs-logo-plate']}>
              <TeamLogo team={teamIdentityOf(nextHomeTeam)} seasonKey={run.seasonKey} size="sm" eager />
            </span>
          </div>
        {:else}
          <span class={['shrink-0', isDarkLogoTeam(userTeam.teamId) && 'hs-logo-plate']}>
            <TeamLogo team={teamIdentityOf(userTeam)} seasonKey={run.seasonKey} size="sm" eager />
          </span>
        {/if}
      {/snippet}

      {#snippet simActions()}
        {#if pacing.atLastChance}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy && !controller.batchSimulating}
            disabled={controller.busy || controller.batchSimulating}
            onclick={() => void controller.closeDeadlineAndSim()}
          >
            <FastForward size={13} aria-hidden="true" /> Close deadline &amp; sim
          </Button>
          <Button tone="ghost" size="sm" onclick={() => controller.openFrontOffice('trade')}>
            Trade <ArrowRight size={12} aria-hidden="true" />
          </Button>
        {:else if pacing.beforeDeadline}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy && !controller.batchSimulating}
            disabled={controller.busy || controller.batchSimulating}
            onclick={() => void controller.advanceRegularGame()}
          >
            <Play size={13} aria-hidden="true" /> Sim 1
          </Button>
          {#if pacing.gamesLeftToLastChance > 1}
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(pacing.gamesPlayed + Math.min(5, pacing.gamesLeftToLastChance))}
            >
              <FastForward size={13} aria-hidden="true" /> Sim {Math.min(5, pacing.gamesLeftToLastChance)}
            </Button>
          {/if}
          {#if pacing.gamesLeftToLastChance > 5}
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(pacing.gamesPlayed + Math.min(10, pacing.gamesLeftToLastChance))}
            >
              <FastForward size={13} aria-hidden="true" /> Sim {Math.min(10, pacing.gamesLeftToLastChance)}
            </Button>
          {/if}
          {#if pacing.gamesLeftToLastChance > 1}
            <Button
              tone="ghost"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simToDeadline()}
            >
              <FastForward size={13} aria-hidden="true" /> Deadline ({pacing.gamesLeftToLastChance}G)
            </Button>
          {/if}
          <Button tone="ghost" size="sm" onclick={() => controller.openFrontOffice('trade')}>
            Trade <ArrowRight size={12} aria-hidden="true" />
          </Button>
        {:else if !pacing.atLastChance}
          <Button
            tone="primary"
            size="sm"
            loading={controller.busy && !controller.batchSimulating}
            disabled={controller.busy || controller.batchSimulating || pacing.gamesLeftToSeasonEnd === 0}
            onclick={() => void controller.advanceRegularGame()}
          >
            <Play size={13} aria-hidden="true" /> Sim 1
          </Button>
          {#if pacing.gamesLeftToSeasonEnd > 1}
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(pacing.gamesPlayed + Math.min(5, pacing.gamesLeftToSeasonEnd))}
            >
              <FastForward size={13} aria-hidden="true" /> Sim {Math.min(5, pacing.gamesLeftToSeasonEnd)}
            </Button>
          {/if}
          {#if pacing.gamesLeftToSeasonEnd > 5}
            <Button
              tone="secondary"
              size="sm"
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.simRegularToSlot(pacing.gamesPlayed + Math.min(10, pacing.gamesLeftToSeasonEnd))}
            >
              <FastForward size={13} aria-hidden="true" /> Sim {Math.min(10, pacing.gamesLeftToSeasonEnd)}
            </Button>
          {/if}
          {#if pacing.gamesLeftToSeasonEnd > 1}
            <Button
              tone="ghost"
              size="sm"
              disabled={controller.busy || controller.batchSimulating || pacing.gamesLeftToSeasonEnd === 0}
              onclick={() => void controller.finishRegularSeason()}
            >
              <FastForward size={13} aria-hidden="true" /> Season ({pacing.gamesLeftToSeasonEnd}G)
            </Button>
          {/if}
        {/if}
      {/snippet}

      {#snippet aboveCalendar()}
        {#if pacing.atLastChance}
          <div class="hs-gd-deadline grid hs-type-body font-bold" role="status">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <strong class="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--hs-warn-ink)] uppercase">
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
              Make final deals before G{pacing.deadlineGame}, or use <strong>Close deadline</strong> in the header above to lock trades and sim
              ahead.
            </p>
          </div>
        {/if}
        {#if nextIsRivalry && rivalry !== null}
          <div class="hs-gd-storylines" role="note" aria-label="Rivalry game">
            <span class="hs-label text-[var(--hs-rim-text)]">Rivalry game</span>
            <p class="m-0 text-xs text-[var(--hs-muted)]">
              {rivalry.teamName}{#if rivalry.franchisePlayerName !== null}
                · Franchise player: <strong class="text-[var(--hs-ink)]">{rivalry.franchisePlayerName}</strong>{/if}
            </p>
          </div>
        {/if}
        {#if nextStorylines.length > 0}
          <div class="hs-gd-storylines" role="note" aria-label="Next game storylines">
            <span class="hs-label text-[var(--hs-rim-text)]">Tonight</span>
            {#each nextStorylines as line (line)}
              <p class="m-0 text-xs text-[var(--hs-muted)]">{line}</p>
            {/each}
          </div>
        {/if}
        <!-- Form / L10 / streak / last result live in the marquee above the
             schedule; repeating them here only pushed the calendar down. -->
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
                  <span class="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--hs-muted)]">
                    <span>
                      {selectedEntry.dateLabel} · Game {selectedEntry.slot} of {pacing.totalGames} · {selectedEntry.isHome
                        ? 'Home'
                        : 'Away'}
                    </span>
                    {#if rivalry !== null && selectedOpponent.teamId === rivalry.teamId}
                      <Badge tone="accent">Rivalry game</Badge>
                    {/if}
                  </span>
                  <h3 class="m-0 truncate font-display text-2xl leading-none font-extrabold uppercase">
                    {selectedEntry.isHome ? 'vs' : '@'}
                    {selectedOpponent.displayName}
                  </h3>
                  {#if rivalry !== null && selectedOpponent.teamId === rivalry.teamId && rivalry.franchisePlayerName !== null}
                    <span class="text-[0.68rem] font-semibold text-[var(--hs-rim-text)]">
                      Franchise player: {rivalry.franchisePlayerName}
                    </span>
                  {/if}
                  {#if selectedUserResult !== null}
                    <div class="mt-0.5 flex flex-wrap items-baseline gap-2">
                      <span
                        class="hs-gd-last-wl inline-grid place-items-center rounded-full font-mono font-extrabold"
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
                      <strong class="text-[var(--hs-ink)]">
                        {recordText(selectedOpponent.teamId)}
                      </strong>
                      {#if seedByTeamId.get(selectedOpponent.teamId) !== undefined}
                        (#{seedByTeamId.get(selectedOpponent.teamId)})
                      {/if}
                    </p>
                  {/if}
                  {#if selectedStorylines.length > 0}
                    <div class="mt-1.5 grid gap-0.5" aria-label="Matchup storylines">
                      {#each selectedStorylines as line (line)}
                        <p class="m-0 text-xs text-[var(--hs-rim-text)]">{line}</p>
                      {/each}
                    </div>
                  {/if}
                  {#if selectedSummary?.coachingNotes !== undefined && selectedSummary.coachingNotes.length > 0}
                    <div class="mt-2 grid gap-1" aria-label="Coach's corner">
                      <span class="hs-label text-[var(--hs-muted)]">Coach's corner</span>
                      {#each selectedSummary.coachingNotes as note (`${note.teamId}-${note.headline}`)}
                        <p class="m-0 text-xs text-[var(--hs-muted)]">
                          <strong class="text-[var(--hs-ink)]">{note.headline}.</strong>
                          {note.detail}
                        </p>
                      {/each}
                    </div>
                  {/if}
                </div>
                <span class={['shrink-0', isDarkLogoTeam(selectedOpponent.teamId) && 'hs-logo-plate']}>
                  <TeamLogo team={teamIdentityOf(selectedOpponent)} seasonKey={run.seasonKey} size="md" />
                </span>
              </div>

              <div class="flex flex-wrap items-center gap-1.5">
                {#if selectedSummary !== null}
                  <Button
                    tone="primary"
                    size="sm"
                    onclick={() => openSummaryBoxScore(selectedSummary, `G${String(selectedEntry.slot)} · ${selectedEntry.dateLabel}`)}
                  >
                    <BarChart3 size={14} aria-hidden="true" /> Box score
                  </Button>
                {:else if selectedEntry.isNextGame}
                  {#if pacing.atLastChance}
                    <Button tone="primary" size="sm" onclick={() => controller.openFrontOffice('trade')}>
                      Open Trade Room <ArrowRight size={13} aria-hidden="true" />
                    </Button>
                  {:else}
                    <Button
                      tone="primary"
                      size="sm"
                      disabled={controller.busy || controller.batchSimulating}
                      onclick={() => void controller.advanceRegularGame()}
                    >
                      <Play size={14} aria-hidden="true" /> Sim next game
                    </Button>
                  {/if}
                {:else if selectedEntry.playedGame === null && selectedEntry.slot > pacing.gamesPlayed}
                  {#if pacing.atLastChance}
                    <Button tone="primary" size="sm" onclick={() => controller.openFrontOffice('trade')}>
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
                <Button
                  variant="surface"
                  class="hs-gd-close-btn"
                  aria-label="Hide selected game"
                  onclick={() => (inspectorDismissed = true)}
                >
                  <X size={15} aria-hidden="true" />
                </Button>
              </div>
            </div>

            {#if selectedCrossesDeadline}
              <p
                class="m-0 flex items-center gap-1.5 border-t border-[var(--hs-line-soft)] pt-2 text-xs font-medium text-[var(--hs-warn-ink)]"
              >
                <AlertTriangle size={14} aria-hidden="true" />
                Simulating stops at game {pacing.lastOpenTradeGame} so you can use the Trade Room before the deadline locks.
              </p>
            {:else if selectedEntry.playedGame === null && pacing.atLastChance}
              <p
                class="m-0 flex items-center gap-1.5 border-t border-[var(--hs-line-soft)] pt-2 text-xs font-medium text-[var(--hs-warn-ink)]"
              >
                <AlertTriangle size={14} aria-hidden="true" />
                Trade deadline is open now. Close the deadline at G{pacing.lastOpenTradeGame} before simulating ahead.
              </p>
            {/if}

            {#if selectedUserResult !== null}
              <div class="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hs-line-soft)] pt-2 text-xs">
                {#if selectedUserResult.userStandout !== null || selectedUserResult.oppStandout !== null}
                  <div class="flex flex-wrap gap-x-5 gap-y-1.5">
                    {#if selectedUserResult.userStandout !== null}
                      <span>
                        <strong class="text-[var(--hs-ink)]">
                          {selectedUserResult.userStandout.displayName}
                        </strong>
                        <span class="ml-1 font-mono hs-type-label text-[var(--hs-muted)]">
                          {formatStandout(selectedUserResult.userStandout)}
                        </span>
                      </span>
                    {/if}
                    {#if selectedUserResult.oppStandout !== null}
                      <span>
                        <strong class="text-[var(--hs-ink)]">
                          {selectedUserResult.oppStandout.displayName}
                        </strong>
                        <span class="ml-1 font-mono hs-type-label text-[var(--hs-muted)]">
                          {formatStandout(selectedUserResult.oppStandout)}
                        </span>
                      </span>
                    {/if}
                  </div>
                {:else}
                  <span class="text-[var(--hs-muted)]"> Score only — no player box score recorded for this saved game. </span>
                {/if}
              </div>
            {/if}
          </section>
        {/key}
      {/if}

      {#snippet footer()}
        <div class="hs-gd-legend flex flex-wrap items-center text-[var(--hs-muted)] hs-type-ui font-semibold">
          <span>
            Deadline
            <strong class={['hs-mono-num', pacing.atLastChance ? 'text-[var(--hs-warn-ink)]' : 'text-[var(--hs-ink)]']}>
              {pacing.afterDeadline ? 'Passed' : pacing.atLastChance ? 'Open (G51)' : `${String(pacing.gamesLeftToLastChance)}G left`}
            </strong>
          </span>
          <span class="hs-gd-key inline-flex items-center gap-1"><i style="background:var(--bcast-home,#0d4b8c)"></i>Home</span>
          <span class="hs-gd-key inline-flex items-center gap-1"><i style="background:var(--bcast-away,#8c1631)"></i>Away</span>
          <span class="hs-gd-key inline-flex items-center gap-1">
            <i style="background:transparent;border:2px solid var(--hs-signal)"></i>Next
          </span>
          <span class="hs-gd-key inline-flex items-center gap-1"><i style="background:var(--hs-good)"></i>W</span>
          <span class="hs-gd-key inline-flex items-center gap-1"><i style="background:var(--hs-bad)"></i>L</span>
        </div>
      {/snippet}
    </SeasonSimSurface>
  {:else if run.phase === 'playoffs' && playoffs !== null}
    <Panel
      as="section"
      padding="md"
      class={['hs-glass grid min-w-0 gap-3', userIsChampion ? 'hs-gd-champion border-t-2 border-t-[var(--hs-gold)]' : 'hs-glass-rim']}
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
              <span class="hs-gold-seal inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-bold">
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
              {@const oppId = userLatestSeries.highTeamId === run.userTeamId ? userLatestSeries.lowTeamId : userLatestSeries.highTeamId}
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
            {#if userSeriesLive}
              <Button
                tone="ghost"
                size="sm"
                loading={controller.busy}
                disabled={controller.busy || controller.batchSimulating}
                onclick={() => void controller.simPlayoffSeries()}
              >
                <FastForward size={14} aria-hidden="true" /> Sim series
              </Button>
            {/if}
            <Button
              tone="ghost"
              size="sm"
              loading={controller.busy}
              disabled={controller.busy || controller.batchSimulating}
              onclick={() => void controller.finishPlayoffs()}
            >
              <FastForward size={14} aria-hidden="true" /> Finish playoffs
            </Button>
          {/if}
          <Button tone="ghost" size="sm" onclick={() => controller.setTab('league')}>
            Open League <ArrowRight size={13} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {#if userLatestSeries === null && playoffs.userFinish === 'missed'}
        <Alert tone="info" title="Out of the postseason">
          {userTeam.displayName} finished {record.wins}–{record.losses} and missed the bracket. Sim the postseason to reach the lottery and draft.
        </Alert>
      {/if}
    </Panel>

    <div class="min-w-0 max-w-full">
      <FranchiseUniverseBracket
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
                  class="hs-gd-advances flex flex-wrap text-[var(--hs-muted)] hs-type-micro"
                  data-user={activeSeriesWinnerId === run.userTeamId ? 'true' : undefined}
                >
                  <Badge tone={activeSeriesWinnerId === run.userTeamId ? 'positive' : 'neutral'}>
                    {teamOf(activeSeriesWinnerId).abbreviation} advances
                  </Badge>
                </span>
              {/key}
            {:else if activeSeriesNextVenue !== null}
              <span class="text-xs font-semibold text-[var(--hs-muted)]">
                Next: G{activeSeriesNextVenue.ordinal} · {activeSeriesNextVenue.awayTeam.abbreviation} @ {activeSeriesNextVenue.homeTeam
                  .abbreviation}
              </span>
            {/if}
          </div>
        </div>

        {#if activeSeriesRecap.length === 0}
          <p class="m-0 text-xs text-[var(--hs-muted)]">No games played in this series yet. Select Sim next game to tip off Game 1.</p>
        {:else}
          <SeriesRecap
            games={activeSeriesRecap}
            label={`${highTeam.abbreviation} vs ${lowTeam.abbreviation} series results`}
            onselect={(gameNumber) => openPlayoffGameBoxScore(activeSeries, gameNumber)}
          />
          <p class="m-0 hs-type-label text-[var(--hs-muted)]">Select any game to open its box score.</p>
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
          Open League <ArrowRight size={13} aria-hidden="true" />
        </Button>
      </div>
      {#if playoffs !== null && playoffs.series.length > 0}
        <FranchiseUniverseBracket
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

<FranchiseUniverseBoxScoreDialog {run} {boxModal} onClose={() => (boxModal = null)} />

<style>
  .hs-gd {
    display: grid;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-gd :global(.season-sim-surface) {
    min-width: 0;
  }
  .hs-gd :global(.sim-strip) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem;
  }
  .hs-gd :global(.sim-title) {
    margin: 0;
    font-family: var(--hs-font-display);
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-gd :global(.sim-eyebrow) {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
  }
  .hs-gd :global(.sim-actions) {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-gd-crests {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-gd-deadline {
    gap: 0.35rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid color-mix(in oklab, var(--hs-warn) 45%, var(--hs-line));
    border-radius: var(--hs-radius-sm);
    background: rgb(240 168 58 / 0.1);
    color: var(--hs-warn-ink);
  }
  .hs-gd-storylines {
    display: grid;
    gap: 0.2rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid var(--hs-rim);
    border-radius: var(--hs-radius-sm);
    background: color-mix(in oklab, var(--hs-surface-2) 60%, transparent);
    line-height: 1.4;
  }
  .hs-gd :global(.sim-actions .ui-btn) {
    min-height: 2.9rem;
    padding-inline: 0.95rem;
    font-size: 0.9rem;
  }
  .hs-gd-legend {
    gap: 0.65rem 1rem;
  }
  .hs-gd-key i {
    width: 0.5rem;
    height: 0.5rem;
    border-radius: 0.12rem;
    background: var(--hs-surface-3);
  }
  .hs-gd-last-wl {
    width: 1.4rem;
    height: 1.4rem;
    font-size: 0.58rem;
  }
  .hs-gd-last-wl[data-won='true'] {
    background: rgb(46 201 113 / 0.16);
    color: var(--hs-good-ink);
  }
  .hs-gd-last-wl[data-won='false'] {
    background: rgb(239 77 77 / 0.14);
    color: var(--hs-bad-ink);
  }
  .hs-gd-inspector {
    display: grid;
    gap: 0.45rem;
    min-width: 0;
    padding: 0.65rem 0.15rem 0.15rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  :global(.hs-gd-close-btn) {
    display: inline-grid;
    place-items: center;
    width: 1.7rem;
    height: 1.7rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: transparent;
    color: var(--hs-muted);
    cursor: pointer;
  }
  :global(.hs-gd-close-btn:hover) {
    color: var(--hs-ink);
    border-color: var(--hs-line-strong);
  }
  :global(.hs-gd-close-btn:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-gd-advances {
    gap: 0.35rem;
  }
  .hs-gd-advances[data-user='true'] {
    color: var(--hs-ink);
  }
  .hs-gd-champion-title {
    margin: 0;
    color: var(--hs-gold-bright);
    font-family: var(--hs-font-display);
    font-size: 1.6rem;
    font-weight: 800;
    text-transform: uppercase;
  }
  .hs-gd-confetti {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .hs-gd-confetti i {
    position: absolute;
    top: -0.5rem;
    width: 0.35rem;
    height: 0.65rem;
    border-radius: 1px;
    background: var(--hs-ink);
    opacity: 0.7;
  }
  .hs-gd-confetti i[data-tone='gold'] {
    background: var(--hs-gold-bright);
  }
  .hs-gd-confetti i[data-tone='team'] {
    background: var(--hs-rim);
  }
  .hs-gd-confetti i[data-tone='ink'] {
    background: var(--hs-muted);
  }
  @media (max-width: 639px) {
    .hs-gd-inspector {
      padding: 0.5rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-gd-confetti {
      display: none;
    }
  }
</style>
