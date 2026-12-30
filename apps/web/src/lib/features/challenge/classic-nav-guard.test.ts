import { beforeEach, describe, expect, it, mock } from 'bun:test';
import type { ClassicDraftState } from '@hoop-rush/data-contracts';

type NavCallback = (nav: FakeNav) => void;
interface FakeNav {
  shallow: boolean;
  type: string;
  willUnload: boolean;
  to: { url: URL } | null;
  cancelled: boolean;
  cancel: () => void;
}

let navCallback: NavCallback | null = null;
void mock.module('$app/navigation', () => ({
  beforeNavigate: (callback: NavCallback) => {
    navCallback = callback;
  },
}));
const {
  classicDraftVisibleToGuard,
  registerClassicDraftNavigationGuard,
  setClassicGuardBypass,
  shouldBlockForClassicDraft,
} = await import('./classic-nav-guard.js');

function draftWith(status: ClassicDraftState['status']): ClassicDraftState {
  return { status } as unknown as ClassicDraftState;
}
function fakeNav(overrides: Partial<FakeNav> = {}): FakeNav {
  const nav: FakeNav = {
    shallow: false,
    type: 'goto',
    willUnload: false,
    to: { url: new URL('http://localhost/classic/challenge') },
    cancelled: false,
    cancel() {
      nav.cancelled = true;
    },
    ...overrides,
  };
  return nav;
}
function setup(getDraft: () => ClassicDraftState | null) {
  const blocked: { pathname: string; search: string }[] = [];
  const unregister = registerClassicDraftNavigationGuard(getDraft, (target) => {
    blocked.push(target);
  });
  if (!navCallback) throw new Error('beforeNavigate callback was not registered.');
  return { blocked, navCallback, unregister };
}

beforeEach(() => {
  setClassicGuardBypass(false);
});

describe('classicDraftVisibleToGuard', () => {
  it('hides a saved Classic draft while the Sandbox-free preset is visible', () => {
    const draft = draftWith('drafting');
    expect(classicDraftVisibleToGuard(draft, true)).toBeNull();
    expect(classicDraftVisibleToGuard(draft, false)).toBe(draft);
    expect(classicDraftVisibleToGuard(null, false)).toBeNull();
  });

  it('only blocks for a drafting draft', () => {
    expect(shouldBlockForClassicDraft(draftWith('drafting'))).toBe(true);
    expect(shouldBlockForClassicDraft(draftWith('complete'))).toBe(false);
    expect(shouldBlockForClassicDraft(null)).toBe(false);
  });
});

describe('registerClassicDraftNavigationGuard', () => {
  it('blocks leaving a visible drafting Classic draft', () => {
    const draft = draftWith('drafting');
    const { blocked, navCallback: navigate } = setup(() => draft);
    const nav = fakeNav();
    navigate(nav);
    expect(nav.cancelled).toBe(true);
    expect(blocked).toEqual([{ pathname: '/classic/challenge', search: '' }]);
  });

  it('does not block Play 82 navigation while the Sandbox-free preset hides a saved draft', () => {
    const draft = draftWith('drafting');
    const { blocked, navCallback: navigate } = setup(() => classicDraftVisibleToGuard(draft, true));
    const nav = fakeNav();
    navigate(nav);
    expect(nav.cancelled).toBe(false);
    expect(blocked).toEqual([]);
  });

  it('consumes a one-time bypass on the next navigation attempt, including shallow gotos', () => {
    const draft = draftWith('drafting');
    const { navCallback: navigate } = setup(() => draft);
    setClassicGuardBypass(true);
    navigate(fakeNav({ shallow: true }));
    const nav = fakeNav();
    navigate(nav);
    expect(nav.cancelled).toBe(true);
  });

  it('allows exactly one navigation after a bypass is set', () => {
    const draft = draftWith('drafting');
    const { navCallback: navigate } = setup(() => draft);
    setClassicGuardBypass(true);
    const first = fakeNav();
    navigate(first);
    expect(first.cancelled).toBe(false);
    const second = fakeNav();
    navigate(second);
    expect(second.cancelled).toBe(true);
  });
});
