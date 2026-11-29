import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentHashSchema, modernRosterSchema, seasonKeySchema } from '@hoop-rush/data-contracts';
import { NBA_ROOT } from '../config.ts';
import { sha256File } from '../json.ts';
import { buildModernRoster } from './artifact.ts';

const season = '2025-26';
const sourcePath = join(NBA_ROOT, season, 'roster.json');

it('builds a pinned 30-franchise roster with stable identities and explicit estimates', () => {
  const raw = JSON.parse(readFileSync(sourcePath, 'utf8')) as unknown[];
  const rawHash = contentHashSchema.parse(sha256File(sourcePath));
  const roster = buildModernRoster(raw, season, rawHash);
  const players = roster.franchises.flatMap((franchise) => franchise.players);

  expect(roster.source.seasonKey).toBe(seasonKeySchema.parse(season));
  expect(roster.source.rawRosterHash).toBe(rawHash);
  expect(roster.franchises).toHaveLength(30);
  expect(players).toHaveLength(530);
  expect(new Set(players.map((player) => player.playerId)).size).toBe(players.length);
  expect(players.every((player) => player.playerId === `p-${player.playerExternalId}`)).toBe(true);
  expect(players.filter((player) => player.birthDate === null)).toHaveLength(525);
  expect(
    players.every(
      (player) =>
        player.provenance.birthDate.status === 'unavailable' ||
        player.provenance.birthDate.status === 'available',
    ),
  ).toBe(true);
  expect(players.every((player) => player.contract.status === 'estimated')).toBe(true);
  expect(roster.franchises.every((franchise) => franchise.players.length >= 16)).toBe(true);
});

it('rejects a duplicate active player assignment in the source roster', () => {
  const raw = JSON.parse(readFileSync(sourcePath, 'utf8')) as unknown[];
  const duplicate = [...raw, raw[0]];
  const rawHash = contentHashSchema.parse(sha256File(sourcePath));
  expect(() => buildModernRoster(duplicate, season, rawHash)).toThrow(
    'duplicate active player external ID',
  );
});

it('rejects a franchise roster that cannot fill a five-position rotation', () => {
  const raw = JSON.parse(readFileSync(sourcePath, 'utf8')) as unknown[];
  const roster = buildModernRoster(raw, season, contentHashSchema.parse(sha256File(sourcePath)));
  const invalid = structuredClone(roster);
  const franchise = invalid.franchises[0];
  if (franchise === undefined) throw new Error('fixture franchise is missing');
  for (const player of franchise.players) {
    player.positions.playable = player.positions.playable.filter((position) => position !== 'C');
  }

  expect(() => modernRosterSchema.parse(invalid)).toThrow('cannot fill a five-position rotation');
});
