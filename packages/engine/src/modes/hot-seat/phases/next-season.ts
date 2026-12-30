import {
  HOT_SEAT_MAX_ROSTER_SIZE,
  HOT_SEAT_MIN_ROSTER_SIZE,
  OFFSEASON_VETERAN_MINIMUM_DOLLARS,
  playerVersionId as makePlayerVersionId,
  type FranchiseId,
  type HotSeatPlayer,
  type HotSeatSeasonArchive,
  type HotSeatState,
  type PlayerId,
  type Position,
} from '@hoop-rush/data-contracts';
import { createRng } from '../../../sim/rng.ts';
import { awardHotSeatBadge } from '../badges.ts';
import { archiveHotSeatSeason } from '../history.ts';
import { createSyntheticHotSeatPlayer } from '../player-factory.ts';
import { hotSeatProgressionCareerSeed, hotSeatReplacementSeed } from '../seeds.ts';
import { freezeCompletedHotSeatOutcome } from '../seat.ts';
import { emptySeasonState, ensureFutureDraftAssets, syncHotSeatCoachingTiers } from '../state.ts';
import { compareIds, seasonKeyForYear } from '../util.ts';

const REPLACEMENT_POSITIONS: readonly Position[] = ['PG', 'SG', 'SF', 'PF', 'C'];

function ageContract(
  player: HotSeatPlayer,
  nextSeasonKey: HotSeatState['seasonKey'],
): HotSeatPlayer | null {
  if (player.contract.signedSeasonKey === nextSeasonKey) {
    return {
      ...player,
      isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey,
    };
  }
  const yearsRemaining = player.contract.yearsRemaining - 1;
  if (yearsRemaining <= 0) return null;
  return {
    ...player,
    isRookie: player.draftYear !== null && seasonKeyForYear(player.draftYear) === nextSeasonKey,
    contract: { ...player.contract, yearsRemaining },
  };
}

function createReplacementPlayer(input: {
  state: HotSeatState;
  teamId: FranchiseId;
  teamAbbreviation: string;
  nextSeasonKey: HotSeatState['seasonKey'];
  existingIndex: number;
}): HotSeatPlayer {
  const seed = hotSeatReplacementSeed(
    input.state.runSeed,
    input.state.seasonYear + 1,
    input.teamId,
    input.existingIndex,
  );
  const rng = createRng(seed);
  const primary = REPLACEMENT_POSITIONS[rng.nextInt(0, REPLACEMENT_POSITIONS.length - 1)] ?? 'SF';
  const adjacent =
    primary === 'PG'
      ? 'SG'
      : primary === 'SG'
        ? 'PG'
        : primary === 'SF'
          ? 'PF'
          : primary === 'PF'
            ? 'SF'
            : 'PF';
  const playerId =
    `hs-rep-${String(input.state.seasonYear + 1)}-${input.teamId}-${String(input.existingIndex)}` as PlayerId;
  const age = 24 + rng.nextInt(0, 6);
  const overall = 64 + rng.nextInt(0, 8);
  const displayName = `Replacement ${input.teamAbbreviation} ${String(input.existingIndex)}`;
  const contract = {
    salaryDollars: OFFSEASON_VETERAN_MINIMUM_DOLLARS,
    yearsRemaining: 1,
    optionType: 'none' as const,
    rookieScale: false,
    birdRights: false,
    contractType: 'veteran-minimum' as const,
    signedSeasonKey: input.nextSeasonKey,
  };
  return createSyntheticHotSeatPlayer({
    playerId,
    playerVersionId: makePlayerVersionId(playerId, input.teamId, 'hot-seat', input.nextSeasonKey),
    displayName,
    teamId: input.teamId,
    age,
    primaryPosition: primary,
    playablePositions: [primary, adjacent],
    overall,
    seed,
    trajectorySeed: hotSeatProgressionCareerSeed(input.state.runSeed, playerId),
    contract,
    isRookie: false,
    draftYear: null,
  });
}

function enforceRosterBounds(state: HotSeatState, nextSeasonKey: HotSeatState['seasonKey']): void {
  const nextPlayers: HotSeatPlayer[] = [];
  for (const team of state.teams) {
    let roster = state.players
      .filter((player) => player.teamId === team.teamId)
      .sort((left, right) => compareIds(left.playerId, right.playerId));
    let counter = 0;
    while (roster.length < HOT_SEAT_MIN_ROSTER_SIZE) {
      counter += 1;
      const candidateId = `hs-rep-${String(state.seasonYear + 1)}-${team.teamId}-${String(counter)}`;
      if (state.players.some((player) => player.playerId === candidateId)) continue;
      roster.push(
        createReplacementPlayer({
          state,
          teamId: team.teamId,
          teamAbbreviation: team.abbreviation,
          nextSeasonKey,
          existingIndex: counter,
        }),
      );
    }
    while (roster.length > HOT_SEAT_MAX_ROSTER_SIZE) {
      const sorted = [...roster].sort(
        (left, right) =>
          left.summaryRatings.overallRating - right.summaryRatings.overallRating ||
          compareIds(left.playerId, right.playerId),
      );
      const cut = sorted[0];
      if (cut === undefined) break;
      roster = roster.filter((player) => player.playerId !== cut.playerId);
    }
    nextPlayers.push(...roster);
  }
  state.players = nextPlayers.sort((left, right) => compareIds(left.playerId, right.playerId));
}

function rollHotSeatToNextSeason(state: HotSeatState): void {
  const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
  const nextSeasonYear = state.seasonYear + 1;
  const nextSeasonKey = seasonKeyForYear(nextSeasonYear);
  state.seasonYear = nextSeasonYear;
  state.seasonKey = nextSeasonKey;
  const agedPlayers: HotSeatPlayer[] = [];
  for (const player of state.players) {
    const aged = ageContract(player, nextSeasonKey);
    if (aged !== null) agedPlayers.push(aged);
  }
  state.players = agedPlayers;
  state.draftAssets = ensureFutureDraftAssets(
    state.teams,
    state.draftAssets,
    nextSeasonYear,
    state.runSeed,
  );
  enforceRosterBounds(state, nextSeasonKey);
  state.season = emptySeasonState(state.teams, state.players);
  if (priorRegularStats !== undefined) {
    state.season.priorRegularStats = structuredClone(priorRegularStats);
  }
  state.playoffs = null;
  state.draft = null;
  state.offseason = null;
  state.progression = null;
  state.phase = 'regular-season';
  syncHotSeatCoachingTiers(state);
}

export function advanceHotSeatNextSeason(state: HotSeatState): {
  completed: boolean;
  archive: HotSeatSeasonArchive;
} {
  const existingArchive = state.history.find((entry) => entry.seasonKey === state.seasonKey);
  const archive = existingArchive ?? archiveHotSeatSeason(state);
  if (archive.championTeamId === state.userTeamId) {
    awardHotSeatBadge(state, {
      id: 'champion',
      label: 'Champions',
      detail: `${archive.seasonKey} title`,
      earnedSeasonKey: archive.seasonKey,
    });
    const titleCount = state.history.filter(
      (entry) => entry.championTeamId === state.userTeamId,
    ).length;
    if (titleCount >= 2) {
      awardHotSeatBadge(state, {
        id: 'dynasty-builder',
        label: 'Dynasty Builder',
        detail: `${String(titleCount)} championships in the window`,
        earnedSeasonKey: archive.seasonKey,
      });
    }
  }
  if (
    state.frozenOutcome === null &&
    state.status !== 'continued' &&
    state.history.length >= state.header.clockYears
  ) {
    const finalAssessment =
      state.seatAssessments.find((assessment) => assessment.seasonKey === state.seasonKey) ??
      state.seatAssessments[state.seatAssessments.length - 1] ??
      null;
    freezeCompletedHotSeatOutcome(state, finalAssessment);
    const priorRegularStats = state.season.regularPlayerStats ?? state.season.priorRegularStats;
    state.phase = 'next-season-setup';
    state.season = emptySeasonState([], []);
    if (priorRegularStats !== undefined) {
      state.season.priorRegularStats = structuredClone(priorRegularStats);
    }
    state.playoffs = null;
    state.draft = null;
    state.offseason = null;
    state.progression = null;
    return { completed: true, archive };
  }
  rollHotSeatToNextSeason(state);
  if (state.frozenOutcome !== null) state.status = 'continued';
  return { completed: false, archive };
}

export function continueHotSeatRunState(state: HotSeatState): {
  rolledSeason: boolean;
  status: HotSeatState['status'];
} {
  if (state.frozenOutcome === null) {
    if (state.status === 'completed') {
      freezeCompletedHotSeatOutcome(state);
    } else {
      throw new Error('hot seat: only completed or fired runs can continue ungraded');
    }
  }
  if (state.status === 'completed') {
    const stayInSummer =
      state.header.scenarioId !== undefined &&
      state.frozenOutcome?.kind === 'completed' &&
      state.phase !== 'next-season-setup';
    if (!stayInSummer) {
      rollHotSeatToNextSeason(state);
      state.status = 'continued';
      return { rolledSeason: true, status: state.status };
    }
    state.status = 'continued';
    return { rolledSeason: false, status: state.status };
  }
  if (state.status === 'fired') {
    state.status = 'continued';
    return { rolledSeason: false, status: state.status };
  }
  throw new Error(`hot seat: cannot continue a ${state.status} run`);
}
