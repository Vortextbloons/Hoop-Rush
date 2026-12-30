import type { HotSeatState } from '@hoop-rush/data-contracts';
import { myNbaRunVariantOf } from '@hoop-rush/engine';
import { FRANCHISE_UNIVERSE_NAME } from '#lib/branding.js';
import { MYNBA_KIND_BLURBS, MYNBA_KIND_LABELS } from './my-nba-setup.js';
import type { MyNbaKind } from './my-nba-types.js';

/**
 * Shared shell contract for the franchise-universe mode: how a run's variant
 * drives branding, which pressure chrome it shows, and how the five shell tabs
 * map onto the Hot Seat controller's existing tab values. The controller stays
 * the owner of tab state and query loading; the shell only presents it.
 *
 * Canonical variant location (engine agreement): top-level `state.variant`,
 * read through the engine's `myNbaRunVariantOf` (absent defaults to
 * 'hot-seat', matching the schema). The setup-input `kind` lives only on
 * creation inputs (data-contracts `mynba-setup.ts`), never on a run header.
 */
export type MyNbaVariant = MyNbaKind;

export type MyNbaShellTab = 'home' | 'team' | 'office' | 'league' | 'history';

/** Controller tab values today; the shell maps onto these, never vice versa. */
export type MyNbaControllerTab =
  'home' | 'team' | 'office' | 'around' | 'league' | 'awards' | 'legacy';

export const MY_NBA_SHELL_TABS: readonly {
  readonly value: MyNbaShellTab;
  readonly label: string;
}[] = [
  { value: 'home', label: 'Home' },
  { value: 'team', label: 'Team' },
  { value: 'office', label: 'Front Office' },
  { value: 'league', label: 'League' },
  { value: 'history', label: 'History' },
];

/**
 * League/History in-tab sections are owned by the league/history peer
 * (`LeagueSection` / `HistorySection` in hot-seat/hot-seat-league.ts): the
 * single League tab includes its News feed and the single History tab
 * includes Awards. The Hub deep-links them from the legacy controller tabs
 * 'around' -> 'news' and 'awards' -> 'awards'; all other entries use those
 * components' own defaults.
 */
export function leagueSectionDeepLink(tab: MyNbaControllerTab): 'news' | null {
  return tab === 'around' ? 'news' : null;
}

export function historySectionDeepLink(tab: MyNbaControllerTab): 'awards' | null {
  return tab === 'awards' ? 'awards' : null;
}

/** The four scripted Hot Seat eras; any other run is ordinary franchise play. */
const HOT_SEAT_SCENARIO_IDS: ReadonlySet<string> = new Set([
  'okc-2012',
  'phi-2013',
  'bkn-2013',
  'sas-2023',
]);

export function isHotSeatScenarioId(scenarioId: string | null | undefined): boolean {
  return scenarioId != null && HOT_SEAT_SCENARIO_IDS.has(scenarioId);
}

/** Anything carrying the canonical top-level variant field. */
export type MyNbaVariantSource = Pick<HotSeatState, 'variant'>;

/** The run's variant via the engine helper (absent -> 'hot-seat'). */
export function variantOfRun(run: MyNbaVariantSource): MyNbaVariant {
  return myNbaRunVariantOf(run);
}

export interface MyNbaVariantBrand {
  readonly kind: MyNbaVariant;
  /** Full shell branding line, e.g. "Franchise Universe · Hot Seat". */
  readonly label: string;
  readonly shortLabel: string;
  readonly blurb: string;
}

export function variantBrand(kind: MyNbaVariant): MyNbaVariantBrand {
  const shortLabel = MYNBA_KIND_LABELS[kind];
  return {
    kind,
    // Historical runs are a single season graded against reality (peer-confirmed branding).
    label:
      kind === 'historical'
        ? `${FRANCHISE_UNIVERSE_NAME} Historical · One-season challenge`
        : `${FRANCHISE_UNIVERSE_NAME} · ${shortLabel}`,
    shortLabel,
    blurb: MYNBA_KIND_BLURBS[kind],
  };
}

export function brandOfRun(run: MyNbaVariantSource): MyNbaVariantBrand {
  return variantBrand(variantOfRun(run));
}

/**
 * Owner pressure (seat gauge, mandate, clock, firing, challenge report) is
 * the Hot Seat challenge's chrome only. Franchise and Fantasy Draft are
 * ungraded open-ended play; Historical is one season compared with the
 * actual outcome, not an ownership survival run.
 */
export function showsOwnerPressure(kind: MyNbaVariant): boolean {
  return kind === 'hot-seat';
}

export function showsSeasonClock(kind: MyNbaVariant): boolean {
  return kind === 'hot-seat';
}

export function showsChallengeReport(kind: MyNbaVariant): boolean {
  return kind === 'hot-seat';
}

/** "Year 2 of 4" on the Hot Seat clock; open-ended "Year 2" everywhere else. */
export function clockLabelForRun(
  run: Pick<HotSeatState, 'seasonYear' | 'header'>,
  kind: MyNbaVariant,
): string {
  const seasonIndex = run.seasonYear - run.header.startedSeasonYear + 1;
  return showsSeasonClock(kind)
    ? `Year ${String(seasonIndex)} of ${String(run.header.clockYears)}`
    : `Year ${String(seasonIndex)}`;
}

/**
 * Era dollar label for the actual run. Scripted Hot Seat scenarios convert
 * simulation dollars through their era table; other runs are identity, and
 * their dollars are denominated in the season the run started.
 */
export function economicsYearLabelForRun(run: Pick<HotSeatState, 'header'>): string {
  return `${String(run.header.startedSeasonYear)}$`;
}

export interface MyNbaRunBriefing {
  readonly title: string;
  readonly copy: string;
}

/** Briefing copy shown where Hot Seat would show the owner mandate. */
export function runBriefing(kind: MyNbaVariant): MyNbaRunBriefing {
  switch (kind) {
    case 'hot-seat':
      return {
        title: 'Owner mandate',
        copy: MYNBA_KIND_BLURBS[kind],
      };
    case 'historical':
      return {
        title: 'Historical challenge',
        copy: 'One real season, compared against what actually happened. Rewrite the ending — then check the archive against reality.',
      };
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

/** Inline theme vars from the run's actual team colors (never a scenario default). */
export function themeVarsForTeamColors(colors: {
  readonly primary: string;
  readonly secondary: string;
}): string {
  return `--hs-rim:${colors.primary};--hs-rim-2:${colors.secondary};--ui-accent:${colors.primary};--ui-accent-2:${colors.secondary};--ui-accent-ink:var(--hs-rim-ink);--ui-accent-text:var(--hs-rim-text);--ui-accent-soft:color-mix(in oklab, ${colors.primary} 16%, transparent);--ui-accent-border:color-mix(in oklab, ${colors.primary} 52%, transparent);`;
}

export function shellTabForControllerTab(tab: MyNbaControllerTab): MyNbaShellTab {
  switch (tab) {
    case 'home':
      return 'home';
    case 'team':
      return 'team';
    case 'office':
      return 'office';
    case 'legacy':
      return 'history';
    case 'around':
    case 'league':
      return 'league';
    case 'awards':
      // Awards moved into the single History tab (league/history peer contract).
      return 'history';
  }
}

export function controllerTabForShellTab(tab: MyNbaShellTab): MyNbaControllerTab {
  switch (tab) {
    case 'home':
      return 'home';
    case 'team':
      return 'team';
    case 'office':
      return 'office';
    case 'league':
      return 'league';
    case 'history':
      return 'legacy';
  }
}
