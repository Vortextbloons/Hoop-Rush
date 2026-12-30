<script lang="ts">
  import type { HotSeatTradeEvaluationView } from '@hoop-rush/data-contracts';
  import {
    ArrowRight,
    CheckCircle2,
    CircleAlert,
    Lock,
    RefreshCw,
    Scale,
    XCircle,
  } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatMillions } from '#lib/format.js';
  import {
    displayDollarsOf,
    formatMoneyForScenario,
    gmPersonalityLabel,
  } from './hot-seat-presentation.js';
  import { formatSignedTradeMoney, type TradeVerdict } from './hot-seat-trade.js';

  let {
    evaluation,
    verdict,
    evalBusy,
    evalError,
    busy,
    scenarioId,
    payrollSim,
    projectedPayrollSim,
    payrollDeltaSim,
    thresholds,
    onRetry,
    onExecute,
  }: {
    evaluation: HotSeatTradeEvaluationView | null;
    verdict: TradeVerdict;
    evalBusy: boolean;
    evalError: string | null;
    busy: boolean;
    scenarioId: string;
    payrollSim: number;
    projectedPayrollSim: number;
    payrollDeltaSim: number;
    thresholds: {
      readonly capLineDisplay: number;
      readonly firstApronDisplay: number;
      readonly secondApronDisplay: number;
    };
    onRetry: () => void;
    onExecute: () => void;
  } = $props();

  const deltaText = $derived(formatSignedTradeMoney(payrollDeltaSim, scenarioId));
  const deltaTone = $derived(
    payrollDeltaSim > 0 ? 'increase' : payrollDeltaSim < 0 ? 'decrease' : 'flat',
  );
  const showPendingGlyph = $derived(verdict.tone === 'pending' && (evalBusy || evalError === null));
</script>

<section class="trade-review hs-glass" aria-label="Trade ledger and league validation">
  <div class="trade-review-head">
    <div class="min-w-0">
      <p class="hs-kicker">Trade ledger</p>
      <h3 class="trade-review-title">League review</h3>
    </div>
    <span class="trade-review-system">
      <Scale size={14} aria-hidden="true" />
      Existing CBA &amp; rival rules
    </span>
  </div>

  <div class="trade-ledger">
    <div class="trade-ledger-figures">
      <div class="trade-ledger-cell">
        <span>Current payroll</span>
        <strong>{formatMoneyForScenario(payrollSim, scenarioId)}</strong>
      </div>
      <span class="trade-ledger-arrow" aria-hidden="true"><ArrowRight size={15} /></span>
      <div class="trade-ledger-cell">
        <span>Projected after trade</span>
        <strong class="trade-ledger-after">
          {formatMoneyForScenario(projectedPayrollSim, scenarioId)}
        </strong>
      </div>
      <span class="trade-ledger-delta" data-tone={deltaTone}>({deltaText})</span>
    </div>
    <div class="trade-ledger-bar">
      <div class="hs-cap-bar">
        <CapBar
          payrollDollars={displayDollarsOf(projectedPayrollSim, scenarioId)}
          hardLimitDollars={thresholds.secondApronDisplay}
          capLineDollars={thresholds.capLineDisplay}
          firstApronDollars={thresholds.firstApronDisplay}
          ariaLabel="Projected post-trade payroll"
          size="md"
        />
      </div>
      <div class="trade-ledger-cap-labels" aria-hidden="true">
        <span>Cap {formatMillions(thresholds.capLineDisplay)}</span>
        <span>1st {formatMillions(thresholds.firstApronDisplay)}</span>
        <span>2nd {formatMillions(thresholds.secondApronDisplay)}</span>
      </div>
    </div>
  </div>

  <div class="trade-action-row" data-tone={verdict.tone}>
    <span class="trade-verdict-icon" aria-hidden="true">
      {#if verdict.tone === 'approved'}
        <CheckCircle2 size={21} strokeWidth={2.3} />
      {:else if verdict.tone === 'illegal' || verdict.tone === 'error' || verdict.tone === 'declined'}
        {#if verdict.tone === 'declined'}
          <XCircle size={21} strokeWidth={2.3} />
        {:else}
          <CircleAlert size={21} strokeWidth={2.3} />
        {/if}
      {:else if verdict.tone === 'locked'}
        <Lock size={20} strokeWidth={2.3} />
      {:else if showPendingGlyph}
        <span class={['trade-spin-wrap', { 'trade-spin-wrap-active': verdict.tone === 'pending' }]}>
          <RefreshCw size={20} strokeWidth={2.3} />
        </span>
      {:else if verdict.tone === 'empty'}
        <Scale size={20} strokeWidth={2.2} />
      {:else}
        <CircleAlert size={20} strokeWidth={2.2} />
      {/if}
    </span>
    <div class="trade-verdict-copy" role="status" aria-live="polite">
      <strong>{verdict.label}</strong>
      <p>{verdict.detail}</p>
    </div>
    <Button
      tone="primary"
      class="trade-execute"
      data-ready={verdict.canExecute ? 'true' : 'false'}
      disabled={!verdict.canExecute || busy}
      onclick={onExecute}
    >
      Execute trade
    </Button>
  </div>

  {#if evalError !== null}
    <Alert tone="danger" title="Evaluation failed">
      {evalError}
      {#snippet actions()}
        <Button size="sm" tone="secondary" loading={evalBusy} disabled={busy} onclick={onRetry}>
          Retry review
        </Button>
      {/snippet}
    </Alert>
  {/if}

  {#if evaluation !== null}
    {#if evaluation.violations.length > 0}
      <div class="trade-violations" role="alert">
        <div class="trade-violations-title">
          <CircleAlert size={15} aria-hidden="true" />
          <span>
            {evaluation.violations.length} rule violation{evaluation.violations.length === 1
              ? ''
              : 's'}
          </span>
        </div>
        <ul>
          {#each evaluation.violations as violation, index (`${violation.code}-${violation.teamId ?? ''}-${String(index)}`)}
            <li>
              {#if violation.teamId !== null}
                <span class="trade-violation-team">{violation.teamId}</span>
              {/if}
              {violation.message}
            </li>
          {/each}
        </ul>
      </div>
    {/if}

    {#if evaluation.user !== null || evaluation.partner !== null}
      <div class="trade-eval-grid">
        {#if evaluation.user !== null}
          {@const userEval = evaluation.user}
          <article class="trade-eval-card" data-accepted={userEval.accepted ? 'true' : 'false'}>
            <div class="trade-eval-head">
              <span class="hs-kicker">Your side</span>
              <Badge tone={userEval.accepted ? 'positive' : 'negative'}>
                {userEval.accepted ? 'Accepted' : 'Review'}
              </Badge>
            </div>
            <div class="trade-eval-net">
              <span>Net gain</span>
              <strong class={userEval.netGain >= 0 ? 'trade-eval-good' : 'trade-eval-bad'}>
                {userEval.netGain >= 0 ? '+' : ''}{userEval.netGain.toFixed(1)}
              </strong>
            </div>
            <p class="trade-eval-note">
              Threshold {userEval.threshold.toFixed(1)} · Needs {userEval.requiredNetGain.toFixed(
                1,
              )}
            </p>
            {#each userEval.vetoes as veto (veto)}
              <p class="trade-eval-veto">{veto}</p>
            {/each}
          </article>
        {/if}

        {#if evaluation.partner !== null}
          {@const partnerEval = evaluation.partner}
          <article class="trade-eval-card" data-accepted={partnerEval.accepted ? 'true' : 'false'}>
            <div class="trade-eval-head">
              <span class="hs-kicker">
                Partner · {gmPersonalityLabel(partnerEval.personality)}
              </span>
              <Badge tone={partnerEval.accepted ? 'positive' : 'negative'}>
                {partnerEval.accepted ? 'Accepts' : 'Rejects'}
              </Badge>
            </div>
            <div class="trade-eval-net">
              <span>Net gain</span>
              <strong class={partnerEval.netGain >= 0 ? 'trade-eval-good' : 'trade-eval-bad'}>
                {partnerEval.netGain >= 0 ? '+' : ''}{partnerEval.netGain.toFixed(1)}
              </strong>
            </div>
            <p class="trade-eval-note">
              Needs {partnerEval.requiredNetGain.toFixed(1)} · Threshold
              {partnerEval.threshold.toFixed(1)}
            </p>
            {#each partnerEval.vetoes as veto (veto)}
              <p class="trade-eval-veto">{veto}</p>
            {/each}
          </article>
        {/if}

        {#each evaluation.others ?? [] as otherEval (otherEval.teamId)}
          <article class="trade-eval-card" data-accepted={otherEval.accepted ? 'true' : 'false'}>
            <div class="trade-eval-head">
              <span class="hs-kicker">
                Third team · {gmPersonalityLabel(otherEval.personality)}
              </span>
              <Badge tone={otherEval.accepted ? 'positive' : 'negative'}>
                {otherEval.accepted ? 'Accepts' : 'Rejects'}
              </Badge>
            </div>
            <div class="trade-eval-net">
              <span>Net gain</span>
              <strong class={otherEval.netGain >= 0 ? 'trade-eval-good' : 'trade-eval-bad'}>
                {otherEval.netGain >= 0 ? '+' : ''}{otherEval.netGain.toFixed(1)}
              </strong>
            </div>
            <p class="trade-eval-note">
              Needs {otherEval.requiredNetGain.toFixed(1)} · Threshold
              {otherEval.threshold.toFixed(1)}
            </p>
            {#each otherEval.vetoes as veto (veto)}
              <p class="trade-eval-veto">{veto}</p>
            {/each}
          </article>
        {/each}
      </div>
    {/if}
  {:else if evalError === null}
    <p class="trade-review-placeholder">
      {verdict.tone === 'pending'
        ? 'The ledger will populate as soon as the review finishes.'
        : 'Add pieces from both boards to see the full league review.'}
    </p>
  {/if}
</section>

<style>
  .trade-review {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
  }
  .trade-review-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .trade-review-title {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-display);
    font-size: 1.25rem;
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }
  .trade-review-system {
    color: var(--hs-muted);
    font-size: 0.62rem;
  }
  .trade-ledger {
    display: grid;
    gap: 0.45rem;
    padding: 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .trade-ledger-figures {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.45rem;
  }
  .trade-ledger-cell {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
  }
  .trade-ledger-cell span {
    color: var(--hs-dim);
    font-size: 0.56rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .trade-ledger-cell strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
    font-variant-numeric: tabular-nums;
  }
  .trade-ledger-arrow {
    color: var(--hs-dim);
  }
  .trade-ledger-after {
    padding: 0.35rem 0.45rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .trade-ledger-delta {
    display: inline-flex;
    align-items: center;
    padding: 0.16rem 0.4rem;
    border-radius: 999px;
    font-family: var(--hs-font-mono);
    font-size: 0.62rem;
    font-weight: 700;
  }
  .trade-ledger-delta[data-tone='increase'] {
    background: rgb(239 77 77 / 0.15);
    color: #fca5a5;
  }
  .trade-ledger-delta[data-tone='decrease'] {
    background: rgb(46 201 113 / 0.14);
    color: #86efac;
  }
  .trade-ledger-delta[data-tone='flat'] {
    background: rgb(243 241 235 / 0.06);
    color: var(--hs-muted);
  }
  .trade-ledger-bar {
    height: 0.34rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.09);
  }
  .trade-ledger-cap-labels {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem;
    color: var(--hs-dim);
    font-family: var(--hs-font-mono);
    font-size: 0.54rem;
  }
  .trade-action-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: rgb(243 241 235 / 0.03);
  }
  .trade-action-row[data-tone='approved'] {
    border-color: rgb(46 201 113 / 0.4);
    background: rgb(46 201 113 / 0.09);
  }
  .trade-action-row[data-tone='error'] {
    border-color: rgb(239 77 77 / 0.4);
    background: rgb(239 77 77 / 0.09);
  }
  .trade-action-row[data-tone='incomplete'],
  .trade-action-row[data-tone='pending'] {
    border-color: color-mix(in oklab, var(--hs-warn) 40%, var(--hs-line));
  }
  .trade-verdict-icon {
    display: inline-grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.06);
  }
  .trade-action-row[data-tone='approved'] .trade-verdict-icon {
    background: rgb(46 201 113 / 0.18);
    color: #86efac;
  }
  .trade-action-row[data-tone='error'] .trade-verdict-icon {
    background: rgb(239 77 77 / 0.18);
    color: #fca5a5;
  }
  .trade-action-row[data-tone='incomplete'] .trade-verdict-icon,
  .trade-action-row[data-tone='pending'] .trade-verdict-icon {
    color: #fcd34d;
  }
  .trade-verdict-copy {
    display: grid;
    gap: 0.08rem;
    min-width: 0;
    flex: 1;
  }
  .trade-verdict-copy strong {
    color: var(--hs-ink);
    font-size: 0.74rem;
  }
  .trade-verdict-copy p {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.64rem;
    line-height: 1.35;
  }
  .trade-action-row[data-tone='approved'] .trade-verdict-copy strong {
    color: #86efac;
  }
  :global(.trade-execute) {
    flex: none;
  }
  :global(.hs-root .trade-execute[data-tone='primary'][data-ready='true']) {
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--hs-select) 25%, transparent);
  }
  :global(.hs-root .trade-execute[data-tone='primary'][data-ready='true']:hover:not(:disabled)) {
    filter: brightness(1.06);
  }
  :global(.hs-root .trade-execute[data-tone='primary']:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  .trade-violations {
    display: grid;
    gap: 0.25rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid rgb(239 77 77 / 0.28);
    border-radius: var(--hs-radius-sm);
    background: rgb(239 77 77 / 0.06);
  }
  .trade-violations-title {
    margin: 0;
    color: #fca5a5;
    font-size: 0.66rem;
    font-weight: 700;
  }
  .trade-violations ul {
    display: grid;
    gap: 0.2rem;
    margin: 0;
    padding-left: 1rem;
    color: var(--hs-muted);
    font-size: 0.62rem;
    line-height: 1.35;
  }
  .trade-violations li::marker {
    color: #fca5a5;
  }
  .trade-violation-team {
    color: var(--hs-ink);
    font-weight: 700;
  }
  .trade-eval-grid {
    display: grid;
    gap: 0.4rem;
  }
  .trade-eval-card {
    display: grid;
    gap: 0.35rem;
    padding: 0.55rem 0.6rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-sm);
    background: var(--hs-surface-well);
  }
  .trade-eval-card[data-accepted='true'] {
    border-color: rgb(46 201 113 / 0.34);
  }
  .trade-eval-card[data-accepted='false'] {
    border-color: rgb(239 77 77 / 0.3);
  }
  .trade-eval-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
    color: var(--hs-muted);
    font-size: 0.64rem;
  }
  .trade-eval-net {
    display: flex;
    align-items: baseline;
    gap: 0.35rem;
  }
  .trade-eval-net span {
    color: var(--hs-dim);
    font-size: 0.56rem;
    text-transform: uppercase;
  }
  .trade-eval-net strong {
    color: var(--hs-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.74rem;
  }
  .trade-eval-good {
    color: #86efac;
    font-weight: 700;
  }
  .trade-eval-bad {
    color: #fca5a5;
    font-weight: 700;
  }
  .trade-eval-note {
    margin: 0;
    color: var(--hs-muted);
    font-size: 0.62rem;
    line-height: 1.35;
  }
  .trade-eval-veto {
    margin: 0;
    color: #fca5a5;
    font-size: 0.6rem;
    line-height: 1.35;
  }
  .trade-review-placeholder {
    display: grid;
    place-items: center;
    gap: 0.4rem;
    min-height: 7rem;
    color: var(--hs-muted);
    font-size: 0.68rem;
    text-align: center;
  }
  .trade-spin-wrap {
    display: inline-grid;
    place-items: center;
  }
  .trade-spin-wrap-active {
    animation: trade-spin 0.9s linear infinite;
  }
  @keyframes trade-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .trade-spin-wrap-active {
      animation: none;
    }
  }
</style>
