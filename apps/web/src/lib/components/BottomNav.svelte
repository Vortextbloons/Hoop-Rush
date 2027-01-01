<script lang="ts">
  import Button from '#lib/components/ui/Button.svelte';
  import { page } from '$app/state';
  import { resolveDynamicPath } from '#lib/paths.js';
  import { getNavItemLabel, isNavItemActive, type NavItem } from '#lib/nav-items.js';
  import { trackBottomChrome } from '#lib/actions/bottom-chrome.js';
  import { MoreHorizontal, X } from '@lucide/svelte';
  let {
    items,
    overflowItems = [],
    label = 'Main navigation',
    onNavigate,
  }: { items: NavItem[]; overflowItems?: NavItem[]; label?: string; onNavigate?: (itemId: string) => void } = $props();
  const routeId = $derived(page.route.id);
  let overflowOpen = $state(false);
  const overflowActive = $derived(overflowItems.some((item) => isNavItemActive(item, routeId)));
  function intent(itemId: string): void {
    onNavigate?.(itemId);
  }
  function closeOverflow(): void {
    overflowOpen = false;
  }
</script>

<nav aria-label={label} use:trackBottomChrome class="fixed inset-x-0 bottom-0 z-40 pb-[env(safe-area-inset-bottom,0px)] md:hidden">
  <div
    class="relative flex w-full items-stretch gap-1 border-t border-border bg-background/95 px-2 py-1.5 backdrop-blur-md shadow-2xl shadow-black/40"
  >
    {#each items as item (item.id)}
      {@const active = isNavItemActive(item, routeId)}
      {#if item.href !== null}
        <!-- eslint-disable svelte/no-navigation-without-resolve -- dynamic nav href, resolved by resolveDynamicPath -->
        <a
          href={resolveDynamicPath(item.href)}
          aria-current={active ? 'page' : undefined}
          onpointerenter={() => intent(item.id)}
          onfocus={() => intent(item.id)}
          ontouchstart={() => intent(item.id)}
          class="flex min-h-[2.875rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[var(--ui-control-radius,0.625rem)] px-1 py-1.5 text-[11px] font-bold leading-none tracking-wide uppercase outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring {active
            ? 'bg-[var(--ui-active-bg)] text-[var(--ui-active-fg)]'
            : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}"
        >
          <span aria-hidden="true" class="contents">
            <item.icon class="h-5 w-5 shrink-0" />
          </span>
          <span class="max-w-full truncate">{getNavItemLabel(item, true)}</span>
        </a>
      {/if}
    {/each}
    {#if overflowItems.length > 0}
      <Button
        variant="surface"
        aria-expanded={overflowOpen}
        aria-controls="bottom-nav-overflow"
        class="flex min-h-[2.875rem] min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-[var(--ui-control-radius,0.625rem)] px-1 py-1.5 text-[11px] font-bold leading-none tracking-wide uppercase outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring {overflowActive
          ? 'bg-[var(--ui-active-bg)] text-[var(--ui-active-fg)]'
          : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}"
        onclick={() => (overflowOpen = !overflowOpen)}
      >
        <span aria-hidden="true" class="contents">
          {#if overflowOpen}
            <X class="h-5 w-5 shrink-0" />
          {:else}
            <MoreHorizontal class="h-5 w-5 shrink-0" />
          {/if}
        </span>
        <span class="max-w-full truncate">More</span>
      </Button>
    {/if}
    {#if overflowOpen}
      <div
        id="bottom-nav-overflow"
        class="absolute right-1 bottom-full left-1 mb-2 grid grid-cols-2 gap-1 rounded-[var(--ui-panel-radius,0.875rem)] border border-border bg-card/95 p-2 shadow-2xl shadow-black/40 backdrop-blur"
      >
        {#each overflowItems as item (item.id)}
          {@const active = isNavItemActive(item, routeId)}
          {#if item.href !== null}
            <!-- eslint-disable svelte/no-navigation-without-resolve -- dynamic nav href, resolved by resolveDynamicPath -->
            <a
              href={resolveDynamicPath(item.href)}
              aria-current={active ? 'page' : undefined}
              onclick={closeOverflow}
              onpointerenter={() => intent(item.id)}
              onfocus={() => intent(item.id)}
              class="flex min-h-11 min-w-0 items-center gap-2 rounded-[var(--ui-control-radius,0.75rem)] px-3 py-2 text-left text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring {active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground'}"
            >
              <item.icon class="h-4 w-4 shrink-0" />
              <span class="truncate">{item.label}</span>
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</nav>
