import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import type { BankStatement } from '../../src/adapters/statementAnalyzer';
import { ImportCoordinator } from '../../src/application/importCoordinator';
import type { NormalizedOperation } from '../../src/domain/contracts';
import { operationFingerprint } from '../../src/domain/operationMatching';

const databases: BudgetDatabase[] = [];
let sequence = 0;

function operation(overrides: Partial<NormalizedOperation> = {}): NormalizedOperation {
  return {
    schemaVersion: '1.0.0',
    bank: 'rocket',
    accountNumber: 'sanitized-account',
    bookedDate: '2026-11-01',
    bookedTime: '12:00:00',
    timeZone: 'Europe/Moscow',
    amountKopecks: '-10000',
    description: 'TEST SHOP',
    bankOperationId: '12345678901',
    parserVersion: 'rocket-1',
    sourcePage: 1,
    ...overrides,
  };
}

function statement(operations = [operation()]): BankStatement {
  return {
    bank: 'rocket',
    accountNumber: 'sanitized-account',
    periodStart: '2026-11-01',
    periodEnd: '2026-11-30',
    operations,
    totals: {
      openingBalanceKopecks: '100000',
      closingBalanceKopecks: '100000',
      creditKopecks: '0',
      debitKopecks: '0',
    },
    checks: [{ code: 'structure', status: 'passed' }],
  };
}

function setup(analyzeStatement: BankStatement | (() => BankStatement)) {
  const db = new BudgetDatabase(`import-test-${sequence += 1}`);
  databases.push(db);
  let id = 0;
  const coordinator = new ImportCoordinator(
    new ModelRepository(db),
    async () => typeof analyzeStatement === 'function' ? analyzeStatement() : analyzeStatement,
    () => `id-${id += 1}`,
    () => '2026-12-13T00:00:00Z',
  );
  return { db, coordinator };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('ImportCoordinator', () => {
  it('предпросмотр и отмена не меняют модель', async () => {
    const { db, coordinator } = setup(statement());
    const preview = await coordinator.prepare(new Uint8Array([1, 2, 3]), 'sanitized.pdf');
    expect(preview.matches[0]?.kind).toBe('new');
    expect(await db.transactions.count()).toBe(0);
    coordinator.cancel(preview.id);
    await expect(coordinator.confirm(preview.id)).rejects.toThrow('IMPORT_PREVIEW_NOT_FOUND');
    expect(await db.statementImports.count()).toBe(0);
  });

  it('повторное подтверждение добавляет источник без дублирования операции', async () => {
    const { db, coordinator } = setup(statement());
    const first = await coordinator.prepare(new Uint8Array([1]), 'first.pdf');
    await coordinator.confirm(first.id);
    expect(await db.transactions.count()).toBe(1);
    expect(await db.transactionVersions.count()).toBe(1);

    const second = await coordinator.prepare(new Uint8Array([2]), 'second.pdf');
    expect(second.matches[0]?.kind).toBe('duplicate');
    await coordinator.confirm(second.id);
    expect(await db.transactions.count()).toBe(1);
    expect(await db.transactionVersions.count()).toBe(2);
    await expect(coordinator.confirm(second.id)).rejects.toThrow('IMPORT_PREVIEW_NOT_FOUND');
    expect(await db.transactionVersions.count()).toBe(2);
  });

  it('обогащает версию и сохраняет ручную классификацию', async () => {
    let current = statement();
    const { db, coordinator } = setup(() => current);
    const first = await coordinator.prepare(new Uint8Array([1]), 'first.pdf');
    await coordinator.confirm(first.id);
    const transaction = (await db.transactions.toArray())[0]!;
    await db.transactions.put({
      ...transaction,
      classification: { ...transaction.classification, categoryId: 'groceries', updatedBy: 'user' },
    });

    current = statement([operation({ description: 'TEST SHOP EXTENDED', merchant: 'TEST', mcc: '5812' })]);
    const second = await coordinator.prepare(new Uint8Array([2]), 'second.pdf');
    expect(second.matches[0]?.kind).toBe('enrichment');
    await coordinator.confirm(second.id);
    const updated = await db.transactions.get(transaction.id);
    expect(updated?.classification.categoryId).toBe('groceries');
    expect(updated?.classification.updatedBy).toBe('user');
    const version = await db.transactionVersions.get(updated!.currentVersionId);
    expect(version?.description).toBe('TEST SHOP EXTENDED');
    expect(version?.mcc).toBe('5812');
  });

  it('блокирует конфликт до выбора версии и хранит историю после выбора', async () => {
    let current = statement();
    const { db, coordinator } = setup(() => current);
    await coordinator.confirm((await coordinator.prepare(new Uint8Array([1]), 'first.pdf')).id);
    current = statement([operation({ amountKopecks: '-20000' })]);
    const preview = await coordinator.prepare(new Uint8Array([2]), 'changed.pdf');
    expect(preview.matches[0]?.kind).toBe('conflict');
    await expect(coordinator.confirm(preview.id)).rejects.toThrow('IMPORT_CONFLICTS_NOT_RESOLVED');
    expect(await db.transactionVersions.count()).toBe(1);

    await coordinator.confirm(preview.id, {
      resolutions: { [operationFingerprint(preview.matches[0]!.candidate)]: 'accept-candidate' },
    });
    expect(await db.transactionVersions.count()).toBe(2);
    const transaction = (await db.transactions.toArray())[0]!;
    expect((await db.transactionVersions.get(transaction.currentVersionId))?.amountKopecks).toBe('-20000');
  });

  it('требует принятия расхождений итогов', async () => {
    const { coordinator } = setup({ ...statement(), checks: [{ code: 'totals', status: 'failed' }] });
    const preview = await coordinator.prepare(new Uint8Array([1]), 'warning.pdf');
    await expect(coordinator.confirm(preview.id)).rejects.toThrow('IMPORT_WARNINGS_NOT_ACCEPTED');
    await expect(coordinator.confirm(preview.id, { acceptWarnings: true })).resolves.toBeDefined();
  });

  it('откатывает импорт целиком при ошибке записи', async () => {
    const { db, coordinator } = setup(statement());
    const preview = await coordinator.prepare(new Uint8Array([1]), 'atomic.pdf');
    db.transactionVersions.add = (() => Promise.reject(new Error('WRITE_FAILED'))) as unknown as typeof db.transactionVersions.add;
    await expect(coordinator.confirm(preview.id)).rejects.toThrow('WRITE_FAILED');
    expect(await db.accounts.count()).toBe(0);
    expect(await db.statementImports.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.balanceSnapshots.count()).toBe(0);
  });
});
