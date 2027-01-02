import { describe, expect, test } from 'bun:test';
import { achievementUnlockSchema, playerProfileSchema, profileGameSchema } from '@hoop-rush/data-contracts';
import type { ProfileRecordOperation } from './profile.ts';

const PROFILE_ID = '00000000-0000-4000-8000-000000000001';
const BINDING_ID = 'challenge:batch-test';
const DB_NAME = 'hoop-rush-profile-batch-test';

describe('profile record sequence', () => {
  test('preserves per-operation unlock order and stays idempotent on replay', async () => {
    const fake = await import('fake-indexeddb');
    (globalThis as { indexedDB?: unknown }).indexedDB = fake.indexedDB;
    (globalThis as { IDBKeyRange?: unknown }).IDBKeyRange = fake.IDBKeyRange;
    const { HoopRushDatabase } = await import('./dexie.ts');
    const { DexieProfileRepository } = await import('./profile.ts');
    const db = new HoopRushDatabase(DB_NAME);
    try {
      const profiles = new DexieProfileRepository(db);
      await profiles.initialize(PROFILE_ID);
      await profiles.bind(BINDING_ID);

      const firstGame: ProfileRecordOperation = {
        kind: 'game',
        gameId: '1',
        facts: { won: true, multiplayer: false, players: [{ points: 4, assists: 8, steals: 0, blocks: 0 }] },
      };
      const individual = achievementUnlockSchema.parse({ id: 'the-shot', evidence: 'first game' });
      const secondGame: ProfileRecordOperation = {
        kind: 'game',
        gameId: '2',
        facts: { won: true, multiplayer: false, players: [{ points: 20, assists: 0, steals: 0, blocks: 3 }] },
      };
      const operations: ProfileRecordOperation[] = [
        firstGame,
        { kind: 'achievements', eventId: 'individual:1', candidates: [individual] },
        secondGame,
      ];

      await profiles.recordSequence(BINDING_ID, operations);
      const afterFirst = await profiles.loadBound(BINDING_ID);
      expect(afterFirst).not.toBeNull();
      expect(playerProfileSchema.parse(afterFirst).achievements).toEqual(['welcome', 'silent-carry', 'the-shot', 'no-easy-buckets']);
      expect(playerProfileSchema.parse(afterFirst).games).toBe(2);

      const receiptsBefore = (await db.profileGames.toArray()).map((row) => profileGameSchema.parse(row));
      await profiles.recordSequence(BINDING_ID, operations);
      const receiptsAfter = (await db.profileGames.toArray()).map((row) => profileGameSchema.parse(row));
      expect(receiptsAfter).toEqual(receiptsBefore);
      expect(await profiles.loadBound(BINDING_ID)).toEqual(afterFirst);
    } finally {
      db.close();
      await db.delete();
    }
  });
});
