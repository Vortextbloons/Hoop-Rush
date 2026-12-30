<script lang="ts">
  import type {
    CapRushMultiplayerSeatId,
    CapRushMultiplayerState,
  } from '@hoop-rush/data-contracts';
  import {
    CAP_RUSH_CAP_LINE_DOLLARS,
    CAP_RUSH_FIRST_APRON_DOLLARS,
    CAP_RUSH_MULTIPLAYER_HARD_LIMIT_DOLLARS,
  } from '@hoop-rush/data-contracts';
  import type { CapRushArt } from '../cap-rush/cap-rush-art.js';
  import CapBar from '#lib/components/CapBar.svelte';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import CapRushMultiplayerRoster from './CapRushMultiplayerRoster.svelte';
  import { exactMoney, money, seatPayrollSummary } from './cap-rush-multiplayer-presentation.js';
  import Panel from '#lib/components/ui/Panel.svelte';

  let {
    state,
    seat,
    localSeat,
    art = null,
    highlightPlayerId = null,
  }: {
    state: CapRushMultiplayerState;
    seat: CapRushMultiplayerSeatId;
    localSeat: CapRushMultiplayerSeatId;
    art?: CapRushArt | null;
    highlightPlayerId?: string | null;
  } = $props();

  const summary = $derived(seatPayrollSummary(state, seat));
</script>

<Panel as="section" padding="none" class="flex min-w-0 flex-col gap-3 p-4 sm:p-5">
  <header class="flex items-start justify-between gap-3">
    <div class="min-w-0">
      <p class="font-mono text-[11px] tracking-[0.14em] text-muted-foreground uppercase">
        Signed payroll
      </p>
      <p class="font-display text-3xl font-extrabold tracking-tight tabular-nums">
        {money(summary.signedPayrollDollars)}
      </p>
    </div>
    <CapStatusBadge status={summary.status} class="shrink-0 px-2 py-1 text-[11px]" />
  </header>

  <div class="flex flex-col gap-1">
    <CapBar
      payrollDollars={summary.payrollDollars}
      hardLimitDollars={CAP_RUSH_MULTIPLAYER_HARD_LIMIT_DOLLARS}
      capLineDollars={CAP_RUSH_CAP_LINE_DOLLARS}
      firstApronDollars={CAP_RUSH_FIRST_APRON_DOLLARS}
      ariaLabel="Total payroll commitments"
      valueText={`${money(summary.payrollDollars)} committed of ${money(CAP_RUSH_MULTIPLAYER_HARD_LIMIT_DOLLARS)} limit`}
      size="lg"
    />
    <p class="flex justify-between gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
      <span>Cap {money(CAP_RUSH_CAP_LINE_DOLLARS)}</span>
      <span>Limit {money(CAP_RUSH_MULTIPLAYER_HARD_LIMIT_DOLLARS)}</span>
    </p>
  </div>

  {#if summary.bindingBidDollars !== null}
    <div class="rounded-lg border border-accent/40 bg-accent/10 px-3 py-2">
      <p class="font-mono text-[11px] font-bold tracking-[0.12em] text-accent uppercase">
        Highest winning offer · not signed yet
      </p>
      <p class="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
        <span class="min-w-0 truncate font-semibold">
          {summary.bindingPlayerName ?? 'Winning bid'}
        </span>
        <span class="shrink-0 font-mono font-semibold tabular-nums">
          {exactMoney(summary.bindingBidDollars)}
        </span>
      </p>
    </div>
  {/if}

  <dl class="flex flex-col gap-1 rounded-lg bg-surface-1 px-3 py-2 font-mono text-[11px]">
    <div class="flex items-baseline justify-between gap-2">
      <dt class="text-muted-foreground">Total commitments</dt>
      <dd class="font-semibold tabular-nums">{money(summary.payrollDollars)}</dd>
    </div>
    <div class="flex items-baseline justify-between gap-2">
      <dt class="text-muted-foreground">Remaining to limit</dt>
      <dd class="font-semibold tabular-nums">{money(summary.headroomDollars)}</dd>
    </div>
  </dl>

  <CapRushMultiplayerRoster {state} {seat} {localSeat} {art} {highlightPlayerId} />
</Panel>
