<script lang="ts">
  import { UNIVERSE_SETTING_DEFINITIONS, type UniverseSettings, type UniverseState } from '@hoop-rush/data-contracts';
  import { resolveUniverseSettings, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { tick } from 'svelte';
  import { CheckCircle2, RefreshCw, TriangleAlert, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FranchiseUniverseAutomationSettingsDialog from './FranchiseUniverseAutomationSettingsDialog.svelte';
  import FranchiseUniverseUniverseSettingsDialog from './FranchiseUniverseUniverseSettingsDialog.svelte';
  import FranchiseUniverseDraftPickTheater from './FranchiseUniverseDraftPickTheater.svelte';
  import FranchiseUniverseFrontOffice from './FranchiseUniverseFrontOffice.svelte';
  import FranchiseUniverseHistory from './FranchiseUniverseHistory.svelte';
  import FranchiseUniverseLeague from './FranchiseUniverseLeague.svelte';
  import FranchiseUniverseLiveOfferAlert from './FranchiseUniverseLiveOfferAlert.svelte';
  import FranchiseUniverseOverview from './FranchiseUniverseOverview.svelte';
  import FranchiseUniverseShellHeader from './FranchiseUniverseShellHeader.svelte';
  import FranchiseUniverseTeam from './FranchiseUniverseTeam.svelte';
  import FranchiseUniverseTradePopups from './FranchiseUniverseTradePopups.svelte';
  import FranchiseUniverseWireDrawer from './FranchiseUniverseWireDrawer.svelte';
  import type { HistorySection, LeagueSection } from './universe-league.js';
  import { useUniverseController } from './universe-context.js';
  import { revealTabPanel } from './universe-motion.js';
  import {
    brandOfRun,
    historySectionDeepLink,
    leagueSectionDeepLink,
    shellTabForControllerTab,
    themeVarsForRun,
    variantOfRun,
  } from './universe-presentation.js';
  import { primaryActionFor } from './universe-primary-action.js';

  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();

  const variant = $derived(variantOfRun(run));
  const brand = $derived(brandOfRun(run));
  const shellTab = $derived(shellTabForControllerTab(controller.activeTab));
  let lastTab = shellTab;
  $effect(() => {
    const tab = shellTab;
    if (tab === lastTab) return;
    lastTab = tab;
    void tick().then(() => revealTabPanel(`hs-hub-panel-${tab}`));
  });

  // League/History section deep-links: the legacy controller tabs 'around'
  // and 'awards' open the matching section inside the single League/History
  // tabs; every other entry leaves section choice to those components'
  // defaults. Internal section clicks flow back through onSectionChange.
  let leagueSection = $state<LeagueSection | null>(null);
  let historySection = $state<HistorySection | null>(null);
  let lastShellTab = shellTab;
  $effect(() => {
    const tab = shellTab;
    const ctrlTab = controller.activeTab;
    if (tab !== lastShellTab) {
      lastShellTab = tab;
      if (tab === 'league') {
        leagueSection = leagueSectionDeepLink(ctrlTab);
        // Entering via the 'around' alias skips the controller's standings
        // load, and the News badge reads wireFeed — warm both (cached by
        // revision, fire-and-forget).
        void controller.ensureStandings();
        void controller.ensureWire();
      }
      if (tab === 'history') historySection = historySectionDeepLink(ctrlTab);
      return;
    }
    const leagueLink = leagueSectionDeepLink(ctrlTab);
    if (leagueLink !== null) leagueSection = leagueLink;
    const historyLink = historySectionDeepLink(ctrlTab);
    if (historyLink !== null) historySection = historyLink;
  });

  $effect(() => {
    if (leagueSection === 'news') void controller.ensureWire();
  });

  const primaryAction = $derived(primaryActionFor(controller, run));

  const resolvedUniverseSettings = $derived(resolveUniverseSettings(run));
  const incomingOfferPolicyNote = $derived.by(() => {
    const policy = universeAutomationSettingsOf(run).incomingOffers;
    if (policy === 'decline-all')
      return 'Staff auto-declines every incoming offer — more attempts fill the declined log, not your decisions.';
    if (policy === 'decline-unneeded') return 'Staff declines offers that miss a roster need before you see them.';
    return 'You review every incoming offer yourself.';
  });

  async function applyUniverseSettings(draftValues: UniverseSettings): Promise<{ ok: boolean; message?: string }> {
    const current = resolvedUniverseSettings.values;
    const patch: Partial<UniverseSettings> = {};
    for (const definition of UNIVERSE_SETTING_DEFINITIONS) {
      if (definition.editPolicy !== 'editable') continue;
      const key = definition.key;
      if (draftValues[key] !== current[key]) patch[key] = draftValues[key];
    }
    if (Object.keys(patch).length === 0) return { ok: true };
    const ok = await controller.dispatch(
      { type: 'set-hot-seat-universe-settings', settings: patch },
      { busyLabel: 'Saving universe settings…' },
    );
    if (ok) return { ok: true };
    return {
      ok: false,
      message: controller.error ?? controller.notice?.text ?? 'Those settings could not be saved. Your changes are still here — try again.',
    };
  }
</script>

<div
  class="hs-hub hs-grid-safe grid w-full min-w-0 max-w-full gap-2.5 sm:gap-3 lg:gap-3.5"
  data-scenario={run.header.scenarioId ?? variant}
  data-variant={variant}
  style={themeVarsForRun(run)}
>
  <FranchiseUniverseShellHeader {run} {primaryAction} />

  {#if controller.error !== null}
    <Alert tone="danger" title={`${brand.shortLabel} action failed`}>
      {controller.error}
      {#snippet actions()}
        <Button size="sm" tone="secondary" onclick={() => void controller.load()}>
          <RefreshCw size={14} aria-hidden="true" /> Reload save
        </Button>
        <Button size="sm" tone="ghost" onclick={() => controller.clearError()}>Dismiss</Button>
      {/snippet}
    </Alert>
  {/if}

  {#if controller.notice !== null}
    <div role="status" class="hs-hub-notice hs-type-ui" data-tone={controller.notice.tone === 'negative' ? 'negative' : 'positive'}>
      {#if controller.notice.tone === 'negative'}
        <TriangleAlert size={16} class="hs-hub-notice-icon" aria-hidden="true" />
      {:else}
        <CheckCircle2 size={16} class="hs-hub-notice-icon" aria-hidden="true" />
      {/if}
      <span class="hs-hub-notice-text">{controller.notice.text}</span>
      <button type="button" class="hs-hub-notice-close" aria-label="Dismiss notification" onclick={() => controller.clearNotice()}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  {/if}

  <FranchiseUniverseLiveOfferAlert {run} />

  <div id={`hs-hub-panel-${shellTab}`} role="tabpanel" aria-labelledby={`hs-hub-tab-${shellTab}`} class="hs-tab-panel min-w-0">
    {#key shellTab}
      <div class="hs-enter min-w-0">
        {#if shellTab === 'home'}
          <FranchiseUniverseOverview {run} />
        {:else if shellTab === 'team'}
          <FranchiseUniverseTeam {run} />
        {:else if shellTab === 'office'}
          <FranchiseUniverseFrontOffice {run} />
        {:else if shellTab === 'league'}
          <FranchiseUniverseLeague {run} section={leagueSection} onSectionChange={(next) => (leagueSection = next)} />
        {:else}
          <FranchiseUniverseHistory {run} section={historySection} onSectionChange={(next) => (historySection = next)} />
        {/if}
      </div>
    {/key}
  </div>
</div>

<FranchiseUniverseWireDrawer />
<FranchiseUniverseTradePopups {run} />
<FranchiseUniverseDraftPickTheater {run} />
<FranchiseUniverseAutomationSettingsDialog {run} open={controller.settingsOpen} onOpenChange={(open) => controller.setSettingsOpen(open)} />
<FranchiseUniverseUniverseSettingsDialog
  open={controller.universeSettingsOpen}
  onOpenChange={(open) => controller.setUniverseSettingsOpen(open)}
  values={resolvedUniverseSettings.values}
  historyKnown={resolvedUniverseSettings.historyDriftKnown}
  mode="save"
  busy={controller.busy}
  {incomingOfferPolicyNote}
  zLayer="top"
  onApply={applyUniverseSettings}
/>

<style>
  /* The notice is dispatch feedback, so it renders as a fixed toast instead
     of an in-flow banner — appearing or expiring never pushes panel content
     around. The controller auto-expires it (see showNotice); the close
     button is just an early exit. The entrance keyframe carries the
     centering transform so the fill mode can't override it afterwards. */
  .hs-hub-notice {
    position: fixed;
    left: 50%;
    bottom: max(1rem, env(safe-area-inset-bottom, 0px));
    z-index: 70;
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: min(30rem, calc(100vw - 1.5rem));
    max-height: 40dvh;
    overflow-y: auto;
    padding: 0.6rem 0.55rem 0.6rem 0.8rem;
    border: 1px solid var(--hs-line-strong);
    border-radius: 0.6rem;
    background: color-mix(in oklab, var(--hs-surface-2) 92%, #000 8%);
    color: var(--hs-ink);
    line-height: 1.35;
    box-shadow: 0 18px 44px -16px rgb(0 0 0 / 0.85);
    animation: hs-hub-notice-in 260ms ease-out both;
  }
  .hs-hub-notice[data-tone='negative'] {
    border-color: rgb(239 77 77 / 0.5);
    background: color-mix(in oklab, #2a1416 88%, var(--hs-surface-2));
    color: #fecaca;
  }
  .hs-hub-notice-icon {
    flex: none;
    color: var(--hs-good);
  }
  .hs-hub-notice[data-tone='negative'] .hs-hub-notice-icon {
    color: #f87171;
  }
  .hs-hub-notice-text {
    flex: 1;
    min-width: 0;
  }
  .hs-hub-notice-close {
    display: grid;
    flex: none;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    border: 0;
    border-radius: 0.4rem;
    background: transparent;
    color: var(--hs-muted);
    cursor: pointer;
  }
  .hs-hub-notice-close:hover {
    background: rgb(243 241 235 / 0.08);
    color: var(--hs-ink);
  }
  .hs-hub-notice-close:focus-visible {
    outline: 2px solid var(--hs-select);
    outline-offset: 2px;
  }
  @keyframes hs-hub-notice-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }
  @media (max-width: 640px) {
    .hs-hub-notice {
      /* Sit above the sticky offseason progress bar on narrow screens. */
      bottom: 5.75rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .hs-hub-notice {
      animation: none;
    }
  }
</style>
