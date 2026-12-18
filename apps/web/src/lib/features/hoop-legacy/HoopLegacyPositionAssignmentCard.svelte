<script lang="ts">
  import { RefreshCw } from '@lucide/svelte';
  import type { HoopLegacyPositionResponse } from '@hoop-rush/data-contracts';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import type { HoopLegacyPositionAssignmentView } from './hoop-legacy-view.js';

  let {
    view,
    onRespond,
    onRetry,
  }: {
    readonly view: HoopLegacyPositionAssignmentView;
    readonly onRespond?: (response: HoopLegacyPositionResponse) => void;
    readonly onRetry?: () => void;
  } = $props();
</script>

<section class="hl-card mt-4" data-status={view.status} aria-label="Temporary position assignment">
  <div class="hl-head gap-3">
    <div>
      <p class="hl-kick">{view.needLabel} · {view.windowLabel}</p>
      <h3 class="hl-title hl-title--sm">{view.headline}</h3>
      <p class="hl-copy">{view.reasonLabel}</p>
    </div>
    <Badge
      tone={view.status === 'pending'
        ? 'accent'
        : view.status === 'resolved'
          ? 'positive'
          : 'neutral'}
    >
      {view.status === 'pending'
        ? 'Needs a reply'
        : view.status === 'resolved'
          ? 'Saved reply'
          : 'Earlier window'}
    </Badge>
  </div>

  <div class="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-center">
    <div class="grid gap-1">
      <span class="hl-kick">Your preferred spot</span>
      <strong>{view.preferredPositionLabel}</strong>
    </div>
    <span class="text-xl text-[var(--hl-gold)]" aria-hidden="true">→</span>
    <div class="grid gap-1">
      <span class="hl-kick">Staff wants you at</span>
      <strong>{view.assignedPositionLabel}</strong>
    </div>
  </div>
  <p class="hl-note text-center">{view.tradeOffLabel}</p>

  {#if view.ahead.length > 0}
    <div class="mt-4">
      <span class="hl-kick">Who is ahead at {view.assignedPositionLabel}</span>
      <ul class="hl-list mt-2">
        {#each view.ahead as competitor (competitor.playerId)}
          <li class="hl-row justify-between">
            <span class="font-semibold">{competitor.displayName}</span>
            <span class="hl-muted text-sm">
              {competitor.overall} OVR · {competitor.minutesLabel}{competitor.available
                ? ''
                : ' · out'}
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if view.status === 'pending'}
    <fieldset class="hl-fset mt-4" disabled={view.busy || !view.canRespond}>
      <legend class="hl-legend">How do you answer?</legend>
      <div class="grid gap-2.5 sm:grid-cols-3">
        {#each view.options as option (option.response)}
          <button
            type="button"
            class="hl-press"
            data-selected={view.selectedResponse === option.response}
            disabled={view.busy || !view.canRespond || onRespond === undefined}
            onclick={() => onRespond?.(option.response)}
          >
            <strong>{option.label}</strong>
            <span class="hl-sub">{option.summary}</span>
            <span class="hl-sub"
              >{option.positionLabel} · {option.roleLabel} · {option.minutesLabel}</span
            >
            <span class="hl-sub">{option.tradeOff}</span>
          </button>
        {/each}
      </div>
    </fieldset>
  {:else if view.coachResponseLabel !== null}
    <blockquote class="mt-4 border-l-2 border-[var(--hl-gold)] pl-3">
      <span class="hl-kick">Coach's reply</span>
      <p class="hl-copy">{view.coachResponseLabel}</p>
    </blockquote>
  {/if}

  <p class="hl-note">{view.savedNote}</p>

  {#if view.error !== null}
    {@const positionError = view.error}
    <Alert tone="danger" title="The reply did not save">
      {positionError.message}
      {#snippet actions()}
        {#if positionError.recoverable && onRetry}
          <Button tone="secondary" onclick={() => onRetry()}>
            <RefreshCw size={15} aria-hidden="true" />
            Try again
          </Button>
        {/if}
      {/snippet}
    </Alert>
  {/if}
</section>
