<script lang="ts">
  import type {
    HotSeatPlayer,
    HotSeatPlayerHealth,
    HotSeatState,
    StarPatienceBand,
    StarPatienceEventKind,
  } from '@hoop-rush/data-contracts';
  import { ClipboardList, Dumbbell, RefreshCw, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import {
    PROMISE_OPPORTUNITY_GAMES,
    evaluateUserMoraleBoard,
    type PlayerMoraleAssessment,
  } from '@hoop-rush/engine';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatHealthControls from './HotSeatHealthControls.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    moodDotColor,
    moraleTone,
    offseasonProgramHint,
    offseasonProgramLabel,
    patienceBandLabel,
    patienceBandTone,
    roleExpectationLabel,
    trainingFocusHint,
    trainingFocusLabel,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  const FATIGUE_ALERT_THRESHOLD = 60;
  const RECENT_INCIDENT_LIMIT = 8;

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  type AlertTone = 'info' | 'warning' | 'danger';
  type MeterTone = 'positive' | 'warning' | 'negative';
  type StatTone = 'default' | 'muted' | 'accent' | 'negative';

  interface WorkloadRow {
    readonly player: HotSeatPlayer;
    readonly health: HotSeatPlayerHealth | null;
    readonly injured: boolean;
    readonly fatigue: number;
  }

  const team = $derived(userTeamOf(run));
  const roster = $derived(userRosterOf(run));
  const teamHealth = $derived(run.season.health[run.userTeamId]);
  const healthPlayers = $derived(teamHealth?.players ?? {});

  const patienceBoard = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patienceBoard'] === true);
  const patienceError = $derived(controller.queryErrors['patienceBoard'] ?? null);
  const userPatience = $derived(
    (patienceBoard?.players.filter((player) => player.teamId === run.userTeamId) ?? []).sort(
      (left, right) => left.patience - right.patience,
    ),
  );
  const userAlerts = $derived(
    patienceBoard?.alerts.filter((alert) => alert.teamId === run.userTeamId) ?? [],
  );

  const trainingIntensity = $derived(run.coaching.trainingIntensity ?? 'standard');
  const intensityLevel = $derived(
    trainingIntensity === 'light' ? 1 : trainingIntensity === 'heavy' ? 3 : 2,
  );
  const developmentPlayerId = $derived(run.coaching.developmentPlayerId ?? null);
  const developmentPlayer = $derived(
    developmentPlayerId === null
      ? null
      : (roster.find((player) => player.playerId === developmentPlayerId) ?? null),
  );

  const moraleBoard = $derived(evaluateUserMoraleBoard(run));
  // Persisted mood (when the run carries it) is the displayed truth;
  // derived morale remains the fallback for legacy saves.
  const persistedById = $derived(
    new Map<string, HotSeatPlayer>(run.players.map((p) => [p.playerId, p])),
  );
  const displayTeamMorale = $derived.by(() => {
    const values = moraleBoard.players.flatMap((row) => {
      const persisted = persistedById.get(row.playerId)?.persistedMood;
      return persisted === undefined ? [] : [persisted];
    });
    return values.length === 0
      ? moraleBoard.teamMorale
      : Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
  });
  const displayTeammateChemistry = $derived(
    Math.round(run.persistedMorale?.teamChemistry[run.userTeamId] ?? moraleBoard.teammateChemistry),
  );
  function displayMoraleOf(row: PlayerMoraleAssessment): number {
    return persistedById.get(row.playerId)?.persistedMood ?? row.morale;
  }
  function demandStageOf(
    row: PlayerMoraleAssessment,
  ): { label: string; tone: 'negative' | 'accent' } | null {
    const stage = persistedById.get(row.playerId)?.demandStage;
    switch (stage) {
      case 'formal-demand':
        return { label: 'Trade demand', tone: 'negative' };
      case 'press-leak':
        return { label: 'Press leak', tone: 'negative' };
      case 'role-pushback':
        return { label: 'Role pushback', tone: 'accent' };
      case 'grumbling':
        return { label: 'Grumbling', tone: 'accent' };
      default:
        return null;
    }
  }
  const trainingFocus = $derived(run.coaching.trainingFocus ?? null);
  const offseasonProgram = $derived(run.coaching.offseasonProgram ?? null);

  const injuredCount = $derived(
    roster.filter((player) => (healthPlayers[player.playerId]?.injuryGamesRemaining ?? 0) > 0)
      .length,
  );
  const highFatigueCount = $derived(
    roster.filter(
      (player) => (healthPlayers[player.playerId]?.fatigue ?? 0) >= FATIGUE_ALERT_THRESHOLD,
    ).length,
  );
  const trainingLoad = $derived(teamHealth?.trainingLoad ?? null);
  const trainingLoadTone = $derived.by((): StatTone => {
    if (trainingLoad === null) return 'muted';
    if (trainingLoad >= 70) return 'negative';
    if (trainingLoad >= 45) return 'accent';
    return 'default';
  });

  const workloadRows = $derived.by((): WorkloadRow[] => {
    const rows = roster.map((player) => {
      const health = healthPlayers[player.playerId] ?? null;
      return {
        player,
        health,
        injured: (health?.injuryGamesRemaining ?? 0) > 0,
        fatigue: health?.fatigue ?? 0,
      };
    });
    return rows.sort(
      (left, right) =>
        right.fatigue - left.fatigue ||
        Number(right.injured) - Number(left.injured) ||
        left.player.displayName.localeCompare(right.player.displayName),
    );
  });

  const recentEvents = $derived([...run.patienceEvents].reverse().slice(0, RECENT_INCIDENT_LIMIT));

  function fatigueTone(fatigue: number): MeterTone {
    if (fatigue >= 70) return 'negative';
    if (fatigue >= 45) return 'warning';
    return 'positive';
  }

  function patienceMeterTone(patience: number): MeterTone {
    if (patience >= 65) return 'positive';
    if (patience >= 45) return 'warning';
    return 'negative';
  }

  function alertTone(band: StarPatienceBand): AlertTone {
    if (band === 'restless') return 'warning';
    if (band === 'extension-refusal' || band === 'trade-demand') return 'danger';
    return 'info';
  }

  function patienceEventKindLabel(kind: StarPatienceEventKind): string {
    switch (kind) {
      case 'leak-rumor':
        return 'Locker-room leak';
      case 'extension-refusal':
        return 'Extension refused';
      case 'trade-demand':
        return 'Trade demand';
    }
  }

  function injuryBadgeText(health: HotSeatPlayerHealth): string {
    const games =
      health.injurySeverity === 'season-ending'
        ? 'Season-ending'
        : `Out ${health.injuryGamesRemaining}G`;
    return health.injuryLabel === null ? games : `${games} · ${health.injuryLabel}`;
  }
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <header class="min-w-0">
    <p class="hs-kicker">Team culture · conditioning &amp; morale</p>
    <h2 class="hs-title m-0 mt-0.5">Locker room</h2>
    <p class="m-0 mt-1 max-w-prose text-sm text-[var(--hs-muted)]">
      Track star patience, workload, and practice load for {team.displayName}. Keep your stars happy
      and your rotation fresh before the next tip-off.
    </p>
  </header>

  <Panel as="section" padding="md" class="hs-glass" aria-labelledby="hs-locker-summary-heading">
    <h3 id="hs-locker-summary-heading" class="sr-only">Locker room summary</h3>
    <div class="hs-locker-summary">
      <StatGrid columns={5} mobile={2}>
        <StatTile
          label="Roster"
          size="lg"
          surface="tile"
          value={String(roster.length)}
          note="Players under contract"
        />
        <StatTile
          label="Out injured"
          size="lg"
          surface="tile"
          tone={injuredCount > 0 ? 'negative' : 'default'}
          value={String(injuredCount)}
          note={injuredCount === 0 ? 'Everyone available' : `${injuredCount} sidelined`}
        />
        <StatTile
          label={`Fatigue ≥ ${FATIGUE_ALERT_THRESHOLD}`}
          size="lg"
          surface="tile"
          tone={highFatigueCount > 0 ? 'accent' : 'default'}
          value={String(highFatigueCount)}
          note={highFatigueCount === 0 ? 'No heavy legs' : 'Flagged for rest'}
        />
        <StatTile
          label="Training load"
          size="lg"
          surface="tile"
          tone={trainingLoadTone}
          value={trainingLoad === null ? '—' : String(Math.round(trainingLoad))}
          note={trainingLoad === null ? 'No workload data yet' : 'Team load (0–100)'}
        />
        <StatTile
          label="Practice intensity"
          size="lg"
          surface="tile"
          value={trainingIntensityLabel(trainingIntensity)}
          note="Weekly team setting"
        />
      </StatGrid>
    </div>
  </Panel>

  <HotSeatHealthControls {run} />

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-glass-rim grid gap-4"
    aria-labelledby="hs-locker-practice-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Coaching plan</p>
        <h3
          id="hs-locker-practice-heading"
          class="m-0 mt-0.5 font-display text-2xl leading-none font-extrabold uppercase"
        >
          Practice &amp; development
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          Saved practice load and development focus applied from your next game.
        </p>
      </div>
      <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('rotation')}>
        <ClipboardList size={14} aria-hidden="true" /> Set rotation &amp; development
      </Button>
    </div>

    <div class="grid gap-3 md:grid-cols-2">
      <div class="hs-locker-plan-block">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="hs-kicker">Training intensity</span>
          <span class="hs-locker-pips" aria-hidden="true">
            {#each [1, 2, 3] as const as pip (pip)}
              <i data-on={pip <= intensityLevel ? 'true' : undefined}></i>
            {/each}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <Dumbbell size={18} class="shrink-0 text-[var(--hs-rim-text)]" aria-hidden="true" />
          <strong class="font-display text-2xl leading-none font-extrabold uppercase">
            {trainingIntensityLabel(trainingIntensity)}
          </strong>
        </div>
        <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
          {trainingIntensityHint(trainingIntensity)}
        </p>
      </div>

      <div class="hs-locker-plan-block">
        <span class="hs-kicker">Development focus</span>
        {#if developmentPlayer !== null}
          {@const overall = Math.round(developmentPlayer.summaryRatings.overallRating)}
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <PlayerPortrait
                playerId={developmentPlayer.playerId}
                displayName={developmentPlayer.displayName}
                variant="circle"
              />
            </span>
            <div class="min-w-0">
              <strong
                class="block truncate font-display text-xl leading-none font-extrabold uppercase"
              >
                {developmentPlayer.displayName}
              </strong>
              <span class="mt-0.5 block truncate font-mono text-[0.625rem] text-[var(--hs-muted)]">
                Age {developmentPlayer.age} · {formatPositions(
                  developmentPlayer.positions.playable,
                )} · {overall} OVR · Pot {Math.round(developmentPlayer.potentialOverall)}
              </span>
            </div>
          </div>
          <p class="m-0 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
            <Sparkles
              size={13}
              class="mt-0.5 shrink-0 text-[var(--hs-gold-bright)]"
              aria-hidden="true"
            />
            <span>Gets extra reps and progression priority on top of the team load.</span>
          </p>
        {:else}
          <div class="flex items-center gap-2">
            <Sparkles size={18} class="shrink-0 text-[var(--hs-muted)]" aria-hidden="true" />
            <strong class="font-display text-2xl leading-none font-extrabold uppercase">
              Balanced development
            </strong>
          </div>
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            No single focus selected. Extra reps are spread across the roster’s young players.
          </p>
        {/if}
      </div>
    </div>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-glass-rim grid gap-3"
    aria-labelledby="hs-locker-morale-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Morale · roles · chemistry</p>
        <h3
          id="hs-locker-morale-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Morale &amp; role expectations
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          What each player expects to play, what they are getting, and how the room is holding
          together. Broken promises and public demands carry into patience and development.
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap gap-1.5">
        <Badge tone={moraleTone(displayTeamMorale)}>{displayTeamMorale} team morale</Badge>
        {#if moraleBoard.brokenPromises.length > 0}
          <Badge tone="negative">
            {moraleBoard.brokenPromises.length} broken promise{moraleBoard.brokenPromises.length ===
            1
              ? ''
              : 's'}
          </Badge>
        {/if}
        {#if moraleBoard.publicDemands.length > 0}
          <Badge tone="negative">
            {moraleBoard.publicDemands.length} public demand{moraleBoard.publicDemands.length === 1
              ? ''
              : 's'}
          </Badge>
        {/if}
      </div>
    </div>

    <div class="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.625rem] text-[var(--hs-muted)]">
      <span>
        TEAMMATE CHEM <strong class="text-[var(--hs-ink)]">{displayTeammateChemistry}</strong>
      </span>
      <span>
        COACH CHEM <strong class="text-[var(--hs-ink)]">{moraleBoard.coachChemistry}</strong>
      </span>
      <span>
        WIN RATE <strong class="text-[var(--hs-ink)]">
          {Math.round((moraleBoard.players[0]?.winPct ?? 0.5) * 100)}%
        </strong>
      </span>
      {#if trainingFocus !== null}
        <span>
          FOCUS <strong class="text-[var(--hs-ink)]">{trainingFocusLabel(trainingFocus)}</strong>
          · {trainingFocusHint(trainingFocus)}
        </span>
      {/if}
      {#if offseasonProgram !== null}
        <span>
          OFFSEASON <strong class="text-[var(--hs-ink)]">
            {offseasonProgramLabel(offseasonProgram)}
          </strong>
          · {offseasonProgramHint(offseasonProgram)}
        </span>
      {/if}
    </div>

    {#if moraleBoard.publicDemands.length > 0}
      <div class="grid gap-2" role="group" aria-label="Public demands">
        {#each moraleBoard.publicDemands as demand (demand.playerId)}
          <Alert tone="danger" title={`${demand.displayName} · public demand`}>
            Wants a {roleExpectationLabel(demand.preferredRole).toLowerCase()} role and a fresh start.
            {#if demand.demandDestinationTeamName !== null}
              Rumored destination: <strong>{demand.demandDestinationTeamName}</strong>.
            {/if}
            Fix the minutes, keep the promise, or start winning — patience follows this room.
          </Alert>
        {/each}
      </div>
    {/if}

    <ul class="m-0 grid list-none gap-2 p-0" aria-label="Morale and role expectations by player">
      {#each moraleBoard.players as row (row.playerId)}
        <li class="hs-locker-card">
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span class="inline-flex min-w-0 items-center gap-2">
              <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                <PlayerPortrait
                  playerId={row.playerId}
                  displayName={row.displayName}
                  variant="circle"
                />
              </span>
              <span class="min-w-0">
                <strong
                  class="block truncate font-display text-base leading-none font-extrabold uppercase"
                >
                  {row.displayName}
                </strong>
                <span class="mt-0.5 block font-mono text-[0.625rem] text-[var(--hs-muted)]">
                  {roleExpectationLabel(row.expectedRole)} · {row.overall} OVR · {Math.round(
                    row.actualMinutes,
                  )} min vs {Math.round(row.expectedMinutes)} exp
                </span>
              </span>
            </span>
            <span class="inline-flex flex-wrap items-center gap-1.5">
              {#if row.promiseStatus === 'kept'}
                <Badge tone="positive">Promise kept</Badge>
              {:else if row.promiseStatus === 'pending'}
                <Badge tone="accent">
                  Promise pending · {row.opportunityGames}/{PROMISE_OPPORTUNITY_GAMES}
                </Badge>
              {:else if row.brokenPromise}
                <Badge tone="negative">Promise broken</Badge>
              {/if}
              {#if row.developmentFocus}
                <Badge tone="accent">Dev focus</Badge>
              {/if}
              {#if row.developmentTension}
                <Badge tone="negative">Dev minutes tension</Badge>
              {/if}
              <Badge tone={moraleTone(displayMoraleOf(row))}>{displayMoraleOf(row)} morale</Badge>
              {#if demandStageOf(row) !== null}
                <Badge tone={demandStageOf(row)?.tone ?? 'accent'}>
                  {demandStageOf(row)?.label}
                </Badge>
              {/if}
            </span>
          </div>
          <div class="mt-2 grid gap-2 sm:grid-cols-3">
            <div>
              <span class="font-mono text-[0.5625rem] text-[var(--hs-muted)]">MORALE</span>
              <Meter
                value={displayMoraleOf(row)}
                min={0}
                max={100}
                size="sm"
                tone={moraleTone(displayMoraleOf(row)) === 'positive'
                  ? 'positive'
                  : moraleTone(displayMoraleOf(row)) === 'accent'
                    ? 'warning'
                    : 'negative'}
                ariaLabel={`Morale for ${row.displayName}`}
                valueText={`${displayMoraleOf(row)} out of 100`}
                class="mt-1"
              />
            </div>
            <div class="font-mono text-[0.625rem] leading-relaxed text-[var(--hs-muted)]">
              <span class="block text-[0.5625rem]">MINUTES</span>
              <strong class="text-[var(--hs-ink)]">{Math.round(row.actualMinutes)}</strong> / {Math.round(
                row.expectedMinutes,
              )} exp{#if row.minutesSource === 'projected'}
                <span>· proj.</span>
              {/if}
              {#if row.promisedMinutes !== null}
                <span>· promised {Math.round(row.promisedMinutes)}</span>
              {/if}
            </div>
            <div class="font-mono text-[0.625rem] leading-relaxed text-[var(--hs-muted)]">
              <span class="block text-[0.5625rem]">CHEMISTRY</span>
              Team <strong class="text-[var(--hs-ink)]">{row.teammateChemistry}</strong> · Coach
              <strong class="text-[var(--hs-ink)]">{row.coachChemistry}</strong>
            </div>
          </div>
          {#if row.reasons.length > 0}
            <p class="m-0 mt-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
              {row.reasons.join(' ')}
            </p>
          {/if}
        </li>
      {/each}
    </ul>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-patience-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Morale watch</p>
        <h3
          id="hs-locker-patience-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Star patience
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          How close your stars are to losing patience — winning and playing them buys time.
        </p>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        {#if patienceBoard !== null && userPatience.length > 0}
          <Badge tone="neutral">{userPatience.length} tracked</Badge>
        {/if}
        {#if patienceLoading}
          <span class="text-xs text-[var(--hs-muted)]" role="status">Refreshing…</span>
        {/if}
      </div>
    </div>

    {#if patienceError !== null}
      <Alert tone="danger" title="Star patience unavailable">
        {patienceError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller.ensurePatience(true)}>
            <RefreshCw size={13} aria-hidden="true" /> Retry
          </Button>
        {/snippet}
      </Alert>
    {:else if patienceBoard === null && patienceLoading}
      <LoadingState variant="skeleton" lines={3} title="Loading star patience" />
    {:else if patienceBoard === null}
      <EmptyState
        surface="none"
        title="Patience board not loaded yet"
        message="Load the patience board to see how your stars are feeling."
      >
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller.ensurePatience(true)}>
            <RefreshCw size={13} aria-hidden="true" /> Load board
          </Button>
        {/snippet}
      </EmptyState>
    {:else if userPatience.length === 0}
      <EmptyState
        surface="none"
        title={`No tracked patience entries for ${team.abbreviation} yet`}
        message="Star patience appears once your high-profile players have a reason to react."
      />
    {:else}
      <div class="grid gap-2 sm:grid-cols-2">
        {#each userPatience as player (player.playerId)}
          <article class="hs-locker-card">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex min-w-0 items-center gap-2">
                <span
                  class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]"
                >
                  <PlayerPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    variant="circle"
                  />
                </span>
                <span class="min-w-0">
                  <strong
                    class="block truncate font-display text-lg leading-none font-extrabold uppercase"
                  >
                    {player.displayName}
                  </strong>
                  <span class="mt-0.5 block font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    Age {player.age} · {player.overall} OVR
                  </span>
                </span>
              </span>
              <Badge tone={patienceBandTone(player.band)}>
                <span
                  class="hs-mood-dot mr-1"
                  style:background={moodDotColor(player.patience)}
                  aria-hidden="true"
                ></span>
                {patienceBandLabel(player.band)} · {player.patience}
              </Badge>
            </div>
            <div class="mt-2.5 flex items-center gap-2">
              <Meter
                value={player.patience}
                min={0}
                max={100}
                size="sm"
                tone={patienceMeterTone(player.patience)}
                ariaLabel={`Patience for ${player.displayName}`}
                valueText={`${player.patience} out of 100`}
              />
              <span
                class="w-7 shrink-0 text-right font-mono text-[0.6875rem] font-bold text-[var(--hs-ink)]"
              >
                {player.patience}
              </span>
            </div>
            <p class="m-0 mt-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
              {player.summary}
            </p>
            {#if player.tradeDemanded || player.extensionRefused}
              <div class="mt-2 flex flex-wrap gap-1.5">
                {#if player.tradeDemanded}
                  <Badge tone="negative">Trade demanded</Badge>
                {/if}
                {#if player.extensionRefused}
                  <Badge tone="negative">Extension refused</Badge>
                {/if}
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}

    {#if userAlerts.length > 0}
      <div
        class="grid gap-2 border-t border-[var(--hs-line-soft)] pt-3"
        role="group"
        aria-label="Star patience alerts"
      >
        <p class="hs-kicker">Patience alerts</p>
        {#each userAlerts as alert, index (`${alert.playerId}-${alert.kind}-${index}`)}
          <Alert
            tone={alertTone(alert.band)}
            title={`${alert.playerName} · ${patienceEventKindLabel(alert.kind)}`}
          >
            <div class="grid gap-1.5">
              <span>{alert.summary}</span>
              <span class="inline-flex items-center gap-1.5">
                <span
                  class="hs-mood-dot"
                  style:background={moodDotColor(alert.patience)}
                  aria-hidden="true"
                ></span>
                <Badge tone={patienceBandTone(alert.band)}>
                  {patienceBandLabel(alert.band)} · {alert.patience}
                </Badge>
              </span>
            </div>
          </Alert>
        {/each}
      </div>
    {/if}
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-workload-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Conditioning &amp; availability</p>
        <h3
          id="hs-locker-workload-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Workload &amp; injury report
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          Fatigue, minutes, and availability across the roster. Players at {FATIGUE_ALERT_THRESHOLD}+
          fatigue are flagged for rest.
        </p>
      </div>
      <Badge tone={injuredCount > 0 ? 'negative' : 'positive'}>
        {injuredCount > 0 ? `${injuredCount} out` : 'Full strength'}
      </Badge>
    </div>

    {#if teamHealth === undefined}
      <EmptyState
        surface="none"
        title="No workload data yet"
        message="Fatigue, injuries, and minutes appear here after your team plays its first game."
      />
    {:else}
      <ul
        class="m-0 grid list-none gap-2 p-0"
        aria-label={`${team.displayName} workload and injury report`}
      >
        {#each workloadRows as row (row.player.playerId)}
          {@const health = row.health}
          <li class="hs-locker-workload-row" data-injured={row.injured ? 'true' : undefined}>
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                <PlayerPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <strong class="truncate text-[0.8125rem] leading-tight font-bold">
                    {row.player.displayName}
                  </strong>
                  {#if row.injured && health !== null}
                    <Badge tone="negative">
                      {injuryBadgeText(health)}
                    </Badge>
                  {:else if health !== null && health.fatigue >= FATIGUE_ALERT_THRESHOLD}
                    <Badge tone="accent">Load watch</Badge>
                  {/if}
                </div>
                <span
                  class="mt-0.5 block truncate font-mono text-[0.625rem] text-[var(--hs-muted)]"
                >
                  {formatPositions(row.player.positions.playable)} · Age {row.player.age}
                </span>
              </div>
            </div>

            <div class="min-w-0">
              {#if health !== null}
                <div
                  class="flex items-center justify-between gap-2 font-mono text-[0.625rem] text-[var(--hs-muted)]"
                >
                  <span>Fatigue</span>
                  <span class="font-bold text-[var(--hs-ink)]">
                    {Math.round(health.fatigue)}/100
                  </span>
                </div>
                <Meter
                  value={health.fatigue}
                  min={0}
                  max={100}
                  size="sm"
                  tone={fatigueTone(health.fatigue)}
                  ariaLabel={`Fatigue for ${row.player.displayName}`}
                  valueText={`${Math.round(health.fatigue)} out of 100`}
                  class="mt-1"
                />
              {:else}
                <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                  No workload data yet
                </span>
              {/if}
            </div>

            <dl class="hs-locker-workload-stats">
              <div>
                <dt>GP</dt>
                <dd>{health?.gamesPlayed ?? '—'}</dd>
              </div>
              <div>
                <dt>Minutes</dt>
                <dd>{health !== null ? Math.round(health.totalMinutes) : '—'}</dd>
              </div>
              <div>
                <dt>Missed</dt>
                <dd>{health?.gamesMissed ?? '—'}</dd>
              </div>
            </dl>
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid gap-3"
    aria-labelledby="hs-locker-timeline-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Patience timeline</p>
        <h3
          id="hs-locker-timeline-heading"
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Recent locker-room incidents
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          The latest mood swings, extension refusals, and trade chatter from around the league.
        </p>
      </div>
      {#if run.patienceEvents.length > 0}
        <Badge tone="neutral">{run.patienceEvents.length} logged</Badge>
      {/if}
    </div>

    {#if recentEvents.length === 0}
      <EmptyState
        surface="none"
        title="Quiet locker room"
        message="No patience incidents logged yet. Mood swings show up here after games and offseason decisions."
      />
    {:else}
      <ol class="hs-locker-timeline" aria-label="Recent locker-room incidents">
        {#each recentEvents as event (event.eventId)}
          <li class="hs-locker-timeline-item">
            <span
              class="hs-locker-timeline-dot"
              style:background={moodDotColor(event.patience)}
              aria-hidden="true"
            ></span>
            <article class="hs-locker-card">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <strong class="font-display text-base leading-none font-extrabold uppercase">
                    {event.playerName}
                  </strong>
                  <span class="font-mono text-[0.625rem] text-[var(--hs-muted)]">
                    {event.teamName} · {event.seasonYear}
                  </span>
                </span>
                <span class="inline-flex flex-wrap items-center gap-1.5">
                  <span class="hs-locker-kind">{patienceEventKindLabel(event.kind)}</span>
                  <Badge tone={patienceBandTone(event.band)}>
                    {patienceBandLabel(event.band)} · {event.patience}
                  </Badge>
                </span>
              </div>
              <p class="m-0 mt-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
                {event.summary}
              </p>
            </article>
          </li>
        {/each}
      </ol>
    {/if}
  </Panel>
</div>

<style>
  .hs-locker-card {
    display: grid;
    min-width: 0;
    gap: 0.1rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }

  .hs-locker-plan-block {
    display: grid;
    align-content: start;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.8rem 0.85rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        85% 110% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
  }

  .hs-locker-pips {
    display: inline-flex;
    align-items: flex-end;
    gap: 0.16rem;
  }

  .hs-locker-pips i {
    display: block;
    width: 0.28rem;
    height: 0.55rem;
    border-radius: 1px;
    background: rgb(243 241 235 / 0.14);
  }

  .hs-locker-pips i:nth-child(2) {
    height: 0.75rem;
  }

  .hs-locker-pips i:nth-child(3) {
    height: 0.95rem;
  }

  .hs-locker-pips i[data-on='true'] {
    background: var(--hs-select);
  }

  .hs-locker-workload-row {
    display: grid;
    min-width: 0;
    gap: 0.6rem 0.9rem;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }

  .hs-locker-workload-row[data-injured='true'] {
    border-color: rgb(239 77 77 / 0.32);
    background: rgb(239 77 77 / 0.07);
  }

  .hs-locker-workload-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(2.75rem, auto));
    gap: 0.55rem;
    justify-content: start;
    margin: 0;
  }

  .hs-locker-workload-stats > div {
    display: grid;
    gap: 0.1rem;
    min-width: 0;
  }

  .hs-locker-workload-stats dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-locker-workload-stats dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.05rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hs-locker-timeline {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-locker-timeline-item {
    position: relative;
    display: grid;
    grid-template-columns: 0.65rem minmax(0, 1fr);
    gap: 0.55rem;
    align-items: start;
  }

  .hs-locker-timeline-item::before {
    content: '';
    position: absolute;
    top: 1rem;
    bottom: -0.95rem;
    left: 0.31rem;
    width: 1px;
    background: var(--hs-line-soft);
  }

  .hs-locker-timeline-item:last-child::before {
    display: none;
  }

  .hs-locker-timeline-dot {
    width: 0.55rem;
    height: 0.55rem;
    margin-top: 0.9rem;
    justify-self: center;
    border-radius: 999px;
    box-shadow: 0 0 0 2px var(--hs-surface-1);
  }

  .hs-locker-kind {
    display: inline-flex;
    align-items: center;
    padding: 0.14rem 0.42rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.22rem;
    background: rgb(243 241 235 / 0.04);
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    line-height: 1.25;
  }

  @media (min-width: 720px) {
    .hs-locker-workload-row {
      grid-template-columns: minmax(0, 1fr) minmax(8.5rem, 13rem) auto;
      align-items: center;
    }

    .hs-locker-workload-stats {
      justify-content: end;
      text-align: right;
    }
  }

  @media (max-width: 639px) {
    .hs-locker-summary :global(.ui-stat:last-child) {
      grid-column: 1 / -1;
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .hs-locker-card {
      gap: 0.122rem;
      padding: 0.854rem 0.976rem;
    }
    .hs-locker-plan-block {
      gap: 0.732rem;
      padding: 0.976rem 1.037rem;
    }
    .hs-locker-pips {
      gap: 0.1952rem;
    }
    .hs-locker-workload-row {
      gap: 0.732rem 1.098rem;
      padding: 0.793rem 0.915rem;
    }
    .hs-locker-workload-stats {
      gap: 0.671rem;
    }
    .hs-locker-workload-stats > div {
      gap: 0.122rem;
    }
    .hs-locker-workload-stats dt {
      font-size: 0.7425rem;
    }
    .hs-locker-workload-stats dd {
      font-size: 1.239rem;
    }
    .hs-locker-timeline {
      gap: 0.671rem;
    }
    .hs-locker-timeline-item {
      gap: 0.671rem;
    }
    .hs-locker-kind {
      padding: 0.1708rem 0.5124rem;
      font-size: 0.7937rem;
    }
  }
</style>
