import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange as FakeIDBKeyRange } from 'fake-indexeddb';
import { HoopRushDatabase } from '../repositories/dexie.ts';
export class TestDatabase extends HoopRushDatabase {}
let previousFactory: IDBFactory | null = null;
let previousKeyRange: typeof FakeIDBKeyRange | null = null;
export function resetIndexedDb(): void {
  if (previousFactory === null) {
    previousFactory = globalThis.indexedDB;
  }
  if (previousKeyRange === null) {
    previousKeyRange = Dexie.dependencies.IDBKeyRange as typeof FakeIDBKeyRange;
  }
  const factory = new IDBFactory();
  globalThis.indexedDB = factory;
  Dexie.dependencies.indexedDB = factory;
  globalThis.IDBKeyRange = FakeIDBKeyRange;
  Dexie.dependencies.IDBKeyRange = FakeIDBKeyRange;
}
export function restoreIndexedDb(): void {
  if (previousFactory !== null) {
    globalThis.indexedDB = previousFactory;
    Dexie.dependencies.indexedDB = previousFactory;
    previousFactory = null;
  }
  if (previousKeyRange !== null) {
    globalThis.IDBKeyRange = previousKeyRange;
    Dexie.dependencies.IDBKeyRange = previousKeyRange;
    previousKeyRange = null;
  }
}
let databaseNameCounter = 0;
export function testDatabaseName(filePrefix: string): string {
  databaseNameCounter += 1;
  return `test-${filePrefix}-${String(databaseNameCounter)}`;
}

export interface TestDatabasePair {
  name: string;
  first: HoopRushDatabase;
  second: HoopRushDatabase;
}

export function openTestDatabasePair(filePrefix: string): TestDatabasePair {
  const name = testDatabaseName(filePrefix);
  return { name, first: new TestDatabase(name), second: new TestDatabase(name) };
}
