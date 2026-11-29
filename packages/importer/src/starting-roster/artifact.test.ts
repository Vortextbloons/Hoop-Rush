import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentHashSchema, modernRosterSchema } from '@hoop-rush/data-contracts';
import { NBA_ROOT } from '../config.ts';
import { sha256File } from '../json.ts';
import { buildStartingRoster, STARTING_ROSTER_ERAS } from './artifact.ts';

function sourceOf(seasonKey: string): { raw: unknown[]; hash: string } {
  const path = join(NBA_ROOT, seasonKey, 'roster.json');
  return {
    raw: JSON.parse(readFileSync(path, 'utf8')) as unknown[],
    hash: sha256File(path),
  };
}

function build(eraId: string, seasonKey: string) {
  const source = sourceOf(seasonKey);
  return buildStartingRoster(source.raw, seasonKey, contentHashSchema.parse(source.hash), eraId);
}

it('packages one validated 30-slot starting roster for each historical era', () => {
  for (const era of STARTING_ROSTER_ERAS) {
    const roster = build(era.eraId, era.seasonKey);
    const players = roster.franchises.flatMap((franchise) => franchise.players);

    expect(roster.source.startingEraId).toBe(era.eraId);
    expect(roster.source.seasonKey).toBe(era.seasonKey);
    expect(roster.franchises).toHaveLength(30);
    expect(players.length).toBeGreaterThan(300);
    expect(new Set(players.map((player) => player.playerId)).size).toBe(players.length);
    expect(modernRosterSchema.safeParse(roster).success).toBe(true);
  }
});

it('labels the 1990s supplemental franchise and keeps its real source teams', () => {
  const roster = build('1990s', '1999-00');
  const supplemental = roster.franchises.filter(
    (franchise) => franchise.provenance?.kind === 'supplemental',
  );
  expect(supplemental).toHaveLength(1);
  const franchise = supplemental[0];
  if (franchise === undefined) throw new Error('supplemental franchise is missing');
  expect(String(franchise.franchiseId)).toBe('pelicans');
  expect(franchise.displayName).toBe('1999-00 Supplemental');
  expect(franchise.provenance?.note).toContain('1999-00');
  expect(franchise.players).toHaveLength(13);
  expect(
    franchise.players.every((player) => player.provenance.rosterAssignment.kind === 'supplemental'),
  ).toBe(true);
  expect(
    franchise.players.every(
      (player) =>
        player.provenance.rosterAssignment.sourceTeamExternalId !== undefined &&
        player.provenance.age.sourceFields.some((field) => field.startsWith('age@')),
    ),
  ).toBe(true);

  const observed = roster.franchises.filter(
    (item) => (item.provenance?.kind ?? 'observed') === 'observed',
  );
  expect(observed).toHaveLength(29);
  expect(observed.some((item) => item.franchiseId === 'grizzlies')).toBe(true);
  expect(observed.find((item) => item.franchiseId === 'grizzlies')?.displayName).toBe(
    'Vancouver Grizzlies',
  );
});

it('rejects a season that is not the pinned snapshot for the era', () => {
  const source = sourceOf('2009-10');
  expect(() =>
    buildStartingRoster(source.raw, '2009-10', contentHashSchema.parse(source.hash), '2010s'),
  ).toThrow('is not the packaged season for era');
});

it('uses the historical club names for observed franchises', () => {
  const twoThousands = build('2000s', '2009-10');
  expect(
    twoThousands.franchises.find((franchise) => franchise.franchiseId === 'nets')?.displayName,
  ).toBe('New Jersey Nets');
  expect(
    twoThousands.franchises.find((franchise) => franchise.franchiseId === 'pelicans')?.displayName,
  ).toBe('New Orleans Hornets');

  const twentyTens = build('2010s', '2018-19');
  expect(
    twentyTens.franchises.find((franchise) => franchise.franchiseId === 'pelicans')?.displayName,
  ).toBe('New Orleans Pelicans');
  expect(
    twentyTens.franchises.every(
      (franchise) => (franchise.provenance?.kind ?? 'observed') === 'observed',
    ),
  ).toBe(true);
});
