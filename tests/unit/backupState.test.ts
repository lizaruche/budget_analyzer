// @vitest-environment node
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { BackupService } from '../../src/application/backup';
import type { Transaction, TransactionVersion } from '../../src/domain/models';

const names: string[] = [];
let sequence = 0;

function database() {
  const name = `backup-state-${sequence += 1}`;
  names.push(name);
  return new BudgetDatabase(name);
}

afterEach(async () => {
  await Promise.all(names.splice(0).map((name) => Dexie.delete(name)));
});

describe('состояние резервной копии и удаление', () => {
  it('показывает изменения после последнего экспорта', async () => {
    const db = database();
    const repository = new ModelRepository(db);
    const service = new BackupService(db, () => '2026-01-01T00:00:00Z');
    expect((await service.status()).outdated).toBe(false);
    await repository.incrementRevision();
    expect((await service.status()).outdated).toBe(true);
    await service.export('secret');
    expect((await service.status()).outdated).toBe(false);
    expect((await service.status()).lastExportAt).toBe('2026-01-01T00:00:00Z');
    db.close();
  });

  it('удаляет PDF без удаления операции', async () => {
    const db = database();
    const service = new BackupService(db);
    const transaction: Transaction = { id: 'transaction-1', accountId: 'account-1', currentVersionId: 'version-1', classification: { categoryId: 'other', flow: 'expense', regularity: 'once', essential: false, oneOff: false, updatedBy: 'rule' } };
    const version: TransactionVersion = { id: 'version-1', transactionId: transaction.id, accountId: transaction.accountId, statementImportId: 'import-1', bookedDate: '2026-01-01', bookedTime: '12:00:00', timeZone: 'Europe/Moscow', amountKopecks: '-10000', description: 'Test', fingerprint: 'f-1', parserVersion: 'test', sourcePage: 1 };
    await db.transactions.add(transaction);
    await db.transactionVersions.add(version);
    await db.attachments.add({ id: 'attachment-1', statementImportId: 'import-1', fileName: 'sanitized.pdf', contentType: 'application/pdf', data: new Blob(['PDF']) });
    await service.deleteAttachment('attachment-1');
    expect(await db.attachments.count()).toBe(0);
    expect(await db.transactions.count()).toBe(1);
    expect((await service.status()).outdated).toBe(true);
    db.close();
  });

  it('удаляет все локальные данные', async () => {
    const db = database();
    await db.accounts.add({ id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
    await new BackupService(db).deleteAllLocalData();
    expect(await db.accounts.count()).toBe(0);
    db.close();
  });
});
