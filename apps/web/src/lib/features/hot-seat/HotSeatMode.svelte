<script lang="ts">
  import type { HotSeatScenarioId } from '@hoop-rush/data-contracts';
  import { onMount } from 'svelte';
  import { resolve } from '$app/paths';
  import { ArrowLeft } from '@lucide/svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import { isPerfEnabled } from '#lib/perf/franchise-perf.js';
  import HotSeatArenaBackdrop from './HotSeatArenaBackdrop.svelte';
  import HotSeatPerfPanel from './HotSeatPerfPanel.svelte';
  import HotSeatGamecast from './HotSeatGamecast.svelte';
  import HotSeatAwardsNight from './HotSeatAwardsNight.svelte';
  import HotSeatEntry from './HotSeatEntry.svelte';
  import HotSeatHub from './HotSeatHub.svelte';
  import HotSeatReport from './HotSeatReport.svelte';
  import { HotSeatController } from './hot-seat-controller.svelte.js';
  import { provideHotSeatController } from './hot-seat-context.js';
  import {
    scenarioMetaForId,
    scenarioMetaOf,
    themeVarsForScenario,
  } from './hot-seat-presentation.js';
  import { isHistoricalMyNbaRun } from '@hoop-rush/engine';
  import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
  import HistoricalResult from '../mynba/HistoricalResult.svelte';
  import MyNbaEntry from '../mynba/MyNbaEntry.svelte';
  import { resolveSaveName, validateMyNbaSetup } from '../mynba/my-nba-setup.js';
  import type { MyNbaKind } from '../mynba/my-nba-types.js';
  import './styles/hot-seat.css';

  let {
    surface = 'hot-seat',
    initialVariant = null,
  }: {
    surface?: 'hot-seat' | 'mynba';
    initialVariant?: MyNbaKind | null;
  } = $props();

  const isMyNba = $derived(surface === 'mynba');

  let controller = $state.raw<HotSeatController | null>(null);

  provideHotSeatController(() => {
    if (controller === null) throw new Error('Hot Seat controller is not ready');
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
      const instance = new HotSeatController();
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

  // Accepts the full save-carried union (legacy replay can carry a retired
  // id); validateMyNbaSetup rejects non-startable ids into controller.error.
  async function startHotSeatSlot(scenarioId: HotSeatScenarioId): Promise<void> {
    if (controller === null) return;
    // New runs always create an independent slot (never replace a save).
    const validated = validateMyNbaSetup({ kind: 'hot-seat', scenarioId });
    if (!validated.ok) {
      controller.error = validated.message;
      return;
    }
    await controller.startMyNba(
      validated.setup,
      `${scenarioMetaOf(scenarioId).teamName} — Hot Seat`,
    );
  }

  async function replayHistorical(scenarioId: string): Promise<void> {
    if (controller === null) return;
    // Replay starts a fresh independent historical slot for the same scenario.
    const validated = validateMyNbaSetup({ kind: 'historical', scenarioId });
    if (!validated.ok) {
      controller.error = validated.message;
      return;
    }
    const teamName = controller.run?.teams.find(
      (team) => team.teamId === controller?.run?.userTeamId,
    )?.displayName;
    const name = resolveSaveName(undefined, validated.setup, teamName);
    await controller.startMyNba(validated.setup, name);
  }

  async function continueHistorical(): Promise<void> {
    if (controller === null) return;
    const ok = await controller.dispatch(
      { type: 'continue-hot-seat-run' },
      { busyLabel: 'Continuing ungraded…' },
    );
    if (ok) controller.openActiveRun();
  }

  const activeRun = $derived(controller?.run ?? null);
  const activeScenarioId = $derived(activeRun?.header.scenarioId ?? controller?.selectedScenarioId);
  const backdropMode = $derived<'entry' | 'hub'>(
    controller?.viewMode === 'hub' && activeRun !== null ? 'hub' : 'entry',
  );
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
  {#if controller?.notice}
    <div
      role="status"
      class={[
        'flex items-center justify-between gap-3 rounded-[0.3rem] border px-3 py-2 hs-type-ui leading-snug',
        controller.notice.tone === 'negative'
          ? 'border-[rgb(239_77_77/0.45)] bg-[rgb(239_77_77/0.1)] text-[#fca5a5]'
          : 'border-[var(--hs-line)] bg-[var(--hs-surface-1)] text-[var(--hs-ink)]',
      ]}
    >
      <span class="min-w-0">{controller.notice.text}</span>
      <Button
        variant="surface"
        class="shrink-0 cursor-pointer rounded-[0.2rem] px-2 py-0.5 hs-type-label font-semibold text-[var(--hs-muted)] hover:bg-white/[0.06] hover:text-[var(--hs-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hs-select)]"
        onclick={() => controller?.clearNotice()}
      >
        Dismiss
      </Button>
    </div>
  {/if}
{/snippet}

<PageShell
  as="section"
  width="full"
  padding="none"
  class="hs-mode-page px-2 pt-2 pb-[calc(var(--bottom-chrome-height,0px)+1.25rem)] sm:px-3 sm:pt-3 md:px-4 md:pt-3.5 md:pb-10"
>
  <div
    class="hs-root hs-shell"
    data-scenario={activeScenarioId}
    style={themeVarsForScenario(activeScenarioId)}
  >
    <HotSeatArenaBackdrop mode={backdropMode} />

    {#if controller?.viewMode !== 'hub'}
      <div class="hs-mode-topbar">
        <a
          class="hs-mode-back inline-flex items-center text-[var(--hs-muted)] font-bold leading-none"
          href={resolve('/')}
          aria-label="Back to modes menu"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Modes</span>
        </a>
        {#if isMyNba}
          <span
            class="hs-mode-surface font-display hs-type-ui font-extrabold uppercase text-[var(--hs-dim)] whitespace-nowrap"
            aria-hidden="true"
          >
            {FRANCHISE_UNIVERSE_NAME}
          </span>
        {/if}
        <LiteModeToggle />
      </div>
    {/if}

    {#key startupError !== null ? 'startup-error' : controller === null || !controller.loaded ? 'loading' : controller.error !== null && activeRun === null && controller.viewMode !== 'shelf' ? 'load-error' : `${controller.viewMode}:${activeRun?.runId ?? 'none'}`}
      <div class="hs-enter">
        {#if startupError !== null}
          <Alert tone="danger" title="Hot Seat could not start">
            {startupError}
          </Alert>
        {:else if controller === null || !controller.loaded}
          <div class="py-12">
            <LoadingState
              variant="skeleton"
              lines={5}
              title={isMyNba ? `Opening ${FRANCHISE_UNIVERSE_NAME}` : 'Opening Hot Seat'}
              message="Loading saved franchise state and records."
            />
          </div>
        {:else if controller.error !== null && activeRun === null && controller.viewMode !== 'shelf'}
          <Alert
            tone="danger"
            title={isMyNba
              ? `${FRANCHISE_UNIVERSE_NAME} failed to load`
              : 'Hot Seat failed to load'}
          >
            {controller.error}
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void controller?.load()}>
                Retry
              </Button>
            {/snippet}
          </Alert>
        {:else if controller.viewMode === 'report' && activeRun !== null}
          <div class="grid min-w-0 gap-3">
            {@render shellFeedback()}
            {#if isHistoricalMyNbaRun(activeRun)}
              <HistoricalResult
                state={activeRun}
                continueBusy={controller.busy}
                onContinue={activeRun.status === 'continued'
                  ? undefined
                  : () => void continueHistorical()}
                onBack={() =>
                  activeRun.status === 'continued'
                    ? controller?.openActiveRun()
                    : controller?.backToShelf()}
                onReplayScenario={(scenarioId) => void replayHistorical(scenarioId)}
              />
            {:else}
              <HotSeatReport
                run={activeRun}
                onBackToShelf={() => controller?.backToShelf()}
                onReplay={() => {
                  const meta = scenarioMetaForId(activeRun.header.scenarioId);
                  if (meta !== null) void startHotSeatSlot(meta.id);
                }}
                onReturnToHub={() => controller?.openActiveRun()}
              />
            {/if}
          </div>
        {:else if controller.viewMode === 'hub' && activeRun !== null}
          <HotSeatHub run={activeRun} />
          <HotSeatAwardsNight run={activeRun} />
          {#if playback !== null}
            <DialogShell
              open={true}
              onOpenChange={(open) => {
                if (!open) controller?.closePlayback();
              }}
              layout="center"
              size="xl"
              contentClass="hs-dialog hs-theme hs-gamecast-dialog"
              overlayClass="hs-dialog-overlay hs-gamecast-overlay"
              headerClass="hs-gamecast-dialog-head"
              closeLabel="Close gamecast"
            >
              {#snippet header()}
                <div class="min-w-0">
                  <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">
                    Gamecast · read-only replay
                  </p>
                  <h3
                    class="m-0 font-display text-xl leading-tight font-extrabold break-words uppercase sm:text-2xl"
                  >
                    {playback.label}
                  </h3>
                </div>
              {/snippet}
              <HotSeatGamecast
                game={playback.game}
                userTeamId={activeRun.userTeamId}
                label={playback.label}
                seasonKey={activeRun.seasonKey}
                homeTeam={playbackHomeTeam}
                awayTeam={playbackAwayTeam}
                onclose={() => controller?.closePlayback()}
              />
            </DialogShell>
          {/if}
        {:else if isMyNba}
          <MyNbaEntry {controller} {initialVariant} />
        {:else}
          <HotSeatEntry
            {activeRun}
            selectedId={controller.selectedScenarioId}
            records={controller.records}
            busy={controller.busy}
            error={controller.error}
            notice={controller.notice}
            onDismissError={() => controller?.clearError()}
            onDismissNotice={() => controller?.clearNotice()}
            onSelect={(id) => controller?.selectScenario(id)}
            onStart={(id) => void startHotSeatSlot(id)}
            onResume={() => controller?.openActiveRun()}
            onOpenFrozenReport={() => controller?.openFrozenReport()}
          />
        {/if}
      </div>
    {/key}
    {#if perfEnabled}
      <HotSeatPerfPanel />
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

  .hs-mode-back {
    justify-content: center;
    gap: 0.4rem;
    min-height: 2.75rem;
    padding: 0.4rem 0.85rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.3rem;
    background: var(--hs-surface-1);
    font-family: var(--hs-font-body);
    font-size: var(--hs-text-ui);
    text-decoration: none;
    transition:
      color 150ms ease,
      border-color 150ms ease,
      background-color 150ms ease;
  }

  .hs-mode-back:hover {
    color: var(--hs-ink);
    border-color: var(--hs-line-strong);
    background: var(--hs-surface-2);
  }

  @media (max-width: 639px) {
    .hs-mode-topbar {
      gap: 0.5rem;
    }
    .hs-mode-surface {
      font-size: 0.68rem;
      letter-spacing: 0.04em;
    }
    .hs-mode-back {
      padding-inline: 0.7rem;
    }
  }

  @media (max-width: 374px) {
    .hs-mode-surface {
      display: none;
    }
  }

  .hs-mode-back:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }

  /* Centered replay dialog. Wider than the xl cap so the two box-score
     panels sit side by side, but always inside viewport gutters and capped
     at 92dvh with the panel scrolling internally, so the title/close row
     and the final actions stay reachable at any window size. */
  :global(.ui-dialog-center.hs-gamecast-dialog) {
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: min(68rem, calc(100vw - 2rem)) !important;
    max-width: min(68rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
    overflow-y: auto;
  }

  :global(.ui-dialog-center.hs-gamecast-dialog[data-state='open']) {
    animation: hs-gamecast-in 240ms var(--hs-ease-out, ease-out) both;
  }

  /* The playback content is taller than the dialog, so the whole panel
     scrolls — pin the title/close row so it never scrolls out of reach. */
  :global(.hs-gamecast-dialog-head) {
    position: sticky;
    top: -1rem;
    z-index: 6;
    margin: -1rem -1rem 0.85rem;
    padding: 1rem 1rem 0.8rem;
    border-bottom: 1px solid var(--hs-line-soft, rgb(243 241 235 / 0.065));
    border-top-left-radius: inherit;
    border-top-right-radius: inherit;
    background: inherit;
  }

  :global(.ui-dialog-center.hs-dialog.hs-gamecast-dialog[data-state='closed']) {
    animation: hs-gamecast-out 180ms ease-in both;
  }

  @keyframes hs-gamecast-in {
    from {
      opacity: 0;
      transform: translate(-50%, -50%) translateX(24px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, -50%) translateX(0);
    }
  }

  @keyframes hs-gamecast-out {
    from {
      opacity: 1;
      transform: translate(-50%, -50%) translateX(0);
    }
    to {
      opacity: 0;
      transform: translate(-50%, -50%) translateX(24px);
    }
  }

  @media (max-width: 639px) {
    :global(.ui-dialog-center.hs-gamecast-dialog) {
      width: calc(100vw - 1rem) !important;
      max-width: calc(100vw - 1rem) !important;
    }
  }
</style>
