import type {
  HoopLegacyCareer,
  HoopLegacyDevelopmentFocus,
  HoopLegacyDraftFacts,
  HoopLegacyPlayerState,
  HoopLegacyUniverse,
  SimulationPlayer,
} from '@hoop-rush/data-contracts';
import type { HoopLegacyDevelopmentFocusOptionView } from './hoop-legacy-view.js';

/** The live roster facts a career screen reads about the controlled athlete. */
export interface HoopLegacyControlledPlayerState {
  readonly playerId: string;
  readonly displayName: string;
  readonly age: number;
  readonly overall: number;
  readonly positions: SimulationPlayer['positions'];
  readonly portraitId: string | null;
  readonly contractYearsRemaining: number | null;
  readonly bankedDevelopmentPoints: number;
  readonly isRostered: boolean;
}

/** The live roster row for one player, when the save uses the canonical league. */
export function hoopLegacyPlayerStateOf(
  universe: HoopLegacyUniverse,
  playerId: string,
): HoopLegacyPlayerState | null {
  const league = universe.league ?? null;
  if (league === null || !('teams' in league)) return null;
  for (const team of league.teams) {
    const state = team.roster.find((entry) => entry.player.playerId === playerId);
    if (state !== undefined) return state;
  }
  return league.freeAgents.find((entry) => entry.player.playerId === playerId) ?? null;
}

function sourceContractYears(career: HoopLegacyCareer): number | null {
  if (career.placement?.kind === 'drafted') return 3;
  if (career.placement?.kind === 'signed') return 1;
  return null;
}

/**
 * Resolves the controlled athlete from the canonical live league after the
 * first turnover, and from the saved draft before it. Both paths feed the
 * career header, offseason choices, and history summary.
 */
export function hoopLegacyControlledPlayerStateOf(
  universe: HoopLegacyUniverse,
  career: HoopLegacyCareer,
  draft: HoopLegacyDraftFacts | null,
): HoopLegacyControlledPlayerState {
  const prospect = draft?.prospects.find(
    (candidate) => candidate.prospectId === career.controlledPlayerId,
  );
  const state = hoopLegacyPlayerStateOf(universe, career.controlledPlayerId);
  const seasonNumber = universe.seasonNumber ?? 1;
  const displayName =
    state?.player.displayName ??
    prospect?.player.displayName ??
    draft?.scouting.displayName ??
    'Your player';
  const positions = state?.player.positions ?? prospect?.player.positions ?? [];
  const overall =
    state?.player.overall ??
    prospect?.overall ??
    draft?.scouting.overall ??
    career.retirement?.overall ??
    0;
  const age =
    state?.age ??
    career.retirement?.age ??
    (prospect === undefined ? (draft?.scouting.age ?? 0) : prospect.age + (seasonNumber - 1));
  return {
    playerId: career.controlledPlayerId,
    displayName,
    age,
    overall,
    positions,
    portraitId: prospect?.portraitId ?? null,
    contractYearsRemaining: state?.contract.yearsRemaining ?? sourceContractYears(career),
    bankedDevelopmentPoints: state?.development.bankedPoints ?? 0,
    isRostered: state !== null && career.status === 'active',
  };
}

/** The grouped training focuses the offseason planner offers. */
export const HOOP_LEGACY_TRAINING_FOCUS_OPTIONS: readonly HoopLegacyDevelopmentFocusOptionView[] = [
  {
    id: 'scoring',
    label: 'Scoring',
    description: 'Inside scoring and close shots around the rim.',
  },
  {
    id: 'shooting',
    label: 'Shooting',
    description: 'Midrange, three-point, and free-throw work.',
  },
  {
    id: 'playmaking',
    label: 'Playmaking',
    description: 'Ball handling, passing, and offensive IQ.',
  },
  {
    id: 'defense',
    label: 'Defense',
    description: 'Perimeter and interior defense, steals, blocks, and defensive IQ.',
  },
  {
    id: 'rebounding',
    label: 'Rebounding',
    description: 'Offensive and defensive rebounding.',
  },
  {
    id: 'athleticism',
    label: 'Athleticism',
    description: 'Speed, vertical, and strength.',
  },
];

const TRAINING_FOCUS_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  HOOP_LEGACY_TRAINING_FOCUS_OPTIONS.map((option) => [option.id, option.label]),
);

export function hoopLegacyTrainingFocusLabel(focus: HoopLegacyDevelopmentFocus): string {
  return TRAINING_FOCUS_LABELS[focus] ?? focus;
}
