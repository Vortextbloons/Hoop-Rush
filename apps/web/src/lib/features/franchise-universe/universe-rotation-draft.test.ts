import { describe, expect, test } from 'bun:test';
import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatPlayer,
  type HotSeatState,
} from '@hoop-rush/data-contracts';
import {
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  seasonKeyForYear,
} from '@hoop-rush/engine';
import { userRosterOf } from './universe-presentation.js';
import {
  applyRotationPreset,
  createAutoRotationDraft,
  createHotSeatRotationDraft,
  draftProjection,
  rebalanceDraftMinutes,
  resetDraftToAuto,
  rotationDraftPayload,
  rotationDraftSignature,
  setDraftMinutes,
  setDraftStartingFiveSlot,
  toggleDraftLock,
  validateRotationDraft,
} from './universe-rotation-draft.js';

const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');
const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');

function buildState(): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams = [
    {
      teamId: USER_TEAM,
      displayName: 'User Team',
      abbreviation: 'USR',
      conference: 'east' as const,
    },
    { teamId: OPP_TEAM, displayName: 'Opponent', abbreviation: 'OPP', conference: 'west' as const },
  ];
  const positions = ['PG', 'SG', 'SF', 'PF', 'C', 'PG', 'SG', 'SF', 'PF', 'C'] as const;
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let index = 0; index < positions.length; index += 1) {
      const position = positions[index] ?? 'SF';
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(index)}`);
      const overall = team.teamId === USER_TEAM ? 88 - index * 2 : 80 - index;
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `${team.abbreviation} Player ${String(index)}`,
          teamId: team.teamId,
          age: 25,
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: seedSchema.parse(seedFromString(`rotation-web:${playerId}`)),
          trajectorySeed: seedSchema.parse(seedFromString(`rotation-web-career:${playerId}`)),
          contract: {
            salaryDollars: 4_000_000,
            yearsRemaining: 3,
            optionType: 'none',
            rookieScale: false,
            birdRights: false,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'hot-seat-rotation-web-test',
    runSeed: RUN_SEED,
    nowIso: '2026-01-01T00:00:00.000Z',
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
  });
}

describe('hot seat rotation draft', () => {
  test('starts from a valid auto plan and saves a full 240-minute payload', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    expect(draft.startingFive).toHaveLength(5);
    expect(validateRotationDraft(draft, roster).valid).toBe(true);
    expect(validateRotationDraft(draft, roster).totalMinutes).toBe(240);
    const payload = rotationDraftPayload(draft, roster);
    expect(payload.startingFive).toEqual([...draft.startingFive]);
    expect(Object.keys(payload.minuteTargets)).toHaveLength(roster.length);
    expect(Object.values(payload.minuteTargets).reduce((sum, minutes) => sum + minutes, 0)).toBe(
      240,
    );
  });

  test('swapping a starter into a slot keeps the five independent from minutes', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    const reserves = roster.filter((player) => !draft.startingFive.includes(player.playerId));
    const swappedReserve = reserves[0];
    const highMinuteReserve = reserves[1];
    if (swappedReserve === undefined || highMinuteReserve === undefined) {
      throw new Error('missing reserves');
    }
    const swapped = setDraftStartingFiveSlot(draft, roster, 3, swappedReserve.playerId);
    expect(swapped.startingFive).toHaveLength(5);
    expect(swapped.startingFive[3]).toBe(swappedReserve.playerId);
    expect(new Set(swapped.startingFive).size).toBe(5);
    const swappedFirst = swapped.startingFive[0];
    if (swappedFirst === undefined) throw new Error('missing swapped starter');
    let edited = setDraftMinutes(swapped, roster, swappedFirst, 3);
    edited = setDraftMinutes(edited, roster, highMinuteReserve.playerId, 36);
    const total = Object.values(edited.minuteTargets).reduce((sum, minutes) => sum + minutes, 0);
    const donor = roster.find(
      (player) =>
        player.playerId !== swapped.startingFive[0] &&
        player.playerId !== highMinuteReserve.playerId &&
        (edited.minuteTargets[player.playerId] ?? 0) > 20,
    );
    if (donor === undefined) throw new Error('missing donor');
    edited = setDraftMinutes(
      edited,
      roster,
      donor.playerId,
      (edited.minuteTargets[donor.playerId] ?? 0) - (total - 240),
    );
    expect(validateRotationDraft(edited, roster).valid).toBe(true);
    const projection = draftProjection(state, edited);
    expect(projection.starters).toEqual([...edited.startingFive]);
    expect(
      projection.players.find((player) => player.playerId === edited.startingFive[0])?.starter,
    ).toBe(true);
    expect(
      projection.players.find((player) => player.playerId === highMinuteReserve.playerId)?.starter,
    ).toBe(false);
    expect(
      projection.players.find((player) => player.playerId === highMinuteReserve.playerId)
        ?.projectedMinutes,
    ).toBe(36);
  });

  test('auto-balance respects locks, reports gaps, and reset restores a valid auto plan', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    const lockedId = draft.startingFive[0];
    if (lockedId === undefined) throw new Error('missing first starter');
    let edited = toggleDraftLock(draft, lockedId);
    edited = setDraftMinutes(edited, roster, lockedId, 38);
    expect(validateRotationDraft(edited, roster).valid).toBe(false);
    const gap = validateRotationDraft(edited, roster);
    expect(gap.errors.some((error) => error.includes('Remove') || error.includes('Add'))).toBe(
      true,
    );
    const balanced = rebalanceDraftMinutes(edited, roster, { lastEditedId: lockedId });
    expect(balanced.minuteTargets[lockedId]).toBe(38);
    expect(validateRotationDraft(balanced, roster).valid).toBe(true);
    expect(validateRotationDraft(balanced, roster).totalMinutes).toBe(240);
    const auto = resetDraftToAuto(roster, {
      developmentPlayerId: draft.startingFive[1],
    });
    expect(auto.lockedIds).toEqual([]);
    expect(validateRotationDraft(auto, roster).valid).toBe(true);
    expect(rotationDraftSignature(auto)).not.toBe(rotationDraftSignature(balanced));
    expect(rotationDraftSignature(createAutoRotationDraft(roster))).toBe(
      rotationDraftSignature(resetDraftToAuto(roster)),
    );
  });

  test('rotation presets keep 240 minutes valid and preserve locked players', () => {
    const state = buildState();
    const roster = userRosterOf(state);
    const draft = createHotSeatRotationDraft(roster, state.coaching);
    const lockedId = draft.startingFive[0];
    if (lockedId === undefined) throw new Error('missing starter');

    const tight = applyRotationPreset(draft, roster, 'tight-8');
    expect(validateRotationDraft(tight, roster).valid).toBe(true);
    expect(
      roster.filter((p) => (tight.minuteTargets[p.playerId] ?? 0) > 0).length,
    ).toBeLessThanOrEqual(8);

    const balanced = applyRotationPreset(draft, roster, 'balanced-9');
    expect(validateRotationDraft(balanced, roster).valid).toBe(true);
    expect(
      roster.filter((p) => (balanced.minuteTargets[p.playerId] ?? 0) > 0).length,
    ).toBeLessThanOrEqual(9);

    const withLock = setDraftMinutes(toggleDraftLock(draft, lockedId), roster, lockedId, 40);
    const deep = applyRotationPreset(withLock, roster, 'deep-10');
    expect(deep.minuteTargets[lockedId]).toBe(40);
    expect(validateRotationDraft(deep, roster).valid).toBe(true);
  });
});
