import type { BudgetDatabase } from './db';

export type StorageDurabilityStatus = 'granted' | 'denied' | 'unsupported';

export async function storageStatus(db: BudgetDatabase): Promise<StorageDurabilityStatus> {
  if (!navigator.storage?.persisted) return 'unsupported';
  return await navigator.storage.persisted() ? 'granted' : 'denied';
}

export async function requestPersistentStorage(db: BudgetDatabase): Promise<StorageDurabilityStatus> {
  const status = navigator.storage?.persist ? (await navigator.storage.persist() ? 'granted' : 'denied') : 'unsupported';
  const current = await db.backupState.get('current');
  await db.backupState.put({
    id: 'current',
    lastExportAt: current?.lastExportAt,
    lastExportedRevision: current?.lastExportedRevision ?? 0,
    currentRevision: current?.currentRevision ?? 0,
    persistentStorage: status === 'granted' ? 'granted' : 'denied',
  });
  return status;
}
