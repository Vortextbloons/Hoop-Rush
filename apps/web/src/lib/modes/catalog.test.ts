import { describe, expect, it } from 'bun:test';
import {
  modeIdSchema,
  multiplayerFormatIdSchema,
  multiplayerGameKindSchema,
} from '@hoop-rush/data-contracts';
import {
  homeModes,
  modeCatalog,
  modeNavigation,
  multiplayerFormats,
  multiplayerMode,
} from './catalog';

describe('mode catalog', () => {
  it('registers every validated mode, protocol, and format exactly once', () => {
    expect(modeCatalog.map((mode) => mode.id).sort()).toEqual([...modeIdSchema.options].sort());
    expect(
      multiplayerFormats()
        .map((format) => format.id)
        .sort(),
    ).toEqual([...multiplayerFormatIdSchema.options].sort());
    expect(
      modeCatalog.flatMap((mode) => (mode.multiplayer ? [mode.multiplayer.gameKind] : [])).sort(),
    ).toEqual([...multiplayerGameKindSchema.options].sort());
  });

  it('places hot-seat last in both home discovery and navigation order', () => {
    const home = homeModes();
    const nav = modeNavigation();
    expect(home[home.length - 1]?.id).toBe('hot-seat');
    expect(nav[nav.length - 1]?.id).toBe('hot-seat');
  });

  it('registers hot seat as a solo mode at /hot-seat with dedicated artwork', () => {
    const mode = modeCatalog.find((entry) => entry.id === 'hot-seat');
    expect(mode?.label).toBe('Hot Seat');
    expect(mode?.solo?.href).toBe('/hot-seat');
    expect(mode?.discovery.artwork).toBe('images/modes/hot-seat.png');
    expect(mode?.solo?.history).toBeUndefined();
    expect(mode?.multiplayer).toBeUndefined();
  });

  it('registers typed resume and history metadata for every home solo mode', () => {
    for (const mode of homeModes()) {
      expect(mode.solo?.loadResume).toBeTypeOf('function');
    }
    const byId = new Map(modeCatalog.map((mode) => [mode.id, mode]));
    expect(byId.get('classic')?.solo?.history?.href).toBe('classic/history/');
    expect(byId.get('sandbox')?.solo?.history?.href).toBe('sandbox/history/');
    expect(byId.get('cap-rush')?.solo?.history?.href).toBe('cap-rush/history/');
    expect(byId.get('havoc')?.solo?.history?.href).toBe('havoc/history/');
    expect(byId.get('rewrite')?.solo?.history).toBeUndefined();
    expect(byId.get('full-court')?.solo?.history?.href).toBe('full-court/history/');
  });

  it.each(multiplayerGameKindSchema.options)(
    'loads the %s adapter only when requested with validated defaults and all ports',
    async (kind) => {
      const mode = multiplayerMode(kind);
      const adapter = await mode.load();
      expect(adapter.settingsSchema.safeParse(adapter.defaults).success).toBe(true);
      expect(adapter.settingsSchema.safeParse({ variant: 'invalid' }).success).toBe(false);
      expect(adapter.settingsFields.length).toBeGreaterThan(0);
      expect(await adapter.loadRoom()).toBeTypeOf('function');
      expect(adapter.inviteLink('1234')).toBe('/multiplayer?code=1234');
      expect(adapter.pickTimer(adapter.defaults, mode.formats[0]?.id ?? 'season')).toMatch(
        /picks$/,
      );
    },
    20_000,
  );

  it.each([
    { format: 'season', sourceMode: 'classic', timer: '90s picks' },
    { format: 'season', sourceMode: 'sandbox', timer: '5m picks' },
    { format: 'duel', sourceMode: 'classic', timer: '90s picks' },
    { format: 'duel', sourceMode: 'sandbox', timer: '90s picks' },
  ] as const)(
    'shows the authoritative $sourceMode $format timer',
    async ({ format, sourceMode, timer }) => {
      const adapter = await multiplayerMode('fixed-five').load();
      expect(adapter.pickTimer({ ...adapter.defaults, sourceMode }, format)).toBe(timer);
    },
  );
});
