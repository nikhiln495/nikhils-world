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
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, `task: TEST buy oat milk ${STAMP} - DONE`, 'TEST a line he typed in the Doc himself']), 'the Doc: only that paragraph changed, " - DONE" added at its very end, after the stamp (as he types it, and as the Consolidator writes it) → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0 && fake.writes.every(w => w.api !== 'docs' || ['insertText', 'deleteText', 'createNamedRange'].includes(w.kind)), 'no paragraph removed: only its text changed, plus its capture identity marker');
    const marked = fake.doc.namedRanges && fake.doc.namedRanges['nw-app:d_test1'];
    const ranges = marked && marked.namedRanges && marked.namedRanges.length === 1 ? marked.namedRanges[0].ranges || [] : [];
    const markerWrites = fake.writes.filter(w => w.api === 'docs' && w.kind === 'createNamedRange');
    const markedText = ranges.length === 1 ? fake.doc.paras.map(p => p.text + '\n').join('').slice(ranges[0].startIndex - 1, ranges[0].endIndex - 1) : null;
    ok(markerWrites.length === 1 && markerWrites[0].name === 'nw-app:d_test1' && markedText === `task: TEST buy oat milk ${STAMP} - DONE`, 'the one new marker names this capture and covers exactly its edited paragraph');
    let c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === 'd_test1');
    ok(c.text === 'TEST buy oat milk - DONE', "the app's copy says DONE too");
    ok(Array.isArray(c.edits) && c.edits.length === 1 && c.edits[0].from.text === 'TEST buy oat milk', 'the revision record keeps what it said before → ' + JSON.stringify(c.edits));
    ok(c.docEdit && c.docEdit.status === 'sent' && JSON.stringify(c.sentParas) === JSON.stringify([`task: TEST buy oat milk ${STAMP} - DONE`]), 'the capture records that the Doc was changed and what the Doc now says');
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
    console.log('\n[Part 2 · 5c. A task: capture of two lines: fewer lines removes the extra paragraph the app wrote (Dec 12, 24c1zd); one more line is added after them]');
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
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, `task: TEST line one ${STAMP}`, 'TEST his own line']), 'one line fewer: the extra paragraph is removed from the Doc, the stamp moves to the last line → ' + JSON.stringify(docTexts(fake)));
    let t = await histRow(page, 'TEST line one').innerText();
    ok(/Brain Dump Doc changed too/.test(t), 'it says the Doc changed too → ' + (t.match(/Brain Dump Doc[^\n]*/) || [''])[0]);
    // Back to two lines (Undo): the paragraph is written back. Then add a third line.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'Undo: the Doc is exactly as the app first wrote it → ' + JSON.stringify(docTexts(fake)));
    row = histRow(page, 'TEST line two');
    ok(/task: TEST line one\nTEST line two/.test(await row.innerText()), 'after Undo, History shows the capture as it is again');
    await btn(row, 'Edit').click();
    await page.getByLabel('Edit capture text').fill('TEST line one\nTEST line two\nTEST line three');
    await btn(page.locator('[data-pr-hist-item]'), 'Save edit').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'task: TEST line one', 'task: TEST line two', `task: TEST line three ${STAMP}`, 'TEST his own line']), 'one more line: added right after, the stamp moves to the last line → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0, 'no forbidden write (nothing but the app\'s own paragraphs is ever removed)');
    await btn(histRow(page, 'TEST line three'), 'Mark DONE: TEST line one').click();
    await wait(page, 1500);
    await btn(histRow(page, 'TEST line three'), 'Mark DONE: TEST line three').click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'task: TEST line one - DONE', 'task: TEST line two', `task: TEST line three ${STAMP} - DONE`, 'TEST his own line']), 'Mark DONE on a line: " - DONE" at the end of that paragraph, after the stamp on the last one → ' + JSON.stringify(docTexts(fake)));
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
    ok(docTexts(fake)[1] === `task: TEST buy oat milk ${STAMP} - DONE`, 'after signing in: sent → ' + docTexts(fake)[1]);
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
    ok(docTexts(fake)[1] === `task: TEST buy oat milk ${STAMP} - DONE`, 'the Doc paragraph changed');
    await finish(ctx, 'doc edit dump panel');
  },

  async 'consequences'() {
    console.log('\n[Part 2 · 6. Predictions: what happened because of it, and how bad it was, for came true or partly; one line per month]');
    const P = (id, day, extra) => ({ id, time: '10:00', practiceId: 'prediction-log', before: 6, source: 'app-predict', ...extra });
    const seed = asDocs({ ...F.base(),
      'practice:log:2026_11_20': JSON.stringify({ date: '2026-11-20', entries: [
        P('pc1', '2026-11-20', { prediction: 'TEST they will be upset', outcome: 'TEST they were a bit upset', result: 'came true', after: 4 }),
        P('pc2', '2026-11-20', { prediction: 'TEST I will be late', outcome: 'TEST five minutes late', result: 'partly' }),
        P('pc3', '2026-11-20', { prediction: 'TEST the bus will not come', outcome: 'TEST it came', result: "didn't" }),
      ] }),
      'practice:log:2026_10_12': JSON.stringify({ date: '2026-10-12', entries: [
        P('pc4', '2026-10-12', { prediction: 'TEST the form will be rejected', outcome: 'TEST it was rejected', result: 'came true', consequence: 'TEST had to send it again', consequenceBad: 3 }),
      ] }),
    });
    const ctx = await openPage({ now: NOW, fakeFirestore: seed });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
    await wait(page, 1200);
    const box = page.locator('[data-pr-pred-consequences]');
    ok(await box.count() === 1, 'the Predictions screen has the consequences section');
    let months = await box.locator('[data-pr-pred-month]').allInnerTexts();
    ok(months.length === 2 && /^Nov 2026: 3 predictions: 2 came true or partly; consequences logged for 0/.test(months[0]) && /^Oct 2026: 1 prediction: 1 came true or partly; consequences logged for 1/.test(months[1]), 'one line per month, newest first → ' + JSON.stringify(months.map(m => m.split('\n')[0])));
    ok(/TEST they will be upset/.test(months[0]) && /TEST I will be late/.test(months[0]) && !/TEST the bus will not come/.test(months[0]), 'the list under it: only came true or partly');
    ok(/TEST had to send it again/.test(months[1]) && /How bad: 3\/10/.test(months[1]), 'a logged consequence and its 0 to 10 are listed');
    // Add one from the list.
    const item = box.locator('[data-pr-pred-cons-item]').filter({ hasText: 'TEST they will be upset' });
    await btn(item, 'Add what happened because of it').click();
    await item.getByLabel('What happened because of it').fill('TEST we talked it through the next day');
    await item.getByRole('radiogroup', { name: 'How bad was it' }).getByRole('radio', { name: '6', exact: true }).click();
    await btn(item, 'Save what happened').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_11_20')).entries.find(x => x.id === 'pc1');
    ok(e.consequence === 'TEST we talked it through the next day' && e.consequenceBad === 6, 'saved on the prediction as consequence and consequenceBad');
    ok(e.outcome === 'TEST they were a bit upset' && e.result === 'came true' && e.after === 4, 'the outcome is stored as before');
    months = await box.locator('[data-pr-pred-month]').allInnerTexts();
    ok(/consequences logged for 1/.test(months[0]), 'the month line counts it → ' + months[0].split('\n')[0]);
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/^Saved/.test(bar), 'the Saved bar says saved (cloud) → ' + bar.split('\n')[0]);
    // A didn't outcome does not offer it.
    const didnt = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the bus will not come' });
    await btn(didnt, 'Edit outcome').click();
    ok(await didnt.getByLabel('What happened because of it').count() === 0, "a didn't outcome has no consequence field");
    await btn(didnt, 'Cancel').click();
    // An outcome edit offers it once Partly is chosen.
    const late = page.locator('[data-pr-pred]').filter({ hasText: 'TEST I will be late' });
    await btn(late, 'Edit outcome').click();
    ok(await late.getByLabel('What happened because of it').count() === 1, 'a partly outcome has the field when editing');
    await finish(ctx, 'consequences');
  },

  async 'paste link'() {
    console.log('\n[Part 2 · 7. A paste\'s pointer line links to that paste\'s own heading in the Pastes doc; the app opens the full text]');
    const fake = fakeWith([]);
    const old = cap({ id: 'd_oldpaste', tag: '', text: Array.from({ length: 14 }, (_, i) => `TEST old paste line ${i + 1}`).join('\n'), pasted: true });
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([old]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 800);
    const long = Array.from({ length: 13 }, (_, i) => `TEST new paste line ${i + 1}`).join('\n');
    await page.locator('textarea[aria-label="Brain Dump text"]').fill(long);
    await btn(page.locator('[data-nw-dump]'), 'Send').click();
    await wait(page, 2500);
    const pastes = fake.docByTitle('Brain Dump Pastes Nov 2026');
    const head = pastes && pastes.paras.find(p => /^paste \(from Nikhil's World/.test(p.text));
    ok(head && head.style === 'HEADING_3' && head.headingId, 'in the Pastes doc, the paste starts with its own heading → ' + JSON.stringify(head));
    ok(pastes.paras.filter(p => /^TEST new paste line \d+$/.test(p.text)).length === 13, 'the full text is under it');
    const pointer = fake.doc.paras.find(p => /^paste: 13 lines, /.test(p.text));
    const url = head && `https://docs.google.com/document/d/${pastes.id}/edit#heading=${head.headingId}`;
    ok(pointer && /^paste: 13 lines, \d+ characters, starts 'TEST new paste line 1' \(from Nikhil's World, \d+:\d\d AM\)$/.test(pointer.text), 'the pointer line reads as before → ' + (pointer && pointer.text));
    ok(pointer && pointer.link && pointer.link.url === url, 'the pointer line links to that heading → ' + JSON.stringify(pointer && pointer.link));
    const c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => /TEST new paste line 1/.test(e.text));
    ok(c && c.pasted === true && c.pasteLink === url, 'the capture keeps the link');
    ok(fake.writes.filter(w => w.kind === 'FORBIDDEN').length === 0, 'nothing removed in either Doc');
    // In the app: the full text opens from the list, and the Pastes doc place is one tap away.
    const row = page.locator('[data-nw-capture]').filter({ hasText: 'TEST new paste line 1' });
    ok(!/TEST new paste line 13/.test(await row.innerText()), 'the list shows the paste closed');
    await btn(row, 'Show full text').click();
    ok(/TEST new paste line 13/.test(await row.innerText()), 'Show full text opens all of it');
    ok(await row.getByRole('link', { name: 'Open in the Pastes doc' }).getAttribute('href') === url, 'and links to its place in the Pastes doc');
    // An old paste (sent before this) keeps its pointer line as it is; the app still opens its full text.
    const oldRow = page.locator('[data-nw-capture]').filter({ hasText: 'TEST old paste line 1' });
    await btn(oldRow, 'Show full text').click();
    ok(/TEST old paste line 14/.test(await oldRow.innerText()) && await oldRow.getByRole('link', { name: 'Open in the Pastes doc' }).count() === 0, 'an old paste: full text in the app, no link made up for it');
    await finish(ctx, 'paste link');
  },

  async 'rejuvenate notes'() {
    console.log('\n[Part 2 · 8. Rejuvenate: a note on each step and the whole rep; the built note is editable before saving; editable after]');
    const ctx = await openPage({ now: NOW, fakeFirestore: asDocs(F.base()) });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('text=Rejuvenate');
    await btn(page, 'Rejuvenate').first().click();
    const R = page.locator('[data-pr-rejuv]');
    const note = async (text) => { await R.locator('[data-nw-stepnote]').click(); await R.getByLabel('Note for this step').fill(text); };
    ok(await R.locator('[data-nw-stepnote]').count() === 1, 'the off-the-bed step has + Note');
    await note('TEST moved to the floor first');
    await btn(R, "I'm off the bed").click();
    await btn(R, 'Mindful orientation, 2 min').click();
    ok(await R.locator('[data-nw-stepnote]').count() === 1, 'each orientation step has + Note');
    await note('TEST the sofa, the lamp');
    await btn(R, 'Next').click();
    ok(await R.locator('[data-nw-stepnote]').count() === 1 && !(await R.getByLabel('Note for this step').count()), 'the next step starts with its own closed + Note');
    await btn(R, 'Next').click(); await btn(R, 'Next').click();
    await btn(R, 'Done').click();
    await btn(R, 'Spin something to learn').click();
    const topic = (await R.locator('[data-pr-rejuv-topic]').innerText()).trim();
    await note('TEST I want this one another day');
    await btn(R, 'Back').click();
    const built = R.getByLabel('Rep note');
    ok(await built.count() === 1 && await built.inputValue() === 'off the bed; mindful orientation', 'before saving, the built note is shown as text he can change → ' + JSON.stringify(await built.inputValue().catch(() => '')));
    await built.fill('off the bed; mindful orientation; felt my feet');
    await R.getByLabel('Note for the whole rep').fill('TEST a quiet ten minutes');
    await btn(R, 'Done, back to it').click();
    await wait(page, 1500);
    const lg = await cloud(page, 'practice_log_2026_11_30');
    const e = lg && lg.entries.find(x => x.practiceId === 'rejuvenate');
    ok(e && e.note === 'off the bed; mindful orientation; felt my feet' && e.myNote === 'TEST a quiet ten minutes', 'saved: his version of the note, and the whole-rep note as myNote → ' + JSON.stringify(e && { note: e.note, myNote: e.myNote }));
    const sn = (e && e.stepNotes) || [];
    ok(sn.length === 3 && sn[0].step === 1 && sn[0].note === 'TEST moved to the floor first' && /off the bed/i.test(sn[0].text)
      && sn[1].step === 2 && sn[1].note === 'TEST the sofa, the lamp' && /I am on the sofa/.test(sn[1].text)
      && sn[2].step === 6 && sn[2].note === 'TEST I want this one another day' && sn[2].text === `Spun: ${topic}`, 'step notes saved as stepNotes [{ step, text, note }] → ' + JSON.stringify(sn));
    // Editable from History, date and time included.
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'felt my feet' });
    ok(await row.count() === 1, 'the rep is in History');
    await btn(row, 'Edit').click();
    await row.getByLabel('Entry date and time').fill('2026-11-30T08:15');
    await row.getByLabel('Entry text').fill('off the bed; mindful orientation');
    await row.getByLabel('Step 6 note').fill('TEST another day, maybe Sunday');
    await btn(row, 'Save').click();
    await wait(page, 1500);
    const e2 = (await cloud(page, 'practice_log_2026_11_30')).entries.find(x => x.id === e.id);
    ok(e2.note === 'off the bed; mindful orientation' && e2.time === '08:15' && /^2026-11-30T17:15/.test(e2.happenedAt) && e2.stepNotes[2].note === 'TEST another day, maybe Sunday', 'History edits the note, a step note, and the date and time');
    await finish(ctx, 'rejuvenate notes');
  },

  async 'sweep notes'() {
    console.log('\n[Part 2 · 8b. Everything notable, everything editable: notes on Pause Contain Return steps, Joy, Went wrong, Today\'s three]');
    const at = '2026-11-30T17:30:00.000Z'; // 8:30 AM in Anchorage
    const seed = asDocs({ ...F.base(),
      'practice:joy:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'joy_t1', at, time: '08:30', what: 'TEST the snow on the spruce', who: [] }] }),
      'practice:wrong:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'w_t1', at, time: '08:30', what: 'TEST missed the bus', did: '', who: [] }] }),
      'practice:three:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 't3_t1', at, date: '2026-11-30', kind: 'pick', slot: 'academic', text: 'TEST read chapter 2' }] }),
    });
    const ctx = await openHistory({ fakeFirestore: seed }, '2026-11-30');
    const { page } = ctx;
    const editNote = async (text, label, note, saveName) => {
      const row = histRow(page, text);
      await btn(row, 'Edit').click();
      await row.getByLabel(label).fill(note);
      await btn(row, saveName).click();
      await wait(page, 1300);
    };
    await editNote('TEST the snow on the spruce', 'Edit joy note', 'TEST Corky saw it too', 'Save edit');
    let j = (await cloud(page, 'practice_joy_2026_11')).entries.find(x => x.id === 'joy_t1');
    ok(j.myNote === 'TEST Corky saw it too' && j.what === 'TEST the snow on the spruce' && (j.edits || []).length === 1, 'a joy can carry a note (myNote), kept with its edit record');
    ok(/Note: TEST Corky saw it too/.test(await histRow(page, 'TEST the snow on the spruce').innerText()), 'History shows the joy note');
    await editNote('TEST missed the bus', 'Edit note for this entry', 'TEST walked instead', 'Save edit');
    const w = (await cloud(page, 'practice_wrong_2026_11')).entries.find(x => x.id === 'w_t1');
    ok(w.myNote === 'TEST walked instead' && w.what === 'TEST missed the bus', 'a Went wrong entry can carry a note');
    await editNote('TEST read chapter 2', 'Entry note', 'TEST the library copy', 'Save');
    const t3 = (await cloud(page, 'practice_three_2026_11')).entries.find(x => x.id === 't3_t1');
    ok(t3.myNote === 'TEST the library copy' && t3.text === 'TEST read chapter 2', "a Today's three entry can carry a note");
    ok(/Note: TEST the library copy/.test(await histRow(page, 'TEST read chapter 2').innerText()), 'History shows it');
    // Pause, Contain, Return: + Note on each step, saved as stepNotes on the rep.
    await page.getByRole('tab', { name: 'Today', exact: true }).click();
    await wait(page, 600);
    await btn(page, 'Stuck').first().click();
    await page.locator('[data-pr-cascade-open]').click();
    const C = page.locator('[data-pr-cascade]');
    const note = async (text) => { await C.locator('[data-nw-stepnote]').click(); await C.getByLabel('Note for this step').fill(text); };
    await note('TEST breathing was shallow');
    await btn(C, 'Next').click();
    await btn(C, 'Skip writing it').click();
    await note('TEST put the phone face down');
    await btn(C, 'Next').click();
    await C.getByLabel('One small action').fill('TEST drink water');
    await note('TEST it helped');
    await btn(C, 'Do it now').click();
    await wait(page, 1400);
    const e = (await cloud(page, 'practice_log_2026_11_30')).entries.find(x => x.practiceId === 'pause-contain-return');
    const sn = (e && e.stepNotes) || [];
    ok(sn.length === 3 && sn[0].step === 1 && sn[0].text === 'Pause' && sn[0].note === 'TEST breathing was shallow' && sn[1].step === 3 && sn[2].step === 4 && sn[2].note === 'TEST it helped', 'step notes on the rep → ' + JSON.stringify(sn));
    await finish(ctx, 'sweep notes');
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
