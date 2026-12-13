// @vitest-environment node
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupEnvelope } from '../../src/adapters/backupCodec';
import { BudgetDatabase } from '../../src/adapters/db';
import { BackupService } from '../../src/application/backup';
import { RestoreService } from '../../src/application/restore';

const names: string[] = [];
let sequence = 0;
let restoreSequence = 0;

async function database(prefix: string) {
  const name = `${prefix}-${sequence += 1}`;
  names.push(name);
  return new BudgetDatabase(name);
}

async function sourceBackup(): Promise<BackupEnvelope> {
  const db = await database('restore-source');
  await db.accounts.add({ id: 'restored-account', bank: 'manual', bankAccountKey: 'manual-restored', name: 'Восстановленный счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
  await db.attachments.add({ id: 'attachment-1', statementImportId: 'import-1', fileName: 'sanitized.pdf', contentType: 'application/pdf', data: new Blob(['PDFDATA']) });
  const { blob } = await new BackupService(db, () => '2026-01-01T00:00:00Z').export('secret');
  const envelope = JSON.parse(await blob.text()) as BackupEnvelope;
  db.close();
  return envelope;
}

async function target() {
  const db = await database('restore-target');
  await db.accounts.add({ id: 'current-account', bank: 'manual', bankAccountKey: 'manual-current', name: 'Текущий счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
  const service = new RestoreService(db, () => `restore-${restoreSequence += 1}`);
  names.push(`restore-${restoreSequence}`);
  return { db, service };
}

afterEach(async () => {
  await Promise.all(names.splice(0).map((name) => Dexie.delete(name)));
});

describe('восстановление резервной копии', () => {
  it('показывает предпросмотр без изменения активной модели', async () => {
    const envelope = await sourceBackup();
    const { db, service } = await target();
    const preview = await service.preview(envelope, 'secret');
    expect(preview.recordCount).toBeGreaterThan(0);
    expect((await db.accounts.toArray()).map((account) => account.id)).toEqual(['current-account']);
    service.cancel(preview.id);
    db.close();
  });

  it('заменяет модель только после подтверждения', async () => {
    const envelope = await sourceBackup();
    const { db, service } = await target();
    const preview = await service.preview(envelope, 'secret');
    await service.confirm(preview.id);
    expect((await db.accounts.toArray()).map((account) => account.id)).toEqual(['restored-account']);
    expect(await db.attachments.count()).toBe(1);
    db.close();
  });

  it('не меняет модель при неверной парольной фразе и повреждённом файле', async () => {
    const envelope = await sourceBackup();
    const { db, service } = await target();
    await expect(service.preview(envelope, 'wrong')).rejects.toThrow('BACKUP_AUTH_FAILED');
    await expect(service.preview({ ...envelope, payload: 'invalid' }, 'secret')).rejects.toThrow('BACKUP_AUTH_FAILED');
    expect((await db.accounts.toArray()).map((account) => account.id)).toEqual(['current-account']);
    db.close();
  });

  it('отклоняет несовместимую схему без изменений', async () => {
    const envelope = await sourceBackup();
    const { db, service } = await target();
    await expect(service.preview({ ...envelope, containerVersion: '2.0.0' as '1.0.0' }, 'secret')).rejects.toThrow('BACKUP_SCHEMA_UNSUPPORTED');
    expect((await db.accounts.toArray()).map((account) => account.id)).toEqual(['current-account']);
    db.close();
  });

  it('откатывает замену при ошибке записи', async () => {
    const envelope = await sourceBackup();
    const { db, service } = await target();
    const preview = await service.preview(envelope, 'secret');
    db.close();
    await expect(service.confirm(preview.id)).rejects.toThrow();
    const reopened = new BudgetDatabase(db.name);
    await reopened.open();
    expect((await reopened.accounts.toArray()).map((account) => account.id)).toEqual(['current-account']);
    reopened.close();
  });
});
