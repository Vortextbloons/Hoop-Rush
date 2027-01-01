<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import { Newspaper } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import FranchiseUniverseAroundLeague from './FranchiseUniverseAroundLeague.svelte';
  import { moodDotColor, patienceBandLabel, patienceBandTone } from './universe-presentation.js';

  /**
   * The full Wire as one responsive destination: the social feed (compose,
   * follow, trending, filters) with the permanent GM ledger and patience
   * heat consolidated below it. Replaces the old drawer + League → News
   * split so every Wire feature has exactly one reachable home.
   */
  let { run }: { run: UniverseState } = $props();

  const ledger = $derived([...run.gmLedger].reverse().slice(0, 12));
  const aiTrades = $derived([...run.leagueTransactions].reverse().slice(0, 8));
  const patienceEvents = $derived([...run.patienceEvents].reverse().slice(0, 8));
</script>

<div class="hs-grid-safe grid w-full min-w-0 max-w-full gap-4">
  <header class="min-w-0">
    <p class="hs-kicker inline-flex items-center gap-1.5">
      <Newspaper size={14} aria-hidden="true" /> League-wide buzz · {run.seasonKey}
    </p>
    <h2 class="hs-title m-0 mt-0.5">The Wire</h2>
    <p class="m-0 mt-1 max-w-prose text-xs leading-snug text-[var(--hs-muted)]">
      The timeline, the rumor mill, and the permanent receipts — post, follow voices, and watch careers happen.
    </p>
  </header>

  <FranchiseUniverseAroundLeague {run} />

  <div class="hs-wire-page-receipts">
    <Panel as="section" padding="md" class="hs-glass grid content-start gap-2.5" aria-label="GM ledger receipts">
      <div class="flex items-center justify-between gap-2" id="hs-wire-ledger-panel">
        <h3 class="m-0 font-display text-lg font-extrabold uppercase">GM ledger</h3>
        <Badge tone="neutral">{ledger.length}</Badge>
      </div>
      {#if ledger.length === 0 && aiTrades.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">No draft picks or trades recorded yet.</p>
      {:else}
        {#each ledger as entry (entry.entryId)}
          <article class="hs-glass grid gap-1 px-3 py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="neutral">{entry.kind === 'draft-pick' ? `Pick #${entry.pickNumber}` : 'Trade'}</Badge>
              <span class="font-mono hs-type-label text-[var(--hs-muted)]">{entry.seasonKey}</span>
            </div>
            <p class="m-0 text-xs leading-relaxed text-[var(--hs-ink)]">{entry.note}</p>
          </article>
        {/each}
        {#each aiTrades as tx (tx.transactionId)}
          <article class="hs-glass grid gap-1 px-3 py-2.5 opacity-85">
            <div class="flex items-center justify-between gap-2">
              <Badge tone="neutral">League deal</Badge>
              <span class="font-mono hs-type-label text-[var(--hs-muted)]">{tx.seasonKey}</span>
            </div>
            <p class="m-0 text-xs leading-relaxed text-[var(--hs-ink)]">{tx.summary}</p>
          </article>
        {/each}
      {/if}
    </Panel>

    <Panel as="section" padding="md" class="hs-glass grid content-start gap-2.5" aria-label="Patience and locker room heat">
      <h3 class="m-0 font-display text-lg font-extrabold uppercase">Patience &amp; locker room</h3>
      {#if patienceEvents.length === 0}
        <p class="m-0 text-xs text-[var(--hs-muted)]">No patience incidents logged yet.</p>
      {:else}
        {#each patienceEvents as event (event.eventId)}
          <article class="hs-glass grid gap-1 px-3 py-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="inline-flex items-center gap-1.5">
                <span class="hs-mood-dot" style:background={moodDotColor(event.patience)} aria-hidden="true"></span>
                <strong class="font-display text-base font-extrabold uppercase">{event.playerName}</strong>
              </span>
              <Badge tone={patienceBandTone(event.band)}>{patienceBandLabel(event.band)} · {event.patience}</Badge>
            </div>
            <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{event.summary}</p>
          </article>
        {/each}
      {/if}
    </Panel>
  </div>
</div>

<style>
  .hs-wire-page-receipts {
    display: grid;
    gap: 0.9rem;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }
  @media (min-width: 1024px) {
    .hs-wire-page-receipts {
      grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
    }
  }
</style>
