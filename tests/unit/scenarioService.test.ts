import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { BudgetDatabase } from '../../src/adapters/db';
import { ModelRepository } from '../../src/adapters/repository';
import { ScenarioService } from '../../src/application/scenario';

const databases: BudgetDatabase[] = [];
let sequence = 0;

afterEach(async () => {
  await Promise.all(databases.splice(0).map(async (db) => {
    const name = db.name;
    db.close();
    await Dexie.delete(name);
  }));
});

describe('ScenarioService', () => {
  it('собирает снимок и сохраняет проверенный результат в истории', async () => {
    const db = new BudgetDatabase(`scenario-test-${sequence += 1}`);
    databases.push(db);
    await db.accounts.add({ id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: '2026-01-01', updatedAt: '2026-01-01' });
    await db.balanceSnapshots.add({ id: 'balance-1', accountId: 'account-1', amountKopecks: '20000000', asOfDate: '2026-01-01', source: 'manual', createdAt: '2026-01-01' });
    await db.settings.put({ id: 'current', accountsComplete: true, staleBalanceDays: 45, timeZone: 'Asia/Yekaterinburg' });
    for (const [index, month] of ['2025-10', '2025-11', '2025-12'].entries()) {
      const end = ['2025-10-31', '2025-11-30', '2025-12-31'][index]!;
      await db.statementImports.add({ id: `import-${month}`, fileName: 'sanitized.pdf', fileSha256: `hash-${month}`, bank: 'rocket', accountNumber: 'account', periodStart: `${month}-01`, periodEnd: end, importedAt: '2026-01-01', parserVersion: 'test', status: 'confirmed', checks: [] });
    }
    const service = new ScenarioService(new ModelRepository(db), undefined, () => 'id-1', () => '2026-01-01T00:00:00Z');
    const result = await service.analyze({ kind: 'purchase', id: 'purchase-1', name: 'Тест', amountKopecks: '12000000', purchaseDate: '2026-01-15', paymentMethods: ['own-funds'], allowLifestyleChanges: false });

    expect(result.status).toBe('yes');
    expect(await service.history()).toHaveLength(1);
    expect(await db.analysisResults.count()).toBe(1);
  });
});
