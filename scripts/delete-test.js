// Feedback f_mx3k4q5f6cv6 (Nov 30, Predictions): "need to be able to delete a prediction...or anything with a button manually (just like
// editing)". Delete on every History entry, on the Predictions list and on the Brain Dump list: two taps, the entry stays in its doc
// with its words (deleted: true, deletedAt, a newer u), Undo and "Deleted from this day" with Restore bring it back.
// Run: NODE_PATH=$(npm root -g) node scripts/delete-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage; Google requests go to google-fake.js. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const NOW = '2026-11-30T12:00:00';
const at = '2026-11-30T17:30:00.000Z'; // 8:30 AM in Anchorage
const seed = () => asDocs({ ...F.base(),
  'practice:log:2026_11_30': JSON.stringify({ date: '2026-11-30', entries: [
    { id: 'e_rep1', time: '08:30', at, practiceId: 'countdown', note: 'TEST counted down from five', u: 1 },
    { id: 'e_pred1', time: '08:40', at: '2026-11-30T17:40:00.000Z', practiceId: 'prediction-log', before: 6, prediction: 'TEST the meeting will run late', u: 1 },
  ] }),
  'practice:joy:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'joy_d1', at, time: '08:30', what: 'TEST warm tea on the porch', who: [], bd: 'd_joy1', u: 1 }] }),
  'practice:wrong:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'w_d1', at, time: '08:30', what: 'TEST spilled the coffee', did: '', who: [], u: 1 }] }),
  'practice:three:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 't3_d1', at, date: '2026-11-30', kind: 'pick', slot: 'academic', text: 'TEST read chapter 3', u: 1 }] }),
  'notes:2026_11_30': JSON.stringify({ date: '2026-11-30', notes: [{ id: 'note_d1', at, u: 1, tab: 'practice', text: 'TEST a note to delete' }] }),
  'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: [
    { id: 'd_joy1', at, u: 1, text: 'TEST warm tea on the porch', tag: 'joy:', status: 'device', dev: 'Other Phone abcd', day: '2026-11-30' },
    { id: 'd_sent1', at, u: 1, text: 'TEST a sent line', tag: 'note:', status: 'sent', sentAt: at, dev: 'Other Phone abcd', day: '2026-11-30' },
  ] }),
});
async function openHistory(opts = {}) {
  const ctx = await openPage({ now: NOW, fakeFirestore: seed(), ...opts });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: 'History' }).click();
  await wait(page, 1500);
  return ctx;
}
const row = (page, text) => page.locator('[data-pr-hist-item]').filter({ hasText: text });
const del = async (page, scope) => { await btn(scope, 'Delete').click(); await btn(scope, 'Tap again to delete').click(); await wait(page, 1500); };

const checks = {
  async 'history delete'() {
    console.log('\n[38. History: Delete on every entry; kept and marked deleted; Undo; "Deleted from this day" with Restore]');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: 'Monday, Nov 30, 2026', style: 'HEADING_1' }, { text: "note: TEST a sent line (from Nikhil's World, 8:30 AM)" }] } });
    const ctx = await openHistory({ token: true, google: fake.handler });
    const { page } = ctx;
    const items = page.locator('[data-pr-hist-item]');
    const n = await items.count();
    let withDelete = 0, outcomeRows = 0;
    for (let i = 0; i < n; i++) { const it = items.nth(i); if (/Prediction outcome/.test(await it.innerText())) { outcomeRows++; continue; } if (await btn(it, 'Delete').count() === 1) withDelete++; }
    ok(n >= 8 && withDelete === n - outcomeRows, `every History entry has Delete next to Edit (${withDelete} of ${n})`);
    // One tap is not enough.
    await btn(row(page, 'TEST counted down from five'), 'Delete').click();
    ok(await btn(row(page, 'TEST counted down from five'), 'Tap again to delete').count() === 1, 'the first tap asks for a second one');
    await btn(row(page, 'TEST counted down from five'), 'Tap again to delete').click();
    await wait(page, 1500);
    ok(await row(page, 'TEST counted down from five').count() === 0, 'the rep is gone from the day');
    let e = (await cloud(page, 'practice_log_2026_11_30')).entries.find(x => x.id === 'e_rep1');
    ok(e && e.deleted === true && e.note === 'TEST counted down from five' && typeof e.deletedAt === 'string' && e.u > 1, 'in the doc it is kept with its words, marked deleted, with a time and a newer u → ' + JSON.stringify(e));
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/^Saved/.test(bar) && /Undo/.test(bar), 'the Saved bar says the delete is saved (in the cloud), with Undo → ' + bar.replace(/\n/g, ' | '));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    e = (await cloud(page, 'practice_log_2026_11_30')).entries.find(x => x.id === 'e_rep1');
    ok(!e.deleted && await row(page, 'TEST counted down from five').count() === 1, 'Undo brings it back');
    // A joy with an unsent Brain Dump line: the line is deleted too, so it is never sent.
    await del(page, row(page, 'TEST warm tea on the porch').filter({ hasText: 'Joy' }).first());
    const j = (await cloud(page, 'practice_joy_2026_11')).entries.find(x => x.id === 'joy_d1');
    const cj = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === 'd_joy1');
    ok(j.deleted === true && j.what === 'TEST warm tea on the porch' && cj.deleted === true && cj.status === 'device', 'a joy: deleted, and its Brain Dump line that was not sent yet is deleted too (never sent)');
    // The rest.
    await del(page, row(page, 'TEST spilled the coffee'));
    await del(page, row(page, 'TEST read chapter 3'));
    await del(page, row(page, 'TEST a note to delete'));
    ok((await cloud(page, 'practice_wrong_2026_11')).entries.find(x => x.id === 'w_d1').deleted === true, 'a Went wrong entry');
    ok((await cloud(page, 'practice_three_2026_11')).entries.find(x => x.id === 't3_d1').deleted === true, "a Today's three entry");
    const note = (await cloud(page, 'notes_2026_11_30')).notes.find(x => x.id === 'note_d1');
    ok(note.deleted === true && note.text === 'TEST a note to delete', 'a note, with its words kept');
    // A sent Brain Dump line: the app copy is deleted; the line in the Doc stays, and the screen says so.
    await btn(row(page, 'TEST a sent line'), 'Delete').click();
    await btn(row(page, 'TEST a sent line'), 'Tap again to delete').click();
    await wait(page, 1500);
    ok(fake.doc.paras.some(p => /TEST a sent line/.test(p.text)) && !fake.writes.some(w => w.kind === 'FORBIDDEN'), 'the line already in the Brain Dump Doc stays (the app never removes a line from the Doc)');
    ok(/The line already in the Brain Dump Doc stays/.test(await page.locator('[data-nw-savedbar]').innerText().catch(() => '')) || /The line already in the Brain Dump Doc stays/.test(await page.locator('.pr-root').innerText()), 'the screen says the Doc line stays');
    // Deleted from this day, with Restore.
    const box = page.locator('[data-pr-hist-deleted]');
    await btn(box, 'Deleted from this day (6)').click();
    const list = await box.innerText();
    ok(/TEST warm tea on the porch/.test(list) && /TEST spilled the coffee/.test(list) && /TEST a note to delete/.test(list) && /TEST a sent line/.test(list) && /TEST read chapter 3/.test(list), 'the deleted entries are listed under "Deleted from this day" → ' + list.split('\n').slice(0, 3).join(' | '));
    await btn(box.locator('[data-pr-hist-deleted-item]').filter({ hasText: 'TEST spilled the coffee' }), 'Restore').click();
    await wait(page, 1500);
    ok((await cloud(page, 'practice_wrong_2026_11')).entries.find(x => x.id === 'w_d1').deleted !== true && await row(page, 'TEST spilled the coffee').count() === 1, 'Restore brings it back to the day');
    await finish(ctx, 'history delete');
  },

  async 'prediction delete'() {
    console.log('\n[38b. Predictions: Delete a prediction (his example); it leaves the list and the counts]');
    const ctx = await openPage({ now: NOW, fakeFirestore: seed() });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
    await wait(page, 1200);
    const card = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the meeting will run late' });
    ok(await btn(card, 'Delete').count() === 1, 'each prediction has Delete');
    await del(page, card);
    ok(await page.locator('[data-pr-pred]').filter({ hasText: 'TEST the meeting will run late' }).count() === 0, 'gone from the list');
    ok(/All time \(0 logged\)/.test(await page.locator('[data-pr-pred-record]').innerText()), 'and from the counts');
    const e = (await cloud(page, 'practice_log_2026_11_30')).entries.find(x => x.id === 'e_pred1');
    ok(e.deleted === true && e.prediction === 'TEST the meeting will run late', 'kept in the doc, marked deleted');
    await finish(ctx, 'prediction delete');
  },

  async 'dump delete'() {
    console.log('\n[38c. The Brain Dump list: Delete; a waiting line is never sent]');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [] } });
    const ctx = await openPage({ now: NOW, fakeFirestore: seed(), google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 1200);
    const r = page.locator('[data-nw-capture]').filter({ hasText: 'TEST warm tea on the porch' });
    ok(await btn(r, 'Delete').count() === 1, 'each capture has Delete');
    await del(page, r);
    ok(await page.locator('[data-nw-capture]').filter({ hasText: 'TEST warm tea on the porch' }).count() === 0, 'gone from the list');
    ok((await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === 'd_joy1').deleted === true, 'kept, marked deleted');
    await finish(ctx, 'dump delete');
  },

  async 'offline delete'() {
    console.log('\n[38d. Offline: the delete is on this device only, and says so]');
    const ctx = await openHistory();
    const { page } = ctx;
    await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { get: () => !window.__offline, configurable: true }); window.__offline = true; window.dispatchEvent(new Event('offline')); });
    await wait(page, 300);
    await del(page, row(page, 'TEST counted down from five'));
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/on this device only/i.test(bar) && !/^Saved/.test(bar), 'the bar says on this device only, not saved → ' + bar.split('\n')[0]);
    await finish(ctx, 'offline delete');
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
