<script lang="ts">
  import { appearanceWithTeamJersey } from './universe-presentation.js';
  import type { FranchiseId, UniverseState } from '@hoop-rush/data-contracts';
  import { universeContractLedger } from '@hoop-rush/engine';
  import { AlertTriangle, Lock } from '@lucide/svelte';
  import { OFFSEASON_HARD_CAP_LABELS } from '@hoop-rush/engine';
  import CapBar from '#lib/components/CapBar.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import FranchiseUniverseDraftPickCard from './FranchiseUniverseDraftPickCard.svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import { formatMillions } from '#lib/format.js';
  import { formatPositions } from '#lib/player-positions.js';
  import { trackedUserPicks, tradeRetrospectivesFor } from './universe-trade-retrospectives.ts';
  import { useUniverseController } from './universe-context.js';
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
  } from './universe-presentation.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const team = $derived(userTeamOf(run));
  const scenarioId = $derived(run.header.scenarioId);
  const teamById = $derived(new Map(run.teams.map((entry) => [entry.teamId, entry])));
  const deadline = $derived(deadlineStatusOf(run));
  const tradeLockReason = $derived(
    deadline.open ? null : run.phase === 'regular-season' ? 'Trade deadline passed' : 'Trades locked during this phase',
  );
  const userAssets = $derived(
    run.draftAssets.filter((asset) => asset.ownerTeamId === run.userTeamId).sort((a, b) => a.draftYear - b.draftYear || a.round - b.round),
  );
  const assetsByYear = $derived.by(() => {
    const groups = new Map<number, (typeof userAssets)[number][]>();
    for (const asset of userAssets) {
      const group = groups.get(asset.draftYear) ?? [];
      group.push(asset);
      groups.set(asset.draftYear, group);
    }
    return [...groups.entries()].sort((left, right) => left[0] - right[0]).map(([year, assets]) => ({ year, assets }));
  });
  const firstRoundCount = $derived(userAssets.filter((asset) => asset.round === 1).length);
  const swapCount = $derived(userAssets.filter((asset) => asset.kind === 'swap').length);
  const protectedCount = $derived(userAssets.filter((asset) => asset.protection !== 'unprotected').length);
  const roster = $derived(userRosterOf(run));
  const capPresentation = $derived(capPresentationForState(run, controller.capSummary));
  const frozenAssetIds = $derived(frozenAssetIdsOf(run));
  const cap = $derived(capPresentation.summary);
  const payrollSim = $derived(capPresentation.payrollDollars);
  const expiringCount = $derived(cap?.expiringPlayerIds.length ?? roster.filter((player) => player.contract.yearsRemaining === 1).length);
  const capSeasonYear = $derived(capPresentation.lines.seasonYear);
  const deadMoneySim = $derived(capPresentation.deadMoneyDollars);
  const rosterSalariesSim = $derived(Math.max(0, payrollSim - deadMoneySim));
  const overCapSim = $derived(Math.max(0, payrollSim - capPresentation.lines.capLineDollars));
  const firstApronRoomSim = $derived(Math.max(0, capPresentation.lines.firstApronDollars - payrollSim));
  const luxuryTaxSim = $derived(cap?.luxuryTaxDollars ?? null);
  const payrollDisplay = $derived(displayDollarsOf(payrollSim, scenarioId));
  const contractLedger = $derived.by(() => universeContractLedger(run, cap));
  let contractSort = $state<'salary' | 'expiry'>('salary');
  const displayLedger = $derived.by(() =>
    contractSort === 'expiry'
      ? [...contractLedger].sort((a, b) => a.yearsRemaining - b.yearsRemaining || b.salaryDollars - a.salaryDollars)
      : contractLedger,
  );
  let expiringOnly = $state(false);
  const visibleLedger = $derived(expiringOnly ? displayLedger.filter((row) => row.yearsRemaining === 1) : displayLedger);
  // Salary-by-season timeline columns (index-aligned two-digit years) and
  // per-year totals for the rows currently shown.
  const timelineYears = $derived.by(() => {
    const years: string[] = [];
    for (const row of contractLedger) {
      row.schedule.forEach((year, index) => {
        years[index] ??= year.label;
      });
    }
    return years;
  });
  const timelineTotals = $derived.by(() =>
    timelineYears.map((_, index) => visibleLedger.reduce((sum, row) => sum + (row.schedule[index]?.dollars ?? 0), 0)),
  );
  // Next-season payroll from the ledger schedules (second yearly chip).
  const nextSeasonPayrollSim = $derived(contractLedger.reduce((sum, row) => sum + (row.schedule[1]?.dollars ?? 0), 0));
  const topExpiringRow = $derived(
    contractLedger.filter((row) => row.yearsRemaining === 1).sort((a, b) => b.salaryDollars - a.salaryDollars)[0] ?? null,
  );
  function shopTopExpiring(): void {
    if (topExpiringRow === null || !deadline.open || controller.busy) return;
    controller.openShopTarget({ kind: 'player', playerId: topExpiringRow.player.playerId });
  }

  function moneyOf(simulationDollars: number | null | undefined): string {
    return simulationDollars === null || simulationDollars === undefined ? '\u2014' : formatMoneyForScenario(simulationDollars, scenarioId);
  }

  function originTeamOf(asset: (typeof userAssets)[number]) {
    const clubId = asset.kind === 'swap' ? asset.counterpartyTeamId : asset.originalTeamId;
    return teamById.get(clubId) ?? null;
  }

  function abbrOf(id: string): string {
    return teamById.get(id as FranchiseId)?.abbreviation ?? id.toUpperCase();
  }

  // Deal receipts: how your past trades look now, and where your tracked
  // first-rounders are headed. Lives with assets, not under League tabs.
  const retrospectives = $derived(tradeRetrospectivesFor(run));
  const trackedPicks = $derived(trackedUserPicks(run));
</script>

<div class="grid min-w-0 gap-4">
  <Panel as="section" padding="md" class="hs-glass hs-glass-rim hs-assets-panel grid min-w-0 gap-4">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 class="m-0 font-display text-2xl leading-none font-extrabold uppercase">Cap &amp; assets</h2>
        <p class="m-0 mt-1 font-mono hs-type-label text-[var(--hs-muted)]">
          {team.abbreviation} cap sheet · {capSeasonYear} · {displayDollarYearLabelForRun(run)}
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
        <p class="hs-mono-num m-0 hs-type-label text-[var(--hs-muted)]">
          Roster salaries {moneyOf(rosterSalariesSim)}{#if deadMoneySim > 0}
            · incl. {moneyOf(deadMoneySim)} dead money{/if}
        </p>
      </div>
      <div class="text-right">
        <span class="hs-label">{overCapSim > 0 ? 'Over cap' : 'Cap room'}</span>
        <p class="hs-mono-num m-0 text-lg font-bold" style:color={overCapSim > 0 ? 'var(--hs-bad)' : undefined}>
          {overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
        </p>
        <p class="hs-mono-num m-0 hs-type-label text-[var(--hs-muted)]">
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
    <StatGrid columns={5} mobile={2} gap="sm" aria-label="Cap lines">
      <StatTile label="Cap" value={moneyOf(capPresentation.lines.capLineDollars)} size="sm" />
      <StatTile label="Tax" value={moneyOf(capPresentation.lines.taxLineDollars)} size="sm" />
      <StatTile label="1st apron" value={moneyOf(capPresentation.lines.firstApronDollars)} size="sm" />
      <StatTile label="2nd apron" value={moneyOf(capPresentation.lines.secondApronDollars)} size="sm" />
      <StatTile label="Max · 35%" value={moneyOf(cap?.maxSalaryDollars)} size="sm" />
    </StatGrid>

    <StatGrid columns={5} mobile={2}>
      <StatTile
        label={overCapSim > 0 ? 'Over cap' : 'Cap room'}
        size="sm"
        tone={overCapSim > 0 ? 'negative' : 'primary'}
        value={overCapSim > 0 ? moneyOf(overCapSim) : moneyOf(cap?.capSpaceDollars)}
        note={`Cap ${moneyOf(capPresentation.lines.capLineDollars)}`}
      />
      <StatTile
        label="Luxury tax bill"
        size="sm"
        tone={(luxuryTaxSim ?? 0) > 0 ? 'negative' : 'default'}
        value={luxuryTaxSim === null ? '—' : luxuryTaxSim > 0 ? moneyOf(luxuryTaxSim) : 'None'}
        note={`Tax line ${moneyOf(capPresentation.lines.taxLineDollars)}`}
      />
      <StatTile
        label="Dead money"
        size="sm"
        tone={deadMoneySim > 0 ? 'accent' : 'default'}
        value={deadMoneySim > 0 ? moneyOf(deadMoneySim) : '$0'}
        note={`Due in ${capSeasonYear}`}
      />
      <StatTile
        label="Room to 1st apron"
        size="sm"
        tone={firstApronRoomSim === 0 ? 'negative' : 'default'}
        value={firstApronRoomSim > 0 ? moneyOf(firstApronRoomSim) : 'Over'}
        note={`1st apron ${moneyOf(capPresentation.lines.firstApronDollars)}`}
      />
      <StatTile
        label="Next-season payroll"
        size="sm"
        value={moneyOf(nextSeasonPayrollSim)}
        note={`Before ${expiringCount} expiring deal${expiringCount === 1 ? '' : 's'} move`}
      />
    </StatGrid>

    {#if (cap?.hardCappedAt !== undefined && cap.hardCappedAt !== 'none') || (cap?.apronPickPenaltyYear !== undefined && cap.apronPickPenaltyYear !== null)}
      <div class="cap-apron-note" data-hard-cap={cap?.hardCappedAt ?? 'none'} role="note">
        <AlertTriangle size={15} class="mt-0.5 shrink-0" aria-hidden="true" />
        <div class="min-w-0">
          <strong>
            {cap?.hardCappedAt !== undefined ? OFFSEASON_HARD_CAP_LABELS[cap.hardCappedAt] : 'Apron penalties apply'}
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
      <p class="hs-mono-num m-0 hs-type-label text-[var(--hs-muted)]">
        {cap.apronPenaltyNote}
      </p>
    {/if}
  </Panel>

  <div class="assets-two-col">
    <section class="hs-assets-panel assets-side" aria-label="Contract commitments">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="hs-kicker">Contract commitments</p>
        <span class="font-mono text-xs text-[var(--hs-muted)]">
          {roster.length} players · {expiringCount} expiring
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Contract sort"
          value={contractSort}
          onchange={(next) => (contractSort = next)}
          options={[
            { value: 'salary' as const, label: 'Salary' },
            { value: 'expiry' as const, label: 'Expiry' },
          ]}
        />
        <Button
          variant="chip"
          data-active={expiringOnly ? 'true' : undefined}
          aria-pressed={expiringOnly}
          onclick={() => (expiringOnly = !expiringOnly)}
        >
          Expiring only
        </Button>
        {#if topExpiringRow !== null}
          <Button
            size="sm"
            tone="secondary"
            disabled={!deadline.open || controller.busy}
            title={deadline.open
              ? `Shop ${topExpiringRow.player.displayName} in the Trade Room`
              : (tradeLockReason ?? 'Shopping unavailable')}
            onclick={shopTopExpiring}
          >
            Shop expiring: {topExpiringRow.player.displayName.split(' ').at(-1)}
          </Button>
        {/if}
      </div>
      <div class="hs-payroll-timeline-wrap">
        <table class="hs-payroll-timeline" aria-label="Scheduled salaries by season">
          <thead>
            <tr>
              <th scope="col" class="hs-tl-id">Player</th>
              {#each timelineYears as year (year)}
                <th scope="col">{year}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each visibleLedger as row (row.player.playerId)}
              <tr>
                <th scope="row" class="hs-tl-id">
                  <span class="hs-tl-player">
                    <span class="hs-tl-portrait">
                      <PlayerPortrait
                        playerId={row.player.playerId}
                        displayName={row.player.displayName}
                        appearance={appearanceWithTeamJersey(row.player)}
                        variant="circle"
                      />
                    </span>
                    <span class="hs-tl-name">
                      <strong>{row.player.displayName}</strong>
                      {#if row.optionType !== 'none'}
                        <small>{optionTypeLabel(row.optionType)}</small>
                      {/if}
                    </span>
                  </span>
                </th>
                {#each timelineYears as _year, index (index)}
                  {@const cell = row.schedule[index]}
                  <td data-final={cell !== undefined && index === row.schedule.length - 1 ? 'true' : undefined}>
                    {cell !== undefined ? moneyOf(cell.dollars) : '—'}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" class="hs-tl-id">Total</th>
              {#each timelineTotals as total, index (index)}
                <td>{moneyOf(total)}</td>
              {/each}
            </tr>
          </tfoot>
        </table>
        <p class="hs-tl-note m-0">
          Scheduled salaries from current contracts, including recorded raises and options. Future moves will change these numbers.
        </p>
      </div>

      {#if visibleLedger.length === 0}
        <p class="m-0 text-sm text-[var(--hs-muted)]">No expiring contracts on the roster.</p>
      {/if}
      <ul class="cap-contract-list m-0 grid list-none p-0">
        {#each visibleLedger as row (row.player.playerId)}
          <li class="cap-contract-row">
            <div class="cap-contract-top">
              <span class="h-11 w-11 shrink-0 overflow-hidden rounded-full border border-[var(--hs-line)] bg-[var(--hs-surface-2)]">
                <PlayerPortrait
                  playerId={row.player.playerId}
                  displayName={row.player.displayName}
                  appearance={appearanceWithTeamJersey(row.player)}
                  variant="circle"
                />
              </span>
              <div class="min-w-0">
                <strong class="cap-contract-name text-[var(--hs-ink)] font-display font-extrabold uppercase truncate">
                  {row.player.displayName}
                </strong>
                <span class="cap-contract-meta text-[var(--hs-muted)] hs-type-ui tabular-nums">
                  {formatPositions(row.player.positions.playable)} · Age {row.player.age}{#if row.optionType !== 'none'}
                    · {optionTypeLabel(row.optionType)}{/if}{#if row.birdRights}
                    · Bird rights{/if}{#if row.rookieScale}
                    · Rookie scale{/if}{#if row.contractType !== null}
                    · {contractTypeLabel(row.contractType)}{/if}
                </span>
              </div>
              <span class="cap-contract-years">
                <Badge tone={row.yearsRemaining === 1 ? 'accent' : 'neutral'}>
                  {row.yearsRemaining}y
                </Badge>
              </span>
            </div>
            <span class="cap-schedule" aria-label={`Salary schedule for ${row.player.displayName}`}>
              {#each row.schedule as year (year.label)}
                <span
                  class="cap-schedule-chip inline-flex items-baseline rounded-full text-[var(--hs-muted)] hs-type-label font-semibold tabular-nums whitespace-nowrap"
                  data-current={year.label === String(capSeasonYear % 100).padStart(2, '0') ? 'true' : undefined}
                >
                  <span class="cap-schedule-year text-[var(--hs-dim)] font-bold">{year.label}</span>
                  {moneyOf(year.dollars)}
                </span>
              {/each}
              {#if row.raisePercent !== null && row.raisePercent > 0}
                <span
                  class="cap-schedule-chip inline-flex items-baseline rounded-full text-[var(--hs-muted)] hs-type-label font-semibold tabular-nums whitespace-nowrap"
                  data-raise="true"
                >
                  +{row.raisePercent}%/yr raises
                </span>
              {/if}
            </span>
            <div class="cap-contract-foot">
              <span class="cap-contract-foot-left">
                {#if row.noTradeClause}
                  <Badge tone="accent">No-trade clause</Badge>
                {/if}
                {#if row.maxTierLabel !== null}
                  <span
                    class="cap-max-tier text-[var(--hs-muted)] hs-type-label font-semibold tabular-nums whitespace-nowrap"
                    title={row.maxSalaryDollars !== null
                      ? `Max ${moneyOf(row.maxSalaryDollars)} · ${row.maxTierLabel}${row.yearsOfService !== null ? ` · ${row.yearsOfService} yrs service` : ''}`
                      : row.maxTierLabel}
                  >
                    Max {row.maxSalaryDollars !== null ? moneyOf(row.maxSalaryDollars) : ''} · {row.maxTierLabel}
                  </span>
                {/if}
              </span>
              <strong
                class="cap-contract-salary text-[var(--hs-ink)] font-display font-extrabold leading-none tabular-nums whitespace-nowrap"
              >
                {moneyOf(row.salaryDollars)}
              </strong>
            </div>
          </li>
        {/each}
      </ul>
    </section>

    <section class="hs-assets-panel assets-side assets-side-picks" aria-label="Draft picks">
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
        <span class="font-mono text-xs text-[var(--hs-muted)]">
          Cap {formatMillions(capPresentation.lines.capLineDisplay)}
        </span>
      </div>
      {#if tradeLockReason !== null}
        <p class="m-0 flex items-center gap-1.5 font-mono hs-type-label text-[var(--hs-muted)]">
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
            <Button tone="secondary" class="hs-assets-trade-btn" onclick={() => controller.setFrontOfficeSection('trade')}>
              Open Trade Room
            </Button>
          {/snippet}
        </EmptyState>
      {:else}
        {#each assetsByYear as group (group.year)}
          <div class="grid gap-2 min-w-0">
            <div class="pick-year-head">
              <strong class="pick-year-title font-display font-extrabold leading-none tabular-nums">{group.year}</strong>
              <span class="text-[var(--hs-muted)] font-mono hs-type-label tabular-nums">
                {group.assets.length} pick{group.assets.length === 1 ? '' : 's'} ·
                {group.assets.filter((asset) => asset.round === 1).length} first-round
              </span>
            </div>
            <ul class="pick-cupboard-grid m-0 list-none p-0">
              {#each group.assets as asset (asset.pickId)}
                <li class="min-w-0">
                  <FranchiseUniverseDraftPickCard
                    {asset}
                    originTeam={originTeamOf(asset)}
                    seasonKey={run.seasonKey}
                    {abbrOf}
                    canShop={deadline.open}
                    frozen={frozenAssetIds.has(asset.pickId)}
                    shopLockReason={tradeLockReason}
                    busy={controller.busy}
                    onShop={() => controller.openShopTarget({ kind: 'draft-asset', assetId: asset.pickId })}
                  />
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      {/if}
    </section>
  </div>

  {#if retrospectives.length > 0 || trackedPicks.length > 0}
    <Panel as="section" padding="md" class="hs-glass hs-assets-panel grid gap-3" aria-label="Trade retrospectives and pick tracker">
      <h3 class="m-0 font-display text-lg font-extrabold uppercase">Deal receipts</h3>
      {#each retrospectives as deal (deal.transactionId)}
        <div class="grid gap-1">
          <p class="m-0 text-sm text-[var(--hs-ink)]">{deal.summary}</p>
          <p class="m-0 text-xs text-[var(--hs-muted)]">{deal.verdict}</p>
          {#each deal.lines as line (`${line.playerName}-${line.fromTeamName}`)}
            <p class="m-0 text-xs text-[var(--hs-muted)]">
              {line.playerName}: {line.fromTeamName} → {line.nowTeamName ?? 'unsigned'}
              {#if line.overall !== null}
                · {line.overall} OVR{/if}
              {#if line.seasonLine !== null}
                · {line.seasonLine}{/if}
            </p>
          {/each}
        </div>
      {/each}
      {#if trackedPicks.length > 0}
        <div class="grid gap-1.5">
          <p class="hs-label m-0 text-[var(--hs-rim-text)]">Your first-rounders, league-wide</p>
          {#each trackedPicks as pick (pick.pickId)}
            <div class="flex flex-wrap items-baseline gap-2">
              <Badge tone={pick.tone === 'positive' ? 'positive' : pick.tone === 'negative' ? 'negative' : 'neutral'}>
                {pick.label}
              </Badge>
              <span class="text-xs text-[var(--hs-muted)]">{pick.detail}</span>
            </div>
          {/each}
        </div>
      {/if}
    </Panel>
  {/if}
</div>

<style>
  /* Cap-line facts are shared StatGrid/StatTile (see markup). */

  .cap-apron-note {
    display: flex;
    gap: 0.5rem;
    padding: 0.2rem 0.1rem 0.2rem 0.65rem;
    border-left: 3px solid var(--hs-warn);
    color: var(--hs-warn);
    font-size: 0.74rem;
    line-height: 1.35;
  }

  .cap-apron-note[data-hard-cap='second-apron'] {
    border-color: rgb(239 77 77 / 0.5);
    border-left-color: var(--hs-bad);
    background: color-mix(in oklab, var(--hs-bad) 10%, transparent);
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

  /* Contracts as filled cards in a responsive grid — identity and salary
     schedule on top, max-tier and headline salary in a hairline foot —
     instead of full-width rows stranding a void in the middle. */
  .cap-contract-list {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
    gap: 0.7rem;
  }
  .hs-payroll-timeline-wrap {
    display: none;
    min-width: 0;
    overflow-x: auto;
  }
  @media (min-width: 900px) {
    .hs-payroll-timeline-wrap {
      display: block;
    }
  }
  .hs-payroll-timeline {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .hs-payroll-timeline th,
  .hs-payroll-timeline td {
    padding: 0.42rem 0.6rem;
    border-bottom: 1px solid var(--hs-line-soft);
    text-align: right;
    color: var(--hs-muted);
  }
  .hs-payroll-timeline thead th {
    font-family: var(--hs-font-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.06em;
    color: var(--hs-dim);
  }
  .hs-payroll-timeline td[data-final='true'] {
    color: var(--hs-warn-ink);
    font-weight: 700;
  }
  .hs-payroll-timeline .hs-tl-id {
    position: sticky;
    left: 0;
    z-index: 1;
    text-align: left;
    background: #10141b;
    box-shadow: 1px 0 0 var(--hs-line-soft);
  }
  .hs-tl-player {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .hs-tl-portrait {
    display: block;
    flex: none;
    width: 1.9rem;
    height: 1.9rem;
    overflow: hidden;
    border-radius: 999px;
    background: var(--hs-surface-2);
  }
  .hs-tl-name {
    display: grid;
    gap: 0.05rem;
    min-width: 0;
  }
  .hs-tl-name strong {
    overflow: hidden;
    font-family: var(--hs-font-display);
    font-size: 0.92rem;
    font-weight: 800;
    text-transform: uppercase;
    text-overflow: ellipsis;
    color: var(--hs-ink);
  }
  .hs-tl-name small {
    font-family: var(--hs-font-mono);
    font-size: 0.65rem;
    color: var(--hs-rim-text);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .hs-payroll-timeline tfoot th,
  .hs-payroll-timeline tfoot td {
    border-top: 1px solid var(--hs-line-strong);
    border-bottom: 0;
    font-weight: 800;
    color: var(--hs-ink);
  }
  .hs-tl-note {
    padding-top: 0.45rem;
    font-size: 0.75rem;
    line-height: 1.45;
    color: var(--hs-dim);
  }
  .cap-contract-row {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    min-width: 0;
    padding: 0.85rem 0.95rem;
    border: 1px solid var(--hs-line);
    border-radius: var(--hs-radius-lg);
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 12%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 14px 30px -24px rgb(0 0 0 / 0.94);
  }
  .cap-contract-top {
    display: flex;
    align-items: center;
    gap: 0.65rem;
    min-width: 0;
  }
  .cap-contract-name {
    display: block;
    font-size: 1.15rem;
    line-height: 1.05;
    letter-spacing: 0.01em;
  }
  .cap-contract-years {
    flex: none;
    margin-left: auto;
  }
  .cap-contract-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.45rem 0.75rem;
    margin-top: auto;
    padding-top: 0.6rem;
    border-top: 1px solid var(--hs-line-soft);
  }
  .cap-contract-foot-left {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.45rem;
    min-width: 0;
  }
  .cap-contract-salary {
    font-size: 1.35rem;
  }

  .cap-contract-meta {
    display: block;
    font-family: var(--hs-font-body);
    line-height: 1.35;
  }

  .cap-schedule {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }

  .cap-schedule-chip {
    gap: 0.28rem;
    padding: 0.14rem 0.2rem;
    font-family: var(--hs-font-body);
  }

  .cap-schedule-chip[data-current='true'] {
    font-weight: 800;
    color: var(--hs-ink);
  }

  .cap-schedule-chip[data-raise='true'] {
    color: var(--hs-rim-text);
  }

  .cap-schedule-year {
    font-size: 0.5625rem;
    letter-spacing: 0.04em;
  }

  .cap-max-tier {
    font-family: var(--hs-font-body);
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
      font-size: 0.85rem;
    }
  }

  /* Same rim-lit card surface as the showcase/team-option cards. */
  :global(.hs-assets-panel) {
    border: 1px solid var(--hs-line);
    border-radius: 0.56rem;
    background:
      radial-gradient(72% 72% at 100% 0%, color-mix(in oklab, var(--hs-rim) 14%, transparent) 0%, transparent 64%),
      linear-gradient(168deg, #151a23 0%, #0b0e14 100%);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.055),
      0 18px 38px -30px rgb(0 0 0 / 0.94);
  }
  :global(.hs-assets-trade-btn) {
    min-height: 2.6rem;
    padding-inline: 1.1rem;
    font-weight: 700;
  }

  /* Two-sided assets room: contracts on one side, picks on the other, so
     both are visible at once. The picks side sticks while the contract
     list scrolls. */
  .assets-two-col {
    display: grid;
    gap: 1rem;
    min-width: 0;
  }
  .assets-side {
    display: grid;
    align-content: start;
    gap: 0.85rem;
    min-width: 0;
    padding: 1rem 1.1rem;
  }
  @media (min-width: 1024px) {
    .assets-two-col {
      grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
      align-items: start;
    }
    .assets-side-picks {
      position: sticky;
      top: 1rem;
    }
  }
  .pick-year-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.35rem 0.6rem;
    padding-top: 0.3rem;
  }
  .pick-year-title {
    color: var(--hs-gold-bright);
    font-size: 1.5rem;
  }

  .pick-summary {
    color: var(--hs-muted);
    font-family: var(--hs-font-mono, 'Roboto Mono', ui-monospace, monospace);
    font-size: 0.6875rem;
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
  }

  .pick-summary strong {
    color: var(--hs-gold-pale);
    font-weight: 700;
  }

  .pick-cupboard-grid {
    display: grid;
    /* auto-fit at a readable ticket minimum: multi-pick years pair up,
       a lone pick stretches the full column instead of stranding an
       empty track beside it. */
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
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
