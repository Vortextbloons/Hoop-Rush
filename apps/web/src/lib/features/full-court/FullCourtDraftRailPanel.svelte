<script lang="ts">
  import type { FullCourtDraftState } from '@hoop-rush/data-contracts';
  import { FULL_COURT_MIN_ROSTER_SIZE } from '@hoop-rush/data-contracts';
  import { fullCourtAbsenceTolerance } from '@hoop-rush/engine';
  import { ArrowLeft, Lock, X } from '@lucide/svelte';
  import PlayerTraitChips from '#lib/components/basketball/PlayerTraitChips.svelte';
  import type { ProfileTab } from '#lib/components/PlayerProfileSheet.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import EmptyState from '#lib/components/ui/EmptyState.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import Panel from '#lib/components/ui/Panel.svelte';
  import SectionHeading from '#lib/components/ui/SectionHeading.svelte';
  import StatGrid from '#lib/components/ui/StatGrid.svelte';
  import StatTile from '#lib/components/ui/StatTile.svelte';
  import CapStatusBadge from '#lib/components/CapStatusBadge.svelte';
  import { formatPositions } from '#lib/player-positions.js';
  import { formatMillions } from '#lib/format.js';
  import type { FullCourtArt } from './full-court-art.js';
  import {
    fullCourtLockCopy,
    fullCourtPickReasonLabel,
    fullCourtSigningImpact,
    type FullCourtCatalogRow,
    type FullCourtDraftSummary,
  } from './full-court-draft-presentation.js';
  import type { buildSourcePlayerProfile } from '#lib/players/source-player-profile.js';
  import FullCourtPortrait from './FullCourtPortrait.svelte';
  import RatingBadge from '#lib/components/RatingBadge.svelte';
  import FullCourtRosterFitPanel from './FullCourtRosterFitPanel.svelte';
  import FullCourtTeamMeta from './FullCourtTeamMeta.svelte';

  let {
    inspectorPanel = $bindable<HTMLDivElement | undefined>(undefined),
    draft,
    summary,
    maxRosterSize,
    isSandbox,
    inspectedRow,
    inspectedProfile,
    art,
    busy,
    scoutingOwned,
    draftScoutingLocked,
    onPick,
    onRemove,
    onFinish,
    onOpenProfile,
    onBackToPlayers,
  }: {
    inspectorPanel?: HTMLDivElement;
    draft: FullCourtDraftState;
    summary: FullCourtDraftSummary;
    maxRosterSize: number;
    isSandbox: boolean;
    inspectedRow: FullCourtCatalogRow | null;
    inspectedProfile: ReturnType<typeof buildSourcePlayerProfile> | null;
    art: FullCourtArt | null;
    busy: boolean;
    scoutingOwned: boolean;
    draftScoutingLocked: boolean;
    onPick: (versionId: string) => void;
    onRemove: (versionId: string) => void;
    onFinish: () => void;
    onOpenProfile: (versionId: string, tab?: ProfileTab) => void;
    onBackToPlayers: () => void;
  } = $props();

  let rosterDetails = $state<HTMLDetailsElement>();
  const rosterPicks = $derived([...draft.picks].reverse());
  const absenceLabel = $derived.by(() => {
    const count = summary.rosterCount;
    if (count < FULL_COURT_MIN_ROSTER_SIZE) {
      const open = FULL_COURT_MIN_ROSTER_SIZE - count;
      return `${String(open)} more ${open === 1 ? 'player' : 'players'} to reach the six-player minimum.`;
    }
    if (count >= maxRosterSize) {
      const tolerance = fullCourtAbsenceTolerance(maxRosterSize);
      return `A full ${String(maxRosterSize)}-player roster absorbs ${String(tolerance)} simultaneous absences.`;
    }
    const tolerance = summary.absenceTolerance;
    return `Absorbs ${String(tolerance)} simultaneous ${tolerance === 1 ? 'absence' : 'absences'} before dropping below five.`;
  });
  const lock = $derived(fullCourtLockCopy(draft, summary));

  function rowActionLabel(row: FullCourtCatalogRow): string {
    if (row.onRoster) return 'Signed';
    if (row.playerRostered) return 'Rostered';
    return 'Sign';
  }
</script>

<div class="space-y-3 lg:sticky lg:top-[calc(var(--ui-header-height-desktop,4rem)+1rem)]">
  <div
    bind:this={inspectorPanel}
    tabindex="-1"
    class="scroll-mt-4 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
  >
    <Panel as="section" padding="md" aria-label="Selected player">
      {#if inspectedRow !== null}
        <Button class="-ml-1 mb-2 lg:hidden" tone="ghost" size="sm" onclick={onBackToPlayers}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to players
        </Button>
      {/if}
      {#if inspectedRow === null}
        <EmptyState
          surface="none"
          title="No player selected"
          message="Choose a player to see the signing cost."
        />
      {:else}
        {@const row = inspectedRow}
        {@const impact = fullCourtSigningImpact(row, draft.money)}
        {@const blocker = fullCourtPickReasonLabel(row.assessment, draft.money)}
        {@const signable = row.assessment.legal && !row.onRoster}
        {@const rosterSizeAfter = summary.rosterCount + 1}
        {@const signingTiles = [
          { label: 'Budget after signing', value: impact.warChestAfter },
          { label: 'Payroll room after', value: impact.roomAfter },
          ...(signable && row.assessment.projectedPayroll !== null
            ? [
                {
                  label: 'Payroll at legal finish',
                  value: formatMillions(row.assessment.projectedPayroll),
                },
              ]
            : []),
          ...(signable && rosterSizeAfter >= FULL_COURT_MIN_ROSTER_SIZE
            ? [
                {
                  label: 'Absences covered after',
                  value: fullCourtAbsenceTolerance(rosterSizeAfter),
                },
              ]
            : []),
        ]}

        <div class="flex items-start gap-2.5">
          <FullCourtPortrait player={row.player} {art} size="md" />
          <div class="min-w-0 flex-1">
            <div class="flex items-baseline justify-between gap-2">
              <h3 class="font-display min-w-0 truncate text-lg font-extrabold tracking-tight">
                {row.player.displayName}
              </h3>
              <RatingBadge value={row.player.originalOverall} size="sm" layout="stacked" />
            </div>
            <FullCourtTeamMeta player={row.player} {art} class="mt-0.5" />
            <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span
                class="rounded border border-line-soft bg-surface-1 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase"
              >
                {row.player.positions.join('/')}
              </span>
            </div>
          </div>
        </div>

        <div class="mt-3 border-t border-line-soft pt-2.5">
          <div class="flex items-baseline justify-between gap-2">
            <div class="min-w-0">
              <span class="ui-micro">Salary</span>
              <p
                class="font-display text-2xl leading-none font-extrabold tracking-tight tabular-nums"
              >
                {formatMillions(row.salaryDollars)}
              </p>
            </div>
            <CapStatusBadge status={row.statusAfterPick} class="shrink-0" />
          </div>
          <StatGrid class="mt-3" columns={2} mobile={2}>
            {#each signingTiles as tile (tile.label)}
              <StatTile label={tile.label} size="sm" surface="tile" value={tile.value} />
            {/each}
          </StatGrid>
        </div>

        {#if impact.apronShift !== null}
          <p
            class="mt-2 rounded border border-accent/35 bg-accent/[0.08] px-2 py-1 font-mono text-[11px] font-bold tracking-[0.04em] text-accent uppercase"
          >
            {impact.apronShift}
          </p>
        {/if}

        {#if blocker !== null && !row.onRoster}
          <p
            class="mt-2 rounded border border-negative/40 bg-negative/10 px-2 py-1 text-[11px] font-semibold text-negative"
          >
            {blocker}
          </p>
        {/if}

        <div class="mt-3 flex items-center gap-2">
          {#if row.onRoster}
            <Button
              tone="secondary"
              class="flex-1"
              disabled={busy}
              onclick={() => onRemove(row.player.playerVersionId)}
            >
              <X size={14} aria-hidden="true" />
              Remove
            </Button>
          {:else}
            <Button
              tone={signable ? 'primary' : 'secondary'}
              class="flex-1"
              disabled={busy || !signable}
              aria-label={rowActionLabel(row) + ' ' + row.player.displayName}
              onclick={() => onPick(row.player.playerVersionId)}
            >
              {rowActionLabel(row)}
            </Button>
          {/if}
          {#if !draftScoutingLocked}
            <Button
              tone="secondary"
              size="sm"
              onclick={() => onOpenProfile(row.player.playerVersionId, 'ratings')}
            >
              All attributes
            </Button>
          {/if}
        </div>
        <div class="mt-3">
          {#if scoutingOwned && inspectedProfile !== null}
            <Disclosure summary="Show playstyle" meta="Scouting report active">
              <div class="mt-2 grid gap-2">
                <p
                  class="truncate font-mono text-[11px] font-bold tracking-[0.08em] text-accent uppercase"
                >
                  {inspectedProfile.archetype}
                </p>
                <PlayerTraitChips profile={inspectedProfile} />
              </div>
            </Disclosure>
          {:else}
            <p class="text-xs text-muted-foreground">Scouting was not purchased at run setup.</p>
          {/if}
        </div>
      {/if}
    </Panel>
  </div>
  <aside id="draft-roster" class="scroll-mt-4" aria-label="Draft roster">
    <Panel as="section" padding="none">
      <div class="border-b border-line-soft p-3">
        <SectionHeading level={2} size="sm" title="Roster">
          {#snippet actions()}
            <span class="ui-micro">{summary.rosterCount} / {maxRosterSize}</span>
          {/snippet}
        </SectionHeading>
        <p class="mt-1 text-[11px] leading-snug text-muted-foreground">
          {isSandbox ? 'Six to ten players' : 'Six to twelve players'}. Lock the roster once you
          have six.
        </p>
      </div>

      <details bind:this={rosterDetails}>
        <summary class="cursor-pointer px-3 py-3 text-sm font-semibold">
          View signed players
        </summary>
        {#if rosterPicks.length === 0}
          <EmptyState
            surface="none"
            title="No players signed yet"
            message={isSandbox
              ? 'Sign 6 to 10 players to start your rotation.'
              : 'Sign 6 to 12 players to start your rotation.'}
          />
        {:else}
          <ul class="max-h-[38vh] divide-y divide-line-soft overflow-y-auto overscroll-contain">
            {#each rosterPicks as pick (pick.player.playerVersionId)}
              <li class="flex min-w-0 items-center gap-2 p-2.5">
                <FullCourtPortrait player={pick.player} {art} size="sm" />
                <div class="min-w-0 flex-1">
                  <button
                    type="button"
                    class="font-display block max-w-full truncate rounded text-left text-xs font-extrabold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    onclick={() => onOpenProfile(pick.player.playerVersionId)}
                  >
                    {pick.player.displayName}
                  </button>
                  <FullCourtTeamMeta
                    player={pick.player}
                    {art}
                    logoClass="h-3 w-3"
                    suffix={` · ${formatPositions(pick.player.positions)}`}
                  />
                </div>
                <div class="shrink-0 text-right">
                  <RatingBadge
                    value={pick.player.originalOverall}
                    size="sm"
                    layout="inline"
                    align="right"
                  />
                  <p
                    class="mt-0.5 font-mono text-[11px] font-bold tabular-nums text-muted-foreground"
                  >
                    {formatMillions(pick.salaryDollars)}
                  </p>
                </div>
                <IconButton
                  label={`Remove ${pick.player.displayName} from the roster`}
                  size="sm"
                  disabled={busy}
                  onclick={() => onRemove(pick.player.playerVersionId)}
                >
                  <X size={14} aria-hidden="true" />
                </IconButton>
              </li>
            {/each}
          </ul>
        {/if}
      </details>

      <div class="space-y-2.5 border-t border-line-soft p-3">
        <p class="text-[11px] leading-snug font-semibold">{absenceLabel}</p>
        <div class="rounded-lg border border-line-soft bg-surface-1 p-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-display text-sm font-extrabold uppercase">{lock.headline}</span>
            {#if lock.stamp !== null}
              <Badge tone="positive">{lock.stamp}</Badge>
            {/if}
          </div>
          <p class="mt-0.5 text-[11px] leading-snug text-muted-foreground">{lock.detail}</p>
          <Button
            tone="primary"
            class="mt-2.5 w-full"
            disabled={busy || !summary.canFinish}
            onclick={onFinish}
          >
            <Lock size={15} aria-hidden="true" />
            Lock the roster
          </Button>
        </div>
      </div>
    </Panel>
  </aside>

  {#if (draft.reports ?? []).some((report) => report.kind === 'lineup-fit')}
    <FullCourtRosterFitPanel {draft} {art} />
  {/if}
</div>
