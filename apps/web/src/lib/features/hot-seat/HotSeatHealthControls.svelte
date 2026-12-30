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
  import Select from '#lib/components/ui/Select.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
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
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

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
  let restSelection = $state<Record<string, string>>({});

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
    restSelection = { ...restSelection, [player.playerId]: '' };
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
          class="m-0 mt-0.5 font-display text-2xl leading-none font-extrabold uppercase"
        >
          Training room
        </h3>
        <p class="m-0 mt-1 max-w-[62ch] text-xs leading-relaxed text-[var(--hs-muted)]">
          Tune injury frequency and medical staff quality, then manage availability, rest days, and
          return-to-play limits for {team.displayName}.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" tone="ghost" disabled={controller.busy} onclick={restoreArcadeDefaults}>
          <RotateCcw size={14} aria-hidden="true" /> Arcade default
        </Button>
        <Button
          size="sm"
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
          class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase"
        >
          Medical chart
        </h3>
        <p class="m-0 mt-1 max-w-prose text-xs leading-relaxed text-[var(--hs-muted)]">
          Injury severity ranges from day-to-day knocks to rare season-ending tears. Returning
          players carry rust and a minutes limit until they settle back in.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        <Badge tone="accent">Day-to-day</Badge>
        <Badge tone="accent">Short-term</Badge>
        <Badge tone="negative">Long-term</Badge>
        <Badge tone="negative">Season-ending</Badge>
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
          <li class="hs-health-row" data-status={row.status}>
            <div class="hs-health-identity">
              <span class="hs-health-portrait">
                <HotSeatPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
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
                  High fatigue — consider a rest day
                </p>
              {:else}
                <p class="hs-health-condition-line" data-tone="positive">Cleared to play</p>
              {/if}
              <div class="hs-health-load-line">
                <span>Load risk <strong>{riskScaleLabel(row.loadRisk)}</strong></span>
                <span>7d <strong>{Math.round(row.acuteMinutes)}m</strong></span>
                <span>
                  GP <strong>{health?.gamesPlayed ?? 0}</strong> · MISSED
                  <strong>{health?.gamesMissed ?? 0}</strong>
                </span>
              </div>
            </div>

            <div class="hs-health-fatigue">
              <div class="hs-health-fatigue-head">
                <span>Fatigue</span>
                <strong>{Math.round(row.fatigue)}/100</strong>
              </div>
              <Meter
                value={row.fatigue}
                min={0}
                max={100}
                size="sm"
                tone={fatigueTone(row.fatigue)}
                ariaLabel={`Fatigue for ${row.player.displayName}`}
                valueText={`${Math.round(row.fatigue)} out of 100`}
                class="mt-1"
              />
            </div>

            <div class="hs-health-actions">
              {#if health !== null && health.restUntilDay !== null && health.restUntilDay !== undefined}
                <Button
                  size="sm"
                  tone="ghost"
                  disabled={controller.busy}
                  onclick={() => void setRestDays(row.player, 0)}
                >
                  Clear rest
                </Button>
              {:else}
                <Select
                  label={`Rest days for ${row.player.displayName}`}
                  hideLabel
                  size="sm"
                  value={restSelection[row.player.playerId] ?? ''}
                  disabled={controller.busy || row.status === 'out'}
                  onchange={(event) => {
                    const selected = Number((event.currentTarget as HTMLSelectElement).value);
                    if (Number.isFinite(selected) && selected > 0) {
                      void setRestDays(row.player, selected);
                    }
                  }}
                >
                  <option value="">{row.status === 'out' ? 'Out' : 'Rest days…'}</option>
                  <option value="1">Next game (1d)</option>
                  <option value="3">Rest 3d</option>
                  <option value="7">Rest 7d</option>
                </Select>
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
    position: relative;
    overflow: hidden;
  }

  :global(.hs-health-monitor)::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    background: linear-gradient(
      180deg,
      var(--hs-rim) 0%,
      color-mix(in oklab, var(--hs-rim) 35%, transparent) 55%,
      transparent 100%
    );
  }

  .hs-health-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
  }

  .hs-health-status-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.75rem;
    color: var(--hs-muted);
  }

  .hs-health-save-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.25rem 0.5rem;
    border: 1px solid;
    border-radius: 0.2rem;
    font-family: var(--hs-font-mono);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-health-controls {
    display: grid;
    gap: 1rem;
    min-width: 0;
    align-items: stretch;
  }

  .hs-health-dial,
  .hs-health-staff {
    display: grid;
    align-content: start;
    gap: 0.75rem;
    min-width: 0;
    padding: 0.9rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius);
    background:
      radial-gradient(
        90% 110% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 11%, transparent) 0%,
        transparent 62%
      ),
      var(--hs-surface-well);
  }

  .hs-health-block-title {
    margin: 0.1rem 0 0;
    font-family: var(--hs-font-display);
    font-size: 1.35rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.01em;
    text-transform: uppercase;
  }

  .hs-health-dial-readout {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .hs-health-dial-readout strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 2.2rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.01em;
    line-height: 0.9;
  }

  .hs-health-dial-readout small {
    margin-left: 0.08rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .hs-health-range-label {
    display: block;
    padding: 0.25rem 0;
  }

  .hs-health-range {
    width: 100%;
    accent-color: var(--hs-select);
    cursor: pointer;
  }

  .hs-health-range:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-health-range-ticks {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-top: -0.25rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .hs-health-range-ticks span[data-active='true'] {
    color: var(--hs-select);
  }

  .hs-health-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    line-height: 1.45;
  }

  .hs-health-effect-strip {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .hs-health-effect-strip > div {
    display: grid;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.45rem 0.5rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.22rem;
    background: rgb(8 10 14 / 0.55);
  }

  .hs-health-effect-strip span {
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.5rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    line-height: 1.2;
    text-transform: uppercase;
  }

  .hs-health-effect-strip strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .hs-health-staff-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.5rem;
  }

  .hs-health-staff-card {
    display: grid;
    align-content: start;
    gap: 0.4rem;
    min-height: 7.4rem;
    padding: 0.6rem 0.65rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: linear-gradient(180deg, rgb(23 28 37 / 0.88) 0%, rgb(11 14 19 / 0.94) 100%);
    color: var(--hs-muted);
    text-align: left;
    cursor: pointer;
    outline: none;
    transition:
      border-color 120ms ease,
      background-color 120ms ease,
      transform 120ms ease;
  }

  .hs-health-staff-card:hover:not(:disabled) {
    border-color: var(--hs-line-strong);
    color: var(--hs-ink);
    transform: translateY(-1px);
  }

  .hs-health-staff-card:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-health-staff-card[data-selected='true'] {
    border-color: var(--hs-select);
    background:
      radial-gradient(
        90% 120% at 0% 0%,
        color-mix(in oklab, var(--hs-rim) 22%, transparent) 0%,
        transparent 68%
      ),
      linear-gradient(180deg, rgb(26 32 42 / 0.96) 0%, rgb(12 15 21 / 0.98) 100%);
    color: var(--hs-ink);
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--hs-select) 46%, transparent),
      0 12px 24px -18px rgb(255 218 70 / 0.65);
  }

  .hs-health-staff-card:disabled {
    cursor: wait;
    opacity: 0.6;
  }

  .hs-health-staff-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .hs-health-staff-top strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.15rem;
    font-weight: 800;
    line-height: 1;
    letter-spacing: 0.015em;
    text-transform: uppercase;
  }

  .hs-health-pips {
    display: inline-flex;
    align-items: flex-end;
    gap: 0.14rem;
  }

  .hs-health-pips i {
    display: block;
    width: 0.24rem;
    height: 0.45rem;
    border-radius: 1px;
    background: rgb(243 241 235 / 0.14);
  }

  .hs-health-pips i:nth-child(2) {
    height: 0.62rem;
  }

  .hs-health-pips i:nth-child(3) {
    height: 0.8rem;
  }

  .hs-health-pips i:nth-child(4) {
    height: 0.98rem;
  }

  .hs-health-pips i[data-on='true'] {
    background: var(--hs-select);
  }

  .hs-health-staff-hint {
    font-size: 0.68rem;
    line-height: 1.35;
  }

  .hs-health-staff-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.45rem;
    margin-top: auto;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.52rem;
    font-weight: 700;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .hs-health-staff-card[data-selected='true'] .hs-health-staff-stats {
    color: var(--hs-select);
  }

  .hs-health-board {
    display: grid;
    gap: 0.55rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-health-row {
    position: relative;
    display: grid;
    gap: 0.65rem 0.9rem;
    min-width: 0;
    padding: 0.7rem 0.75rem 0.7rem 0.95rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(10 12 17 / 0.55);
  }

  .hs-health-row::before {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 3px;
    border-radius: var(--hs-radius-sm) 0 0 var(--hs-radius-sm);
    background: var(--hs-good);
  }

  .hs-health-row[data-status='out'] {
    border-color: rgb(239 77 77 / 0.32);
    background: rgb(239 77 77 / 0.06);
  }

  .hs-health-row[data-status='out']::before {
    background: var(--hs-bad);
  }

  .hs-health-row[data-status='resting']::before,
  .hs-health-row[data-status='returning']::before,
  .hs-health-row[data-status='load-watch']::before {
    background: var(--hs-warn);
  }

  .hs-health-identity {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .hs-health-portrait {
    display: block;
    width: 2.8rem;
    height: 2.8rem;
    flex: none;
    overflow: hidden;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
  }

  .hs-health-name {
    color: var(--hs-ink);
    font-size: 0.86rem;
    font-weight: 700;
    line-height: 1.2;
  }

  .hs-health-meta,
  .hs-health-history {
    display: block;
    margin-top: 0.1rem;
    overflow: hidden;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.6rem;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hs-health-history {
    color: var(--hs-dim);
  }

  .hs-health-condition {
    display: grid;
    align-content: center;
    gap: 0.28rem;
    min-width: 0;
  }

  .hs-health-condition-line {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.72rem;
    font-weight: 600;
    line-height: 1.35;
  }

  .hs-health-condition-line[data-tone='negative'] {
    color: #fca5a5;
  }

  .hs-health-condition-line[data-tone='accent'] {
    color: #fcd34d;
  }

  .hs-health-condition-line[data-tone='positive'] {
    color: var(--hs-good);
  }

  .hs-health-load-line {
    display: flex;
    flex-wrap: wrap;
    gap: 0.15rem 0.65rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.55rem;
    font-weight: 600;
    line-height: 1.35;
    text-transform: uppercase;
  }

  .hs-health-load-line strong {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-health-fatigue {
    min-width: 0;
  }

  .hs-health-fatigue-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    font-weight: 600;
    text-transform: uppercase;
  }

  .hs-health-fatigue-head strong {
    color: var(--hs-ink);
    font-weight: 700;
  }

  .hs-health-actions {
    display: flex;
    align-items: center;
    min-width: 7.4rem;
  }

  .hs-health-actions :global(.ui-field) {
    width: 100%;
  }

  .hs-health-reports {
    display: grid;
    gap: 0.5rem;
    padding-top: 0.85rem;
    border-top: 1px solid var(--hs-line-soft);
  }

  .hs-health-wire {
    display: grid;
    gap: 0.45rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hs-health-wire-item {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    min-width: 0;
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.22rem;
    background: rgb(8 10 14 / 0.45);
  }

  .hs-health-wire-dot {
    width: 0.5rem;
    height: 0.5rem;
    margin-top: 0.3rem;
    flex: none;
    border-radius: 999px;
    background: var(--hs-warn);
  }

  .hs-health-wire-dot[data-severity='long-term'],
  .hs-health-wire-dot[data-severity='season-ending'] {
    background: var(--hs-bad);
  }

  .hs-health-wire-meta {
    display: block;
    margin-top: 0.1rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-mono);
    font-size: 0.58rem;
    line-height: 1.4;
  }

  @media (min-width: 1024px) {
    .hs-health-controls {
      grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
    }

    .hs-health-row {
      grid-template-columns:
        minmax(13rem, 1.15fr) minmax(10rem, 1fr) minmax(7.5rem, 0.65fr)
        auto;
      align-items: center;
    }
  }

  @media (max-width: 639px) {
    .hs-health-effect-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .hs-health-staff-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hs-health-staff-card {
      min-height: 0;
    }

    .hs-health-actions {
      min-width: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hs-health-staff-card {
      transition: none !important;
    }
  }
</style>
