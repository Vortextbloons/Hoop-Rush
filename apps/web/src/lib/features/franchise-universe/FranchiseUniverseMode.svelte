<script lang="ts">
  import type { UniverseScenarioId } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { ArrowLeft } from '@lucide/svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import ActionLink from '#lib/components/ui/ActionLink.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import { isPerfEnabled } from '#lib/perf/franchise-perf.js';
  import FranchiseUniverseArenaBackdrop from './FranchiseUniverseArenaBackdrop.svelte';
  import FranchiseUniverseNotice from './FranchiseUniverseNotice.svelte';
  import FranchiseUniversePerfPanel from './FranchiseUniversePerfPanel.svelte';
  import FranchiseUniverseGamecast from './FranchiseUniverseGamecast.svelte';
  import FranchiseUniverseAwardsNight from './FranchiseUniverseAwardsNight.svelte';
  import FranchiseUniverseHub from './FranchiseUniverseHub.svelte';
  import FranchiseUniverseReport from './FranchiseUniverseReport.svelte';
  import RebuildRushReport from './variants/rebuild-rush/RebuildRushReport.svelte';
  import { isRebuildRushScenario, rebuildRushPresentationFor } from './variants/rebuild-rush/rebuild-rush-presentation.js';
  import { UniverseController } from './universe-controller.svelte.js';
  import { provideUniverseController } from './universe-context.js';
  import { appearanceByPlayerIdOf, scenarioMetaForId, themeVarsForScenario } from './universe-presentation.js';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import FranchiseUniverseEntry from './entry/FranchiseUniverseEntry.svelte';
  import { validateUniverseSetup } from './entry/universe-setup.js';
  import type { UniverseKind } from './entry/universe-types.js';
  import './styles/universe.css';

  let { initialVariant = null }: { initialVariant?: UniverseKind | null } = $props();

  let controller = $state.raw<UniverseController | null>(null);

  provideUniverseController(() => {
    if (controller === null) throw new Error('Franchise Universe controller is not ready');
    return controller;
  });
  let startupError = $state<string | null>(null);
  // Opt-in (?perf=1) in-browser timings panel; checked after mount so the
  // prerendered shell hydrates without it and shipped players never see it.
  let perfEnabled = $state(false);

  onMount(() => {
    perfEnabled = isPerfEnabled();
    let mounted = true;
    try {
      const instance = new UniverseController();
      controller = instance;
      void instance.load().then(() => {
        if (!mounted) return;
      });
      return () => {
        mounted = false;
        instance.dispose();
      };
    } catch (error) {
      startupError = error instanceof Error ? error.message : String(error);
      return undefined;
    }
  });

  // Accepts the full save-carried union (legacy replay can carry a retired id).
  async function startUniverseSlot(scenarioId: UniverseScenarioId): Promise<void> {
    if (controller === null) return;
    // New runs always create an independent slot (never replace a save).
    const validated = validateUniverseSetup({ kind: 'hot-seat', scenarioId });
    if (!validated.ok) {
      controller.error = validated.message;
      return;
    }
    const presentation = rebuildRushPresentationFor(scenarioId);
    const teamName = presentation?.definition.team.teamName ?? scenarioMetaForId(scenarioId)?.teamName ?? 'Rebuild Rush';
    await controller.startUniverse(validated.setup, `${teamName} — Rebuild Rush`);
  }

  const activeRun = $derived(controller?.run ?? null);
  const activeScenarioId = $derived(activeRun?.header.scenarioId ?? controller?.selectedScenarioId);
  const backdropMode = $derived<'entry' | 'hub'>(controller?.viewMode === 'hub' && activeRun !== null ? 'hub' : 'entry');
  const playback = $derived(controller?.playback ?? null);
  const playbackHomeTeam = $derived(
    playback === null || activeRun === null
      ? null
      : (activeRun.teams.find((team) => team.teamId === playback.game.result.home.teamId) ?? null),
  );
  const playbackAwayTeam = $derived(
    playback === null || activeRun === null
      ? null
      : (activeRun.teams.find((team) => team.teamId === playback.game.result.away.teamId) ?? null),
  );
  const playbackAppearanceByPlayerId = $derived(activeRun === null ? undefined : appearanceByPlayerIdOf(activeRun));
</script>

{#snippet shellFeedback()}
  {#if controller?.error}
    <Alert tone="danger" title="Action failed">
      {controller.error}
      {#snippet actions()}
        <Button size="sm" tone="ghost" onclick={() => controller?.clearError()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {/if}
  <FranchiseUniverseNotice
    notice={controller?.notice ?? null}
    onDismiss={() => controller?.clearNotice()}
    primaryActionLabel={controller?.noticePrimaryAction?.label}
    onPrimaryAction={controller?.noticePrimaryAction ? () => controller?.noticePrimaryAction?.run() : undefined}
    resumeLabel={controller?.pendingResumeTargetSlot != null && controller?.notice?.level === 'decision'
      ? `Resume sim to G${String(controller.pendingResumeTargetSlot)}`
      : undefined}
    onResumeSim={() => void controller?.resumePendingSim()}
    onHoldChange={(held) => (held ? controller?.pauseNoticeTimer() : controller?.resumeNoticeTimer())}
  />
{/snippet}

<PageShell
  as="section"
  width="full"
  padding="none"
  class="hs-mode-page px-1.5 pt-1.5 pb-[calc(var(--bottom-chrome-height,0px)+1.25rem)] sm:px-2.5 sm:pt-2 md:px-3 md:pt-2.5 md:pb-10"
>
  <div class="hs-root hs-shell" data-scenario={activeScenarioId} style={themeVarsForScenario(activeScenarioId)}>
    <FranchiseUniverseArenaBackdrop mode={backdropMode} />

    {#if controller?.viewMode !== 'hub'}
      <div class="hs-mode-topbar">
        <ActionLink href={resolve('/')} tone="secondary" size="sm" aria-label="Back to modes menu">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Modes</span>
        </ActionLink>
        <span
          class="hs-mode-surface font-display hs-type-ui font-extrabold uppercase text-[var(--hs-dim)] whitespace-nowrap"
          aria-hidden="true"
        >
          {FRANCHISE_UNIVERSE_NAME}
        </span>
        <LiteModeToggle />
      </div>
    {/if}

    {#key startupError !== null ? 'startup-error' : controller === null || !controller.loaded ? 'loading' : controller.error !== null && activeRun === null && controller.viewMode !== 'shelf' ? 'load-error' : `${controller.viewMode}:${activeRun?.runId ?? 'none'}`}
      <div class="hs-enter">
        {#if startupError !== null}
          <Alert tone="danger" title={`${FRANCHISE_UNIVERSE_NAME} could not start`}>
            {startupError}
          </Alert>
        {:else if controller === null || !controller.loaded}
          <div class="py-12">
            <LoadingState
              variant="skeleton"
              lines={5}
              title={`Opening ${FRANCHISE_UNIVERSE_NAME}`}
              message="Loading saved franchise state and records."
            />
          </div>
        {:else if controller.error !== null && activeRun === null && controller.viewMode !== 'shelf'}
          <Alert tone="danger" title={`${FRANCHISE_UNIVERSE_NAME} failed to load`}>
            {controller.error}
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void controller?.load()}>Retry</Button>
            {/snippet}
          </Alert>
        {:else if controller.viewMode === 'report' && activeRun !== null}
          <div class="grid min-w-0 gap-3">
            {@render shellFeedback()}
            {#if activeRun.challenge !== undefined}
              <RebuildRushReport
                run={activeRun}
                onBackToShelf={() => controller?.backToShelf()}
                onReplay={() => {
                  if (isRebuildRushScenario(activeRun.header.scenarioId)) void startUniverseSlot(activeRun.header.scenarioId);
                  else {
                    const meta = scenarioMetaForId(activeRun.header.scenarioId);
                    if (meta !== null) void startUniverseSlot(meta.id);
                  }
                }}
                onReturnToHub={() => controller?.openActiveRun()}
              />
            {:else}
              <FranchiseUniverseReport
                run={activeRun}
                onBackToShelf={() => controller?.backToShelf()}
                onReplay={() => {
                  const meta = scenarioMetaForId(activeRun.header.scenarioId);
                  if (meta !== null) void startUniverseSlot(meta.id);
                }}
                onReturnToHub={() => controller?.openActiveRun()}
              />
            {/if}
          </div>
        {:else if controller.viewMode === 'hub' && activeRun !== null}
          <FranchiseUniverseHub run={activeRun} />
          <FranchiseUniverseAwardsNight run={activeRun} />
          {#if playback !== null}
            <DialogShell
              open={true}
              onOpenChange={(open) => {
                if (!open) controller?.closePlayback();
              }}
              layout="sheet"
              size="xl"
              contentClass="hs-dialog hs-theme hs-gamecast-dialog"
              overlayClass="hs-dialog-overlay hs-gamecast-overlay"
              headerClass="hs-gamecast-dialog-head"
              closeLabel="Close gamecast"
            >
              {#snippet header()}
                <div class="min-w-0">
                  <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">Gamecast · read-only replay</p>
                  <h3 class="m-0 font-display text-xl leading-tight font-extrabold break-words uppercase sm:text-2xl">
                    {playback.label}
                  </h3>
                </div>
              {/snippet}
              <FranchiseUniverseGamecast
                game={playback.game}
                userTeamId={activeRun.userTeamId}
                label={playback.label}
                seasonKey={activeRun.seasonKey}
                homeTeam={playbackHomeTeam}
                awayTeam={playbackAwayTeam}
                appearanceByPlayerId={playbackAppearanceByPlayerId}
                onclose={() => controller?.closePlayback()}
              />
            </DialogShell>
          {/if}
        {:else}
          <FranchiseUniverseEntry {controller} {initialVariant} />
        {/if}
      </div>
    {/key}
    {#if perfEnabled}
      <FranchiseUniversePerfPanel />
    {/if}
  </div>
</PageShell>

<style>
  .hs-mode-surface {
    margin-inline-start: auto;
    letter-spacing: 0.09em;
  }

  .hs-mode-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 0.65rem;
  }

  /* Back link skin is owned by the shared ActionLink (ui-btn secondary). */

  @media (max-width: 639px) {
    .hs-mode-topbar {
      gap: 0.5rem;
    }
    .hs-mode-surface {
      font-size: 0.68rem;
      letter-spacing: 0.04em;
    }
  }

  @media (max-width: 374px) {
    .hs-mode-surface {
      display: none;
    }
  }

  /* Replay dialog: a sheet (bottom sheet on phones, centered card on
     larger screens via the shared sheet layout). Wider than the xl cap
     so the two box-score panels sit side by side on desktop, capped at
     92dvh with the panel scrolling internally, so the title/close row
     and the final actions stay reachable at any window size. */
  :global(.ui-dialog-sheet.hs-gamecast-dialog) {
    width: min(68rem, calc(100vw - 2rem));
    max-width: min(68rem, calc(100vw - 2rem));
    max-height: 92dvh;
    overflow-y: auto;
  }

  /* The playback content is taller than the dialog, so the whole panel
     scrolls — pin the title/close row so it never scrolls out of reach. */
  :global(.hs-gamecast-dialog-head) {
    position: sticky;
    top: -1rem;
    z-index: 6;
    margin: -1rem -1rem 0.85rem;
    padding: 1rem 1rem 0.8rem;
    border-bottom: 1px solid var(--hs-line-soft);
    border-top-left-radius: inherit;
    border-top-right-radius: inherit;
    background: inherit;
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-sheet.hs-gamecast-dialog) {
      width: 100% !important;
      max-width: 100% !important;
    }
  }
</style>
