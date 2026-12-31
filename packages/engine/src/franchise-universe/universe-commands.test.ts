import { describe, expect, test } from 'bun:test';
import {
  commandIdSchema,
  franchiseIdSchema,
  hotSeatStateSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  type HotSeatCommand,
  type HotSeatPlayer,
  type HotSeatState,
  type Seed,
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import { playoffSeriesFields } from '../../league/playoffs.ts';
import {
  applyHotSeatCommand,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  startHotSeatDraft,
  type HotSeatCommandEnvironment,
  type HotSeatInitialTeam,
} from './index.ts';
import { runHotSeatDraft } from './phases/draft.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const TEAM_COUNT = 6;
const ROSTER_SIZE = 8;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`hot-seat-commands-test:${label}`));
}

function buildLeague(userOverall = 84): HotSeatState {
  const seasonYear = 2026;
  const seasonKey = seasonKeyForYear(seasonYear);
  const teams: HotSeatInitialTeam[] = Array.from({ length: TEAM_COUNT }, (_, teamIndex) => ({
    teamId: franchiseIdSchema.parse(`team-0${String(teamIndex)}`),
    displayName: `Team ${String(teamIndex)}`,
    abbreviation: `T${String(teamIndex)}`,
    conference: teamIndex < TEAM_COUNT / 2 ? 'east' : 'west',
  }));
  const players: HotSeatPlayer[] = [];
  for (const team of teams) {
    for (let playerIndex = 0; playerIndex < ROSTER_SIZE; playerIndex += 1) {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primaryPositions = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
      const primary = primaryPositions[playerIndex % primaryPositions.length] ?? 'SF';
      const isUser = team.teamId === teams[0]?.teamId;
      const overall = isUser
        ? userOverall
        : 82 + ((playerIndex + Number(team.teamId.slice(-1))) % 10);
      players.push(
        createSyntheticHotSeatPlayer({
          playerId,
          playerVersionId: playerVersionId(playerId, team.teamId, 'hot-seat', seasonKey),
          displayName: `Team ${team.teamId.slice(-1)} Player ${String(playerIndex)}`,
          teamId: team.teamId,
          age: 23 + (playerIndex % 8),
          primaryPosition: primary,
          playablePositions: [primary],
          overall,
          seed: testSeed(`profile:${playerId}`),
          trajectorySeed: testSeed(`career:${playerId}`),
          contract: {
            salaryDollars: 3_000_000 + overall * 100_000,
            yearsRemaining: 1 + ((playerIndex + 1) % 4),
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
    runId: 'hot-seat-commands-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
}

const ENV: HotSeatCommandEnvironment = {
  nowIso: NOW,
  profile: DEFAULT_ERA_SIM_PROFILE,
  context: createEngineContext(),
};

type CommandPayload = { readonly type: HotSeatCommand['type'] } & Record<string, unknown>;

function apply(state: HotSeatState, payload: CommandPayload) {
  const command = {
    ...payload,
    commandId: commandIdSchema.parse(
      `cmd-${String(state.revision + 1)}-${payload.type.slice(0, 12)}`,
    ),
    runId: state.runId,
    expectedRevision: state.revision,
  } as unknown as HotSeatCommand;
  return applyHotSeatCommand(state, command, ENV);
}

/**
 * A draft state with `picksMade` template picks already in and the given
 * owners for the remaining slots, so the manual-pick boundary is exact.
 */
function draftStateWithOwners(picksMade: number, remainingOwners: readonly string[]) {
  const state = buildLeague();
  state.phase = 'lottery-and-draft';
  startHotSeatDraft(state);
  const draft = state.draft;
  if (draft === null) throw new Error('missing draft');
  draft.lotteryRevealCount = draft.lottery.reveal.length;

  const full = structuredClone(state);
  runHotSeatDraft(full);
  const template = full.draft?.picks ?? [];
  if (template.length !== draft.order.length) throw new Error('template draft incomplete');
  draft.picks = structuredClone(template.slice(0, picksMade));
  remainingOwners.forEach((owner, index) => {
    const slot = draft.order[picksMade + index];
    if (slot === undefined) throw new Error('missing draft slot');
    slot.teamId = franchiseIdSchema.parse(owner);
  });
  return { state, draft, template };
}

const USER_TEAM = 'team-00';
const CPU_A = 'team-01';
const CPU_B = 'team-02';

describe('hot seat draft completion transitions', () => {
  test('manual pick followed by final CPU picks transitions immediately', () => {
    // User on the clock at pick #10 of 12; CPU picks #11 and #12 finish it.
    const { state, template } = draftStateWithOwners(9, [USER_TEAM, CPU_A, CPU_B]);
    const manual = template[9];
    if (manual === undefined) throw new Error('missing template pick');
    const outcome = apply(state, {
      type: 'make-hot-seat-draft-pick',
      prospectId: manual.prospectId,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.draft?.completed).toBe(true);
    expect(outcome.state.draft?.picks).toHaveLength(12);
    expect(outcome.state.phase).toBe('options-extensions-fa');
    expect(outcome.result.phaseAfter).toBe('options-extensions-fa');
    expect(outcome.result.notes).toContain('Draft complete; phase is now options-extensions-fa.');
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('manual stop is preserved when CPU picks end at the user', () => {
    // User at #8, CPU at #9, then the user again at #10: stay in the draft.
    const { state, template } = draftStateWithOwners(7, [USER_TEAM, CPU_A, USER_TEAM, CPU_B]);
    const manual = template[7];
    if (manual === undefined) throw new Error('missing template pick');
    const outcome = apply(state, {
      type: 'make-hot-seat-draft-pick',
      prospectId: manual.prospectId,
    });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('lottery-and-draft');
    expect(outcome.state.draft?.completed).toBe(false);
    expect(outcome.state.draft?.picks).toHaveLength(9);
    expect(outcome.result.notes).not.toContain(
      'Draft complete; phase is now options-extensions-fa.',
    );
    expect(hotSeatStateSchema.parse(outcome.state)).toEqual(outcome.state);
  });

  test('legacy already-completed draft stuck in phase resumes on a draft command', () => {
    const { state } = draftStateWithOwners(0, []);
    runHotSeatDraft(state);
    expect(state.draft?.completed).toBe(true);
    expect(state.phase).toBe('lottery-and-draft');

    const viaPick = apply(state, {
      type: 'make-hot-seat-draft-pick',
      prospectId: 'hs-2027-p999',
    });
    expect(viaPick.result.status).toBe('accepted');
    expect(viaPick.state.phase).toBe('options-extensions-fa');
    expect(viaPick.state.draft?.picks).toHaveLength(12);

    const viaSimulate = apply(state, { type: 'simulate-hot-seat-draft-picks' });
    expect(viaSimulate.result.status).toBe('accepted');
    expect(viaSimulate.state.phase).toBe('options-extensions-fa');
    expect(hotSeatStateSchema.parse(viaSimulate.state)).toEqual(viaSimulate.state);
  });
});

function playoffState(): HotSeatState {
  const state = buildLeague(45);
  state.season.completedRegularSlots = 82;
  state.phase = 'playoffs';
  const eastUser = state.userTeamId;
  const eastFoe = franchiseIdSchema.parse('team-01');
  const westHigh = franchiseIdSchema.parse('team-03');
  const westLow = franchiseIdSchema.parse('team-04');
  state.playoffs = {
    totalRounds: 2,
    championTeamId: null,
    userFinish: null,
    series: [
      {
        seriesId: 'r1-e0',
        ...playoffSeriesFields(1, 0, { teamId: eastUser, seed: 1 }, { teamId: eastFoe, seed: 2 }),
        games: [],
      },
      {
        seriesId: 'r1-w0',
        ...playoffSeriesFields(1, 0, { teamId: westHigh, seed: 1 }, { teamId: westLow, seed: 2 }),
        games: [],
      },
    ],
  };
  return state;
}

describe('hot seat playoff finish in one dispatch', () => {
  test('finish:true and maxGames:105 match repeated single-step commands', () => {
    const start = playoffState();

    const finished = apply(start, { type: 'advance-hot-seat-playoffs', finish: true });
    expect(finished.result.status).toBe('accepted');
    expect(finished.state.revision).toBe(start.revision + 1);
    expect(finished.state.phase).toBe('lottery-and-draft');
    expect(finished.state.playoffs?.championTeamId).not.toBeNull();
    expect(finished.state.seatAssessments).toHaveLength(1);

    const bounded = apply(start, { type: 'advance-hot-seat-playoffs', maxGames: 105 });
    expect(bounded.result.status).toBe('accepted');
    expect(bounded.state.playoffs).toEqual(finished.state.playoffs);
    expect(bounded.state.phase).toBe('lottery-and-draft');
    // The draft (and its resolved lottery) exists from the moment the phase
    // begins, sealed at zero revealed.
    expect(bounded.state.draft).not.toBeNull();
    expect(bounded.state.draft?.lotteryRevealCount).toBe(0);
    expect(bounded.state.draft?.lottery.reveal.length).toBeGreaterThan(0);
    expect(bounded.state.draft).toEqual(finished.state.draft);

    let repeated = start;
    for (let guard = 0; guard < 40 && repeated.phase === 'playoffs'; guard += 1) {
      const step = apply(repeated, { type: 'advance-hot-seat-playoffs' });
      expect(step.result.status).toBe('accepted');
      repeated = step.state;
    }
    expect(repeated.phase).toBe('lottery-and-draft');
    // Deterministic: one big dispatch replays the repeated steps exactly,
    // aside from revision bookkeeping.
    expect(finished.state.playoffs).toEqual(repeated.playoffs);
    expect(finished.state.season.games).toEqual(repeated.season.games);
    expect(finished.state.season.playerStats).toEqual(repeated.season.playerStats);
    expect(finished.state.season.health).toEqual(repeated.season.health);
    expect(finished.state.header.stretchBadges).toEqual(repeated.header.stretchBadges);
    expect(finished.state.seatAssessments).toEqual(repeated.seatAssessments);

    // The whole bracket was played: every series decided in 4-7 games.
    const series = finished.state.playoffs?.series ?? [];
    expect(series).toHaveLength(3);
    for (const entry of series) {
      const highWins = entry.games.filter((game) => game.winnerTeamId === entry.highTeamId).length;
      const lowWins = entry.games.filter((game) => game.winnerTeamId === entry.lowTeamId).length;
      expect(Math.max(highWins, lowWins)).toBe(4);
      expect(entry.games.length).toBeGreaterThanOrEqual(4);
      expect(entry.games.length).toBeLessThanOrEqual(7);
    }
    expect(hotSeatStateSchema.parse(finished.state)).toEqual(finished.state);
  });

  test('command summaries use natural plurals and user-team games', () => {
    const oneSlot = apply(buildLeague(), { type: 'advance-hot-seat-regular', slots: 1 });
    expect(oneSlot.result.status).toBe('accepted');
    expect(oneSlot.result.summary).toBe('Your team played 1 game.');

    const twoSlots = apply(buildLeague(), { type: 'advance-hot-seat-regular', slots: 2 });
    expect(twoSlots.result.summary).toBe('Your team played 2 games.');

    const playoffStep = apply(playoffState(), { type: 'advance-hot-seat-playoffs' });
    expect(playoffStep.result.summary).toBe('Advanced the playoffs — your team played 1 game.');

    const { state } = draftStateWithOwners(0, []);
    const drafted = apply(state, { type: 'run-hot-seat-draft' });
    expect(drafted.result.summary).toBe('Drafted 12 prospects.');
    for (const outcome of [oneSlot, twoSlots, playoffStep, drafted]) {
      expect(outcome.result.summary).not.toContain('(s)');
      expect(outcome.result.summary).not.toContain('slot');
    }
  });

  test('omitting finish/maxGames keeps the legacy single step', () => {
    const start = playoffState();
    const outcome = apply(start, { type: 'advance-hot-seat-playoffs' });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.phase).toBe('playoffs');
    expect(outcome.state.playoffs?.championTeamId).toBeNull();
    expect(outcome.state.playoffs?.series).toHaveLength(2);
    const totalGames = (outcome.state.playoffs?.series ?? []).reduce(
      (sum, entry) => sum + entry.games.length,
      0,
    );
    expect(totalGames).toBe(2);
  });

  test('rolling to next season surfaces expiries in the receipt summary', () => {
    const start = buildLeague();
    // One user player is on a final-year deal and must hit the pool at the roll.
    start.players = start.players.map((player, index) =>
      index === 0
        ? {
            ...player,
            contract: { ...player.contract, yearsRemaining: 1, signedSeasonKey: undefined },
          }
        : player,
    );
    start.phase = 'next-season-setup';
    const outcome = apply(start, { type: 'advance-hot-seat-next-season' });
    expect(outcome.result.status).toBe('accepted');
    expect(outcome.state.seasonYear).toBe(2027);
    expect(outcome.result.summary).toContain('Rolled into 2027-28');
    expect(outcome.result.summary).toContain('expired contract');
    expect(outcome.result.summary).toContain('free-agent pool');
    expect(outcome.result.notes.join(' ')).toContain('free-agent pool');
  });
});
