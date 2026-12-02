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
  await page.locator('#nahjSectionKhutba').click();
  await page.waitForFunction(() => document.querySelector('#nahjContent .readerTop b')?.textContent.includes('خطبه اول'));
  assert.equal(await page.locator('#nahjNumber option').count(), 1, 'Khutba selector must contain only khutba entries');
  assert.match(await page.locator('#nahjSectionKhutba').innerText(), /۱/);

  await page.locator('#nahjSectionNameh').click();
  await page.waitForFunction(() => document.querySelector('#nahjContent')?.innerText.includes('از بنده خدا علی'));
  assert.equal(await page.locator('#nahjNumber option').count(), 1, 'Letter selector must contain only letter entries');

  await page.locator('#nahjSectionHekmat').click();
  await page.waitForFunction(() => document.querySelector('#nahjContent')?.innerText.includes('فهرست حکمت‌ها'));
  assert.equal(await page.locator('#nahjNumber option').count(), 170, 'Wisdom selector should contain All + 169 wisdom entries');
  assert.equal(await page.locator('#nahjContent button').count(), 169, 'Expected all 169 wisdom entries');
  assert.deepEqual(await page.evaluate(() => ({
    hekmat: window.__nahjCorpus.hekmat.length,
    khutba: window.__nahjCorpus.khutba.length,
    nameh: window.__nahjCorpus.nameh.length,
    maxHekmat: Math.max(...window.__nahjCorpus.hekmat.map(record => Number(record.number)))
  })), { hekmat: 169, khutba: 1, nameh: 1, maxHekmat: 169 }, 'Loaded corpus must enforce the exact first-release scope');
  assert.equal(await page.evaluate(() => [...window.__nahjCorpus.hekmat, ...window.__nahjCorpus.khutba, ...window.__nahjCorpus.nameh].every(record => record.translator === 'استاد شیخ حسین انصاریان' && record.translatorVerified === true && record.source.startsWith('https://'))), true, 'Every loaded record must retain explicit translator verification and a precise HTTPS source');
  assert.match(await page.locator('#nahjStatus').innerText(), /فهرست داخلی آزمایشی آماده/);
  assert.doesNotMatch(await page.locator('#nahjContent').innerText(), /خطبه اول|نامه اول/, 'Wisdom list must not contain sermons or letters');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'Mobile layout should not overflow horizontally');

  await page.locator('#nahjNumber').selectOption('1');
  await page.waitForFunction(() => document.querySelector('#nahjContent .readerTop')?.innerText.includes('حکمت'));

  await page.locator('#nahjSearch').fill('تَقْوَى');
  await page.locator('#nahjSearch').press('Enter');
  await page.waitForFunction(() => !document.querySelector('#nahjStatus')?.textContent.includes('در حال جست‌وجو'));
  assert.doesNotMatch(await page.locator('#nahjContent').innerText(), /حکمت (?:یکصد و هفتاد|دویست|سیصد|چهارصد)/, 'Search results must stay within the first 169 wisdom entries');
  assert.doesNotMatch(await page.locator('#nahjStatus').innerText(), /ناموفق|بارگذاری متن داخلی ناموفق/);
  const searchOpenButtons = page.locator('#nahjContent article.verse button');
  assert.ok(await searchOpenButtons.count() > 0, 'Search results must provide an action to open the full record');
  await searchOpenButtons.first().click();
  await page.waitForFunction(() => document.querySelector('#nahjContent .readerTop b')?.textContent.includes('حکمت'));
  assert.match(await page.locator('#nahjContent .readerTop').innerText(), /فراز/);

  await page.waitForFunction(async () => {
    if (!navigator.serviceWorker.controller) return false;
    const cache = await caches.open('sahroud-tasbih-shell-v66');
    const keys = await cache.keys();
    const paths = keys.map(request => new URL(request.url).pathname);
    return ['hekmat.json', 'khutba.json', 'nameh.json', 'nahj-reader.js'].every(file => paths.some(path => path.endsWith('/' + file)));
  });
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { window.page('nahj'); });
  await page.waitForFunction(() => document.querySelector('#nahjStatus')?.textContent.includes('متن داخلی آزمایشی') || document.querySelector('#nahjStatus')?.textContent.includes('فهرست داخلی'));
  assert.match(await page.locator('#nahjContent').innerText(), /حکمت یکم|خطبه اول|نامه اول/);

  await page.setViewportSize({ width: 1280, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'Desktop layout should not overflow horizontally');
  assert.deepEqual(pageErrors, [], 'Browser runtime errors detected');
  console.log('Nahj reader online + offline, mobile + desktop browser smoke test: PASS');
} finally {
  await browser.close();
  server.kill();
}
