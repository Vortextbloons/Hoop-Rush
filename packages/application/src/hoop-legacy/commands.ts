import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  commandIdSchema,
  eraSimulationProfileSchema,
  hoopLegacyFixtureCommitInputSchema,
  idSchema,
  type HoopLegacyFixtureCommitReceipt,
  type HoopLegacyGameFacts,
} from '@hoop-rush/data-contracts';
import { z } from 'zod';
import { assertHoopLegacyGameFacts, buildHoopLegacyFixtureSimulationRequest } from './game.ts';
import type { HoopLegacyAdvanceDependencies } from './ports.ts';
import { openHoopLegacyUniverse, type HoopLegacyUniverseSnapshot } from './universe.ts';

const advanceHoopLegacyFixtureSchema = z
  .object({
    universeId: idSchema,
    /** Revision of the committed checkpoint the command was issued against. */
    expectedRevision: z.number().int().min(0).max(HOOP_LEGACY_SEASON_FIXTURE_COUNT),
    commandId: commandIdSchema,
    profile: eraSimulationProfileSchema,
  })
  .strict();
export type AdvanceHoopLegacyFixtureInput = z.input<typeof advanceHoopLegacyFixtureSchema>;

export type HoopLegacyAdvanceOutcome =
  | ({
      readonly kind: 'committed' | 'replayed';
      readonly receipt: HoopLegacyFixtureCommitReceipt;
      readonly facts: HoopLegacyGameFacts;
    } & HoopLegacyUniverseSnapshot)
  | {
      readonly kind: 'stale';
      readonly expectedRevision: number;
      readonly actualRevision: number;
    }
  | ({ readonly kind: 'season-complete' } & HoopLegacyUniverseSnapshot);

function isStaleSaveError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { readonly name?: unknown }).name === 'SaveStaleError'
  );
}

async function reloadSnapshot(
  universeId: string,
  dependencies: HoopLegacyAdvanceDependencies,
): Promise<HoopLegacyUniverseSnapshot> {
  const snapshot = await openHoopLegacyUniverse({ universeId }, dependencies);
  if (snapshot === null) {
    throw new Error(`hoop legacy: universe ${universeId} disappeared after its commit`);
  }
  return snapshot;
}

/**
 * Simulates exactly the fixture at the committed cursor, validates its facts,
 * and commits it through the repository transaction. Reusing the command id
 * returns the stored receipt instead of writing a second game.
 */
export async function advanceHoopLegacyFixture(
  input: AdvanceHoopLegacyFixtureInput,
  dependencies: HoopLegacyAdvanceDependencies,
): Promise<HoopLegacyAdvanceOutcome> {
  const parsed = advanceHoopLegacyFixtureSchema.parse(input);
  const { repository } = dependencies;
  const universe = await repository.open(parsed.universeId);
  if (universe === null) {
    throw new Error(`hoop legacy: universe ${parsed.universeId} was not found`);
  }
  if (universe.revision < parsed.expectedRevision) {
    return {
      kind: 'stale',
      expectedRevision: parsed.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  if (parsed.expectedRevision >= universe.fixtures.length) {
    return {
      kind: 'season-complete',
      ...(await reloadSnapshot(parsed.universeId, dependencies)),
    };
  }
  if (universe.nextFixtureIndex < parsed.expectedRevision) {
    throw new Error('hoop legacy: save cursor does not match its committed revision');
  }
  const atExpectedCheckpoint = universe.revision === parsed.expectedRevision;
  if (atExpectedCheckpoint && universe.nextFixtureIndex !== parsed.expectedRevision) {
    throw new Error('hoop legacy: save cursor does not match its committed revision');
  }
  const fixtureIndex = atExpectedCheckpoint ? universe.nextFixtureIndex : parsed.expectedRevision;
  const fixture = universe.fixtures[fixtureIndex];
  if (fixture === undefined) {
    throw new Error(`hoop legacy: schedule has no fixture ${String(fixtureIndex)}`);
  }

  const request = buildHoopLegacyFixtureSimulationRequest({
    universe,
    fixture,
    profile: parsed.profile,
  });
  const facts = await dependencies.simulateFixture(request);
  assertHoopLegacyGameFacts(facts, request);
  const commit = hoopLegacyFixtureCommitInputSchema.parse({
    universeId: parsed.universeId,
    expectedRevision: parsed.expectedRevision,
    commandId: parsed.commandId,
    facts,
  });

  try {
    const result = await repository.commitFixture(commit);
    if (
      result.receipt.scheduleOrder !== fixture.scheduleOrder ||
      result.receipt.fixtureId !== fixture.fixtureId ||
      result.receipt.revisionBefore !== parsed.expectedRevision ||
      result.receipt.revisionAfter !== parsed.expectedRevision + 1
    ) {
      throw new Error('hoop legacy: repository returned a receipt for a different fixture');
    }
    return {
      kind: result.status,
      receipt: result.receipt,
      facts,
      ...(await reloadSnapshot(parsed.universeId, dependencies)),
    };
  } catch (error) {
    if (!isStaleSaveError(error)) throw error;
    const latest = await repository.open(parsed.universeId);
    return {
      kind: 'stale',
      expectedRevision: parsed.expectedRevision,
      actualRevision: latest?.revision ?? universe.revision,
    };
  }
}
