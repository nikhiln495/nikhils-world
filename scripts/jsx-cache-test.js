// All APIs are intercepted by the page harness. Count actual Babel invocations, even on fallback.
const { openPage } = require('./p1-check');
const assert = require('node:assert/strict');
(async () => {
  const { page, browser, errors } = await openPage({ fakeFirestore: {}, html: h => h.replace('    // NW-VERSION:', `
    // The harness blocks worker registration. sw-test exercises the real worker at both paths.
    Object.defineProperty(navigator, 'serviceWorker', { value: {
      ready: Promise.resolve({}), register: async () => ({}), getRegistration: async () => null
    } });
    const compileBlock = Babel.transform;
    window.count = 0;
    Babel.transform = function (...args) { window.count++; return compileBlock(...args); };
    // NW-VERSION:`) });
  try {
    const blocks = await page.locator('script[type="text/babel"]').count();
    const saved = () => page.waitForFunction(() => window.__nwCompiled.bytes > 0);
    const check = async expected => {
      await page.getByRole('button', { name: 'System', exact: true }).waitFor({ timeout: 90000 });
      assert.equal(await page.evaluate(() => window.count), expected);
      console.log('Screen ready, compiled', expected, 'blocks');
    };
    await check(blocks);
    await saved();
    await page.reload({ timeout: 90000 });
    await check(0);
    // Damage valid JSON while leaving the checksum, version, size and block count plausible.
    await page.evaluate(async () => {
      const cache = await caches.open('nw-files:' + new URL('./', location.href).href);
      const key = new URL('__nw_compiled', location.href).href;
      const r = await cache.match(key);
      const code = await r.json();
      code[0] = 'window.badCopy = true;' + code[0];
      await cache.put(key, new Response(JSON.stringify(code), { headers: r.headers }));
    });
    await page.reload({ timeout: 90000 });
    await check(blocks);
    assert.equal(await page.evaluate(() => window.badCopy), undefined);
    await saved();
    await page.reload({ timeout: 90000 });
    await check(0);
    await page.getByRole('button', { name: 'System', exact: true }).click();
    await page.locator('[data-nw-clear-caches]').click();
    await page.locator('[data-nw-clear-go]').click();
    await page.waitForSelector('[data-nw-clear-msg]');
    assert.equal(await page.evaluate(async () => !!await caches.match(new URL('__nw_compiled', location.href))), false);
    await page.addInitScript(() => Object.defineProperty(window, 'caches', { get() { throw new Error('disabled'); } }));
    await page.reload({ timeout: 90000 });
    await check(blocks);
    assert.deepEqual(errors, []);
    console.log('Cold, warm, damaged, repaired, cleared and unavailable cache checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
