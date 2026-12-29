<script lang="ts">
  import { browser } from '$app/env';
  import { asset, resolve } from '$app/paths';
  import { page } from '$app/state';
  import { Home, Users, Swords, CircleUserRound } from '@lucide/svelte';
  import '../app.css';
  import { ModeWatcher } from 'mode-watcher';
  import ArenaSoundToggle from '#lib/components/ArenaSoundToggle.svelte';
  import BottomNav from '#lib/components/BottomNav.svelte';
  import LiteModeToggle from '#lib/components/LiteModeToggle.svelte';
  import { initArenaSoundForLiteMode } from '#lib/arena-sound.js';
  import { deferIdle, initLiteMode, isLiteMode } from '#lib/device-capabilities.js';
  import { isNavItemActive, type NavItem } from '#lib/nav-items.js';
  import { goto } from '$app/navigation';
  import { onDestroy } from 'svelte';
  import {
    LobbyCoordinator,
    setLobbyCoordinator,
  } from '#lib/features/multiplayer/lobby-context.svelte.js';
  import { multiplayerMode, modeNavigation } from '#lib/modes/catalog.js';
  let { children } = $props();
  const lobbyCoordinator = new LobbyCoordinator(async (intent) => {
    if (intent.kind === 'game') {
      if (page.params.roomId === intent.roomId) return;
      await goto(resolve(multiplayerMode(intent.gameKind).routeId, { roomId: intent.roomId }));
    } else {
      await goto(resolve(`/multiplayer?lobby=${intent.lobbyId}`));
    }
  });
  setLobbyCoordinator(lobbyCoordinator);
  onDestroy(() => lobbyCoordinator.dispose());
  const homeHref = resolve('/');
  const navItems: NavItem[] = [
    { id: 'home', label: 'Home', href: '/', icon: Home },
    { id: 'roster', label: 'Roster', href: '/roster', icon: Users },
    { id: 'multiplayer', label: 'Multiplayer', href: '/multiplayer', icon: Swords },
    { id: 'profile', label: 'Profile', href: '/profile', icon: CircleUserRound },
  ];
  const routeId = $derived(page.route.id);
  const currentMode = $derived(
    modeNavigation().find((mode) => mode.solo && routeId?.startsWith(mode.solo.href)),
  );
  const isMultiplayerLobby = $derived(routeId === '/multiplayer');
  const isHavoc = $derived(currentMode?.id === 'havoc');
  const showBottomNav = $derived(
    routeId === '/' ||
      routeId === '/roster' ||
      routeId === '/multiplayer' ||
      routeId === '/profile',
  );
  $effect(() => {
    if (!browser) return;
    initLiteMode();
    initArenaSoundForLiteMode();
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
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return;
    if (isHavoc) {
      meta.setAttribute('content', '#141b39');
    } else if (document.documentElement.classList.contains('light')) {
      meta.setAttribute('content', '#f8f7f4');
    } else {
      meta.setAttribute('content', '#0f1115');
    }
  });
</script>

<svelte:window
  onfocus={() => lobbyCoordinator.refresh()}
  ononline={() => lobbyCoordinator.refresh()}
/>

<svelte:head>
  <meta name="color-scheme" content="dark light" />
  <title>Hoop Rush — make yours never</title>
</svelte:head>

<ModeWatcher />

<header class="border-b border-border/70" class:havoc-theme={isHavoc} class:havoc-header={isHavoc}>
  <div class="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-3 sm:px-6">
    <a
      href={homeHref}
      class="flex items-center gap-2.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <img
        src={asset('app-icon-96.png')}
        alt=""
        class="h-9 w-9 rounded-lg object-contain"
        width="36"
        height="36"
        fetchpriority="high"
        decoding="async"
      />
      <span class="font-display text-2xl font-extrabold tracking-tight">
        Hoop <span class="text-primary">Rush</span>
      </span>
    </a>
    <div class="flex shrink-0 items-center gap-2">
      <ArenaSoundToggle />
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
              class="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring {active
                ? 'bg-primary text-primary-foreground'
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
  .havoc-header {
    background: var(--h-ink);
    border-color: var(--h-line);
    color: var(--h-paper);
  }
  .havoc-main {
    background: var(--h-ink);
  }
</style>
