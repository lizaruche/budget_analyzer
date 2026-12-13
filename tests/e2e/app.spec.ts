import { expect, test } from '@playwright/test';

test('production-сборка открывается', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Финансовый советник' })).toBeVisible();
});

test('ручной счёт сохраняется и показывает историю остатков', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Счета', exact: true }).click();
  await page.getByLabel('Название').fill('Тестовые наличные');
  await page.getByLabel('Остаток, ₽').fill('1 234,56');
  await page.getByRole('button', { name: 'Добавить счёт' }).click();
  await expect(page.getByRole('heading', { name: 'Тестовые наличные' })).toBeVisible();
  await expect(page.getByText('1 234,56 ₽')).toBeVisible();
  await page.getByRole('button', { name: 'История остатков (1)' }).click();
  await expect(page.getByText('1 234,56 ₽')).toHaveCount(2);
});
