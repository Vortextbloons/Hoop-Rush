<script lang="ts">
  import { browser } from '$app/env';
  import { asset, resolve } from '$app/paths';
  import { page } from '$app/state';
  import { Home, Users, Swords, CircleUserRound } from '@lucide/svelte';
  import '../app.css';
  import BottomNav from '#lib/components/BottomNav.svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import { deferIdle, initLiteMode, isLiteMode } from '#lib/device-capabilities.js';
  import { isNavItemActive, type NavItem } from '#lib/nav-items.js';
  let { children } = $props();
  const homeHref = resolve('/');
  const navItems: NavItem[] = [
    { id: 'home', label: 'Home', href: '/', icon: Home },
    { id: 'roster', label: 'Roster', href: '/roster', icon: Users },
    { id: 'multiplayer', label: 'Multiplayer', href: '/multiplayer', icon: Swords },
    { id: 'profile', label: 'Profile', href: '/profile', icon: CircleUserRound },
  ];
  const routeId = $derived(page.route.id);
  /*
   * Shell theme contract: only Rewrite (broadcast) and Havoc (navy/gold/pink)
   * override the default orange app theme. Setting html[data-mode] switches
   * body/header/scrollbar/focus-ring tokens for the whole shell at once.
   */
  type ShellMode = 'default' | 'rewrite' | 'havoc';
  const MODE_THEME_COLORS: Record<ShellMode, string> = {
    default: '#0f1115',
    rewrite: '#0c0d11',
    havoc: '#141b39',
  };
  function shellModeForRoute(id: string | null): ShellMode {
    if (id?.startsWith('/havoc')) return 'havoc';
    if (id?.startsWith('/rewrite')) return 'rewrite';
    return 'default';
  }
  const shellMode = $derived(shellModeForRoute(routeId));
  const isHavoc = $derived(shellMode === 'havoc');
  const isMultiplayerLobby = $derived(routeId === '/multiplayer');
  const showBottomNav = $derived(
    routeId === '/' ||
      routeId === '/roster' ||
      routeId === '/multiplayer' ||
      routeId === '/profile',
  );
  $effect(() => {
    if (!browser) return;
    initLiteMode();
  });
  $effect(() => {
    if (!browser || isMultiplayerLobby || routeId === '/') return;
    if (isLiteMode()) return;
    deferIdle(() => {
      void import('#lib/data.js').then(({ warmManifest }) => warmManifest());
    });
  });
  function isActive(item: NavItem): boolean {
    return isNavItemActive(item, routeId);
  }
  function warmForRoster(itemId: string): void {
    if (isLiteMode()) return;
    if (itemId === 'roster') {
      void import('#lib/data.js').then(({ warmPlayersIndex }) => warmPlayersIndex());
    }
  }
  $effect(() => {
    if (!browser) return;
    document.documentElement.dataset.mode = shellMode;
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', MODE_THEME_COLORS[shellMode]);
  });
</script>

<svelte:head>
  <meta name="color-scheme" content="dark" />
  <title>Hoop Rush | make yours never</title>
</svelte:head>

<header
  class="app-header border-b"
  class:havoc-theme={isHavoc}
  class:havoc-header={isHavoc}
  data-shell-mode={shellMode}
>
  <div
    class="mx-auto flex h-[var(--ui-header-height,3.5rem)] w-full max-w-[var(--shell-max-width,80rem)] items-center justify-between px-3.5 sm:px-6 md:h-[var(--ui-header-height-desktop,4rem)]"
  >
    <a
      href={homeHref}
      class="flex items-center gap-2.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img
        src={asset('app-icon-96.png')}
        alt=""
        class="h-8 w-8 rounded-[var(--ui-control-radius-sm,0.5rem)] object-contain md:h-9 md:w-9"
        width="36"
        height="36"
        fetchpriority="high"
        decoding="async"
      />
      <span class="font-display text-xl font-extrabold tracking-tight uppercase md:text-2xl">
        Hoop <span class="text-primary">Rush</span>
      </span>
    </a>
    <div class="flex shrink-0 items-center gap-2">
      <LiteModeToggle />
      {#if showBottomNav}
        <nav aria-label="Main navigation" class="hidden items-center gap-1 md:flex">
          {#each navItems as item (item.id)}
            {@const active = isActive(item)}
            <a
              href={resolve(item.href as any)}
              aria-current={active ? 'page' : undefined}
              onpointerenter={() => warmForRoster(item.id)}
              onfocus={() => warmForRoster(item.id)}
              class="inline-flex min-h-[var(--ui-control-height-sm,2.25rem)] items-center gap-2 rounded-[var(--ui-control-radius,0.625rem)] px-4 py-1.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring {active
                ? 'bg-[var(--ui-active-bg)] text-[var(--ui-active-fg)]'
                : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}"
            >
              <item.icon class="h-4 w-4 shrink-0" />
              {item.label}
            </a>
          {/each}
        </nav>
      {/if}
    </div>
  </div>
</header>

<main class="min-w-0 overflow-x-clip" class:havoc-theme={isHavoc} class:havoc-main={isHavoc}>
  {@render children()}
</main>

{#if showBottomNav}
  <BottomNav items={navItems} label="Main navigation" onNavigate={warmForRoster} />
{/if}

<style>
  /* Shell chrome follows the active mode skin (default orange, Rewrite
     broadcast, or Havoc navy) through the shared color tokens. */
  .app-header {
    background: var(--color-background);
    border-color: var(--color-line-soft);
  }
  .havoc-header {
    background: var(--h-ink);
    border-color: var(--h-line);
    color: var(--h-paper);
  }
  .havoc-main {
    background: var(--h-ink);
  }
</style>
