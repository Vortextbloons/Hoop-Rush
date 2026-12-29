<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ChevronDown } from '@lucide/svelte';
  import HavocMutationList from '#lib/features/havoc/HavocMutationList.svelte';
  import HavocTierBadge from '#lib/features/havoc/HavocTierBadge.svelte';
  import PlayerFace from '#lib/components/PlayerFace.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import type { CapRushArt } from './cap-rush-art.ts';
  import { capRushSpinPurchaseLabel, initialsOf } from './cap-rush-presentation.ts';
  import type { CapRushSpinReceiptView } from './cap-rush-spin-workspace.ts';

  let {
    receipts,
    spendDollars,
    formatMoney,
    art = null,
    previousGridClass = 'sm:grid-cols-2 xl:grid-cols-3',
    receiptEffects = null,
  }: {
    /** Chronological receipt order; the newest renders as the latest purchase. */
    receipts: readonly CapRushSpinReceiptView[];
    spendDollars: number;
    formatMoney: (dollars: number) => string;
    art?: CapRushArt | null;
    previousGridClass?: string;
    /** Extra receipt detail (for example rating changes) rendered under the mutation list. */
    receiptEffects?: Snippet<[receipt: CapRushSpinReceiptView]> | null;
  } = $props();

  const latestReceipt = $derived(
    receipts.length === 0 ? null : (receipts[receipts.length - 1] ?? null),
  );
  const previousReceipts = $derived(receipts.slice(0, -1).reverse());
</script>

<SectionHeading level={3} size="sm" title="Mutation results" align="center">
  {#snippet actions()}
    <span class="ui-micro"
      >{receipts.length} of 5 purchases &middot; {formatMoney(spendDollars)}</span
    >
  {/snippet}
</SectionHeading>

{#if latestReceipt !== null}
  {@const face =
    latestReceipt.facePlayer !== null && art !== null
      ? art.faceFor(latestReceipt.facePlayer)
      : null}
  {#key latestReceipt.key}
    <Panel
      as="article"
      padding="none"
      class="latest-receipt mt-2.5 flex min-w-0 items-start gap-2.5 p-3 sm:gap-3 sm:p-4"
      role="status"
    >
      {#if face !== null && art !== null}
        <PlayerFace
          player={face}
          manifest={art.manifest}
          size="sm"
          fallbackInitials={initialsOf(latestReceipt.name)}
        />
      {:else}
        <span
          class="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-xs font-extrabold text-muted-foreground"
          aria-hidden="true">{initialsOf(latestReceipt.name)}</span
        >
      {/if}
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="ui-label">Latest purchase</span>
          <HavocTierBadge tier={latestReceipt.tier} size="sm" />
        </div>
        <p class="mt-1 min-w-0 text-sm font-bold">
          <span class="font-mono text-[10px] text-primary">{latestReceipt.slot}</span>
          <span class="break-words">{latestReceipt.name}</span>
        </p>
        <p class="ui-micro mt-0.5">
          {capRushSpinPurchaseLabel(latestReceipt.purchase)} &middot;
          {formatMoney(latestReceipt.priceDollars)}
        </p>
        <div class="mt-2">
          <HavocMutationList mutations={latestReceipt.mutations} readable />
          {#if receiptEffects !== null}{@render receiptEffects(latestReceipt)}{/if}
        </div>
      </div>
    </Panel>
  {/key}
{/if}

{#if previousReceipts.length > 0}
  <ul class="mt-2 grid gap-2 {previousGridClass}">
    {#each previousReceipts as receipt (receipt.key)}
      {@const face =
        receipt.facePlayer !== null && art !== null ? art.faceFor(receipt.facePlayer) : null}
      <li class="min-w-0">
        <details class="ui-panel group min-w-0" data-padding="none">
          <summary
            class="flex min-h-11 cursor-pointer list-none items-center gap-2 p-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {#if face !== null && art !== null}
              <PlayerFace
                player={face}
                manifest={art.manifest}
                size="sm"
                fallbackInitials={initialsOf(receipt.name)}
              />
            {:else}
              <span
                class="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-surface-3 font-display text-[10px] font-extrabold text-muted-foreground"
                aria-hidden="true">{initialsOf(receipt.name)}</span
              >
            {/if}
            <span class="min-w-0 flex-1">
              <span class="flex min-w-0 items-center gap-1.5">
                <span class="shrink-0 font-mono text-[10px] font-bold text-primary"
                  >{receipt.slot}</span
                >
                <span class="truncate text-xs font-bold">{receipt.name}</span>
              </span>
              <span class="ui-micro mt-0.5 block truncate"
                >{capRushSpinPurchaseLabel(receipt.purchase)} &middot;
                {formatMoney(receipt.priceDollars)}</span
              >
              <span class="mt-0.5 block truncate text-[10px] text-primary"
                >{receipt.mutationNames}</span
              >
            </span>
            <HavocTierBadge tier={receipt.tier} size="sm" />
            <ChevronDown
              size={14}
              class="receipt-chevron shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </summary>
          <div class="border-t border-line-soft p-2.5">
            <HavocMutationList mutations={receipt.mutations} readable />
            {#if receiptEffects !== null}{@render receiptEffects(receipt)}{/if}
          </div>
        </details>
      </li>
    {/each}
  </ul>
{/if}

<style>
  :global(.latest-receipt) {
    animation: receipt-in 500ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }
  @keyframes receipt-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }
  :global(.receipt-chevron) {
    transition: transform 150ms ease;
  }
  details[open] :global(.receipt-chevron) {
    transform: rotate(180deg);
  }
  @media (prefers-reduced-motion: reduce) {
    :global(.latest-receipt) {
      animation: none;
    }
    :global(.receipt-chevron) {
      transition: none;
    }
  }
</style>
