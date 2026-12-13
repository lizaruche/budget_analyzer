import type { BudgetDatabase } from '../adapters/db';
import { checksumTables, encryptBackup, type BackupPayload } from '../adapters/backupCodec';

function base64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) binary += String.fromCharCode(bytes[index]!);
  return btoa(binary);
}

async function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('BACKUP_ATTACHMENT_READ_FAILED'));
    reader.readAsArrayBuffer(blob);
  });
}

export class BackupService {
  constructor(private readonly db: BudgetDatabase, private readonly now: () => string = () => new Date().toISOString()) {}

  async status(): Promise<{ lastExportAt?: string; outdated: boolean; currentRevision: number }> {
    const state = await this.db.backupState.get('current');
    return {
      lastExportAt: state?.lastExportAt,
      outdated: (state?.currentRevision ?? 0) > (state?.lastExportedRevision ?? 0),
      currentRevision: state?.currentRevision ?? 0,
    };
  }

  async deleteAttachment(id: string): Promise<void> {
    await this.db.attachments.delete(id);
    const current = await this.db.backupState.get('current');
    await this.db.backupState.put({
      id: 'current',
      lastExportAt: current?.lastExportAt,
      lastExportedRevision: current?.lastExportedRevision ?? 0,
      currentRevision: (current?.currentRevision ?? 0) + 1,
      persistentStorage: current?.persistentStorage ?? 'unknown',
    });
  }

  async deleteAllLocalData(): Promise<void> {
    await this.db.transaction('rw', this.db.tables, async () => {
      await Promise.all(this.db.tables.map((table) => table.clear()));
    });
  }

  async export(passphrase: string): Promise<{ blob: Blob; fileName: string }> {
    if (!passphrase) throw new Error('BACKUP_PASSPHRASE_REQUIRED');
    const tables: Record<string, unknown[]> = {};
    for (const table of this.db.tables) {
      const records = await table.toArray();
      tables[table.name] = await Promise.all(records.map(async (record) => {
        if (table.name === 'attachments' && record && typeof record === 'object' && 'data' in record) {
          const attachment = record as { data: Blob };
          return { ...record, data: base64(await blobBytes(attachment.data)) };
        }
        return record;
      }));
    }
    const payload: BackupPayload = {
      schemaVersion: '1.0.0',
      createdAt: this.now(),
      checksums: await checksumTables(tables),
      tables,
    };
    const envelope = await encryptBackup(payload, passphrase);
    const current = await this.db.backupState.get('current');
    await this.db.backupState.put({
      id: 'current',
      lastExportAt: payload.createdAt,
      lastExportedRevision: current?.currentRevision ?? 0,
      currentRevision: current?.currentRevision ?? 0,
      persistentStorage: current?.persistentStorage ?? 'unknown',
    });
    const date = payload.createdAt.slice(0, 10);
    return {
      blob: new Blob([JSON.stringify(envelope)], { type: 'application/vnd.budget-analyzer.backup+json' }),
      fileName: `budget-backup-${date}.budget.json`,
    };
  }
}
