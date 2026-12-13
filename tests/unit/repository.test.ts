import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import type { Account, StatementImport, Transaction, TransactionVersion } from '../../src/domain/models';

const openDatabases: BudgetDatabase[] = [];
let sequence = 0;

function repository() {
  const db = new BudgetDatabase(`repository-test-${sequence += 1}`);
  openDatabases.push(db);
  return new ModelRepository(db);
}

function account(id = 'account-1'): Account {
  return {
    id,
    bank: 'manual',
    bankAccountKey: `manual-${id}`,
    name: 'Тестовый счёт',
    kind: 'debit',
    currency: 'RUB',
    confirmed: true,
    createdAt: '2026-12-13T00:00:00Z',
    updatedAt: '2026-12-13T00:00:00Z',
  };
}

function statementImport(): StatementImport {
  return {
    id: 'import-1',
    fileName: 'sanitized.pdf',
    fileSha256: 'abc123',
    bank: 'sber',
    accountNumber: 'sanitized-account',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    importedAt: '2026-12-13T00:00:00Z',
    parserVersion: 'sber-1',
    status: 'confirmed',
    checks: [{ code: 'totals', status: 'passed' }],
  };
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('ModelRepository', () => {
  it('выполняет CRUD и хранит деньги строками', async () => {
    const repo = repository();
    await repo.addAccount(account());
    expect(await repo.listAccounts()).toHaveLength(1);

    await repo.addBalanceSnapshot({
      id: 'balance-1',
      accountId: 'account-1',
      amountKopecks: '900719925474099301',
      asOfDate: '2026-12-13',
      source: 'manual',
      createdAt: '2026-12-13T00:00:00Z',
    });
    const snapshot = await repo.db.balanceSnapshots.get('balance-1');
    expect(snapshot?.amountKopecks).toBe('900719925474099301');
    expect((await repo.db.backupState.get('current'))?.currentRevision).toBe(2);
  });

  it('сохраняет операцию и версию одной транзакцией', async () => {
    const repo = repository();
    await repo.addAccount(account());
    await repo.db.statementImports.add(statementImport());
    const transaction: Transaction = {
      id: 'transaction-1',
      accountId: 'account-1',
      currentVersionId: '',
      classification: { categoryId: 'other', flow: 'expense', regularity: 'once', essential: false, oneOff: true, updatedBy: 'rule' },
    };
    const version: TransactionVersion = {
      id: 'version-1',
      transactionId: transaction.id,
      accountId: transaction.accountId,
      statementImportId: 'import-1',
      bookedDate: '2026-11-15',
      bookedTime: '12:00:00',
      timeZone: 'Europe/Moscow',
      amountKopecks: '-10050',
      description: 'Обезличенная операция',
      fingerprint: 'fingerprint-1',
      parserVersion: 'sber-1',
      sourcePage: 1,
    };
    await repo.putTransactionWithVersion(transaction, version);

    expect((await repo.db.transactions.get(transaction.id))?.currentVersionId).toBe(version.id);
    expect((await repo.db.transactionVersions.get(version.id))?.description).toBe('Обезличенная операция');
  });

  it('откатывает всю транзакцию при ошибке', async () => {
    const repo = repository();
    await expect(repo.exclusive(async () => {
      await repo.db.accounts.add(account());
      throw new Error('EXPECTED_ROLLBACK');
    })).rejects.toThrow('EXPECTED_ROLLBACK');
    expect(await repo.listAccounts()).toEqual([]);
  });
});

describe('миграции Dexie', () => {
  it('сохраняет прежнюю схему и данные после неуспешного upgrade', async () => {
    const name = `migration-test-${Date.now()}`;
    const first = new Dexie(name);
    first.version(1).stores({ records: 'id' });
    await first.table('records').put({ id: 'record-1', value: 'preserved' });
    first.close();

    const failing = new Dexie(name);
    failing.version(1).stores({ records: 'id' });
    failing.version(2).stores({ records: 'id, newIndex' }).upgrade(() => {
      throw new Error('MIGRATION_FAILED');
    });
    await expect(failing.open()).rejects.toThrow('MIGRATION_FAILED');
    failing.close();

    const restored = new Dexie(name);
    restored.version(1).stores({ records: 'id' });
    await restored.open();
    expect(await restored.table('records').get('record-1')).toEqual({ id: 'record-1', value: 'preserved' });
    restored.close();
    await Dexie.delete(name);
  });
});
