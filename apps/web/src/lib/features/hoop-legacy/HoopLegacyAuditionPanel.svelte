<script lang="ts">
  import { RefreshCw, Trophy } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCompetitorFace from './HoopLegacyCompetitorFace.svelte';
  import HoopLegacyFactsList from './HoopLegacyFactsList.svelte';
  import type { HoopLegacyAuditionView } from './hoop-legacy-view.js';

  let {
    view,
    onStart,
    onReview,
    onRetry,
  }: {
    readonly view: HoopLegacyAuditionView;
    readonly onStart?: () => void;
    readonly onReview?: (
      decision: import('@hoop-rush/data-contracts').HoopLegacyAuditionVerdict,
    ) => void;
    readonly onRetry?: () => void;
  } = $props();

  function run(action: (() => void) | undefined): void {
    if (action !== undefined) action();
  }
</script>

<Panel as="section" padding="lg" aria-label="Rotation audition">
  <div class="hl-head gap-3">
    <div>
      <p class="hl-kick">Rotation opportunity</p>
      <h2 class="hl-title hl-title--sm">{view.headline}</h2>
      <p class="hl-copy">{view.detail}</p>
    </div>
    <Badge
      tone={view.status === 'ready'
        ? 'accent'
        : view.status === 'completed'
          ? 'positive'
          : 'neutral'}
    >
      {view.status === 'none'
        ? 'Available'
        : view.status === 'active'
          ? 'In progress'
          : view.status === 'ready'
            ? 'Review ready'
            : view.status === 'completed'
              ? 'Saved'
              : 'Earlier season'}
    </Badge>
  </div>

  <div class="mt-4">
    <HoopLegacyFactsList
      variant="audition"
      items={[
        { label: 'Estimate at this pick', value: view.outlook.minutesEstimateLabel },
        ...(view.actualMinutesLabel !== null
          ? [{ label: 'Actual · committed games', value: view.actualMinutesLabel }]
          : []),
        { label: 'Contract', value: view.outlook.contractLabel },
        {
          label: 'Opening',
          value: `${view.outlook.openingLabel} · ${view.outlook.openingDetail}`,
        },
        {
          label: 'Coach watches',
          value: view.outlook.evaluation.map((criterion) => criterion.label).join(' · '),
        },
        { label: 'Review', value: view.reviewWindowLabel },
      ]}
    />
  </div>

  {#if view.competitors.length > 0}
    <div class="mt-5">
      <span class="hl-kick">Who is ahead</span>
      <ul class="hl-list mt-2">
        {#each view.competitors as competitor (competitor.playerId)}
          <li class="hl-row">
            <HoopLegacyCompetitorFace
              playerId={competitor.playerId}
              displayName={competitor.displayName}
            />
            <span class="min-w-0 flex-1 font-semibold">{competitor.displayName}</span>
            <span class="hl-muted flex gap-2 text-sm">
              <span class="font-bold text-[var(--hl-gold)]">{competitor.overall} OVR</span>
              <span>{competitor.minutesLabel}</span>
              {#if !competitor.available}
                <span class="font-bold text-[var(--hl-negative)]">Out</span>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if view.evidenceLabel !== null}
    <p class="hl-note">
      {view.evidenceLabel}{#if view.performanceLabel !== null}
        {view.performanceLabel}{/if}
    </p>
  {/if}

  {#if view.outcomeLabel !== null}
    <p class="mt-3 font-bold text-[var(--hl-gold)]">
      <Trophy size={15} aria-hidden="true" class="mr-1 inline" />
      {view.outcomeLabel}
    </p>
  {/if}

  <p class="hl-note">{view.outlook.earnMore} {view.savedNote}</p>

  {@const auditionError = view.error}
  {#if auditionError !== null}
    <Alert tone="danger" title="The rotation trial stopped">
      {auditionError.message}
      {#snippet actions()}
        {#if auditionError.recoverable && onRetry}
          <Button tone="secondary" onclick={() => run(onRetry)}>
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}

  {#if view.canStart && onStart}
    <div class="hl-actions">
      <Button tone="primary" disabled={view.busy} loading={view.busy} onclick={() => run(onStart)}>
        Start rotation trial
      </Button>
    </div>
  {/if}

  {#if view.allowedDecisions.length > 0 && onReview}
    <div class="hl-actions">
      {#each view.allowedDecisions as option (option.decision)}
        <Button
          tone={option.decision === 'end' ? 'secondary' : 'primary'}
          disabled={view.busy}
          loading={view.busy}
          onclick={() => onReview(option.decision)}
        >
          {option.label}
        </Button>
      {/each}
    </div>
    <p class="hl-note">
      The review uses committed box scores. Each choice changes the next game's workload.
    </p>
  {/if}
</Panel>
