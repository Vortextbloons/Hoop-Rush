<script lang="ts">
  import { RefreshCw, Trophy } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import HoopLegacyCompetitorFace from './HoopLegacyCompetitorFace.svelte';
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

<Panel as="section" padding="lg" class="hl-audition" aria-label="Rotation audition">
  <div class="hl-audition-head">
    <div>
      <p class="hl-kicker">Rotation opportunity</p>
      <h2>{view.headline}</h2>
      <p class="hl-audition-detail">{view.detail}</p>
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

  <dl class="hl-audition-facts">
    <div>
      <dt>Estimate at this pick</dt>
      <dd>{view.outlook.minutesEstimateLabel}</dd>
    </div>
    {#if view.actualMinutesLabel !== null}
      <div>
        <dt>Actual · committed games</dt>
        <dd>{view.actualMinutesLabel}</dd>
      </div>
    {/if}
    <div>
      <dt>Contract</dt>
      <dd>{view.outlook.contractLabel}</dd>
    </div>
    <div>
      <dt>Opening</dt>
      <dd>{view.outlook.openingLabel} · {view.outlook.openingDetail}</dd>
    </div>
    <div>
      <dt>Coach watches</dt>
      <dd>{view.outlook.evaluation.map((criterion) => criterion.label).join(' · ')}</dd>
    </div>
    <div>
      <dt>Review</dt>
      <dd>{view.reviewWindowLabel}</dd>
    </div>
  </dl>

  {#if view.competitors.length > 0}
    <div class="hl-audition-ahead">
      <span class="hl-kicker">Who is ahead</span>
      <ul>
        {#each view.competitors as competitor (competitor.playerId)}
          <li>
            <HoopLegacyCompetitorFace
              playerId={competitor.playerId}
              displayName={competitor.displayName}
            />
            <span class="hl-audition-ahead-name">{competitor.displayName}</span>
            <span class="hl-audition-ahead-stats">
              <span class="hl-audition-ovr">{competitor.overall} OVR</span>
              <span>{competitor.minutesLabel}</span>
              {#if !competitor.available}
                <span class="hl-audition-out">Out</span>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
    </div>
  {/if}

  {#if view.evidenceLabel !== null}
    <p class="hl-audition-evidence">
      {view.evidenceLabel}{#if view.performanceLabel !== null}
        {view.performanceLabel}{/if}
    </p>
  {/if}

  {#if view.outcomeLabel !== null}
    <p class="hl-audition-outcome"><Trophy size={15} aria-hidden="true" /> {view.outcomeLabel}</p>
  {/if}

  <p class="hl-audition-note">{view.outlook.earnMore} {view.savedNote}</p>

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
    <div class="hl-audition-actions">
      <Button tone="primary" disabled={view.busy} loading={view.busy} onclick={() => run(onStart)}>
        Start rotation trial
      </Button>
    </div>
  {/if}

  {#if view.allowedDecisions.length > 0 && onReview}
    <div class="hl-audition-actions">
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
    <p class="hl-audition-note">
      The review uses committed box scores. Each choice changes the next game's workload.
    </p>
  {/if}
</Panel>

<style>
  .hl-audition-head {
    display: flex;
    flex-wrap: wrap;
    align-items: start;
    justify-content: space-between;
    gap: 0.5rem;
  }

  :global(.hl-audition h2) {
    margin: 0.2rem 0 0;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 900;
    line-height: 1.05;
    text-transform: uppercase;
  }

  .hl-audition-detail {
    margin: 0.4rem 0 0;
    color: var(--hl-muted);
    font-size: 0.8rem;
    line-height: 1.5;
  }

  .hl-audition-facts {
    display: grid;
    gap: 0.45rem;
    margin: 0.9rem 0 0;
  }

  .hl-audition-facts div {
    display: grid;
    gap: 0.1rem;
  }

  .hl-audition-facts dt {
    color: var(--hl-muted);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .hl-audition-facts dd {
    margin: 0;
    font-size: 0.8rem;
    line-height: 1.45;
  }

  .hl-audition-ahead {
    display: grid;
    gap: 0.25rem;
    margin-top: 0.9rem;
    padding-top: 0.55rem;
    border-top: 1px solid var(--hl-line);
  }

  .hl-audition-ahead ul {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .hl-audition-ahead li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem 0.55rem;
    font-size: 0.75rem;
  }

  .hl-audition-ahead-name {
    min-width: 0;
    flex: 1 1 8rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .hl-audition-ahead-stats {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
    color: var(--hl-muted);
  }

  .hl-audition-ovr {
    padding: 0.08rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 55%, var(--hl-line));
    border-radius: 0.35rem;
    color: var(--hl-gold);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    white-space: nowrap;
  }

  .hl-audition-out {
    padding: 0.08rem 0.35rem;
    border: 1px solid color-mix(in srgb, var(--hl-negative) 55%, var(--hl-line));
    border-radius: 0.35rem;
    color: var(--hl-negative);
    font-family: var(--font-mono);
    font-size: 0.58rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }

  .hl-audition-evidence,
  .hl-audition-outcome,
  .hl-audition-note {
    margin: 0.65rem 0 0;
    color: var(--hl-muted);
    font-size: 0.72rem;
    line-height: 1.5;
  }

  .hl-audition-outcome {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.55rem 0.7rem;
    border: 1px solid color-mix(in srgb, var(--hl-gold) 45%, var(--hl-line));
    border-radius: 0.6rem;
    background: color-mix(in srgb, var(--hl-gold) 8%, transparent);
    color: var(--hl-gold);
    font-weight: 700;
    animation: hl-audition-outcome-in 450ms ease-out both;
  }

  @keyframes hl-audition-outcome-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.985);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hl-audition-outcome {
      animation: none;
    }
  }

  .hl-audition-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.9rem;
  }
</style>
