<script lang="ts">
  import { onMount } from 'svelte';
  import { asset, resolve } from '$app/paths';
  import { page } from '$app/state';
  import { CircleUserRound, Home, Save, Swords, Trophy, Users, Wrench, History } from '@lucide/svelte';
  import '../app.css';
  import Badge from '#lib/components/ui/Badge.svelte';
  import { EDITION_TITLE } from '#lib/edition.ts';
  import { resolveDynamicPath } from '#lib/paths.ts';
  import { modeByHref } from '#lib/modes/catalog.ts';
  import { readEditionText } from '#lib/saves/storage.ts';

  let { children } = $props();

  onMount(() => {
    try {
      const root = document.documentElement;
      if (readEditionText('settings:lite-mode') === 'true') {
        root.dataset.lite = 'true';
      } else {
        delete root.dataset.lite;
      }
      const storedMotion = readEditionText('settings:reduced-motion');
      const reducedMotion = storedMotion !== null ? storedMotion === 'true' : window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reducedMotion) {
        root.dataset.reducedMotion = 'true';
        root.classList.add('reduced-motion');
      } else {
        delete root.dataset.reducedMotion;
        root.classList.remove('reduced-motion');
      }
    } catch {
      // Display preferences are best-effort; a blocked store just keeps defaults.
    }
  });

  const homeHref = resolve('/');

  interface NavItem {
    id: string;
    label: string;
    href: string;
    icon: typeof Home;
    exact?: boolean;
  }

  const modeNav: NavItem[] = [
    { id: 'home', label: 'Home', href: '/', icon: Home, exact: true },
    { id: 'franchise-universe', label: 'Universe', href: '/franchise-universe', icon: Trophy },
    { id: 'classic', label: 'Classic', href: '/classic', icon: Users },
    { id: 'havoc', label: 'Havoc', href: '/havoc', icon: Swords },
    { id: 'rebuild-rush', label: 'Rebuild', href: '/rebuild-rush', icon: Wrench },
  ];

  const utilityNav: NavItem[] = [
    { id: 'saves', label: 'Saves', href: '/saves', icon: Save },
    { id: 'history', label: 'History', href: '/history', icon: History },
    { id: 'profile', label: 'Profile', href: '/profile', icon: CircleUserRound },
    { id: 'settings', label: 'Settings', href: '/settings', icon: Wrench },
  ];

  const bottomNav: NavItem[] = [modeNav[0]!, modeNav[1]!, modeNav[2]!, modeNav[3]!, utilityNav[0]!];

  const routeId = $derived(page.route.id);
  const pageTitle = $derived.by(() => {
    if (routeId === '/' || routeId === null) return EDITION_TITLE;
    if (routeId === '/sandbox') return 'Sandbox · Hoop Rush: Universe';
    const mode = modeByHref(routeId);
    if (mode) return `${mode.label} · Hoop Rush: Universe`;
    const utility = utilityNav.find((item) => item.href === routeId);
    if (utility) return `${utility.label} · Hoop Rush: Universe`;
    return EDITION_TITLE;
  });

  function isActive(item: NavItem): boolean {
    if (item.exact) return routeId === item.href;
    return routeId === item.href || (routeId?.startsWith(`${item.href}/`) ?? false);
  }
</script>

<svelte:head>
  <meta name="color-scheme" content="dark" />
  <title>{pageTitle}</title>
</svelte:head>

<header class="app-header" style="padding-top: env(safe-area-inset-top, 0px)">
  <div class="header-inner">
    <a href={homeHref} class="brand" aria-label="Hoop Rush Universe home">
      <img src={asset('app-icon-96.png')} alt="" width="36" height="36" fetchpriority="high" decoding="async" />
      <span class="brand-name">Hoop Rush</span>
      <Badge tone="accent" class="brand-edition">Universe</Badge>
    </a>

    <nav aria-label="Modes" class="header-modes">
      {#each modeNav as item (item.id)}
        {@const active = isActive(item)}
        <a
          href={resolveDynamicPath(item.href)}
          aria-current={active ? 'page' : undefined}
          class="header-link"
          data-active={active || undefined}
        >
          <item.icon class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{item.label}</span>
        </a>
      {/each}
    </nav>

    <nav aria-label="Your account" class="header-utilities">
      {#each utilityNav as item (item.id)}
        {@const active = isActive(item)}
        <a
          href={resolveDynamicPath(item.href)}
          aria-current={active ? 'page' : undefined}
          aria-label={item.label}
          title={item.label}
          class="header-icon-link"
          data-active={active || undefined}
        >
          <item.icon class="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />
          <span class="hidden xl:inline">{item.label}</span>
        </a>
      {/each}
    </nav>
  </div>
</header>

<main class="app-main">
  {@render children()}
</main>

<nav aria-label="Main navigation" class="bottom-nav">
  {#each bottomNav as item (item.id)}
    {@const active = isActive(item)}
    <a
      href={resolveDynamicPath(item.href)}
      aria-current={active ? 'page' : undefined}
      class="bottom-nav-link"
      data-active={active || undefined}
    >
      <item.icon class="h-5 w-5" aria-hidden="true" />
      <span>{item.label}</span>
    </a>
  {/each}
</nav>

<style>
  .app-header {
    position: sticky;
    top: 0;
    z-index: 40;
    background: color-mix(in oklab, var(--color-background) 92%, transparent);
    border-bottom: 1px solid var(--color-line-soft);
    backdrop-filter: blur(10px);
  }
  .header-inner {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    height: var(--ui-header-height);
    max-width: var(--shell-max-width);
    margin-inline: auto;
    padding-inline: 0.875rem;
  }
  @media (min-width: 768px) {
    .header-inner {
      height: var(--ui-header-height-desktop);
      padding-inline: 1.5rem;
    }
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    min-width: 0;
    color: var(--color-foreground);
    text-decoration: none;
    border-radius: var(--ui-control-radius-sm);
    flex-shrink: 0;
  }
  .brand img {
    width: 2.25rem;
    height: 2.25rem;
    border-radius: var(--ui-control-radius-sm);
    object-fit: contain;
  }
  .brand-name {
    font-family: var(--font-display);
    font-size: 1.375rem;
    font-weight: 800;
    letter-spacing: -0.01em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .brand :global(.brand-edition) {
    display: none;
  }
  @media (min-width: 640px) {
    .brand :global(.brand-edition) {
      display: inline-flex;
    }
  }
  .header-modes {
    display: none;
  }
  @media (min-width: 900px) {
    .header-modes {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      margin-left: 1rem;
    }
  }
  .header-link,
  .header-icon-link {
    display: inline-flex;
    align-items: center;
    gap: 0.4375rem;
    min-height: var(--ui-control-height-sm);
    padding: 0.3125rem 0.75rem;
    border-radius: var(--ui-control-radius);
    color: var(--color-muted-foreground);
    font-size: 0.9375rem;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }
  .header-link:hover,
  .header-icon-link:hover {
    background: var(--color-surface-2);
    color: var(--color-foreground);
  }
  .header-link[data-active],
  .header-icon-link[data-active] {
    background: var(--ui-active-bg);
    color: var(--ui-active-fg);
  }
  .header-utilities {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    margin-left: auto;
  }
  .app-main {
    min-width: 0;
    overflow-x: clip;
    padding-bottom: var(--bottom-chrome-height);
  }
  .bottom-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 40;
    display: flex;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    background: color-mix(in oklab, var(--color-background) 94%, transparent);
    border-top: 1px solid var(--color-line-soft);
    backdrop-filter: blur(10px);
  }
  @media (min-width: 768px) {
    .bottom-nav {
      display: none;
    }
  }
  .bottom-nav-link {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.1875rem;
    min-height: 3.5rem;
    padding: 0.375rem 0.25rem;
    color: var(--color-muted-foreground);
    font-size: 0.6875rem;
    font-weight: 600;
    text-decoration: none;
  }
  .bottom-nav-link[data-active] {
    color: var(--color-primary);
  }
</style>
