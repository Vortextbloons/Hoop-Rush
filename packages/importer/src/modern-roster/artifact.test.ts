import { expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NBA_ROOT } from '../config.ts';
import { sha256File } from '../json.ts';
import { buildModernRoster } from './artifact.ts';

const season = '2025-26';
const sourcePath = join(NBA_ROOT, season, 'roster.json');

it('builds a pinned 30-franchise roster with stable identities and explicit estimates', () => {
  const raw = JSON.parse(readFileSync(sourcePath, 'utf8')) as unknown[];
  const roster = buildModernRoster(raw, season, sha256File(sourcePath));
  const players = roster.franchises.flatMap((franchise) => franchise.players);

  expect(roster.source.seasonKey).toBe(season);
  expect(roster.source.rawRosterHash).toBe(sha256File(sourcePath));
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
  expect(() => buildModernRoster(duplicate, season, sha256File(sourcePath))).toThrow(
    'duplicate active player external ID',
  );
});
