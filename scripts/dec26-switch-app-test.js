// Dec 26, 2026 build (app): the switch on the System tab for who writes his recordings down, ElevenLabs or Gemini (settings:recordings, read by tools/inbox/Recorder.gs).
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-switch-app-test.js
// The fake Firestore from p1-check.js runs the real window.storage. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
async function open(more = {}) {
  const ctx = await openPage({ now: '2026-12-26T15:00:00', fakeFirestore: asDocs({ ...F.base(), ...more }) });
  await wait(ctx.page, 1500); await ctx.page.getByRole('button', { name: 'System', exact: true }).click();
  await ctx.page.locator('[data-nw-recordings]').waitFor({ timeout: 8000 }); await wait(ctx.page, 400);
  return ctx;
}
const pressed = (page) => page.locator('[data-nw-rec]').evaluateAll(els => els.filter(e => e.getAttribute('aria-pressed') === 'true').map(e => e.getAttribute('data-nw-rec')));
async function finish(ctx, label) { ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`); await ctx.browser.close(); }

(async () => {
  console.log('\n[Who writes my recordings down]');
  {
    const ctx = await open(), { page } = ctx, card = page.locator('[data-nw-recordings]');
    ok(JSON.stringify(await pressed(page)) === '["elevenlabs"]' && await cloud(page, 'settings_recordings') === null, 'never touched: ElevenLabs is on, and looking at it saves nothing');
    const box = await card.locator('[data-nw-rec="gemini"]').boundingBox(); ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 390, 'the buttons fit a 390-px phone and are large enough to hit');
    await card.locator('[data-nw-rec="gemini"]').click(); await wait(page, 700);
    const v = await cloud(page, 'settings_recordings'); ok(v && v.by === 'gemini' && !isNaN(Date.parse(v.at)) && Object.keys(v).length === 2, 'one tap saves the choice and when');
    ok(JSON.stringify(await pressed(page)) === '["gemini"]' && /^Saved\./.test(await card.locator('[role=status]').innerText()), 'the tick moves, and it says that it is saved');
    await card.locator('[data-nw-rec="elevenlabs"]').click(); await wait(page, 700); ok((await cloud(page, 'settings_recordings')).by === 'elevenlabs', 'and back again');
    await finish(ctx, 'switch');
  }
  {
    const ctx = await open({ 'settings:recordings': { by: 'gemini', at: '2026-12-26T09:00:00.000Z' } }), { page } = ctx;
    ok(JSON.stringify(await pressed(page)) === '["gemini"]', 'a choice made on another device shows here');
    await page.evaluate(() => { window.__realSet = window.storage.set; window.storage.set = async () => 'device-only'; }); await page.locator('[data-nw-rec="elevenlabs"]').click(); await wait(page, 400);
    ok(/On this device only/.test(await page.locator('[data-nw-recordings] [role=status]').innerText()), 'offline it says that it is on this device only');
    await page.evaluate(() => { window.storage.set = async () => false; }); await page.locator('[data-nw-rec="gemini"]').click(); await wait(page, 400);
    ok(/Nothing was stored/.test(await page.locator('[data-nw-recordings] [role=status]').innerText()) && JSON.stringify(await pressed(page)) === '["elevenlabs"]', 'when nothing could be stored it says so, and the tick stays where it was');
    await finish(ctx, 'other device and offline');
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
