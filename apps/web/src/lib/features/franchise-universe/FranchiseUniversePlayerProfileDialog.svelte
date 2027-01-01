<script lang="ts">
  import { untrack } from 'svelte';
  import { Dialog } from 'bits-ui';
  import { ChevronLeft, ChevronRight } from '@lucide/svelte';
  import type { UniversePlayer, UniverseState } from '@hoop-rush/data-contracts';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import FranchiseUniversePlayerProfile from './FranchiseUniversePlayerProfile.svelte';
  import { themeVarsForScenario } from './universe-presentation.js';

  let {
    run,
    player,
    onClose,
    patienceValue = null,
    starter = null,
    tierLabel = null,
    tierHighlight = false,
    zLayer = 'default',
  }: {
    run: UniverseState;
    player: UniversePlayer | null;
    onClose: () => void;
    patienceValue?: number | null;
    starter?: boolean | null;
    tierLabel?: string | null;
    tierHighlight?: boolean;
    /** Use 'top' when opening from inside another dialog (e.g. the team sheet). */
    zLayer?: 'default' | 'top';
  } = $props();

  const scenarioId = $derived(run.header.scenarioId);

  type ProfileTab = 'overview' | 'stats' | 'career' | 'development' | 'attributes';
  // Last-used profile tab: retained while arrowing between players so reads
  // of (say) Ratings stay on Ratings for the next athlete.
  let lastTab = $state<ProfileTab>('overview');
  let overrideId = $state<string | null>(null);
  let lastPropId = untrack(() => player?.playerId ?? null);
  $effect(() => {
    const id = player?.playerId ?? null;
    if (id !== lastPropId) {
      lastPropId = id;
      overrideId = null;
    }
  });

  // Teammates sorted by overall — the order prev/next walks. Falls back to
  // just the opened player when the pool has nobody else (free agents etc).
  const pool = $derived.by((): UniversePlayer[] => {
    if (player === null) return [];
    const sameTeam = run.players.filter((entry) => entry.teamId === player.teamId);
    return [...sameTeam].sort(
      (a, b) => b.summaryRatings.overallRating - a.summaryRatings.overallRating || a.displayName.localeCompare(b.displayName),
    );
  });
  const effectivePlayer = $derived.by((): UniversePlayer | null => {
    if (player === null) return null;
    if (overrideId !== null) {
      const found = pool.find((entry) => entry.playerId === overrideId);
      if (found !== undefined) return found;
    }
    return player;
  });
  const effectiveIndex = $derived(effectivePlayer === null ? -1 : pool.findIndex((entry) => entry.playerId === effectivePlayer.playerId));
  const prevPlayer = $derived(effectiveIndex > 0 ? (pool[effectiveIndex - 1] ?? null) : (pool.at(-1) ?? null));
  const nextPlayer = $derived(
    effectiveIndex >= 0 && effectiveIndex < pool.length - 1 ? (pool[effectiveIndex + 1] ?? null) : (pool[0] ?? null),
  );
  const canNavigate = $derived(pool.length > 1 && effectivePlayer !== null);

  function stepPlayer(delta: number): void {
    if (!canNavigate || effectiveIndex < 0) return;
    const target = pool[(effectiveIndex + delta + pool.length) % pool.length];
    if (target !== undefined) overrideId = target.playerId;
  }

  function onDialogKeydown(event: KeyboardEvent): void {
    if (player === null || !canNavigate) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target;
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
      // Let tab lists keep their own arrow-key roving.
      if (target.closest('[role="tablist"]') !== null) return;
    }
    stepPlayer(event.key === 'ArrowRight' ? 1 : -1);
  }
</script>

<svelte:window onkeydown={onDialogKeydown} />

<DialogShell
  open={player !== null}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
  size="fill"
  layout="sheet"
  padding="none"
  maxWidth="min(72rem, calc(100vw - 0.75rem))"
  width="min(72rem, calc(100vw - 0.75rem))"
  {zLayer}
  closeLabel={effectivePlayer !== null ? `Close ${effectivePlayer.displayName} profile` : 'Close player profile'}
  contentClass="hs-theme hs-dialog hs-profile-dialog"
  overlayClass="hs-dialog-overlay"
  headerClass="hs-profile-dialog-head"
  closeClass="hs-profile-dialog-close"
>
  {#snippet header()}
    <Dialog.Title class="sr-only">{effectivePlayer?.displayName ?? 'Player profile'}</Dialog.Title>
    <Dialog.Description class="sr-only">
      Overall rating, full attribute ratings, season production, season-by-season development history, career outlook, and contract for the
      selected player.
    </Dialog.Description>
  {/snippet}
  {#if effectivePlayer !== null}
    <div class="hs-profile-scope hs-enter-fast" data-scenario={scenarioId} style={themeVarsForScenario(scenarioId)}>
      {#if canNavigate}
        <div class="hs-profile-navrow">
          <button
            type="button"
            class="hs-profile-navbtn"
            aria-label={`Previous player: ${prevPlayer?.displayName ?? ''}`}
            onclick={() => stepPlayer(-1)}
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span class="hs-profile-navname">{prevPlayer?.displayName ?? 'Previous'}</span>
          </button>
          <span class="hs-profile-navcount" aria-live="polite">
            {effectiveIndex + 1} / {pool.length}
          </span>
          <button
            type="button"
            class="hs-profile-navbtn"
            aria-label={`Next player: ${nextPlayer?.displayName ?? ''}`}
            onclick={() => stepPlayer(1)}
          >
            <span class="hs-profile-navname">{nextPlayer?.displayName ?? 'Next'}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      {/if}
      {#key effectivePlayer.playerId}
        <FranchiseUniversePlayerProfile
          {run}
          player={effectivePlayer}
          patienceValue={effectivePlayer.playerId === player?.playerId ? patienceValue : null}
          starter={effectivePlayer.playerId === player?.playerId ? starter : null}
          tierLabel={effectivePlayer.playerId === player?.playerId ? tierLabel : null}
          tierHighlight={effectivePlayer.playerId === player?.playerId ? tierHighlight : false}
          initialTab={lastTab}
          onTabChange={(tab) => (lastTab = tab)}
        />
      {/key}
    </div>
  {/if}
</DialogShell>

<style>
  :global(.ui-dialog-sheet.hs-dialog.hs-profile-dialog) {
    max-height: 92dvh;
    overflow-x: hidden;
    overscroll-behavior: contain;
    border-color: color-mix(in oklab, var(--hs-rim) 34%, rgb(243 241 235 / 0.22));
    border-radius: var(--hs-radius-lg);
    background: #090c11;
    box-shadow:
      0 42px 110px -32px rgb(0 0 0 / 0.96),
      0 0 0 1px rgb(255 255 255 / 0.04);
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-sheet.hs-dialog.hs-profile-dialog) {
      max-height: 94dvh;
      border-radius: 0.4rem;
    }
  }

  :global(.ui-dialog-sheet .hs-profile-dialog-head) {
    position: sticky;
    top: 0;
    z-index: var(--hs-z-sticky);
    height: 0;
    margin: 0;
    padding: 0;
    justify-content: flex-end;
    pointer-events: none;
  }

  :global(.hs-profile-dialog-close.ui-icon-btn) {
    pointer-events: auto;
    width: 2.75rem;
    height: 2.75rem;
    margin: 0.5rem 0.5rem 0 0;
    border: 1px solid rgb(243 241 235 / 0.24);
    border-radius: 999px;
    background: rgb(9 11 15 / 0.84);
    color: var(--hs-ink);
    box-shadow: 0 8px 18px -8px rgb(0 0 0 / 0.85);
    backdrop-filter: blur(8px);
  }

  :global(.hs-profile-dialog-close.ui-icon-btn:hover) {
    border-color: var(--hs-select);
    background: var(--hs-select);
    color: var(--hs-select-ink);
  }

  :global(.hs-profile-dialog-close.ui-icon-btn:focus-visible) {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  .hs-profile-scope {
    min-width: 0;
  }

  .hs-profile-navrow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    /* Leave room for the floating close button at the top-right. */
    padding: 0.55rem 4.25rem 0.55rem 0.85rem;
    border-bottom: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.1));
    background: #090c11;
  }
  .hs-profile-navbtn {
    display: inline-flex;
    min-width: 0;
    min-height: 2.75rem;
    align-items: center;
    gap: 0.25rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--hs-line, rgb(243 241 235 / 0.14));
    border-radius: 999px;
    background: rgb(243 241 235 / 0.05);
    color: var(--hs-ink, #f3f1eb);
    font: inherit;
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
  }
  .hs-profile-navbtn span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-profile-navbtn:hover {
    border-color: var(--hs-line-strong, rgb(243 241 235 / 0.3));
  }
  .hs-profile-navbtn:focus-visible {
    outline: 2px solid var(--hs-select, #ffda46);
    outline-offset: 2px;
  }
  .hs-profile-navcount {
    flex: none;
    color: var(--hs-dim, #818a9a);
    font-family: var(--hs-font-mono, monospace);
    font-size: 0.78rem;
    font-variant-numeric: tabular-nums;
  }
  /* Phones: chevrons + count only (full names stay in aria-labels);
     wider viewports keep the neighbouring player names. */
  @media (max-width: 480px) {
    .hs-profile-navname {
      display: none;
    }
  }
</style>
