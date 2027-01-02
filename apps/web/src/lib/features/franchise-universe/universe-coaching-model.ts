import {
  UNIVERSE_TWO_WAY_GAME_LIMIT,
  type UniverseOffseasonProgram,
  type UniversePlayer,
  type UniverseRotationProjection,
  type UniverseState,
  type UniverseTeamHealth,
  type UniverseTrainingFocus,
  type UniverseTrainingIntensity,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import { universeRotationProjectionFor } from '@hoop-rush/engine';
import { formatPositions } from '#lib/player-positions.js';
import type { RosterListBadge, RosterListRow } from '#lib/ui/player-view.js';
import { offseasonProgramLabel, trainingFocusLabel, trainingIntensityLabel, appearanceWithTeamJersey } from './universe-presentation.js';
import {
  rotationDraftCoaching,
  rotationDraftSignature,
  validateRotationDraft,
  type UniverseRotationDraft,
  type UniverseRotationPresetId,
  type UniverseRotationValidation,
} from './universe-rotation-draft.js';

export interface UniverseRotationPresetOption {
  readonly id: UniverseRotationPresetId;
  readonly label: string;
  readonly count: number;
  readonly hint: string;
}

export const UNIVERSE_ROTATION_PRESET_OPTIONS: ReadonlyArray<UniverseRotationPresetOption> = [
  { id: 'tight-8', label: 'Tight 8', count: 8, hint: 'Playoff crunch · heavy starter load' },
  { id: 'balanced-9', label: 'Balanced 9', count: 9, hint: 'Standard rotation · even bench minutes' },
  { id: 'deep-10', label: 'Deep 10', count: 10, hint: 'Load management · deeper bench run' },
];

export interface UniverseCoachingPlanValues {
  readonly intensity: UniverseTrainingIntensity;
  readonly devPlayerId: string;
  readonly trainingFocus: string;
  readonly offseasonProgram: string;
}

export interface UniverseCoachingModelInput extends UniverseCoachingPlanValues {
  readonly run: UniverseState;
  readonly roster: readonly UniversePlayer[];
  readonly health: UniverseTeamHealth | undefined;
  readonly draft: UniverseRotationDraft;
  readonly savedSignature: string;
}

export interface UniversePlanSummaryCell {
  readonly label: string;
  readonly value: string;
  readonly changed: boolean;
}

export interface UniverseCoachingTabOption {
  readonly value: 'rotation' | 'warroom' | 'methodology';
  readonly label: string;
  readonly badge: string | null;
}

/**
 * Featured growth target when no focus player is picked: the young player
 * with the most realistic headroom left (potential minus current overall).
 */
export function recommendedDevelopmentPlayerOf(roster: readonly UniversePlayer[]): UniversePlayer | null {
  const headroom = (player: UniversePlayer): number => player.potentialOverall - player.summaryRatings.overallRating;
  return roster.filter((player) => player.age <= 24).sort((left, right) => headroom(right) - headroom(left))[0] ?? null;
}

export interface FeaturedSkillSpotlight {
  readonly label: string;
  readonly value: number;
}

/** Top-three rated skills for the featured development player, labels spaced out. */
export function featuredSkillsOf(player: UniversePlayer | null): FeaturedSkillSpotlight[] {
  if (player === null) return [];
  return Object.entries(player.detailedRatings)
    .filter((entry): entry is [string, number] => typeof entry[1] === 'number')
    .sort((left, right) => right[1] - left[1])
    .slice(0, 3)
    .map(([key, value]) => ({ label: key.replace(/([a-z])([A-Z])/g, '$1 $2'), value: Math.round(value) }));
}

export function universeTwoWayGamesPlayedOf(run: UniverseState): Map<string, number> {
  return new Map(
    Object.entries(run.season.health[run.userTeamId]?.players ?? {}).map(([playerId, entry]) => [playerId, entry.gamesPlayed]),
  );
}

function universeInjuredIdsOf(
  roster: readonly UniversePlayer[],
  health: UniverseTeamHealth | undefined,
  phase: UniverseState['phase'],
): ReadonlySet<string> {
  return new Set(
    roster
      .filter(
        (player) =>
          (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0 ||
          (phase === 'regular-season' &&
            player.rosterSlot === 'two-way' &&
            (health?.players[player.playerId]?.gamesPlayed ?? 0) >= UNIVERSE_TWO_WAY_GAME_LIMIT),
      )
      .map((player) => player.playerId),
  );
}

function universeCoachingDirtyOf(
  run: UniverseState,
  plan: Omit<UniverseCoachingPlanValues, 'devPlayerId'> & { readonly devPlayerId: string },
): boolean {
  return (
    plan.intensity !== (run.coaching.trainingIntensity ?? 'standard') ||
    plan.devPlayerId !== (run.coaching.developmentPlayerId ?? '') ||
    plan.trainingFocus !== (run.coaching.trainingFocus ?? '') ||
    plan.offseasonProgram !== (run.coaching.offseasonProgram ?? '')
  );
}

function universeCoachingPreviewOf(
  run: UniverseState,
  roster: readonly UniversePlayer[],
  health: UniverseTeamHealth | undefined,
  draft: UniverseRotationDraft,
  plan: UniverseCoachingPlanValues,
): UniverseRotationProjection {
  return universeRotationProjectionFor(
    roster,
    rotationDraftCoaching(
      {
        ...run.coaching,
        trainingIntensity: plan.intensity,
        trainingFocus: plan.trainingFocus === '' ? null : (plan.trainingFocus as UniverseTrainingFocus),
        offseasonProgram: plan.offseasonProgram === '' ? null : (plan.offseasonProgram as UniverseOffseasonProgram),
        developmentPlayerId: plan.devPlayerId === '' ? null : (plan.devPlayerId as PlayerId),
      },
      draft,
    ),
    health,
  );
}

function universePlanSummaryOf(
  run: UniverseState,
  plan: UniverseCoachingPlanValues,
  devPlayer: UniversePlayer | null,
): readonly UniversePlanSummaryCell[] {
  return [
    {
      label: 'Load',
      value: trainingIntensityLabel(plan.intensity),
      changed: plan.intensity !== (run.coaching.trainingIntensity ?? 'standard'),
    },
    {
      label: 'Dev focus',
      value: devPlayer?.displayName ?? 'Balanced',
      changed: plan.devPlayerId !== (run.coaching.developmentPlayerId ?? ''),
    },
    {
      label: 'Skill focus',
      value: plan.trainingFocus === '' ? 'Balanced' : trainingFocusLabel(plan.trainingFocus as UniverseTrainingFocus),
      changed: plan.trainingFocus !== (run.coaching.trainingFocus ?? ''),
    },
    {
      label: 'Summer',
      value: plan.offseasonProgram === '' ? 'No program' : offseasonProgramLabel(plan.offseasonProgram as UniverseOffseasonProgram),
      changed: plan.offseasonProgram !== (run.coaching.offseasonProgram ?? ''),
    },
  ];
}

function universeCoachingTabOptionsOf(input: {
  readonly rotationDirty: boolean;
  readonly coachingDirty: boolean;
  readonly schemeId: UniverseState['coaching']['schemeId'];
}): readonly UniverseCoachingTabOption[] {
  return [
    { value: 'rotation', label: 'Rotation', badge: input.rotationDirty ? 'Unsaved' : null },
    { value: 'warroom', label: 'Game plan', badge: input.schemeId === undefined ? 'New' : null },
    { value: 'methodology', label: 'Development', badge: input.coachingDirty ? 'Unsaved' : null },
  ];
}

export function buildUniverseCoachingModel(input: UniverseCoachingModelInput) {
  const { run, roster, health, draft, savedSignature } = input;
  const plan: UniverseCoachingPlanValues = {
    intensity: input.intensity,
    devPlayerId: input.devPlayerId,
    trainingFocus: input.trainingFocus,
    offseasonProgram: input.offseasonProgram,
  };

  const injuredIds = universeInjuredIdsOf(roster, health, run.phase);
  const rotationDirty = rotationDraftSignature(draft) !== savedSignature;
  const validation: UniverseRotationValidation = validateRotationDraft(draft, roster);
  const coachingDirty = universeCoachingDirtyOf(run, plan);
  const preview = universeCoachingPreviewOf(run, roster, health, draft, plan);
  const devPreviewMinutes =
    plan.devPlayerId === '' ? null : (preview.players.find((entry) => entry.playerId === plan.devPlayerId)?.projectedMinutes ?? null);
  const devTension = devPreviewMinutes !== null && devPreviewMinutes < 12;
  const devPlayer = plan.devPlayerId === '' ? null : (roster.find((player) => player.playerId === plan.devPlayerId) ?? null);
  const planSummary = universePlanSummaryOf(run, plan, devPlayer);
  const coachingTabOptions = universeCoachingTabOptionsOf({ rotationDirty, coachingDirty, schemeId: run.coaching.schemeId });
  const rotationActiveCount = roster.filter((player) => (draft.minuteTargets[player.playerId] ?? 0) > 0).length;

  return {
    injuredIds,
    rotationDirty,
    validation,
    coachingDirty,
    preview,
    devPreviewMinutes,
    devTension,
    devPlayer,
    planSummary,
    coachingTabOptions,
    rotationActiveCount,
  };
}

export function buildUniverseDevelopmentRows(input: {
  readonly roster: readonly UniversePlayer[];
  readonly preview: UniverseRotationProjection;
  readonly draft: UniverseRotationDraft;
  readonly injuredIds: ReadonlySet<string>;
  readonly devSearch: string;
}): RosterListRow[] {
  const { roster, preview, draft, injuredIds } = input;
  const query = input.devSearch.trim().toLowerCase();
  const minutesById = new Map(preview.players.map((entry) => [entry.playerId, entry.projectedMinutes]));
  return roster
    .filter((player) => query === '' || player.displayName.toLowerCase().includes(query))
    .map((player) => {
      const overall = Math.round(player.summaryRatings.overallRating);
      const potential = Math.round(player.potentialOverall);
      const minutes = minutesById.get(player.playerId) ?? 0;
      const badges: RosterListBadge[] = [];
      if (draft.startingFive.includes(player.playerId)) {
        badges.push({ label: 'Starter', kind: 'starter' });
      }
      if (injuredIds.has(player.playerId)) {
        badges.push({ label: 'Out', kind: 'out' });
      } else if (minutes > 0 && minutes < 10) {
        badges.push({ label: 'Low mins', kind: 'warn' });
      }
      return {
        id: player.playerId,
        name: player.displayName,
        portraitId: player.playerId,
        appearance: appearanceWithTeamJersey(player),
        meta: `${formatPositions(player.positions.playable)} · Age ${player.age} · Pot ${potential}`,
        overall,
        minutes,
        minutesUnit: 'm',
        injured: injuredIds.has(player.playerId),
        badges,
      };
    });
}
