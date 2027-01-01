<script lang="ts">
  import type { UniverseState } from '@hoop-rush/data-contracts';
  import {
    ArrowLeftRight,
    Briefcase,
    ClipboardList,
    FolderOpen,
    Home,
    Menu,
    Newspaper,
    ScrollText,
    Search,
    SlidersHorizontal,
    Trophy,
    Users,
  } from '@lucide/svelte';
  import DialogShell from '#lib/components/DialogShell.svelte';
  import { useUniverseController } from './universe-context.js';
  import { liveUniverseIncomingOffers } from './universe-trade-pieces.ts';
  import { offseasonSectionLabelForPhase, shellTabForControllerTab } from './universe-presentation.js';

  type NavIcon = typeof Home;

  /**
   * Phone navigation: a persistent bottom bar (Home · Roster · Trades ·
   * League · More) instead of squeezing eight destinations into the header.
   * During the offseason the Trades slot names the current activity
   * (Draft / Free agency / Progression) since the deadline is shut anyway.
   * More opens a sheet with every remaining destination and save controls.
   */
  let { run }: { run: UniverseState } = $props();

  const controller = useUniverseController();
  const shellTab = $derived(shellTabForControllerTab(controller.activeTab));
  const inOffseasonPhase = $derived(
    run.phase === 'lottery-and-draft' ||
      run.phase === 'options-extensions-fa' ||
      run.phase === 'progression-and-retirements' ||
      run.phase === 'next-season-setup',
  );
  const contextualLabel = $derived(offseasonSectionLabelForPhase(run.phase));
  const liveOfferCount = $derived(liveUniverseIncomingOffers(run).length);
  const wireBadgeCount = $derived(controller.wireUnreadCount);

  let moreOpen = $state(false);

  interface NavItem {
    readonly label: string;
    readonly icon: NavIcon;
    readonly active: boolean;
    readonly badge: string | null;
    readonly run: () => void;
  }

  const primaryItems = $derived.by((): readonly NavItem[] => {
    const items: NavItem[] = [
      { label: 'Home', icon: Home, active: shellTab === 'home', badge: null, run: () => controller.setTab('home') },
      { label: 'Roster', icon: Users, active: shellTab === 'roster', badge: null, run: () => controller.openTeam('roster') },
    ];
    if (inOffseasonPhase) {
      items.push({
        label: contextualLabel,
        icon: Briefcase,
        active: shellTab === 'front-office' && controller.frontOfficeSection === 'transition',
        badge: '!',
        run: () => controller.openFrontOffice('transition'),
      });
    } else {
      items.push({
        label: 'Trades',
        icon: ArrowLeftRight,
        active: shellTab === 'trades',
        badge: liveOfferCount > 0 ? String(liveOfferCount) : null,
        run: () => controller.openFrontOffice('trade'),
      });
    }
    items.push({ label: 'League', icon: Trophy, active: shellTab === 'league', badge: null, run: () => controller.setTab('league') });
    return items;
  });

  const moreItems: readonly {
    readonly label: string;
    readonly hint: string;
    readonly icon: NavIcon;
    readonly run: (close: () => void) => void;
  }[] = [
    {
      label: 'Coaching',
      hint: 'Rotation, game plan, development, staff',
      icon: ClipboardList,
      run: (close) => {
        controller.openTeam('rotation');
        close();
      },
    },
    {
      label: 'Front Office',
      hint: 'Cap, assets, roster moves, offseason desk',
      icon: Briefcase,
      run: (close) => {
        controller.openFrontOffice('assets');
        close();
      },
    },
    {
      label: 'Stats',
      hint: 'Leaders, record book, award races',
      icon: ScrollText,
      run: (close) => {
        controller.setTab('stats');
        close();
      },
    },
    {
      label: 'History',
      hint: 'Champions, awards, franchise legacy',
      icon: ScrollText,
      run: (close) => {
        controller.setTab('history');
        close();
      },
    },
    {
      label: 'Search players',
      hint: 'Find anyone in the league',
      icon: Search,
      run: (close) => {
        close();
        controller.setSearchOpen(true);
      },
    },
    {
      label: 'Wire',
      hint: 'Around-the-league buzz',
      icon: Newspaper,
      run: (close) => {
        close();
        controller.setTab('wire');
      },
    },
    {
      label: 'Trades',
      hint: 'Trade builder and offers',
      icon: ArrowLeftRight,
      run: (close) => {
        controller.openFrontOffice('trade');
        close();
      },
    },
    {
      label: 'Settings',
      hint: 'Staff, trade desk, and display',
      icon: SlidersHorizontal,
      run: (close) => {
        close();
        controller.setSettingsOpen(true);
      },
    },
    {
      label: 'Saves',
      hint: 'Back to the save shelf',
      icon: FolderOpen,
      run: (close) => {
        close();
        controller.backToShelf();
      },
    },
  ];
</script>

<nav class="hs-mobile-nav" aria-label="Franchise destinations">
  {#each primaryItems as item (item.label)}
    {@const Icon = item.icon}
    <button
      type="button"
      class="hs-mobile-nav-item"
      data-active={item.active ? 'true' : undefined}
      aria-current={item.active ? 'page' : undefined}
      onclick={item.run}
    >
      <span class="hs-mobile-nav-icon">
        <Icon size={20} aria-hidden="true" />
        {#if item.badge !== null}
          <span class="hs-mobile-nav-badge">{item.badge}</span>
        {/if}
      </span>
      <span class="hs-mobile-nav-label">{item.label}</span>
    </button>
  {/each}
  <button
    type="button"
    class="hs-mobile-nav-item"
    data-active={moreOpen ? 'true' : undefined}
    aria-haspopup="dialog"
    aria-expanded={moreOpen}
    onclick={() => (moreOpen = true)}
  >
    <span class="hs-mobile-nav-icon">
      <Menu size={20} aria-hidden="true" />
      {#if wireBadgeCount > 0}
        <span class="hs-mobile-nav-badge">{wireBadgeCount}</span>
      {/if}
    </span>
    <span class="hs-mobile-nav-label">More</span>
  </button>
</nav>

<DialogShell
  open={moreOpen}
  onOpenChange={(open) => (moreOpen = open)}
  layout="sheet"
  size="lg"
  grabHandle
  contentClass="hs-dialog hs-theme hs-mobile-more"
  overlayClass="hs-dialog-overlay"
  closeLabel="Close more destinations"
>
  {#snippet header()}
    <div class="min-w-0">
      <p class="m-0 text-xs font-semibold text-[var(--hs-muted)]">Everywhere else</p>
      <h3 class="m-0 font-display text-xl leading-tight font-extrabold break-words uppercase">More</h3>
    </div>
  {/snippet}
  <div class="hs-mobile-more-list">
    {#each moreItems as item (item.label)}
      {@const Icon = item.icon}
      <button type="button" class="hs-mobile-more-row" onclick={() => item.run(() => (moreOpen = false))}>
        <span class="hs-mobile-more-icon" aria-hidden="true"><Icon size={19} /></span>
        <span class="min-w-0">
          <strong class="block text-[var(--hs-ink)] hs-type-body font-bold leading-tight">{item.label}</strong>
          <span class="block text-xs text-[var(--hs-muted)] leading-snug">{item.hint}</span>
        </span>
        {#if item.label === 'Wire' && wireBadgeCount > 0}
          <span class="hs-mobile-nav-badge hs-mobile-more-badge">{wireBadgeCount}</span>
        {/if}
      </button>
    {/each}
  </div>
</DialogShell>

<style>
  .hs-mobile-nav {
    position: fixed;
    inset-inline: 0;
    bottom: 0;
    z-index: 45;
    display: none;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    border-top: 1px solid var(--hs-line);
    background: color-mix(in oklab, var(--hs-surface-1) 92%, transparent);
    backdrop-filter: blur(10px);
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .hs-mobile-nav-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    min-height: 3.6rem;
    border: 0;
    background: transparent;
    color: var(--hs-dim);
    cursor: pointer;
    padding: 0.45rem 0.2rem 0.35rem;
    font: inherit;
  }
  .hs-mobile-nav-item[data-active='true'] {
    color: var(--hs-ink);
  }
  .hs-mobile-nav-item[data-active='true'] .hs-mobile-nav-icon {
    color: var(--hs-rim-text);
  }
  .hs-mobile-nav-icon {
    position: relative;
    display: inline-grid;
    place-items: center;
  }
  .hs-mobile-nav-badge {
    position: absolute;
    top: -0.35rem;
    right: -0.7rem;
    display: inline-grid;
    place-items: center;
    min-width: 1.05rem;
    height: 1.05rem;
    padding: 0 0.22rem;
    border-radius: 999px;
    background: var(--hs-select);
    color: var(--hs-select-ink);
    font-family: var(--hs-font-mono);
    font-size: 0.56rem;
    font-weight: 800;
  }
  .hs-mobile-nav-label {
    font-size: 0.62rem;
    font-weight: 700;
    letter-spacing: 0.02em;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hs-mobile-more-list {
    display: grid;
    gap: 0.25rem;
  }
  .hs-mobile-more-row {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    width: 100%;
    min-height: 3.25rem;
    border: 0;
    border-bottom: 1px solid var(--hs-line-soft);
    background: transparent;
    color: var(--hs-ink);
    cursor: pointer;
    text-align: left;
    padding: 0.5rem 0.35rem;
    font: inherit;
  }
  .hs-mobile-more-row:hover {
    background: rgb(243 241 235 / 0.04);
  }
  .hs-mobile-more-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 2.4rem;
    height: 2.4rem;
    border: 1px solid var(--hs-line);
    border-radius: 0.6rem;
    color: var(--hs-rim-text);
    background: rgb(8 10 14 / 0.45);
  }
  .hs-mobile-more-badge {
    position: static;
    margin-left: auto;
  }
  @media (max-width: 767px) {
    .hs-mobile-nav {
      display: grid;
    }
  }
</style>
