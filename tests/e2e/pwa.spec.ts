import { expect, test } from '@playwright/test';

test('app shell открывается офлайн и не кэширует финансовые данные', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const request = indexedDB.open('pwa-privacy-check', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('records');
      store.put({ value: '40817-confidential-120000' }, 'private');
    };
  });
  await page.reload();

  const cacheInspection = await page.evaluate(async () => {
    const urls: string[] = [];
    const bodies: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        urls.push(request.url);
        const response = await cache.match(request);
        if (response && /\.(?:html|js|css|json|svg)(?:$|\?)/.test(request.url)) {
          bodies.push(await response.clone().text());
        }
      }
    }
    return { urls, bodies };
  });

  expect(cacheInspection.urls.length).toBeGreaterThan(0);
  expect(cacheInspection.urls.some((url) => /\.pdf(?:$|\?)/.test(url))).toBe(false);
  expect(cacheInspection.bodies.join('')).not.toContain('40817-confidential-120000');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Финансовый советник' })).toBeVisible();
});
