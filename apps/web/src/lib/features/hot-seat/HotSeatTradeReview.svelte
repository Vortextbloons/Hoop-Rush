<script lang="ts">
  import type { HotSeatTradeEvaluationView } from '@hoop-rush/data-contracts';
  import { CircleAlert, Scale } from '@lucide/svelte';
  import CapBar from '#lib/components/CapBar.svelte';
  import TradeSalaryTotals from '#lib/components/basketball/trade/TradeSalaryTotals.svelte';
  import TradeVerdictBar from '#lib/components/basketball/trade/TradeVerdictBar.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import { formatMillions } from '#lib/format.js';
  import {
    displayDollarsOf,
    formatMoneyForScenario,
    gmPersonalityLabel,
  } from './hot-seat-presentation.js';
  import {
    formatSignedTradeMoney,
    formatSignedValue,
    salaryDeltaToneOf,
    type TradeVerdict,
  } from './hot-seat-trade.js';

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
    scenarioId: string | undefined;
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
  const evalCards = $derived.by(() => {
    if (evaluation === null) return [];
    const cards: {
      readonly key: string;
      readonly heading: string;
      readonly accepted: boolean;
      readonly acceptedLabel: string;
      readonly netGain: number;
      readonly note: string;
      readonly vetoes: readonly string[];
    }[] = [];
    const push = (
      key: string,
      heading: string,
      side: {
        readonly accepted: boolean;
        readonly netGain: number;
        readonly threshold: number;
        readonly requiredNetGain: number;
        readonly vetoes: readonly string[];
      },
      acceptedLabel: string,
      rejectedLabel: string,
    ) => {
      cards.push({
        key,
        heading,
        accepted: side.accepted,
        acceptedLabel: side.accepted ? acceptedLabel : rejectedLabel,
        netGain: side.netGain,
        note: `Needs ${side.requiredNetGain.toFixed(1)} · Threshold ${side.threshold.toFixed(1)}`,
        vetoes: side.vetoes,
      });
    };
    if (evaluation.user !== null) push('user', 'Your side', evaluation.user, 'Accepted', 'Review');
    if (evaluation.partner !== null) {
      push(
        'partner',
        `Partner · ${gmPersonalityLabel(evaluation.partner.personality)}`,
        evaluation.partner,
        'Accepts',
        'Rejects',
      );
    }
    for (const other of evaluation.others ?? []) {
      push(
        other.teamId,
        `Third team · ${gmPersonalityLabel(other.personality)}`,
        other,
        'Accepts',
        'Rejects',
      );
    }
    return cards;
  });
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
    <TradeSalaryTotals
      currentLabel={formatMoneyForScenario(payrollSim, scenarioId)}
      projectedLabel={formatMoneyForScenario(projectedPayrollSim, scenarioId)}
      deltaLabel={deltaText}
      deltaTone={salaryDeltaToneOf(payrollDeltaSim)}
      ariaLabel="Projected payroll after trade"
    />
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

  <TradeVerdictBar
    {verdict}
    pending={evalBusy || evalError === null}
    {busy}
    actionLabel="Execute trade"
    onAction={onExecute}
  />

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

    {#if evalCards.length > 0}
      <div class="trade-eval-grid">
        {#each evalCards as card (card.key)}
          <article class="trade-eval-card" data-accepted={card.accepted ? 'true' : 'false'}>
            <div class="trade-eval-head">
              <span class="hs-kicker">{card.heading}</span>
              <Badge tone={card.accepted ? 'positive' : 'negative'}>{card.acceptedLabel}</Badge>
            </div>
            <div class="trade-eval-net">
              <span>Net gain</span>
              <strong class={card.netGain >= 0 ? 'trade-eval-good' : 'trade-eval-bad'}>
                {formatSignedValue(card.netGain)}
              </strong>
            </div>
            <p class="trade-eval-note">{card.note}</p>
            {#each card.vetoes as veto (veto)}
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
</style>
