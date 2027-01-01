<script lang="ts">
  import { Dialog } from 'bits-ui';
  import { Newspaper, RefreshCw } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import SegmentedControl from '#lib/components/ui/SegmentedControl.svelte';
  import FranchiseUniverseWirePost from './FranchiseUniverseWirePost.svelte';
  import FranchiseUniverseWireSection from './FranchiseUniverseWireSection.svelte';
  import { useUniverseController } from './universe-context.js';
  import { moodDotColor, patienceBandLabel, patienceBandTone, teamColorsOf } from './universe-presentation.js';
  import { findWireTeam, wirePostAgeLabelFor } from './universe-wire-social.js';

  const controller = useUniverseController();

  type WireFilter = 'all' | 'wire' | 'rumors' | 'ledger' | 'patience';
  let filter = $state<WireFilter>('all');

  const run = $derived(controller.run);
  const feed = $derived(controller.wireFeed);
  const loading = $derived(controller.queryLoading['wireFeed'] === true);
  const error = $derived(controller.queryErrors['wireFeed'] ?? null);
  const ledger = $derived(run === null ? [] : [...run.gmLedger].reverse());
  const patienceEvents = $derived(run === null ? [] : [...run.patienceEvents].reverse());
  const aiTrades = $derived(run === null ? [] : [...run.leagueTransactions].reverse());
  const rumors = $derived(
    run === null
      ? []
      : [...(run.tradeRumors ?? [])]
          .filter((rumor) => rumor.seasonKey === run.seasonKey)
          .reverse()
          .slice(0, 10),
  );

  const totalCount = $derived((feed?.posts.length ?? 0) + ledger.length + patienceEvents.length + aiTrades.length + rumors.length);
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
      <Dialog.Title class="font-display text-2xl leading-none font-extrabold uppercase">Hoop Wire</Dialog.Title>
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
        { value: 'rumors', label: 'Rumors' },
        { value: 'ledger', label: 'Ledger' },
        { value: 'patience', label: 'Heat' },
      ]}
    />
    <Button size="sm" tone="ghost" disabled={loading} onclick={() => void controller.ensureWire(true)}>
      <RefreshCw size={13} aria-hidden="true" /> Refresh
    </Button>
  </div>

  <div class="mt-3 grid min-h-0 flex-1 content-start gap-3 overflow-y-auto pr-1 pb-4">
    {#key filter}
      <div class="hs-enter-fast grid min-w-0 content-start gap-3">
        {#if filter === 'all' || filter === 'wire'}
          <FranchiseUniverseWireSection
            ariaLabel="League headlines"
            gapClass="gap-2.5"
            title={`Feed · ${feed ? feed.era : 'classic'} wire`}
          >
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
              <EmptyState surface="none" title="Quiet timeline" message="Simulate games or complete a deal to light up Hoop Wire." />
            {:else}
              {#each feed.posts as post, idx (`${post.sparkId ?? 'p'}-${idx}`)}
                <FranchiseUniverseWirePost
                  {post}
                  team={run === null ? null : findWireTeam(run.teams, post.teamName)}
                  seasonKey={run?.seasonKey}
                  timestamp={run === null ? undefined : wirePostAgeLabelFor(post, run)}
                  threaded={idx < feed.posts.length - 1}
                  interactionRunId={run?.runId ?? null}
                  onPlayerSelect={(playerName) => {
                    const player =
                      run === null
                        ? undefined
                        : [...run.players, ...run.freeAgentPlayers].find((entry) => entry.displayName === playerName);
                    if (player !== undefined) controller.openPlayerProfile(player.playerId);
                  }}
                />
              {/each}
            {/if}
          </FranchiseUniverseWireSection>
        {/if}

        {#if filter === 'all' || filter === 'rumors'}
          <FranchiseUniverseWireSection
            ariaLabel="Trade rumors"
            title={`Rumor mill · ${rumors.filter((r) => r.status === 'open').length} open`}
          >
            {#if rumors.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">
                No market buzz yet. Simming toward the deadline lights up the rumor mill before deals close.
              </p>
            {:else}
              {#each rumors as rumor (rumor.rumorId)}
                {@const colors = teamColorsOf(rumor.teamId)}
                <article class="hs-glass grid gap-1.5 px-3 py-2.5" style={`border-left:3px solid ${colors.primary};`}>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <strong class="font-display text-base leading-tight font-extrabold uppercase">
                      {rumor.headline}
                    </strong>
                    <Badge tone={rumor.status === 'executed' ? 'positive' : rumor.status === 'fizzled' ? 'neutral' : 'accent'}>
                      {rumor.status === 'open' ? `${rumor.confidence}% heat` : rumor.status}
                    </Badge>
                  </div>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{rumor.detail}</p>
                  <p class="m-0 font-mono hs-type-label text-[var(--hs-muted)]">
                    {rumor.teamName}{#if rumor.partnerTeamName !== null}
                      → {rumor.partnerTeamName}{/if}{#if rumor.thirdTeamName !== null}
                      → {rumor.thirdTeamName}{/if}
                    · {rumor.marketWindow.replaceAll('-', ' ')}
                    {#if rumor.resolveSlot !== null}
                      · closes ~G{String(rumor.resolveSlot)}
                    {/if}
                    {#if rumor.status === 'open' && rumor.slot !== null}
                      {@const rumorAge = run === null ? 0 : run.season.completedRegularSlots - rumor.slot}
                      · {rumorAge <= 1 ? 'Monitoring availability' : rumorAge <= 3 ? 'Calls being made' : 'Serious talks'}
                    {/if}
                  </p>
                </article>
              {/each}
            {/if}
          </FranchiseUniverseWireSection>
        {/if}

        {#if filter === 'all' || filter === 'patience'}
          <FranchiseUniverseWireSection ariaLabel="Star patience alerts" title="Patience & locker room">
            {#if patienceEvents.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">No patience incidents logged yet.</p>
            {:else}
              {#each patienceEvents as event (event.eventId)}
                <article class="hs-glass grid gap-1 px-3 py-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <span class="inline-flex items-center gap-1.5">
                      <span class="hs-mood-dot" style:background={moodDotColor(event.patience)} aria-hidden="true"></span>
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
          </FranchiseUniverseWireSection>
        {/if}

        {#if filter === 'all' || filter === 'ledger'}
          <FranchiseUniverseWireSection ariaLabel="Front-office receipts" title={`GM ledger (${ledger.length})`}>
            {#if ledger.length === 0 && aiTrades.length === 0}
              <p class="m-0 text-xs text-[var(--hs-muted)]">No draft picks or trades recorded yet.</p>
            {:else}
              {#each ledger as entry (entry.entryId)}
                <article class="hs-glass grid gap-1 px-3 py-2.5">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="neutral">
                      {entry.kind === 'draft-pick' ? `Pick #${entry.pickNumber}` : 'Trade'}
                    </Badge>
                    <span class="font-mono hs-type-label text-[var(--hs-muted)]">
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
                    <span class="font-mono hs-type-label text-[var(--hs-muted)]">
                      {tx.seasonKey}
                    </span>
                  </div>
                  <p class="m-0 text-xs leading-relaxed text-[var(--hs-muted)]">{tx.summary}</p>
                </article>
              {/each}
            {/if}
          </FranchiseUniverseWireSection>
        {/if}
      </div>
    {/key}
  </div>
</DialogShell>
