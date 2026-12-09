import '../../../../../../packages/persistence/src/test-setup.ts';
import { afterEach, expect, test } from 'bun:test';
import {
  hoopRushManifestSchema,
  parseEraSimulationProfile,
  parseModernRoster,
  seedSchema,
  startingRosterEntryFor,
  type EraSimulationProfile,
  type ModernRoster,
} from '@hoop-rush/data-contracts';
import { hoopLegacyShowcaseOptionsFor } from '@hoop-rush/engine';
import { HoopRushDatabase, createHoopLegacyUniverseRepository } from '@hoop-rush/persistence';
import Dexie from 'dexie';
import {
  resetIndexedDb,
  restoreIndexedDb,
  testDatabaseName,
} from '../../../../../../packages/persistence/src/testing/repo-test-support.ts';
import { HoopLegacyController } from './hoop-legacy-controller.svelte.ts';
import { createEngineHoopLegacyWorker } from './hoop-legacy-test-worker.js';

const UNIVERSE_ID = 'legacy-builder-showcase-primary';
const SEED = seedSchema.parse('0123456789abcdef'.repeat(2));
const CREATED_AT = '2026-11-28T12:00:00.000Z';

const MANIFEST = hoopRushManifestSchema.parse(
  await Bun.file(new URL('../../../../static/data/manifest.json', import.meta.url)).json(),
);

async function rosterFor(eraId: string): Promise<ModernRoster> {
  const entry = startingRosterEntryFor(MANIFEST, eraId);
  if (entry === null) throw new Error(`missing starting roster ${eraId}`);
  return parseModernRoster(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

async function profileFor(eraId: string): Promise<EraSimulationProfile> {
  const entry = MANIFEST.eraSimulationProfiles.find((profile) => profile.eraId === eraId);
  if (entry === undefined) throw new Error(`missing simulation profile ${eraId}`);
  return parseEraSimulationProfile(
    await Bun.file(new URL(`../../../../static/data/${entry.url}`, import.meta.url)).json(),
  );
}

const ROSTER = await rosterFor('2020s');
const PROFILE = await profileFor('2020s');

afterEach(restoreIndexedDb);

function installTestEnvironment(): void {
  resetIndexedDb();
  Dexie.dependencies.indexedDB = globalThis.indexedDB;
  Dexie.dependencies.IDBKeyRange = globalThis.IDBKeyRange;
}

test('an SF primary with a PG secondary previews the wing showcase and its stored default', async () => {
  installTestEnvironment();
  const db = new HoopRushDatabase(testDatabaseName('hl-builder-showcase-primary'));
  await db.open();
  try {
    const repository = createHoopLegacyUniverseRepository(db);
    const controller = new HoopLegacyController({
      repository,
      universeId: UNIVERSE_ID,
      loadManifest: () => Promise.resolve(MANIFEST),
      loadRoster: () => Promise.resolve(ROSTER),
      loadProfile: () => Promise.resolve(PROFILE),
      loadPortraitLibrary: () => Promise.resolve(null),
      loadHealthProfiles: () => Promise.resolve(null),
      createWorker: () => createEngineHoopLegacyWorker(),
      createSeed: () => SEED,
      nowIso: () => CREATED_AT,
    });
    await controller.load();
    controller.selectEra('2020s');
    await controller.continueFromSetup();
    controller.setIdentity({ firstName: 'Wing', lastName: 'Combo' });
    controller.setPosition('SF');

    const builder = () => {
      const view = controller.builderView;
      if (view === null) throw new Error('expected the rookie builder view');
      return view;
    };
    builder().onSecondaryPositionChange?.('PG');
    expect(builder().body.selectedPositionId).toBe('SF');
    expect(builder().body.selectedSecondaryPositionId).toBe('PG');

    controller.setStage('future');
    const showcase = builder().assessment?.showcase;
    if (showcase == null) throw new Error('expected the future-stage showcase');
    const stored = builder().scouting.showcase;
    if (stored == null) throw new Error('expected the stored showcase read');

    // Canonical playable order puts PG first; the catalog must still follow
    // the SF primary the engine stored the choice from.
    expect(showcase.options.map((option) => option.id)).toEqual(
      hoopLegacyShowcaseOptionsFor(['SF', 'PG']).map((option) => option.id),
    );
    expect(showcase.options.map((option) => option.id)).not.toContain('lead-the-second-unit');
    expect(showcase.skipped).toBe(true);
    expect(stored.skipped).toBe(true);
    expect(showcase.defaultLabel).toBe(stored.choiceLabel);
    expect(showcase.options.find((option) => option.id === showcase.defaultId)?.label).toBe(
      showcase.defaultLabel,
    );
    controller.dispose();
  } finally {
    await db.delete();
    db.close();
  }
}, 120_000);
