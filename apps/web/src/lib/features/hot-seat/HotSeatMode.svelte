<script lang="ts">
  import { onMount } from 'svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import LoadingState from '#lib/components/ui/LoadingState.svelte';
  import PageShell from '#lib/components/ui/PageShell.svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import HotSeatArenaBackdrop from './HotSeatArenaBackdrop.svelte';
  import HotSeatGamecast from './HotSeatGamecast.svelte';
  import HotSeatAwardsNight from './HotSeatAwardsNight.svelte';
  import HotSeatEntry from './HotSeatEntry.svelte';
  import HotSeatHub from './HotSeatHub.svelte';
  import HotSeatReport from './HotSeatReport.svelte';
  import { HotSeatController } from './hot-seat-controller.svelte.js';
  import { themeVarsForScenario } from './hot-seat-presentation.js';
  import './hot-seat.css';

  let controller = $state.raw<HotSeatController | null>(null);
  let startupError = $state<string | null>(null);

  onMount(() => {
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

  const activeRun = $derived(controller?.run ?? null);
  const activeScenarioId = $derived(
    activeRun?.header.scenarioId ?? controller?.selectedScenarioId ?? 'okc-2012',
  );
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

<PageShell
  as="section"
  width="full"
  padding="none"
  class="hs-mode-page px-2.5 pt-2.5 pb-[calc(var(--bottom-chrome-height,0px)+1.5rem)] sm:px-4 sm:pt-3 md:px-6 md:pb-12"
>
  <div
    class="hs-root hs-shell"
    data-scenario={activeScenarioId}
    style={themeVarsForScenario(activeScenarioId)}
  >
    <HotSeatArenaBackdrop mode={backdropMode} />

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
              title="Opening Hot Seat"
              message="Loading saved franchise state and records."
            />
          </div>
        {:else if controller.error !== null && activeRun === null && controller.viewMode !== 'shelf'}
          <Alert tone="danger" title="Hot Seat failed to load">
            {controller.error}
            {#snippet actions()}
              <Button size="sm" tone="secondary" onclick={() => void controller?.load()}
                >Retry</Button
              >
            {/snippet}
          </Alert>
        {:else if controller.viewMode === 'report' && activeRun !== null}
          <HotSeatReport
            {controller}
            run={activeRun}
            onBackToShelf={() => controller?.backToShelf()}
            onReplay={() =>
              void controller?.startScenario(
                (activeRun.header.scenarioId ?? 'okc-2012') as
                  'okc-2012' | 'phi-2013' | 'bkn-2013' | 'sas-2023',
                true,
              )}
            onReturnToHub={() => controller?.openActiveRun()}
          />
        {:else if controller.viewMode === 'hub' && activeRun !== null}
          <HotSeatHub {controller} run={activeRun} />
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
              overlayClass="hs-dialog-overlay"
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
        {:else}
          <HotSeatEntry
            {activeRun}
            selectedId={controller.selectedScenarioId}
            records={controller.records}
            busy={controller.busy}
            onSelect={(id) => controller?.selectScenario(id)}
            onStart={(id, replace) => void controller?.startScenario(id, replace)}
            onResume={() => controller?.openActiveRun()}
            onOpenFrozenReport={() => controller?.openFrozenReport()}
          />
        {/if}
      </div>
    {/key}
  </div>
</PageShell>

<style>
  /* GameCast needs room for two box-score panels; widen past the xl dialog
     cap while keeping the usual viewport gutters and scroll behavior. */
  :global(.ui-dialog-center.hs-gamecast-dialog) {
    width: min(68rem, calc(100vw - 2rem)) !important;
    max-width: min(68rem, calc(100vw - 2rem)) !important;
    max-height: 92dvh;
  }
</style>
