/** Team jersey presentations applied through the portrait's jersey mask. */

import type { JerseyColor } from './portrait-recolour.js';

export type JerseyVariant = 'home' | 'away';

export interface JerseyPalette {
  readonly home: JerseyColor;
  readonly away: JerseyColor;
}

function color(hex: string): JerseyColor {
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

/**
 * Home and away fabric for each franchise. These are configuration records, not
 * rendered assets: a trade changes which palette a portrait uses, never which
 * portrait it uses.
 */
export const JERSEY_PALETTES: Readonly<Record<string, JerseyPalette>> = {
  hawks: { home: color('#e03a3e'), away: color('#26282a') },
  celtics: { home: color('#007a33'), away: color('#008348') },
  nets: { home: color('#1b1b1b'), away: color('#8a8d8f') },
  hornets: { home: color('#1d1160'), away: color('#00788c') },
  bulls: { home: color('#ce1141'), away: color('#000000') },
  cavaliers: { home: color('#860038'), away: color('#041e42') },
  mavericks: { home: color('#00538c'), away: color('#002b5e') },
  nuggets: { home: color('#0e2240'), away: color('#fec524') },
  pistons: { home: color('#c8102e'), away: color('#1d42ba') },
  warriors: { home: color('#1d428a'), away: color('#ffc72c') },
  rockets: { home: color('#ce1141'), away: color('#000000') },
  pacers: { home: color('#002d62'), away: color('#fdbb30') },
  clippers: { home: color('#c8102e'), away: color('#1d428a') },
  lakers: { home: color('#552583'), away: color('#fdb927') },
  grizzlies: { home: color('#5d76a9'), away: color('#12173f') },
  heat: { home: color('#98002e'), away: color('#000000') },
  bucks: { home: color('#00471b'), away: color('#eee1c6') },
  timberwolves: { home: color('#0c2340'), away: color('#236192') },
  pelicans: { home: color('#0c2340'), away: color('#85714d') },
  knicks: { home: color('#006bb6'), away: color('#f58426') },
  thunder: { home: color('#007ac1'), away: color('#ef3b24') },
  magic: { home: color('#0077c0'), away: color('#000000') },
  sixers: { home: color('#006bb6'), away: color('#ed174c') },
  suns: { home: color('#1d1160'), away: color('#e56020') },
  blazers: { home: color('#e03a3e'), away: color('#000000') },
  kings: { home: color('#5a2d81'), away: color('#63727a') },
  spurs: { home: color('#000000'), away: color('#c4ced4') },
  raptors: { home: color('#ce1141'), away: color('#000000') },
  jazz: { home: color('#002b5c'), away: color('#f9a01b') },
  wizards: { home: color('#002b5c'), away: color('#e31837') },
};

/** Jersey fabric for a franchise, or null (the neutral white jersey) when unsigned. */
export function jerseyForFranchise(
  franchiseId: string | null | undefined,
  variant: JerseyVariant = 'home',
): JerseyColor | null {
  if (!franchiseId) return null;
  return JERSEY_PALETTES[franchiseId]?.[variant] ?? null;
}
