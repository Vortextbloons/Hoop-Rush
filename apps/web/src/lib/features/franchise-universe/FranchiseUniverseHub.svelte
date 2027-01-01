<script lang="ts">
  import { UNIVERSE_SETTING_DEFINITIONS, type UniverseSettings, type UniverseState } from '@hoop-rush/data-contracts';
  import { resolveUniverseSettings, universeAutomationSettingsOf } from '@hoop-rush/engine';
  import { tick, type Component } from 'svelte';
  import { Play, RefreshCw, X } from '@lucide/svelte';
  import Alert from '#lib/components/ui/Alert.svelte';
  import Button from '#lib/components/ui/Button.svelte';
  import IconButton from '#lib/components/ui/IconButton.svelte';
  import FranchiseUniverseAutomationSettingsDialog from './FranchiseUniverseAutomationSettingsDialog.svelte';
  import UniverseSettingsDialog from './settings/UniverseSettingsDialog.svelte';
  import FranchiseUniverseDraftPickTheater from './FranchiseUniverseDraftPickTheater.svelte';
  import FranchiseUniverseLiveOfferAlert from './FranchiseUniverseLiveOfferAlert.svelte';
  import FranchiseUniverseNotice from './FranchiseUniverseNotice.svelte';
  import FranchiseUniverseMobileNav from './FranchiseUniverseMobileNav.svelte';
  import FranchiseUniverseOverview from './FranchiseUniverseOverview.svelte';
  import FranchiseUniversePlayerProfileDialog from './FranchiseUniversePlayerProfileDialog.svelte';
  import FranchiseUniverseSearchPalette from './FranchiseUniverseSearchPalette.svelte';
  import FranchiseUniverseShellHeader from './FranchiseUniverseShellHeader.svelte';
  import FranchiseUniverseTeam from './FranchiseUniverseTeam.svelte';
  import FranchiseUniverseTradePopups from './FranchiseUniverseTradePopups.svelte';
  import FranchiseUniverseRetiredProfileDialog from './FranchiseUniverseRetiredProfileDialog.svelte';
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
  // Preserve per-destination scroll position (and the existing
  // subsection via controller state) when leaving and returning.
  const scrollByTab = new Map<string, number>();
  let lastTab = shellTab;
  $effect(() => {
    const tab = shellTab;
    if (tab === lastTab) return;
    scrollByTab.set(lastTab, window.scrollY);
    lastTab = tab;
    void tick().then(() => {
      revealTabPanel(`hs-hub-panel-${tab}`);
      const restoreY = scrollByTab.get(tab);
      if (restoreY !== undefined) window.scrollTo({ top: restoreY, behavior: 'auto' });
    });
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
        applyLeagueDeepLink(ctrlTab);
        // Entering via the 'around' alias skips the controller's standings
        // load — warm the standings query (cached by revision).
        void controller.ensureStandings();
      }
      if (tab === 'history') historySection = historySectionDeepLink(ctrlTab);
      return;
    }
    applyLeagueDeepLink(ctrlTab);
    const historyLink = historySectionDeepLink(ctrlTab);
    if (historyLink !== null) historySection = historyLink;
  });

  // The legacy News destination is the full Wire page now: deep links land
  // there directly.
  function applyLeagueDeepLink(ctrlTab: typeof controller.activeTab): void {
    const link = leagueSectionDeepLink(ctrlTab);
    if (link === 'news') {
      controller.setTab('wire');
      leagueSection = 'standings';
    } else if (link !== null) {
      leagueSection = link;
    }
  }

  // Explicit section requests (search's "view all players") win over the
  // deep-link defaults above.
  $effect(() => {
    const requested = controller.consumeLeagueSectionRequest();
    if (requested === 'standings' || requested === 'schedule' || requested === 'players' || requested === 'playoffs') {
      leagueSection = requested;
    }
  });

  const inspectedPlayer = $derived.by(() => {
    const id = controller.inspectedPlayerId;
    if (id === null) return null;
    return [...run.players, ...run.freeAgentPlayers].find((player) => player.playerId === id) ?? null;
  });
  const inspectedRetired = $derived.by(() => {
    const id = controller.inspectedRetiredPlayerId;
    if (id === null) return null;
    return (run.retiredPlayers ?? []).find((record) => record.playerId === id) ?? null;
  });

  function onHubKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      controller.setSearchOpen(!controller.searchOpen);
      return;
    }
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable === true) return;
    event.preventDefault();
    controller.setSearchOpen(true);
  }

  $effect(() => {
    if (leagueSection === 'news') void controller.ensureWire();
  });

  const primaryAction = $derived(primaryActionFor(controller, run));

  // Heavy destinations load on first visit instead of taxing the initial
  // route chunk; Home/Roster/Coaching stay eager. Components cache after
  // their first load for the rest of the session.
  type LazyTabComponent = Component<Record<string, unknown>>;
  const lazyTabLoaders: Partial<Record<string, () => Promise<{ default: LazyTabComponent }>>> = {
    trades: () => import('./FranchiseUniverseTradeRoom.svelte') as Promise<{ default: LazyTabComponent }>,
    'front-office': () => import('./FranchiseUniverseFrontOffice.svelte') as Promise<{ default: LazyTabComponent }>,
    league: () => import('./FranchiseUniverseLeague.svelte') as Promise<{ default: LazyTabComponent }>,
    stats: () => import('./FranchiseUniverseStats.svelte') as Promise<{ default: LazyTabComponent }>,
    wire: () => import('./FranchiseUniverseWirePage.svelte') as Promise<{ default: LazyTabComponent }>,
    history: () => import('./FranchiseUniverseHistory.svelte') as Promise<{ default: LazyTabComponent }>,
  };
  let lazyTabComponents = $state<Partial<Record<string, LazyTabComponent>>>({});
  $effect(() => {
    const loader = lazyTabLoaders[shellTab];
    if (loader === undefined || lazyTabComponents[shellTab] !== undefined) return;
    let cancelled = false;
    void loader().then((module) => {
      if (!cancelled) lazyTabComponents = { ...lazyTabComponents, [shellTab]: module.default };
    });
    return () => {
      cancelled = true;
    };
  });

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

  <FranchiseUniverseNotice
    notice={controller.notice}
    onDismiss={() => controller.clearNotice()}
    primaryActionLabel={controller.noticePrimaryAction?.label}
    onPrimaryAction={controller.noticePrimaryAction === null ? undefined : () => controller.noticePrimaryAction?.run()}
    resumeLabel={controller.pendingResumeTargetSlot !== null && controller.notice?.level === 'decision'
      ? `Resume sim to G${String(controller.pendingResumeTargetSlot)}`
      : undefined}
    onResumeSim={() => void controller.resumePendingSim()}
    onHoldChange={(held) => (held ? controller.pauseNoticeTimer() : controller.resumeNoticeTimer())}
  />

  <FranchiseUniverseLiveOfferAlert {run} />

  {#if controller.pendingResumeTargetSlot !== null && controller.notice === null}
    <div class="hs-resume-chip" role="status">
      <span class="hs-resume-chip-text">Paused sim · target G{String(controller.pendingResumeTargetSlot)}</span>
      <Button size="sm" tone="primary" onclick={() => void controller.resumePendingSim()}>
        <Play size={13} aria-hidden="true" /> Resume
      </Button>
      <IconButton label="Discard paused simulation target" size="sm" onclick={() => controller.discardResumeTarget()}>
        <X size={13} aria-hidden="true" />
      </IconButton>
    </div>
  {/if}

  <div id={`hs-hub-panel-${shellTab}`} role="tabpanel" aria-labelledby={`hs-hub-tab-${shellTab}`} class="hs-tab-panel min-w-0">
    {#key shellTab}
      <div class="hs-enter min-w-0">
        {#if shellTab === 'home'}
          <FranchiseUniverseOverview {run} />
        {:else if shellTab === 'roster'}
          <FranchiseUniverseTeam {run} destination="roster" />
        {:else if shellTab === 'coaching'}
          <FranchiseUniverseTeam {run} destination="coaching" />
        {:else if shellTab === 'trades'}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const TradeRoom = lazyTabComponents[shellTab]}
            <TradeRoom {run} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading trade room…</p>
          {/if}
        {:else if shellTab === 'front-office'}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const FrontOffice = lazyTabComponents[shellTab]}
            <FrontOffice {run} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading front office…</p>
          {/if}
        {:else if shellTab === 'league'}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const League = lazyTabComponents[shellTab]}
            <League {run} section={leagueSection} onSectionChange={(next: LeagueSection | null) => (leagueSection = next)} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading league…</p>
          {/if}
        {:else if shellTab === 'stats'}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const Stats = lazyTabComponents[shellTab]}
            <Stats {run} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading stats…</p>
          {/if}
        {:else if shellTab === 'wire'}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const WirePage = lazyTabComponents[shellTab]}
            <WirePage {run} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading wire…</p>
          {/if}
        {:else}
          {#if lazyTabComponents[shellTab] !== undefined}
            {@const History = lazyTabComponents[shellTab]}
            <History {run} section={historySection} onSectionChange={(next: HistorySection | null) => (historySection = next)} />
          {:else}
            <p class="hs-type-ui m-0 text-[var(--hs-muted)]" role="status">Loading history…</p>
          {/if}
        {/if}
      </div>
    {/key}
  </div>
</div>

<svelte:window onkeydown={onHubKeydown} />

<FranchiseUniverseMobileNav {run} />
<FranchiseUniverseSearchPalette {run} />
<FranchiseUniversePlayerProfileDialog {run} player={inspectedPlayer} onClose={() => controller.closePlayerProfile()} />
<FranchiseUniverseRetiredProfileDialog {run} record={inspectedRetired} onClose={() => controller.closeRetiredProfile()} />
<FranchiseUniverseTradePopups {run} />
<FranchiseUniverseDraftPickTheater {run} />
<FranchiseUniverseAutomationSettingsDialog {run} open={controller.settingsOpen} onOpenChange={(open) => controller.setSettingsOpen(open)} />
<UniverseSettingsDialog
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

<style>
  /* Resume chip: independent of notice state, docked above the measured
     bottom chrome so it survives trade confirmations and tab switches.
     (Page bottom clearance itself comes from the mode page's
     --bottom-chrome-height padding — no duplicate hub padding.) */
  .hs-resume-chip {
    position: fixed;
    right: 0.75rem;
    bottom: calc(max(var(--bottom-chrome-height, 0px), env(safe-area-inset-bottom, 0px)) + var(--sticky-control-height, 0px) + 0.75rem);
    z-index: var(--hs-z-toast, 70);
    display: flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.35rem 0.4rem 0.35rem 0.8rem;
    border: 1px solid var(--hs-line);
    border-radius: 999px;
    background: var(--hs-surface-2);
    box-shadow: var(--hs-shadow-panel);
    color: var(--hs-ink);
  }
  .hs-resume-chip-text {
    font-size: 0.82rem;
    font-weight: 600;
    white-space: nowrap;
  }
</style>
