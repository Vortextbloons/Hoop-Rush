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
import { archiveHotSeatSeason } from '../history.ts';
import { createSyntheticHotSeatPlayer } from '../player-factory.ts';
import { hotSeatProgressionCareerSeed, hotSeatReplacementSeed } from '../seeds.ts';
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

/**
 * Archives the completed season and either completes the run at the clock
 * horizon or rolls the league into Year N+1. Contract aging happens exactly
 * once here for deals not refreshed in offseason; draft assets age forward to
 * maintain the five-draft trade window.
 */
export function advanceHotSeatNextSeason(state: HotSeatState): {
  completed: boolean;
  archive: HotSeatSeasonArchive;
} {
  const archive = archiveHotSeatSeason(state);
  if (archive.championTeamId === state.userTeamId) {
    state.header.stretchBadge = {
      id: 'champion',
      label: 'Champions',
      detail: `${archive.seasonKey} title`,
      earnedSeasonKey: archive.seasonKey,
    };
  }
  if (state.history.length >= state.header.clockYears) {
    state.status = 'completed';
    state.phase = 'next-season-setup';
    state.season = emptySeasonState([], []);
    state.playoffs = null;
    state.draft = null;
    state.offseason = null;
    state.progression = null;
    return { completed: true, archive };
  }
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
  state.playoffs = null;
  state.draft = null;
  state.offseason = null;
  state.progression = null;
  state.phase = 'regular-season';
  syncHotSeatCoachingTiers(state);
  return { completed: false, archive };
}
