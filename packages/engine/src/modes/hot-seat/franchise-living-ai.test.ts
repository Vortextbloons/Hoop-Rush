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
} from '@hoop-rush/data-contracts';
import { DEFAULT_ERA_SIM_PROFILE } from '@hoop-rush/test-fixtures';
import { createEngineContext } from '../../sim/kernel.ts';
import {
  applyHotSeatCommand,
  createHotSeatFranchiseAiDriver,
  createHotSeatState,
  createSyntheticHotSeatPlayer,
  type HotSeatCommandEnvironment,
} from './index.ts';
import { seasonKeyForYear } from './util.ts';

const RUN_SEED = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.500Z';
const USER_TEAM = franchiseIdSchema.parse('team-user');
const OPP_TEAM = franchiseIdSchema.parse('team-opp');

function buildLeague(variant: HotSeatState['variant']): HotSeatState {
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
          age: 25 + (index % 5),
          primaryPosition: position,
          playablePositions: [position],
          overall,
          seed: seedSchema.parse(seedFromString(`franchise-living-ai-test:${playerId}`)),
          trajectorySeed: seedSchema.parse(
            seedFromString(`franchise-living-ai-career:${playerId}`),
          ),
          contract: {
            salaryDollars: 4_000_000 + overall * 100_000,
            yearsRemaining: 2,
            optionType: 'none',
            rookieScale: false,
            birdRights: index % 2 === 0,
            signedSeasonKey: seasonKey,
          },
          isRookie: false,
          draftYear: null,
        }),
      );
    }
  }
  return createHotSeatState({
    runId: 'franchise-living-ai-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear,
    userTeamId: USER_TEAM,
    clockYears: 4,
    teams,
    players,
    ...(variant === undefined ? {} : { variant }),
  });
}

function advanceOneSlot(state: HotSeatState, commandNumber: number): HotSeatState {
  const env: HotSeatCommandEnvironment = {
    nowIso: NOW,
    profile: DEFAULT_ERA_SIM_PROFILE,
    context: createEngineContext(),
  };
  const experiment = createHotSeatFranchiseAiDriver(state);
  const command = {
    type: 'advance-hot-seat-regular',
    slots: 1,
    commandId: commandIdSchema.parse(`cmd-${String(commandNumber)}`),
    runId: state.runId,
    expectedRevision: state.revision,
  } as HotSeatCommand;
  const outcome = applyHotSeatCommand(state, command, {
    ...env,
    ...(experiment === null ? {} : { experiment }),
  });
  expect(outcome.result.status).toBe('accepted');
  return outcome.state;
}

describe('in-game living AI', () => {
  test('is gated to living-managed MyNBA runs, excluding historical challenges', () => {
    const franchise = buildLeague('franchise');
    expect(createHotSeatFranchiseAiDriver(franchise)).not.toBeNull();
    expect(createHotSeatFranchiseAiDriver(buildLeague('fantasy-draft'))).not.toBeNull();
    expect(createHotSeatFranchiseAiDriver(buildLeague('hot-seat'))).not.toBeNull();
    expect(createHotSeatFranchiseAiDriver(buildLeague(undefined))).not.toBeNull();
    expect(createHotSeatFranchiseAiDriver(buildLeague('historical'))).toBeNull();
  });

  for (const variant of ['franchise', 'fantasy-draft', 'hot-seat', undefined] as const) {
    test(`manages AI franchises, leaves the user team alone, and persists its snapshot (${variant ?? 'legacy'})`, () => {
      const initial = buildLeague(variant);
      const driver = createHotSeatFranchiseAiDriver(initial);
      expect(driver).not.toBeNull();
      if (driver === null) return;
      expect(driver.allTeamsAi).toBe(false);
      expect(driver.teamPlanFor(USER_TEAM)).toBeNull();
      expect(driver.injuryRiskScaleFor(USER_TEAM)).toBeNull();
      const userPlayer = initial.players.find((player) => player.teamId === USER_TEAM);
      expect(userPlayer).toBeDefined();
      if (userPlayer !== undefined) {
        expect(
          driver.trainingPlanFor({
            state: initial,
            teamId: USER_TEAM,
            player: userPlayer,
            isUser: true,
          }),
        ).toBeNull();
      }

      const next = advanceOneSlot(initial, 1);
      expect(next.season.completedRegularSlots).toBe(1);
      expect(next.livingAi?.version).toBe(1);
      expect(next.livingAi?.seasonYear).toBe(next.seasonYear);
      expect(next.livingAi?.plans.map((plan) => plan.teamId)).toEqual([OPP_TEAM]);
      expect(() => hotSeatStateSchema.parse(next)).not.toThrow();
      const reloaded = createHotSeatFranchiseAiDriver(next);
      expect(reloaded?.teamPlanFor(OPP_TEAM)?.timeline).toBeDefined();
      expect(reloaded?.teamPlanFor(USER_TEAM)).toBeNull();
    });
  }

  for (const variant of ['franchise', 'hot-seat', undefined] as const) {
    test(`resumes identically from the saved snapshot each slot (${variant ?? 'legacy'})`, () => {
      const continuous = buildLeague(variant);
      const reloaded = buildLeague(variant);
      let continuousState = continuous;
      let reloadedState = reloaded;
      const continuousDriver = createHotSeatFranchiseAiDriver(continuous);
      expect(continuousDriver).not.toBeNull();
      if (continuousDriver === null) return;
      const env: HotSeatCommandEnvironment = {
        nowIso: NOW,
        profile: DEFAULT_ERA_SIM_PROFILE,
        context: createEngineContext(),
      };
      for (let slot = 1; slot <= 3; slot += 1) {
        const command = {
          type: 'advance-hot-seat-regular',
          slots: 1,
          commandId: commandIdSchema.parse(`cmd-cont-${String(slot)}`),
          runId: continuousState.runId,
          expectedRevision: continuousState.revision,
        } as HotSeatCommand;
        const outcome = applyHotSeatCommand(continuousState, command, {
          ...env,
          experiment: continuousDriver,
        });
        expect(outcome.result.status).toBe('accepted');
        continuousState = outcome.state;
        reloadedState = advanceOneSlot(reloadedState, slot);
      }
      expect(reloadedState.livingAi).toEqual(continuousState.livingAi);
      expect(reloadedState.season.games).toEqual(continuousState.season.games);
      expect(reloadedState.season.playerStats).toEqual(continuousState.season.playerStats);
    });
  }

  test('living stories and rumors persist identically across reload resume', () => {
    const continuous = buildLeague('franchise');
    const reloaded = buildLeague('franchise');
    let continuousState = advanceOneSlot(continuous, 101);
    let reloadedState = advanceOneSlot(reloaded, 1);
    const injectStarInjury = (state: HotSeatState): void => {
      const oppTop = [...state.players]
        .filter((player) => player.teamId === OPP_TEAM)
        .sort(
          (left, right) => right.summaryRatings.overallRating - left.summaryRatings.overallRating,
        )[0];
      if (oppTop === undefined) throw new Error('missing opponent top player');
      const teamHealth = state.season.health[OPP_TEAM];
      if (teamHealth === undefined) throw new Error('missing opponent health');
      const entry = teamHealth.players[oppTop.playerId] ?? {
        playerId: oppTop.playerId,
        fatigue: 10,
        injuryGamesRemaining: 0,
        injuryLabel: null,
        gamesMissed: 0,
        totalMinutes: 0,
        gamesPlayed: 0,
      };
      entry.injuryGamesRemaining = 20;
      entry.injuryLabel = 'Sprained ankle';
      teamHealth.players[oppTop.playerId] = entry;
    };
    injectStarInjury(continuousState);
    injectStarInjury(reloadedState);
    for (let slot = 2; slot <= 40; slot += 1) {
      continuousState = advanceOneSlot(continuousState, 100 + slot);
      reloadedState = advanceOneSlot(reloadedState, slot);
    }
    expect(continuousState.leagueStories.length).toBeGreaterThan(0);
    expect(reloadedState.leagueStories).toEqual(continuousState.leagueStories);
    expect(continuousState.tradeRumors.length).toBeGreaterThan(0);
    expect(reloadedState.tradeRumors).toEqual(continuousState.tradeRumors);
  });

  test('keeps historical challenges free of living-AI plans', () => {
    const initial = buildLeague('historical');
    expect(createHotSeatFranchiseAiDriver(initial)).toBeNull();
    const next = advanceOneSlot(initial, 1);
    expect(next.livingAi).toBeUndefined();
  });
});
