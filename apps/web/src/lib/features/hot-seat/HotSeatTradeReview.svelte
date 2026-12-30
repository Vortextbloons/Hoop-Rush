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
    gap: 0.85rem;
    min-width: 0;
    padding: 1rem;
  }

  .trade-review-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
  }

  .trade-review-title {
    margin: 0.08rem 0 0;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.35rem, 2vw, 1.65rem);
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 0.95;
    text-transform: uppercase;
  }

  .trade-review-system {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.24rem 0.55rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.25rem;
    background: rgb(10 13 18 / 0.48);
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-weight: 600;
    white-space: nowrap;
  }

  .trade-ledger {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.78rem 0.85rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.4rem;
    background: linear-gradient(180deg, rgb(17 21 28 / 0.82), rgb(8 11 15 / 0.72));
  }

  .trade-ledger-figures {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.4rem 0.65rem;
  }

  .trade-ledger-cell {
    display: grid;
    gap: 0.06rem;
  }

  .trade-ledger-cell span {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.62rem;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .trade-ledger-cell strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.45rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-ledger-after {
    color: #ffec9e;
  }

  .trade-ledger-arrow {
    display: grid;
    place-items: center;
    color: var(--hs-muted, #a8b0be);
  }

  .trade-ledger-delta {
    margin-left: auto;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.2rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-ledger-delta[data-tone='increase'] {
    color: var(--hs-warn, #f0a83a);
  }

  .trade-ledger-delta[data-tone='decrease'] {
    color: var(--hs-good, #2ec971);
  }

  .trade-ledger-delta[data-tone='flat'] {
    color: var(--hs-muted, #a8b0be);
  }

  .trade-ledger-bar {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  .trade-ledger-cap-labels {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.62rem;
    font-variant-numeric: tabular-nums;
  }

  .trade-action-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.78rem 0.85rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.11));
    border-left-width: 3px;
    border-radius: 0.4rem;
    background: rgb(10 13 18 / 0.56);
  }

  .trade-action-row[data-tone='approved'] {
    border-color: color-mix(in oklab, var(--hs-good, #2ec971) 48%, var(--hs-line, #fff));
    border-left-color: var(--hs-good, #2ec971);
    background: linear-gradient(90deg, rgb(46 201 113 / 0.14), rgb(10 13 18 / 0.58) 54%);
  }

  .trade-action-row[data-tone='illegal'],
  .trade-action-row[data-tone='error'] {
    border-color: color-mix(in oklab, var(--hs-bad, #ef4d4d) 45%, var(--hs-line, #fff));
    border-left-color: var(--hs-bad, #ef4d4d);
    background: linear-gradient(90deg, rgb(239 77 77 / 0.12), rgb(10 13 18 / 0.58) 54%);
  }

  .trade-action-row[data-tone='declined'],
  .trade-action-row[data-tone='incomplete'] {
    border-color: color-mix(in oklab, var(--hs-warn, #f0a83a) 42%, var(--hs-line, #fff));
    border-left-color: var(--hs-warn, #f0a83a);
    background: linear-gradient(90deg, rgb(240 168 58 / 0.1), rgb(10 13 18 / 0.58) 54%);
  }

  .trade-action-row[data-tone='pending'] {
    border-left-color: var(--trade-gold, #ffda46);
    background: linear-gradient(90deg, rgb(255 218 70 / 0.1), rgb(10 13 18 / 0.58) 54%);
  }

  .trade-verdict-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.15rem;
    height: 2.15rem;
    border: 1px solid currentColor;
    border-radius: 999px;
    background: rgb(10 13 18 / 0.45);
    color: var(--hs-muted, #a8b0be);
  }

  .trade-action-row[data-tone='approved'] .trade-verdict-icon {
    color: var(--hs-good, #2ec971);
  }

  .trade-action-row[data-tone='illegal'] .trade-verdict-icon,
  .trade-action-row[data-tone='error'] .trade-verdict-icon {
    color: var(--hs-bad, #ef4d4d);
  }

  .trade-action-row[data-tone='declined'] .trade-verdict-icon,
  .trade-action-row[data-tone='incomplete'] .trade-verdict-icon {
    color: var(--hs-warn, #f0a83a);
  }

  .trade-action-row[data-tone='pending'] .trade-verdict-icon {
    color: var(--trade-gold, #ffda46);
  }

  .trade-verdict-copy {
    display: grid;
    flex: 1 1 13rem;
    gap: 0.14rem;
    min-width: 0;
  }

  .trade-verdict-copy strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.3rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    line-height: 1;
    text-transform: uppercase;
  }

  .trade-verdict-copy p {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    line-height: 1.35;
  }

  :global(.trade-execute) {
    flex: 1 1 100%;
    min-height: 2.7rem;
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.12rem;
    font-weight: 800;
    letter-spacing: 0.03em;
    text-transform: uppercase;
  }

  :global(.hs-root .trade-execute[data-tone='primary'][data-ready='true']) {
    border-color: #fff3b0;
    background: linear-gradient(180deg, #ffe36e 0%, var(--trade-gold, #ffda46) 100%);
    color: var(--trade-gold-ink, #090b0f);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.55),
      0 10px 26px -12px rgb(255 218 70 / 0.7);
  }

  :global(.hs-root .trade-execute[data-tone='primary'][data-ready='true']:hover:not(:disabled)) {
    background: linear-gradient(180deg, #ffeb96 0%, #ffe15c 100%);
    filter: none;
  }

  :global(.hs-root .trade-execute[data-tone='primary']:focus-visible) {
    outline-color: var(--trade-gold, #ffda46);
  }

  .trade-violations {
    display: grid;
    gap: 0.4rem;
    padding: 0.68rem 0.78rem;
    border: 1px solid rgb(239 77 77 / 0.36);
    border-radius: 0.35rem;
    background: rgb(239 77 77 / 0.08);
    color: #fecaca;
    font-size: 0.74rem;
  }

  .trade-violations-title {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    color: #fca5a5;
    font-weight: 700;
  }

  .trade-violations ul {
    margin: 0;
    padding-left: 1.1rem;
    display: grid;
    gap: 0.22rem;
  }

  .trade-violations li::marker {
    color: var(--hs-bad, #ef4d4d);
  }

  .trade-violation-team {
    margin-right: 0.35rem;
    color: #fca5a5;
    font-family: var(--hs-font-body, 'Inter', system-ui, sans-serif);
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .trade-eval-grid {
    display: grid;
    gap: 0.6rem;
    min-width: 0;
  }

  .trade-eval-card {
    display: grid;
    gap: 0.32rem;
    min-width: 0;
    padding: 0.65rem 0.72rem;
    border: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-left-width: 2px;
    border-radius: 0.32rem;
    background: rgb(10 13 18 / 0.5);
  }

  .trade-eval-card[data-accepted='true'] {
    border-left-color: var(--hs-good, #2ec971);
  }

  .trade-eval-card[data-accepted='false'] {
    border-left-color: var(--hs-bad, #ef4d4d);
  }

  .trade-eval-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }

  .trade-eval-net {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-eval-net span {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
  }

  .trade-eval-net strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.55rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-eval-good {
    color: var(--hs-good, #2ec971);
  }

  .trade-eval-bad {
    color: var(--hs-bad, #ef4d4d);
  }

  .trade-eval-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.68rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.3;
  }

  .trade-eval-veto {
    margin: 0.15rem 0 0;
    color: #fca5a5;
    font-size: 0.7rem;
    line-height: 1.35;
  }

  .trade-review-placeholder {
    margin: 0;
    padding: 0.6rem 0.7rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.11));
    border-radius: 0.32rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.73rem;
    line-height: 1.4;
  }

  .trade-spin-wrap {
    display: grid;
    place-items: center;
  }

  .trade-spin-wrap-active {
    animation: trade-spin 1.1s linear infinite;
  }

  @media (min-width: 640px) {
    .trade-review {
      padding: 1.1rem 1.2rem;
    }

    .trade-eval-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    :global(.trade-execute) {
      flex: 0 0 auto;
      min-width: 11.5rem;
    }
  }

  .trade-action-row[data-tone='approved'] .trade-verdict-icon {
    box-shadow: 0 0 18px color-mix(in oklab, var(--hs-good, #2ec971) 45%, transparent);
    animation: trade-approved-pop 460ms cubic-bezier(0.34, 1.56, 0.64, 1) backwards;
  }

  .trade-action-row[data-tone='approved'] .trade-verdict-copy strong {
    animation: trade-approved-copy-in 380ms var(--hs-ease-out, ease-out) backwards;
  }

  @keyframes trade-approved-pop {
    0% {
      opacity: 0;
      transform: scale(0.55) rotate(-14deg);
    }
    60% {
      opacity: 1;
      transform: scale(1.12) rotate(3deg);
    }
    100% {
      opacity: 1;
      transform: none;
    }
  }

  @keyframes trade-approved-copy-in {
    from {
      opacity: 0;
      transform: translateX(-7px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .trade-spin-wrap-active,
    .trade-action-row[data-tone='approved'] .trade-verdict-icon,
    .trade-action-row[data-tone='approved'] .trade-verdict-copy strong {
      animation: none;
    }
  }

  @keyframes trade-spin {
    to {
      transform: rotate(360deg);
    }
  }

  /* hs-desktop-scale: desktop scale-up (>=1024px) — larger type, airier rows,
     and bigger player wells. Mobile keeps the compact sizes above. */
  @media (min-width: 1024px) {
    .trade-review {
      gap: 1.037rem;
      padding: 1.22rem;
    }
    .trade-review-head {
      gap: 0.61rem 0.915rem;
    }
    .trade-review-system {
      gap: 0.427rem;
      padding: 0.2928rem 0.671rem;
      font-size: 0.8636rem;
    }
    .trade-ledger {
      gap: 0.793rem;
      padding: 0.9516rem 1.037rem;
    }
    .trade-ledger-figures {
      gap: 0.488rem 0.793rem;
    }
    .trade-ledger-cell {
      gap: 0.0732rem;
    }
    .trade-ledger-cell span {
      font-size: 0.8184rem;
    }
    .trade-ledger-cell strong {
      font-size: 1.5515rem;
    }
    .trade-ledger-delta {
      font-size: 1.344rem;
    }
    .trade-ledger-bar {
      gap: 0.427rem;
    }
    .trade-ledger-cap-labels {
      gap: 0.61rem;
      font-size: 0.8184rem;
    }
    .trade-action-row {
      gap: 0.793rem;
      padding: 0.9516rem 1.037rem;
    }
    .trade-verdict-icon {
      width: 2.666rem;
      height: 2.666rem;
    }
    .trade-verdict-copy {
      gap: 0.1708rem;
    }
    .trade-verdict-copy strong {
      font-size: 1.456rem;
    }
    .trade-verdict-copy p {
      font-size: 0.9271rem;
    }
    :global(.trade-execute) {
      font-size: 1.2544rem;
    }
    .trade-violations {
      gap: 0.488rem;
      padding: 0.8296rem 0.9516rem;
      font-size: 0.9398rem;
    }
    .trade-violations-title {
      gap: 0.488rem;
    }
    .trade-violations ul {
      padding-left: 1.342rem;
      gap: 0.2684rem;
    }
    .trade-violation-team {
      font-size: 0.8184rem;
    }
    .trade-eval-grid {
      gap: 0.732rem;
    }
    .trade-eval-card {
      gap: 0.3904rem;
      padding: 0.793rem 0.8784rem;
    }
    .trade-eval-head {
      gap: 0.427rem;
    }
    .trade-eval-net {
      gap: 0.61rem;
    }
    .trade-eval-net span {
      font-size: 0.8636rem;
    }
    .trade-eval-net strong {
      font-size: 1.6585rem;
    }
    .trade-eval-note {
      font-size: 0.8636rem;
    }
    .trade-eval-veto {
      font-size: 0.889rem;
    }
    .trade-review-placeholder {
      padding: 0.732rem 0.854rem;
      font-size: 0.9271rem;
    }
  }
</style>
