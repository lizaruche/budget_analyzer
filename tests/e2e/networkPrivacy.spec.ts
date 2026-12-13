import { expect, test, type Page } from '@playwright/test';
import { seedModel } from './seed';

test.setTimeout(120_000);

interface CapturedRequest {
  url: string;
  body: string | null;
}

function capture(page: Page): CapturedRequest[] {
  const requests: CapturedRequest[] = [];
  page.on('request', (request) => requests.push({ url: request.url(), body: request.postData() }));
  return requests;
}

function expectNoFinancialNetwork(requests: CapturedRequest[]) {
  expect(requests.every((request) => new URL(request.url).origin === 'http://127.0.0.1:4173')).toBe(true);
  for (const body of requests.map((request) => request.body).filter((body): body is string => Boolean(body))) {
    expect(body).not.toContain('телефон');
    expect(body).not.toContain('120000');
    expect(body).not.toContain('AnalysisResult');
  }
}

async function purchase(page: Page) {
  await page.getByRole('button', { name: 'Продолжить' }).click();
  await page.getByLabel('Кредитная карта').uncheck();
  await page.getByRole('button', { name: 'Рассчитать покупку' }).click();
  await expect(page.getByTestId('analysis-result')).toBeVisible({ timeout: 60_000 });
}

test('online: вопрос и результат не передаются по сети', async ({ page }) => {
  const requests = capture(page);
  await seedModel(page);
  const beforeAnalysis = requests.length;
  await purchase(page);
  expectNoFinancialNetwork(requests.slice(beforeAnalysis));
});

test('offline: расчёт работает локально без внешних запросов', async ({ page, context }) => {
  const requests = capture(page);
  await seedModel(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  const beforeAnalysis = requests.length;
  await purchase(page);
  expectNoFinancialNetwork(requests.slice(beforeAnalysis));
});
