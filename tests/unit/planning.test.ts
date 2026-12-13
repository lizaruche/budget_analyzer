import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { PlanningService } from '../../src/application/planning';
import type { Account } from '../../src/domain/models';

const databases: BudgetDatabase[] = [];
let sequence = 0;

function setup() {
  const db = new BudgetDatabase(`planning-test-${sequence += 1}`);
  databases.push(db);
  let id = 0;
  return { db, service: new PlanningService(new ModelRepository(db), () => `id-${id += 1}`, () => '2026-12-13T00:00:00Z') };
}

async function account(db: BudgetDatabase, kind: Account['kind'] = 'debit'): Promise<Account> {
  const value: Account = { id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Счёт', kind, currency: 'RUB', confirmed: true, createdAt: '2026-12-13', updatedAt: '2026-12-13' };
  await db.accounts.put(value);
  await db.balanceSnapshots.put({ id: 'balance-1', accountId: value.id, amountKopecks: '50000000', asOfDate: '2026-12-13', source: 'manual', createdAt: '2026-12-13' });
  return value;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('планирование обязательств', () => {
  it('резервирует ежегодный страховой взнос и учитывает возврат только через семь лет', async () => {
    const { service } = setup();
    await account(service.db);
    await service.saveObligation({ accountId: 'account-1', name: 'Страховой взнос', direction: 'payment', amountKopecks: '30000000', schedule: { frequency: 'yearly', startDate: '2026-01-15', endDate: '2032-01-15' }, certainty: 'confirmed' });
    await service.saveObligation({ accountId: 'account-1', name: 'Возврат страховки', direction: 'income', amountKopecks: '30000000', schedule: { frequency: 'once', startDate: '2033-01-15' }, certainty: 'confirmed' });

    const current = await service.scheduledObligations('2026-01-01', '2026-12-31');
    expect(current.map((item) => item.obligation.name)).toEqual(['Страховой взнос']);
    const later = await service.scheduledObligations('2033-01-01', '2033-12-31');
    expect(later.map((item) => item.obligation.name)).toEqual(['Возврат страховки']);
    expect(later.some((item) => item.obligation.name === 'Страховой взнос')).toBe(false);
  });

  it('учитывает неснижаемый остаток и не смешивает кредитный лимит с собственными средствами', async () => {
    const { service } = setup();
    await account(service.db);
    await service.saveReserveRule({ accountId: 'account-1', name: 'Условия обслуживания', kind: 'minimum-balance', amountKopecks: '10000000', allowUse: false });
    await service.saveReserveRule({ accountId: 'account-1', name: 'Резерв', kind: 'reserve', amountKopecks: '5000000', allowUse: false });
    expect((await service.accountTerms('account-1')).ownFundsKopecks).toBe('35000000');

    await account(service.db, 'credit');
    await service.saveCreditTerms({ accountId: 'account-1', limitKopecks: '20000000', debtKopecks: '5000000', gracePeriodEnd: '2027-01-01', minimumPaymentKopecks: '500000', feeKopecks: '0', confirmedAt: '2026-12-13' });
    const terms = await service.accountTerms('account-1');
    expect(terms.ownFundsKopecks).toBe('0');
    expect(terms.creditAvailableKopecks).toBe('15000000');
  });

  it('не создаёт платежи после окончания обязательства', async () => {
    const { service } = setup();
    await account(service.db);
    await service.saveObligation({ accountId: 'account-1', name: 'Подписка', direction: 'payment', amountKopecks: '100000', schedule: { frequency: 'monthly', startDate: '2026-01-31', endDate: '2026-03-31' }, certainty: 'confirmed' });
    expect((await service.scheduledObligations('2026-01-01', '2026-12-31')).map((item) => item.date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });
});
