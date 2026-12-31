<script lang="ts">
  import { browser } from '$app/env';
  import { asset, resolve } from '$app/paths';
  import { page } from '$app/state';
  import { resolveDynamicPath } from '#lib/paths.js';
  import { ArrowLeft, Camera, Home, Users, Swords, CircleUserRound } from '@lucide/svelte';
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
    { id: 'creator', label: 'Creator', href: '/creator', icon: Camera },
  ];
  const routeId = $derived(page.route.id);
  type ShellMode = 'default' | 'rewrite' | 'havoc' | 'hotseat';
  const MODE_THEME_COLORS: Record<ShellMode, string> = {
    default: '#0f1115',
    rewrite: '#0c0d11',
    havoc: '#141b39',
    hotseat: '#090b0f',
  };
  function shellModeForRoute(id: string | null): ShellMode {
    if (id?.startsWith('/havoc')) return 'havoc';
    if (id?.startsWith('/rewrite')) return 'rewrite';
    if (id?.startsWith('/hot-seat') || id?.startsWith('/franchise-universe')) return 'hotseat';
    return 'default';
  }
  const shellMode = $derived(shellModeForRoute(routeId));
  const isHavoc = $derived(shellMode === 'havoc');
  const isMultiplayerLobby = $derived(routeId === '/multiplayer');
  // MyNBA / Hot Seat run full-bleed with their own chrome (back-to-modes link
  // and lite toggle live in the mode shell header), so the global app bar
  // steps aside.
  const isUniverseRoute = $derived(routeId === '/hot-seat' || routeId === '/franchise-universe');
  const showBottomNav = $derived(
    routeId === '/' ||
      routeId === '/roster' ||
      routeId === '/multiplayer' ||
      routeId === '/profile' ||
      routeId === '/creator',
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

{#if !isUniverseRoute}
  <header
    class="app-header sticky top-0 z-30 border-b"
    style="padding-top: env(safe-area-inset-top, 0px)"
    class:havoc-theme={isHavoc}
    class:havoc-header={isHavoc}
    data-shell-mode={shellMode}
  >
    <div
      class="mx-auto flex h-[var(--ui-header-height,3.5rem)] w-full max-w-[var(--shell-max-width,80rem)] items-center justify-between px-3.5 sm:px-6 md:h-[var(--ui-header-height-desktop,4rem)]"
    >
      <div class="flex min-w-0 items-center gap-1 sm:gap-2.5">
        {#if !showBottomNav}
          <a
            href={homeHref}
            aria-label="Back to modes"
            class="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-[var(--ui-control-radius-sm,0.5rem)] px-1 text-muted-foreground outline-none transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
          >
            <ArrowLeft class="h-4 w-4" aria-hidden="true" />
            <span class="hidden font-mono text-xs font-bold tracking-wide uppercase sm:inline">
              Modes
            </span>
          </a>
        {/if}
        <a
          href={homeHref}
          class="flex min-w-0 items-center gap-2 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-2.5"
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
          <span
            class="truncate font-display text-xl font-extrabold tracking-tight uppercase md:text-2xl"
          >
            Hoop <span class="text-primary">Rush</span>
          </span>
        </a>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <LiteModeToggle />
        {#if showBottomNav}
          <nav aria-label="Main navigation" class="hidden items-center gap-1 md:flex">
            {#each navItems as item (item.id)}
              {@const active = isActive(item)}
              <!-- eslint-disable svelte/no-navigation-without-resolve -- dynamic nav href, resolved by resolveDynamicPath -->
              <a
                href={resolveDynamicPath(item.href ?? '/')}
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
{/if}

<main class="min-w-0 overflow-x-clip" class:havoc-theme={isHavoc} class:havoc-main={isHavoc}>
  {@render children()}
</main>

{#if showBottomNav}
  <BottomNav items={navItems} label="Main navigation" onNavigate={warmForRoster} />
{/if}

<style>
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
