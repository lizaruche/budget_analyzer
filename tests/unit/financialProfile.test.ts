import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { FinancialProfileService } from '../../src/application/financialProfile';
import { ImportCoordinator } from '../../src/application/importCoordinator';
import type { BankStatement } from '../../src/adapters/statementAnalyzer';

const databases: BudgetDatabase[] = [];
let sequence = 0;

function setup() {
  const db = new BudgetDatabase(`profile-test-${sequence += 1}`);
  databases.push(db);
  let id = 0;
  const ids = () => `id-${id += 1}`;
  const repository = new ModelRepository(db);
  return { db, repository, ids, service: new FinancialProfileService(repository, ids, () => '2026-12-13T00:00:00Z') };
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('FinancialProfileService', () => {
  it('добавляет ручной счёт и хранит историю остатков', async () => {
    const { service } = setup();
    const account = await service.addManualAccount({ name: 'Наличные', kind: 'cash', amountKopecks: '100000', asOfDate: '2026-11-01', timeZone: 'Asia/Yekaterinburg' });
    await service.addBalanceSnapshot(account.id, '150000', '2026-12-01');
    await service.addBalanceSnapshot(account.id, '120000', '2026-11-15');

    const view = (await service.accountsWithBalances('2026-12-13'))[0]!;
    expect(view.latest?.amountKopecks).toBe('150000');
    expect(view.latest?.source).toBe('manual');
    expect(view.historyCount).toBe(3);
    expect(view.stale).toBe(false);
  });

  it('помечает устаревший и отсутствующий остаток', async () => {
    const { service } = setup();
    const account = await service.addManualAccount({ name: 'Наличные', kind: 'cash', amountKopecks: '100000', asOfDate: '2026-09-01', timeZone: 'Asia/Yekaterinburg' });
    expect((await service.accountsWithBalances('2026-12-13'))[0]?.stale).toBe(true);
    expect((await service.accountsWithBalances('2026-09-30'))[0]?.stale).toBe(false);
    expect(account.bank).toBe('manual');
  });

  it('объединяет выписки одного счёта и сохраняет снимки по периодам', async () => {
    const { db, repository, ids } = setup();
    const statement: BankStatement = {
      bank: 'sber',
      accountNumber: 'sanitized-account',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      operations: [],
      totals: { openingBalanceKopecks: '0', closingBalanceKopecks: '100000', creditKopecks: '0', debitKopecks: '0' },
      checks: [{ code: 'totals', status: 'passed' }],
    };
    const coordinator = new ImportCoordinator(repository, async () => statement, ids, () => '2026-12-13T00:00:00Z');
    await coordinator.confirm((await coordinator.prepare(new Uint8Array([1]), 'november.pdf')).id);
    await coordinator.confirm((await coordinator.prepare(new Uint8Array([2]), 'december.pdf')).id);

    expect(await db.accounts.count()).toBe(1);
    expect(await db.balanceSnapshots.count()).toBe(2);
    expect(await db.statementImports.count()).toBe(2);
  });
});
