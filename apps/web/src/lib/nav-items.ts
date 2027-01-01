import type { Component } from 'svelte';
export type NavItem = { id: string; label: string; shortLabel?: string; href: string | null; icon: Component<{ class?: string }> };
export function getNavItemLabel(item: NavItem, compact = false): string {
  return compact ? (item.shortLabel ?? item.label) : item.label;
}
function normalizeRouteId(routeId: string): string {
  return routeId.length > 1 && routeId.endsWith('/') ? routeId.slice(0, -1) : routeId;
}
export function isNavItemActive(item: NavItem, routeId: string | null): boolean {
  if (item.href === null || routeId === null) return false;
  const current = normalizeRouteId(routeId);
  const href = normalizeRouteId(item.href);
  if (href === '/') return current === '/';
  if (current === href) return true;
  return false;
}
