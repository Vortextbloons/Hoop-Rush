<script lang="ts">
  import type { CapRushSourcePlayer, FullCourtDraftState } from '@hoop-rush/data-contracts';
  import { ArrowLeftRight } from '@lucide/svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import TextField from '#lib/components/ui/TextField.svelte';
  import { formatMillions } from '#lib/format.js';
  import { fullCourtSalaryDollarsOf, type FullCourtCatalogIndex } from '@hoop-rush/engine';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import type { FullCourtArt } from './full-court-art.ts';
  import { FULL_COURT_PERK_PRESENTATION } from './full-court-perks.js';

  let {
    draft,
    index,
    busy,
    art = null,
    swapOpen = true,
    onSwap = () => undefined,
    ariaLabel = 'Full Court War Room front office',
  }: {
    draft: FullCourtDraftState;
    index: FullCourtCatalogIndex | null;
    busy: boolean;
    art?: FullCourtArt | null;
    swapOpen?: boolean;
    onSwap?: (outPlayerVersionId: string, inPlayerVersionId: string) => void;
    ariaLabel?: string;
  } = $props();

  let outVersionId = $state<string | null>(null);
  let candidateSearch = $state('');

  const owned = $derived((draft.reports ?? []).some((report) => report.kind === 'lineup-fit'));
  const used = $derived(draft.frontOfficeSwapUsed === true);
  const outgoing = $derived(
    draft.picks.find((pick) => pick.player.playerVersionId === outVersionId) ?? null,
  );
  const rosterIds = $derived(new Set(draft.picks.map((pick) => pick.player.playerId)));
  const candidates = $derived.by(() => {
    if (outgoing === null || index === null || draft.pool === undefined) return [];
    const rows: { player: CapRushSourcePlayer; salaryDollars: number }[] = [];
    for (const versionId of draft.pool.playerVersionIds) {
      const player = index.byVersionId.get(versionId);
      if (player === undefined || rosterIds.has(player.playerId)) continue;
      const salaryDollars = fullCourtSalaryDollarsOf(player);
      if (salaryDollars > outgoing.salaryDollars) continue;
      rows.push({ player, salaryDollars });
    }
    return rows
      .sort(
        (left, right) =>
          right.player.originalOverall - left.player.originalOverall ||
          left.player.displayName.localeCompare(right.player.displayName),
      )
      .slice(0, 36);
  });
  const filteredCandidates = $derived.by(() => {
    const query = candidateSearch.trim().toLowerCase();
    if (query === '') return candidates;
    return candidates.filter(
      ({ player }) =>
        player.displayName.toLowerCase().includes(query) ||
        player.positions.some((position) => position.toLowerCase().includes(query)) ||
        player.franchiseId.toLowerCase().includes(query),
    );
  });
</script>

<Panel as="section" padding="md" aria-label={ariaLabel}>
  <SectionHeading level={2} size="md" eyebrow="Roster" title="Front Office">
    {#snippet actions()}
      {#if !owned}
        <Badge tone="neutral">Not purchased</Badge>
      {:else if used}
        <Badge tone="neutral">Swap used</Badge>
      {:else}
        <Badge tone="positive">Swap ready</Badge>
      {/if}
    {/snippet}
  </SectionHeading>

  <p class="mt-2 text-xs text-muted-foreground">
    {FULL_COURT_PERK_PRESENTATION['lineup-fit'].description}
  </p>

  {#if !owned}
    <p class="mt-3 text-xs text-muted-foreground">Not purchased at run setup.</p>
  {:else if used}
    <p class="mt-3 text-xs text-muted-foreground">This run's Front Office swap is spent.</p>
  {:else if draft.stage !== 'complete'}
    <p class="mt-3 text-xs text-muted-foreground">Lock the roster to open the swap.</p>
  {:else if !swapOpen}
    <p class="mt-3 text-xs text-muted-foreground">
      Front Office swaps close before the first regular-season game.
    </p>
  {:else}
    <div class="mt-3">
      <p class="ui-label">Player leaving</p>
      <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {#each draft.picks as pick (pick.player.playerVersionId)}
          <button
            type="button"
            aria-pressed={outVersionId === pick.player.playerVersionId}
            disabled={busy}
            onclick={() =>
              (outVersionId =
                outVersionId === pick.player.playerVersionId ? null : pick.player.playerVersionId)}
            class="flex items-center gap-2 rounded-lg border p-2 text-left transition-colors {outVersionId ===
            pick.player.playerVersionId
              ? 'border-primary bg-primary/10'
              : 'border-border bg-surface-1 hover:border-line-strong'}"
          >
            <FullCourtPortrait player={pick.player} {art} size="sm" />
            <span class="min-w-0">
              <span class="block truncate text-xs font-semibold">{pick.player.displayName}</span>
              <span class="block font-mono text-[11px] text-muted-foreground">
                {formatMillions(pick.salaryDollars)}
              </span>
            </span>
          </button>
        {/each}
      </div>
    </div>

    {#if outgoing !== null}
      <div class="mt-4">
        <p class="ui-label">Replacement · equal or lower salary</p>
        {#if candidates.length === 0}
          <p class="mt-2 text-xs text-muted-foreground">
            No unsigned pool player fits under {formatMillions(outgoing.salaryDollars)}.
          </p>
        {:else}
          <TextField
            class="mt-2 max-w-sm"
            label="Search replacements"
            hideLabel
            type="search"
            placeholder="Search by name or position"
            bind:value={candidateSearch}
          />
          {#if filteredCandidates.length === 0}
            <p class="mt-2 text-xs text-muted-foreground">No replacements match that search.</p>
          {:else}
            <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {#each filteredCandidates as { player, salaryDollars } (player.playerVersionId)}
                <div
                  class="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-1 p-2"
                >
                  <span class="flex min-w-0 items-center gap-2">
                    <FullCourtPortrait {player} {art} size="sm" />
                    <span class="min-w-0">
                      <span class="block truncate text-xs font-semibold">{player.displayName}</span>
                      <span class="block font-mono text-[11px] text-muted-foreground">
                        {player.originalOverall} OVR · {formatMillions(salaryDollars)}
                      </span>
                    </span>
                  </span>
                  <Button
                    size="sm"
                    tone="secondary"
                    loading={busy}
                    onclick={() => onSwap(outgoing.player.playerVersionId, player.playerVersionId)}
                  >
                    <ArrowLeftRight size={14} aria-hidden="true" />
                    Swap
                  </Button>
                </div>
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    {/if}
  {/if}
</Panel>
