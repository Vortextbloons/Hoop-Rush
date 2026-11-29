import {
  HOOP_LEGACY_SEASON_FIXTURE_COUNT,
  commandIdSchema,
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
  if (parsed.expectedRevision > universe.revision) {
    return {
      kind: 'stale',
      expectedRevision: parsed.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  if (
    parsed.expectedRevision === universe.revision &&
    universe.nextFixtureIndex >= universe.fixtures.length
  ) {
    return {
      kind: 'season-complete',
      ...(await reloadSnapshot(parsed.universeId, dependencies)),
    };
  }
  /**
   * Career entry and signing advance the revision without playing a fixture.
   * Subtracting those non-fixture revisions maps a command revision back to the
   * fixture it attempted, which lets an identical replay return its receipt.
   */
  const nonFixtureRevisions = universe.revision - universe.nextFixtureIndex;
  const fixtureIndex = parsed.expectedRevision - nonFixtureRevisions;
  if (fixtureIndex < 0 || fixtureIndex >= universe.fixtures.length) {
    return {
      kind: 'stale',
      expectedRevision: parsed.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  if (parsed.expectedRevision < universe.revision && fixtureIndex >= universe.nextFixtureIndex) {
    return {
      kind: 'stale',
      expectedRevision: parsed.expectedRevision,
      actualRevision: universe.revision,
    };
  }
  const fixture = universe.fixtures[fixtureIndex];
  if (fixture === undefined) {
    throw new Error(`hoop legacy: schedule has no fixture ${String(fixtureIndex)}`);
  }

  const request = buildHoopLegacyFixtureSimulationRequest({
    universe,
    fixture,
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
