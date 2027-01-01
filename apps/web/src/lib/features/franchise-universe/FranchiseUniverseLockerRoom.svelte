<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import type { UniverseState, StarPatienceBand, StarPatienceEventKind } from '@hoop-rush/data-contracts';
  import { ClipboardList, Dumbbell, RefreshCw, Sparkles } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import FranchiseUniverseHealthControls from './FranchiseUniverseHealthControls.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { useUniverseController } from './universe-context.js';
  import {
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    appearanceByPlayerIdOf,
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
    userTeamOf,
  } from './universe-presentation.js';
  import { lockerPressureForRun, type LockerPressureSeverity } from './universe-locker-pressure.ts';
  import { promiseTrackerForRun } from './universe-promise-tracker.ts';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  type AlertTone = 'info' | 'warning' | 'danger';
  type MeterTone = 'positive' | 'warning' | 'negative';

  const team = $derived(userTeamOf(run));
  const roster = $derived(userRosterOf(run));
  const appearanceByPlayerId = $derived(appearanceByPlayerIdOf(run));
  const pressureItems = $derived(lockerPressureForRun(run));
  const promiseRows = $derived(promiseTrackerForRun(run));

  function pressureTone(severity: LockerPressureSeverity): AlertTone {
    if (severity === 'danger') return 'danger';
    if (severity === 'warning') return 'warning';
    if (severity === 'positive') return 'info';
    return 'info';
  }

  const patienceBoard = $derived(controller.patienceBoard);
  const patienceLoading = $derived(controller.queryLoading['patienceBoard'] === true);
  const patienceError = $derived(controller.queryErrors['patienceBoard'] ?? null);
  const userPatience = $derived(
    (patienceBoard?.players.filter((player) => player.teamId === run.userTeamId) ?? []).sort(
      (left, right) => left.patience - right.patience,
    ),
  );
  const userAlerts = $derived(patienceBoard?.alerts.filter((alert) => alert.teamId === run.userTeamId) ?? []);

  const trainingIntensity = $derived(run.coaching.trainingIntensity ?? 'standard');
  const intensityLevel = $derived(trainingIntensity === 'light' ? 1 : trainingIntensity === 'heavy' ? 3 : 2);
  const developmentPlayerId = $derived(run.coaching.developmentPlayerId ?? null);
  const developmentPlayer = $derived(
    developmentPlayerId === null ? null : (roster.find((player) => player.playerId === developmentPlayerId) ?? null),
  );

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
</script>

<div class="hs-grid-safe grid w-full min-w-0 gap-4">
  <SectionHeading
    level={2}
    size="lg"
    eyebrow="Team culture · conditioning & morale"
    eyebrowTone="muted"
    title="Locker room"
    class="min-w-0"
  />

  {#if pressureItems.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-2.5" aria-labelledby="hs-locker-pressure-heading">
      <SectionHeading
        level={3}
        eyebrow="Read the room"
        eyebrowTone="muted"
        title="Locker-room pressure"
        headingId="hs-locker-pressure-heading"
        class="min-w-0"
      />
      {#each pressureItems as item (item.id)}
        <Alert tone={pressureTone(item.severity)} title={item.title}>
          <div class="grid gap-1.5">
            <span>{item.detail}</span>
            {#if item.raiseMinutesTo !== null && item.raiseMinutesTo !== undefined && item.playerId}
              <span>
                <Button
                  size="sm"
                  tone="primary"
                  disabled={controller.busy}
                  onclick={() => void controller.adjustPlayerMinuteTarget(item.playerId!, item.raiseMinutesTo!)}
                >
                  {item.actionLabel ?? 'Raise minutes'}
                </Button>
              </span>
            {:else if item.teamSection !== null}
              <span>
                <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection(item.teamSection!)}>
                  {item.actionLabel ?? 'Open'}
                </Button>
              </span>
            {:else if item.frontOfficeSection !== null}
              <span>
                <Button size="sm" tone="secondary" onclick={() => controller.openFrontOffice(item.frontOfficeSection!)}>
                  {item.actionLabel ?? 'Open'}
                </Button>
              </span>
            {/if}
          </div>
        </Alert>
      {/each}
    </Panel>
  {/if}

  {#if promiseRows.length > 0}
    <Panel as="section" padding="md" class="hs-glass grid gap-2.5" aria-labelledby="hs-promise-tracker-heading">
      <SectionHeading
        level={3}
        eyebrow="Commitments"
        eyebrowTone="muted"
        title="Role promises"
        headingId="hs-promise-tracker-heading"
        class="min-w-0"
      />
      <div class="grid gap-1.5">
        {#each promiseRows as row (row.playerId)}
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="min-w-0 text-sm text-[var(--hs-muted)]">
              <strong class="text-[var(--hs-ink)]">{row.playerName}</strong>
              · {row.role} · promised {String(row.promisedMinutes)} MPG · actual {row.actualMinutes?.toFixed(1) ?? '—'} MPG
              <span class="hs-type-label">({row.overrideText})</span>
            </span>
            <span class="flex items-center gap-2">
              <Badge
                tone={row.status === 'on-track'
                  ? 'positive'
                  : row.status === 'falling-behind' || row.status === 'at-risk'
                    ? 'negative'
                    : 'neutral'}
              >
                {row.status === 'on-track'
                  ? 'On track'
                  : row.status === 'falling-behind'
                    ? 'Falling behind'
                    : row.status === 'at-risk'
                      ? 'At risk'
                      : row.status === 'concluding'
                        ? 'Concluding'
                        : 'Pending'}
              </Badge>
              {#if row.status === 'at-risk' || row.status === 'falling-behind'}
                <Button
                  size="sm"
                  tone="secondary"
                  disabled={controller.busy}
                  onclick={() => void controller.adjustPlayerMinuteTarget(row.playerId, row.promisedMinutes)}
                >
                  Restore minutes
                </Button>
              {/if}
            </span>
          </div>
        {/each}
      </div>
    </Panel>
  {/if}

  <FranchiseUniverseHealthControls {run} />

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid gap-4" aria-labelledby="hs-locker-practice-heading">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <SectionHeading
        level={3}
        eyebrow="Coaching plan"
        eyebrowTone="muted"
        title="Practice & development"
        headingId="hs-locker-practice-heading"
        class="min-w-0"
      />
      <Button size="sm" tone="secondary" onclick={() => controller.setTeamSection('rotation')}>
        <ClipboardList size={14} aria-hidden="true" /> Set rotation &amp; development
      </Button>
    </div>

    <div class="grid gap-3 md:grid-cols-2">
      <div class="hs-locker-plan-block">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="ui-label">Training intensity</span>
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
        <span class="ui-label">Development focus</span>
        {#if developmentPlayer !== null}
          {@const overall = Math.round(developmentPlayer.summaryRatings.overallRating)}
          <div class="flex min-w-0 items-center gap-2.5">
            <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
              <PlayerPortrait
                playerId={developmentPlayer.playerId}
                displayName={developmentPlayer.displayName}
                appearance={appearanceWithTeamJersey(developmentPlayer)}
                variant="circle"
              />
            </span>
            <div class="min-w-0">
              <strong class="block truncate font-display text-xl leading-none font-extrabold uppercase">
                {developmentPlayer.displayName}
              </strong>
              <span class="mt-0.5 block truncate font-mono hs-type-micro text-[var(--hs-muted)]">
                Age {developmentPlayer.age} · {formatPositions(developmentPlayer.positions.playable)} · {overall} OVR · Pot {Math.round(
                  developmentPlayer.potentialOverall,
                )}
              </span>
            </div>
          </div>
          <p class="m-0 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--hs-muted)]">
            <Sparkles size={13} class="mt-0.5 shrink-0 text-[var(--hs-gold-bright)]" aria-hidden="true" />
            <span>Gets extra reps and progression priority on top of the team load.</span>
          </p>
        {:else}
          <div class="flex items-center gap-2">
            <Sparkles size={18} class="shrink-0 text-[var(--hs-muted)]" aria-hidden="true" />
            <strong class="font-display text-2xl leading-none font-extrabold uppercase"> Balanced development </strong>
          </div>
          <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
            No single focus selected. Extra reps are spread across the roster’s young players.
          </p>
        {/if}
      </div>
    </div>
  </Panel>

  <Panel as="section" padding="md" class="hs-glass grid gap-3" aria-labelledby="hs-locker-patience-heading">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="ui-label">Morale watch</p>
        <h3 id="hs-locker-patience-heading" class="m-0 mt-0.5 font-display text-xl leading-none font-extrabold uppercase">Star patience</h3>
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
      <EmptyState surface="none" title="Patience board not loaded yet" message="Load the patience board to see how your stars are feeling.">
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
                <span class="h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                  <PlayerPortrait
                    playerId={player.playerId}
                    displayName={player.displayName}
                    appearance={appearanceByPlayerId.get(player.playerId)}
                    variant="circle"
                  />
                </span>
                <span class="min-w-0">
                  <strong class="block truncate font-display text-lg leading-none font-extrabold uppercase">
                    {player.displayName}
                  </strong>
                  <span class="mt-0.5 block font-mono hs-type-micro text-[var(--hs-muted)]">
                    Age {player.age} · {player.overall} OVR
                  </span>
                </span>
              </span>
              <Badge tone={patienceBandTone(player.band)}>
                <span class="hs-mood-dot mr-1" style:background={moodDotColor(player.patience)} aria-hidden="true"></span>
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
              <span class="w-7 shrink-0 text-right font-mono hs-type-label font-bold text-[var(--hs-ink)]">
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
      <div class="grid gap-2 border-t border-[var(--hs-line-soft)] pt-3" role="group" aria-label="Star patience alerts">
        <p class="ui-label">Patience alerts</p>
        {#each userAlerts as alert, index (`${alert.playerId}-${alert.kind}-${index}`)}
          <Alert tone={alertTone(alert.band)} title={`${alert.playerName} · ${patienceEventKindLabel(alert.kind)}`}>
            <div class="grid gap-1.5">
              <span>{alert.summary}</span>
              <span class="inline-flex items-center gap-1.5">
                <span class="hs-mood-dot" style:background={moodDotColor(alert.patience)} aria-hidden="true"></span>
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
      radial-gradient(85% 110% at 0% 0%, color-mix(in oklab, var(--hs-rim) 10%, transparent) 0%, transparent 62%), var(--hs-surface-well);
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
  }
</style>
