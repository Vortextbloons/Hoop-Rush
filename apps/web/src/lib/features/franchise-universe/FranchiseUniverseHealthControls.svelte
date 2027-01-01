<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import { untrack } from 'svelte';
  import type { UniversePlayer, UniverseState, UniverseTrainingStaffQuality } from '@hoop-rush/data-contracts';
  import { UNIVERSE_INJURY_FREQUENCY_DEFAULT, UNIVERSE_TRAINING_STAFF_QUALITIES } from '@hoop-rush/data-contracts';
  import { universeHealthSettingsOf, universeStaffQualityForTeam, universeTrainingProfileOf } from '@hoop-rush/engine';
  import { HeartPulse, RotateCcw, Save, ShieldCheck, SlidersHorizontal } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Card from '#lib/components/ui/Card.svelte';
  import CardGrid from '#lib/components/ui/CardGrid.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    frequencyBandLabel,
    frequencyHint,
    healthStatusLabel,
    healthStatusTone,
    injuryGamesLabel,
    injurySeverityLabel,
    injurySeverityTone,
    staffQualityHint,
    staffQualityLabel,
  } from './universe-health-presentation.js';
  import {
    buildUniverseHealthBoardModel,
    durabilityRecordLabel,
    fatigueTone,
    restDecisionForRun,
    returningConditionLabel,
    riskScaleLabel,
    severityOfInjuryEvent as severityOfEvent,
    staffCardProfile,
  } from './universe-health-board.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const { team, savedSettings, staffControlled, performanceStaff, rows, statusSummary, recentInjuries } = $derived(
    buildUniverseHealthBoardModel(run),
  );

  let frequency = $state<number>(untrack(() => universeHealthSettingsOf(run).injuryFrequency));
  // The dial is a shortcut onto the saved Universe Settings value: when that
  // value changes elsewhere (the settings dialog), the dial follows it.
  let syncedFrequency = untrack(() => savedSettings.injuryFrequency);
  $effect(() => {
    const saved = savedSettings.injuryFrequency;
    if (saved !== syncedFrequency) {
      syncedFrequency = saved;
      frequency = saved;
    }
  });
  let staffQuality = $state<UniverseTrainingStaffQuality>(untrack(() => universeHealthSettingsOf(run).trainingStaffQuality));
  const effectiveStaffQuality = $derived<UniverseTrainingStaffQuality>(
    staffControlled ? (universeStaffQualityForTeam(run, run.userTeamId) ?? 'standard') : staffQuality,
  );
  let announcement = $state('');
  let planError = $state<string | null>(null);
  let planNotice = $state<string | null>(null);
  let restError = $state<string | null>(null);
  let restNotice = $state<string | null>(null);

  const dirty = $derived(
    frequency !== savedSettings.injuryFrequency || (!staffControlled && staffQuality !== savedSettings.trainingStaffQuality),
  );

  // The Save button is disabled whenever there is nothing to save, so the
  // reason has to sit next to it in plain text instead of living only in
  // the button\'s dimmed state.
  const saveHint = $derived(
    dirty
      ? 'Unsaved changes — save to apply them from your next game.'
      : staffControlled
        ? 'No changes to save — injury frequency is unchanged. Training staff quality is set by your performance staff.'
        : 'No changes to save — adjust injury frequency or training staff quality, then save.',
  );

  const previewProfile = $derived(
    universeTrainingProfileOf({
      coaching: run.coaching,
      healthSettings: { injuryFrequency: frequency, trainingStaffQuality: effectiveStaffQuality },
    }),
  );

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

  function editStaffQuality(next: UniverseTrainingStaffQuality): void {
    if (controller.busy) return;
    if (staffControlled) {
      announcement = `Training staff quality is set by your performance staff (${performanceStaff?.displayName ?? 'vacant slot'} · ${staffQualityLabel(effectiveStaffQuality).toLowerCase()} tier). Change it in Staff & Ops.`;
      return;
    }
    staffQuality = next;
    planError = null;
    planNotice = null;
    announcement = `${staffQualityLabel(next)} training staff selected. Save to apply.`;
  }

  function restoreLeagueDefaults(): void {
    if (controller.busy) return;
    frequency = UNIVERSE_INJURY_FREQUENCY_DEFAULT;
    if (!staffControlled) staffQuality = 'standard';
    planError = null;
    planNotice = null;
    announcement = 'League-default health settings restored. Save to apply.';
  }

  async function saveHealthPlan(): Promise<void> {
    if (controller.busy || !dirty) return;
    clearFeedback();
    // One atomic health command carries both changes: its handler writes
    // frequency through the Universe Settings owner, so the pair can never
    // half-apply if a later save were to fail.
    const frequencyChanged = frequency !== savedSettings.injuryFrequency;
    const staffChanged = !staffControlled && staffQuality !== savedSettings.trainingStaffQuality;
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-health-settings',
        ...(frequencyChanged ? { injuryFrequency: frequency } : {}),
        ...(staffChanged ? { trainingStaffQuality: effectiveStaffQuality } : {}),
      },
      { busyLabel: 'Saving health settings…', successPrefix: 'Health settings saved.' },
    );
    if (ok) {
      planNotice = 'Health settings saved. They apply from your next game.';
      announcement = planNotice;
    } else {
      planError = controller.error ?? controller.notice?.text ?? 'Health settings could not be saved. Try again.';
    }
  }

  async function setRestDays(player: UniversePlayer, restDays: number): Promise<void> {
    if (controller.busy) return;
    clearFeedback();
    const ok = await controller.dispatch(
      { type: 'set-hot-seat-rest', playerId: player.playerId, restDays },
      {
        busyLabel: restDays <= 0 ? `Clearing rest for ${player.displayName}…` : `Setting rest for ${player.displayName}…`,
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
      restError = controller.error ?? controller.notice?.text ?? 'Rest plan could not be saved. Try again.';
    }
  }

  const frequencyProgress = $derived(Math.min(100, Math.max(0, (frequency / 150) * 100)));

  const restDecision = $derived(restDecisionForRun(run));
  let dismissedRestPlayerId = $state<string | null>(null);
  const showRestDecision = $derived(restDecision !== null && dismissedRestPlayerId !== restDecision.playerId);
  const restDecisionPlayer = $derived(
    restDecision === null ? null : (rows.find((row) => row.player.playerId === restDecision.playerId)?.player ?? null),
  );

  // Training Room triage groups: who is out, who is limited, who is cleared.
  const outRows = $derived(rows.filter((row) => row.status === 'out'));
  const limitedRows = $derived(rows.filter((row) => row.status === 'returning' || row.status === 'resting' || row.status === 'load-watch'));
  const healthyCount = $derived(rows.filter((row) => row.status === 'available').length);
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <p class="sr-only" role="status" aria-live="polite">{announcement}</p>

  <!-- Training Room dashboard: who is hurt first, settings second. -->
  <Panel as="section" padding="roomy" class="hs-glass hs-health-panel grid content-start gap-3" aria-labelledby="hs-training-room-heading">
    <SectionHeading level={3} size="lg" title="Training Room" headingId="hs-training-room-heading">
      {#snippet actions()}
        <div class="hs-training-counts" aria-label="Roster availability">
          <span class="hs-training-count" data-tone="positive"><strong>{healthyCount}</strong> Available</span>
          <span class="hs-training-count" data-tone="warning"><strong>{limitedRows.length}</strong> Limited</span>
          <span class="hs-training-count" data-tone="negative"><strong>{outRows.length}</strong> Out</span>
        </div>
      {/snippet}
    </SectionHeading>

    {#if outRows.length === 0 && limitedRows.length === 0}
      <p class="m-0 text-sm text-[var(--hs-muted)]">Everyone is cleared to play. Rest plans and the full medical chart are below.</p>
    {/if}

    {#if outRows.length > 0}
      <div class="hs-training-group">
        <h4 class="hs-training-group-title" data-tone="negative">Out</h4>
        {#each outRows as row (row.player.playerId)}
          <article class="hs-training-card" data-severity={row.severity ?? undefined}>
            <span class="hs-training-portrait">
              <PlayerPortrait
                playerId={row.player.playerId}
                displayName={row.player.displayName}
                appearance={appearanceWithTeamJersey(row.player)}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="hs-training-name">{row.player.displayName}</strong>
              <span class="hs-health-meta text-[var(--hs-muted)] font-mono hs-type-label">
                {#if row.health !== null}
                  {injuryGamesLabel(row.health)}{#if row.health.injuryLabel !== null}
                    · {row.health.injuryLabel}{/if}
                {:else}
                  Out
                {/if}
                · {formatPositions(row.player.positions.playable)}
              </span>
            </span>
            <span class="hs-training-actions">
              <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('rotation')}>Adjust rotation</Button>
              <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(row.player.playerId)}>Profile</Button>
            </span>
          </article>
        {/each}
      </div>
    {/if}

    {#if limitedRows.length > 0}
      <div class="hs-training-group">
        <h4 class="hs-training-group-title" data-tone="warning">Limited</h4>
        {#each limitedRows as row (row.player.playerId)}
          <article class="hs-training-card" data-limited="true">
            <span class="hs-training-portrait">
              <PlayerPortrait
                playerId={row.player.playerId}
                displayName={row.player.displayName}
                appearance={appearanceWithTeamJersey(row.player)}
                variant="circle"
              />
            </span>
            <span class="min-w-0 flex-1">
              <strong class="hs-training-name">{row.player.displayName}</strong>
              <span class="hs-health-meta text-[var(--hs-muted)] font-mono hs-type-label">
                {#if row.health !== null && row.status === 'returning'}
                  {returningConditionLabel(row.health)}
                {:else if row.health !== null && row.status === 'resting'}
                  Resting through day {String(row.health.restUntilDay ?? '')}
                {:else}
                  High fatigue — rest recommended
                {/if}
                · {formatPositions(row.player.positions.playable)} · Fatigue {Math.round(row.fatigue)}
              </span>
            </span>
            <span class="hs-training-actions">
              {#if row.status !== 'resting'}
                <Button
                  size="sm"
                  tone="secondary"
                  disabled={controller.busy}
                  aria-label={`Rest ${row.player.displayName} for the next game`}
                  onclick={() => void setRestDays(row.player, 1)}
                >
                  Rest next game
                </Button>
              {/if}
              <Button size="sm" tone="ghost" onclick={() => controller.openPlayerProfile(row.player.playerId)}>Profile</Button>
            </span>
          </article>
        {/each}
      </div>
    {/if}

    {#if healthyCount > 0}
      <p class="m-0 text-xs text-[var(--hs-muted)]">
        {healthyCount} healthy — see the full medical chart below for fatigue, durability, and rest plans.
      </p>
    {/if}
  </Panel>

  <details class="hs-health-settings-details">
    <summary>
      League health settings
      <span class="hs-health-settings-hint">Injury frequency · training staff quality</span>
    </summary>

    <Panel
      as="section"
      padding="roomy"
      class="hs-glass hs-glass-rim hs-health-panel hs-health-monitor grid content-start gap-4"
      aria-labelledby="hs-health-monitor-heading"
    >
      <SectionHeading level={3} size="lg" title="Health plan" headingId="hs-health-monitor-heading">
        {#snippet actions()}
          <div class="flex flex-wrap items-center gap-2">
            <Button tone="secondary" class="hs-health-default-btn" disabled={controller.busy} onclick={restoreLeagueDefaults}>
              <RotateCcw size={15} aria-hidden="true" /> League default
            </Button>
            <Button
              tone={dirty ? 'primary' : 'secondary'}
              class="hs-health-save-btn"
              disabled={controller.busy || !dirty}
              aria-describedby="hs-health-save-hint"
              onclick={() => void saveHealthPlan()}
            >
              <Save size={15} aria-hidden="true" /> Save health plan
            </Button>
          </div>
        {/snippet}
      </SectionHeading>

      <p id="hs-health-save-hint" class="hs-health-save-hint m-0 text-[var(--hs-muted)] hs-type-ui" data-dirty={dirty ? 'true' : undefined}>
        {controller.busy ? 'Saving health settings…' : saveHint}
      </p>

      {#if planError !== null}
        <Alert tone="danger" title="Health settings not saved">{planError}</Alert>
      {/if}

      <div class="hs-health-controls">
        <section class="hs-health-dial" aria-label="Injury frequency">
          <SectionHeading level={4} size="roomy" eyebrow="League injury climate" title="Injury frequency">
            {#snippet actions()}
              <div class="hs-health-dial-readout">
                <strong>{frequency}<small>%</small></strong>
                <Badge tone={frequency <= 70 && frequency > 0 ? 'positive' : frequency > 110 ? 'negative' : 'accent'}>
                  {frequencyBandLabel(frequency)}
                </Badge>
              </div>
            {/snippet}
          </SectionHeading>

          <label class="hs-health-range-label flex items-center justify-between text-[var(--hs-muted)] hs-type-micro">
            <span class="sr-only">Injury frequency percentage</span>
            <input
              class="ui-range hs-health-range"
              type="range"
              min="0"
              max="150"
              step="1"
              value={frequency}
              style={`--ui-range-progress: ${String(frequencyProgress)}%;`}
              disabled={controller.busy}
              aria-valuetext={`${String(frequency)} percent, ${frequencyBandLabel(frequency)}`}
              oninput={(event) => editFrequency(event.currentTarget.valueAsNumber)}
            />
          </label>
          <div class="hs-health-range-ticks" aria-hidden="true">
            <span>Off</span>
            <span data-active={frequency >= 35 && frequency <= 70 ? 'true' : undefined}>55 Arcade</span>
            <span data-active={frequency > 70 && frequency <= 110 ? 'true' : undefined}> 100 Standard </span>
            <span data-active={frequency > 110 ? 'true' : undefined}>150 Max</span>
          </div>
          <p class="hs-health-note m-0 text-[var(--hs-muted)] hs-type-ui">
            {frequencyHint(frequency)}
          </p>
          <div>
            <Button
              size="sm"
              tone="ghost"
              disabled={controller.busy}
              aria-label="Open all Universe Settings: severity, duration, fatigue, careers, draft, and trade offers"
              onclick={() => controller.setUniverseSettingsOpen(true)}
            >
              <SlidersHorizontal size={14} aria-hidden="true" /> All universe settings
            </Button>
          </div>

          <StatGrid columns={4} mobile={2} gap="sm" class="hs-health-effect-strip">
            <StatTile label="Injury rate" value={riskScaleLabel(previewProfile.injuryRiskScale)} size="sm" />
            <StatTile label="Recovery" value={riskScaleLabel(previewProfile.recoveryScale)} size="sm" />
            <StatTile label="Return limits" value={`${String(Math.round(previewProfile.minutesLimitScale * 100))}%`} size="sm" />
            <StatTile label="Absence span" value={riskScaleLabel(previewProfile.durationScale)} size="sm" />
          </StatGrid>
          <p class="hs-health-note m-0 text-[var(--hs-muted)] hs-type-ui">
            Preview includes current practice load: {run.coaching.trainingIntensity ?? 'standard'}
            training with {staffQualityLabel(effectiveStaffQuality).toLowerCase()} staff.
          </p>
        </section>

        <section class="hs-health-staff" aria-label="Training staff quality">
          <SectionHeading level={4} size="roomy" eyebrow="Medical & performance staff" title="Training staff quality">
            {#snippet actions()}
              <ShieldCheck size={18} class="text-[var(--hs-rim-text)]" aria-hidden="true" />
            {/snippet}
          </SectionHeading>

          {#if staffControlled}
            <p id="hs-health-staff-locked-note" class="hs-health-staff-locked m-0 text-[var(--hs-muted)] hs-type-ui">
              Set by your performance staff — {performanceStaff?.displayName ?? 'vacant slot'} ·
              {staffQualityLabel(effectiveStaffQuality).toLowerCase()} tier. Manage it in Staff &amp; Ops; the tiers below stay readable so you
              can compare them.
            </p>
          {/if}

          <div
            class="hs-health-staff-grid"
            role="group"
            aria-label="Training staff quality"
            data-controlled={staffControlled ? 'true' : undefined}
          >
            {#each UNIVERSE_TRAINING_STAFF_QUALITIES as quality, index (quality)}
              {@const selected = effectiveStaffQuality === quality}
              {@const profile = staffCardProfile(quality)}
              <Button
                variant="surface"
                class="hs-health-staff-card"
                aria-pressed={selected}
                aria-disabled={staffControlled || undefined}
                aria-describedby={staffControlled ? 'hs-health-staff-locked-note' : 'hs-health-staff-note'}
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
                <span class="hs-health-staff-hint text-[var(--hs-muted)] hs-type-ui">{staffQualityHint(quality)}</span>
                <span class="hs-health-staff-stats flex flex-wrap text-[var(--hs-dim)] font-mono hs-type-label">
                  <span>Risk {riskScaleLabel(profile.injuryRiskScale)}</span>
                  <span>Recovery {riskScaleLabel(profile.recoveryScale)}</span>
                  <span>Limits {String(Math.round(profile.minutesLimitScale * 100))}%</span>
                </span>
              </Button>
            {/each}
          </div>
          <p id="hs-health-staff-note" class="hs-health-note m-0 text-[var(--hs-muted)] hs-type-ui">
            {#if staffControlled}
              Staff quality is set by your performance staff ({performanceStaff?.displayName ?? 'vacant slot'} · {staffQualityLabel(
                effectiveStaffQuality,
              ).toLowerCase()} tier). Hire and staff turnover are handled in Staff &amp; Ops.
            {:else}
              Staff quality applies to your team only. Injury frequency applies league-wide, and practice intensity shapes both injury risk
              and recovery speed.
            {/if}
          </p>
        </section>
      </div>
    </Panel>
  </details>

  <Panel as="section" padding="roomy" class="hs-glass hs-health-panel grid content-start gap-3" aria-labelledby="hs-health-chart-heading">
    <SectionHeading
      level={3}
      size="lg"
      eyebrow="Availability · durability · rest"
      title="Medical chart"
      headingId="hs-health-chart-heading"
    >
      {#snippet actions()}
        {#if statusSummary.length > 0}
          <div class="hs-health-summary" aria-label="Roster availability summary">
            {#each statusSummary as entry (entry.status)}
              <span
                class="hs-health-summary-chip inline-flex items-center rounded-full text-[var(--hs-muted)] hs-type-label font-semibold whitespace-nowrap"
                data-status={entry.status}
              >
                <i aria-hidden="true"></i>
                {entry.label}
                <strong>{entry.count}</strong>
              </span>
            {/each}
          </div>
        {/if}
      {/snippet}
    </SectionHeading>

    {#if restError !== null}
      <Alert tone="danger" title="Rest plan not saved">{restError}</Alert>
    {/if}
    {#if restNotice !== null}
      <Alert tone="success" title="Rest plan updated">{restNotice}</Alert>
    {/if}

    {#if showRestDecision && restDecision !== null && restDecisionPlayer !== null}
      <Alert tone="warning" title={restDecision.headline}>
        <div class="grid gap-2">
          <span>{restDecision.detail}</span>
          <span class="flex flex-wrap gap-2">
            <Button
              size="sm"
              tone="primary"
              disabled={controller.busy}
              aria-label={`Rest ${restDecision.displayName} for the next game`}
              onclick={() => void setRestDays(restDecisionPlayer, 1)}
            >
              Rest him tonight
            </Button>
            <Button
              size="sm"
              tone="secondary"
              disabled={controller.busy}
              aria-label={`Keep ${restDecision.displayName} active`}
              onclick={() => (dismissedRestPlayerId = restDecision.playerId)}
            >
              Keep him active
            </Button>
          </span>
        </div>
      </Alert>
    {/if}

    {#if rows.length === 0}
      <EmptyState surface="none" title="No roster to chart" message="Sign players to start tracking health, load, and availability." />
    {:else}
      <div class="hs-health-board" role="group" aria-label={`${team.displayName} medical chart`}>
        <CardGrid columns={2} mobile={1} gap="md" class="hs-health-rows">
          {#each rows as row (row.player.playerId)}
            {@const health = row.health}
            {@const statusLabel = healthStatusLabel(row.status)}
            {@const resting = health !== null && health.restUntilDay !== null && health.restUntilDay !== undefined}
            {@const durabilityDelta = row.durabilityRating - row.durabilityBase}
            <Card as="article" padding="none" class="hs-health-row" data-status={row.status}>
              <div class="hs-health-row-grid">
                <div class="hs-health-identity">
                  <span class="hs-health-portrait">
                    <PlayerPortrait
                      playerId={row.player.playerId}
                      displayName={row.player.displayName}
                      appearance={appearanceWithTeamJersey(row.player)}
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
                    <span class="hs-health-meta text-[var(--hs-muted)] font-mono hs-type-label">
                      {formatPositions(row.player.positions.playable)} · Age {row.player.age}
                    </span>
                  </div>
                </div>

                <div class="hs-health-condition">
                  {#if health !== null && row.status === 'out'}
                    <p class="hs-health-condition-line m-0 hs-type-body font-bold" data-tone="negative">
                      {injuryGamesLabel(health)}{#if health.injuryLabel !== null}
                        · {health.injuryLabel}{/if}
                    </p>
                  {:else if health !== null && row.status === 'resting'}
                    <p class="hs-health-condition-line m-0 hs-type-body font-bold" data-tone="accent">
                      Resting through day {String(health.restUntilDay ?? '')}
                    </p>
                  {:else if health !== null && row.status === 'returning'}
                    <p class="hs-health-condition-line m-0 hs-type-body font-bold" data-tone="accent">
                      {returningConditionLabel(health)}
                    </p>
                  {:else if row.status === 'load-watch'}
                    <p class="hs-health-condition-line m-0 hs-type-body font-bold" data-tone="accent">High fatigue — rest recommended</p>
                  {:else}
                    <p class="hs-health-condition-line m-0 hs-type-body font-bold" data-tone="positive">Cleared to play</p>
                  {/if}
                  {#if (health?.gamesPlayed ?? 0) > 0 || (health?.totalMinutes ?? 0) > 0 || (health?.gamesMissed ?? 0) > 0}
                    <p class="hs-health-load-line m-0 text-[var(--hs-muted)] font-mono hs-type-label">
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
                  <span class="hs-health-durability-value text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums">
                    {row.durabilityRating}
                    {#if durabilityDelta !== 0}
                      <small data-tone={durabilityDelta > 0 ? 'positive' : 'negative'}>
                        {durabilityDelta > 0 ? '+' : ''}{durabilityDelta}
                      </small>
                    {/if}
                  </span>
                  <span class="hs-health-durability-note text-[var(--hs-dim)] hs-type-label">
                    {durabilityRecordLabel(row)}
                  </span>
                </div>

                <div class="hs-health-fatigue">
                  <div
                    class="hs-health-fatigue-head flex items-baseline justify-between text-[var(--hs-muted)] font-mono hs-type-micro font-bold uppercase"
                  >
                    <span>Fatigue</span>
                    <strong data-tone={row.fatigue >= 70 ? 'negative' : row.fatigue >= 45 ? 'warning' : 'positive'}>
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
                    <div class="flex flex-wrap items-center gap-2">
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
                    <span class="hs-health-rest-hint text-[var(--hs-dim)] hs-type-ui">Out — rest unavailable</span>
                  {:else}
                    <div class="hs-rest-pills" role="group" aria-labelledby={`hs-rest-label-${row.player.playerId}`}>
                      <Button
                        variant="surface"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for the next game`}
                        onclick={() => void setRestDays(row.player, 1)}
                      >
                        Next game
                      </Button>
                      <Button
                        variant="surface"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for 3 days`}
                        onclick={() => void setRestDays(row.player, 3)}
                      >
                        3 days
                      </Button>
                      <Button
                        variant="surface"
                        class="hs-rest-pill"
                        disabled={controller.busy}
                        aria-label={`Rest ${row.player.displayName} for 7 days`}
                        onclick={() => void setRestDays(row.player, 7)}
                      >
                        7 days
                      </Button>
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
      <SectionHeading level={4} size="roomy" eyebrow="Latest medical reports" title="Injury wire">
        {#snippet actions()}
          <HeartPulse size={17} class="text-[var(--hs-bad)]" aria-hidden="true" />
        {/snippet}
      </SectionHeading>
      {#if recentInjuries.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">
          No injuries logged for {team.displayName} this season.
        </p>
      {:else}
        <ol class="hs-health-wire">
          {#each recentInjuries as event (event.eventId)}
            {@const severity = severityOfEvent(event)}
            <li class="hs-health-wire-item flex gap-2 text-[var(--hs-muted)] hs-type-body">
              <span class="hs-health-wire-dot" data-severity={severity} aria-hidden="true"></span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <strong class="hs-type-ui text-[var(--hs-ink)]">{event.displayName}</strong>
                  <Badge tone={injurySeverityTone(severity)}>{injurySeverityLabel(severity)}</Badge>
                  {#if event.inGame === true}
                    <Badge tone="negative">In-game</Badge>
                  {/if}
                </div>
                <span class="hs-health-wire-meta text-[var(--hs-dim)] font-mono hs-type-label">
                  {event.injuryLabel} ·
                  {severity === 'season-ending'
                    ? 'out for the season'
                    : `out ${String(event.gamesOut)} ${event.gamesOut === 1 ? 'game' : 'games'}`}
                  · {event.seasonKey}{#if event.slot !== null}
                    · slot {String(event.slot)}{/if}{#if event.period !== null && event.period !== undefined}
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
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%, transparent 64%),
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
    min-height: 2.75rem;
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
  .hs-health-controls {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: 0.65rem;
  }
  .hs-health-dial,
  .hs-health-staff {
    display: grid;
    gap: 0.5rem;
    padding: 0.15rem 0.2rem;
    min-width: 0;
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
    gap: 0.4rem;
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
    line-height: 1.45;
  }
  .hs-health-save-hint,
  .hs-health-staff-locked {
    padding-left: 0.55rem;
    border-left: 2px solid var(--hs-line-strong);
    line-height: 1.45;
  }
  .hs-health-save-hint[data-dirty='true'] {
    border-left-color: var(--hs-rim);
    color: var(--hs-ink);
    font-weight: 600;
  }
  /* Effect preview stats read as one hairline-divided strip inside the
     dial well — divided cells, not a second set of bordered boxes. */
  :global(.hs-health-effect-strip.ui-stat-grid) {
    gap: 0;
    border-block: 1px solid var(--hs-line-soft);
  }
  :global(.hs-health-effect-strip .ui-stat) {
    padding: 0.5rem 0.65rem;
  }
  :global(.hs-health-effect-strip .ui-stat:first-child) {
    padding-left: 0;
  }
  :global(.hs-health-effect-strip .ui-stat:last-child) {
    padding-right: 0;
  }
  :global(.hs-health-effect-strip .ui-stat:nth-child(even)) {
    border-left: 1px solid var(--hs-line-soft);
  }
  :global(.hs-health-effect-strip .ui-stat:nth-child(n + 3)) {
    border-top: 1px solid var(--hs-line-soft);
  }
  @media (min-width: 640px) {
    :global(.hs-health-effect-strip .ui-stat:nth-child(n + 2)) {
      border-left: 1px solid var(--hs-line-soft);
    }
    :global(.hs-health-effect-strip .ui-stat:nth-child(n + 3)) {
      border-top: 0;
    }
  }
  .hs-health-staff-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.45rem;
  }
  :global(.hs-health-staff-card) {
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
  :global(.hs-health-staff-card:hover:not(:disabled)) {
    border-color: color-mix(in oklab, var(--hs-rim) 48%, var(--hs-line));
    box-shadow: 0 6px 16px -10px rgb(0 0 0 / 0.8);
    transform: translateY(-1px);
  }
  :global(.hs-health-staff-card:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 1px;
  }
  :global(.hs-health-staff-card[data-selected='true']) {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 12%, transparent);
    box-shadow: 0 0 0 1px var(--hs-select);
  }
  :global(.hs-health-staff-card:disabled) {
    opacity: 0.55;
    cursor: default;
  }
  /* Staff-controlled tiers are aria-disabled, not native-disabled, so the
     selected tier stays at full strength and the rest stay readable for
     comparison; the locked note above the grid gives the reason. */
  .hs-health-staff-grid[data-controlled='true'] :global(.hs-health-staff-card) {
    cursor: default;
  }
  .hs-health-staff-grid[data-controlled='true'] :global(.hs-health-staff-card:hover:not(:disabled)) {
    border-color: var(--hs-line);
    box-shadow: none;
    transform: none;
  }
  .hs-health-staff-grid[data-controlled='true'] :global(.hs-health-staff-card[data-selected='true']),
  .hs-health-staff-grid[data-controlled='true'] :global(.hs-health-staff-card[data-selected='true']:hover:not(:disabled)) {
    border-color: var(--hs-select);
    background: color-mix(in oklab, var(--hs-select) 12%, transparent);
    box-shadow: 0 0 0 1px var(--hs-select);
    transform: none;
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
    line-height: 1.4;
  }
  .hs-health-staff-stats {
    gap: 0.25rem 0.7rem;
    line-height: 1.4;
  }
  .hs-health-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  .hs-health-summary-chip {
    gap: 0.35rem;
    padding: 0.1rem 0.2rem;
    line-height: 1.25;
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
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 64%),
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
    line-height: 1.35;
  }
  .hs-health-condition {
    display: grid;
    gap: 0.18rem;
    min-width: 0;
  }
  .hs-health-condition-line {
    line-height: 1.3;
  }
  .hs-health-condition-line[data-tone='negative'] {
    color: var(--hs-bad-ink);
  }
  .hs-health-condition-line[data-tone='accent'] {
    color: var(--hs-warn-ink);
  }
  .hs-health-condition-line[data-tone='positive'] {
    color: var(--hs-good-ink);
  }
  .hs-health-load-line {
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
    font-size: 1.45rem;
  }
  .hs-health-durability-value small {
    margin-left: 0.2rem;
    font-family: var(--hs-font-mono);
    font-size: 0.72rem;
    font-weight: 700;
  }
  .hs-health-durability-value small[data-tone='positive'] {
    color: var(--hs-good-ink);
  }
  .hs-health-durability-value small[data-tone='negative'] {
    color: var(--hs-bad-ink);
  }
  .hs-health-durability-note {
    line-height: 1.35;
  }
  .hs-health-fatigue {
    display: grid;
    gap: 0.3rem;
    min-width: 0;
  }
  .hs-health-fatigue-head {
    gap: 0.4rem;
    letter-spacing: 0.05em;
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
    color: var(--hs-good-ink);
  }
  .hs-health-fatigue-head strong[data-tone='warning'] {
    color: var(--hs-warn-ink);
  }
  .hs-health-fatigue-head strong[data-tone='negative'] {
    color: var(--hs-bad-ink);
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
  :global(.hs-rest-pill) {
    flex: 1 1 0;
    min-width: 3.1rem;
    min-height: 2.75rem;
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
  :global(.hs-rest-pill:last-child) {
    border-right: 0;
  }
  :global(.hs-rest-pill:hover:not(:disabled)) {
    background: color-mix(in oklab, var(--hs-rim) 16%, transparent);
  }
  :global(.hs-rest-pill:active:not(:disabled)) {
    transform: translateY(1px) scale(0.98);
  }
  :global(.hs-rest-pill:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  :global(.hs-rest-pill:disabled) {
    cursor: not-allowed;
    opacity: 0.4;
  }
  .hs-health-rest-hint {
    line-height: 1.35;
  }
  .hs-training-counts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem 1.1rem;
    align-items: baseline;
  }
  .hs-training-count {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-training-count strong {
    font-family: var(--hs-font-display);
    font-size: 1.5rem;
    font-weight: 800;
    color: var(--hs-ink);
    font-variant-numeric: tabular-nums;
  }
  .hs-training-count[data-tone='positive'] strong {
    color: var(--hs-good-ink);
  }
  .hs-training-count[data-tone='warning'] strong {
    color: var(--hs-warn-ink);
  }
  .hs-training-count[data-tone='negative'] strong {
    color: var(--hs-bad-ink);
  }
  .hs-training-group {
    display: grid;
    gap: 0.5rem;
  }
  .hs-training-group-title {
    margin: 0;
    font-family: var(--hs-font-mono);
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--hs-muted);
  }
  .hs-training-group-title[data-tone='negative'] {
    color: var(--hs-bad-ink);
  }
  .hs-training-group-title[data-tone='warning'] {
    color: var(--hs-warn-ink);
  }
  .hs-training-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.65rem 0.8rem;
    border: 1px solid var(--hs-line-soft);
    border-left: 3px solid var(--hs-bad);
    border-radius: var(--hs-radius);
    background: rgb(10 12 17 / 0.55);
  }
  .hs-training-card[data-limited='true'] {
    border-left-color: var(--hs-warn);
  }
  .hs-training-portrait {
    display: block;
    flex: none;
    width: 2.75rem;
    height: 2.75rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-training-name {
    display: block;
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1.05;
    text-transform: uppercase;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--hs-ink);
  }
  .hs-training-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .hs-health-settings-details {
    min-width: 0;
    padding: 0.75rem 0.95rem;
    border: 1px dashed var(--hs-line-strong);
    border-radius: 0.56rem;
  }
  .hs-health-settings-details > summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem 0.7rem;
    cursor: pointer;
    font-family: var(--hs-font-display);
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--hs-ink);
  }
  .hs-health-settings-hint {
    font-family: var(--hs-font-body);
    font-size: 0.78rem;
    font-weight: 400;
    letter-spacing: 0;
    text-transform: none;
    color: var(--hs-muted);
  }
  .hs-health-settings-details > :global(.hs-health-monitor) {
    margin-top: 0.75rem;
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
    align-items: flex-start;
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
  }
  @media (max-width: 720px) {
    .hs-health-controls {
      grid-template-columns: minmax(0, 1fr);
    }
    .hs-health-staff-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    :global(.hs-health-staff-card) {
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
    :global(.hs-rest-pill) {
      min-height: 2.75rem;
      font-size: 0.78rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.hs-health-staff-card),
    :global(.hs-health-row),
    :global(.hs-rest-pill) {
      transition: none;
    }
    :global(.hs-health-staff-card:hover:not(:disabled)) {
      transform: none;
    }
  }
</style>
