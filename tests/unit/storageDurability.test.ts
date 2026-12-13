import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { requestPersistentStorage, storageStatus } from '../../src/adapters/storageDurability';

const databases: BudgetDatabase[] = [];
let sequence = 0;
const originalStorage = navigator.storage;

function database() {
  const db = new BudgetDatabase(`storage-test-${sequence += 1}`);
  databases.push(db);
  return db;
}

function mockStorage(value?: StorageManager) {
  Object.defineProperty(navigator, 'storage', { value, configurable: true });
}

afterEach(async () => {
  mockStorage(originalStorage);
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('persistent storage', () => {
  it('предупреждает об отказе и сохраняет статус', async () => {
    mockStorage({ persisted: async () => false, persist: async () => false } as StorageManager);
    const db = database();
    expect(await storageStatus(db)).toBe('denied');
    expect(await requestPersistentStorage(db)).toBe('denied');
    expect((await db.backupState.get('current'))?.persistentStorage).toBe('denied');
  });

  it('показывает предоставленное постоянное хранилище', async () => {
    mockStorage({ persisted: async () => false, persist: async () => true } as StorageManager);
    const db = database();
    expect(await requestPersistentStorage(db)).toBe('granted');
    expect((await db.backupState.get('current'))?.persistentStorage).toBe('granted');
  });

  it('обрабатывает отсутствие API', async () => {
    mockStorage(undefined);
    expect(await storageStatus(database())).toBe('unsupported');
  });
});
