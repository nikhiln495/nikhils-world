// Dec 21, 2026 build (app side): worries are closed with "Mark as addressed" (tasks keep Mark DONE), and a prediction keeps
// evolving after its first outcome (later updates, fear now, consequences with how bad, corrections, removing one update).
// Run: NODE_PATH=$(npm root -g) node scripts/dec21-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage; every Google request is answered by google-fake.js.
// Invented entries only. The live Firestore, Drive, Docs and the Ledger are never touched.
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
  const errs = ctx.errors.filter(e => !/Failed to load resource|net::ERR/.test(e));
  ok(errs.length === 0, `${label}: no console errors${errs.length ? ' → ' + errs.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const NOW = '2026-11-30T10:00:00';
const DAY = '2026-11-29';
const cap = (extra) => ({ id: 'd_test1', at: '2026-11-29T22:18:00.000Z', happenedAt: '2026-11-29T22:18:00.000Z', u: 1, text: 'TEST buy oat milk', tag: 'task:', status: 'sent', sentAt: '2026-11-29T22:18:30.000Z', dev: 'Other Phone abcd', day: DAY, ...extra });
const docTexts = (fake) => fake.doc.paras.map(p => p.text);
const histRow = (page, text) => page.locator('[data-pr-hist-item]').filter({ hasText: text });
async function openHistory(fakeFirestore, google) {
  const ctx = await openPage({ now: NOW, fakeFirestore, token: !!google, google: google && google.handler });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: 'History' }).click();
  await page.locator('#pr-hist-date').fill(DAY);
  await wait(page, 1200);
  return ctx;
}
async function openPredictions(fakeFirestore) {
  const ctx = await openPage({ now: NOW, fakeFirestore });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
  await wait(page, 1200);
  return ctx;
}
const rate = (scope, group, n) => scope.getByRole('radiogroup', { name: group }).getByRole('radio', { name: String(n), exact: true });

const checks = {
  async '1 addressed: a worry next to a task, an older closed worry and Undo'() {
    console.log('\n[1. Worry lines get Mark as addressed, task lines keep Mark DONE; an older worry closed with DONE stays closed]');
    const STAMP = "(from Nikhil's World, 1:18 PM)";
    const mixed = cap({ id: 'd_mix', tag: 'note:', cascade: true, text: 'TEST plan the walk\nworry: TEST rain on the walk\ntask: TEST buy an umbrella',
      sentParas: ['note: TEST plan the walk', 'worry: TEST rain on the walk', `task: TEST buy an umbrella ${STAMP}`] });
    const old = cap({ id: 'd_old', at: '2026-11-29T22:20:00.000Z', happenedAt: '2026-11-29T22:20:00.000Z', tag: 'worry:', text: 'TEST the heater will break - DONE',
      sentParas: ["worry: TEST the heater will break (from Nikhil's World, 1:20 PM) - DONE"] });
    const both = cap({ id: 'd_both', at: '2026-11-29T22:21:00.000Z', happenedAt: '2026-11-29T22:21:00.000Z', tag: 'task: worry:', text: 'TEST pay the fine before it doubles',
      sentParas: ["task: worry: TEST pay the fine before it doubles (from Nikhil's World, 1:21 PM)"] });
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: 'Sunday, Nov 29, 2026', style: 'HEADING_1' }, ...mixed.sentParas.map(text => ({ text })), ...old.sentParas.map(text => ({ text })), ...both.sentParas.map(text => ({ text }))] } });
    const seed = asDocs({ ...F.base(), 'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: [mixed, old, both] }) });
    const ctx = await openHistory(seed, fake);
    const { page } = ctx;
    try {
      const row = histRow(page, 'TEST plan the walk');
      ok(await btn(row, 'Mark as addressed: TEST rain on the walk').count() === 1, 'the worry line has Mark as addressed');
      ok(await btn(row, 'Mark DONE: TEST buy an umbrella').count() === 1, 'the task line keeps Mark DONE');
      ok(await row.getByRole('button', { name: /^Mark DONE: TEST rain/ }).count() === 0, 'no Mark DONE on the worry line');
      const oldRow = histRow(page, 'TEST the heater will break');
      ok(await oldRow.getByRole('button', { name: /^Mark/ }).count() === 0, 'a worry closed earlier with DONE has no button');
      ok(await oldRow.locator('[data-nw-cap-addressed]').filter({ hasText: 'Addressed' }).count() === 1, 'and shows Addressed');
      const bothRow = histRow(page, 'TEST pay the fine');
      ok(await btn(bothRow, 'Mark DONE').count() === 1 && await btn(bothRow, 'Mark as addressed').count() === 0, 'a capture tagged task: and worry: keeps the task controls');
      const before = docTexts(fake).slice();
      await btn(row, 'Mark as addressed: TEST rain on the walk').click();
      await row.locator('[data-nw-doc-edit]').filter({ hasText: 'Doc changed too' }).waitFor();
      const after = docTexts(fake);
      ok(after[2] === 'worry: TEST rain on the walk - ADDRESSED' && after[1] === before[1] && after[3] === before[3], 'only the worry line changes in the Doc → ' + after[2]);
      ok(after[4] === before[4] && after[5] === before[5], 'the other captures are untouched');
      const c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_mix');
      ok(c.text === 'TEST plan the walk\nworry: TEST rain on the walk - ADDRESSED\ntask: TEST buy an umbrella', 'the capture keeps his words and adds the mark → ' + JSON.stringify(c.text));
      ok(await btn(row, 'Mark DONE: TEST buy an umbrella').count() === 1, 'the task is still open after the worry is addressed');
      const bar = page.locator('[data-nw-savedbar]');
      ok(await bar.filter({ hasText: 'Marked as addressed' }).count() === 1, 'the Saved bar says Marked as addressed');
      await wait(page, 800);
      await btn(bar, 'Undo').click();
      await btn(row, 'Mark as addressed: TEST rain on the walk').waitFor();
      await wait(page, 800);
      ok(JSON.stringify(docTexts(fake)) === JSON.stringify(before), 'Undo restores the Doc exactly');
      const back = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_mix');
      ok(back.text === mixed.text, 'Undo restores the capture');
    } finally { await finish(ctx, '1'); }
  },

  async '2 a Doc-typed worry found by the Inbox: Mark as addressed only adds the mark'() {
    console.log('\n[2. A worry the Inbox found typed in the Doc keeps that paragraph: the mark is added and nothing else changes]');
    const para = 'worry: TEST the ferry is full';
    const found = cap({ id: 'd_docw', tag: 'worry:', text: 'TEST the ferry is full', docPara: para, docBody: 'TEST the ferry is full', sentParas: [para], source: 'braindump', device: 'NW Consolidator' });
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: 'Sunday, Nov 29, 2026', style: 'HEADING_1' }, { text: 'TEST before' }, { text: para }, { text: 'TEST after' }] } });
    const ctx = await openHistory(asDocs({ ...F.base(), 'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: [found] }) }), fake);
    const { page } = ctx;
    try {
      const row = histRow(page, 'TEST the ferry is full');
      await btn(row, 'Mark as addressed').click();
      await row.locator('[data-nw-doc-edit]').filter({ hasText: 'Doc changed too' }).waitFor();
      ok(JSON.stringify(docTexts(fake)) === JSON.stringify(['Sunday, Nov 29, 2026', 'TEST before', para + ' - ADDRESSED', 'TEST after']), 'only " - ADDRESSED" is added; no stamp → ' + JSON.stringify(docTexts(fake)));
    } finally { await finish(ctx, '2'); }
  },

  async '3 predictions: later updates, corrections and removing one update'() {
    console.log('\n[3. A prediction with an outcome takes later updates: fear now, a consequence and how bad, a correction, Undo of one update]');
    const P = { id: 'p_train', time: '09:00', practiceId: 'prediction-log', source: 'app-predict', happenedAt: '2026-11-28T18:00:00.000Z',
      prediction: 'TEST I will miss the train', before: 7, outcome: 'TEST I made it with a minute to spare', result: "didn't", after: 3, outcomeAt: '2026-11-28T19:00:00.000Z',
      updates: [{ id: 'pu_voice', at: '2026-11-29T02:00:00.000Z', happenedAt: '2026-11-29T01:55:00.000Z', source: { kind: 'voice', file: 'TESTFILE' }, speaker: 'mine', quote: 'TEST my fear about trains is down to a two', fear: 2, u: 1 }] };
    const seed = asDocs({ ...F.base(), 'practice:log:2026_11_28': JSON.stringify({ date: '2026-11-28', entries: [P] }) });
    const ctx = await openPredictions(seed);
    const { page } = ctx;
    try {
      const card = page.locator('[data-pr-pred]').filter({ hasText: 'TEST I will miss the train' });
      ok(await card.locator('[data-pr-pred-update]').count() === 1, 'the voice update shows on the timeline');
      ok(/Fear now: 2\/10/.test(await card.innerText()) && /Voice memo/.test(await card.innerText()), 'with its source and fear now');
      await btn(card, 'Add an update').click();
      const form = card.locator('[data-pr-pred-update-form]');
      await form.getByLabel('What happened because of it (update)').fill('TEST I missed the next connection');
      await rate(form, 'How bad (update)', 0).click();
      await btn(form, 'Save update').click();
      await wait(page, 1500);
      let e = (await cloud(page, 'practice_log_2026_11_28')).entries[0];
      const mine = e.updates.find(u => u.id !== 'pu_voice');
      ok(e.updates.length === 2 && mine.consequences[0].text === 'TEST I missed the next connection' && mine.consequences[0].severity === 0, 'a typed zero is kept as 0');
      ok(e.outcome === P.outcome && e.result === P.result && e.after === 3 && e.outcomeAt === P.outcomeAt, 'the first outcome, its time and the after rating are not replaced');
      const upd = card.locator('[data-pr-pred-update]').filter({ hasText: 'TEST I missed the next connection' });
      await btn(upd, 'Correct a rating').click();
      await rate(upd, 'Correct How bad', 3).click();
      await wait(page, 1500);
      e = (await cloud(page, 'practice_log_2026_11_28')).entries[0];
      const fix = e.updates.find(u => u.corrects);
      ok(fix && fix.corrects.update === mine.id && fix.corrects.from === 0 && fix.corrects.to === 3, 'the correction names the value it corrects and keeps both (0 → 3)');
      ok(e.updates.find(u => u.id === mine.id).consequences[0].severity === 0, 'the original 0 is still stored');
      ok(/how bad 3\/10/.test(await upd.innerText()) && /corrected how bad: 0 → 3/.test(await upd.innerText()), 'the timeline shows 3 now and the correction');
      const voice = card.locator('[data-pr-pred-update]').filter({ hasText: 'TEST my fear about trains' });
      await btn(voice, 'Remove this update').click();
      await wait(page, 1200);
      e = (await cloud(page, 'practice_log_2026_11_28')).entries[0];
      ok(e.updates.find(u => u.id === 'pu_voice').deleted === true && e.updates.length === 3, 'removing one update keeps it, marked deleted');
      ok(await card.locator('[data-pr-pred-update]').filter({ hasText: 'TEST my fear about trains' }).count() === 0, 'and hides it');
      const bar = page.locator('[data-nw-savedbar]');
      await wait(page, 800);
      await btn(bar, 'Undo').click();
      await wait(page, 1500);
      e = (await cloud(page, 'practice_log_2026_11_28')).entries[0];
      ok(e.updates.find(u => u.id === 'pu_voice').deleted === false, 'Undo brings back just that update');
      const restored = card.locator('[data-pr-pred-update]').filter({ hasText: 'Voice memo' });
      await btn(restored, 'Edit update').click();
      const edit = restored.locator('[data-pr-pred-update-edit]');
      ok(await edit.getByLabel('Wording of the quote').inputValue() === P.updates[0].quote, 'edit starts from the existing voice wording');
      await edit.getByLabel('Wording of the quote').fill('TEST corrected wording');
      await edit.getByLabel('Update note').fill('TEST I meant the later train');
      await btn(edit, 'Save update').click();
      await restored.getByText('Your wording: TEST corrected wording', { exact: true }).waitFor();
      e = (await cloud(page, 'practice_log_2026_11_28')).entries[0];
      ok(e.updates.find(u => u.id === 'pu_voice').quote === P.updates[0].quote && e.updates.filter(u => u.corrects?.update === 'pu_voice').length === 2,
        'editing an update preserves the voice evidence and saves both corrections');
      ok((await restored.innerText()).includes('TEST I meant the later train'), 'the new note is visible on the timeline');
      await wait(page, 800);
      await btn(bar, 'Undo').click();
      await restored.getByText('“' + P.updates[0].quote + '”', { exact: true }).waitFor();
      ok(!(await restored.innerText()).includes('TEST I meant the later train') && /how bad 3\/10/.test(await upd.innerText()), 'Undo restores both fields immediately and keeps the earlier rating correction');
      ok(e.prediction === P.prediction && e.before === 7, 'the prediction and its before rating are unchanged');
    } finally { await finish(ctx, '3'); }
  },
};

(async () => {
  const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2] : '';
  for (const [name, fn] of Object.entries(checks)) {
    if (only && !name.startsWith(only)) continue;
    try { await fn(); } catch (e) { failures++; console.log('  ✗', name, 'threw:', e.message.split('\n')[0]); }
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
