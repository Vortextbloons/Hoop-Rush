import type { UniverseScenarioId, UniverseState, FranchiseUniverseTeam } from '@hoop-rush/data-contracts';
import { BKN_2013_SCENARIO, DET_2023_SCENARIO, OKC_2012_SCENARIO, PHI_2013_SCENARIO, SAS_2023_SCENARIO } from '@hoop-rush/engine';
import { themeVarsForTeamColors } from './entry/universe-shell.js';
import { REBUILD_RUSH_UI_LIST } from './variants/rebuild-rush/rebuild-rush-presentation.js';

/**
 * Controller tabs. The first five are the eight-destination shell's primary
 * tabs; the legacy values ('team' | 'office' | 'around' | 'awards' |
 * 'legacy') remain accepted deep links and map onto those destinations in
 * `entry/universe-shell.ts`, so older callers and saved view prefs keep
 * landing in the right place.
 */
export type UniverseHubTab =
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
export type UniverseTeamSection = 'roster' | 'rotation' | 'locker-room' | 'staff';
export type UniverseFrontOfficeSection = 'trade' | 'transition' | 'assets' | 'moves';

export interface HotSeatScenarioUiMeta {
  readonly id: UniverseScenarioId;
  readonly teamId: string;
  readonly teamName: string;
  readonly shortName: string;
  readonly seasonKey: string;
  readonly seasonYear: number;
  readonly startYear: string;
  readonly conference: 'east' | 'west';
  readonly abbreviation: string;
  readonly rim: string;
  readonly rimSecondary: string;
  readonly title: string;
  readonly subtitle: string;
  readonly mandateShort: string;
  readonly premise: string;
  readonly heroStarName: string;
  readonly featuredPlayerNames: readonly string[];
  readonly stakes: string;
  readonly difficulty: 'Moderate' | 'High' | 'Brutal';
  readonly keyPressureLabel: string;
  readonly keyPressureValue: string;
  readonly ruleTag: string;
  /** Picks the user franchise already owes (protected pick debt on the books). */
  readonly picksOwed: string;
  /** Whether the featured core survives scenario roster moves intact. */
  readonly coreNote: string;
}

interface ScenarioStakesSource {
  readonly userTeamId: string;
  readonly featuredPlayerNames: readonly string[];
  readonly pickObligations: readonly {
    readonly kind: string;
    readonly draftYear: number;
    readonly round: number;
    readonly protection?: string | null;
    readonly originalTeamId?: string | null;
    readonly ownerTeamId?: string | null;
    readonly counterpartyTeamId?: string | null;
  }[];
  readonly rosterMoves: readonly { readonly kind: string; readonly playerName?: string; readonly fromTeamId?: string }[];
}

/** Owed firsts/swaps on the user franchise's books, e.g. Brooklyn's Boston debt. */
function picksOwedLabelFor(definition: ScenarioStakesSource): string {
  const owed = definition.pickObligations.filter(
    (obligation) =>
      (obligation.kind === 'pick' &&
        obligation.originalTeamId === definition.userTeamId &&
        obligation.ownerTeamId !== definition.userTeamId) ||
      (obligation.kind === 'swap' &&
        obligation.counterpartyTeamId === definition.userTeamId &&
        obligation.ownerTeamId !== definition.userTeamId),
  );
  if (owed.length === 0) return 'No picks owed';
  const parts = owed.slice(0, 3).map((obligation) => {
    const roundLabel = obligation.round === 1 ? '1st' : '2nd';
    const swapLabel = obligation.kind === 'swap' ? ' swap' : '';
    const protection =
      obligation.protection === 'lottery'
        ? ' (lottery-protected)'
        : obligation.protection && obligation.protection !== 'unprotected'
          ? ` (${obligation.protection})`
          : '';
    return `${String(obligation.draftYear)} ${roundLabel}${swapLabel}${protection}`;
  });
  return parts.join(' · ') + (owed.length > 3 ? ` +${String(owed.length - 3)} more` : '');
}

/** Featured core players the scenario itself moves/removes before tip-off. */
function coreNoteFor(definition: ScenarioStakesSource): string {
  const gone = definition.featuredPlayerNames.filter((name) =>
    definition.rosterMoves.some(
      (move) =>
        move.playerName === name &&
        (move.kind === 'remove-player' || move.kind === 'move-player') &&
        (move.fromTeamId === undefined || move.fromTeamId === definition.userTeamId),
    ),
  );
  if (gone.length === 0) return 'Core intact';
  return gone.length === 1 ? `${gone[0]} gone at tip-off` : `${String(gone.length)} core pieces gone at tip-off`;
}

export const HOT_SEAT_SCENARIO_UI_LIST: readonly HotSeatScenarioUiMeta[] = [
  {
    id: OKC_2012_SCENARIO.id,
    teamId: OKC_2012_SCENARIO.userTeamId,
    teamName: 'Oklahoma City Thunder',
    shortName: 'Thunder',
    seasonKey: OKC_2012_SCENARIO.seasonKey,
    seasonYear: OKC_2012_SCENARIO.seasonYear,
    startYear: '2012',
    conference: 'west',
    abbreviation: 'OKC',
    rim: '#007ac1',
    rimSecondary: '#ef3b24',
    title: OKC_2012_SCENARIO.title,
    subtitle: 'Pre-Harden Trade',
    mandateShort: '2 Titles · Keep Trio',
    premise: OKC_2012_SCENARIO.premise,
    heroStarName: 'James Harden',
    featuredPlayerNames: OKC_2012_SCENARIO.featuredPlayerNames,
    stakes: 'Dynasty window vs. luxury tax bill',
    difficulty: 'Brutal',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '2 Titles',
    ruleTag: 'Keep Trio',
    picksOwed: picksOwedLabelFor(OKC_2012_SCENARIO),
    coreNote: coreNoteFor(OKC_2012_SCENARIO),
  },
  {
    id: BKN_2013_SCENARIO.id,
    teamId: BKN_2013_SCENARIO.userTeamId,
    teamName: 'Brooklyn Nets',
    shortName: 'Nets',
    seasonKey: BKN_2013_SCENARIO.seasonKey,
    seasonYear: BKN_2013_SCENARIO.seasonYear,
    startYear: '2013',
    conference: 'east',
    abbreviation: 'BKN',
    rim: '#e8eaef',
    rimSecondary: '#5a606c',
    title: BKN_2013_SCENARIO.title,
    subtitle: 'Post-Boston Trade',
    mandateShort: 'Reach the NBA Finals',
    premise: BKN_2013_SCENARIO.premise,
    heroStarName: 'Paul Pierce',
    featuredPlayerNames: BKN_2013_SCENARIO.featuredPlayerNames,
    stakes: 'Zero picks. Aging icons.',
    difficulty: 'Brutal',
    keyPressureLabel: 'Mandate',
    keyPressureValue: 'NBA Finals',
    ruleTag: 'All-In Clock',
    picksOwed: picksOwedLabelFor(BKN_2013_SCENARIO),
    coreNote: coreNoteFor(BKN_2013_SCENARIO),
  },
  {
    id: SAS_2023_SCENARIO.id,
    teamId: SAS_2023_SCENARIO.userTeamId,
    teamName: 'San Antonio Spurs',
    shortName: 'Spurs',
    seasonKey: SAS_2023_SCENARIO.seasonKey,
    seasonYear: SAS_2023_SCENARIO.seasonYear,
    startYear: '2023',
    conference: 'west',
    abbreviation: 'SAS',
    rim: '#c4ced4',
    rimSecondary: '#6f7b85',
    title: SAS_2023_SCENARIO.title,
    subtitle: 'Wembanyama Era',
    mandateShort: 'Keep Wemby · Win a Series',
    premise: SAS_2023_SCENARIO.premise,
    heroStarName: 'Victor Wembanyama',
    featuredPlayerNames: SAS_2023_SCENARIO.featuredPlayerNames,
    stakes: 'Generational #1 pick timeline',
    difficulty: 'High',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '1 Series Win',
    ruleTag: 'Keep Wemby',
    picksOwed: picksOwedLabelFor(SAS_2023_SCENARIO),
    coreNote: coreNoteFor(SAS_2023_SCENARIO),
  },
  {
    id: DET_2023_SCENARIO.id,
    teamId: DET_2023_SCENARIO.userTeamId,
    teamName: 'Detroit Pistons',
    shortName: 'Pistons',
    seasonKey: DET_2023_SCENARIO.seasonKey,
    seasonYear: DET_2023_SCENARIO.seasonYear,
    startYear: '2023',
    conference: 'east',
    abbreviation: 'DET',
    rim: '#c8102e',
    rimSecondary: '#1d42ba',
    title: DET_2023_SCENARIO.title,
    subtitle: 'Twelve 40s. No Stars.',
    mandateShort: 'Win a Series · From Zero',
    premise: DET_2023_SCENARIO.premise,
    heroStarName: 'Eddie Brickman',
    featuredPlayerNames: DET_2023_SCENARIO.featuredPlayerNames,
    stakes: 'Clean cap. Empty cupboard.',
    difficulty: 'Brutal',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '1 Series Win',
    ruleTag: 'Zero Roster',
    picksOwed: picksOwedLabelFor(DET_2023_SCENARIO),
    coreNote: coreNoteFor(DET_2023_SCENARIO),
  },
];

/**
 * Retired scenarios that existing saves may still carry (`phi-2013`): kept
 * out of the startable shelf list above, but still resolvable so legacy
 * runs theme and present correctly.
 */
const LEGACY_SCENARIO_UI_META: Readonly<Record<string, HotSeatScenarioUiMeta>> = {
  'phi-2013': {
    id: PHI_2013_SCENARIO.id,
    teamId: PHI_2013_SCENARIO.userTeamId,
    teamName: 'Philadelphia 76ers',
    shortName: 'Sixers',
    seasonKey: PHI_2013_SCENARIO.seasonKey,
    seasonYear: PHI_2013_SCENARIO.seasonYear,
    startYear: '2013',
    conference: 'east',
    abbreviation: 'PHI',
    rim: '#006bb6',
    rimSecondary: '#ed174c',
    title: PHI_2013_SCENARIO.title,
    subtitle: 'Draft & Asset Rebuild',
    mandateShort: 'Draft Core · Win a Series',
    premise: PHI_2013_SCENARIO.premise,
    heroStarName: 'Michael Carter-Williams',
    featuredPlayerNames: PHI_2013_SCENARIO.featuredPlayerNames,
    stakes: 'Longest view in the room',
    difficulty: 'Moderate',
    keyPressureLabel: 'Mandate',
    keyPressureValue: '1 Series Win',
    ruleTag: 'Draft Build',
    picksOwed: picksOwedLabelFor(PHI_2013_SCENARIO),
    coreNote: coreNoteFor(PHI_2013_SCENARIO),
  },
};

const REBUILD_RUSH_SCENARIO_UI_META: readonly HotSeatScenarioUiMeta[] = REBUILD_RUSH_UI_LIST.map((presentation) => ({
  id: presentation.id,
  teamId: presentation.definition.team.teamId,
  teamName: presentation.definition.team.teamName,
  shortName: presentation.definition.team.shortName,
  seasonKey: presentation.definition.season.seasonKey,
  seasonYear: presentation.definition.season.seasonYear,
  startYear: String(presentation.definition.season.seasonYear),
  conference: presentation.definition.team.conference,
  abbreviation: presentation.definition.team.abbreviation,
  rim: presentation.definition.theme.primary,
  rimSecondary: presentation.definition.theme.secondary,
  title: presentation.definition.title,
  subtitle: presentation.definition.tagline,
  mandateShort: presentation.primaryObjective.label,
  premise: presentation.definition.premise,
  heroStarName: presentation.hero.displayName,
  featuredPlayerNames: presentation.featuredPlayers.map((player) => player.displayName),
  stakes: `${String(presentation.objectives.length)} objectives · ${String(presentation.bonuses.length)} bonuses`,
  difficulty:
    presentation.definition.difficulty === 'Medium' ? 'Moderate' : presentation.definition.difficulty === 'Hard' ? 'High' : 'Brutal',
  keyPressureLabel: presentation.targetSeasons === null ? 'Expected' : 'Target',
  keyPressureValue: presentation.targetSeasons === null ? presentation.expectedLabel : presentation.targetLabel,
  ruleTag: presentation.lengthLabel ?? 'Open-ended',
  picksOwed: presentation.startingFirstRoundPicksNote,
  coreNote: presentation.hero.displayName,
}));

/** Known scripted-scenario meta (Rebuild Rush, legacy, or retired), or null for ordinary franchise/Fantasy runs. */
export function scenarioMetaForId(scenarioId: string | null | undefined): HotSeatScenarioUiMeta | null {
  if (scenarioId == null) return null;
  return (
    REBUILD_RUSH_SCENARIO_UI_META.find((item) => item.id === scenarioId) ??
    HOT_SEAT_SCENARIO_UI_LIST.find((item) => item.id === scenarioId) ??
    LEGACY_SCENARIO_UI_META[scenarioId] ??
    null
  );
}

/**
 * Meta for a known scripted scenario. Throws on unknown ids instead of
 * dressing another franchise up as the OKC 2012 Thunder; gameplay code for
 * non-scenario runs should use {@link scenarioMetaForId}.
 */
export function scenarioMetaOf(scenarioId: string | undefined): HotSeatScenarioUiMeta {
  const found = scenarioMetaForId(scenarioId);
  if (found !== null) return found;
  throw new Error(`Unknown Hot Seat scenario: ${scenarioId ?? '(none)'}`);
}

export const UNIVERSE_TEAM_COLORS: Readonly<Record<string, { readonly primary: string; readonly secondary: string }>> = {
  thunder: { primary: '#007ac1', secondary: '#ef3b24' },
  sixers: { primary: '#006bb6', secondary: '#ed174c' },
  nets: { primary: '#e8eaef', secondary: '#5a606c' },
  spurs: { primary: '#c4ced4', secondary: '#6f7b85' },
  celtics: { primary: '#007a33', secondary: '#ba9653' },
  bulls: { primary: '#ce1141', secondary: '#3a3f4a' },
  heat: { primary: '#98002e', secondary: '#f9a01b' },
  lakers: { primary: '#552583', secondary: '#fdb927' },
  warriors: { primary: '#1d428a', secondary: '#ffc72c' },
  rockets: { primary: '#ce1141', secondary: '#8c929c' },
  clippers: { primary: '#c8102e', secondary: '#1d428a' },
  nuggets: { primary: '#0e2240', secondary: '#fec524' },
  mavericks: { primary: '#00538c', secondary: '#b8c4ca' },
  grizzlies: { primary: '#5d76a9', secondary: '#f5b112' },
  knicks: { primary: '#006bb6', secondary: '#f58426' },
  pacers: { primary: '#002d62', secondary: '#fdbb30' },
  hawks: { primary: '#e03a3e', secondary: '#c1d32f' },
  blazers: { primary: '#e03a3e', secondary: '#737b8a' },
  jazz: { primary: '#002b5c', secondary: '#f9a01b' },
  suns: { primary: '#1d1160', secondary: '#e56020' },
  kings: { primary: '#5a2d81', secondary: '#63727a' },
  raptors: { primary: '#ce1141', secondary: '#737b8a' },
  bucks: { primary: '#00471b', secondary: '#eee1c6' },
  cavaliers: { primary: '#860038', secondary: '#fdbb30' },
  pistons: { primary: '#c8102e', secondary: '#1d42ba' },
  hornets: { primary: '#00788c', secondary: '#737b8a' },
  magic: { primary: '#0077c0', secondary: '#c4ced4' },
  pelicans: { primary: '#0c2340', secondary: '#b4975a' },
  timberwolves: { primary: '#0c2340', secondary: '#236192' },
  wizards: { primary: '#002b5c', secondary: '#e31837' },
};

export function teamColorsOf(teamId: string): { readonly primary: string; readonly secondary: string } {
  return UNIVERSE_TEAM_COLORS[teamId] ?? { primary: '#4c7ea8', secondary: '#737b8a' };
}

export function themeVarsForScenario(scenarioId: string | null | undefined): string {
  const meta = scenarioMetaForId(scenarioId);
  if (meta === null) {
    // Ordinary franchise/Fantasy runs take their rim from the
    // user's team colors (see themeVarsForRun); the bare shell stays neutral.
    return themeVarsForTeamColors({ primary: '#4c7ea8', secondary: '#737b8a' });
  }
  return themeVarsForTeamColors({ primary: meta.rim, secondary: meta.rimSecondary });
}

/** Rim theme vars from the run's actual user team — the shared-shell default. */
export function themeVarsForRun(run: UniverseState): string {
  return themeVarsForTeamColors(teamColorsOf(run.userTeamId));
}

export function teamIdentityOf(team: Pick<FranchiseUniverseTeam, 'teamId' | 'abbreviation'>) {
  return { teamId: team.teamId, abbreviation: team.abbreviation, colors: teamColorsOf(team.teamId) };
}
