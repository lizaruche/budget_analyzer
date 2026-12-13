// @vitest-environment node
import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptBackup, verifyBackupPayload, type BackupEnvelope, type BackupPayload } from '../../src/adapters/backupCodec';

import { BudgetDatabase } from '../../src/adapters/db';
import { BackupService } from '../../src/application/backup';

const databases: BudgetDatabase[] = [];
let sequence = 0;

async function exported() {
  const db = new BudgetDatabase(`backup-test-${sequence += 1}`);
  databases.push(db);
  await db.accounts.add({ id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Обезличенный счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
  await db.attachments.add({ id: 'attachment-1', statementImportId: 'import-1', fileName: 'sanitized.pdf', contentType: 'application/pdf', data: new Blob(['PDFDATA'], { type: 'application/pdf' }) });
  const { blob, fileName } = await new BackupService(db, () => '2026-01-01T00:00:00Z').export('correct horse');
  const envelope = JSON.parse(await blob.text()) as BackupEnvelope;
  return { db, envelope, fileName };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('зашифрованная резервная копия', () => {
  it('выполняет round-trip с вложением и контрольными суммами', async () => {
    const { db, envelope, fileName } = await exported();
    const payload = await decryptBackup(envelope, 'correct horse');
    expect(fileName).toBe('budget-backup-2026-01-01.budget.json');
    expect(payload.schemaVersion).toBe('1.0.0');
    expect(payload.tables.accounts?.[0]).toMatchObject({ id: 'account-1' });
    expect(payload.tables.attachments?.[0]).toMatchObject({ data: 'UERGREFUQQ==' });
    await expect(verifyBackupPayload(payload)).resolves.toBeUndefined();
    expect((await db.backupState.get('current'))?.lastExportAt).toBe('2026-01-01T00:00:00Z');
  });

  it('отклоняет неверную парольную фразу и повреждённый ciphertext', async () => {
    const { envelope } = await exported();
    await expect(decryptBackup(envelope, 'wrong')).rejects.toThrow('BACKUP_AUTH_FAILED');
    await expect(decryptBackup({ ...envelope, payload: `${envelope.payload.slice(0, -2)}AA` }, 'correct horse')).rejects.toThrow('BACKUP_AUTH_FAILED');
  });

  it('обнаруживает расхождение контрольной суммы', async () => {
    const { envelope } = await exported();
    const payload = await decryptBackup(envelope, 'correct horse');
    const changed: BackupPayload = { ...payload, tables: { ...payload.tables, accounts: [{ id: 'changed' }] } };
    await expect(verifyBackupPayload(changed)).rejects.toThrow('BACKUP_CHECKSUM_MISMATCH');
  });

  it('не экспортирует без парольной фразы', async () => {
    const { db } = await exported();
    await expect(new BackupService(db).export('')).rejects.toThrow('BACKUP_PASSPHRASE_REQUIRED');
  });
});


