import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { DataQualityService } from '../../src/application/dataQuality';
import type { Transaction, TransactionVersion } from '../../src/domain/models';

const databases: BudgetDatabase[] = [];
let sequence = 0;

function setup() {
  const db = new BudgetDatabase(`quality-test-${sequence += 1}`);
  databases.push(db);
  return { db, service: new DataQualityService(new ModelRepository(db), () => crypto.randomUUID()) };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('оценка полноты данных', () => {
  it('показывает незаполненные счета и недостаток истории', async () => {
    const { service } = setup();
    expect((await service.issues('2026-12-13')).map((issue) => issue.code)).toEqual(expect.arrayContaining(['ACCOUNTS_INCOMPLETE', 'INSUFFICIENT_HISTORY']));
  });

  it('находит неподтверждённые условия кредита', async () => {
    const { db, service } = setup();
    await db.accounts.add({ id: 'credit', bank: 'manual', bankAccountKey: 'credit', name: 'Кредитная карта', kind: 'credit', currency: 'RUB', confirmed: true, createdAt: '2026-12-13', updatedAt: '2026-12-13' });
    expect((await service.issues('2026-12-13')).map((issue) => issue.code)).toContain('CREDIT_TERMS_INCOMPLETE');
  });

  it('раскрывает среднемесячный расход и исключения', async () => {
    const { db, service } = setup();
    for (const [index, month] of ['2026-09', '2026-10', '2026-11'].entries()) {
      const end = ['2026-09-30', '2026-10-31', '2026-11-30'][index]!;
      await db.statementImports.add({ id: `import-${month}`, fileName: 'sanitized.pdf', fileSha256: `hash-${month}`, bank: 'rocket', accountNumber: 'account', periodStart: `${month}-01`, periodEnd: end, importedAt: '2026-12-13', parserVersion: 'test', status: 'confirmed', checks: [] });
    }
    let id = 0;
    async function expense(amount: string, month: string, oneOff = false, flow: 'expense' | 'transfer' = 'expense') {
      id += 1;
      const transaction: Transaction = { id: `transaction-${id}`, accountId: 'account', currentVersionId: `version-${id}`, classification: { categoryId: 'other', flow, regularity: 'recurring', essential: false, oneOff, updatedBy: 'rule' } };
      const version: TransactionVersion = { id: transaction.currentVersionId, transactionId: transaction.id, accountId: 'account', statementImportId: `import-${month}`, bookedDate: `${month}-15`, bookedTime: '12:00:00', timeZone: 'Europe/Moscow', amountKopecks: amount, description: 'Test', fingerprint: `f-${id}`, parserVersion: 'test', sourcePage: 1 };
      await db.transactions.add(transaction);
      await db.transactionVersions.add(version);
    }
    await expense('-60000', '2026-09');
    await expense('-120000', '2026-10');
    await expense('-60000', '2026-11');
    await expense('-99999', '2026-11', true);
    await expense('-50000', '2026-11', false, 'transfer');

    const basis = await service.expenseBasis();
    expect(basis.averageKopecks).toBe('80000');
    expect(basis.includedTransactionIds).toHaveLength(3);
    expect(basis.excluded).toHaveLength(2);
    expect(basis.source).toBe('statement');
  });

  it('использует ручную оценку при нехватке истории', async () => {
    const { service } = setup();
    await service.saveManualExpenseEstimate('75000', 'Подтверждённая пользователем оценка');
    const basis = await service.expenseBasis();
    expect(basis.averageKopecks).toBe('75000');
    expect(basis.source).toBe('manual');
    expect(basis.rationale).toContain('оценка');
  });
});
