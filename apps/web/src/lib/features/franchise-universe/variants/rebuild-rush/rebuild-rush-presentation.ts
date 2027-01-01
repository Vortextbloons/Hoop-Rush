import {
  UNIVERSE_SETTING_DEFINITIONS,
  labelForUniverseSettingValue,
  type PlayerAppearanceConfig,
  type Position,
  type RebuildRushBonusDefinition,
  type RebuildRushCategory,
  type RebuildRushGradingCategoryDefinition,
  type RebuildRushLengthClass,
  type RebuildRushObjectiveDefinition,
  type RebuildRushPersonalRecord,
  type RebuildRushRosterPlayerDefinition,
  type RebuildRushScenarioDefinition,
  type RebuildRushScenarioId,
  type UniverseSettingKey,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import type { HotSeatScenarioRecord, UniverseSaveSummary } from '@hoop-rush/application/franchise-universe';
import {
  REBUILD_RUSH_SCENARIOS,
  buildRebuildRushTracker,
  defaultRestrictionLabel,
  isRebuildRushScenarioId,
  rebuildRushDefinitionForAttempt,
  rebuildRushDefinitionForState,
  rebuildRushAppearanceFor,
  type RebuildRushTrackerSnapshot,
} from '@hoop-rush/engine';

export interface RebuildRushPlayerPresentation {
  readonly id: string;
  readonly definition: RebuildRushRosterPlayerDefinition;
  readonly displayName: string;
  readonly nickname: string | null;
  readonly position: Position;
  readonly age: number | null;
  readonly appearance?: PlayerAppearanceConfig;
  readonly portraitPlayerId?: string;
  readonly portraitSeasonKey?: string;
  readonly portraitFranchiseId?: string;
  readonly sourceLabel?: string;
  readonly isSource: boolean;
  readonly overallLabel: string;
  readonly contractLabel: string;
  readonly bio: string;
  readonly personality: string;
}

export interface RebuildRushHouseRulePresentation {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

export interface RebuildRushScenarioPresentation {
  readonly id: RebuildRushScenarioId;
  readonly definition: RebuildRushScenarioDefinition;
  readonly hero: RebuildRushPlayerPresentation;
  readonly featuredPlayers: readonly RebuildRushPlayerPresentation[];
  readonly players: readonly RebuildRushPlayerPresentation[];
  readonly difficultyTone: 'positive' | 'accent' | 'negative';
  readonly difficultyStars: number;
  readonly targetSeasons: number | null;
  readonly targetLabel: string;
  readonly lengthClass: RebuildRushLengthClass | null;
  readonly lengthLabel: string | null;
  readonly categoryLabel: string | null;
  readonly expectedLabel: string;
  readonly eliteLabel: string;
  readonly primaryObjective: RebuildRushObjectiveDefinition;
  readonly objectives: readonly RebuildRushObjectiveDefinition[];
  readonly bonuses: readonly RebuildRushBonusDefinition[];
  readonly bonusPointsTotal: number;
  readonly houseRules: readonly RebuildRushHouseRulePresentation[];
  readonly rivalry: { readonly teamId: string; readonly teamName: string; readonly franchisePlayerName: string | null } | null;
  readonly gradingCategories: readonly RebuildRushGradingCategoryDefinition[];
  readonly startingSituation: readonly string[];
  readonly lockedModifiers: readonly { readonly key: UniverseSettingKey; readonly label: string; readonly value: string }[];
  readonly rosterCount: number;
  readonly startingPayrollDollars: number;
  readonly startingFirstRoundPicksNote: string;
}

const LENGTH_LABELS: Readonly<Record<RebuildRushLengthClass, string>> = {
  'quick-hit': 'Quick Hit',
  sprint: 'Sprint',
  rebuild: 'Rebuild',
  project: 'Project',
  dynasty: 'Dynasty',
  epic: 'Epic',
};

const CATEGORY_LABELS: Readonly<Record<RebuildRushCategory, string>> = {
  rebuild: 'Rebuild',
  financial: 'Financial puzzle',
  rivalry: 'Rivalry',
  development: 'Development',
  historical: 'Historical experiment',
  experimental: 'Experimental',
  comedy: 'Comedy',
};

function formatMoneyCompact(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

function lengthClassForSeasons(seasons: number): RebuildRushLengthClass {
  if (seasons <= 1) return 'quick-hit';
  if (seasons <= 3) return 'sprint';
  if (seasons <= 5) return 'rebuild';
  if (seasons <= 8) return 'project';
  if (seasons <= 12) return 'dynasty';
  return 'epic';
}

function starsForLegacyDifficulty(difficulty: RebuildRushScenarioDefinition['difficulty']): number {
  return difficulty === 'Medium' ? 2 : difficulty === 'Hard' ? 3 : 5;
}

function playerPresentation(
  definition: RebuildRushScenarioDefinition,
  player: RebuildRushRosterPlayerDefinition,
): RebuildRushPlayerPresentation {
  const isSource = 'source' in player;
  const themeColors = [definition.theme.primary, definition.theme.secondary, definition.theme.accent] as const;
  const appearance = player.appearance !== undefined ? rebuildRushAppearanceFor(definition.id, player, themeColors) : undefined;
  const sourceInfo = isSource ? player : null;
  const contract = sourceInfo?.contract;
  const contractLabel = contract
    ? `${formatMoneyCompact(contract.salaryDollars)} × ${String(contract.yearsRemaining)}y`
    : 'Catalog contract';
  const overallLabel = player.overallTarget !== undefined ? `${String(player.overallTarget)} OVR` : 'Roster player';
  const sourceLabel =
    sourceInfo === null
      ? undefined
      : sourceInfo.source === 'modified'
        ? `Modified · ${sourceInfo.sourceSeasonKey}`
        : sourceInfo.source === 'historical'
          ? `Historical · ${sourceInfo.sourceSeasonKey}`
          : 'Current player';
  const portraitFranchiseId = sourceInfo?.sourceTeamId;
  const bio =
    'bio' in player && typeof player.bio === 'string' && player.bio.length > 0
      ? player.bio
      : `Imported from the ${sourceInfo?.sourceSeasonKey ?? definition.season.seasonKey} catalog.`;
  const personality =
    'personality' in player && typeof player.personality === 'string' && player.personality.length > 0
      ? player.personality
      : 'Catalog import';
  return {
    id: player.id,
    definition: player,
    displayName: player.displayName,
    nickname: player.nickname ?? null,
    position: player.position,
    age: player.age ?? null,
    ...(appearance === undefined ? {} : { appearance }),
    ...(sourceInfo === null
      ? {}
      : {
          portraitPlayerId: sourceInfo.sourcePlayerId,
          portraitSeasonKey: sourceInfo.sourceSeasonKey,
          ...(portraitFranchiseId === undefined ? {} : { portraitFranchiseId }),
        }),
    ...(sourceLabel === undefined ? {} : { sourceLabel }),
    isSource,
    overallLabel,
    contractLabel,
    bio,
    personality,
  };
}

function modifierValueLabel(key: UniverseSettingKey, value: number): string {
  const definition = UNIVERSE_SETTING_DEFINITIONS.find((entry) => entry.key === key);
  if (definition === undefined) return String(value);
  const stop = labelForUniverseSettingValue(definition, value);
  if (key === 'injuryFrequency') return `${String(value)}%${stop ? ` · ${stop}` : ''}`;
  return stop !== null ? `${String(value)} · ${stop}` : String(value);
}

function buildPresentation(definition: RebuildRushScenarioDefinition): RebuildRushScenarioPresentation {
  const players = definition.roster.players.map((player) => playerPresentation(definition, player));
  const byId = new Map(players.map((player) => [player.id, player] as const));
  const hero = byId.get(definition.presentation.heroPlayerId) ?? players[0]!;
  const featuredPlayers = definition.presentation.featuredPlayerIds
    .map((id) => byId.get(id))
    .filter((player): player is RebuildRushPlayerPresentation => player !== undefined);
  const sortedObjectives = definition.objectives;
  const payroll = definition.roster.players.reduce((sum, player) => sum + (player.contract?.salaryDollars ?? 0), 0);
  const extraFirsts = definition.pickObligations.filter(
    (obligation) =>
      obligation.kind === 'pick' &&
      obligation.round === 1 &&
      obligation.ownerTeamId === definition.team.teamId &&
      obligation.originalTeamId !== definition.team.teamId,
  );
  const owedFirsts = definition.pickObligations.filter(
    (obligation) =>
      obligation.kind !== 'remove' &&
      obligation.round === 1 &&
      ((obligation.kind === 'pick' &&
        obligation.originalTeamId === definition.team.teamId &&
        obligation.ownerTeamId !== definition.team.teamId) ||
        obligation.kind === 'swap'),
  );
  const startingFirstRoundPicksNote =
    owedFirsts.length > 0
      ? `Owes ${String(owedFirsts.length)} future first-round asset${owedFirsts.length === 1 ? '' : 's'}`
      : extraFirsts.length > 0
        ? `Owns all own firsts + ${String(extraFirsts.length)} extra first-round asset${extraFirsts.length === 1 ? '' : 's'}`
        : 'Owns all original first-round picks';
  const lockedModifiers = UNIVERSE_SETTING_DEFINITIONS.map((setting) => ({
    key: setting.key,
    label: setting.label,
    value: modifierValueLabel(setting.key, definition.lockedSettings[setting.key]),
  }));
  const houseRules: RebuildRushHouseRulePresentation[] = [
    ...definition.restrictions.map((restriction) => ({
      id: restriction.id,
      label: restriction.label ?? defaultRestrictionLabel(restriction),
      description: restriction.description ?? '',
    })),
    ...definition.bonuses
      .filter((bonus) => bonus.condition.type === 'never-trade-first-round-pick')
      .map((bonus) => ({ id: bonus.id, label: bonus.label, description: bonus.description })),
  ];
  const rivalry =
    definition.rivalry === undefined
      ? null
      : {
          teamId: definition.rivalry.teamId,
          teamName: definition.rivalry.teamName ?? definition.rivalry.teamId,
          franchisePlayerName:
            definition.opponents
              .find((opponent) => opponent.teamId === definition.rivalry?.teamId)
              ?.roster.players.find((player) => player.id === definition.rivalry?.franchisePlayerId)?.displayName ?? null,
        };
  const targetSeasons = definition.targetSeasons ?? null;
  const lengthClass = definition.lengthClass ?? (targetSeasons === null ? null : lengthClassForSeasons(targetSeasons));
  return {
    id: definition.id,
    definition,
    hero,
    featuredPlayers,
    players,
    difficultyTone: definition.difficulty === 'Medium' ? 'positive' : definition.difficulty === 'Hard' ? 'accent' : 'negative',
    difficultyStars: definition.difficultyStars ?? starsForLegacyDifficulty(definition.difficulty),
    targetSeasons,
    targetLabel:
      targetSeasons === null
        ? `${String(definition.expectedSeasons.min)}–${String(definition.expectedSeasons.max)} seasons`
        : `${String(targetSeasons)}-season target`,
    lengthClass,
    lengthLabel: lengthClass === null ? null : LENGTH_LABELS[lengthClass],
    categoryLabel: definition.category === undefined ? null : CATEGORY_LABELS[definition.category],
    expectedLabel: `${String(definition.expectedSeasons.min)}–${String(definition.expectedSeasons.max)} seasons`,
    eliteLabel: `${String(definition.eliteSeasons)} season${definition.eliteSeasons === 1 ? '' : 's'} or fewer`,
    primaryObjective: sortedObjectives[0]!,
    objectives: sortedObjectives,
    bonuses: definition.bonuses,
    bonusPointsTotal: definition.bonuses.reduce((sum, bonus) => sum + bonus.points, 0),
    houseRules,
    rivalry,
    gradingCategories: definition.grading.categories,
    startingSituation: definition.presentation.startingSituation,
    lockedModifiers,
    rosterCount: definition.roster.players.length,
    startingPayrollDollars: payroll,
    startingFirstRoundPicksNote,
  };
}

export const REBUILD_RUSH_UI_LIST: readonly RebuildRushScenarioPresentation[] = REBUILD_RUSH_SCENARIOS.map(buildPresentation);

export function rebuildRushPresentationFor(
  scenarioId: string | null | undefined,
  contentVersion?: number | null,
): RebuildRushScenarioPresentation | null {
  if (scenarioId == null) return null;
  if (contentVersion !== undefined && contentVersion !== null) {
    const definition = rebuildRushDefinitionForAttempt(scenarioId, contentVersion);
    return definition === null ? null : buildPresentation(definition);
  }
  return REBUILD_RUSH_UI_LIST.find((entry) => entry.id === scenarioId) ?? null;
}

export function isRebuildRushRun(run: Pick<UniverseState, 'challenge'> | null | undefined): boolean {
  return run?.challenge !== undefined;
}

export function isLegacyHotSeatRun(run: Pick<UniverseState, 'variant' | 'challenge' | 'header'> | null | undefined): boolean {
  if (run == null) return false;
  if (run.challenge !== undefined) return false;
  const variant = run.variant ?? 'hot-seat';
  return variant === 'hot-seat';
}

export function rebuildRushTrackerFor(run: UniverseState): RebuildRushTrackerSnapshot | null {
  const definition = rebuildRushDefinitionForState(run);
  if (definition === null) return null;
  return buildRebuildRushTracker(run, definition);
}

export function rebuildRushRivalryForState(
  run: UniverseState,
): {
  readonly teamId: string;
  readonly teamName: string;
  readonly franchisePlayerName: string | null;
  readonly tracker: RebuildRushTrackerSnapshot;
} | null {
  const presentation = rebuildRushPresentationFor(run.challenge?.scenarioId, run.challenge?.contentVersion);
  const tracker = rebuildRushTrackerFor(run);
  if (presentation?.rivalry == null || tracker === null) return null;
  return { ...presentation.rivalry, tracker };
}

export function rebuildRushPersonalRecordFor(
  records: readonly HotSeatScenarioRecord[],
  scenarioId: string | null | undefined,
): RebuildRushPersonalRecord | null {
  if (scenarioId == null) return null;
  const record = records.find((entry) => entry.scenarioId === scenarioId);
  return record?.rebuildRush ?? null;
}

export function earnedStarsFor(personal: RebuildRushPersonalRecord | null, scenarioId: string | null | undefined): number {
  const totalBonuses = rebuildRushPresentationFor(scenarioId)?.bonuses.length ?? 0;
  if (personal === null) return 0;
  return Math.min(totalBonuses, new Set(personal.earnedBonusIds).size);
}

export function collectionProgressFor(records: readonly HotSeatScenarioRecord[]): {
  readonly completed: number;
  readonly totalScenarios: number;
  readonly stars: number;
  readonly totalStars: number;
  readonly bestGrade: string | null;
  readonly bestScore: number | null;
} {
  let completed = 0;
  let stars = 0;
  let totalStars = 0;
  let bestGrade: string | null = null;
  let bestScore: number | null = null;
  for (const presentation of REBUILD_RUSH_UI_LIST) {
    totalStars += presentation.bonuses.length;
    const personal = rebuildRushPersonalRecordFor(records, presentation.id);
    if (personal === null) continue;
    if (personal.completions > 0) completed += 1;
    stars += earnedStarsFor(personal, presentation.id);
    if (personal.bestResult !== null && (bestScore === null || personal.bestResult.score > bestScore)) {
      bestScore = personal.bestResult.score;
      bestGrade = personal.bestResult.grade;
    }
  }
  return { completed, totalScenarios: REBUILD_RUSH_UI_LIST.length, stars, totalStars, bestGrade, bestScore };
}

export function savedRunForScenario(slots: readonly UniverseSaveSummary[], scenarioId: string): UniverseSaveSummary | null {
  const matching = slots
    .filter((slot) => slot.kind === 'hot-seat' && slot.scenarioId === scenarioId)
    .sort((left, right) => right.updatedAtIso.localeCompare(left.updatedAtIso));
  return matching[0] ?? null;
}

export function slotStatusLabel(slot: UniverseSaveSummary | null): string | null {
  if (slot === null) return null;
  if (slot.status === 'completed') return 'Completed — open report';
  if (slot.status === 'continued') return 'Continuing ungraded';
  if (slot.status === 'fired') return 'Legacy run ended';
  return 'In progress';
}

export function isRebuildRushScenario(value: string | null | undefined): value is RebuildRushScenarioId {
  return isRebuildRushScenarioId(value);
}
