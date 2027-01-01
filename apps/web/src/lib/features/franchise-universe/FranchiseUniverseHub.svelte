<script lang="ts">
  import { UNIVERSE_SETTING_DEFINITIONS, type UniverseSettings, type UniverseState } from '@hoop-rush/data-contracts';
  import { resolveUniverseSettings, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { tick } from 'svelte';
  import { RefreshCw } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import FranchiseUniverseAutomationSettingsDialog from './FranchiseUniverseAutomationSettingsDialog.svelte';
  import FranchiseUniverseUniverseSettingsDialog from './FranchiseUniverseUniverseSettingsDialog.svelte';
  import FranchiseUniverseDraftPickTheater from './FranchiseUniverseDraftPickTheater.svelte';
  import FranchiseUniverseFrontOffice from './FranchiseUniverseFrontOffice.svelte';
  import FranchiseUniverseHistory from './FranchiseUniverseHistory.svelte';
  import FranchiseUniverseLeague from './FranchiseUniverseLeague.svelte';
  import FranchiseUniverseLiveOfferAlert from './FranchiseUniverseLiveOfferAlert.svelte';
  import FranchiseUniverseNotice from './FranchiseUniverseNotice.svelte';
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
  const settingsLocked = $derived(run.challenge !== undefined);
  const incomingOfferPolicyNote = $derived.by(() => {
    const policy = universeAutomationSettingsOf(run).incomingOffers;
    if (policy === 'decline-all')
      return 'Staff auto-declines every incoming offer — more attempts fill the declined log, not your decisions.';
    if (policy === 'decline-unneeded') return 'Staff declines offers that miss a roster need before you see them.';
    return 'You review every incoming offer yourself.';
  });

  async function applyUniverseSettings(draftValues: UniverseSettings): Promise<{ ok: boolean; message?: string }> {
    if (settingsLocked) return { ok: false, message: 'Rebuild Rush locks its gameplay modifiers for this challenge.' };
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

  <FranchiseUniverseNotice notice={controller.notice} onDismiss={() => controller.clearNotice()} />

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
  locked={settingsLocked}
  {incomingOfferPolicyNote}
  zLayer="top"
  onApply={applyUniverseSettings}
/>
