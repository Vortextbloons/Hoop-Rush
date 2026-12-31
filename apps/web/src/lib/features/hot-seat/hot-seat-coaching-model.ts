import {
  HOT_SEAT_TWO_WAY_GAME_LIMIT,
  type HotSeatOffseasonProgram,
  type HotSeatPlayer,
  type HotSeatRotationProjection,
  type HotSeatState,
  type HotSeatTeamHealth,
  type HotSeatTrainingFocus,
  type HotSeatTrainingIntensity,
  type PlayerId,
} from '@hoop-rush/data-contracts';
import { hotSeatRotationProjectionFor } from '@hoop-rush/engine';
import { formatPositions } from '#lib/player-positions.js';
import type { RosterListBadge, RosterListRow } from '#lib/ui/player-view.js';
import {
  offseasonProgramLabel,
  trainingFocusLabel,
  trainingIntensityLabel,
} from './hot-seat-presentation.js';
import {
  rotationDraftCoaching,
  rotationDraftSignature,
  validateRotationDraft,
  type HotSeatRotationDraft,
  type HotSeatRotationPresetId,
  type HotSeatRotationValidation,
} from './hot-seat-rotation-draft.js';

export interface HotSeatRotationPresetOption {
  readonly id: HotSeatRotationPresetId;
  readonly label: string;
  readonly count: number;
  readonly hint: string;
}

export const HOT_SEAT_ROTATION_PRESET_OPTIONS: ReadonlyArray<HotSeatRotationPresetOption> = [
  { id: 'tight-8', label: 'Tight 8', count: 8, hint: 'Playoff crunch · heavy starter load' },
  {
    id: 'balanced-9',
    label: 'Balanced 9',
    count: 9,
    hint: 'Standard rotation · even bench minutes',
  },
  { id: 'deep-10', label: 'Deep 10', count: 10, hint: 'Load management · deeper bench run' },
];

export interface HotSeatCoachingPlanValues {
  readonly intensity: HotSeatTrainingIntensity;
  readonly devPlayerId: string;
  readonly trainingFocus: string;
  readonly offseasonProgram: string;
}

export interface HotSeatCoachingModelInput extends HotSeatCoachingPlanValues {
  readonly run: HotSeatState;
  readonly roster: readonly HotSeatPlayer[];
  readonly health: HotSeatTeamHealth | undefined;
  readonly draft: HotSeatRotationDraft;
  readonly savedSignature: string;
}

export interface HotSeatPlanSummaryCell {
  readonly label: string;
  readonly value: string;
  readonly changed: boolean;
}

export interface HotSeatCoachingTabOption {
  readonly value: 'rotation' | 'warroom' | 'methodology';
  readonly label: string;
  readonly badge: string | null;
}

export function hotSeatTwoWayGamesPlayedOf(run: HotSeatState): Map<string, number> {
  return new Map(
    Object.entries(run.season.health[run.userTeamId]?.players ?? {}).map(([playerId, entry]) => [
      playerId,
      entry.gamesPlayed,
    ]),
  );
}

export function hotSeatInjuredIdsOf(
  roster: readonly HotSeatPlayer[],
  health: HotSeatTeamHealth | undefined,
  phase: HotSeatState['phase'],
): ReadonlySet<string> {
  return new Set(
    roster
      .filter(
        (player) =>
          (health?.players[player.playerId]?.injuryGamesRemaining ?? 0) > 0 ||
          (phase === 'regular-season' &&
            player.rosterSlot === 'two-way' &&
            (health?.players[player.playerId]?.gamesPlayed ?? 0) >= HOT_SEAT_TWO_WAY_GAME_LIMIT),
      )
      .map((player) => player.playerId),
  );
}

export function hotSeatCoachingDirtyOf(
  run: HotSeatState,
  plan: Omit<HotSeatCoachingPlanValues, 'devPlayerId'> & { readonly devPlayerId: string },
): boolean {
  return (
    plan.intensity !== (run.coaching.trainingIntensity ?? 'standard') ||
    plan.devPlayerId !== (run.coaching.developmentPlayerId ?? '') ||
    plan.trainingFocus !== (run.coaching.trainingFocus ?? '') ||
    plan.offseasonProgram !== (run.coaching.offseasonProgram ?? '')
  );
}

export function hotSeatCoachingPreviewOf(
  run: HotSeatState,
  roster: readonly HotSeatPlayer[],
  health: HotSeatTeamHealth | undefined,
  draft: HotSeatRotationDraft,
  plan: HotSeatCoachingPlanValues,
): HotSeatRotationProjection {
  return hotSeatRotationProjectionFor(
    roster,
    rotationDraftCoaching(
      {
        ...run.coaching,
        trainingIntensity: plan.intensity,
        trainingFocus:
          plan.trainingFocus === '' ? null : (plan.trainingFocus as HotSeatTrainingFocus),
        offseasonProgram:
          plan.offseasonProgram === '' ? null : (plan.offseasonProgram as HotSeatOffseasonProgram),
        developmentPlayerId: plan.devPlayerId === '' ? null : (plan.devPlayerId as PlayerId),
      },
      draft,
    ),
    health,
  );
}

export function hotSeatPlanSummaryOf(
  run: HotSeatState,
  plan: HotSeatCoachingPlanValues,
  devPlayer: HotSeatPlayer | null,
): readonly HotSeatPlanSummaryCell[] {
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
      value:
        plan.trainingFocus === ''
          ? 'Balanced'
          : trainingFocusLabel(plan.trainingFocus as HotSeatTrainingFocus),
      changed: plan.trainingFocus !== (run.coaching.trainingFocus ?? ''),
    },
    {
      label: 'Summer',
      value:
        plan.offseasonProgram === ''
          ? 'No program'
          : offseasonProgramLabel(plan.offseasonProgram as HotSeatOffseasonProgram),
      changed: plan.offseasonProgram !== (run.coaching.offseasonProgram ?? ''),
    },
  ];
}

export function hotSeatCoachingTabOptionsOf(input: {
  readonly rotationDirty: boolean;
  readonly coachingDirty: boolean;
  readonly schemeId: HotSeatState['coaching']['schemeId'];
}): readonly HotSeatCoachingTabOption[] {
  return [
    {
      value: 'rotation',
      label: 'Rotation',
      badge: input.rotationDirty ? 'Unsaved' : null,
    },
    {
      value: 'warroom',
      label: 'War room',
      badge: input.schemeId === undefined ? 'New' : null,
    },
    {
      value: 'methodology',
      label: 'Methodology',
      badge: input.coachingDirty ? 'Unsaved' : null,
    },
  ];
}

export function buildHotSeatCoachingModel(input: HotSeatCoachingModelInput) {
  const { run, roster, health, draft, savedSignature } = input;
  const plan: HotSeatCoachingPlanValues = {
    intensity: input.intensity,
    devPlayerId: input.devPlayerId,
    trainingFocus: input.trainingFocus,
    offseasonProgram: input.offseasonProgram,
  };

  const injuredIds = hotSeatInjuredIdsOf(roster, health, run.phase);
  const rotationDirty = rotationDraftSignature(draft) !== savedSignature;
  const validation: HotSeatRotationValidation = validateRotationDraft(draft, roster);
  const coachingDirty = hotSeatCoachingDirtyOf(run, plan);
  const preview = hotSeatCoachingPreviewOf(run, roster, health, draft, plan);
  const devPreviewMinutes =
    plan.devPlayerId === ''
      ? null
      : (preview.players.find((entry) => entry.playerId === plan.devPlayerId)?.projectedMinutes ??
        null);
  const devTension = devPreviewMinutes !== null && devPreviewMinutes < 12;
  const devPlayer =
    plan.devPlayerId === ''
      ? null
      : (roster.find((player) => player.playerId === plan.devPlayerId) ?? null);
  const planSummary = hotSeatPlanSummaryOf(run, plan, devPlayer);
  const coachingTabOptions = hotSeatCoachingTabOptionsOf({
    rotationDirty,
    coachingDirty,
    schemeId: run.coaching.schemeId,
  });
  const rotationActiveCount = roster.filter(
    (player) => (draft.minuteTargets[player.playerId] ?? 0) > 0,
  ).length;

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

export function buildHotSeatDevelopmentRows(input: {
  readonly roster: readonly HotSeatPlayer[];
  readonly preview: HotSeatRotationProjection;
  readonly draft: HotSeatRotationDraft;
  readonly injuredIds: ReadonlySet<string>;
  readonly devSearch: string;
}): RosterListRow[] {
  const { roster, preview, draft, injuredIds } = input;
  const query = input.devSearch.trim().toLowerCase();
  const minutesById = new Map(
    preview.players.map((entry) => [entry.playerId, entry.projectedMinutes]),
  );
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
        portrait: player.portrait,
        meta: `${formatPositions(player.positions.playable)} · Age ${player.age} · Pot ${potential}`,
        overall,
        minutes,
        minutesUnit: 'm',
        injured: injuredIds.has(player.playerId),
        badges,
      };
    });
}
