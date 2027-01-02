/**
 * Launch-mode catalog for the New (Universe) edition.
 *
 * This is the single registry the home experience, nav, and mode route
 * shells read from. Later integration tasks add each mode's session/resume
 * wiring behind these definitions; the shell itself carries no game logic.
 * Classic's free-build Sandbox is its own route (`/sandbox`) here, entered
 * from the Classic mode — unlike the legacy edition, where Sandbox is a
 * variant of the Classic route.
 */

export type ModeId = 'franchise-universe' | 'classic' | 'sandbox' | 'havoc' | 'rebuild-rush';

export type ModeAccent = 'universe' | 'classic' | 'sandbox' | 'havoc' | 'rebuild';

export interface EditionMode {
  id: ModeId;
  /** Player-facing name. */
  label: string;
  /** One-sentence invitation shown on the home stage and mode cards. */
  description: string;
  /** Short factual highlights (format, length, stakes). */
  highlights: readonly string[];
  /** Primary call to action on the home stage. */
  cta: string;
  /** Route this mode owns. */
  href: string;
  /** Accent token key (`--mode-<accent>` in app.css). */
  accent: ModeAccent;
  /** Card artwork under `static/images/modes/` (staged asset). */
  artwork: string;
  /** Hero artwork under `static/images/heroes/` (staged asset). */
  heroArtwork: string;
  /** Where a player lands when there is a save to resume (defaults to href). */
  resumeHref?: string;
  /** Secondary entry shown beside the primary CTA, e.g. Sandbox from Classic. */
  secondary?: { label: string; href: string };
  /** Whether this mode is one of the four primary home entries. */
  primary: boolean;
}

export const MODE_CATALOG: readonly EditionMode[] = [
  {
    id: 'franchise-universe',
    label: 'Franchise Universe',
    description:
      'Run any franchise in any season. Manage the roster, work the phones, chase the draft — and keep several universes alive in their own save slots.',
    highlights: ['Any team · any season', 'Roster, trades & draft', 'Multiple save slots'],
    cta: 'Enter Franchise Universe',
    href: '/franchise-universe',
    accent: 'universe',
    artwork: 'images/modes/franchise-universe.png',
    heroArtwork: 'images/heroes/franchise-universe.jpg',
    primary: true,
  },
  {
    id: 'classic',
    label: 'Classic',
    description:
      'Five rounds, each pairing a franchise with a decade. One reroll each, then build the five you would take into an 82-game season — or build freely in Sandbox.',
    highlights: ['5-round draft', 'Franchise + decade', '82-game season'],
    cta: 'Start Classic',
    href: '/classic',
    accent: 'classic',
    artwork: 'images/modes/classic.jpg',
    heroArtwork: 'images/heroes/classic.webp',
    secondary: { label: 'Open Sandbox', href: '/sandbox' },
    primary: true,
  },
  {
    id: 'sandbox',
    label: 'Sandbox',
    description:
      'No draft, no rerolls — pick any five peak seasons and see what they do over 82 games. Classic’s free-build entry, with its own home here.',
    highlights: ['Any five peak seasons', 'No draft constraints', '82-game season'],
    cta: 'Build in Sandbox',
    href: '/sandbox',
    accent: 'sandbox',
    artwork: 'images/modes/sandbox.jpg',
    heroArtwork: 'images/heroes/sandbox.webp',
    primary: false,
  },
  {
    id: 'havoc',
    label: 'Hoop Havoc',
    description:
      'Draft five mutated freaks, let an automatic 82-game season run, then replay it with the powers stripped away to see what actually mattered.',
    highlights: ['Mutated powers', 'Auto-played season', 'Power-off rematch'],
    cta: 'Start Hoop Havoc',
    href: '/havoc',
    accent: 'havoc',
    artwork: 'images/modes/havoc.jpg',
    heroArtwork: 'images/heroes/havoc.webp',
    primary: true,
  },
  {
    id: 'rebuild-rush',
    label: 'Rebuild Rush',
    description:
      'Handcrafted franchise disasters with custom rosters and locked league rules. Rebuild on your own clock and earn a grade out of 100.',
    highlights: ['Curated disaster scenarios', 'No season deadline', 'Graded out of 100'],
    cta: 'Enter Rebuild Rush',
    href: '/rebuild-rush',
    accent: 'rebuild',
    artwork: 'images/modes/franchise-universe.png',
    heroArtwork: 'images/heroes/franchise-universe.jpg',
    primary: true,
  },
];

/** The four primary modes shown as first-class entries on the home screen. */
export const PRIMARY_MODES: readonly EditionMode[] = MODE_CATALOG.filter((mode) => mode.primary);

/** CSS var name for a mode's accent color. */
export function modeAccentVar(accent: ModeAccent): string {
  return `var(--mode-${accent})`;
}

export function modeById(id: ModeId): EditionMode {
  const mode = MODE_CATALOG.find((entry) => entry.id === id);
  if (!mode) throw new Error(`Unknown edition mode: ${id}`);
  return mode;
}

export function modeByHref(href: string): EditionMode | undefined {
  return MODE_CATALOG.find((entry) => entry.href === href);
}

/** Utility destinations shared by the shell chrome. */
export const UTILITY_ROUTES = {
  saves: { label: 'Saves', href: '/saves' },
  history: { label: 'History', href: '/history' },
  profile: { label: 'Profile', href: '/profile' },
  settings: { label: 'Settings', href: '/settings' },
} as const;
