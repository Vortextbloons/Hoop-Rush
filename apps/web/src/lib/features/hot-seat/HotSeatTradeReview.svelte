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

  export interface TradeTeamLedgerRow {
    readonly teamId: string;
    readonly label: string;
    readonly payrollSim: number;
    readonly projectedPayrollSim: number;
    readonly deltaSim: number;
  }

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
    teamLedgers = [],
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
    teamLedgers?: readonly TradeTeamLedgerRow[];
    onRetry: () => void;
    onExecute: () => void;
  } = $props();

  const resolvedLedgers = $derived<readonly TradeTeamLedgerRow[]>(
    teamLedgers.length > 0
      ? teamLedgers
      : [
          {
            teamId: 'user',
            label: 'Your franchise',
            payrollSim,
            projectedPayrollSim,
            deltaSim: payrollDeltaSim,
          },
        ],
  );

  function meterPctFor(netGain: number, threshold: number): number {
    const span = Math.max(12, Math.abs(threshold) * 2 + 8);
    const delta = netGain - threshold;
    return Math.max(4, Math.min(100, Math.round(50 + (delta / span) * 100)));
  }

  const evalCards = $derived.by(() => {
    if (evaluation === null) return [];
    const cards: {
      readonly key: string;
      readonly heading: string;
      readonly accepted: boolean;
      readonly acceptedLabel: string;
      readonly netGain: number;
      readonly threshold: number;
      readonly gapText: string;
      readonly meterPct: number;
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
      const gap = side.netGain - side.requiredNetGain;
      cards.push({
        key,
        heading,
        accepted: side.accepted,
        acceptedLabel: side.accepted ? acceptedLabel : rejectedLabel,
        netGain: side.netGain,
        threshold: side.threshold,
        gapText:
          gap >= 0
            ? `${gap.toFixed(1)} cushion`
            : `${Math.abs(gap).toFixed(1)} short`,
        meterPct: meterPctFor(side.netGain, side.requiredNetGain),
        note: `Needs ${formatSignedValue(side.requiredNetGain)} · Threshold ${formatSignedValue(side.threshold)}`,
        vetoes: side.vetoes,
      });
    };
    if (evaluation.user !== null) push('user', 'Your side', evaluation.user, 'Cleared', 'Flagged');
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
      <h3 class="trade-review-title">League review &amp; cap impact</h3>
    </div>
    <span class="trade-review-system">
      <Scale size={14} aria-hidden="true" />
      <span>CBA salary matching, aprons &amp; rival GM thresholds</span>
    </span>
  </div>

  <div class="trade-ledger-grid">
    {#each resolvedLedgers as ledger (ledger.teamId)}
      <div class="trade-ledger">
        <TradeSalaryTotals
          heading={ledger.label}
          currentLabel={formatMoneyForScenario(ledger.payrollSim, scenarioId)}
          projectedLabel={formatMoneyForScenario(ledger.projectedPayrollSim, scenarioId)}
          deltaLabel={formatSignedTradeMoney(ledger.deltaSim, scenarioId)}
          deltaTone={salaryDeltaToneOf(ledger.deltaSim)}
          ariaLabel={`${ledger.label} projected payroll after trade`}
        />
        <div class="trade-ledger-cap">
          <CapBar
            payrollDollars={displayDollarsOf(ledger.projectedPayrollSim, scenarioId)}
            hardLimitDollars={thresholds.secondApronDisplay}
            capLineDollars={thresholds.capLineDisplay}
            firstApronDollars={thresholds.firstApronDisplay}
            ariaLabel={`${ledger.label} projected post-trade payroll`}
            size="md"
          />
          <div class="trade-ledger-cap-labels" aria-hidden="true">
            <span>Cap {formatMillions(thresholds.capLineDisplay)}</span>
            <span>1st {formatMillions(thresholds.firstApronDisplay)}</span>
            <span>2nd {formatMillions(thresholds.secondApronDisplay)}</span>
          </div>
        </div>
      </div>
    {/each}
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
          <CircleAlert size={16} aria-hidden="true" />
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
              <div>
                <span class="trade-eval-net-label">Net value</span>
                <strong class={card.netGain >= 0 ? 'trade-eval-good' : 'trade-eval-bad'}>
                  {formatSignedValue(card.netGain)}
                </strong>
              </div>
              <span class="trade-eval-gap" data-accepted={card.accepted ? 'true' : 'false'}>
                {card.gapText}
              </span>
            </div>
            <div class="trade-eval-meter" aria-hidden="true">
              <span class="trade-eval-meter-mid"></span>
              <span
                class="trade-eval-meter-fill"
                data-accepted={card.accepted ? 'true' : 'false'}
                style={`width:${card.meterPct}%`}
              ></span>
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
        : 'Add pieces from both boards to see salary matching, apron posture, and rival GM acceptance.'}
    </p>
  {/if}
</section>

<style>
  .trade-review {
    display: grid;
    gap: 0.9rem;
    min-width: 0;
    padding: 1rem 1.1rem;
  }

  .trade-review-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 0.5rem 1rem;
  }

  .trade-review-title {
    margin: 0.1rem 0 0;
    color: var(--hs-ink, #f3f1eb);
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: clamp(1.35rem, 2.2vw, 1.7rem);
    font-weight: 800;
    line-height: 1;
    text-transform: uppercase;
  }

  .trade-review-system {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.76rem;
    font-weight: 600;
  }

  .trade-ledger-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
    gap: 0.75rem;
    min-width: 0;
  }

  .trade-ledger {
    display: grid;
    gap: 0.65rem;
    min-width: 0;
    padding: 0.85rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.12));
    border-radius: 0.45rem;
    background: rgb(7 10 15 / 0.72);
  }

  .trade-ledger-cap {
    display: grid;
    gap: 0.35rem;
    min-width: 0;
  }

  .trade-ledger-cap-labels {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.35rem 0.75rem;
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.7rem;
    font-variant-numeric: tabular-nums;
  }

  .trade-violations {
    display: grid;
    gap: 0.4rem;
    padding: 0.75rem 0.85rem;
    border: 1px solid rgb(239 77 77 / 0.35);
    border-radius: 0.4rem;
    background: rgb(239 77 77 / 0.08);
  }

  .trade-violations-title {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    margin: 0;
    color: #fca5a5;
    font-size: 0.82rem;
    font-weight: 700;
  }

  .trade-violations ul {
    display: grid;
    gap: 0.3rem;
    margin: 0;
    padding-left: 1.2rem;
    color: var(--hs-ink, #f3f1eb);
    font-size: 0.78rem;
    line-height: 1.4;
  }

  .trade-violations li::marker {
    color: #fca5a5;
  }

  .trade-violation-team {
    display: inline-block;
    margin-right: 0.35rem;
    padding: 0.05rem 0.36rem;
    border-radius: 0.2rem;
    background: rgb(239 77 77 / 0.2);
    color: #fecaca;
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .trade-eval-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 0.65rem;
  }

  .trade-eval-card {
    display: grid;
    gap: 0.45rem;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.12));
    border-radius: 0.45rem;
    background: rgb(7 10 15 / 0.72);
  }

  .trade-eval-card[data-accepted='true'] {
    border-color: rgb(46 201 113 / 0.42);
  }

  .trade-eval-card[data-accepted='false'] {
    border-color: rgb(239 77 77 / 0.38);
  }

  .trade-eval-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem;
  }

  .trade-eval-net {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .trade-eval-net > div {
    display: flex;
    align-items: baseline;
    gap: 0.45rem;
  }

  .trade-eval-net-label {
    color: var(--hs-muted, #a8b0be);
    font-size: 0.7rem;
    font-weight: 700;
    text-transform: uppercase;
  }

  .trade-eval-net strong {
    font-family: var(--hs-font-display, 'Barlow Condensed', system-ui, sans-serif);
    font-size: 1.45rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .trade-eval-good {
    color: #86efac;
  }

  .trade-eval-bad {
    color: #fca5a5;
  }

  .trade-eval-gap {
    font-family: var(--hs-font-mono, ui-monospace, monospace);
    font-size: 0.72rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }

  .trade-eval-gap[data-accepted='true'] {
    color: #86efac;
  }

  .trade-eval-gap[data-accepted='false'] {
    color: #fca5a5;
  }

  .trade-eval-meter {
    position: relative;
    height: 0.42rem;
    overflow: hidden;
    border-radius: 999px;
    background: rgb(243 241 235 / 0.1);
  }

  .trade-eval-meter-mid {
    position: absolute;
    inset: 0 auto 0 50%;
    width: 2px;
    background: rgb(243 241 235 / 0.45);
    z-index: 1;
  }

  .trade-eval-meter-fill {
    display: block;
    height: 100%;
    border-radius: 999px;
    transition: width 220ms ease;
  }

  .trade-eval-meter-fill[data-accepted='true'] {
    background: linear-gradient(90deg, #16a34a, #4ade80);
  }

  .trade-eval-meter-fill[data-accepted='false'] {
    background: linear-gradient(90deg, #dc2626, #f87171);
  }

  .trade-eval-note {
    margin: 0;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .trade-eval-veto {
    margin: 0;
    padding: 0.3rem 0.5rem;
    border-left: 2px solid rgb(239 77 77 / 0.65);
    background: rgb(239 77 77 / 0.08);
    color: #fecaca;
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .trade-review-placeholder {
    display: grid;
    place-items: center;
    min-height: 5.5rem;
    margin: 0;
    padding: 0.75rem;
    border: 1px dashed var(--hs-line, rgb(243 241 235 / 0.12));
    border-radius: 0.4rem;
    color: var(--hs-muted, #a8b0be);
    font-size: 0.8rem;
    text-align: center;
  }
</style>
