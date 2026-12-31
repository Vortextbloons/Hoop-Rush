<script lang="ts">
  import { CAP_RUSH_SPIN_PURCHASES, type CapRushSpinPurchaseId } from '@hoop-rush/data-contracts';
  import { Check } from '@lucide/svelte';
  import PlayerPortrait from '#lib/components/basketball/PlayerPortrait.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import type { CapRushArt } from './cap-rush-art.ts';
  import {
    capRushSpinOutcomeRows,
    capRushSpinPurchaseLabel,
    initialsOf,
  } from './cap-rush-presentation.ts';
  import type {
    CapRushSpinClosedMessage,
    CapRushSpinPurchaseView,
    CapRushSpinTargetView,
  } from './cap-rush-spin-workspace.ts';

  let {
    targets,
    purchases,
    receiptsCount,
    budgetDollars,
    spendDollars,
    roomDollars,
    roomLabel,
    formatMoney,
    art = null,
    busy = false,
    decisionOpen,
    closedMessage,
    tileSize = 'md',
    targetGridClass = 'grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3',
    showSelectionCheck = false,
    spaced = true,
    onbuy,
  }: {
    targets: readonly CapRushSpinTargetView[];
    purchases: readonly CapRushSpinPurchaseView[];
    receiptsCount: number;
    budgetDollars: number;
    spendDollars: number;
    roomDollars: number;
    roomLabel: string;
    formatMoney: (dollars: number) => string;
    art?: CapRushArt | null;
    busy?: boolean;
    decisionOpen: boolean;
    closedMessage: CapRushSpinClosedMessage | null;
    tileSize?: 'sm' | 'md';
    targetGridClass?: string;
    showSelectionCheck?: boolean;
    spaced?: boolean;
    onbuy: (purchase: CapRushSpinPurchaseId, targetKey: string) => void;
  } = $props();

  let selectedKey = $state<string | null>(null);
  const availableTargets = $derived(targets.filter((target) => !target.mutated));
  const selectedTargetKey = $derived(
    availableTargets.find((target) => target.key === selectedKey)?.key ??
      availableTargets[0]?.key ??
      null,
  );
</script>

<StatGrid class={spaced ? 'mt-4' : undefined} columns={3} mobile={2}>
  <StatTile
    label="Mutation budget left"
    size={tileSize}
    surface="tile"
    note="Normal cap"
    tone={budgetDollars === 0 ? 'negative' : 'default'}
    value={formatMoney(budgetDollars)}
  />
  <StatTile
    label="Mutation spend"
    size={tileSize}
    surface="tile"
    note={`${receiptsCount} of 5 purchases`}
    tone={receiptsCount === 0 ? 'muted' : 'default'}
    value={formatMoney(spendDollars)}
  />
  <StatTile
    label={roomLabel}
    size={tileSize}
    surface="tile"
    note="Hard limit"
    tone={roomDollars < 0 ? 'negative' : 'default'}
    value={formatMoney(roomDollars)}
  />
</StatGrid>

{#if decisionOpen}
  <div class={spaced ? 'mt-5' : undefined}>
    <SectionHeading level={3} size="sm" title="Choose a player" align="center">
      {#snippet actions()}
        <span class="ui-micro">One purchase per player</span>
      {/snippet}
    </SectionHeading>
    <div class="mt-2.5 {targetGridClass}" role="group" aria-label="Spin target">
      {#each targets as target (target.key)}
        {@const mutated = target.mutated}
        {@const active = selectedTargetKey === target.key}
        {@const face =
          target.facePlayer !== null && art !== null ? art.faceFor(target.facePlayer) : null}
        <Button
          variant="surface"
          aria-pressed={active}
          class="flex min-h-14 min-w-0 items-center gap-2.5 rounded-xl border p-2 text-left text-foreground transition-colors {mutated
            ? 'border-line-soft bg-surface-1'
            : active
              ? 'border-primary bg-primary/10'
              : 'border-line-soft bg-card hover:border-line-strong'}"
          disabled={busy || mutated}
          onclick={() => (selectedKey = target.key)}
        >
          {#if face !== null && art !== null}
            <PlayerPortrait
              player={face}
              manifest={art.manifest}
              size="sm"
              fallbackInitials={initialsOf(target.name)}
            />
          {:else}
            <span
              class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
              aria-hidden="true"
            >
              {initialsOf(target.name)}
            </span>
          {/if}
          <span class="min-w-0 flex-1">
            <span class="flex min-w-0 items-center gap-1.5">
              {#if target.slotLabel !== null}
                <span class="shrink-0 font-mono text-[11px] font-bold text-primary">
                  {target.slotLabel}
                </span>
              {/if}
              <span class="truncate text-sm leading-tight font-bold">{target.name}</span>
            </span>
            <span class="ui-micro mt-0.5 block truncate">{target.detail}</span>
          </span>
          {#if mutated}
            <Badge tone="accent">Mutated</Badge>
          {:else if active && showSelectionCheck}
            <Check size={16} class="shrink-0 text-primary" aria-hidden="true" />
          {/if}
        </Button>
      {/each}
    </div>
  </div>

  <div class={spaced ? 'mt-5' : undefined} role="group" aria-label="Mutation purchase">
    <SectionHeading
      level={3}
      size="sm"
      title="Choose your spin"
      description="Tier odds are exact. The spin is charged when purchased."
    />
    <div class="mt-2.5 grid gap-2 sm:grid-cols-2">
      {#each purchases as option (option.purchase)}
        {@const purchase = CAP_RUSH_SPIN_PURCHASES[option.purchase]}
        <Panel as="article" padding="none" class="flex min-w-0 flex-col p-3 sm:p-4">
          <div class="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <h4 class="font-display text-lg leading-tight font-extrabold uppercase">
              {capRushSpinPurchaseLabel(option.purchase)}
            </h4>
            <p class="font-mono text-sm font-bold tabular-nums">
              {formatMoney(purchase.priceDollars)}
            </p>
          </div>
          <p class="mt-1 text-xs text-muted-foreground">
            {option.purchase === 'standard'
              ? 'One mutation, drawn at the odds below.'
              : 'One to three mutations, drawn as a bundle.'}
          </p>
          <dl class="mt-3 divide-y divide-line-soft border-t border-line-soft">
            {#each capRushSpinOutcomeRows(option.purchase, purchase.tierOdds) as row (row.tier)}
              <div class="flex items-baseline justify-between gap-2 py-1.5">
                <dt class="min-w-0 text-[11px] leading-snug">{row.label}</dt>
                <dd class="shrink-0 font-mono text-xs font-bold tabular-nums">
                  {Math.round(row.odds * 100)}%
                </dd>
              </div>
            {/each}
          </dl>
          {#if busy}
            <p
              class="mt-2.5 text-[11px] leading-snug font-semibold text-muted-foreground"
              role="status"
            >
              Please wait — finishing the last move before another purchase.
            </p>
          {:else if selectedTargetKey === null}
            <p class="mt-2.5 text-[11px] leading-snug font-semibold text-negative" role="status">
              Choose a player to mutate first.
            </p>
          {:else if !option.eligible}
            <p class="mt-2.5 text-[11px] leading-snug font-semibold text-negative" role="status">
              Can't buy: only {formatMoney(budgetDollars)} of mutation budget left for a
              {formatMoney(purchase.priceDollars)} spin.
            </p>
          {/if}
          <div class="mt-auto pt-3">
            <Button
              class="w-full"
              tone="primary"
              disabled={busy || selectedTargetKey === null || !option.eligible}
              onclick={() => {
                if (selectedTargetKey !== null) onbuy(option.purchase, selectedTargetKey);
              }}
            >
              Buy {capRushSpinPurchaseLabel(option.purchase)}
            </Button>
          </div>
        </Panel>
      {/each}
    </div>
  </div>
{:else if closedMessage !== null}
  <div class="{spaced ? 'mt-4 ' : ''}rounded-xl border border-line-soft bg-surface-1 p-3">
    <p class="text-sm font-semibold">{closedMessage.title}</p>
    <p class="mt-1 text-xs leading-relaxed text-muted-foreground">{closedMessage.body}</p>
  </div>
{/if}
