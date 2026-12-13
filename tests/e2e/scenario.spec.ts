import { expect, test } from '@playwright/test';
import { seedModel } from './seed';

test.setTimeout(120_000);

test('покупка, изменение параметров, альтернативы и ипотека', async ({ page }) => {
  await seedModel(page);
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Кредитная карта').uncheck();
  await page.getByRole('button', { name: 'Рассчитать покупку' }).click();
  await expect(page.getByTestId('analysis-result')).toContainText('Да');
  await expect(page.getByTestId('analysis-result')).toContainText('120 000,00 ₽');

  await page.getByRole('button', { name: 'Изменить параметры' }).click();
  await page.getByLabel('Сумма, ₽').fill('20000001');
  await page.getByRole('button', { name: 'Рассчитать покупку' }).click();
  await expect(page.getByTestId('analysis-result')).toContainText('Нет', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Сравнить планы' }).click();
  await expect(page.getByTestId('alternative-plans')).toContainText('Максимальная сумма: 201 000,00 ₽');

  await page.getByLabel('Ваш вопрос').fill('Какой платёж по ипотеке я потяну без изменения расходов?');
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByRole('button', { name: 'Рассчитать ипотечный платёж' }).click();
  await expect(page.getByTestId('analysis-result')).toContainText('Устойчивый ипотечный платёж — 1 000,00 ₽');
});
