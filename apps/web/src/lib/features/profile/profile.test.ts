import { describe, expect, it, mock } from 'bun:test';
import {
  FULL_COURT_ACHIEVEMENT_CATALOG,
  REWRITE_ACHIEVEMENT_CATALOG,
  ROOM_PROTOCOL_VERSION,
} from '@hoop-rush/data-contracts';

type Seat = 'p1' | 'p2';
interface FakeRepoState {
  rematchByBinding: Map<string, string>;
  achievementsByBinding: Map<string, string[]>;
  remembered: Array<[string, string, string, Seat]>;
  awardCalls: Array<{ bindingId: string; eventId: string; ids: string[] }>;
  rpcCalls: Array<Record<string, unknown>>;
  rpcResult: { data: unknown; error: unknown };
}

const state: FakeRepoState = {
  rematchByBinding: new Map(),
  achievementsByBinding: new Map(),
  remembered: [],
  awardCalls: [],
  rpcCalls: [],
  rpcResult: { data: true, error: null },
};

function resetState(): void {
  state.rematchByBinding.clear();
  state.achievementsByBinding.clear();
  state.remembered = [];
  state.awardCalls = [];
  state.rpcCalls = [];
  state.rpcResult = { data: true, error: null };
}

const fakeRepository = {
  rematchAfterLoss(bindingId: string): Promise<string | undefined> {
    return Promise.resolve(state.rematchByBinding.get(bindingId));
  },
  loadBound(bindingId: string) {
    return Promise.resolve({
      achievements: [...(state.achievementsByBinding.get(bindingId) ?? [])],
    });
  },
  rememberRematchAfterLoss(
    priorBindingId: string,
    bindingId: string,
    priorRoomId: string,
    participantId: Seat,
  ): Promise<void> {
    state.remembered.push([priorBindingId, bindingId, priorRoomId, participantId]);
    state.rematchByBinding.set(bindingId, priorRoomId);
    return Promise.resolve();
  },
  awardAchievements(bindingId: string, eventId: string, candidates: readonly { id: string }[]) {
    state.awardCalls.push({ bindingId, eventId, ids: candidates.map((candidate) => candidate.id) });
    const held = state.achievementsByBinding.get(bindingId) ?? [];
    state.achievementsByBinding.set(bindingId, [...held, ...candidates.map((c) => c.id)]);
    return Promise.resolve(candidates.map((candidate) => candidate.id));
  },
};

void mock.module('#lib/persistence.js', () => ({
  getPersistence: () => ({ profileRepository: fakeRepository }),
}));
void mock.module('#lib/supabase-runtime.js', () => ({
  getMultiplayerClient: () =>
    Promise.resolve({
      rpc: (name: string, args: Record<string, unknown>) => {
        state.rpcCalls.push({ name, ...args });
        return Promise.resolve(state.rpcResult);
      },
    }),
}));

const { achievementCatalog } = await import('./achievement-catalog.js');
const { achievements, withRepositoryHooks } = await import('./profile.js');
const { rematchAchievementHooks } = await import('./rematch-achievement.js');

const LEGACY_IDS = [
  'welcome',
  'first-multiplayer-win',
  'hands-off',
  'no-easy-buckets',
  'silent-carry',
  'built-different',
] as const;
const VALID_CATEGORIES = new Set([
  'classic',
  'player',
  'individual',
  'cap-rush',
  'havoc',
  'multiplayer',
  'full-court-roster',
  'full-court-coaching',
  'full-court-injuries',
  'full-court-championship',
  'full-court-front-office',
  'rewrite',
]);
const VALID_RARITIES = new Set(['rare', 'epic', 'legendary', 'mythic']);

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await Promise.resolve();
};

function buildHooks() {
  const memberships = new Map<string, { roomId: string; participantId: Seat }>();
  const completed = new Map<string, { roomId: string; champion: Seat }>();
  const completedByHook: string[] = [];
  const hooks = rematchAchievementHooks({
    mode: 'havoc',
    bindingPrefix: 'havoc-multiplayer',
    loadMembership: (roomId) => memberships.get(roomId) ?? null,
    loadCompleted: (roomId) => Promise.resolve(completed.get(roomId) ?? null),
    complete: (recap) => {
      completedByHook.push(recap.roomId);
      return Promise.resolve();
    },
  });
  return { hooks, memberships, completed, completedByHook };
}

describe('achievement catalog', () => {
  it('gives every entry a name, description, valid category, icon, and valid rarity', () => {
    expect(Object.keys(achievementCatalog).length).toBeGreaterThan(80);
    for (const [id, entry] of Object.entries(achievementCatalog)) {
      expect(entry.name.trim().length, id).toBeGreaterThan(0);
      expect(entry.description.trim().length, id).toBeGreaterThan(0);
      expect(VALID_CATEGORIES.has(entry.category), id).toBe(true);
      expect(Boolean(entry.icon), id).toBe(true);
      if ('rarity' in entry) expect(VALID_RARITIES.has(entry.rarity), id).toBe(true);
    }
  });

  it('mirrors the data-contracts full-court and rewrite definitions', () => {
    for (const [id, definition] of Object.entries(FULL_COURT_ACHIEVEMENT_CATALOG)) {
      const entry = achievementCatalog[id as keyof typeof achievementCatalog];
      expect(entry.name, id).toBe(definition.name);
      expect(entry.description, id).toBe(definition.description);
      expect(entry.category.startsWith('full-court-'), id).toBe(true);
    }
    for (const [id, definition] of Object.entries(REWRITE_ACHIEVEMENT_CATALOG)) {
      const entry = achievementCatalog[id as keyof typeof achievementCatalog];
      expect(entry.name, id).toBe(definition.name);
      expect(entry.category, id).toBe('rewrite');
    }
  });

  it('merges legacy achievements without dropping or overwriting catalog entries', () => {
    expect(Object.keys(achievements)).toHaveLength(
      Object.keys(achievementCatalog).length + LEGACY_IDS.length,
    );
    expect(achievements.welcome.name).toBe('Welcome to the Court');
    expect(achievements['hands-off'].reward).toBe('Blue name color');
    expect(achievements['the-revenge-tour'].name).toBe('The Revenge Tour');
    expect(achievements['better-than-73-9'].name).toBe('Better Than 73-9');
    for (const id of LEGACY_IDS) expect(achievements[id].description, id).toBeTruthy();
  });
});

describe('withRepositoryHooks', () => {
  it('prefers hooks, passes through data, and keeps original methods bound', () => {
    const repository = {
      factor: 3,
      label: 'base',
      scaled(value: number): number {
        return value * this.factor;
      },
      describe(): string {
        return this.label;
      },
    };
    const proxied = withRepositoryHooks(repository, {
      scaled: (value: number) => value + 100,
    });
    expect(proxied.scaled(2)).toBe(102);
    expect(proxied.describe()).toBe('base');
    expect(proxied.label).toBe('base');
    expect(withRepositoryHooks(repository, {}).scaled(2)).toBe(6);
  });
});

describe('rematch achievement hooks', () => {
  it('remembers a rematch only after losing the previous series in that room', async () => {
    resetState();
    const { hooks, memberships, completed } = buildHooks();
    memberships.set('prev', { roomId: 'prev', participantId: 'p1' });
    memberships.set('next', { roomId: 'next', participantId: 'p1' });
    completed.set('prev', { roomId: 'prev', champion: 'p2' });

    await hooks.rememberRematch('prev', { roomId: 'next', participantId: 'p1' });
    expect(state.remembered).toEqual([
      ['havoc-multiplayer:prev', 'havoc-multiplayer:next', 'prev', 'p1'],
    ]);

    // Won the previous series: nothing to avenge.
    completed.set('prev', { roomId: 'prev', champion: 'p1' });
    await hooks.rememberRematch('prev', { roomId: 'next', participantId: 'p1' });
    expect(state.remembered).toHaveLength(1);

    // Unknown previous room / unfinished previous series: no memory written.
    await hooks.rememberRematch('ghost', { roomId: 'next', participantId: 'p1' });
    completed.delete('prev');
    await hooks.rememberRematch('prev', { roomId: 'next', participantId: 'p1' });
    expect(state.remembered).toHaveLength(1);
  });

  it('awards the revenge tour once after a verified rematch win, idempotently', async () => {
    resetState();
    const { hooks, memberships, completed, completedByHook } = buildHooks();
    memberships.set('prev', { roomId: 'prev', participantId: 'p1' });
    memberships.set('next', { roomId: 'next', participantId: 'p1' });
    completed.set('prev', { roomId: 'prev', champion: 'p2' });
    await hooks.rememberRematch('prev', { roomId: 'next', participantId: 'p1' });

    await hooks.complete({ roomId: 'next', champion: 'p1' });
    await flush();

    expect(completedByHook).toEqual(['next']);
    expect(state.rpcCalls).toEqual([
      {
        name: 'multiplayer_verify_rematch',
        p_kind: 'havoc',
        p_previous_room_id: 'prev',
        p_room_id: 'next',
        p_protocol_version: ROOM_PROTOCOL_VERSION,
      },
    ]);
    expect(state.awardCalls).toEqual([
      { bindingId: 'havoc-multiplayer:next', eventId: 'rematch', ids: ['the-revenge-tour'] },
    ]);

    // Second completion with the achievement already held: no new RPC or award.
    await hooks.complete({ roomId: 'next', champion: 'p1' });
    await flush();
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.awardCalls).toHaveLength(1);
  });

  it('does not award without a rematch link, a loss to avenge, or verification', async () => {
    resetState();
    const { hooks, memberships } = buildHooks();
    memberships.set('next', { roomId: 'next', participantId: 'p1' });

    // No remembered loss for this binding.
    await hooks.complete({ roomId: 'next', champion: 'p1' });
    await flush();
    expect(state.rpcCalls).toEqual([]);

    // Lost the rematch itself (champion is the other seat).
    state.rematchByBinding.set('havoc-multiplayer:next', 'prev');
    await hooks.complete({ roomId: 'next', champion: 'p2' });
    await flush();
    expect(state.rpcCalls).toEqual([]);

    // Won, but verification refuses.
    state.rpcResult = { data: false, error: null };
    await hooks.complete({ roomId: 'next', champion: 'p1' });
    await flush();
    expect(state.rpcCalls).toHaveLength(1);
    expect(state.awardCalls).toEqual([]);
  });

  it('awards through loadCompleted as well as complete', async () => {
    resetState();
    const { hooks, memberships, completed } = buildHooks();
    memberships.set('next', { roomId: 'next', participantId: 'p2' });
    state.rematchByBinding.set('havoc-multiplayer:next', 'prev');
    completed.set('next', { roomId: 'next', champion: 'p2' });

    const recap = await hooks.loadCompleted('next');
    await flush();
    expect(recap).toEqual({ roomId: 'next', champion: 'p2' });
    expect(state.awardCalls).toEqual([
      { bindingId: 'havoc-multiplayer:next', eventId: 'rematch', ids: ['the-revenge-tour'] },
    ]);
    expect(await hooks.loadCompleted('ghost')).toBeNull();
  });
});
