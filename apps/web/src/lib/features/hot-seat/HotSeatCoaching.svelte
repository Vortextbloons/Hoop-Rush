<script lang="ts">
  import type { HotSeatState, HotSeatTrainingIntensity, PlayerId } from '@hoop-rush/data-contracts';
  import { Save } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import HotSeatPortrait from './HotSeatPortrait.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import Meter from '#lib/components/ui/Meter.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import Select from '#lib/components/ui/Select.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    trainingIntensityHint,
    trainingIntensityLabel,
    userRosterOf,
  } from './hot-seat-presentation.js';

  let {
    controller,
    run,
  }: {
    controller: HotSeatController;
    run: HotSeatState;
  } = $props();

  const roster = $derived(userRosterOf(run));
  const projection = $derived(controller.rotationProjection);
  const loading = $derived(controller.queryLoading['rotation'] === true);
  const queryError = $derived(controller.queryErrors['rotation'] ?? null);

  let edits = $state<{
    readonly revision: number;
    readonly intensity?: HotSeatTrainingIntensity;
    readonly devPlayerId?: string;
  } | null>(null);

  const activeEdits = $derived(edits !== null && edits.revision === run.revision ? edits : null);
  const intensity = $derived<HotSeatTrainingIntensity>(
    activeEdits?.intensity ?? run.coaching.trainingIntensity ?? 'standard',
  );
  const devPlayerId = $derived<string>(
    activeEdits?.devPlayerId ?? run.coaching.developmentPlayerId ?? '',
  );
  const dirty = $derived(activeEdits !== null);

  function setIntensity(next: HotSeatTrainingIntensity): void {
    edits = {
      revision: run.revision,
      intensity: next,
      devPlayerId,
    };
  }

  function setDevPlayer(next: string): void {
    edits = {
      revision: run.revision,
      intensity,
      devPlayerId: next,
    };
  }

  async function saveCoaching(): Promise<void> {
    const ok = await controller.dispatch(
      {
        type: 'set-hot-seat-coaching',
        trainingIntensity: intensity,
        developmentPlayerId: devPlayerId === '' ? null : (devPlayerId as PlayerId),
      },
      { busyLabel: 'Saving coaching plan…', successPrefix: 'Coaching saved.' },
    );
    if (ok) edits = null;
  }
</script>

<div
  class="hs-grid-safe grid w-full min-w-0 gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)]"
>
  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid content-start gap-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">Practice &amp; development</p>
        <h2 class="m-0 font-display text-2xl font-extrabold uppercase">Coaching plan</h2>
      </div>
      <Button
        size="sm"
        tone={dirty ? 'primary' : 'secondary'}
        disabled={controller.busy || !dirty}
        onclick={() => void saveCoaching()}
      >
        <Save size={14} aria-hidden="true" /> Save plan
      </Button>
    </div>

    <div class="grid gap-2">
      <span class="hs-kicker">Training intensity</span>
      <div class="grid gap-2 sm:grid-cols-3">
        {#each ['light', 'standard', 'heavy'] as const as option (option)}
          {@const selected = intensity === option}
          <button
            type="button"
            aria-pressed={selected}
            disabled={controller.busy}
            onclick={() => setIntensity(option)}
            class={[
              'grid min-h-14 cursor-pointer content-start gap-0.5 rounded-[0.35rem] border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--hs-rim)]',
              selected
                ? 'border-[#f4f5f8] bg-[rgb(244_245_248/0.12)] text-[var(--hs-ink)]'
                : 'border-[var(--hs-line)] bg-[rgb(10_12_16/0.5)] text-[var(--hs-muted)] hover:border-[var(--hs-line-strong)]',
            ]}
          >
            <strong class="font-display text-lg leading-none font-extrabold uppercase">
              {trainingIntensityLabel(option)}
            </strong>
            <span class="text-[0.6875rem] leading-snug">{trainingIntensityHint(option)}</span>
          </button>
        {/each}
      </div>
    </div>

    <Select
      label="Development focus player"
      value={devPlayerId}
      disabled={controller.busy}
      hint="Receives extra reps and progression priority during the season."
      onchange={(event) => setDevPlayer((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="">Balanced (no single focus)</option>
      {#each roster as player (player.playerId)}
        <option value={player.playerId}>
          {player.displayName} (Age {player.age} · {Math.round(player.summaryRatings.overallRating)} OVR
          · Pot {Math.round(player.potentialOverall)})
        </option>
      {/each}
    </Select>

    {#if projection !== null && projection.warnings.length > 0}
      <Alert tone="warning" title="Rotation notes">
        <ul class="m-0 list-disc space-y-1 pl-4 text-xs">
          {#each projection.warnings as warning (warning)}
            <li>{warning}</li>
          {/each}
        </ul>
      </Alert>
    {/if}
  </Panel>

  <Panel as="section" padding="md" class="hs-glass grid content-start gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p class="hs-kicker">Rotation projection</p>
        <h3 class="m-0 font-display text-2xl font-extrabold uppercase">Projected rotation</h3>
      </div>
      {#if projection !== null}
        <Badge tone="neutral">{projection.minuteTotal} min total</Badge>
      {/if}
    </div>

    {#if loading && projection === null}
      <LoadingState variant="skeleton" lines={5} title="Projecting minutes" />
    {:else if queryError !== null}
      <Alert tone="danger" title="Could not load projection">
        {queryError}
        {#snippet actions()}
          <Button size="sm" tone="secondary" onclick={() => void controller.ensureRotation(true)}>
            Retry
          </Button>
        {/snippet}
      </Alert>
    {:else if projection === null}
      <p class="m-0 text-xs text-[var(--hs-muted)]">No projection available yet.</p>
    {:else}
      <div class="grid gap-1.5">
        {#each projection.players as row (row.playerId)}
          <div
            class="grid grid-cols-[minmax(0,1fr)_auto_6.5rem] items-center gap-3 rounded-[0.3rem] border border-[var(--hs-line-soft)] bg-[rgb(10_12_16/0.5)] px-3 py-2"
          >
            <div class="flex min-w-0 items-center gap-2.5">
              <span class="h-8 w-8 shrink-0 overflow-hidden rounded-full bg-[var(--hs-surface-2)]">
                <HotSeatPortrait
                  playerId={row.playerId}
                  displayName={row.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0">
                <strong class="block truncate text-xs font-semibold">{row.displayName}</strong>
                <div class="flex flex-wrap items-center gap-1">
                  <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)] uppercase">
                    {row.starter ? 'Starter' : row.tier} · {row.overall} OVR
                  </span>
                  {#if row.developmentFocus}
                    <Badge tone="primary">Focus</Badge>
                  {/if}
                  {#if row.injured}
                    <Badge tone="negative">Out</Badge>
                  {/if}
                </div>
              </div>
            </div>
            <span class="hs-num text-2xl font-extrabold">{row.projectedMinutes}m</span>
            <div class="grid gap-1">
              <div class="flex justify-between font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                <span>Fatigue</span>
                <span>{Math.round(row.fatigue)}</span>
              </div>
              <Meter
                value={row.fatigue}
                min={0}
                max={100}
                size="sm"
                tone={row.fatigue >= 70 ? 'negative' : row.fatigue >= 45 ? 'warning' : 'positive'}
                ariaLabel={`Fatigue for ${row.displayName}`}
              />
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </Panel>
</div>
