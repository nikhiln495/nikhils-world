// FABLE 04 Phase 0 (groundwork): feedback statuses on the System tab, and the opening time.
// Run: NODE_PATH=$(npm root -g) node scripts/phase0-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage. Fixtures are invented entries only.
// The live Firestore, Drive, the Ledger and the Brain Dump are never touched.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const FEEDBACK = () => JSON.stringify({ entries: [
  { id: 'f_test1', at: '2026-11-20T18:00:00.000Z', u: 1, date: '2026-11-20', screen: 'system', text: 'TEST invented feedback one', status: 'new' },
  { id: 'f_test2', at: '2026-11-21T18:00:00.000Z', u: 1, date: '2026-11-21', screen: 'roulette · home', text: 'TEST invented feedback two', status: 'done' },
] });
const openSystem = async (opts) => {
  const ctx = await openPage({ now: '2026-11-30T10:00:00', ...opts });
  await wait(ctx.page, 2500);
  await ctx.page.getByRole('button', { name: 'System', exact: true }).click();
  await wait(ctx.page, 800);
  return ctx;
};
const item = (page, text) => page.locator('[data-nw-feedback-item]').filter({ hasText: text });

const checks = {
  async 'feedback status'() {
    console.log('\n[Phase 0 · 2. Feedback statuses: set any entry to new, done or won\'t do from the System tab]');
    const ctx = await openSystem({ fakeFirestore: asDocs({ ...F.base(), 'feedback:app': FEEDBACK() }) });
    const { page } = ctx;
    const one = item(page, 'TEST invented feedback one');
    ok(await one.count() === 1, 'the entry is listed');
    const group = one.locator('[data-nw-feedback-status]');
    ok(await group.count() === 1, 'each entry has a status control');
    const names = await group.getByRole('button').allInnerTexts();
    ok(JSON.stringify(names) === JSON.stringify(['New', 'Done', "Won't do"]), 'the choices are New, Done, Won\'t do → ' + JSON.stringify(names));
    ok(await group.getByRole('button', { name: 'New', exact: true }).getAttribute('aria-pressed') === 'true', 'the current status is shown as chosen');

    await group.getByRole('button', { name: "Won't do", exact: true }).click();
    await wait(page, 900);
    let doc = await cloud(page, 'feedback_app');
    let e = doc.entries.find(x => x.id === 'f_test1');
    ok(e.text === 'TEST invented feedback one' && e.status === 'new', 'append-only: the original text and status stay as written');
    ok(Array.isArray(e.revisions) && e.revisions.length === 1 && e.revisions[0].status === 'wontdo' && typeof e.revisions[0].at === 'string', 'the change is one revision { status: "wontdo", at } → ' + JSON.stringify(e.revisions));
    ok(doc.entries.length === 2 && doc.entries.find(x => x.id === 'f_test2').status === 'done' && !doc.entries.find(x => x.id === 'f_test2').revisions, 'the other entry is untouched');
    const t1 = await one.innerText();
    ok(/Status saved: Won't do/.test(t1), 'the entry says the status was saved (in the cloud) → ' + (t1.match(/Status[^\n]*/) || [''])[0]);
    ok(await one.locator('[data-nw-feedback-status]').getByRole('button', { name: "Won't do", exact: true }).getAttribute('aria-pressed') === 'true', "Won't do now shows as chosen");
    ok(/won't do/i.test(await one.locator('[data-nw-feedback-meta]').innerText()), "the entry's line shows won't do");

    // Done, then Undo from the Saved bar puts back Won't do (another revision; nothing removed).
    await one.locator('[data-nw-feedback-status]').getByRole('button', { name: 'Done', exact: true }).click();
    await wait(page, 900);
    await page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Undo', exact: true }).click().catch(() => {});
    await wait(page, 900);
    doc = await cloud(page, 'feedback_app');
    e = doc.entries.find(x => x.id === 'f_test1');
    ok(e.revisions.length === 3 && e.revisions.map(r => r.status).join(',') === 'wontdo,done,wontdo', 'Undo adds a revision with the previous status → ' + JSON.stringify(e.revisions.map(r => r.status)));
    // The readers' rule: the last revision with a status wins.
    const latest = await page.evaluate(() => nwFeedbackLatest(JSON.parse(window.__fakeDocs.get('feedback_app').value).entries.find(x => x.id === 'f_test1')).status);
    ok(latest === 'wontdo', 'the entry as it reads now is won\'t do');
    // Editing the text afterwards keeps the status.
    await one.getByRole('button', { name: 'Edit', exact: true }).click();
    await one.getByLabel('Edit feedback text').fill('TEST invented feedback one, edited');
    await one.getByRole('button', { name: 'Save edit', exact: true }).click();
    await wait(page, 900);
    const after = await page.evaluate(() => nwFeedbackLatest(JSON.parse(window.__fakeDocs.get('feedback_app').value).entries.find(x => x.id === 'f_test1')));
    ok(after.text === 'TEST invented feedback one, edited' && after.status === 'wontdo', 'a text edit keeps the status');
    await finish(ctx, 'feedback status');
  },

  async 'feedback status offline'() {
    console.log('\n[Phase 0 · 2b. A status set offline says it is on this device only]');
    const ctx = await openSystem({ fakeFirestore: asDocs({ ...F.base(), 'feedback:app': FEEDBACK() }) });
    const { page } = ctx;
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { get: () => !window.__offline, configurable: true });
      window.__offline = true; window.dispatchEvent(new Event('offline'));
    });
    await wait(page, 300);
    const one = item(page, 'TEST invented feedback one');
    await one.locator('[data-nw-feedback-status]').getByRole('button', { name: 'Done', exact: true }).click();
    await wait(page, 900);
    const t = await one.innerText();
    ok(/on this device only, not in the cloud yet/.test(t) && !/Status saved/.test(t), 'offline: "on this device only, not in the cloud yet", never "saved" → ' + (t.match(/Status[^\n]*/) || [''])[0]);
    const devDoc = await page.evaluate(async () => JSON.parse((await window.storage.get('feedback:app')).value));
    ok(devDoc.entries.find(x => x.id === 'f_test1').revisions[0].status === 'done', "this device's copy has the change");
    await finish(ctx, 'feedback status offline');
  },

  async 'opening time'() {
    console.log('\n[Phase 0 · 3. Opening time: "Opened in N.N s" on the System tab, the last 20 kept on this device only]');
    const old = Array.from({ length: 25 }, (_, i) => ({ at: `2026-11-${String(i + 1).padStart(2, '0')}T18:00:00.000Z`, ms: 1000 + i * 10 }));
    const ctx = await openSystem({ fakeFirestore: asDocs(F.base()), device: { __nw_open_times: JSON.stringify(old) } });
    const { page } = ctx;
    const box = page.locator('[data-nw-opened]');
    ok(await box.count() === 1, 'the System tab has the opening time');
    const t = await box.innerText();
    const m = t.match(/Opened in (\d+\.\d) s/);
    ok(!!m, 'it says "Opened in N.N s" → ' + t.split('\n')[0]);
    const kept = await page.evaluate(() => JSON.parse(window.storage.dev.getItem('__nw_open_times') || 'null'));
    ok(Array.isArray(kept) && kept.length === 20, 'this device keeps the last 20 → ' + (kept && kept.length));
    const last = kept[kept.length - 1];
    ok(last && typeof last.ms === 'number' && last.ms > 0 && typeof last.at === 'string' && kept[0].ms === 1060, 'the newest is last and the 6 oldest were dropped');
    ok(m && Number(m[1]) === Math.round(last.ms / 100) / 10, 'the number shown is the one measured for this open (' + (last && last.ms) + ' ms)');
    // The page measured it: from the start of loading (performance.timeOrigin) to the first screen drawn.
    const nav = await page.evaluate(() => Math.round(performance.now()));
    ok(last.ms <= nav, 'the value is not more than the time since the page started loading');
    ok(/Last 20 opens on this device/.test(t) && /1\.1 s/.test(t), 'the earlier opens are listed → ' + (t.split('\n')[1] || ''));
    // Never in the cloud.
    const all = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.values()]));
    ok(!/__nw_open_times|"ms":1060/.test(all), 'nothing about opening times reaches the fake Firestore');
    await finish(ctx, 'opening time');
  },

  async 'opening time hidden'() {
    console.log('\n[Phase 0 · 3b. An open that started in the background is not counted (it was not measured)]');
    const ctx = await openPage({ now: '2026-11-30T10:00:00', fakeFirestore: asDocs(F.base()), html: null });
    const { page } = ctx;
    await wait(page, 2500);
    const r = await page.evaluate(() => nwOpenedRecord({ hidden: true }));
    ok(r === null, 'a load that was hidden at any time before the first screen records nothing');
    await finish(ctx, 'opening time hidden');
  },
};

async function main() {
  const only = process.argv[2];
  for (const [name, run] of Object.entries(checks)) {
    if (only && only !== 'all' && !name.startsWith(only)) continue;
    try { await run(); } catch (e) { failures++; console.log('  ✗', name, 'threw:', e.message.split('\n')[0]); }
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}
main();
