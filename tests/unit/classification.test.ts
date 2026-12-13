import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { ClassificationService } from '../../src/application/classification';
import type { Account, Transaction, TransactionVersion } from '../../src/domain/models';
import { cashFlowTotals } from '../../src/domain/transfers';

const databases: BudgetDatabase[] = [];
let sequence = 0;

function setup() {
  const db = new BudgetDatabase(`classification-test-${sequence += 1}`);
  databases.push(db);
  let id = 0;
  const service = new ClassificationService(new ModelRepository(db), () => `link-${id += 1}`);
  return { db, service };
}

async function addTransaction(db: BudgetDatabase, id: string, accountId: string, amountKopecks: string, description = 'Перевод СБП', date = '2026-11-01') {
  const transaction: Transaction = {
    id,
    accountId,
    currentVersionId: `version-${id}`,
    classification: { categoryId: 'other', flow: amountKopecks.startsWith('-') ? 'expense' : 'income', regularity: 'once', essential: false, oneOff: true, updatedBy: 'rule' },
  };
  const version: TransactionVersion = {
    id: transaction.currentVersionId,
    transactionId: id,
    accountId,
    statementImportId: 'import-1',
    bookedDate: date,
    bookedTime: '12:00:00',
    timeZone: 'Europe/Moscow',
    amountKopecks,
    description,
    fingerprint: `fingerprint-${id}`,
    parserVersion: 'test-1',
    sourcePage: 1,
  };
  await db.transactions.add(transaction);
  await db.transactionVersions.add(version);
  return { transaction, version };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('классификация и собственные переводы', () => {
  it('подтверждает однозначную пару и исключает её из доходов/расходов', async () => {
    const { db, service } = setup();
    const outgoing = await addTransaction(db, 'out', 'account-1', '-10000');
    const incoming = await addTransaction(db, 'in', 'account-2', '10000');
    const links = await service.detectTransfers();
    expect(links[0]?.status).toBe('confirmed');
    expect(cashFlowTotals([outgoing, incoming].map((row) => ({ ...row, transaction: { ...row.transaction, classification: { ...row.transaction.classification, flow: 'transfer' as const } } })))).toEqual({ incomeKopecks: '0', expenseKopecks: '0' });
  });

  it('не подтверждает неоднозначную пару без пользователя', async () => {
    const { db, service } = setup();
    await addTransaction(db, 'out', 'account-1', '-10000');
    await addTransaction(db, 'in-1', 'account-2', '10000');
    await addTransaction(db, 'in-2', 'account-3', '10000');
    const links = await service.detectTransfers();
    expect(links.every((link) => link.status === 'suggested')).toBe(true);
    await service.confirmTransferLink(links[0]!.id);
    expect((await db.transferLinks.get(links[0]!.id))?.status).toBe('confirmed');
  });

  it('показывает односторонний перевод отдельно и не считает его расходом', async () => {
    const { db, service } = setup();
    const row = await addTransaction(db, 'out', 'account-1', '-10000');
    await service.detectTransfers();
    const updated = await db.transactions.get(row.transaction.id);
    expect(updated?.classification.flow).toBe('transfer');
    expect(await service.unmatchedTransfers()).toHaveLength(1);
    expect(cashFlowTotals([{ transaction: updated!, version: row.version }])).toEqual({ incomeKopecks: '0', expenseKopecks: '0' });
  });

  it('сохраняет ручную категорию при повторном анализе', async () => {
    const { db, service } = setup();
    const row = await addTransaction(db, 'out', 'account-1', '-10000', 'Покупка');
    await service.updateClassification(row.transaction.id, { ...row.transaction.classification, categoryId: 'groceries' });
    await service.detectTransfers();
    expect((await db.transactions.get(row.transaction.id))?.classification.categoryId).toBe('groceries');
    expect((await db.transactions.get(row.transaction.id))?.classification.updatedBy).toBe('user');
  });
});
