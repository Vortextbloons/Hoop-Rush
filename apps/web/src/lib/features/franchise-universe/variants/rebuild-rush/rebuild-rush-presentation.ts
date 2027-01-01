import {
  UNIVERSE_SETTING_DEFINITIONS,
  labelForUniverseSettingValue,
  rebuildRushGradeForScore,
  type ProspectPortraitDescriptor,
  type RebuildRushBonusDefinition,
  type RebuildRushGradingCategoryDefinition,
  type RebuildRushObjectiveDefinition,
  type RebuildRushPersonalRecord,
  type RebuildRushPlayerDefinition,
  type RebuildRushScenarioDefinition,
  type RebuildRushScenarioId,
  type UniverseSettingKey,
  type UniverseSettings,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import type { HotSeatScenarioRecord, UniverseSaveSummary } from '@hoop-rush/application/franchise-universe';
import {
  REBUILD_RUSH_SCENARIOS,
  buildRebuildRushTracker,
  isRebuildRushScenarioId,
  rebuildRushDefinitionForAttempt,
  rebuildRushDefinitionForState,
  rebuildRushPortraitFor,
  rebuildRushScenarioDefinitionOrNull,
  type RebuildRushTrackerSnapshot,
} from '@hoop-rush/engine';

export interface RebuildRushPlayerPresentation {
  readonly id: string;
  readonly definition: RebuildRushPlayerDefinition;
  readonly portrait: ProspectPortraitDescriptor;
  readonly overallLabel: string;
  readonly contractLabel: string;
}

export interface RebuildRushScenarioPresentation {
  readonly id: RebuildRushScenarioId;
  readonly definition: RebuildRushScenarioDefinition;
  readonly hero: RebuildRushPlayerPresentation;
  readonly featuredPlayers: readonly RebuildRushPlayerPresentation[];
  readonly players: readonly RebuildRushPlayerPresentation[];
  readonly difficultyTone: 'positive' | 'accent' | 'negative';
  readonly expectedLabel: string;
  readonly eliteLabel: string;
  readonly primaryObjective: RebuildRushObjectiveDefinition;
  readonly objectives: readonly RebuildRushObjectiveDefinition[];
  readonly bonuses: readonly RebuildRushBonusDefinition[];
  readonly gradingCategories: readonly RebuildRushGradingCategoryDefinition[];
  readonly startingSituation: readonly string[];
  readonly lockedModifiers: readonly { readonly key: UniverseSettingKey; readonly label: string; readonly value: string }[];
  readonly rosterCount: number;
  readonly startingPayrollDollars: number;
  readonly startingFirstRoundPicksNote: string;
}

function formatMoneyCompact(dollars: number): string {
  return `$${(dollars / 1_000_000).toFixed(1)}M`;
}

function playerPresentation(
  definition: RebuildRushScenarioDefinition,
  player: RebuildRushPlayerDefinition,
  index: number,
): RebuildRushPlayerPresentation {
  return {
    id: player.id,
    definition: player,
    portrait: rebuildRushPortraitFor(definition.id, player, index),
    overallLabel: player.overallTarget !== undefined ? `${String(player.overallTarget)} OVR` : 'TBD',
    contractLabel: `${formatMoneyCompact(player.contract.salaryDollars)} × ${String(player.contract.yearsRemaining)}y`,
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
  const players = definition.roster.players.map((player, index) => playerPresentation(definition, player, index));
  const byId = new Map(players.map((player) => [player.id, player] as const));
  const hero = byId.get(definition.presentation.heroPlayerId) ?? players[0]!;
  const featuredPlayers = definition.presentation.featuredPlayerIds
    .map((id) => byId.get(id))
    .filter((player): player is RebuildRushPlayerPresentation => player !== undefined);
  const sortedObjectives = definition.objectives;
  const payroll = definition.roster.players.reduce((sum, player) => sum + player.contract.salaryDollars, 0);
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
  return {
    id: definition.id,
    definition,
    hero,
    featuredPlayers,
    players,
    difficultyTone: definition.difficulty === 'Medium' ? 'positive' : definition.difficulty === 'Hard' ? 'accent' : 'negative',
    expectedLabel: `${String(definition.expectedSeasons.min)}–${String(definition.expectedSeasons.max)} seasons`,
    eliteLabel: `${String(definition.eliteSeasons)} season${definition.eliteSeasons === 1 ? '' : 's'} or fewer`,
    primaryObjective: sortedObjectives[0]!,
    objectives: sortedObjectives,
    bonuses: definition.bonuses,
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

export function rebuildRushPlayerDefinitionFor(
  scenarioId: string | null | undefined,
  contentId: string | null | undefined,
  contentVersion?: number | null,
): RebuildRushPlayerDefinition | null {
  if (contentId == null) return null;
  const presentation = rebuildRushPresentationFor(scenarioId, contentVersion);
  return presentation?.players.find((player) => player.id === contentId)?.definition ?? null;
}

export function rebuildRushPlayerDefinitionForRuntimeId(
  scenarioId: string | null | undefined,
  playerId: string | null | undefined,
  contentVersion?: number | null,
): RebuildRushPlayerDefinition | null {
  if (playerId == null) return null;
  const definition =
    contentVersion === undefined || contentVersion === null
      ? rebuildRushScenarioDefinitionOrNull(scenarioId)
      : rebuildRushDefinitionForAttempt(scenarioId ?? '', contentVersion);
  const presentation = rebuildRushPresentationFor(scenarioId, contentVersion);
  if (definition === null || presentation === null) return null;
  const original = definition.roster.players.find((player) => playerId.endsWith(`-${player.id}`));
  return original ?? null;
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

export function gradeRank(grade: string | null | undefined): number {
  switch (grade) {
    case 'S+':
      return 7;
    case 'S':
      return 6;
    case 'A':
    case 'A+':
      return 5;
    case 'B':
    case 'B+':
      return 4;
    case 'C':
    case 'C+':
      return 3;
    case 'D':
    case 'D-':
      return 2;
    case 'F':
      return 1;
    default:
      return 0;
  }
}

export function liveGradePreview(score: number): string {
  return rebuildRushGradeForScore(score);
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

export function lockedModifierSummary(
  settings: UniverseSettings,
): readonly { readonly key: UniverseSettingKey; readonly label: string; readonly value: string }[] {
  return UNIVERSE_SETTING_DEFINITIONS.map((definition) => ({
    key: definition.key,
    label: definition.label,
    value: modifierValueLabel(definition.key, settings[definition.key]),
  }));
}

export function isRebuildRushScenario(value: string | null | undefined): value is RebuildRushScenarioId {
  return isRebuildRushScenarioId(value);
}
