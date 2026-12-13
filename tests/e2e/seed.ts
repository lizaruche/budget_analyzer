import type { Page } from '@playwright/test';

export async function seedModel(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => {
    const request = indexedDB.open('budget-analyzer');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction(['accounts', 'balanceSnapshots', 'settings', 'statementImports', 'transactions', 'transactionVersions'], 'readwrite');
    const today = new Date().toISOString().slice(0, 10);
    transaction.objectStore('accounts').add({ id: 'account-1', bank: 'manual', bankAccountKey: 'manual-1', name: 'Основной счёт', kind: 'debit', currency: 'RUB', confirmed: true, createdAt: today, updatedAt: today });
    transaction.objectStore('balanceSnapshots').add({ id: 'balance-1', accountId: 'account-1', amountKopecks: '20000000', asOfDate: today, source: 'manual', createdAt: today });
    transaction.objectStore('settings').put({ id: 'current', accountsComplete: true, staleBalanceDays: 45, timeZone: 'Asia/Yekaterinburg' });
    const months = [
      ['2025-10', '2025-10-31'],
      ['2025-11', '2025-11-30'],
      ['2025-12', '2025-12-31'],
    ];
    for (const [month, end] of months) {
      transaction.objectStore('statementImports').add({ id: `import-${month}`, fileName: 'sanitized.pdf', fileSha256: `hash-${month}`, bank: 'rocket', accountNumber: 'account', periodStart: `${month}-01`, periodEnd: end, importedAt: '2026-01-01', parserVersion: 'test', status: 'confirmed', checks: [] });
      const id = `income-${month}`;
      transaction.objectStore('transactions').add({ id, accountId: 'account-1', currentVersionId: `version-${id}`, classification: { categoryId: 'income', flow: 'income', regularity: 'recurring', essential: true, oneOff: false, updatedBy: 'rule' } });
      transaction.objectStore('transactionVersions').add({ id: `version-${id}`, transactionId: id, accountId: 'account-1', statementImportId: `import-${month}`, bookedDate: `${month}-15`, bookedTime: '12:00:00', timeZone: 'Europe/Moscow', amountKopecks: '100000', description: 'Доход', fingerprint: `f-${id}`, parserVersion: 'test', sourcePage: 1 });
    }
  });
  await page.reload();
}
