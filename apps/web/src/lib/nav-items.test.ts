import { describe, expect, test } from 'bun:test';
import { getNavItemLabel, isNavItemActive, type NavItem } from './nav-items.js';

const stubIcon = (() => null) as unknown as NavItem['icon'];

function item(overrides: Partial<NavItem> = {}): NavItem {
  return { id: 'multiplayer', label: 'Multiplayer', href: '/multiplayer', icon: stubIcon, ...overrides };
}

describe('getNavItemLabel', () => {
  test('returns shortLabel in compact mode', () => {
    expect(getNavItemLabel(item({ shortLabel: 'Rooms' }), true)).toBe('Rooms');
  });

  test('falls back to label in compact mode without shortLabel', () => {
    expect(getNavItemLabel(item(), true)).toBe('Multiplayer');
  });

  test('returns label in non-compact mode even with shortLabel', () => {
    const multiplayer = item({ shortLabel: 'Rooms' });
    expect(getNavItemLabel(multiplayer)).toBe('Multiplayer');
    expect(getNavItemLabel(multiplayer, false)).toBe('Multiplayer');
  });
});

describe('isNavItemActive', () => {
  test('matches the exact route', () => {
    expect(isNavItemActive(item(), '/multiplayer')).toBe(true);
  });

  test('does not match other routes', () => {
    expect(isNavItemActive(item(), '/roster')).toBe(false);
    expect(isNavItemActive(item(), '/multiplayer/room')).toBe(false);
  });

  test('root href only matches the root route', () => {
    const home = item({ id: 'home', label: 'Home', href: '/' });
    expect(isNavItemActive(home, '/')).toBe(true);
    expect(isNavItemActive(home, '/multiplayer')).toBe(false);
  });

  test('normalizes a trailing slash on multi-character routes', () => {
    expect(isNavItemActive(item(), '/multiplayer/')).toBe(true);
    expect(isNavItemActive(item({ href: '/multiplayer/' }), '/multiplayer')).toBe(true);
  });

  test('is inactive for null href or null route', () => {
    expect(isNavItemActive(item({ href: null }), '/multiplayer')).toBe(false);
    expect(isNavItemActive(item(), null)).toBe(false);
  });
});
