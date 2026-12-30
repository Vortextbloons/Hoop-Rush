<script lang="ts">
  import type { FranchiseId, HotSeatState } from '@hoop-rush/data-contracts';
  import { hotSeatContractLedger } from '@hoop-rush/engine';
  import { AlertTriangle, Lock } from '@lucide/svelte';
  import { OFFSEASON_HARD_CAP_LABELS } from '@hoop-rush/engine';
  import CapBar from '#lib/components/CapBar.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import HotSeatDraftPickCard from './HotSeatDraftPickCard.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { useHotSeatController } from './hot-seat-context.js';
  import {
    capPresentationForState,
    capTierLabel,
    capTierTone,
    contractTypeLabel,
    deadlineStatusOf,
    displayDollarYearLabelForRun,
    displayDollarsOf,
    formatMoneyForScenario,
    frozenAssetIdsOf,
    optionTypeLabel,
    userRosterOf,
    userTeamOf,
  } from './hot-seat-presentation.js';

  let { run }: { run: HotSeatState } = $props();

  const controller = useHotSeatController();
  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open
      ? null
      : run.phase === 'regular-season'
        ? 'Trade deadline passed'
        : 'Trades locked during this phase',
  );
  const userAssets = $derived(
    run.draftAssets
      .filter((asset) => asset.ownerTeamId === run.userTeamId)
      .sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const firstRoundCount = $derived(userAssets.filter((asset) => asset.round === 1).length);
  const swapCount = $derived(userAssets.filter((asset) => asset.kind === 'swap').length);
  const protectedCount = $derived(
    userAssets.filter((asset) => asset.protection !== 'unprotected').length,
  );
  const roster = $derived(userRosterOf(run));
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const cap = $derived(capPresentation.summary);
  const payrollSim = $derived(capPresentation.payrollDollars);
  const expiringCount = $derived(
    cap?.expiringPlayerIds.length ??
      roster.filter((player) => player.contract.yearsRemaining === 1).length,
  );
  const capSeasonYear = $derived(capPresentation.lines.seasonYear);
  const deadMoneySim = $derived(capPresentation.deadMoneyDollars);
  const rosterSalariesSim = $derived(Math.max(0, payrollSim - deadMoneySim));
  const overCapSim = $derived(Math.max(0, payrollSim - capPresentation.lines.capLineDollars));
  const firstApronRoomSim = $derived(
    Math.max(0, capPresentation.lines.firstApronDollars - payrollSim),
  );
  const luxuryTaxSim = $derived(cap?.luxuryTaxDollars ?? null);
  const payrollDisplay = $derived(displayDollarsOf(payrollSim, scenarioId));
  const contractLedger = $derived.by(() => hotSeatContractLedger(run, cap));

  function moneyOf(simulationDollars: number | null | undefined): string {
    return simulationDollars === null || simulationDollars === undefined
      ? '\u2014'
      : formatMoneyForScenario(simulationDollars, scenarioId);
  }

  function originTeamOf(asset: (typeof userAssets)[number]) {
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    return teamById.get(clubId) ?? null;
  }

  function abbrOf(id: string): string {
    return teamById.get(id as FranchiseId)?.abbreviation ?? id.toUpperCase();
  }
</script>

<div class="grid min-w-0 gap-4">
  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <p class="hs-kicker">
          {team.abbreviation} cap sheet · {capSeasonYear} · {displayDollarYearLabelForRun(run)}
        </p>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">
          Cap &amp; assets
        </h2>
        <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
          Season-aware cap lines, luxury tax, both aprons, and every contract on the books — in {displayDollarYearLabelForRun(
            run,
          )}.
        </p>
      </div>
      <Badge tone={capTierTone(capPresentation.tier)}>
        {capTierLabel(capPresentation.tier)}
      </Badge>
    </div>

    <div class="flex flex-wrap items-baseline justify-between gap-3">
      <div>
        <span class="hs-label">Payroll · {capSeasonYear}</span>
        <p class="hs-num m-0 text-3xl font-extrabold">{moneyOf(payrollSim)}</p>
        <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
          Roster salaries {moneyOf(rosterSalariesSim)}{#if deadMoneySim > 0}
            · incl. {moneyOf(deadMoneySim)} dead money{/if}
        </p>
      </div>
      <div class="text-right">
        <span class="hs-label">{overCapSim > 0 ? 'Over cap' : 'Cap room'}</span>
        <p
          class="hs-mono-num m-0 text-lg font-bold"
          style:color={overCapSim > 0 ? 'var(--hs-bad)' : undefined}
        >
          {overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
        </p>
        <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
          Cap line {moneyOf(capPresentation.lines.capLineDollars)}
        </p>
      </div>
    </div>

    <div class="hs-cap-bar">
      <CapBar
        payrollDollars={payrollDisplay}
        hardLimitDollars={capPresentation.lines.secondApronDisplay}
        capLineDollars={capPresentation.lines.capLineDisplay}
        firstApronDollars={capPresentation.lines.firstApronDisplay}
        ariaLabel="Payroll relative to cap, tax line, and both aprons"
        valueText={`Payroll ${moneyOf(payrollSim)} against a ${moneyOf(capPresentation.lines.capLineDollars)} cap line and ${moneyOf(capPresentation.lines.secondApronDollars)} second apron.`}
        size="lg"
      />
    </div>
    <dl class="cap-lines">
      <div>
        <dt>Cap</dt>
        <dd>{moneyOf(capPresentation.lines.capLineDollars)}</dd>
      </div>
      <div>
        <dt>Tax</dt>
        <dd>{moneyOf(capPresentation.lines.taxLineDollars)}</dd>
      </div>
      <div>
        <dt>1st apron</dt>
        <dd>{moneyOf(capPresentation.lines.firstApronDollars)}</dd>
      </div>
      <div>
        <dt>2nd apron</dt>
        <dd>{moneyOf(capPresentation.lines.secondApronDollars)}</dd>
      </div>
      <div>
        <dt>Max · 35%</dt>
        <dd>{moneyOf(cap?.maxSalaryDollars)}</dd>
      </div>
    </dl>

    <StatGrid columns={4} mobile={2}>
      <StatTile
        label={overCapSim > 0 ? 'Over cap' : 'Cap room'}
        size="sm"
        surface="tile"
        tone={overCapSim > 0 ? 'negative' : 'primary'}
        value={overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
        note={`Cap ${moneyOf(capPresentation.lines.capLineDollars)}`}
      />
      <StatTile
        label="Luxury tax bill"
        size="sm"
        surface="tile"
        tone={(luxuryTaxSim ?? 0) > 0 ? 'negative' : 'default'}
        value={luxuryTaxSim === null ? '—' : luxuryTaxSim > 0 ? moneyOf(luxuryTaxSim) : 'None'}
        note={`Tax line ${moneyOf(capPresentation.lines.taxLineDollars)}`}
      />
      <StatTile
        label="Dead money"
        size="sm"
        surface="tile"
        tone={deadMoneySim > 0 ? 'accent' : 'default'}
        value={deadMoneySim > 0 ? moneyOf(deadMoneySim) : '$0'}
        note={`Due in ${capSeasonYear}`}
      />
      <StatTile
        label="Room to 1st apron"
        size="sm"
        surface="tile"
        tone={firstApronRoomSim === 0 ? 'negative' : 'default'}
        value={firstApronRoomSim > 0 ? moneyOf(firstApronRoomSim) : 'Over'}
        note={`1st apron ${moneyOf(capPresentation.lines.firstApronDollars)}`}
      />
    </StatGrid>

    {#if (cap?.hardCappedAt !== undefined && cap.hardCappedAt !== 'none') || (cap?.apronPickPenaltyYear !== undefined && cap.apronPickPenaltyYear !== null)}
      <div class="cap-apron-note" data-hard-cap={cap?.hardCappedAt ?? 'none'} role="note">
        <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
        <div class="min-w-0">
          <strong>
            {cap?.hardCappedAt !== undefined
              ? OFFSEASON_HARD_CAP_LABELS[cap.hardCappedAt]
              : 'Apron penalties apply'}
          </strong>
          {#if cap?.apronPenaltyNote !== undefined}
            <span>{cap.apronPenaltyNote}</span>
          {/if}
          {#if cap?.apronPickPenaltyYear !== undefined && cap.apronPickPenaltyYear !== null}
            <span>
              {cap.apronPickPenaltyYear} first-rounder frozen to the end of round one.
            </span>
          {/if}
        </div>
      </div>
    {:else if cap?.apronPenaltyNote !== undefined}
      <p class="hs-mono-num m-0 text-[0.6875rem] text-[var(--hs-muted)]">
        {cap.apronPenaltyNote}
      </p>
    {/if}

    <div class="grid gap-2">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="hs-kicker">Contract commitments</p>
        <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
          {roster.length} players · {expiringCount} expiring
        </span>
      </div>
      <ul class="cap-contract-list m-0 grid list-none gap-1.5 p-0">
        {#each contractLedger as row (row.player.playerId)}
          <li class="cap-contract-row">
            <div class="flex min-w-0 items-center gap-2">
              <span
                class="h-8 w-8 shrink-0 overflow-hidden rounded-full border border-[var(--hs-line)] bg-[var(--hs-surface-2)]"
              >
                <PlayerPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  variant="circle"
                />
              </span>
              <div class="min-w-0">
                <strong class="block truncate text-xs font-bold">
                  {row.player.displayName}
                </strong>
                <span class="cap-contract-meta">
                  {formatPositions(row.player.positions.playable)} · Age {row.player
                    .age}{#if row.optionType !== 'none'}
                    · {optionTypeLabel(row.optionType)}{/if}{#if row.birdRights}
                    · Bird rights{/if}{#if row.rookieScale}
                    · Rookie scale{/if}{#if row.contractType !== null}
                    · {contractTypeLabel(row.contractType)}{/if}
                </span>
                <span
                  class="cap-schedule"
                  aria-label={`Salary schedule for ${row.player.displayName}`}
                >
                  {#each row.schedule as year (year.label)}
                    <span
                      class="cap-schedule-chip"
                      data-current={year.label === String(capSeasonYear % 100).padStart(2, '0')
                        ? 'true'
                        : undefined}
                    >
                      <span class="cap-schedule-year">{year.label}</span>
                      {moneyOf(year.dollars)}
                    </span>
                  {/each}
                  {#if row.raisePercent !== null && row.raisePercent > 0}
                    <span class="cap-schedule-chip" data-raise="true">
                      +{row.raisePercent}%/yr raises
                    </span>
                  {/if}
                </span>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap items-center gap-1.5">
              {#if row.noTradeClause}
                <Badge tone="accent">No-trade clause</Badge>
              {/if}
              {#if row.maxTierLabel !== null}
                <span
                  class="cap-max-tier"
                  title={row.maxSalaryDollars !== null
                    ? `Max ${moneyOf(row.maxSalaryDollars)} · ${row.maxTierLabel}${row.yearsOfService !== null ? ` · ${row.yearsOfService} yrs service` : ''}`
                    : row.maxTierLabel}
                >
                  Max {row.maxSalaryDollars !== null ? moneyOf(row.maxSalaryDollars) : ''} · {row.maxTierLabel}
                </span>
              {/if}
              <span class="hs-mono-num text-xs font-bold">
                {moneyOf(row.salaryDollars)}
              </span>
              <Badge tone={row.yearsRemaining === 1 ? 'accent' : 'neutral'}>
                {row.yearsRemaining}y
              </Badge>
            </div>
          </li>
        {/each}
      </ul>
    </div>
  </Panel>

  <Panel as="section" padding="md" class="hs-glass hs-glass-rim grid min-w-0 gap-3">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div class="grid gap-1">
        <p class="hs-kicker">{team.abbreviation} draft cupboard ({userAssets.length})</p>
        {#if userAssets.length > 0}
          <p class="pick-summary m-0">
            <strong>{firstRoundCount}</strong>
            first-round · <strong>{userAssets.length - firstRoundCount}</strong>
            second-round
            {#if swapCount > 0}
              · <strong>{swapCount}</strong> swap{swapCount === 1 ? '' : 's'}
            {/if}
            {#if protectedCount > 0}
              · <strong>{protectedCount}</strong> protected
            {/if}
          </p>
        {/if}
      </div>
      <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
        Cap {formatMillions(capPresentation.lines.capLineDisplay)}
      </span>
    </div>
    {#if tradeLockReason !== null}
      <p class="m-0 flex items-center gap-1.5 font-mono text-[0.6875rem] text-[var(--hs-muted)]">
        <Lock size={12} class="shrink-0" aria-hidden="true" />
        <span>Shop disabled: {tradeLockReason}.</span>
      </p>
    {/if}
    {#if userAssets.length === 0}
      <EmptyState
        surface="none"
        title="No picks in the cupboard"
        message="No owned future draft assets right now. Open the Trade Room to acquire picks."
      >
        {#snippet actions()}
          <Button
            size="sm"
            tone="secondary"
            onclick={() => controller.setFrontOfficeSection('trade')}
          >
            Open Trade Room
          </Button>
        {/snippet}
      </EmptyState>
    {:else}
      <ul class="pick-cupboard-grid m-0 list-none p-0">
        {#each userAssets as asset (asset.pickId)}
          <li class="min-w-0">
            <HotSeatDraftPickCard
              {asset}
              originTeam={originTeamOf(asset)}
              seasonKey={run.seasonKey}
              {abbrOf}
              canShop={deadline.open}
              frozen={frozenAssetIds.has(asset.pickId)}
              shopLockReason={tradeLockReason}
              busy={controller.busy}
              onShop={() =>
                controller.openShopTarget({ kind: 'draft-asset', assetId: asset.pickId })}
            />
          </li>
        {/each}
      </ul>
    {/if}
  </Panel>
</div>

<style>
  .cap-lines > div {
    display: inline-flex;
    align-items: baseline;
    gap: 0.35rem;
    min-width: 0;
  }

  .cap-lines dt {
    color: var(--hs-dim);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }

  .cap-lines dd {
    margin: 0;
    color: var(--hs-ink);
    font-family: var(--hs-font-body);
    font-size: 0.75rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cap-apron-note {
    display: flex;
    gap: 0.5rem;
    padding: 0.55rem 0.65rem;
    border: 1px solid rgb(240 168 58 / 0.45);
    border-left: 3px solid var(--hs-warn);
    border-radius: 0.3rem;
    background: rgb(240 168 58 / 0.1);
    color: var(--hs-warn);
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .cap-apron-note[data-hard-cap='second-apron'] {
    border-color: rgb(239 77 77 / 0.5);
    border-left-color: var(--hs-bad);
    background: rgb(239 77 77 / 0.1);
    color: var(--hs-bad);
  }

  .cap-apron-note strong {
    display: block;
    color: var(--hs-ink);
    font-weight: 700;
  }

  .cap-apron-note span {
    display: block;
    color: var(--hs-muted);
  }

  .cap-contract-row {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.5rem 0.75rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 0.3rem;
    background: rgb(8 10 14 / 0.5);
    padding: 0.5rem 0.65rem;
  }

  .cap-contract-meta {
    display: block;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }

  .cap-schedule {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    margin-top: 0.3rem;
  }

  .cap-schedule-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28rem;
    border: 1px solid var(--hs-line-soft);
    border-radius: 999px;
    background: rgb(243 241 235 / 0.04);
    padding: 0.08rem 0.45rem;
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.625rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .cap-schedule-chip[data-current='true'] {
    border-color: var(--hs-rim-border);
    background: var(--hs-rim-soft);
    color: var(--hs-ink);
  }

  .cap-schedule-chip[data-raise='true'] {
    border-style: dashed;
    color: var(--hs-rim-text);
  }

  .cap-schedule-year {
    color: var(--hs-dim);
    font-size: 0.5625rem;
    font-weight: 700;
    letter-spacing: 0.04em;
  }

  .cap-max-tier {
    color: var(--hs-muted);
    font-family: var(--hs-font-body);
    font-size: 0.6875rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  @media (min-width: 1024px) {
    .cap-lines {
      gap: 0.427rem 1.22rem;
      padding: 0.61rem 0.793rem;
    }

    .cap-lines dd {
      font-size: 0.915rem;
    }

    .cap-contract-meta,
    .cap-schedule-chip {
      font-size: 0.762rem;
    }

    .cap-contract-row {
      padding: 0.61rem 0.793rem;
    }
  }

  .pick-summary {
    color: var(--hs-muted, #a8b0be);
    font-family: var(--hs-font-mono, 'Roboto Mono', ui-monospace, monospace);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }

  .pick-summary strong {
    color: #ffec9e;
    font-weight: 700;
  }

  .pick-cupboard-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(19.5rem, 100%), 1fr));
    gap: 0.65rem;
  }

  @media (min-width: 1024px) {
    .pick-summary {
      font-size: 0.8731rem;
    }
    .pick-cupboard-grid {
      gap: 0.793rem;
    }
  }
</style>
