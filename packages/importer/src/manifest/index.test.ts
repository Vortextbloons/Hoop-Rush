import { expect, it } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parsePool, type FranchiseEraPool } from '@hoop-rush/data-contracts';
import { PUBLIC_DATA } from '../config.ts';
import { sha256File } from '../json.ts';
import { rebuildPlayersIndex, rebuildRosterDetails, run } from './index.ts';

it('registers Cap Rush assets when rebuilding the manifest', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hoop-manifest-'));
  try {
    writeFileSync(
      join(dataDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 3,
        dataVersion: 'test',
        eras: [],
        assets: {
          source: 'test',
          headshotUrlTemplate: null,
          headshotUrlTemplateSecondary: null,
          logoUrlTemplate: null,
          logoUrlTemplateSecondary: null,
        },
      }),
    );
    const opponentsDir = join(dataDir, 'opponents');
    mkdirSync(opponentsDir);
    for (const filename of ['cap-rush-field.json', 'cap-rush-roster-metadata.json']) {
      writeFileSync(join(opponentsDir, filename), '{}\n');
    }
    run(dataDir);
    const manifest = JSON.parse(readFileSync(join(dataDir, 'manifest.json'), 'utf8')) as {
      capRushBracket?: unknown;
      capRushRosterMetadata?: unknown;
    };
    expect(manifest.capRushBracket).toEqual({
      url: 'opponents/cap-rush-field.json',
      contentHash: sha256File(join(opponentsDir, 'cap-rush-field.json')),
    });
    expect(manifest.capRushRosterMetadata).toEqual({
      url: 'opponents/cap-rush-roster-metadata.json',
      contentHash: sha256File(join(opponentsDir, 'cap-rush-roster-metadata.json')),
    });
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('reuses filename-keyed preloaded pools instead of re-reading pool files', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'hoop-manifest-preload-'));
  try {
    const poolsDir = join(dataDir, 'pools');
    mkdirSync(poolsDir);
    const filename = 'blazers-1970s.json';
    // Invalid on disk on purpose: a successful rebuild proves the preloaded
    // parsed pool was reused instead of a second read/parse.
    writeFileSync(join(poolsDir, filename), '{ not a valid pool\n');
    const pool = parsePool(
      JSON.parse(readFileSync(join(PUBLIC_DATA, 'pools', filename), 'utf8')) as unknown,
    );
    const preloaded = new Map<string, FranchiseEraPool>([[filename, pool]]);

    expect(rebuildPlayersIndex(dataDir, preloaded)).not.toBeNull();
    expect(rebuildRosterDetails(dataDir, preloaded)).not.toBeNull();

    const index = JSON.parse(readFileSync(join(dataDir, 'players-index.json'), 'utf8')) as {
      players: Array<{ playerExternalId: string }>;
    };
    expect(index.players.map((player) => player.playerExternalId).sort()).toEqual(
      pool.players.map((player) => player.playerExternalId).sort(),
    );
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
