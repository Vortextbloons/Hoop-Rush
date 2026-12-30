<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { Newspaper, RefreshCw } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import type { HotSeatController } from './hot-seat-controller.svelte.js';
  import {
    cleanWireText,
    moodDotColor,
    patienceBandLabel,
    patienceBandTone,
    wirePersonaMeta,
  } from './hot-seat-presentation.js';

  let {
    controller,
  }: {
    controller: HotSeatController;
  } = $props();

  type WireFilter = 'all' | 'wire' | 'ledger' | 'patience';
  let filter = $state<WireFilter>('all');

  const run = $derived(controller.run);
  const feed = $derived(controller.wireFeed);
  const loading = $derived(controller.queryLoading['wire'] === true);
  const error = $derived(controller.queryErrors['wire'] ?? null);
  const ledger = $derived(run === null ? [] : [...run.gmLedger].reverse());
  const patienceEvents = $derived(run === null ? [] : [...run.patienceEvents].reverse());
  const aiTrades = $derived(run === null ? [] : [...run.leagueTransactions].reverse());

  const totalCount = $derived(
    (feed?.posts.length ?? 0) + ledger.length + patienceEvents.length + aiTrades.length,
  );
</script>

<DialogShell
  open={controller.wireOpen}
  onOpenChange={(open) => controller.setWireOpen(open)}
  size="md"
  layout="sheet"
  grabHandle
  closeLabel="Close Wire drawer"
  contentClass="hs-theme hs-wire-drawer flex max-h-[88dvh] flex-col md:max-h-dvh"
  overlayClass="hs-dialog-overlay"
>
  {#snippet header()}
    <div class="flex items-center gap-2">
      <Newspaper size={18} class="text-[#78c0f0]" aria-hidden="true" />
      <Dialog.Title class="font-display text-2xl leading-none font-extrabold uppercase">
        Hoop Wire
      </Dialog.Title>
      {#if totalCount > 0}
        <Badge tone="neutral">{totalCount}</Badge>
      {/if}
    </div>
    <Dialog.Description class="mt-1 text-xs text-[var(--hs-muted)]">
      Social buzz, locker-room heat, and permanent GM receipts.
    </Dialog.Description>
  {/snippet}

  <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
    <SegmentedControl
      label="Filter Wire feed"
      value={filter}
      onchange={(next) => (filter = next)}
      options={[
        { value: 'all', label: 'All' },
        { value: 'wire', label: 'Wire' },
        { value: 'ledger', label: 'Ledger' },
        { value: 'patience', label: 'Heat' },
      ]}
    />
    <Button
      size="sm"
      tone="ghost"
      disabled={loading}
      onclick={() => void controller.ensureWire(true)}
    >
      <RefreshCw size={13} aria-hidden="true" /> Refresh
    </Button>
  </div>

  <div class="mt-3 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1 pb-4">
    {#key filter}
      <div class="hs-enter-fast grid min-w-0 content-start gap-3">
        {#if filter === 'all' || filter === 'wire'}
          <section class="grid gap-2.5" aria-label="League headlines">
            <p class="hs-kicker">Feed · {feed ? feed.era : 'classic'} wire</p>
            {#if loading && feed === null}
              <LoadingState variant="skeleton" lines={3} title="Loading headlines" />
            {:else if error !== null}
              <EmptyState
                kind="error"
                surface="none"
                title="Wire unavailable"
                message={error}
                retry={() => void controller.ensureWire(true)}
                retryLabel="Retry"
              />
            {:else if feed === null || feed.posts.length === 0}
              <EmptyState
                surface="none"
                title="Quiet timeline"
                message="Simulate games or complete a deal to light up Hoop Wire."
              />
            {:else}
              {#each feed.posts as post, idx (`${post.sparkId ?? 'p'}-${idx}`)}
                {@const persona = wirePersonaMeta(post.persona)}
                <article class="hs-glass grid gap-2 px-3.5 py-3">
                  <div class="flex items-center gap-2.5">
                    <span
                      class="grid h-8 w-8 shrink-0 place-items-center rounded-full font-display text-xs font-extrabold text-[#0b0c10]"
                      style:background={persona.color}
                      aria-hidden="true"
                    >
                      {persona.initials}
                    </span>
                    <div class="min-w-0 flex-1 leading-tight">
                      <div class="flex flex-wrap items-center gap-x-1.5">
                        <strong class="text-xs font-bold text-[var(--hs-ink)]"
                          >{persona.label}</strong
                        >
                        <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                          {persona.handle}
                        </span>
                      </div>
                      {#if post.teamName}
                        <span class="block truncate font-mono text-[0.625rem] text-[var(--hs-dim)]">
                          {post.teamName}
                        </span>
                      {/if}
                    </div>
                  </div>
                  <h3 class="m-0 font-display text-lg leading-tight font-extrabold uppercase">
                    {cleanWireText(post.headline)}
                  </h3>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">
                    {cleanWireText(post.body)}
                  </p>
                </article>
              {/each}
            {/if}
          </section>
        {/if}

        {#if filter === 'all' || filter === 'patience'}
          <section class="grid gap-2" aria-label="Star patience alerts">
            <p class="hs-kicker">Patience &amp; locker room</p>
            {#if patienceEvents.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">No patience incidents logged yet.</p>
            {:else}
              {#each patienceEvents as event (event.eventId)}
                <article class="hs-glass grid gap-1 px-3 py-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5">
                      <span
                        class="hs-mood-dot"
                        style:background={moodDotColor(event.patience)}
                        aria-hidden="true"
                      ></span>
                      <strong class="font-display text-base font-extrabold uppercase">
                        {event.playerName}
                      </strong>
                    </span>
                    <Badge tone={patienceBandTone(event.band)}>
                      {patienceBandLabel(event.band)} · {event.patience}
                    </Badge>
                  </div>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{event.summary}</p>
                </article>
              {/each}
            {/if}
          </section>
        {/if}

        {#if filter === 'all' || filter === 'ledger'}
          <section class="grid gap-2" aria-label="Front-office receipts">
            <p class="hs-kicker">GM ledger ({ledger.length})</p>
            {#if ledger.length === 0 && aiTrades.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                No draft picks or trades recorded yet.
              </p>
            {:else}
              {#each ledger as entry (entry.entryId)}
                <article class="hs-glass grid gap-1 px-3 py-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="neutral">
                      {entry.kind === 'draft-pick' ? `Pick #${entry.pickNumber}` : 'Trade'}
                    </Badge>
                    <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                      {entry.seasonKey}
                    </span>
                  </div>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-ink)]">{entry.note}</p>
                </article>
              {/each}
              {#each aiTrades.slice(0, 8) as tx (tx.transactionId)}
                <article class="hs-glass grid gap-1 px-3 py-2.5 opacity-85">
                  <div class="flex items-center justify-between gap-2">
                    <Badge tone="neutral">League deal</Badge>
                    <span class="font-mono text-[0.6875rem] text-[var(--hs-muted)]">
                      {tx.seasonKey}
                    </span>
                  </div>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{tx.summary}</p>
                </article>
              {/each}
            {/if}
          </section>
        {/if}
      </div>
    {/key}
  </div>
</DialogShell>
