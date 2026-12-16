import { describe, expect, test } from 'bun:test';
import type { HoopLegacyUniverse } from '@hoop-rush/data-contracts';
import {
  hoopLegacyReloadUniverseOrThrow,
  hoopLegacySaveConflict,
  hoopLegacyStaleOutcome,
  hoopLegacyStaleOutcomeForSaveError,
  hoopLegacyStoredCareerCommandReceipt,
  hoopLegacyStoredOffseasonCommand,
  hoopLegacyStoredSeasonCommand,
} from './command-execution.ts';
import type { HoopLegacyCareerCommandLookup } from './ports.ts';

const universeAtRevision = (revision: number): HoopLegacyUniverse =>
  ({ revision }) as unknown as HoopLegacyUniverse;

const staleSaveError = (): Error =>
  Object.assign(new Error('expected revision 1 but found 2'), { name: 'SaveStaleError' });

const careerLookup = (input: {
  readonly kind: HoopLegacyCareerCommandLookup['kind'];
  readonly command: unknown;
  readonly receipt: unknown;
}): HoopLegacyCareerCommandLookup => input as unknown as HoopLegacyCareerCommandLookup;

describe('hoopLegacySaveConflict', () => {
  test('raises a SaveConflictError carrying the message', () => {
    const error = hoopLegacySaveConflict('reused command');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('SaveConflictError');
    expect(error.message).toBe('reused command');
  });
});

describe('hoopLegacyStaleOutcome', () => {
  test('builds the stale outcome from expected and actual revisions', () => {
    expect(hoopLegacyStaleOutcome(3, 5)).toEqual({
      kind: 'stale',
      expectedRevision: 3,
      actualRevision: 5,
    });
  });
});

describe('hoopLegacyStaleOutcomeForSaveError', () => {
  test('uses the latest universe revision for a stale-save error', async () => {
    await expect(
      hoopLegacyStaleOutcomeForSaveError({
        error: staleSaveError(),
        expectedRevision: 3,
        fallbackActualRevision: 3,
        loadLatestUniverse: () => Promise.resolve(universeAtRevision(7)),
      }),
    ).resolves.toEqual({ kind: 'stale', expectedRevision: 3, actualRevision: 7 });
  });

  test('falls back to the issued revision when the latest save is gone', async () => {
    await expect(
      hoopLegacyStaleOutcomeForSaveError({
        error: staleSaveError(),
        expectedRevision: 3,
        fallbackActualRevision: 4,
        loadLatestUniverse: () => Promise.resolve(null),
      }),
    ).resolves.toEqual({ kind: 'stale', expectedRevision: 3, actualRevision: 4 });
  });

  test('derives extra stale fields from the latest universe', async () => {
    await expect(
      hoopLegacyStaleOutcomeForSaveError({
        error: staleSaveError(),
        expectedRevision: 3,
        fallbackActualRevision: 3,
        loadLatestUniverse: () => Promise.resolve(universeAtRevision(7)),
        extraFields: (latest) => ({
          expectedPlayoffGames: 2,
          actualPlayoffGames: latest === null ? -1 : 9,
        }),
      }),
    ).resolves.toEqual({
      kind: 'stale',
      expectedRevision: 3,
      actualRevision: 7,
      expectedPlayoffGames: 2,
      actualPlayoffGames: 9,
    });
  });

  test('rethrows errors that are not stale-save failures', async () => {
    const failure = new Error('disk full');
    await expect(
      hoopLegacyStaleOutcomeForSaveError({
        error: failure,
        expectedRevision: 3,
        fallbackActualRevision: 3,
        loadLatestUniverse: () => Promise.resolve(universeAtRevision(7)),
      }),
    ).rejects.toBe(failure);
  });
});

describe('hoopLegacyReloadUniverseOrThrow', () => {
  test('returns the reloaded universe', async () => {
    const universe = universeAtRevision(2);
    await expect(
      hoopLegacyReloadUniverseOrThrow({ open: () => Promise.resolve(universe) }, 'u1'),
    ).resolves.toBe(universe);
  });

  test('throws when the universe disappeared after its commit', async () => {
    await expect(
      hoopLegacyReloadUniverseOrThrow({ open: () => Promise.resolve(null) }, 'u1'),
    ).rejects.toThrow('hoop legacy: universe u1 disappeared after its commit');
  });
});

describe('hoopLegacyStoredCareerCommandReceipt', () => {
  const command = { commandId: 'cmd-1', universeId: 'u1', expectedRevision: 1 };
  const receipt = { commandId: 'cmd-1', revisionAfter: 2 };

  test('returns null when no command is stored', async () => {
    await expect(
      hoopLegacyStoredCareerCommandReceipt({
        repository: { getCareerCommand: () => Promise.resolve(null) },
        command,
        expectedKind: 'playstyle',
        conflictMessage: 'conflict',
      }),
    ).resolves.toBeNull();
  });

  test('returns the stored receipt for the exact request', async () => {
    await expect(
      hoopLegacyStoredCareerCommandReceipt<{ commandId: string }>({
        repository: {
          getCareerCommand: () =>
            Promise.resolve(careerLookup({ kind: 'playstyle', command, receipt })),
        },
        command,
        expectedKind: 'playstyle',
        conflictMessage: 'conflict',
      }),
    ).resolves.toBe(receipt);
  });

  test('throws a save conflict on a kind mismatch without comparing commands', async () => {
    let comparisons = 0;
    const attempt = hoopLegacyStoredCareerCommandReceipt({
      repository: {
        getCareerCommand: () =>
          Promise.resolve(careerLookup({ kind: 'cap-breaker-spend', command, receipt })),
      },
      command,
      expectedKind: 'playstyle',
      conflictMessage: 'hoop legacy: command cmd-1 was reused with a different request',
      storedCommandMatches: () => {
        comparisons += 1;
        return true;
      },
    });
    await expect(attempt).rejects.toMatchObject({ name: 'SaveConflictError' });
    await expect(attempt).rejects.toThrow(
      'hoop legacy: command cmd-1 was reused with a different request',
    );
    expect(comparisons).toBe(0);
  });

  test('throws a save conflict when the stored request differs', async () => {
    const attempt = hoopLegacyStoredCareerCommandReceipt({
      repository: {
        getCareerCommand: () =>
          Promise.resolve(
            careerLookup({
              kind: 'playstyle',
              command: { ...command, expectedRevision: 9 },
              receipt,
            }),
          ),
      },
      command,
      expectedKind: 'playstyle',
      conflictMessage: 'hoop legacy: command cmd-1 was reused with a different request',
    });
    await expect(attempt).rejects.toMatchObject({ name: 'SaveConflictError' });
  });

  test('uses the custom stored-command matcher when one is supplied', async () => {
    await expect(
      hoopLegacyStoredCareerCommandReceipt<{ commandId: string }>({
        repository: {
          getCareerCommand: () =>
            Promise.resolve(
              careerLookup({
                kind: 'start-career',
                command: { ...command, setup: undefined },
                receipt,
              }),
            ),
        },
        command,
        expectedKind: 'start-career',
        conflictMessage: 'conflict',
        storedCommandMatches: (storedCommand) =>
          (storedCommand as { commandId: string }).commandId === command.commandId,
      }),
    ).resolves.toBe(receipt);
  });
});

describe('hoopLegacyStoredSeasonCommand', () => {
  test('returns the stored lookup and conflicts on a different request', async () => {
    const command = { commandId: 'cmd-1', expectedRevision: 1 };
    const stored = { kind: 'season-batch', command, receipt: {} } as unknown as Awaited<
      ReturnType<typeof hoopLegacyStoredSeasonCommand>
    >;
    const found = stored as NonNullable<typeof stored>;
    await expect(
      hoopLegacyStoredSeasonCommand({
        repository: { getSeasonCommand: () => Promise.resolve(found) },
        commandId: 'cmd-1',
        command,
      }),
    ).resolves.toBe(found);
    const attempt = hoopLegacyStoredSeasonCommand({
      repository: { getSeasonCommand: () => Promise.resolve(found) },
      commandId: 'cmd-1',
      command: { ...command, expectedRevision: 2 },
    });
    await expect(attempt).rejects.toThrow(
      'hoop legacy: command cmd-1 was reused with a different season request',
    );
  });
});

describe('hoopLegacyStoredOffseasonCommand', () => {
  test('conflicts on a different offseason request', async () => {
    const command = { commandId: 'cmd-1', expectedRevision: 1 };
    const stored = { kind: 'offseason', command, receipt: {} } as unknown as Awaited<
      ReturnType<typeof hoopLegacyStoredOffseasonCommand>
    >;
    const attempt = hoopLegacyStoredOffseasonCommand({
      repository: { getOffseasonCommand: () => Promise.resolve(stored) },
      commandId: 'cmd-1',
      command: { ...command, expectedRevision: 2 },
    });
    await expect(attempt).rejects.toThrow(
      'hoop legacy: command cmd-1 was reused with a different offseason request',
    );
  });
});
