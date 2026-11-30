// FABLE 04 Part 2: edit from History synced to the Brain Dump Doc, prediction consequences, paste pointers that link to
// the paste, and a note and an edit path on every Rejuvenate step.
// Run: NODE_PATH=$(npm root -g) node scripts/part2-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage; every Google request is answered by google-fake.js.
// Fixtures are invented entries only. The live Firestore, Drive, the Ledger and the Brain Dump are never touched.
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
const NOW = '2026-11-30T10:00:00';
const STAMP = "(from Nikhil's World, 1:18 PM)";            // 2026-11-29T22:18:00Z is 1:18 PM in Anchorage
const HEAD = 'Sunday, Nov 29, 2026';
const cap = (extra) => ({ id: 'd_test1', at: '2026-11-29T22:18:00.000Z', happenedAt: '2026-11-29T22:18:00.000Z', u: 1, text: 'TEST buy oat milk', tag: 'task:', status: 'sent', sentAt: '2026-11-29T22:18:30.000Z', dev: 'Other Phone abcd', day: '2026-11-29', ...extra });
const seedCaps = (caps) => asDocs({ ...F.base(), 'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: caps }) });
const fakeWith = (paras) => G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras } });
const docTexts = (fake) => fake.doc.paras.map(p => p.text);
const forbidden = (fake) => fake.writes.filter(w => w.kind === 'FORBIDDEN').length;

async function openHistory(opts, day = '2026-11-29') {
  const ctx = await openPage({ now: NOW, ...opts });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: 'History' }).click();
  await page.locator('#pr-hist-date').fill(day);
  await wait(page, 1200);
  return ctx;
}
const histRow = (page, text) => page.locator('[data-pr-hist-item]').filter({ hasText: text });

const checks = {
  async 'doc mark done'() {
    console.log('\n[Part 2 · 5. History: Mark DONE on a sent task: line changes that paragraph in the Brain Dump Doc; Undo puts it back]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST buy oat milk ${STAMP}` }, { text: 'TEST a line he typed in the Doc himself' }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap()]), token: true, google: fake.handler });
    const { page } = ctx;
    const row = histRow(page, 'TEST buy oat milk');
    ok(await row.count() === 1, 'the sent capture is in History');
    ok(await btn(row, 'Edit').count() === 1, 'it has an Edit button');
    ok(await btn(row, 'Mark DONE').count() === 1, 'a task: line has a one-tap Mark DONE');
    await btn(row, 'Mark DONE').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, `task: TEST buy oat milk - DONE ${STAMP}`, 'TEST a line he typed in the Doc himself']), 'the Doc: only that paragraph changed, " - DONE" added, the stamp kept → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0 && fake.writes.every(w => w.api !== 'docs' || ['insertText', 'deleteText'].includes(w.kind)), 'no paragraph removed: only text inside the paragraph was replaced');
    let c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test1');
    ok(c.text === 'TEST buy oat milk - DONE', "the app's copy says DONE too");
    ok(Array.isArray(c.edits) && c.edits.length === 1 && c.edits[0].from.text === 'TEST buy oat milk', 'the revision record keeps what it said before → ' + JSON.stringify(c.edits));
    ok(c.docEdit && c.docEdit.status === 'sent' && JSON.stringify(c.sentParas) === JSON.stringify([`task: TEST buy oat milk - DONE ${STAMP}`]), 'the capture records that the Doc was changed and what the Doc now says');
    const t = await histRow(page, 'TEST buy oat milk').innerText();
    ok(/Brain Dump Doc changed too/.test(t), 'History says the Doc copy changed too → ' + (t.match(/Brain Dump Doc[^\n]*/) || [''])[0]);
    ok(await btn(histRow(page, 'TEST buy oat milk'), 'Mark DONE').count() === 0, 'a line already marked DONE has no Mark DONE');
    // Undo from the Saved bar: the app copy and the Doc paragraph both go back.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'Undo: the Doc paragraph is back as the app wrote it → ' + JSON.stringify(docTexts(fake)));
    c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test1');
    ok(c.text === 'TEST buy oat milk' && c.edits.length === 2, 'Undo: the app copy is back, and the revision record has both changes');
    ok(forbidden(fake) === 0, 'still no paragraph removed');
    await finish(ctx, 'doc mark done');
  },

  async 'doc edit refused'() {
    console.log('\n[Part 2 · 5b. The Doc is left alone unless exactly one paragraph matches; the screen says why]');
    // Two identical paragraphs (the same words and stamp): the app cannot tell which one it wrote.
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: `note: TEST call the clinic ${STAMP}` }, { text: `note: TEST call the clinic ${STAMP}` }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ id: 'd_test2', text: 'TEST call the clinic', tag: 'note:' }), cap({ id: 'd_test3', text: 'TEST pay the rent', tag: 'note:' }), cap({ id: 'd_test4', text: 'TEST line one\nTEST line two', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    let row = histRow(page, 'TEST call the clinic');
    ok(await btn(row, 'Mark DONE').count() === 0, 'a note: line has no Mark DONE');
    await btn(row, 'Edit').click();
    await row.getByLabel('Edit capture text').fill('TEST call the clinic at 9');
    await btn(row, 'Save edit').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)) && !fake.writes.some(w => w.api === 'docs'), 'two matching paragraphs: the Doc is not changed');
    let t = await histRow(page, 'TEST call the clinic at 9').innerText();
    ok(/The Brain Dump Doc copy was not changed: 2 paragraphs in the Doc have these exact words and time stamp/.test(t), 'it says so, and why → ' + (t.match(/The Brain Dump Doc[^\n]*/) || [''])[0]);
    let c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test2');
    ok(c.text === 'TEST call the clinic at 9' && c.docEdit.status === 'not-changed', "the app's copy is edited; the capture records the Doc was not changed");
    // Not written by the app (no paragraph has its words and stamp): left alone.
    row = histRow(page, 'TEST pay the rent');
    await btn(row, 'Edit').click();
    await row.getByLabel('Edit capture text').fill('TEST pay the rent today');
    await btn(row, 'Save edit').click();
    await wait(page, 1500);
    t = await histRow(page, 'TEST pay the rent today').innerText();
    ok(/not changed: no paragraph in the Doc has the exact words and time stamp the app wrote/.test(t), 'no match: not changed, with the reason → ' + (t.match(/The Brain Dump Doc[^\n]*/) || [''])[0]);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'the Doc is exactly as before');
    await finish(ctx, 'doc edit refused');
  },

  async 'doc edit lines'() {
    console.log('\n[Part 2 · 5c. A task: capture of two lines: fewer lines never removes a paragraph; one more line is added after them]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: `task: TEST line two ${STAMP}` }, { text: 'TEST his own line' }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ id: 'd_test4', text: 'TEST line one\nTEST line two', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    let row = histRow(page, 'TEST line one');
    ok(await btn(row, 'Mark DONE: TEST line two').count() === 1 && await btn(row, 'Mark DONE: TEST line one').count() === 1, 'each task line has its own Mark DONE');
    await btn(row, 'Edit').click();
    await row.getByLabel('Edit capture text').fill('TEST line one');
    await btn(row, 'Save edit').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'one line fewer: the Doc is not changed (a paragraph would have to go)');
    let t = await histRow(page, 'TEST line one').innerText();
    ok(/not changed: the edit has fewer lines than the Doc copy, and the app never removes a paragraph/.test(t), 'it says why → ' + (t.match(/The Brain Dump Doc[^\n]*/) || [''])[0]);
    // Back to two lines (Undo), then add a third line.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    row = histRow(page, 'TEST line two');
    ok(/task: TEST line one\nTEST line two/.test(await row.innerText()), 'after Undo, History shows the capture as it is again');
    await btn(row, 'Edit').click();
    await page.getByLabel('Edit capture text').fill('TEST line one\nTEST line two\nTEST line three');
    await btn(page.locator('[data-pr-hist-item]'), 'Save edit').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'task: TEST line one', 'task: TEST line two', `task: TEST line three ${STAMP}`, 'TEST his own line']), 'one more line: added right after, the stamp moves to the last line → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0, 'no paragraph removed');
    await finish(ctx, 'doc edit lines');
  },

  async 'doc edit waiting'() {
    console.log('\n[Part 2 · 5d. Signed out: the Doc edit waits ("waiting to send") and is sent at the next sign-in]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST buy oat milk ${STAMP}` }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap()]), google: fake.handler, googleStub: true });
    const { page } = ctx;
    await btn(histRow(page, 'TEST buy oat milk'), 'Mark DONE').click();
    await wait(page, 1200);
    const t = await histRow(page, 'TEST buy oat milk').innerText();
    ok(/Brain Dump Doc copy: waiting to send/.test(t), 'signed out: "waiting to send" → ' + (t.match(/Brain Dump Doc[^\n]*/) || [''])[0]);
    ok(!fake.writes.length && docTexts(fake)[1] === `task: TEST buy oat milk ${STAMP}`, 'nothing sent to the Doc yet');
    let c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test1');
    ok(c.docEdit && c.docEdit.status === 'waiting' && c.docEdit.dev, 'the waiting Doc edit is kept with the capture, for this device to send');
    await page.evaluate(() => window.nwGoogle.connect());
    await wait(page, 2000);
    ok(docTexts(fake)[1] === `task: TEST buy oat milk - DONE ${STAMP}`, 'after signing in: sent → ' + docTexts(fake)[1]);
    c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test1');
    ok(c.docEdit.status === 'sent', 'the capture records it was sent');
    await finish(ctx, 'doc edit waiting');
  },

  async 'doc edit dump panel'() {
    console.log('\n[Part 2 · 5e. The Brain Dump panel list has the same Edit and Mark DONE]');
    const fake = fakeWith([{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST buy oat milk ${STAMP}` }]);
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([cap()]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 1200);
    const row = page.locator('[data-nw-capture]').filter({ hasText: 'TEST buy oat milk' });
    ok(await btn(row, 'Edit').count() === 1 && await btn(row, 'Mark DONE').count() === 1, 'Edit and Mark DONE on the capture');
    await btn(row, 'Mark DONE').click();
    await wait(page, 1500);
    ok(docTexts(fake)[1] === `task: TEST buy oat milk - DONE ${STAMP}`, 'the Doc paragraph changed');
    await finish(ctx, 'doc edit dump panel');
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
