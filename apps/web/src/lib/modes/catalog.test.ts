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

  it('places Franchise Universe first in both home discovery and navigation order', () => {
    const home = homeModes();
    const nav = modeNavigation();
    expect(home[0]?.id).toBe('mynba');
    expect(nav[0]?.id).toBe('mynba');
  });

  it('keeps retired standalone modes out of home discovery but in the catalog', () => {
    const homeIds = homeModes().map((mode) => mode.id);
    const navIds = modeNavigation().map((mode) => mode.id);
    for (const retired of ['hot-seat'] as const) {
      expect(homeIds).not.toContain(retired);
      expect(navIds).not.toContain(retired);
      expect(modeCatalog.some((mode) => mode.id === retired)).toBe(true);
    }
    // Rewrite is retired entirely (absorbed into Franchise Universe Historical).
    expect(modeIdSchema.options).not.toContain('rewrite');
    // Sandbox is no longer a standalone catalog mode; it lives inside
    // Classic Quick Play as the ?variant=sandbox preset.
    expect(modeIdSchema.options).not.toContain('sandbox');
    expect(homeIds).toContain('classic');
  });

  it('registers Franchise Universe as a solo mode at /mynba with Franchise/Hot Seat/Historical/Fantasy highlights', () => {
    const mode = modeCatalog.find((entry) => entry.id === 'mynba');
    expect(mode?.label).toBe('Franchise Universe');
    expect(mode?.discovery.cta).toBe('Enter Franchise Universe');
    expect(mode?.solo?.href).toBe('/mynba');
    expect(mode?.solo?.loadResume).toBeTypeOf('function');
    expect(mode?.discovery.highlights).toEqual([
      'Franchise',
      'Hot Seat',
      'Historical',
      'Fantasy Draft',
    ]);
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
    expect(byId.get('cap-rush')?.solo?.history?.href).toBe('cap-rush/history/');
    expect(byId.get('havoc')?.solo?.history?.href).toBe('havoc/history/');
    // Rewrite and Full Court are retired entirely (absorbed into Franchise
    // Universe Historical and Fantasy Draft variants).
    expect(modeIdSchema.options).not.toContain('rewrite');
    expect(modeIdSchema.options).not.toContain('full-court');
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
