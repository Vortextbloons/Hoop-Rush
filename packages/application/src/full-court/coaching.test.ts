import { expect, test } from 'bun:test';
import {
  FULL_COURT_COACHING_SCHEMA_VERSION,
  FULL_COURT_DEFAULT_TACTICS,
  idSchema,
  playerIdSchema,
  seedSchema,
  type FullCourtCoachingPlan,
} from '@hoop-rush/data-contracts';
import type { FullCourtSeasonLock } from '@hoop-rush/engine';
import { buildSimulationPlayer } from '@hoop-rush/test-fixtures';
import { fullCourtRotationInputForPlan, saveFullCourtCoaching } from './coaching.ts';

const ROSTER = Array.from({ length: 8 }, (_value, index) =>
  buildSimulationPlayer({ playerId: playerIdSchema.parse(`p${String(index + 1)}`) }),
);
const RUN_ID = idSchema.parse('run-hierarchy');
const LOCK = {
  digest: seedSchema.parse('a'.repeat(32)),
  season: {
    runId: RUN_ID,
    userTeamId: 'user',
    teams: [{ teamId: 'user', roster: ROSTER }],
  },
} as unknown as FullCourtSeasonLock;

function hierarchyPlan(hierarchy: FullCourtCoachingPlan['hierarchy']): FullCourtCoachingPlan {
  return {
    schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
    tactics: { ...FULL_COURT_DEFAULT_TACTICS },
    ...(hierarchy === undefined ? {} : { hierarchy }),
  };
}

test('saves a coaching plan with a roster scoring hierarchy', async () => {
  const saved: FullCourtCoachingPlan[] = [];
  const plan = hierarchyPlan({
    primaryPlayerId: 'p1',
    secondaryPlayerId: 'p2',
    floorGeneralPlayerId: 'p3',
  });
  const result = await saveFullCourtCoaching(
    { command: 'set-full-court-coaching', runId: RUN_ID, plan },
    LOCK,
    {
      save: (runId, value) => {
        expect(runId).toBe(RUN_ID);
        saved.push(value);
        return Promise.resolve();
      },
    },
  );

  expect(result.hierarchy).toEqual(plan.hierarchy);
  expect(saved).toEqual([plan]);
});

test('rejects a scoring hierarchy naming a player outside the roster', async () => {
  await expect(
    saveFullCourtCoaching(
      {
        command: 'set-full-court-coaching',
        runId: RUN_ID,
        plan: hierarchyPlan({ primaryPlayerId: 'outside-player' }),
      },
      LOCK,
      { save: () => Promise.reject(new Error('Invalid input reached storage')) },
    ),
  ).rejects.toThrow('The saved scoring hierarchy includes a player outside your roster.');
});

test('merges saved named units into the engine rotation input', () => {
  const rotation = {
    startingFive: ['p1', 'p2', 'p3', 'p4', 'p5'],
    minuteTargets: { p1: 48, p2: 48, p3: 48, p4: 48, p5: 48 },
  };
  const units = [{ name: 'Small Ball', playerIds: ['p1', 'p2', 'p3', 'p4', 'p6'] }];
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      rotation,
      units,
    }),
  ).toEqual({ ...rotation, units });
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      units,
    }),
  ).toEqual({ units });
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      rotation,
    }),
  ).toEqual(rotation);
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      rotation,
      staggerStars: true,
    }),
  ).toEqual({ ...rotation, staggerStars: true });
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      staggerStars: true,
    }),
  ).toEqual({ staggerStars: true });
  expect(
    fullCourtRotationInputForPlan({
      schemaVersion: FULL_COURT_COACHING_SCHEMA_VERSION,
      tactics: { ...FULL_COURT_DEFAULT_TACTICS },
      staggerStars: false,
    }),
  ).toBeUndefined();
});

test('rejects a named unit naming a player outside the roster', async () => {
  await expect(
    saveFullCourtCoaching(
      {
        command: 'set-full-court-coaching',
        runId: RUN_ID,
        plan: {
          ...hierarchyPlan(undefined),
          units: [{ name: 'Outside', playerIds: ['p1', 'p2', 'p3', 'p4', 'outside-player'] }],
        },
      },
      LOCK,
      { save: () => Promise.reject(new Error('Invalid input reached storage')) },
    ),
  ).rejects.toThrow('The saved named unit includes a player outside your roster.');
});
