import type { UniverseState } from '@hoop-rush/data-contracts';
import { universeRunVariantOf } from '@hoop-rush/engine';
import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
import { UNIVERSE_KIND_BLURBS, UNIVERSE_KIND_LABELS } from './universe-setup.js';
import type { UniverseKind } from './universe-types.js';

/**
 * Shared shell contract for the franchise-universe mode: how a run's variant
 * drives branding, which pressure chrome it shows, and how the eight shell
 * destinations map onto the controller's tab values (legacy aliases included).
 * The controller stays the owner of tab state and query loading; the shell
 * only presents it.
 *
 * Canonical variant location (engine agreement): top-level `state.variant`,
 * read through the engine's `universeRunVariantOf` (absent defaults to
 * 'hot-seat', matching the schema). The setup-input `kind` lives only on
 * creation inputs (data-contracts `universe-setup.ts`), never on a run header.
 */
export type UniverseVariant = UniverseKind;

/**
 * Eight primary destinations (one navigation level; each destination owns
 * at most one contextual sub-navigation level inside its screen).
 */
export type UniverseShellTab = 'home' | 'roster' | 'coaching' | 'trades' | 'front-office' | 'league' | 'stats' | 'history' | 'wire';

/** Controller tab values, including the legacy five-tab aliases the shell maps from. */
export type UniverseControllerTab =
  | 'home'
  | 'roster'
  | 'coaching'
  | 'trades'
  | 'front-office'
  | 'league'
  | 'stats'
  | 'history'
  | 'wire'
  | 'team'
  | 'office'
  | 'around'
  | 'awards'
  | 'legacy';
/**
 * League/History in-tab sections are owned by the league/history peer
 * (`LeagueSection` / `HistorySection` in hot-seat/hot-seat-league.ts): the
 * single League tab includes its News feed and the single History tab
 * includes Awards. The Hub deep-links them from the legacy controller tabs
 * 'around' -> 'news' and 'awards' -> 'awards'; all other entries use those
 * components' own defaults.
 */
export function leagueSectionDeepLink(tab: UniverseControllerTab): 'news' | null {
  return tab === 'around' ? 'news' : null;
}

export function historySectionDeepLink(tab: UniverseControllerTab): 'awards' | null {
  return tab === 'awards' ? 'awards' : null;
} /** Anything carrying the canonical top-level variant field. */
export type UniverseVariantSource = Pick<UniverseState, 'variant'>;

/** The run's variant via the engine helper (absent -> 'hot-seat'). */
export function variantOfRun(run: UniverseVariantSource): UniverseVariant {
  return universeRunVariantOf(run);
}

export interface UniverseVariantBrand {
  readonly kind: UniverseVariant;
  /** Full shell branding line, e.g. "Franchise Universe · Hot Seat". */
  readonly label: string;
  readonly shortLabel: string;
  readonly blurb: string;
}

export function variantBrand(kind: UniverseVariant): UniverseVariantBrand {
  const shortLabel = UNIVERSE_KIND_LABELS[kind];
  return { kind, label: `${FRANCHISE_UNIVERSE_NAME} · ${shortLabel}`, shortLabel, blurb: UNIVERSE_KIND_BLURBS[kind] };
}

export function brandOfRun(run: UniverseVariantSource): UniverseVariantBrand {
  return variantBrand(variantOfRun(run));
}

/**
 * Owner pressure (seat gauge, mandate, clock, firing, challenge report) is
 * the Hot Seat challenge's chrome only. Franchise and Fantasy Draft are
 * ungraded open-ended play, not ownership survival runs.
 */
export function showsOwnerPressure(kind: UniverseVariant): boolean {
  return kind === 'hot-seat';
}

export function showsSeasonClock(kind: UniverseVariant): boolean {
  return kind === 'hot-seat';
}

export function showsChallengeReport(kind: UniverseVariant): boolean {
  return kind === 'hot-seat';
}

/** "Year 2 of 4" on the Hot Seat clock; open-ended "Year 2" everywhere else. */
export function clockLabelForRun(run: Pick<UniverseState, 'seasonYear' | 'header' | 'challenge'>, kind: UniverseVariant): string {
  const seasonIndex = run.seasonYear - run.header.startedSeasonYear + 1;
  if (run.challenge !== undefined) return `Year ${String(seasonIndex)} · Open-ended`;
  return showsSeasonClock(kind) ? `Year ${String(seasonIndex)} of ${String(run.header.clockYears)}` : `Year ${String(seasonIndex)}`;
}

/**
 * Era dollar label for the actual run. Scripted Hot Seat scenarios convert
 * simulation dollars through their era table; other runs are identity, and
 * their dollars are denominated in the season the run started.
 */
export function economicsYearLabelForRun(run: Pick<UniverseState, 'header'>): string {
  return `${String(run.header.startedSeasonYear)}$`;
}

export interface UniverseRunBriefing {
  readonly title: string;
  readonly copy: string;
}

/** Briefing copy shown where Hot Seat would show the owner mandate. */
export function runBriefing(kind: UniverseVariant): UniverseRunBriefing {
  switch (kind) {
    case 'hot-seat':
      return { title: 'Owner mandate', copy: UNIVERSE_KIND_BLURBS[kind] };
    case 'fantasy-draft':
      return {
        title: 'Fantasy Draft',
        copy: 'Ungraded like Franchise: draft your roster, then run the season on your own clock. No owner deadline.',
      };
    case 'franchise':
      return {
        title: 'Franchise mode',
        copy: 'Build a lasting contender on your own clock. No owner deadline, no script — the archive is the grade.',
      };
  }
}

function parseHexColor(value: string): { r: number; g: number; b: number } | null {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(value.trim());
  if (match === null) return null;
  let hex = match[1] ?? '';
  if (hex.length === 3)
    hex = hex
      .split('')
      .map((char) => char + char)
      .join('');
  return { r: Number.parseInt(hex.slice(0, 2), 16), g: Number.parseInt(hex.slice(2, 4), 16), b: Number.parseInt(hex.slice(4, 6), 16) };
}

function relativeLuminance(rgb: { r: number; g: number; b: number }): number {
  const channel = (value: number): number => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

const LIGHT_INK = '#f7f9fc';
const DARK_INK = '#090b0f';

/**
 * Text ink with the higher WCAG contrast against `background`: near-white on
 * dark theme colors, near-black on light ones (e.g. a pale rim). Falls back
 * to the light ink for unparseable colors so CSS defaults still apply.
 */
export function inkForBackground(background: string): string {
  const rgb = parseHexColor(background);
  if (rgb === null) return LIGHT_INK;
  const bg = relativeLuminance(rgb);
  const light = relativeLuminance(parseHexColor(LIGHT_INK) ?? { r: 247, g: 249, b: 252 });
  const dark = relativeLuminance(parseHexColor(DARK_INK) ?? { r: 9, g: 11, b: 15 });
  const contrastWith = (lum: number): number => (Math.max(lum, bg) + 0.05) / (Math.min(lum, bg) + 0.05);
  return contrastWith(light) >= contrastWith(dark) ? LIGHT_INK : DARK_INK;
}

/** Inline theme vars from the run's actual team colors (never a scenario default). */
export function themeVarsForTeamColors(colors: { readonly primary: string; readonly secondary: string }): string {
  return `--hs-rim:${colors.primary};--hs-rim-2:${colors.secondary};--hs-rim-ink:${inkForBackground(colors.primary)};--ui-accent:${colors.primary};--ui-accent-2:${colors.secondary};--ui-accent-ink:var(--hs-rim-ink);--ui-accent-text:var(--hs-rim-text);--ui-accent-soft:color-mix(in oklab, ${colors.primary} 16%, transparent);--ui-accent-border:color-mix(in oklab, ${colors.primary} 52%, transparent);`;
}

export function shellTabForControllerTab(tab: UniverseControllerTab): UniverseShellTab {
  switch (tab) {
    case 'home':
    case 'roster':
    case 'coaching':
    case 'trades':
    case 'front-office':
    case 'league':
    case 'stats':
    case 'history':
    case 'wire':
      return tab;
    case 'team':
      // Legacy deep link: the roster is the team destination's front door.
      return 'roster';
    case 'office':
      return 'front-office';
    case 'legacy':
    case 'awards':
      // Awards moved into the single History tab (league/history peer contract).
      return 'history';
    case 'around':
      return 'league';
  }
}

export function controllerTabForShellTab(tab: UniverseShellTab): UniverseControllerTab {
  return tab;
}

/**
 * Contextual offseason label for the Front Office transition workspace:
 * the destination names the current activity (Draft, Free Agency,
 * Progression, Next season) instead of a generic "Transition".
 */
export function offseasonSectionLabelForPhase(phase: string): string {
  switch (phase) {
    case 'lottery-and-draft':
      return 'Draft';
    case 'options-extensions-fa':
      return 'Free agency';
    case 'progression-and-retirements':
      return 'Progression';
    case 'next-season-setup':
      return 'Next season';
    default:
      return 'Offseason';
  }
}
