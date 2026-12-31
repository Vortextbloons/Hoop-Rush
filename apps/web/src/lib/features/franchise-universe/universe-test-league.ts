import {
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seedFromString,
  seedSchema,
  seasonKeySchema,
  type Seed,
  type UniverseState,
} from '@hoop-rush/data-contracts';
import { createSyntheticUniversePlayer, createUniverseBaseState } from '@hoop-rush/engine';

/** Shared miniature league for the pure presenter suites (watch-outs style). */
const RUN_SEED: Seed = seedSchema.parse('0123456789abcdef0123456789abcdef');
const NOW = '2026-01-01T00:00:00.000Z';
const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;

function testSeed(label: string): Seed {
  return seedSchema.parse(seedFromString(`universe-presenter-test:${label}`));
}

export function buildTestLeague(): UniverseState {
  const teamIds = ['team-00', 'team-01', 'team-02', 'team-03'] as const;
  const teams = teamIds.map((teamId, index) => ({
    teamId: franchiseIdSchema.parse(teamId),
    displayName: `Team ${String(index)}`,
    abbreviation: `T${String(index)}`,
    conference: index < 2 ? ('east' as const) : ('west' as const),
  }));
  const players = teams.flatMap((team, teamIndex) =>
    Array.from({ length: 10 }, (_, playerIndex) => {
      const playerId = playerIdSchema.parse(`player-${team.teamId}-${String(playerIndex)}`);
      const primary = POSITIONS[playerIndex % POSITIONS.length] ?? 'SF';
      return createSyntheticUniversePlayer({
        playerId,
        playerVersionId: playerVersionId(playerId, team.teamId, 'universe', '2026-27'),
        displayName: `Team ${String(teamIndex)} Player ${String(playerIndex)}`,
        teamId: team.teamId,
        age: 24 + (playerIndex % 6),
        primaryPosition: primary,
        playablePositions: [primary],
        overall: 70 + ((teamIndex * 3 + playerIndex) % 14),
        seed: testSeed(`profile:${playerId}`),
        trajectorySeed: testSeed(`career:${playerId}`),
        contract: {
          salaryDollars: 4_000_000,
          yearsRemaining: 2,
          optionType: 'none',
          rookieScale: false,
          birdRights: true,
          signedSeasonKey: seasonKeySchema.parse('2026-27'),
        },
        isRookie: false,
        draftYear: null,
      });
    }),
  );
  const state = createUniverseBaseState({
    runId: 'universe-presenter-test',
    runSeed: RUN_SEED,
    nowIso: NOW,
    seasonYear: 2026,
    userTeamId: teams[0]?.teamId ?? franchiseIdSchema.parse('team-00'),
    teams,
    players,
  });
  state.season.completedRegularSlots = 40;
  for (const player of state.players) player.starPatience = 80;
  return state;
}
