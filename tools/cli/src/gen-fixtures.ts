import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SimulationPlayer, SimulationTeam } from '@hoop-rush/data-contracts';
import {
  buildEqualFixture,
  buildLegalSimulationTeam,
  buildRolesTeam,
  buildStrongMediumFixture,
  buildStrongWeakFixture,
} from '@hoop-rush/test-fixtures';
import type { SimFixture } from './fixture-schema.ts';
const FIXTURES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures');
function mutateAll(
  team: SimulationTeam,
  mutate: (player: SimulationPlayer) => SimulationPlayer,
): SimulationTeam {
  return { ...team, players: team.players.map(mutate) };
}
function ratingDelta(
  team: SimulationTeam,
  key: keyof SimulationPlayer['ratings'],
  delta: number,
): SimulationTeam {
  return mutateAll(team, (p) => ({
    ...p,
    ratings: { ...p.ratings, [key]: Math.min(98, Math.max(20, p.ratings[key] + delta)) },
  }));
}
function tendencyDelta(
  team: SimulationTeam,
  key: keyof SimulationPlayer['tendencies'],
  delta: number,
): SimulationTeam {
  return mutateAll(team, (p) => ({
    ...p,
    tendencies: { ...p.tendencies, [key]: Math.min(100, Math.max(0, p.tendencies[key] + delta)) },
  }));
}
function write(name: string, fixture: SimFixture): void {
  const path = resolve(FIXTURES_DIR, name);
  writeFileSync(path, JSON.stringify(fixture, null, 2) + '\n');
  console.log(`wrote ${path}`);
}
const base = buildLegalSimulationTeam({ teamId: 'fixture-base', displayName: 'Fixture Base' });
export const SENSITIVITY_FIXTURE_IDS = [
  'sens-shooting',
  'sens-creation',
  'sens-passing',
  'sens-turnovers',
  'sens-defense',
  'sens-rebounding',
  'sens-fouls',
  'sens-pace',
  'sens-shot-mix',
] as const;
const SENSITIVITY_DESCRIPTIONS: Record<string, string> = {
  'sens-shooting': 'Single dimension: three-point and inside-scoring skill +15 on every player.',
  'sens-creation': 'Single dimension: usage rate +35 for the initiator.',
  'sens-passing': 'Single dimension: passing +15 on every player.',
  'sens-turnovers': 'Single dimension: ball handling +15 (fewer turnovers).',
  'sens-defense': 'Single dimension: perimeter and interior defense +15 on every player.',
  'sens-rebounding': 'Single dimension: offensive rebounding +15 on every player.',
  'sens-fouls': 'Single dimension: foul-drawing freeThrowRate tendency +15 on every player.',
  'sens-pace': 'Single dimension: era pace 115 versus 80 (variant profile).',
  'sens-shot-mix': 'Single dimension: league three-point rate 0.35 versus the packaged rate.',
};
export function buildSensitivityFixture(fixtureId: string): SimFixture {
  const description = SENSITIVITY_DESCRIPTIONS[fixtureId];
  if (!description) throw new Error(`unknown sensitivity fixture: ${fixtureId}`);
  const fixture: SimFixture = {
    schemaVersion: 2,
    fixtureId,
    description,
    home: base,
    away: base,
  };
  switch (fixtureId) {
    case 'sens-shooting':
      fixture.variantHome = ratingDelta(ratingDelta(base, 'threePoint', 15), 'insideScoring', 15);
      break;
    case 'sens-creation':
      fixture.variantHome = mutateAll(base, (p) =>
        p.playerId === 'p-fixture-1'
          ? { ...p, tendencies: { ...p.tendencies, usageRate: p.tendencies.usageRate + 35 } }
          : p,
      );
      break;
    case 'sens-passing':
      fixture.variantHome = ratingDelta(base, 'passing', 15);
      break;
    case 'sens-turnovers':
      fixture.variantHome = ratingDelta(base, 'ballHandling', 15);
      break;
    case 'sens-defense':
      fixture.variantHome = ratingDelta(
        ratingDelta(base, 'perimeterDefense', 15),
        'interiorDefense',
        15,
      );
      break;
    case 'sens-rebounding':
      fixture.variantHome = ratingDelta(base, 'offensiveRebound', 15);
      break;
    case 'sens-fouls':
      fixture.variantHome = tendencyDelta(base, 'freeThrowRate', 15);
      break;
    case 'sens-pace':
      fixture.variantParameters = { pace: 115 };
      break;
    case 'sens-shot-mix':
      fixture.variantParameters = { league3PARate: 0.35 };
      break;
  }
  return fixture;
}
export function buildSensitivityFixtures(): SimFixture[] {
  return SENSITIVITY_FIXTURE_IDS.map((id) => buildSensitivityFixture(id));
}
function main(): void {
  mkdirSync(FIXTURES_DIR, { recursive: true });
  write('equal.json', {
    schemaVersion: 2,
    fixtureId: 'equal',
    description: 'Two identical legal lineups; determinism, home-rate, and distribution baseline.',
    ...buildEqualFixture(),
  });
  const { strong: sStrong, medium } = buildStrongMediumFixture();
  write('strong-medium.json', {
    schemaVersion: 2,
    fixtureId: 'strong-medium',
    description: 'Strong lineup versus medium lineup.',
    home: sStrong,
    away: medium,
  });
  const { strong, weak } = buildStrongWeakFixture();
  write('strong-weak.json', {
    schemaVersion: 2,
    fixtureId: 'strong-weak',
    description: 'Strong lineup versus weak lineup; calibration win-rate gate.',
    home: strong,
    away: weak,
  });
  for (const id of SENSITIVITY_FIXTURE_IDS) {
    write(`${id}.json`, buildSensitivityFixture(id));
  }
  const roleTeam = buildRolesTeam();
  write('roles.json', {
    schemaVersion: 2,
    fixtureId: 'roles',
    description:
      'Role-differentiated lineup (creator, spacer, secondary, post, rim runner) against itself; player-role calibration gates.',
    home: roleTeam,
    away: { ...roleTeam, teamId: 'roles-away', displayName: 'Roles Lineup Away' },
  });
}
if (import.meta.main) main();
