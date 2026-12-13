import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

function sberFile() {
  const name = readdirSync(process.cwd()).find((entry) => entry.endsWith('.pdf') && entry.includes('дебетовой'));
  if (!name) throw new Error('Локальная выписка Сбербанка не найдена');
  return { name: 'sber-test.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(process.cwd(), name)) };
}

async function confirmImport(page: Page) {
  const warning = page.getByLabel('Я проверил расхождения и принимаю их');
  if (await warning.count()) await warning.check();
  await page.getByRole('button', { name: 'Подтвердить импорт' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Импорт подтверждён' })).toBeVisible();
}

test('новый, повторный и изменённый импорт, конфликт и источники', async ({ page }) => {
  test.skip(!readdirSync(process.cwd()).some((entry) => entry.endsWith('.pdf') && entry.includes('дебетовой')), 'Локальная выписка Сбербанка недоступна');
  await page.goto('/');
  await page.getByRole('button', { name: 'Импорт', exact: true }).click();
  const file = sberFile();
  const input = page.locator('input[type=file]');

  await input.setInputFiles(file);
  await expect(page.getByTestId('import-preview')).toBeVisible();
  expect(Number(await page.getByTestId('count-new').textContent())).toBeGreaterThan(0);
  await confirmImport(page);
  await expect(page.getByText('Операции и источники')).toBeVisible();

  await input.setInputFiles(file);
  await expect(page.getByTestId('import-preview')).toBeVisible();
  expect(Number(await page.getByTestId('count-duplicate').textContent())).toBeGreaterThan(0);
  await confirmImport(page);

  await page.getByRole('button', { name: 'Источники' }).first().click();
  await expect(page.getByRole('region', { name: 'Источники операции' })).toContainText('sber-test.pdf');
  await page.getByRole('button', { name: 'Закрыть источники' }).click();

  await page.evaluate(async () => {
    const request = indexedDB.open('budget-analyzer');
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const transaction = db.transaction(['transactions', 'transactionVersions'], 'readwrite');
    const transactions = transaction.objectStore('transactions');
    const first = await new Promise<{ currentVersionId: string }>((resolve, reject) => {
      const cursor = transactions.openCursor();
      cursor.onsuccess = () => cursor.result ? resolve(cursor.result.value) : reject(new Error('NO_TRANSACTION'));
      cursor.onerror = () => reject(cursor.error);
    });
    const versions = transaction.objectStore('transactionVersions');
    const version = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const request = versions.get(first.currentVersionId);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    version.amountKopecks = '-1';
    versions.put(version);
  });

  await input.setInputFiles(file);
  await expect(page.getByTestId('import-preview')).toBeVisible();
  expect(Number(await page.getByTestId('count-conflict').textContent())).toBeGreaterThan(0);
  await page.getByLabel(/Версия операции 1/).selectOption('accept-candidate');
  await confirmImport(page);
});

test('PDF без текстового слоя выдаёт понятную ошибку', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Импорт', exact: true }).click();
  const document = await PDFDocument.create();
  document.addPage([600, 800]);
  await page.locator('input[type=file]').setInputFiles({ name: 'blank.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await document.save()) });
  await expect(page.getByRole('alert')).toContainText('Выберите текстовую выписку, а не скан');
  await expect(page.getByTestId('import-preview')).toHaveCount(0);
});
