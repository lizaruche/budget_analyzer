import Dexie from 'dexie';
import { decryptBackup, type BackupEnvelope, type BackupPayload } from '../adapters/backupCodec';
import { BudgetDatabase } from '../adapters/db';

export interface RestorePreview {
  id: string;
  createdAt: string;
  recordCount: number;
  tableCounts: Record<string, number>;
}

interface PendingRestore extends RestorePreview {
  payload: BackupPayload;
  databaseName: string;
}

function bytes(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export class RestoreService {
  private readonly pending = new Map<string, PendingRestore>();

  constructor(private readonly activeDb: BudgetDatabase, private readonly ids: () => string = crypto.randomUUID.bind(crypto)) {}

  async preview(envelope: BackupEnvelope, passphrase: string): Promise<RestorePreview> {
    const payload = await decryptBackup(envelope, passphrase);
    const id = this.ids();
    const databaseName = `restore-${id}`;
    const temporary = new BudgetDatabase(databaseName);
    try {
      await temporary.open();
      await temporary.transaction('rw', temporary.tables, async () => {
        for (const [tableName, records] of Object.entries(payload.tables)) {
          const table = temporary.table(tableName);
          if (!table) throw new Error('BACKUP_SCHEMA_UNSUPPORTED');
          const restored = records.map((record) => {
            if (tableName === 'attachments' && record && typeof record === 'object' && 'data' in record) {
              return { ...record, data: new Blob([bytes(String((record as { data: string }).data)) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }) };
            }
            return record;
          });
          await table.bulkAdd(restored);
        }
      });
    } catch (error) {
      temporary.close();
      await Dexie.delete(databaseName);
      throw error;
    }
    const preview: PendingRestore = {
      id,
      createdAt: payload.createdAt,
      recordCount: Object.values(payload.tables).reduce((sum, records) => sum + records.length, 0),
      tableCounts: Object.fromEntries(Object.entries(payload.tables).map(([name, records]) => [name, records.length])),
      payload,
      databaseName,
    };
    this.pending.set(id, preview);
    temporary.close();
    return preview;
  }

  cancel(previewId: string): void {
    const preview = this.pending.get(previewId);
    if (!preview) return;
    this.pending.delete(previewId);
    void Dexie.delete(preview.databaseName);
  }

  async confirm(previewId: string): Promise<void> {
    const preview = this.pending.get(previewId);
    if (!preview) throw new Error('RESTORE_PREVIEW_NOT_FOUND');
    const temporary = new BudgetDatabase(preview.databaseName);
    await temporary.open();
    try {
      const restoredTables = new Map<string, unknown[]>();
      for (const table of this.activeDb.tables) restoredTables.set(table.name, await temporary.table(table.name).toArray());
      await this.activeDb.transaction('rw', this.activeDb.tables, async () => {
        await Promise.all(this.activeDb.tables.map((table) => table.clear()));
        for (const table of this.activeDb.tables) {
          const records = restoredTables.get(table.name) ?? [];
          if (records.length) await table.bulkAdd(records);
        }
      });
    } finally {
      temporary.close();
    }
    this.pending.delete(previewId);
    await Dexie.delete(preview.databaseName);
  }
}
