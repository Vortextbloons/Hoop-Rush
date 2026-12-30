import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  eraIdSchema,
  franchiseIdSchema,
  playerIdSchema,
  playerVersionId,
  seasonKeySchema,
  type FranchiseId,
  type SeasonDraftCandidate,
} from '@hoop-rush/data-contracts';
import { buildSeasonDraftCandidate } from '@hoop-rush/test-fixtures';
import { HotSeatWorkerCore } from './hot-seat-worker-core.ts';
import type { HotSeatWorkerLike } from './hot-seat-worker-transport.ts';

export const TEST_CATALOG_URL = 'https://example.test/base/data/hot-seat/catalog.json';
export const TEST_MANIFEST_URL = 'https://example.test/base/data/manifest.json';
export const NOW = '2026-01-01T00:00:00.000Z';
export const LATER = '2026-01-02T00:00:00.000Z';

const TEAMS: readonly { teamId: string; conference: 'east' | 'west' }[] = [
  { teamId: 'spurs', conference: 'west' },
  { teamId: 'lakers', conference: 'west' },
  { teamId: 'thunder', conference: 'west' },
  { teamId: 'celtics', conference: 'east' },
  { teamId: 'knicks', conference: 'east' },
  { teamId: 'heat', conference: 'east' },
];

const ROSTER_SIZE = 12;

function candidateFor(input: {
  readonly franchiseId: string;
  readonly seasonKey: string;
  readonly index: number;
  readonly displayName?: string;
  readonly overall?: number;
  readonly draftYear?: number;
  readonly draftPick?: number;
}): Record<string, unknown> {
  const base: SeasonDraftCandidate = buildSeasonDraftCandidate({
    franchiseId: input.franchiseId,
    eraId: '2020s',
    index: input.index,
  });
  const seasonKey = seasonKeySchema.parse(input.seasonKey);
  const candidate: Record<string, unknown> = {
    ...base,
    playerVersionId: playerVersionId(base.playerId, input.franchiseId, '2020s', seasonKey),
    eraId: eraIdSchema.parse('2020s'),
    franchiseId: franchiseIdSchema.parse(input.franchiseId),
    seasonKey,
    ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
    summaryRatings: {
      ...base.summaryRatings,
      overallRating: input.overall ?? base.summaryRatings.overallRating,
    },
    ...(input.draftYear === undefined
      ? {}
      : {
          draftYear: input.draftYear,
          draftPick: input.draftPick ?? null,
          isRookie: true,
          age: 19,
        }),
  };
  return candidate;
}

function seasonJson(
  seasonKey: string,
  indexBase: number,
  extraLakers: readonly Record<string, unknown>[] = [],
): Record<string, unknown> {
  return {
    seasonKey,
    seasonYear: Number(seasonKey.slice(0, 4)),
    teams: TEAMS.map((team, teamIndex) => ({
      teamId: team.teamId,
      displayName: `Fixture ${team.teamId}`,
      abbreviation: team.teamId.slice(0, 3).toUpperCase(),
      conference: team.conference,
      roster: [
        ...Array.from({ length: ROSTER_SIZE }, (_, playerIndex) => {
          const index = indexBase + teamIndex * 16 + playerIndex;
          const isWemby = team.teamId === 'spurs' && playerIndex === 0 && seasonKey === '2023-24';
          return candidateFor({
            franchiseId: team.teamId,
            seasonKey,
            index,
            ...(isWemby ? { displayName: 'Victor Wembanyama', overall: 87 } : {}),
            overall: 68 + ((index * 7) % 20),
          });
        }),
        ...(team.teamId === 'lakers' ? extraLakers : []),
      ],
    })),
  };
}

export function fixtureCatalogJson(): Record<string, unknown> {
  const rookies = [
    { displayName: 'Fixture Rookie One', overall: 92, draftPick: 1 },
    { displayName: 'Fixture Rookie Two', overall: 91, draftPick: 2 },
    { displayName: 'Fixture Rookie Three', overall: 90, draftPick: 3 },
  ].map((rookie, index) =>
    candidateFor({
      franchiseId: 'lakers',
      seasonKey: '2024-25',
      index: 900 + index,
      displayName: rookie.displayName,
      overall: rookie.overall,
      draftYear: 2024,
      draftPick: rookie.draftPick,
    }),
  );
  return {
    schemaVersion: 1,
    catalogVersion: 'hot-seat-test-catalog-v1',
    dataVersion: 'test',
    seasons: [seasonJson('2023-24', 0), seasonJson('2024-25', 300, rookies)],
  };
}

const encoder = new TextEncoder();
let manifestBytes: Promise<ArrayBuffer> | null = null;
let profileBytes: Promise<ArrayBuffer> | null = null;

function staticBytes(relativePath: string): Promise<ArrayBuffer> {
  const path = fileURLToPath(new URL(`../../../../static/data/${relativePath}`, import.meta.url));
  return readFile(path).then((buffer) =>
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
  );
}

export interface FixtureFetch {
  readonly fetchBytes: (url: string) => Promise<ArrayBuffer>;
  readonly state: {
    catalogFetches: number;
    manifestFetches: number;
    profileFetches: number;
    urls: string[];
  };
  failNextCatalogFetch(): void;
  gateManifestFetch(): { release(): void };
}

export function createFixtureFetch(): FixtureFetch {
  const state = { catalogFetches: 0, manifestFetches: 0, profileFetches: 0, urls: [] as string[] };
  let failCatalogOnce = false;
  let manifestGate: Promise<void> | null = null;
  const fixture = {
    fetchBytes: async (rawUrl: string): Promise<ArrayBuffer> => {
      state.urls.push(rawUrl);
      const url = rawUrl.split('?')[0] ?? rawUrl;
      if (url.includes('/hot-seat/catalog.json')) {
        state.catalogFetches += 1;
        if (failCatalogOnce) {
          failCatalogOnce = false;
          throw new Error('simulated catalog fetch failure');
        }
        return encoder.encode(JSON.stringify(fixtureCatalogJson())).buffer;
      }
      if (url.includes('/rewrite/catalog.json')) {
        state.catalogFetches += 1;
        return staticBytes('rewrite/catalog.json');
      }
      if (url.endsWith('/manifest.json')) {
        state.manifestFetches += 1;
        if (manifestGate !== null) await manifestGate;
        manifestBytes ??= staticBytes('manifest.json');
        return manifestBytes;
      }
      if (url.includes('/era-sim/2020s.json')) {
        state.profileFetches += 1;
        profileBytes ??= staticBytes('era-sim/2020s.json');
        return profileBytes;
      }
      throw new Error(`unexpected fixture url ${rawUrl}`);
    },
    state,
    failNextCatalogFetch: () => {
      failCatalogOnce = true;
    },
    gateManifestFetch: () => {
      let release: (() => void) | null = null;
      manifestGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return {
        release: () => {
          manifestGate = null;
          release?.();
        },
      };
    },
  };
  return fixture;
}

export function createInProcessWorker(
  core: HotSeatWorkerCore,
  onPostMessage?: (message: unknown) => void,
): HotSeatWorkerLike {
  const worker: HotSeatWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message: unknown) {
      onPostMessage?.(message);
      void core
        .handle(message as Parameters<HotSeatWorkerCore['handle']>[0])
        .then((response) => {
          if (response !== null) worker.onmessage?.({ data: response } as MessageEvent<unknown>);
        })
        .catch((error: unknown) => {
          worker.onerror?.({ error } as ErrorEvent);
        });
    },
    terminate() {},
  };
  return worker;
}

export function fixtureTeams(): readonly FranchiseId[] {
  return TEAMS.map((team) => franchiseIdSchema.parse(team.teamId));
}

export function fixturePlayerId(label: string) {
  return playerIdSchema.parse(label);
}
