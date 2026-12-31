<script lang="ts">
  import { untrack } from 'svelte';
  import type {
    HotSeatInjurySeverity,
    HotSeatPlayer,
    HotSeatPlayerHealth,
    HotSeatState,
    HotSeatTrainingStaffQuality,
  } from '@hoop-rush/data-contracts';
  import {
    HOT_SEAT_INJURY_FREQUENCY_DEFAULT,
    HOT_SEAT_TRAINING_STAFF_QUALITIES,
  } from '@hoop-rush/data-contracts';
  import {
    hotSeatDurabilityProfile,
    hotSeatHealthSettingsOf,
    hotSeatInjurySeverityFromGames,
    hotSeatInjurySeverityOf,
    hotSeatLoadProfileFor,
    hotSeatStaffQualityForTeam,
    hotSeatTrainingProfileOf,
  } from '@hoop-rush/engine';
  import { HeartPulse, RotateCcw, Save, ShieldCheck } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    durabilityHistoryLabel,
    frequencyBandLabel,
    frequencyHint,
    healthStatusLabel,
    healthStatusOf,
    healthStatusTone,
    injuryGamesLabel,
    injurySeverityLabel,
    injurySeverityTone,
    staffQualityHint,
    staffQualityLabel,
    type HealthStatus,
  } from './hot-seat-health-presentation.js';
  import { userRosterOf, userTeamOf } from './hot-seat-presentation.js';

  let {
    run,
  }: {
    run: HotSeatState;
  } = $props();

  const controller = useHotSeatController();

  type MeterTone = 'positive' | 'warning' | 'negative';

  interface HealthBoardRow {
    readonly player: HotSeatPlayer;
    readonly health: HotSeatPlayerHealth | null;
    readonly status: HealthStatus;
    readonly severity: HotSeatInjurySeverity | null;
    readonly durabilityRating: number;
    readonly durabilityBase: number;
    readonly historyTier: string;
    readonly historyNote: string | null;
    readonly fatigue: number;
    readonly loadRisk: number;
    readonly acuteMinutes: number;
  }

  const team = $derived(userTeamOf(run));
  const roster = $derived(userRosterOf(run));
  const teamHealth = $derived(run.season.health[run.userTeamId]);
  const healthPlayers = $derived(teamHealth?.players ?? {});
  const savedSettings = $derived(hotSeatHealthSettingsOf(run));
  const staffSnapshot = $derived(run.franchiseSystems?.staff);
  const staffControlled = $derived(staffSnapshot !== undefined);
  const userStaffTeam = $derived(
    staffSnapshot?.teams.find((entry) => entry.teamId === run.userTeamId),
  );
  const performanceStaff = $derived(userStaffTeam?.staff['performance-staff'] ?? null);

  let frequency = $state<number>(untrack(() => hotSeatHealthSettingsOf(run).injuryFrequency));
  let staffQuality = $state<HotSeatTrainingStaffQuality>(
    untrack(() => hotSeatHealthSettingsOf(run).trainingStaffQuality),
  );
  const effectiveStaffQuality = $derived<HotSeatTrainingStaffQuality>(
    staffControlled
      ? (hotSeatStaffQualityForTeam(run, run.userTeamId) ?? 'standard')
      : staffQuality,
  );
  let announcement = $state('');
  let planError = $state<string | null>(null);
  let planNotice = $state<string | null>(null);
  let restError = $state<string | null>(null);
  let restNotice = $state<string | null>(null);

  const dirty = $derived(
    frequency !== savedSettings.injuryFrequency ||
      (!staffControlled && staffQuality !== savedSettings.trainingStaffQuality),
  );

  const previewProfile = $derived(
    hotSeatTrainingProfileOf({
      coaching: run.coaching,
      healthSettings: { injuryFrequency: frequency, trainingStaffQuality: effectiveStaffQuality },
    }),
  );

  const referenceDay = $derived.by(() => {
    let latest = 0;
    for (const game of run.season.games) latest = Math.max(latest, game.dayOffset);
    return latest + 3;
  });

  const rows = $derived.by((): HealthBoardRow[] => {
    const statusRank: Record<HealthStatus, number> = {
      out: 0,
      resting: 1,
      returning: 2,
      'load-watch': 3,
      available: 4,
    };
    const list = roster.map((player) => {
      const health = healthPlayers[player.playerId] ?? null;
      const durability = hotSeatDurabilityProfile(player);
      const load = hotSeatLoadProfileFor(player, health ?? undefined, referenceDay);
      const severity = health === null ? null : hotSeatInjurySeverityOf(health);
      return {
        player,
        health,
        status: healthStatusOf(health),
        severity,
        durabilityRating: durability.effectiveRating,
        durabilityBase: durability.baseRating,
        historyTier: durability.historyTier,
        historyNote: durability.historyNote,
        fatigue: health?.fatigue ?? 0,
        loadRisk: load.riskMultiplier,
        acuteMinutes: load.acuteMinutes,
      };
    });
    return list.sort(
      (left, right) =>
        statusRank[left.status] - statusRank[right.status] ||
        right.fatigue - left.fatigue ||
        left.player.displayName.localeCompare(right.player.displayName),
    );
  });

  const statusSummary = $derived.by(() => {
    const counts: Record<HealthStatus, number> = {
      out: 0,
      resting: 0,
      returning: 0,
      'load-watch': 0,
      available: 0,
    };
    for (const row of rows) counts[row.status] += 1;
    const order: readonly HealthStatus[] = [
      'out',
      'resting',
      'returning',
      'load-watch',
      'available',
    ];
    return order
      .filter((status) => counts[status] > 0)
      .map((status) => ({
        status,
        label: healthStatusLabel(status),
        count: counts[status],
      }));
  });

  const recentInjuries = $derived(
    [...run.injuryEvents]
      .filter((event) => event.teamId === run.userTeamId)
      .reverse()
      .slice(0, 5),
  );

  function severityOfEvent(event: (typeof recentInjuries)[number]): HotSeatInjurySeverity {
    if (event.severity !== undefined) return event.severity;
    if (event.seasonEnding === true) return 'season-ending';
    return hotSeatInjurySeverityFromGames(event.gamesOut);
  }

  function staffCardProfile(quality: HotSeatTrainingStaffQuality) {
    return hotSeatTrainingProfileOf({
      coaching: { trainingIntensity: 'standard' },
      healthSettings: { injuryFrequency: 100, trainingStaffQuality: quality },
    });
  }

  function fatigueTone(fatigue: number): MeterTone {
    if (fatigue >= 70) return 'negative';
    if (fatigue >= 45) return 'warning';
    return 'positive';
  }

  function riskScaleLabel(scale: number): string {
    return `${scale.toFixed(2)}×`;
  }

  function durabilityRecordLabel(row: HealthBoardRow): string {
    const label = durabilityHistoryLabel(row.historyTier);
    if (row.historyNote === null || row.historyNote === '' || row.historyNote === label) {
      return label;
    }
    return `${label} · ${row.historyNote}`;
  }

  function returningConditionLabel(health: HotSeatPlayerHealth): string {
    const rust = Math.round(health.returnRust ?? 0);
    const limit = health.minutesLimit ?? 0;
    const games = health.returnGamesRemaining ?? 0;
    return `Return rust ${String(rust)} · ${String(limit)}m limit · ${String(games)}G left`;
  }

  function clearFeedback(): void {
    planError = null;
    planNotice = null;
    restError = null;
    restNotice = null;
  }

  function editFrequency(next: number): void {
    frequency = Math.max(0, Math.min(150, Math.round(next)));
    planError = null;
    planNotice = null;
    announcement = `Injury frequency set to ${String(frequency)} percent (${frequencyBandLabel(frequency)}). Save to apply.`;
  }

  function editStaffQuality(next: HotSeatTrainingStaffQuality): void {
    if (controller.busy || staffControlled) return;
    staffQuality = next;
    planError = null;
    planNotice = null;
    announcement = `${staffQualityLabel(next)} training staff selected. Save to apply.`;
  }

  function restoreArcadeDefaults(): void {
    if (controller.busy) return;
    frequency = HOT_SEAT_INJURY_FREQUENCY_DEFAULT;
    if (!staffControlled) staffQuality = 'standard';
    planError = null;
    planNotice = null;
    announcement = 'Arcade-friendly health defaults restored. Save to apply.';
  }

  async function saveHealthPlan(): Promise<void> {
    if (controller.busy || !dirty) return;
    clearFeedback();
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-health-settings',
        injuryFrequency: frequency,
        trainingStaffQuality: effectiveStaffQuality,
      },
      { busyLabel: 'Saving health settings…', successPrefix: 'Health settings saved.' },
    );
    if (ok) {
      planNotice = 'Health settings saved. They apply from your next game.';
      announcement = planNotice;
    } else {
      planError =
        controller.error ??
        controller.notice?.text ??
        'Health settings could not be saved. Try again.';
    }
  }

  async function setRestDays(player: HotSeatPlayer, restDays: number): Promise<void> {
    if (controller.busy) return;
    clearFeedback();
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-rest',
        playerId: player.playerId,
        restDays,
      },
      {
        busyLabel:
          restDays <= 0
            ? `Clearing rest for ${player.displayName}…`
            : `Setting rest for ${player.displayName}…`,
        successPrefix: restDays <= 0 ? 'Rest cleared.' : 'Rest plan saved.',
      },
    );
    if (ok) {
      restNotice =
        restDays <= 0
          ? `${player.displayName} is back on the active list.`
          : `${player.displayName} is scheduled to rest for ${String(restDays)} day${restDays === 1 ? '' : 's'}.`;
      announcement = restNotice;
    } else {
      restError =
        controller.error ?? controller.notice?.text ?? 'Rest plan could not be saved. Try again.';
    }
  }

  const frequencyProgress = $derived(Math.min(100, Math.max(0, (frequency / 150) * 100)));
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-glass-rim hs-health-panel hs-health-monitor grid content-start gap-4"
    aria-labelledby="hs-health-monitor-heading"
  >
    <div class="hs-health-head">
      <div class="min-w-0">
        <p class="hs-kicker">Sports science · injury management</p>
        <h3
          id="hs-health-monitor-heading"
          class="m-0 mt-0.5 font-display text-3xl leading-none font-extrabold uppercase"
        >
          Training room
        </h3>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button
          tone="secondary"
          class="hs-health-default-btn"
          disabled={controller.busy}
          onclick={restoreArcadeDefaults}
        >
          <RotateCcw size={15} aria-hidden="true" /> Arcade default
        </Button>
        <Button
          tone={dirty ? 'primary' : 'secondary'}
          class="hs-health-save-btn"
          disabled={controller.busy || !dirty}
          onclick={() => void saveHealthPlan()}
        >
          <Save size={15} aria-hidden="true" /> Save health plan
        </Button>
      </div>
    </div>

    {#if planError !== null}
      <Alert tone="danger" title="Health settings not saved">{planError}</Alert>
    {/if}

    <div class="hs-health-controls">
      <section class="hs-health-dial" aria-label="Injury frequency">
        <div class="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p class="hs-kicker">League injury climate</p>
            <h4 class="hs-health-block-title">Injury frequency</h4>
          </div>
          <div class="hs-health-dial-readout">
            <strong>{frequency}<small>%</small></strong>
            <Badge
              tone={frequency <= 70 && frequency > 0
                ? 'positive'
                : frequency > 110
                  ? 'negative'
                  : 'accent'}
            >
              {frequencyBandLabel(frequency)}
            </Badge>
          </div>
        </div>

        <label class="hs-health-range-label">
          <span class="sr-only">Injury frequency percentage</span>
          <input
            class="ui-range hs-health-range"
            type="range"
            min="0"
            max="150"
            step="5"
            value={frequency}
            style={`--ui-range-progress: ${String(frequencyProgress)}%;`}
            disabled={controller.busy}
            aria-valuetext={`${String(frequency)} percent, ${frequencyBandLabel(frequency)}`}
            oninput={(event) => editFrequency(event.currentTarget.valueAsNumber)}
          />
        </label>
        <div class="hs-health-range-ticks" aria-hidden="true">
          <span>Off</span>
          <span data-active={frequency <= 70 ? 'true' : undefined}>55 Arcade</span>
          <span data-active={frequency > 70 && frequency <= 110 ? 'true' : undefined}>
            100 Standard
          </span>
          <span data-active={frequency > 110 ? 'true' : undefined}>150 Max</span>
        </div>
        <p class="hs-health-note">{frequencyHint(frequency)}</p>

        <div class="hs-health-effect-strip">
          <div>
            <span>Injury rate</span>
            <strong>{riskScaleLabel(previewProfile.injuryRiskScale)}</strong>
          </div>
          <div>
            <span>Recovery</span>
            <strong>{riskScaleLabel(previewProfile.recoveryScale)}</strong>
          </div>
          <div>
            <span>Return limits</span>
            <strong>{String(Math.round(previewProfile.minutesLimitScale * 100))}%</strong>
          </div>
          <div>
            <span>Absence span</span>
            <strong>{riskScaleLabel(previewProfile.durationScale)}</strong>
          </div>
        </div>
        <p class="hs-health-note">
          Preview includes current practice load: {run.coaching.trainingIntensity ?? 'standard'}
          training with {staffQualityLabel(effectiveStaffQuality).toLowerCase()} staff.
        </p>
      </section>

      <section class="hs-health-staff" aria-label="Training staff quality">
        <div class="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p class="hs-kicker">Medical &amp; performance staff</p>
            <h4 class="hs-health-block-title">Training staff quality</h4>
          </div>
          <ShieldCheck size={18} class="text-[var(--hs-rim-text)]" aria-hidden="true" />
        </div>

        <div class="hs-health-staff-grid" role="group" aria-label="Training staff quality">
          {#each HOT_SEAT_TRAINING_STAFF_QUALITIES as quality, index (quality)}
            {@const selected = effectiveStaffQuality === quality}
            {@const profile = staffCardProfile(quality)}
            <button
              type="button"
              class="hs-health-staff-card"
              aria-pressed={selected}
              data-selected={selected ? 'true' : undefined}
              disabled={controller.busy || staffControlled}
              onclick={() => editStaffQuality(quality)}
            >
              <span class="hs-health-staff-top">
                <strong>{staffQualityLabel(quality)}</strong>
                <span class="hs-health-pips" aria-hidden="true">
                  {#each [1, 2, 3, 4] as const as pip (pip)}
                    <i data-on={pip <= index + 1 ? 'true' : undefined}></i>
                  {/each}
                </span>
              </span>
              <span class="hs-health-staff-hint">{staffQualityHint(quality)}</span>
              <span class="hs-health-staff-stats">
                <span>Risk {riskScaleLabel(profile.injuryRiskScale)}</span>
                <span>Recovery {riskScaleLabel(profile.recoveryScale)}</span>
                <span>Limits {String(Math.round(profile.minutesLimitScale * 100))}%</span>
              </span>
            </button>
          {/each}
        </div>
        <p class="hs-health-note">
          {#if staffControlled}
            Staff quality is set by your performance staff ({performanceStaff?.displayName ??
              'vacant slot'} · {staffQualityLabel(effectiveStaffQuality).toLowerCase()} tier). Hire and
            staff turnover are handled in Staff &amp; Ops.
          {:else}
            Staff quality applies to your team only. Injury frequency applies league-wide, and
            practice intensity shapes both injury risk and recovery speed.
          {/if}
        </p>
      </section>
    </div>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass hs-health-panel grid content-start gap-3"
    aria-labelledby="hs-health-chart-heading"
  >
    <div class="hs-health-chart-head">
      <div class="min-w-0">
        <p class="hs-kicker">Availability · durability · rest</p>
        <h3
          id="hs-health-chart-heading"
          class="m-0 mt-0.5 font-display text-3xl leading-none font-extrabold uppercase"
        >
          Medical chart
        </h3>
      </div>
      {#if statusSummary.length > 0}
        <div class="hs-health-summary" aria-label="Roster availability summary">
          {#each statusSummary as entry (entry.status)}
            <span class="hs-health-summary-chip" data-status={entry.status}>
              <i aria-hidden="true"></i>
              {entry.label}
              <strong>{entry.count}</strong>
            </span>
          {/each}
        </div>
      {/if}
    </div>

    {#if restError !== null}
      <Alert tone="danger" title="Rest plan not saved">{restError}</Alert>
    {/if}
    {#if restNotice !== null}
      <Alert tone="success" title="Rest plan updated">{restNotice}</Alert>
    {/if}

    {#if rows.length === 0}
      <EmptyState
        surface="none"
        title="No roster to chart"
        message="Sign players to start tracking health, load, and availability."
      />
    {:else}
      <div class="hs-health-board" role="group" aria-label={`${team.displayName} medical chart`}>
        <CardGrid columns={2} mobile={1} gap="md" class="hs-health-rows">
          {#each rows as row (row.player.playerId)}
            {@const health = row.health}
            {@const statusLabel = healthStatusLabel(row.status)}
            {@const resting =
              health !== null && health.restUntilDay !== null && health.restUntilDay !== undefined}
            {@const durabilityDelta = row.durabilityRating - row.durabilityBase}
            <Card as="article" padding="none" class="hs-health-row" data-status={row.status}>
              <div class="hs-health-row-grid">
                <div class="hs-health-identity">
                  <span class="hs-health-portrait">
                    <PlayerPortrait
                      playerId={row.player.playerId}
                      displayName={row.player.displayName}
                      variant="circle"
                    />
                  </span>
                  <div class="hs-health-id-copy">
                    <div class="hs-health-name-line">
                      <strong class="hs-health-name">{row.player.displayName}</strong>
                      {#if row.status !== 'available'}
                        <Badge tone={healthStatusTone(row.status)}>{statusLabel}</Badge>
                      {/if}
                      {#if row.status === 'out' && health !== null}
                        <Badge tone={injurySeverityTone(row.severity)}>
                          {row.severity === null ? 'Injury' : injurySeverityLabel(row.severity)}
                        </Badge>
                      {/if}
                    </div>
                    <span class="hs-health-meta">
                      {formatPositions(row.player.positions.playable)} · Age {row.player.age}
                    </span>
                  </div>
                </div>

                <div class="hs-health-condition">
                  {#if health !== null && row.status === 'out'}
                    <p class="hs-health-condition-line" data-tone="negative">
                      {injuryGamesLabel(health)}{#if health.injuryLabel !== null}
                        · {health.injuryLabel}{/if}
                    </p>
                  {:else if health !== null && row.status === 'resting'}
                    <p class="hs-health-condition-line" data-tone="accent">
                      Resting through day {String(health.restUntilDay ?? '')}
                    </p>
                  {:else if health !== null && row.status === 'returning'}
                    <p class="hs-health-condition-line" data-tone="accent">
                      {returningConditionLabel(health)}
                    </p>
                  {:else if row.status === 'load-watch'}
                    <p class="hs-health-condition-line" data-tone="accent">
                      High fatigue — rest recommended
                    </p>
                  {:else}
                    <p class="hs-health-condition-line" data-tone="positive">Cleared to play</p>
                  {/if}
                  {#if (health?.gamesPlayed ?? 0) > 0 || (health?.totalMinutes ?? 0) > 0 || (health?.gamesMissed ?? 0) > 0}
                    <p class="hs-health-load-line">
                      Risk <strong>{riskScaleLabel(row.loadRisk)}</strong>
                      <span aria-hidden="true">·</span>
                      {health?.gamesPlayed ?? 0} GP
                      <span aria-hidden="true">·</span>
                      {Math.round(health?.totalMinutes ?? 0)} min
                      <span aria-hidden="true">·</span>
                      {health?.gamesMissed ?? 0} missed
                    </p>
                  {/if}
                </div>

                <div class="hs-health-durability">
                  <span class="hs-health-durability-value">
                    {row.durabilityRating}
                    {#if durabilityDelta !== 0}
                      <small data-tone={durabilityDelta > 0 ? 'positive' : 'negative'}>
                        {durabilityDelta > 0 ? '+' : ''}{durabilityDelta}
                      </small>
                    {/if}
                  </span>
                  <span class="hs-health-durability-note">
                    {durabilityRecordLabel(row)}
                  </span>
                </div>

                <div class="hs-health-fatigue">
                  <div class="hs-health-fatigue-head">
                    <span>Fatigue</span>
                    <strong
                      data-tone={row.fatigue >= 70
                        ? 'negative'
                        : row.fatigue >= 45
                          ? 'warning'
                          : 'positive'}
                    >
                      {Math.round(row.fatigue)}<small>/100</small>
                    </strong>
                  </div>
                  <Meter
                    value={row.fatigue}
                    min={0}
                    max={100}
                    tone={fatigueTone(row.fatigue)}
                    ariaLabel={`Fatigue for ${row.player.displayName}`}
                    valueText={`${Math.round(row.fatigue)} out of 100`}
                  />
                </div>

                <div class="hs-health-rest">
                  <span class="sr-only" id={`hs-rest-label-${row.player.playerId}`}>
                    Rest plan for {row.player.displayName}
                  </span>
                  {#if resting}
                    <div class="hs-rest-row">
                      <Badge tone="accent">
                        Through day {String(health?.restUntilDay ?? '')}
                      </Badge>
                      <Button
                        tone="secondary"
                        class="hs-health-clear-btn"
                        disabled={controller.busy}
                        aria-label={`Clear rest for ${row.player.displayName}`}
                        onclick={() => void setRestDays(row.player, 0)}
                      >
                        Clear rest
                      </Button>
                    </div>
                  {:else if row.status === 'out'}
                    <span class="hs-health-rest-hint">Out — rest unavailable</span>
                  {:else}
                    <div
                      class="hs-rest-pills"
                      role="group"
                      aria-labelledby={`hs-rest-label-${row.player.playerId}`}
                    >
                      <button
                        type="button"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for the next game`}
                        onclick={() => void setRestDays(row.player, 1)}
                      >
                        Next game
                      </button>
                      <button
                        type="button"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for 3 days`}
                        onclick={() => void setRestDays(row.player, 3)}
                      >
                        3 days
                      </button>
                      <button
                        type="button"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for 7 days`}
                        onclick={() => void setRestDays(row.player, 7)}
                      >
                        7 days
                      </button>
                    </div>
                  {/if}
                </div>
              </div>
            </Card>
          {/each}
        </CardGrid>
      </div>
    {/if}

    <div class="hs-health-reports">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="hs-kicker">Latest medical reports</p>
          <h4 class="hs-health-block-title">Injury wire</h4>
        </div>
        <HeartPulse size={17} class="text-[var(--hs-bad)]" aria-hidden="true" />
      </div>
      {#if recentInjuries.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No injuries logged for {team.displayName} this season.
        </p>
      {:else}
        <ol class="hs-health-wire">
          {#each recentInjuries as event (event.eventId)}
            {@const severity = severityOfEvent(event)}
            <li class="hs-health-wire-item">
              <span class="hs-health-wire-dot" data-severity={severity} aria-hidden="true"></span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <strong class="text-[0.78rem] text-[var(--hs-ink)]">{event.displayName}</strong>
                  <Badge tone={injurySeverityTone(severity)}>{injurySeverityLabel(severity)}</Badge>
                  {#if event.inGame === true}
                    <Badge tone="negative">In-game</Badge>
                  {/if}
                </div>
                <span class="hs-health-wire-meta">
                  {event.injuryLabel} ·
                  {severity === 'season-ending'
                    ? 'out for the season'
                    : `out ${String(event.gamesOut)} ${event.gamesOut === 1 ? 'game' : 'games'}`}
                  · {event.seasonKey}{#if event.slot !== null}
                    · slot {String(
                      event.slot,
                    )}{/if}{#if event.period !== null && event.period !== undefined}
                    · Q{String(event.period + 1)}{/if}
                </span>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </div>
  </Panel>
</div>

<style>
  /* Same rim-lit card surface as the showcase/team-option cards. */
  :global(.hs-health-panel) {
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }
  :global(.hs-health-save-btn) {
    min-height: 2.9rem;
    padding-inline: 1.2rem;
    font-weight: 800;
  }
  :global(.hs-health-default-btn) {
    min-height: 2.9rem;
    padding-inline: 1rem;
    font-weight: 700;
  }
  :global(.hs-health-clear-btn) {
    min-height: 2.6rem;
    font-weight: 700;
  }
  :global(.hs-health-monitor) {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    position: relative;
  }
  :global(.hs-health-monitor)::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 2px;
    background: linear-gradient(90deg, var(--hs-rim), transparent);
  }
  .hs-health-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .hs-health-controls {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: 0.65rem;
  }
  .hs-health-dial,
  .hs-health-staff {
    display: grid;
    gap: 0.5rem;
    padding: 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .hs-health-block-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1.1;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }
  .hs-health-dial-readout {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
  }
  .hs-health-dial-readout strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 2.6rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-health-dial-readout small {
    color: var(--hs-muted);
    font-size: 0.8rem;
  }
  .hs-health-range-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .hs-health-range {
    width: 100%;
    accent-color: var(--hs-rim);
  }
  .hs-health-range:disabled {
    opacity: 0.5;
  }
  .hs-health-range-ticks {
    display: flex;
    justify-content: space-between;
    gap: 0.15rem;
  }
  .hs-health-range-ticks span {
    color: var(--hs-dim);
    font-size: 0.7rem;
    font-weight: 600;
  }
  .hs-health-range-ticks span[data-active='true'] {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .hs-health-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.8rem;
    line-height: 1.45;
  }
  .hs-health-effect-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.45rem;
  }
  .hs-health-effect-strip > div {
    display: grid;
    gap: 0.12rem;
    padding: 0.55rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
  }
  .hs-health-effect-strip span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    text-transform: uppercase;
  }
  .hs-health-effect-strip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-health-staff-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.45rem;
  }
  .hs-health-staff-card {
    display: grid;
    gap: 0.4rem;
    min-height: 6.5rem;
    padding: 0.75rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: rgb(243 241 235 / 0.03);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      transform var(--hs-dur-fast) var(--hs-ease-out),
      border-color var(--hs-dur-fast) var(--hs-ease-out),
      background-color var(--hs-dur-fast) var(--hs-ease-out),
      box-shadow var(--hs-dur-fast) var(--hs-ease-out);
  }
  .hs-health-staff-card:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--hs-rim) 48%, var(--hs-line));
    box-shadow: 0 6px 16px -10px rgb(0 0 0 / 0.8);
    transform: translateY(-1px);
  }
  .hs-health-staff-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-health-staff-card[data-selected='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 12%, transparent);
    box-shadow: 0 0 0 1px var(--hs-select);
  }
  .hs-health-staff-card:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .hs-health-staff-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem;
  }
  .hs-health-staff-top strong {
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    letter-spacing: 0.02em;
    text-transform: uppercase;
  }
  .hs-health-pips {
    display: inline-flex;
    gap: 0.2rem;
  }
  .hs-health-pips i {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.14);
  }
  .hs-health-pips i[data-on='true'] {
    background: var(--hs-select);
  }
  .hs-health-staff-hint {
    color: var(--hs-muted);
    font-size: 0.78rem;
    line-height: 1.4;
  }
  .hs-health-staff-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.7rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    line-height: 1.4;
  }
  .hs-health-chart-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.65rem 1rem;
  }
  .hs-health-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-health-summary-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: rgb(8 10 14 / 0.5);
    color: var(--hs-muted);
    font-size: 0.74rem;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
  }
  .hs-health-summary-chip i {
    width: 0.42rem;
    height: 0.42rem;
    border-radius: 999px;
    background: var(--hs-good);
  }
  .hs-health-summary-chip[data-status='out'] i {
    background: var(--hs-bad);
  }
  .hs-health-summary-chip[data-status='resting'] i,
  .hs-health-summary-chip[data-status='returning'] i,
  .hs-health-summary-chip[data-status='load-watch'] i {
    background: var(--hs-warn);
  }
  .hs-health-summary-chip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.76rem;
    font-variant-numeric: tabular-nums;
  }
  /* Medical chart as filled player cards in a responsive grid — the old
     five-column table stretched fatigue meters and rest pills to opposite
     edges of ultrawide rows with a void between. */
  :global(.hs-health-row) {
    --ui-card-line: var(--hs-line);
    --ui-card-radius: 0.5rem;
    --ui-card-bg:
      radial-gradient(
        72% 72% at 100% 0%,
        color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%,
        transparent 64%
      ),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    --ui-card-shadow: inset 0 1px 0 rgb(255 255 255 / 0.055), 0 14px 30px -24px rgb(0 0 0 / 0.94);
    position: relative;
    min-width: 0;
    border-left: 3px solid var(--hs-good);
    transition: background-color 140ms ease;
  }
  .hs-health-row-grid {
    display: grid;
    grid-template-areas:
      'identity identity'
      'condition condition'
      'durability fatigue'
      'rest rest';
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: 0.55rem 0.9rem;
    min-width: 0;
    height: 100%;
    padding: 0.85rem 0.95rem;
  }
  .hs-health-identity {
    grid-area: identity;
  }
  .hs-health-condition {
    grid-area: condition;
  }
  .hs-health-durability {
    grid-area: durability;
  }
  .hs-health-fatigue {
    grid-area: fatigue;
  }
  .hs-health-rest {
    grid-area: rest;
  }
  :global(.hs-health-row[data-status='out']) {
    border-left-color: var(--hs-bad);
    background: color-mix(in oklab, var(--hs-bad) 5%, transparent);
  }
  :global(.hs-health-row[data-status='load-watch']),
  :global(.hs-health-row[data-status='resting']),
  :global(.hs-health-row[data-status='returning']) {
    border-left-color: var(--hs-warn);
  }
  :global(.hs-health-row:hover) {
    background: color-mix(in oklab, var(--hs-ink) 4%, transparent);
  }
  .hs-health-identity {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .hs-health-portrait {
    display: block;
    flex: none;
    width: 3rem;
    height: 3rem;
    overflow: hidden;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-health-id-copy {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }
  .hs-health-name-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.35rem;
    min-width: 0;
  }
  .hs-health-name {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.08rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .hs-health-meta {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    line-height: 1.35;
  }
  .hs-health-condition {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }
  .hs-health-condition-line {
    margin: 0;
    font-size: 0.88rem;
    font-weight: 700;
    line-height: 1.3;
  }
  .hs-health-condition-line[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-health-condition-line[data-tone='accent'] {
    color: #fcd34d;
  }
  .hs-health-condition-line[data-tone='positive'] {
    color: #86efac;
  }
  .hs-health-load-line {
    margin: 0;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    line-height: 1.4;
  }
  .hs-health-load-line strong {
    color: var(--hs-ink);
  }
  .hs-health-durability {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
  }
  .hs-health-durability-value {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.45rem;
    font-weight: 800;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .hs-health-durability-value small {
    margin-left: 0.2rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
  }
  .hs-health-durability-value small[data-tone='positive'] {
    color: #86efac;
  }
  .hs-health-durability-value small[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-health-durability-note {
    color: var(--hs-dim);
    font-size: 0.72rem;
    line-height: 1.35;
  }
  .hs-health-fatigue {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .hs-health-fatigue-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.66rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .hs-health-fatigue-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  .hs-health-fatigue-head strong small {
    font-size: 0.68rem;
    color: var(--hs-muted);
  }
  .hs-health-fatigue-head strong[data-tone='positive'] {
    color: #86efac;
  }
  .hs-health-fatigue-head strong[data-tone='warning'] {
    color: #fcd34d;
  }
  .hs-health-fatigue-head strong[data-tone='negative'] {
    color: #fca5a5;
  }
  .hs-health-rest {
    display: grid;
    gap: 0.3rem;
    align-content: center;
    min-width: 0;
  }
  /* Segmented control look: one joined shell, divided segments. */
  .hs-rest-pills {
    display: flex;
    width: 100%;
    overflow: hidden;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.45rem;
    background: rgb(8 10 14 / 0.6);
  }
  .hs-rest-pill {
    flex: 1 1 0;
    min-width: 3.1rem;
    min-height: 2.6rem;
    padding: 0.35rem 0.3rem;
    border: 0;
    border-right: 1px solid var(--hs-line-soft);
    background: transparent;
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.15;
    white-space: nowrap;
    cursor: pointer;
    touch-action: manipulation;
    transition:
      background-color var(--hs-dur-fast) var(--hs-ease-out),
      color var(--hs-dur-fast) var(--hs-ease-out);
  }
  .hs-rest-pill:last-child {
    border-right: 0;
  }
  .hs-rest-pill:hover:not(:disabled) {
    background: color-mix(in oklab, var(--hs-rim) 16%, transparent);
  }
  .hs-rest-pill:active:not(:disabled) {
    transform: translateY(1px) scale(0.98);
  }
  .hs-rest-pill:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .hs-rest-pill:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
  .hs-rest-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }
  .hs-health-rest-hint {
    color: var(--hs-dim);
    font-size: 0.76rem;
    line-height: 1.35;
  }
  .hs-health-reports {
    display: grid;
    gap: 0.35rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .hs-health-wire {
    display: grid;
    gap: 0.25rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hs-health-wire-item {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-size: 0.85rem;
    line-height: 1.45;
  }
  .hs-health-wire-dot {
    flex: none;
    width: 0.5rem;
    height: 0.5rem;
    margin-top: 0.35rem;
    border-radius: 999px;
    background: var(--hs-warn);
  }
  .hs-health-wire-dot[data-severity='season-ending'] {
    background: var(--hs-bad);
  }
  .hs-health-wire-meta {
    display: block;
    margin-top: 0.15rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
  }
  @media (min-width: 720px) {
    .hs-health-effect-strip {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (max-width: 720px) {
    .hs-health-controls {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-health-staff-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-health-staff-card {
      min-height: 0;
    }
  }
  @media (max-width: 480px) {
    .hs-health-portrait {
      width: 2.5rem;
      height: 2.5rem;
    }
    .hs-health-name {
      font-size: 1rem;
    }
    .hs-rest-pill {
      min-height: 2.6rem;
      font-size: 0.78rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-health-staff-card,
    :global(.hs-health-row),
    .hs-rest-pill {
      transition: none;
    }
    .hs-health-staff-card:hover:not(:disabled) {
      transform: none;
    }
  }
</style>
