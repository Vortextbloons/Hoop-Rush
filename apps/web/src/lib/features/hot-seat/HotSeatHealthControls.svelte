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
    hotSeatTrainingProfileOf,
  } from '@hoop-rush/engine';
  import { HeartPulse, RotateCcw, Save, ShieldCheck } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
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

  let frequency = $state<number>(untrack(() => hotSeatHealthSettingsOf(run).injuryFrequency));
  let staffQuality = $state<HotSeatTrainingStaffQuality>(
    untrack(() => hotSeatHealthSettingsOf(run).trainingStaffQuality),
  );
  let announcement = $state('');
  let planError = $state<string | null>(null);
  let planNotice = $state<string | null>(null);
  let restError = $state<string | null>(null);
  let restNotice = $state<string | null>(null);

  const dirty = $derived(
    frequency !== savedSettings.injuryFrequency ||
      staffQuality !== savedSettings.trainingStaffQuality,
  );

  const previewProfile = $derived(
    hotSeatTrainingProfileOf({
      coaching: run.coaching,
      healthSettings: { injuryFrequency: frequency, trainingStaffQuality: staffQuality },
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

  const outCount = $derived(rows.filter((row) => row.status === 'out').length);
  const recoveringCount = $derived(rows.filter((row) => row.status === 'returning').length);
  const restingCount = $derived(rows.filter((row) => row.status === 'resting').length);
  const loadWatchCount = $derived(rows.filter((row) => row.status === 'load-watch').length);
  const availableCount = $derived(
    rows.filter((row) => row.status !== 'out' && row.status !== 'resting').length,
  );
  const teamLoad = $derived(teamHealth?.trainingLoad ?? 0);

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

  function loadTone(load: number): 'default' | 'muted' | 'accent' | 'negative' {
    if (load >= 70) return 'negative';
    if (load >= 45) return 'accent';
    return 'default';
  }

  function riskScaleLabel(scale: number): string {
    return `${scale.toFixed(2)}×`;
  }

  function durabilityDeltaLabel(row: HealthBoardRow): string {
    const delta = row.durabilityRating - row.durabilityBase;
    if (delta === 0) return '';
    const sign = delta > 0 ? '+' : '-';
    return ` (${sign}${String(Math.abs(delta))})`;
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
    if (controller.busy) return;
    staffQuality = next;
    planError = null;
    planNotice = null;
    announcement = `${staffQualityLabel(next)} training staff selected. Save to apply.`;
  }

  function restoreArcadeDefaults(): void {
    if (controller.busy) return;
    frequency = HOT_SEAT_INJURY_FREQUENCY_DEFAULT;
    staffQuality = 'standard';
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
        trainingStaffQuality: staffQuality,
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
    class="hs-glass hs-glass-rim hs-health-monitor grid content-start gap-4"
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
        <p class="m-0 mt-1.5 max-w-[62ch] text-sm leading-relaxed text-[var(--hs-muted)]">
          Set how often injuries hit and how good your medical staff is — then rest players from the
          chart below.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button tone="ghost" disabled={controller.busy} onclick={restoreArcadeDefaults}>
          <RotateCcw size={15} aria-hidden="true" /> Arcade default
        </Button>
        <Button
          tone={dirty ? 'primary' : 'secondary'}
          disabled={controller.busy || !dirty}
          onclick={() => void saveHealthPlan()}
        >
          <Save size={14} aria-hidden="true" /> Save health plan
        </Button>
      </div>
    </div>

    <div class="hs-health-status-line">
      <span
        class={[
          'hs-health-save-chip',
          dirty
            ? 'border-[rgb(255_218_70/0.45)] bg-[rgb(255_218_70/0.1)] text-[#ffda46]'
            : 'border-[var(--hs-line)] bg-[rgb(18_22_29/0.7)] text-[var(--hs-muted)]',
        ]}
        role="status"
      >
        {dirty ? 'Unsaved changes' : 'Health plan saved'}
      </span>
      {#if planNotice !== null}
        <span class="text-[var(--hs-good)]">{planNotice}</span>
      {:else if dirty}
        <span>Save to apply injury frequency and staff quality from your next game.</span>
      {:else}
        <span>
          Injury frequency {String(savedSettings.injuryFrequency)}% ·
          {staffQualityLabel(savedSettings.trainingStaffQuality)} staff.
        </span>
      {/if}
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
          <span data-active={frequency > 70 && frequency <= 110 ? 'true' : undefined}
            >100 Standard</span
          >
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
          training with {staffQualityLabel(staffQuality).toLowerCase()} staff.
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

        <div class="hs-health-staff-grid" role="group" aria-label="Select training staff quality">
          {#each HOT_SEAT_TRAINING_STAFF_QUALITIES as quality, index (quality)}
            {@const selected = staffQuality === quality}
            {@const profile = staffCardProfile(quality)}
            <button
              type="button"
              class="hs-health-staff-card"
              aria-pressed={selected}
              data-selected={selected ? 'true' : undefined}
              disabled={controller.busy}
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
          Staff quality applies to your team only. Injury frequency applies league-wide, and
          practice intensity shapes both injury risk and recovery speed.
        </p>
      </section>
    </div>

    <StatGrid columns={5} mobile={2}>
      <StatTile
        label="Available"
        size="lg"
        surface="tile"
        tone={outCount > 0 ? 'default' : 'primary'}
        value={String(availableCount)}
        note={`${roster.length} under contract`}
      />
      <StatTile
        label="Out injured"
        size="lg"
        surface="tile"
        tone={outCount > 0 ? 'negative' : 'default'}
        value={String(outCount)}
        note={outCount === 0 ? 'Full strength' : 'Unavailable'}
      />
      <StatTile
        label="Returning"
        size="lg"
        surface="tile"
        tone={recoveringCount > 0 ? 'accent' : 'default'}
        value={String(recoveringCount)}
        note={recoveringCount === 0 ? 'No rust limits' : 'Rust / minutes limit'}
      />
      <StatTile
        label="Resting"
        size="lg"
        surface="tile"
        tone={restingCount > 0 ? 'accent' : 'default'}
        value={String(restingCount)}
        note={restingCount === 0 ? 'No planned rest' : 'Rest days set'}
      />
      <StatTile
        label="Team load"
        size="lg"
        surface="tile"
        tone={loadTone(teamLoad)}
        value={String(Math.round(teamLoad))}
        note={loadWatchCount > 0 ? `${loadWatchCount} on load watch` : 'Conditioning 0–100'}
      />
    </StatGrid>
  </Panel>

  <Panel
    as="section"
    padding="md"
    class="hs-glass grid content-start gap-3"
    aria-labelledby="hs-health-chart-heading"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="hs-kicker">Availability · durability · rest</p>
        <h3
          id="hs-health-chart-heading"
          class="m-0 mt-0.5 font-display text-3xl leading-none font-extrabold uppercase"
        >
          Medical chart
        </h3>
        <p class="m-0 mt-1.5 max-w-prose text-sm leading-relaxed text-[var(--hs-muted)]">
          Who can play, who needs rest, and who's coming back on a minutes limit.
        </p>
      </div>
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
      <ul class="hs-health-board" aria-label={`${team.displayName} medical chart`}>
        {#each rows as row (row.player.playerId)}
          {@const health = row.health}
          {@const statusLabel = healthStatusLabel(row.status)}
          {@const resting =
            health !== null && health.restUntilDay !== null && health.restUntilDay !== undefined}
          <li class="hs-health-row" data-status={row.status}>
            <div class="hs-health-identity">
              <span class="hs-health-portrait">
                <PlayerPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong class="hs-health-name">{row.player.displayName}</strong>
                  <Badge tone={healthStatusTone(row.status)}>{statusLabel}</Badge>
                  {#if row.status === 'out' && health !== null}
                    <Badge tone={injurySeverityTone(row.severity)}>
                      {row.severity === null ? 'Injury' : injurySeverityLabel(row.severity)}
                    </Badge>
                  {/if}
                </div>
                <span class="hs-health-meta">
                  {formatPositions(row.player.positions.playable)} · Age {row.player.age} · Durability
                  {row.durabilityRating}{durabilityDeltaLabel(row)}
                </span>
                <span class="hs-health-history">
                  {durabilityHistoryLabel(row.historyTier)}{#if row.historyNote !== null}
                    · {row.historyNote}{/if}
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
              <p class="hs-health-load-line">
                Load risk <strong>{riskScaleLabel(row.loadRisk)}</strong>
                <span aria-hidden="true">·</span> GP <strong>{health?.gamesPlayed ?? 0}</strong>
                <span aria-hidden="true">·</span> Missed <strong>{health?.gamesMissed ?? 0}</strong>
              </p>
            </div>

            <div class="hs-health-fatigue">
              <div class="hs-health-fatigue-head">
                <span>Fatigue</span>
                <strong>{Math.round(row.fatigue)}<small>/100</small></strong>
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
              <span class="hs-health-rest-label" id={`hs-rest-label-${row.player.playerId}`}>
                Rest
              </span>
              {#if resting}
                <div class="hs-rest-row">
                  <Badge tone="accent">Resting until day {String(health?.restUntilDay ?? '')}</Badge
                  >
                  <Button
                    tone="secondary"
                    disabled={controller.busy}
                    aria-label={`Clear rest for ${row.player.displayName}`}
                    onclick={() => void setRestDays(row.player, 0)}
                  >
                    Clear rest
                  </Button>
                </div>
              {:else}
                <div
                  class="hs-rest-pills"
                  role="group"
                  aria-labelledby={`hs-rest-label-${row.player.playerId}`}
                >
                  <button
                    type="button"
                    class="hs-rest-pill"
                    disabled={controller.busy || row.status === 'out'}
                    aria-label={`Rest ${row.player.displayName} for the next game`}
                    onclick={() => void setRestDays(row.player, 1)}
                  >
                    Next game
                  </button>
                  <button
                    type="button"
                    class="hs-rest-pill"
                    disabled={controller.busy || row.status === 'out'}
                    aria-label={`Rest ${row.player.displayName} for 3 days`}
                    onclick={() => void setRestDays(row.player, 3)}
                  >
                    3 days
                  </button>
                  <button
                    type="button"
                    class="hs-rest-pill"
                    disabled={controller.busy || row.status === 'out'}
                    aria-label={`Rest ${row.player.displayName} for 7 days`}
                    onclick={() => void setRestDays(row.player, 7)}
                  >
                    7 days
                  </button>
                </div>
                {#if row.status === 'out'}
                  <span class="hs-health-rest-hint">Out — rest unavailable</span>
                {/if}
              {/if}
            </div>
          </li>
        {/each}
      </ul>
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
  .hs-health-status-line {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.82rem;
  }
  .hs-health-save-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.28rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 700;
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
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.35rem;
  }
  .hs-health-staff-card {
    display: grid;
    gap: 0.4rem;
    min-height: 7.5rem;
    padding: 0.7rem 0.75rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background: rgb(243 241 235 / 0.03);
    color: var(--hs-ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .hs-health-staff-card:hover:not(:disabled) {
    border-color: color-mix(in oklab, var(--hs-rim) 48%, var(--hs-line));
  }
  .hs-health-staff-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  .hs-health-staff-card[data-selected='true'] {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 10%, transparent);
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
  .hs-health-board {
    display: grid;
    gap: 0.65rem;
  }
  .hs-health-row {
    position: relative;
    display: grid;
    gap: 0.65rem 1rem;
    padding: 0.85rem 0.9rem 0.85rem 1.05rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 4px solid var(--hs-good);
    border-radius: var(--hs-radius);
    background: var(--hs-surface-well);
  }
  .hs-health-row[data-status='out'] {
    border-left-color: var(--hs-bad);
    background: color-mix(in oklab, var(--hs-bad) 6%, var(--hs-surface-well));
  }
  .hs-health-row[data-status='load-watch'],
  .hs-health-row[data-status='resting'],
  .hs-health-row[data-status='returning'] {
    border-left-color: var(--hs-warn);
  }
  .hs-health-identity {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    min-width: 0;
  }
  .hs-health-portrait {
    display: block;
    flex: none;
    width: 3.25rem;
    height: 3.25rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(18 21 30 / 0.9);
  }
  .hs-health-name {
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1.05;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }
  .hs-health-meta,
  .hs-health-history {
    display: block;
    color: var(--hs-muted);
    font-size: 0.75rem;
    line-height: 1.4;
  }
  .hs-health-meta {
    margin-top: 0.15rem;
    font-family: var(--hs-font-mono);
  }
  .hs-health-condition {
    display: grid;
    gap: 0.25rem;
    min-width: 0;
    align-content: center;
  }
  .hs-health-condition-line {
    margin: 0;
    font-size: 1rem;
    font-weight: 800;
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
    line-height: 1.45;
  }
  .hs-health-load-line strong {
    color: var(--hs-ink);
  }
  .hs-health-fatigue {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
    align-content: center;
  }
  .hs-health-fatigue-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .hs-health-fatigue-head strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    letter-spacing: 0;
    font-variant-numeric: tabular-nums;
  }
  .hs-health-fatigue-head strong small {
    font-size: 0.75rem;
    color: var(--hs-muted);
  }
  .hs-health-rest {
    display: grid;
    gap: 0.35rem;
    align-content: center;
    min-width: 0;
  }
  .hs-health-rest-label {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .hs-rest-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .hs-rest-pill {
    flex: 1 1 0;
    min-width: 4.6rem;
    min-height: 2.9rem;
    padding: 0.45rem 0.55rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-ink);
    font: inherit;
    font-size: 0.85rem;
    font-weight: 700;
    line-height: 1.15;
    cursor: pointer;
    touch-action: manipulation;
    transition:
      border-color var(--hs-dur-fast) var(--hs-ease-out),
      background-color var(--hs-dur-fast) var(--hs-ease-out),
      transform var(--hs-dur-fast) var(--hs-ease-out);
  }
  .hs-rest-pill:hover:not(:disabled) {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 14%, transparent);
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
    font-size: 0.75rem;
  }
  @media (min-width: 900px) {
    .hs-health-row {
      grid-template-columns: minmax(15rem, 1.25fr) minmax(11rem, 1fr) minmax(8.5rem, 0.7fr) minmax(
          13rem,
          auto
        );
      align-items: center;
    }
    .hs-rest-pills {
      flex-wrap: nowrap;
    }
  }
  .hs-health-reports {
    display: grid;
    gap: 0.3rem;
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
  @media (max-width: 899px) {
    .hs-rest-pills {
      max-width: 26rem;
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
</style>
