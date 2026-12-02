import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const server = spawn('python3', ['-m', 'http.server', '4173', '--directory', '.'], { stdio: 'ignore' });
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.setViewportSize({ width: 360, height: 800 });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto('http://127.0.0.1:4173/tasbih/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.page('nahj'); });
  await page.waitForFunction(() => document.querySelector('#nahjStatus')?.textContent.includes('متن داخلی آزمایشی') || document.querySelector('#nahjStatus')?.textContent.includes('فهرست داخلی'));
  assert.match(await page.locator('#nahjStatus').innerText(), /هنوز در حال مقابله/);
  assert.match(await page.locator('#nahjContent').innerText(), /خطبه/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'Mobile layout should not overflow horizontally');
  assert.match(await page.locator('#nahjContent').innerText(), /حکمت سیصد و هفتاد و هشتم/, 'Arabic harakat and yeh variants should be normalized during search');
  assert.doesNotMatch(await page.locator('#nahjStatus').innerText(), /ناموفق|بارگذاری متن داخلی ناموفق/);
  await page.waitForFunction(async () => {
    if (!navigator.serviceWorker.controller) return false;
    const cache = await caches.open('sahroud-tasbih-shell-v63');
    const keys = await cache.keys();
    const paths = keys.map(request => new URL(request.url).pathname);
    return ['hekmat.json', 'khutba.json', 'nameh.json', 'nahj-reader.js'].every(file => paths.some(path => path.endsWith('/' + file)));
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => page('nahj'));
  await page.waitForFunction(() => document.querySelector('#nahjStatus')?.textContent.includes('متن داخلی آزمایشی') || document.querySelector('#nahjStatus')?.textContent.includes('فهرست داخلی'));
  assert.match(await page.locator('#nahjContent').innerText(), /حکمت/);
  await page.setViewportSize({ width: 1280, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'Desktop layout should not overflow horizontally');
  assert.deepEqual(pageErrors, [], 'Browser runtime errors detected');
  console.log('Nahj reader online + offline browser smoke test: PASS');
} finally {
  await browser.close();
  server.kill();
}
