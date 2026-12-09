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

<section class="hl-position" data-status={view.status} aria-label="Temporary position assignment">
  <div class="hl-position-head">
    <div>
      <p class="hl-position-window">{view.needLabel} · {view.windowLabel}</p>
      <h3>{view.headline}</h3>
      <p class="hl-position-reason">{view.reasonLabel}</p>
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

  <div class="hl-position-swap">
    <div>
      <span class="hl-position-label">Your preferred spot</span>
      <strong>{view.preferredPositionLabel}</strong>
    </div>
    <span class="hl-position-arrow" aria-hidden="true">→</span>
    <div>
      <span class="hl-position-label">Staff wants you at</span>
      <strong>{view.assignedPositionLabel}</strong>
    </div>
  </div>
  <p class="hl-position-cost">{view.tradeOffLabel}</p>

  {#if view.ahead.length > 0}
    <div class="hl-position-ahead">
      <span class="hl-position-label">Who is ahead at {view.assignedPositionLabel}</span>
      <ul>
        {#each view.ahead as competitor (competitor.playerId)}
          <li>
            <span>{competitor.displayName}</span>
            <span
              >{competitor.overall} OVR · {competitor.minutesLabel}{competitor.available
                ? ''
                : ' · out'}</span
            >
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if view.status === 'pending'}
    <fieldset class="hl-position-options" disabled={view.busy || !view.canRespond}>
      <legend>How do you answer?</legend>
      {#each view.options as option (option.response)}
        <button
          type="button"
          class="hl-position-option"
          data-selected={view.selectedResponse === option.response}
          disabled={view.busy || !view.canRespond || onRespond === undefined}
          onclick={() => onRespond?.(option.response)}
        >
          <strong>{option.label}</strong>
          <span class="hl-position-summary">{option.summary}</span>
          <span class="hl-position-role"
            >{option.positionLabel} · {option.roleLabel} · {option.minutesLabel}</span
          >
          <span class="hl-position-tradeoff">{option.tradeOff}</span>
        </button>
      {/each}
    </fieldset>
  {:else if view.coachResponseLabel !== null}
    <blockquote class="hl-position-reply">
      <span class="hl-position-label">Coach's reply</span>
      <p>{view.coachResponseLabel}</p>
    </blockquote>
  {/if}

  <p class="hl-position-note">{view.savedNote}</p>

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

<style>
  .hl-position {
    display: grid;
    gap: 0.6rem;
    margin-top: 1rem;
    padding: 0.85rem 0 0;
    border-top: 1px solid var(--hl-line);
  }

  .hl-position-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.6rem;
  }

  .hl-position-window {
    margin: 0;
    color: var(--hl-gold);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
  }

  .hl-position h3 {
    margin: 0.2rem 0 0;
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.05;
    overflow-wrap: anywhere;
    text-transform: uppercase;
  }

  .hl-position-reason,
  .hl-position-cost,
  .hl-position-note {
    margin: 0;
    color: var(--hl-muted);
    font-size: 0.75rem;
    line-height: 1.5;
  }

  .hl-position-cost {
    color: var(--hl-focus);
  }

  .hl-position-swap {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--hl-line);
    border-left: 3px solid var(--hl-gold);
    border-radius: 0.5rem;
    background: color-mix(in srgb, var(--hl-navy) 40%, transparent);
  }

  .hl-position-swap > div {
    display: grid;
    gap: 0.15rem;
    min-width: 0;
  }

  .hl-position-swap strong {
    color: var(--hl-paper);
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1;
  }

  .hl-position-arrow {
    color: var(--hl-gold);
    font-size: 1.1rem;
    font-weight: 700;
  }

  .hl-position-label {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-position-ahead ul {
    display: grid;
    gap: 0.2rem;
    margin: 0.3rem 0 0;
    padding: 0;
    list-style: none;
  }

  .hl-position-ahead li {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.3rem;
    font-size: 0.74rem;
  }

  .hl-position-ahead li span:last-child {
    color: var(--hl-muted);
  }

  .hl-position-options {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    border: 0;
  }

  .hl-position-options legend {
    margin-bottom: 0.4rem;
    color: var(--hl-paper);
    font-size: 0.8rem;
    font-weight: 700;
  }

  .hl-position-option {
    display: grid;
    align-content: start;
    gap: 0.25rem;
    padding: 0.65rem;
    border: 1px solid var(--hl-line-strong);
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-navy) 45%, transparent);
    color: var(--hl-paper);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .hl-position-option:hover:not(:disabled) {
    border-color: var(--hl-focus);
  }

  .hl-position-option:focus-visible {
    outline: 2px solid var(--hl-focus);
    outline-offset: 2px;
  }

  .hl-position-option[data-selected='true'] {
    border-color: var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 9%, transparent);
  }

  .hl-position-option:disabled {
    cursor: default;
    opacity: 0.75;
  }

  .hl-position-option strong {
    font-size: 0.8rem;
    line-height: 1.2;
  }

  .hl-position-summary,
  .hl-position-tradeoff {
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.4;
  }

  .hl-position-role {
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.62rem;
    letter-spacing: 0.04em;
  }

  .hl-position-reply {
    margin: 0;
    padding: 0.6rem 0.7rem;
    border-left: 3px solid var(--hl-gold);
    background: color-mix(in srgb, var(--hl-gold) 7%, transparent);
  }

  .hl-position-reply p {
    margin: 0.25rem 0 0;
    color: var(--hl-paper);
    font-size: 0.78rem;
    line-height: 1.5;
  }

  @media (max-width: 760px) {
    .hl-position-options {
      grid-template-columns: 1fr;
    }
  }
</style>
