// Dec 12, 2026 build: feedback 24c1zd (a shorter edit also shortens the Brain Dump Doc), bappsk (a pasted block is one task),
// his Dec 11 asks (the Wins tab; done marks in any case, with or without a dash), and feedback 5v9gbh (waking entries).
// Run: NODE_PATH=$(npm root -g) node scripts/dec12-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage; every Google request is answered by google-fake.js.
// Fixtures are invented entries only (shaped like the real ones). The live Firestore, Drive, Docs and the Ledger are never touched.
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
const VT = '\u000b';
const cap = (extra) => ({ id: 'd_test1', at: '2026-11-29T22:18:00.000Z', happenedAt: '2026-11-29T22:18:00.000Z', u: 1, text: 'TEST buy oat milk', tag: 'task:', status: 'sent', sentAt: '2026-11-29T22:18:30.000Z', dev: 'Other Phone abcd', day: '2026-11-29', ...extra });
const seedCaps = (caps, more) => asDocs({ ...F.base(), 'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: caps }), ...(more || {}) });
const fakeWith = (paras) => G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras } });
const docTexts = (fake) => fake.doc.paras.map(p => p.text);
const forbidden = (fake) => fake.writes.filter(w => w.kind === 'FORBIDDEN').length;
const removed = (fake) => fake.writes.filter(w => w.kind === 'deleteParagraph').length;
const capOf = async (page, id, doc = 'dump_captures_2026_11') => (await cloud(page, doc)).entries.find(e => e.id === id);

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
const editText = async (page, row, text) => {
  await btn(row, 'Edit').click();
  await row.getByLabel('Edit capture text').fill(text);
  await btn(page.locator('[data-pr-hist-item]').filter({ has: page.getByLabel('Edit capture text') }), 'Save edit').click();
  await wait(page, 1600);
};


// ── Waking, shaped like his Dec 12 entry (practice:log:2026_12_12, e_mxkpceo0ubr3): standing, overwhelm, dread and heavy, so four steps
// of the app's own were shown; the playbook's wake sequence (8 steps with long instructions) was not on that screen. Invented words. ──
const OWN12 = [
  { text: 'TEST Breathe out slowly 3 times, longer out than in. You can stay where you are.' },
  { text: "TEST One-word container: pick one word. Then write it down. Don't analyze the word.", from: 'one-word' },
  { text: 'TEST Name only the first step of the day.' },
  { text: "TEST First thing on today's plan: the sheet, fill the blank cells" },
];
const FLOW12 = [
  { text: 'TEST Happy light on, very first, lying down or sitting up, at the distance its maker states. Every morning, no skipping. It stays on while you do the rest; no timer.', required: true },
  { text: 'TEST Mindful orientation, 2 minutes. Notice where you are: "I am on my bed." Name 3 things that show this place is familiar. Notice the light, the sounds and the temperature.' },
  { text: 'TEST Pull on the spare sweater from the bed rail.' },
  { text: 'TEST Sit up (or stay sitting).' },
  { text: 'TEST Count to 60 in your head. The clock stays hidden. Want another round? Tap Count again.', kind: 'count' },
  { text: 'TEST Stretch, any stretch you can do where you are: arms up, lean side to side. With each stretch, one cyclic sigh: two inhales through the nose, one long exhale. The stretch has no job.' },
  { text: 'TEST Earphones in, a song that gets your body moving. No earphones: phone speaker on low, held to your ear. Not needed today: tap Done, next.' },
  { text: 'TEST 5A, out loud or in your head. Aware: I am aware I am feeling ___. Acknowledge: I have faced the cold before. Accept: I can attempt that again. Action: I can put my feet on the ground. Appreciate: I appreciate myself for waking up.' },
  { text: 'TEST Feet on the floor. Light switch on.' },
];
const seed12 = () => {
  const pb = JSON.parse(F.base()['practice:playbook']);
  pb.practices.push({ id: 'wake-sequence', cat: 'wake', name: 'Wake sequence', status: 'active', stage: 'pre4', when: 'In bed', steps: [], flow: FLOW12 });
  const draft = { drafts: { waking: { at: Date.parse('2026-12-12T18:43:00Z'), v: { where: 'standing', blocks: ['overwhelm', 'dread', 'heavy'], stage: 'steps', idx: 0, queue: OWN12, tried: [], noMore: false, notes: {}, prevStage: null, did: {}, situation: '', didOther: '', upNote: '', upWhen: '',
    rec: { startedAt: '2026-12-12T18:42:40.000Z', eyes: { kind: 'time', at: '2026-12-12T17:42:00.000Z', minutesAgo: 60 }, counts: [], sleeps: [], ev: [{ k: 'shown', n: 1, text: OWN12[0].text, from: null, t: '2026-12-12T18:42:40.000Z' }] } } } } };
  return asDocs({ ...F.base(), 'practice:playbook': JSON.stringify(pb), 'practice:drafts': JSON.stringify(draft) });
};
// Opens his flow on its first step. doc: true also answers Google with a fake Brain Dump Doc (signed in), so the line goes out.
async function openWaking12({ doc = false } = {}) {
  const fake = doc ? fakeWith([{ text: 'Saturday, Dec 12, 2026', style: 'HEADING_1' }, { text: 'TEST a line he typed in the Doc' }]) : null;
  const ctx = await openPage({ now: '2026-12-12T09:50:00', fakeFirestore: seed12(), ...(fake ? { token: true, google: fake.handler } : {}) });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await btn(page, 'Waking up').first().click();
  await wait(page, 700);
  ctx.fake = fake;
  return ctx;
}
const R = (page) => page.locator('.pr-root');

// ── Wins: practice:joy:2026_12 as the app and the consolidator write it, plus entries with the new optional fields. Invented words. ──
const JOY12 = { month: '2026_12', entries: [
  { id: 'joy_a', at: '2026-12-10T20:00:00.000Z', happenedAt: '2026-12-10T20:00:00.000Z', time: '11:00', what: 'TEST warm tea on the porch', who: ['Corky'], bd: 'd_joya' },
  { id: 'joy_b', at: '2026-12-11T19:00:00.000Z', time: '10:00', what: 'TEST sent the form on time', who: [], approx: true, win: true, source: 'email', consolidator: { source: 'email', link: 'https://mail.example.test/msg/1', quote: 'TEST sent the form on time' }, device: 'NW Consolidator', bd: 'd_winb', u: 5 },
  { id: 'joy_c', at: '2026-12-11T23:00:00.000Z', happenedAt: '2026-12-11T23:00:00.000Z', time: '14:00', what: 'TEST stayed calm in the call', who: [], kind: 'handled', source: 'app', bd: 'd_winc' },
  { id: 'joy_d', at: '2026-12-12T01:00:00.000Z', happenedAt: '2026-12-12T01:00:00.000Z', time: '16:00', what: 'TEST the meeting did not go badly', who: [], kind: 'prediction', source: 'app', pred: { id: 'e_pred1', day: '2026-12-09' }, bd: 'd_wind' },
  { id: 'joy_e', at: '2026-12-08T20:00:00.000Z', happenedAt: '2026-12-08T20:00:00.000Z', time: '11:00', what: 'TEST the call was short', who: [], kind: 'relief', source: 'voice', device: 'NW Inbox (voice memo)' },
  { id: 'joy_x', at: '2026-12-09T20:00:00.000Z', time: '11:00', what: 'TEST removed one', who: [], deleted: true },
] };
const caps12 = (list) => JSON.stringify({ month: '2026_12', entries: list });
const wcap = (id, tag, text, at) => ({ id, at, happenedAt: at, u: 1, text, tag, status: 'device', dev: 'This phone', day: at.slice(0, 10) });
const seedWins = () => asDocs({ ...F.base(),
  'practice:joy:2026_12': JSON.stringify(JOY12),
  'practice:log:2026_12_09': JSON.stringify({ date: '2026-12-09', entries: [{ id: 'e_pred1', at: '2026-12-09T20:00:00.000Z', time: '11:00', practiceId: 'prediction-log', before: 7, prediction: 'TEST the meeting will go badly', outcome: 'TEST it was fine', result: "didn't", after: 2, stepNotes: [{ step: 1, text: 'Prediction', note: 'TEST the meeting will go badly' }] }] }),
  'dump:captures:2026_12': caps12([wcap('d_joya', 'joy:', 'TEST warm tea on the porch · with Corky', '2026-12-10T20:00:00.000Z'), wcap('d_winb', 'wins:', 'TEST sent the form on time', '2026-12-11T19:00:00.000Z'), wcap('d_winc', 'wins:', 'TEST stayed calm in the call (handled)', '2026-12-11T23:00:00.000Z')]) });
async function openWins({ fake = null, seed = seedWins() } = {}) {
  const ctx = await openPage({ now: '2026-12-12T09:50:00', fakeFirestore: seed, ...(fake ? { token: true, google: fake.handler } : {}) });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Wins', exact: true }).click().catch(() => {});
  await wait(page, 1200);
  return ctx;
}

async function checkRemoveUndoLine(key) {
  const joy = key === 'joy', what = joy ? 'TEST heard a song' : 'TEST missed the bus';
  const fake = fakeWith([{ text: 'Saturday, Dec 12, 2026', style: 'HEADING_1' }]);
  const ctx = await openPage({ now: '2026-12-12T09:50:00', fakeFirestore: asDocs(F.base()), google: fake.handler, googleStub: true });
  const { page } = ctx;
  try {
    await page.locator(`[data-nw-quick="${key}"]`).click();
    const panel = page.locator(`[data-nw-${key}]`);
    await panel.getByLabel(joy ? 'What happened' : 'What went wrong', { exact: true }).fill(what);
    await btn(panel, joy ? 'Save joy' : 'Save').click();
    await page.locator('[data-nw-savedbar]').first().waitFor();
    if (joy) {
      await btn(page, 'Practice').click();
      await page.getByRole('tab', { name: 'Joys', exact: true }).click();
    }
    const row = page.locator(joy ? '[data-pr-joy]' : '[data-nw-wrong-row]').filter({ hasText: what });
    await row.waitFor();
    const entry = (await cloud(page, `practice_${key}_2026_12`)).entries.find(e => e.what === what);
    const capture = () => capOf(page, entry.bd, 'dump_captures_2026_12');
    ok((await capture()).status === 'device', key + ': the line waits while signed out');
    await btn(row, 'Remove').click();
    await row.waitFor({ state: 'detached' });
    ok((await capture()).status === 'removed', key + ': Remove takes back the waiting line');
    await wait(page, 800); // The saved bar ignores taps for its first 500 ms.
    await btn(page.locator('[data-nw-savedbar]').first(), 'Undo').click();
    await row.waitFor();
    ok((await capture()).status === 'device', key + ': Undo restores the same waiting line');
    await page.evaluate(() => window.nwGoogle.connect());
    await wait(page, 2400);
    ok(docTexts(fake).filter(t => t.startsWith(`${key}: ${what}`)).length === 1, key + ': reconnect sends exactly one line');
    ok((await capture()).status === 'sent', key + ': the restored capture is sent');
  } finally {
    await finish(ctx, key + ' Remove then Undo');
  }
}

const checks = {
  // ───────── Item 4: done marks ─────────
  async '4a done marks: the rule'() {
    console.log('\n[4a. A done mark is read in any case, with or without a dash; "get it done" is not one]');
    const ctx = await openPage({ now: NOW });
    const { page } = ctx;
    const isDone = (s) => page.evaluate((x) => window.nwBrainDump.isDoneLine(x), s);
    const yes = ['task: buy milk done', 'task: buy milk - Done', 'task: buy milk (done)', 'task: buy milk ✅', 'buy milk - DONE', 'buy milk-DONE', 'buy milk – done', 'buy milk — done',
      'buy milk: done', 'buy milk, done', 'buy milk/done', 'buy milk [done]', 'buy milk DONE', 'buy milk Done.', 'buy milk done!', 'buy milk (done).', 'buy milk (Done!)',
      'buy milk ✓', 'buy milk ✔', 'buy milk ☑', 'buy milk ✔️', 'buy milk✅', 'recycled toilet paper roll - done', 'opened new wet wipes - done', 'fixed bathroom trash to accommodate more tp - DONE',
      'task: get the report, done', 'task: get the report - done', 'task: get the report (done)', 'task: get the report ✅', 'buy milk and eggs done', 'buy milk - finished', 'buy milk (completed)', 'buy milk – Complete.', 'buy milk [finished]'];
    const no = ['task: get the report done', 'get it done', 'Get it done.', 'call Priya when I’m done', "when I'm done", 'have it done', 'be done', 'it has to be done',
      'buy milk', 'buy milk undone', 'done', 'task: done', 'buy milk done today', 'buy milk (not done)x', 'buy milk ✅ later', 'the milk is finished', 'get the milk finished', 'see that it is complete'];
    const gotYes = await Promise.all(yes.map(isDone)), gotNo = await Promise.all(no.map(isDone));
    yes.forEach((s, i) => ok(gotYes[i] === true, `done: "${s}"`));
    no.forEach((s, i) => ok(gotNo[i] === false, `not done: "${s}"`));
    const phrases = await page.evaluate(() => window.nwBrainDump.donePhraseWords);
    ok(Array.isArray(phrases) && ['get', 'have', 'be', "when I'm"].every(w => phrases.includes(w)), 'the phrase words are in one list → ' + JSON.stringify(phrases));
    await finish(ctx, '4a');
  },

  async '4b done marks: the stamp stays before the mark'() {
    console.log('\n[4b. The time stamp goes before the done mark, whatever the mark looks like; the app still writes " - DONE"]');
    const ctx = await openPage({ now: NOW });
    const { page } = ctx;
    const shape = (text, tag = 'task:') => page.evaluate(([t, g]) => window.nwBrainDump.shape(t, g, new Date('2026-11-29T22:18:00.000Z'), undefined).paras, [text, tag]);
    let p = await shape('TEST a\nTEST b - done');
    ok(JSON.stringify(p) === JSON.stringify(['task: TEST a', `task: TEST b ${STAMP} - done`]), 'lower case after a dash → ' + JSON.stringify(p));
    p = await shape('TEST a\nTEST b done');
    ok(p[1] === `task: TEST b ${STAMP} done`, 'a plain space → ' + p[1]);
    p = await shape('TEST b (done)');
    ok(p[0] === `task: TEST b ${STAMP} (done)`, 'brackets → ' + p[0]);
    p = await shape('TEST b ✅');
    ok(p[0] === `task: TEST b ${STAMP} ✅`, 'a check mark → ' + p[0]);
    p = await shape('TEST b, Done.');
    ok(p[0] === `task: TEST b ${STAMP}, Done.`, 'a comma and a period → ' + p[0]);
    p = await shape('TEST get the report done');
    ok(p[0] === `task: TEST get the report done ${STAMP}`, '"get the report done" is not a mark: the stamp goes at the end → ' + p[0]);
    p = await shape('TEST b - DONE');
    ok(p[0] === `task: TEST b ${STAMP} - DONE`, 'the old " - DONE" is unchanged → ' + p[0]);
    await finish(ctx, '4b');
  },

  async '4c done marks: no Mark DONE button on a done line'() {
    console.log('\n[4c. His Dec 11, 2:36 PM capture: none of its three lines gets Mark DONE; an open line and "get the report done" still do]');
    const day = '2026-12-11';
    const real = cap({ id: 'd_real', at: '2026-12-11T23:36:10.055Z', happenedAt: '2026-12-11T23:36:10.055Z', day,
      text: 'fixed bathroom trash to accommodate more tp - DONE\nrecycled toilet paper roll - done\nopened new wet wipes - done',
      sentParas: ['task: fixed bathroom trash to accommodate more tp - DONE', 'task: recycled toilet paper roll - done', "task: opened new wet wipes - done (from Nikhil's World, 2:36 PM)"] });
    const more = [
      cap({ id: 'd_open', at: '2026-12-11T23:40:00.000Z', happenedAt: '2026-12-11T23:40:00.000Z', day, text: 'TEST buy milk' }),
      cap({ id: 'd_get', at: '2026-12-11T23:41:00.000Z', happenedAt: '2026-12-11T23:41:00.000Z', day, text: 'TEST get the report done' }),
      cap({ id: 'd_chk', at: '2026-12-11T23:42:00.000Z', happenedAt: '2026-12-11T23:42:00.000Z', day, text: 'TEST call the clinic ✅' }),
      cap({ id: 'd_par', at: '2026-12-11T23:43:00.000Z', happenedAt: '2026-12-11T23:43:00.000Z', day, text: 'TEST water the plants (done)' }),
    ];
    const seed = asDocs({ ...F.base(), 'dump:captures:2026_12': JSON.stringify({ month: '2026_12', entries: [real, ...more] }) });
    const ctx = await openHistory({ fakeFirestore: seed }, day);
    const { page } = ctx;
    const marks = async (text) => (await btn(histRow(page, text), 'Mark DONE').count()) + (await histRow(page, text).getByRole('button', { name: /^Mark DONE:/ }).count());
    ok(await histRow(page, 'recycled toilet paper roll').count() === 1, 'his capture is in History');
    ok(await marks('recycled toilet paper roll') === 0, 'none of its three lines has a Mark DONE (not "- done" in lower case, not "- DONE")');
    ok(await marks('TEST buy milk') === 1, 'an open task line still has Mark DONE');
    ok(await marks('TEST get the report done') === 1, '"get the report done" is not done: Mark DONE stays');
    ok(await marks('TEST call the clinic') === 0, 'a check mark is done');
    ok(await marks('TEST water the plants') === 0, '"(done)" is done');
    await btn(histRow(page, 'TEST buy milk'), 'Mark DONE').click();
    await wait(page, 1200);
    const c = await capOf(page, 'd_open', 'dump_captures_2026_12');
    ok(c.text === 'TEST buy milk - DONE', 'the app still writes " - DONE" itself → ' + c.text);
    await finish(ctx, '4c');
  },

  // ───────── Item 1: a shorter edit also shortens the Doc ─────────
  async '1a shrink: the extra paragraphs go, Undo brings them back'() {
    console.log('\n[1a. 24c1zd: an edit with fewer lines removes only the extra paragraphs the app wrote; Undo brings them back]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'TEST his own line above' }, { text: 'task: TEST line one' }, { text: 'task: TEST line two' }, { text: `task: TEST line three ${STAMP}` }, { text: 'TEST his own line' }];
    const orig = paras.map(p => p.text);
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two\nTEST line three', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    await editText(page, histRow(page, 'TEST line one'), 'TEST line one\nTEST line two');
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'TEST his own line above', 'task: TEST line one', `task: TEST line two ${STAMP}`, 'TEST his own line']), 'the Doc: the third paragraph is gone, the stamp is now on the last line, every other paragraph is as it was → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0 && removed(fake) === 1, 'one whole paragraph removed, nothing else deleted (no forbidden write)');
    let c = await capOf(page, 'd_test1');
    ok(c.docEdit && c.docEdit.status === 'sent' && JSON.stringify(c.sentParas) === JSON.stringify(['task: TEST line one', `task: TEST line two ${STAMP}`]), 'the capture records that the Doc was changed, and what the Doc now says → ' + JSON.stringify(c.docEdit));
    let t = await histRow(page, 'TEST line one').innerText();
    ok(/Brain Dump Doc changed too/.test(t) && !/not changed/.test(t), 'History says the Doc changed too → ' + (t.match(/Brain Dump Doc[^\n]*/) || [''])[0]);
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(orig), 'Undo: the paragraph is back, and the stamp is back on the last line → ' + JSON.stringify(docTexts(fake)));
    c = await capOf(page, 'd_test1');
    ok(c.text === 'TEST line one\nTEST line two\nTEST line three' && c.edits.length === 2, 'Undo: the app copy is back and both changes are in the revision record');
    ok(forbidden(fake) === 0, 'still no forbidden write');
    await finish(ctx, '1a');
  },

  async '1b shrink: from five lines to two, and the last paragraph of the Doc'() {
    console.log('\n[1b. Several extra paragraphs go at once; the capture may be the last thing in the Doc]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST a' }, { text: 'task: TEST b' }, { text: 'task: TEST c' }, { text: 'task: TEST d' }, { text: `task: TEST e ${STAMP}` }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST a\nTEST b\nTEST c\nTEST d\nTEST e', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    await editText(page, histRow(page, 'TEST a'), 'TEST a\nTEST b');
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'task: TEST a', `task: TEST b ${STAMP}`]), 'the last three paragraphs (the end of the Doc) are removed → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0, 'no forbidden write');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, 'task: TEST a', 'task: TEST b', 'task: TEST c', 'task: TEST d', `task: TEST e ${STAMP}`]), 'Undo brings all five back → ' + JSON.stringify(docTexts(fake)));
    await finish(ctx, '1b');
  },

  async '1c shrink: the same checks as today, and delete still leaves the Doc line'() {
    console.log('\n[1c. A paragraph changed in the Doc, or not next to the others: nothing is removed; deleting a whole capture leaves the Doc line]');
    let paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: 'task: TEST line two and he added words' }, { text: `task: TEST line three ${STAMP}` }];
    let fake = fakeWith(paras);
    let ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two\nTEST line three', tag: 'task:' })]), token: true, google: fake.handler });
    let { page } = ctx;
    await editText(page, histRow(page, 'TEST line one'), 'TEST line one\nTEST line two');
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'a paragraph changed in the Doc: the Doc is left alone');
    let t = await histRow(page, 'TEST line one').innerText();
    ok(/not changed: no paragraph in the Doc has the exact words and time stamp the app wrote/.test(t), 'it says why → ' + (t.match(/The Brain Dump Doc[^\n]*/) || [''])[0]);
    await finish(ctx, '1c-a');

    paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: 'TEST his own line between' }, { text: 'task: TEST line two' }, { text: `task: TEST line three ${STAMP}` }];
    fake = fakeWith(paras);
    ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two\nTEST line three', tag: 'task:' })]), token: true, google: fake.handler });
    page = ctx.page;
    await editText(page, histRow(page, 'TEST line one'), 'TEST line one\nTEST line two');
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'a line of his own between them: the Doc is left alone');
    t = await histRow(page, 'TEST line one').innerText();
    ok(/no longer next to each other/.test(t), 'it says why → ' + (t.match(/The Brain Dump Doc[^\n]*/) || [''])[0]);
    await finish(ctx, '1c-b');

    paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: `task: TEST line two ${STAMP}` }];
    fake = fakeWith(paras);
    ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two', tag: 'task:' })]), token: true, google: fake.handler });
    page = ctx.page;
    await histRow(page, 'TEST line one').getByRole('button', { name: /^Delete/ }).first().click();
    await wait(page, 600);
    const confirm = page.getByRole('button', { name: /^(Delete|Yes|Confirm)/ });
    if (await confirm.count()) await confirm.last().click();
    await wait(page, 1500);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)) && fake.writes.length === 0, 'deleting the whole capture: the Doc lines stay, nothing is written to the Doc');
    await finish(ctx, '1c-c');
  },

  async '1d shrink: waiting until signed in'() {
    console.log('\n[1d. Signed out: the shorter edit waits, and is sent at the next sign-in]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: `task: TEST line two ${STAMP}` }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two', tag: 'task:' })]), google: fake.handler, googleStub: true });
    const { page } = ctx;
    await editText(page, histRow(page, 'TEST line one'), 'TEST line one');
    ok(!fake.writes.length, 'nothing sent to the Doc yet');
    let c = await capOf(page, 'd_test1');
    ok(c.docEdit && c.docEdit.status === 'waiting' && c.docEdit.to.length === 1, 'the waiting edit is kept with the capture');
    await page.evaluate(() => window.nwGoogle.connect());
    await wait(page, 2200);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, `task: TEST line one ${STAMP}`]), 'after signing in: the extra paragraph is gone → ' + JSON.stringify(docTexts(fake)));
    c = await capOf(page, 'd_test1');
    ok(c.docEdit.status === 'sent', 'the capture records it was sent');
    await finish(ctx, '1d');
  },

  // ───────── Item 2: a pasted block is one task; typed lines are one each ─────────
  async '2a task lines: typed lines are one task each, with the count and the switch'() {
    console.log('\n[2a. bappsk: typed lines (type, Enter, type) stay one task per line; the count shows before saving; one tap switches]');
    const TODAY = 'Monday, Nov 30, 2026';
    const fake = fakeWith([{ text: TODAY, style: 'HEADING_1' }, { text: 'TEST a line he typed in the Doc' }]);
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 800);
    const box = page.getByLabel('Brain Dump text');
    await btn(page, 'task:').click();
    await box.click();
    await page.keyboard.type('TEST call the dentist');
    ok(await page.locator('[data-nw-dump-split]').count() === 0, 'one line: no count and no switch');
    await page.keyboard.press('Enter');
    await page.keyboard.type('TEST buy stamps');
    await page.keyboard.press('Enter');
    await page.keyboard.type('TEST renew the pass');
    await wait(page, 300);
    const split = page.locator('[data-nw-dump-split]');
    ok(await split.count() === 1 && /3 tasks/.test(await split.innerText()), 'typed lines: "3 tasks" shows before saving → ' + (await split.innerText().catch(() => '')));
    ok(await btn(split, 'Each line a task').getAttribute('aria-pressed') === 'true' && await btn(split, 'All one task').getAttribute('aria-pressed') === 'false', 'typed lines default to "Each line a task"');
    await btn(split, 'All one task').click();
    ok(/1 task\b/.test(await split.innerText()) && !/3 tasks/.test(await split.innerText()), 'one tap: "1 task"');
    await btn(split, 'Each line a task').click();
    ok(/3 tasks/.test(await split.innerText()), 'and back to "3 tasks"');
    await btn(page, 'Send').click();
    await wait(page, 1800);
    const paras = docTexts(fake);
    ok(paras.length === 5 && paras[0] === TODAY && paras[1] === 'task: TEST call the dentist' && paras[2] === 'task: TEST buy stamps' && /^task: TEST renew the pass \(from Nikhil's World, \d+:\d\d [AP]M\)$/.test(paras[3]) && paras[4] === 'TEST a line he typed in the Doc', 'the Doc: one paragraph per line, the stamp on the last → ' + JSON.stringify(paras));
    const c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(c.tag === 'task:' && !c.taskSplit, 'the capture has no taskSplit (as before) → ' + JSON.stringify({ tag: c.tag, taskSplit: c.taskSplit }));
    await btn(page, 'task:').click();
    await box.fill('ALL DONE\nTEST fix the shed\nStack the crates');
    ok(await btn(split, 'All one task').getAttribute('aria-pressed') === 'true', 'a typed ALL DONE heading belongs to the group below it');
    await btn(page, 'Send').click(); await wait(page, 1800);
    const group = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.text.startsWith('ALL DONE'));
    ok(group?.taskSplit === 'one' && docTexts(fake).some(t => t.startsWith('task: ALL DONE\vTEST fix the shed\vStack the crates')), 'the original group reaches one paragraph in the Doc');
    await finish(ctx, '2a');
  },

  async '2b task lines: a pasted block is one task, or switch to one each'() {
    console.log('\n[2b. A pasted block (texts from a group chat) defaults to one task; "Each line a task" switches; the count is never guessed]');
    const TODAY = 'Monday, Nov 30, 2026';
    const block = 'Kristy: can you send the form?\nKristin: I will bring the chairs\nme: ok thanks';
    const fake = fakeWith([{ text: TODAY, style: 'HEADING_1' }]);
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 800);
    const box = page.getByLabel('Brain Dump text');
    await btn(page, 'task:').click();
    await box.click();
    await page.evaluate((t) => navigator.clipboard.writeText(t), block);
    await page.keyboard.press('ControlOrMeta+V');
    await wait(page, 400);
    ok((await box.inputValue()) === block, 'the block is in the box');
    const split = page.locator('[data-nw-dump-split]');
    ok(/1 task\b/.test(await split.innerText()) && !/3 tasks/.test(await split.innerText()), 'a paste: "1 task" → ' + (await split.innerText().catch(() => '')));
    ok(await btn(split, 'All one task').getAttribute('aria-pressed') === 'true', 'a paste defaults to "All one task"');
    await btn(page, 'Send').click();
    await wait(page, 1800);
    let paras = docTexts(fake);
    ok(paras.length === 2 && paras[1].startsWith('task: ' + block.split('\n').join(VT) + ' (from Nikhil\'s World, ') && /\d+:\d\d [AP]M\)$/.test(paras[1]), 'the Doc: ONE paragraph, the lines kept as soft line breaks, one stamp → ' + JSON.stringify(paras));
    let c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(c.taskSplit === 'one' && c.text === block, 'the capture keeps the words and taskSplit: "one" → ' + JSON.stringify({ taskSplit: c.taskSplit }));
    // The same block, switched to one task each before saving.
    await btn(page, 'task:').click();
    await box.click();
    await page.evaluate((t) => navigator.clipboard.writeText(t), block);
    await page.keyboard.press('ControlOrMeta+V');
    await wait(page, 300);
    await btn(split, 'Each line a task').click();
    ok(/3 tasks/.test(await split.innerText()), 'switched: "3 tasks"');
    await btn(page, 'Send').click();
    await wait(page, 1800);
    paras = docTexts(fake);
    ok(paras.slice(1, 4).join('|').startsWith('task: Kristy: can you send the form?|task: Kristin: I will bring the chairs|task: me: ok thanks (from Nikhil\'s World'), 'the Doc: three task paragraphs on top → ' + JSON.stringify(paras.slice(0, 5)));
    await finish(ctx, '2b');
  },

  async '2c task lines: the choice is editable after saving, in the Doc too'() {
    console.log('\n[2c. After saving, Edit has the same switch; the Doc paragraphs follow (three become one, one becomes three)]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST line one' }, { text: 'task: TEST line two' }, { text: `task: TEST line three ${STAMP}` }, { text: 'TEST his own line' }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST line one\nTEST line two\nTEST line three', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    let row = histRow(page, 'TEST line one');
    await btn(row, 'Edit').click();
    let split = row.locator('[data-nw-dump-split]');
    ok(/3 tasks/.test(await split.innerText()) && await btn(split, 'Each line a task').getAttribute('aria-pressed') === 'true', 'Edit shows "3 tasks" and the switch');
    await btn(split, 'All one task').click();
    ok(/1 task\b/.test(await split.innerText()), 'switched to "1 task"');
    await btn(row, 'Save edit').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify([HEAD, `task: TEST line one${VT}TEST line two${VT}TEST line three ${STAMP}`, 'TEST his own line']), 'the Doc: the three paragraphs are now one, nothing else changed → ' + JSON.stringify(docTexts(fake)));
    ok(forbidden(fake) === 0 && removed(fake) === 1, 'two extra paragraphs removed in one range, no forbidden write');
    let c = await capOf(page, 'd_test1');
    ok(c.taskSplit === 'one' && c.text === 'TEST line one\nTEST line two\nTEST line three', 'the capture says one task, its words unchanged');
    // Mark DONE on a one-task capture is one button, at the end of the whole text.
    row = histRow(page, 'TEST line one');
    ok(await btn(row, 'Mark DONE').count() === 1, 'a one-task capture has one Mark DONE');
    // Back to one task per line, through Undo of the edit.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'Undo: three paragraphs again, as the app first wrote them → ' + JSON.stringify(docTexts(fake)));
    c = await capOf(page, 'd_test1');
    ok(!c.taskSplit, 'Undo: back to each line a task');
    // And once more, the other way: Edit → All one task → Save, then Edit → Each line a task → Save.
    row = histRow(page, 'TEST line one');
    await btn(row, 'Edit').click();
    await btn(row.locator('[data-nw-dump-split]'), 'All one task').click();
    await btn(row, 'Save edit').click();
    await wait(page, 1600);
    row = histRow(page, 'TEST line one');
    await btn(row, 'Edit').click();
    split = row.locator('[data-nw-dump-split]');
    ok(await btn(split, 'All one task').getAttribute('aria-pressed') === 'true', 'Edit again: "All one task" is pressed');
    await btn(split, 'Each line a task').click();
    await btn(row, 'Save edit').click();
    await wait(page, 1800);
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(paras.map(p => p.text)), 'one task back to three: the Doc is as at the start → ' + JSON.stringify(docTexts(fake)));
    await btn(histRow(page, 'TEST line one'), 'Mark DONE: TEST line two').click();
    await wait(page, 1500);
    ok(docTexts(fake)[2] === 'task: TEST line two - DONE', 'Mark DONE on one line of three still ends just that line → ' + docTexts(fake)[2]);
    await finish(ctx, '2c');
  },

  async '2d task lines: Mark DONE on one task ends the whole text; other tags have no switch'() {
    console.log('\n[2d. A one-task capture: Mark DONE puts " - DONE" at the very end of the paragraph; a note: capture has no count or switch]');
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST chat line a${VT}TEST chat line b ${STAMP}` }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST chat line a\nTEST chat line b', tag: 'task:', taskSplit: 'one' }), cap({ id: 'd_note', text: 'TEST n1\nTEST n2', tag: 'note:', sentParas: ['note: x'] })]), token: true, google: fake.handler });
    const { page } = ctx;
    const row = histRow(page, 'TEST chat line a');
    ok(await btn(row, 'Mark DONE').count() === 1, 'one Mark DONE for the one task');
    await btn(row, 'Mark DONE').click();
    await wait(page, 1600);
    ok(docTexts(fake)[1] === `task: TEST chat line a${VT}TEST chat line b ${STAMP} - DONE`, 'the Doc paragraph ends " - DONE" → ' + JSON.stringify(docTexts(fake)[1]));
    ok(await btn(histRow(page, 'TEST chat line a'), 'Mark DONE').count() === 0, 'then it has no Mark DONE');
    await btn(histRow(page, 'TEST n1'), 'Edit').click();
    ok(await histRow(page, 'TEST n1').locator('[data-nw-dump-split]').count() === 0, 'a note: capture has no switch');
    await finish(ctx, '2d');
  },

  async '2e worry lines: split, paste, edit, Mark as addressed and Undo'() {
    console.log('\n[2e. Worries use the task controls and keep their own tag in the Doc]');
    const fake = fakeWith([{ text: 'Monday, Nov 30, 2026', style: 'HEADING_1' }]);
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    try {
      await page.locator('[data-nw-quick="dump"]').click();
      const box = page.getByLabel('Brain Dump text');
      const split = page.getByRole('group', { name: 'How many worries' });
      const row = page.locator('[data-nw-capture]').filter({ hasText: 'TEST rain' });
      const block = 'TEST rain\nTEST traffic';
      await btn(page, 'worry:').click();
      await box.fill(block);
      ok(/2 worries/.test(await split.innerText()) && await btn(split, 'Each line a worry').getAttribute('aria-pressed') === 'true', 'typed lines default to two worries');
      await btn(page, 'task:').click();
      ok(await page.locator('[data-nw-dump-split]').count() === 1 && await btn(page, 'Each line a task').count() === 1, 'both tags share one set of controls');
      await btn(page, 'task:').click();
      await box.fill('');
      await page.evaluate(t => navigator.clipboard.writeText(t), block);
      await page.keyboard.press('ControlOrMeta+V');
      ok(/1 worry\b/.test(await split.innerText()) && await btn(split, 'All one worry').getAttribute('aria-pressed') === 'true', 'a paste defaults to one worry');
      await btn(page, 'Send').click();
      await row.filter({ hasText: /^sent/ }).waitFor();
      const c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
      ok(c.tag === 'worry:' && c.taskSplit === 'one' && c.text === block, 'the saved worry retains its grouping');
      ok(docTexts(fake).length === 2 && docTexts(fake)[1].startsWith('worry: TEST rain' + VT + 'TEST traffic (from ') && await btn(row, 'Mark as addressed').count() === 1 && await btn(row, 'Mark DONE').count() === 0, 'one paragraph and one Mark as addressed button (worries are addressed, Dec 21, 2026)');
      await btn(row, 'Edit').click();
      await btn(split, 'Each line a worry').click();
      await btn(row, 'Save edit').click();
      const first = btn(row, 'Mark as addressed: TEST rain');
      await first.waitFor();
      const lines = docTexts(fake);
      ok(lines.length === 3 && lines[1] === 'worry: TEST rain' && lines[2].startsWith('worry: TEST traffic (from '), 'editing splits the Doc and stamps only the last line');
      await first.click();
      const bar = page.locator('[data-nw-savedbar]');
      await first.waitFor({ state: 'hidden' });
      await row.locator('[data-nw-doc-edit]').filter({ hasText: 'Doc changed too' }).waitFor();
      ok(docTexts(fake)[1] === 'worry: TEST rain - ADDRESSED' && docTexts(fake)[2] === lines[2], 'Mark as addressed changes only the selected worry');
      ok(await bar.filter({ hasText: 'Marked as addressed' }).count() === 1, 'the Saved bar says Marked as addressed');
      ok(await row.locator('[data-nw-cap-addressed]').filter({ hasText: 'Addressed: TEST rain' }).count() === 1, 'the addressed worry shows Addressed');
      await wait(page, 800); // The Saved bar ignores taps for its first 500 ms.
      await btn(bar, 'Undo').click();
      await first.waitFor();
      await bar.filter({ hasText: 'Removed' }).waitFor();
      ok(JSON.stringify(docTexts(fake)) === JSON.stringify(lines) && forbidden(fake) === 0, 'Undo restores both worry lines in the Doc');
    } finally { await finish(ctx, '2e'); }
  },

  // ───────── Item 5: waking entries (feedback 5v9gbh) ─────────
  async '5a waking: the whole routine on "What did you do?"'() {
    console.log("\n[5a. 5v9gbh (a): from a step screen, \"What did you do?\" lists the whole routine, the same list History shows, plus the app's own steps]");
    const ctx = await openWaking12();
    const { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    await wait(page, 500);
    const box = page.locator('[data-pr-wake-did]');
    ok(await box.count() === 1, 'the checklist opens');
    const rows = box.locator('[data-pr-wake-did-item]');
    const texts = (await rows.allInnerTexts()).map(t => t.split('\n')[0]);
    const want = [...OWN12.map(x => x.text), ...FLOW12.map(x => x.text)];
    ok(texts.length === 13 && want.every((w, i) => texts[i] === w), 'thirteen rows: the 4 steps shown that morning, then all 9 of the wake sequence (not only what was shown) → ' + JSON.stringify(texts.map(t => t.slice(0, 24))));
    for (let i = 0; i < want.length; i++) {
      const row = rows.nth(i);
      const counts = await Promise.all(['Did it', 'Tried', 'Not done', 'N/A'].map(name => btn(row, name).count()));
      ok(await row.getByRole('button').count() === 4 && counts.every(n => n === 1), 'step ' + (i + 1) + ' offers Did it, Tried, Not done and N/A exactly once each');
    }
    // History later lists the same steps.
    await btn(rows.filter({ hasText: 'TEST Stretch' }), 'Did it').click();
    await btn(box, 'Log it').click();
    await wait(page, 1800);
    const e = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e.wakeDone.length === 13 && e.wakeDone.filter(x => x.how === 'did').length === 1 && e.wakeDone.filter(x => x.how === 'unmarked').length === 12, 'the entry saves all thirteen, one Did it and twelve not marked → ' + JSON.stringify(e.wakeDone.map(x => x.how)));
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: '· Practice' }).filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr, 'Edit').click();
    ok(await hr.locator('[data-pr-edit-wakedone-item]').count() === 13, 'History lists the same thirteen');
    await finish(ctx, '5a');
  },

  async '5b waking: a typed line is a note, unless he marks it as a step'() {
    console.log('\n[5b. 5v9gbh (b): "Something else I did" is saved in the entry\'s note, not as a Did it step, unless he marks it as one]');
    let ctx = await openWaking12();
    let { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    let box = page.locator('[data-pr-wake-did]');
    await box.getByLabel('Something else I did').fill("TEST you're missing stretches, which I didn't do yet");
    ok(await btn(box, 'Count it as a step I did').getAttribute('aria-pressed') === 'false', 'a typed line is not counted as a step unless he taps "Count it as a step I did"');
    await box.getByLabel('Note').fill('TEST a slow morning');
    await btn(box.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Sit up' }), 'Did it').click();
    await btn(box, 'Log it').click();
    await wait(page, 1800);
    let e = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(!e.wakeDone.some(x => x.from === 'typed') && e.wakeDone.length === 13, 'no typed step in wakeDone → ' + JSON.stringify(e.wakeDone.filter(x => x.from === 'typed')));
    ok(e.myNote === "TEST you're missing stretches, which I didn't do yet\nTEST a slow morning", 'the typed line is in the entry\'s note, with the note he wrote → ' + JSON.stringify(e.myNote));
    ok(!/missing stretches/.test(e.note), 'the entry\'s own text has no "Did:" with it → ' + e.note.slice(0, 200));
    const caps = (await cloud(page, 'dump_captures_2026_12')).entries.filter(c => c.tag === 'waking:');
    ok(caps.length === 1 && !/Did:[^·]*missing stretches/.test(caps[0].text) && /note: TEST you're missing stretches/.test(caps[0].text), 'the Brain Dump line: not under "Did:", but in its note → ' + caps[0].text.slice(0, 300));
    await ctx.browser.close();
    // Marked as a step himself: the old behavior.
    ctx = await openWaking12(); page = ctx.page;
    await btn(R(page), "I'm up and moving").click();
    box = page.locator('[data-pr-wake-did]');
    await box.getByLabel('Something else I did').fill('TEST opened the curtains');
    await btn(box, 'Count it as a step I did').click();
    ok(await btn(box, 'Count it as a step I did').getAttribute('aria-pressed') === 'true', 'tapping it marks the line as a step');
    await btn(box, 'Log it').click();
    await wait(page, 1800);
    e = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e.wakeDone.some(x => x.from === 'typed' && x.how === 'did' && x.text === 'TEST opened the curtains') && !e.myNote, 'marked as a step: saved as a Did it step (from typed), not in the note → ' + JSON.stringify(e.wakeDone.filter(x => x.from === 'typed')));
    await finish(ctx, '5b');
  },

  async '5c waking: History edits rewrite the waking: line in place'() {
    console.log('\n[5c. 5v9gbh (c, d): editing steps in History rewrites the entry\'s own waking: line in the Doc; steps use short names; never the long-paste summary]');
    const ctx = await openWaking12({ doc: true });
    const { page, fake } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    await btn(box.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Sit up' }), 'Did it').click();
    await btn(box.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Breathe out' }), 'Not done').click();
    await box.getByLabel('Note').fill('TEST slow start');
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    let paras = docTexts(fake);
    const wakeLines = () => docTexts(fake).filter(t => /^waking: /.test(t));
    ok(wakeLines().length === 1, 'the waking: line is in the Brain Dump Doc → ' + JSON.stringify(wakeLines().map(t => t.slice(0, 80))));
    const first = wakeLines()[0];
    ok(first.length < 600, 'it is short (the full instructions are not copied) → ' + first.length + ' characters');
    ok(/Did: TEST Sit up/.test(first) && /Not done: TEST Breathe out slowly 3 times/.test(first) && !/Notice where you are|at the distance its maker states|cyclic sigh/.test(first), 'each step is its short name → ' + first);
    const n0 = docTexts(fake).length;
    // History: mark Stretch and Happy light as done; the same entry's line must change in place.
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr, 'Edit').click();
    const items = hr.locator('[data-pr-edit-wakedone-item]');
    await btn(items.filter({ hasText: 'TEST Stretch' }), 'Did it').click();
    await btn(items.filter({ hasText: 'TEST Happy light' }), 'Did it').click();
    await btn(hr, 'Save').click();
    await wait(page, 2400);
    const lines = wakeLines();
    ok(docTexts(fake).length === n0 && lines.length === 1, 'no new paragraph: still one waking: line and the same number of paragraphs → ' + docTexts(fake).length + ' vs ' + n0);
    ok(/Did: [^·]*TEST Stretch/.test(lines[0]) && /Did: [^·]*TEST Happy light on/.test(lines[0]) && lines[0] !== first, 'the line now has Stretch and Happy light under Did → ' + lines[0]);
    ok(!docTexts(fake).some(t => /^edit: /.test(t) || /paste: /.test(t)), 'nothing went to the Doc as "edit:" or as a paste summary');
    ok(forbidden(fake) === 0, 'no forbidden write');
    const cap = (await cloud(page, 'dump_captures_2026_12')).entries.filter(c => c.tag === 'waking:' || /waking:/.test(c.text));
    ok(cap.length === 1 && cap[0].docEdit && cap[0].docEdit.status === 'sent' && cap[0].sentParas[0] === lines[0], 'one capture for it, which records the in-place change → ' + JSON.stringify(cap.map(c => [c.tag, c.docEdit && c.docEdit.status])));
    // Undo puts the line back as it was.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 2400);
    ok(wakeLines().length === 1 && wakeLines()[0] === first, 'Undo: the line is back as it was → ' + wakeLines()[0].slice(0, 120));
    await finish(ctx, '5c');
  },

  async '5d waking: a very long line is rewritten in place, never as a paste'() {
    console.log('\n[5d. 5v9gbh (c): even when the entry text is over 1,500 characters the waking: line is one paragraph, rewritten in place]');
    const ctx = await openWaking12({ doc: true });
    const { page, fake } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    await btn(box.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Sit up' }), 'Did it').click();
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    const wakeLines = () => docTexts(fake).filter(t => /^waking: /.test(t));
    ok(wakeLines().length === 1, 'the line is in the Doc');
    const n0 = docTexts(fake).length;
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr, 'Edit').click();
    const long = 'TEST ' + 'a long thought about the morning '.repeat(60);
    await hr.getByLabel('Entry note').fill(long);
    await btn(hr, 'Save').click();
    await wait(page, 2400);
    const lines = wakeLines();
    ok(long.length > 1500 && lines.length === 1 && lines[0].includes('note: ' + long.trim().replace(/\s+/g, ' ')) && docTexts(fake).length === n0, 'the line holds the whole note, in one paragraph, in place (' + (lines[0] || '').length + ' characters)');
    ok(!docTexts(fake).some(t => /paste: |^edit: /.test(t)) && !fake.docByTitle('Brain Dump Pastes Dec 2026'), 'no paste summary, no "edit:" line, no Pastes doc');
    await finish(ctx, '5d');
  },

  async '5e waking: eyes open and up are labeled, and both can be edited'() {
    console.log('\n[5e. 5v9gbh: "eyes open" is the first time his eyes opened, "up" is when he got up: labeled on the screen and in History, both editable]');
    const ctx = await openWaking12({ doc: true });
    const { page, fake } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    ok(await box.getByLabel('Up: when did you get up?').count() === 1, 'the screen labels the time "Up: when did you get up?"');
    ok(/Eyes open \(the first time your eyes opened\): 8:42 AM/.test(await box.innerText()), 'and says what Eyes open is, with its time → ' + (await box.innerText()).split('\n').filter(l => /Eyes open/.test(l)).join(' | '));
    await box.getByLabel('Up: when did you get up?').fill('2026-12-12T09:46');
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    const wakeLine = () => docTexts(fake).filter(t => /^waking: /.test(t))[0] || '';
    ok(/up: 9:46 AM · eyes open: 8:42 AM/.test(wakeLine()), 'the Brain Dump line has both, labeled → ' + wakeLine().slice(0, 100));
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    const t = await hr.innerText();
    ok(/Eyes open \(the first time your eyes opened\): 8:42 AM/.test(t) && /Up \(when you got up\): 9:46 AM/.test(t), 'History labels both → ' + t.split('\n').filter(l => /Eyes open|Up \(/.test(l)).join(' | '));
    await btn(hr, 'Edit').click();
    ok(await hr.getByLabel('Up: date and time you got up').count() === 1 && await hr.getByLabel('Eyes open: date and time your eyes first opened').count() === 1, 'Edit has both, labeled');
    await hr.getByLabel('Eyes open: date and time your eyes first opened').fill('2026-12-12T07:41');
    await btn(hr, 'Save').click();
    await wait(page, 2400);
    let e = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(/^2026-12-12T16:41/.test(e.eyesOpen.at) && e.minutesEyesToUp === 125 && /^2026-12-12T18:46/.test(e.happenedAt), 'the eyes-open time is saved (7:41 AM), the minutes to up are worked out again (125), the up time is unchanged → ' + JSON.stringify({ at: e.eyesOpen.at, min: e.minutesEyesToUp, happenedAt: e.happenedAt }));
    ok(/up: 9:46 AM · eyes open: 7:41 AM/.test(wakeLine()), 'the Doc line follows in place → ' + wakeLine().slice(0, 100));
    // And the up time.
    const hr2 = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr2, 'Edit').click();
    await hr2.getByLabel('Up: date and time you got up').fill('2026-12-12T09:50');
    await btn(hr2, 'Save').click();
    await wait(page, 2400);
    e = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(/^2026-12-12T18:50/.test(e.happenedAt) && e.time === '09:50' && e.minutesEyesToUp === 129, 'the up time is editable too (and the minutes follow) → ' + JSON.stringify({ happenedAt: e.happenedAt, time: e.time, min: e.minutesEyesToUp }));
    ok(/up: 9:50 AM · eyes open: 7:41 AM/.test(wakeLine()), 'the Doc line follows again → ' + wakeLine().slice(0, 100));
    // Eyes open can never be after up.
    const hr3 = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr3, 'Edit').click();
    await hr3.getByLabel('Eyes open: date and time your eyes first opened').fill('2026-12-12T10:30');
    ok(await btn(hr3, 'Save').isDisabled() && /Eyes open can't be after up/.test(await hr3.innerText()), 'eyes open after up is refused with a plain line');
    await finish(ctx, '5e');
  },

  // ───────── Item 3: the Wins tab (his Dec 11 asks) ─────────
  // practice:joy:2026_12 as the app and the consolidator write it today, plus entries that carry the new optional `kind`, `source`, `pred`.
  async '3a wins tab: lists everything, newest first'() {
    console.log('\n[3a. The Wins tab sits beside Practice and lists every win and joy, newest first]');
    const ctx = await openWins();
    const { page } = ctx;
    const nav = await page.locator('nav button').allInnerTexts();
    ok(nav.map(s => s.trim()).join('|').includes('Practice|Wins'), 'the Wins tab is right after Practice → ' + nav.map(s => s.trim()).join('|'));
    const rows = page.locator('[data-nw-win]');
    ok(await rows.count() === 6, 'six entries are shown: his five and the app\'s one seeded joy (the deleted one is not) → ' + await rows.count());
    const whats = (await rows.allInnerTexts()).map(t => (t.match(/TEST[^\n]*/) || [''])[0]).filter(Boolean);
    ok(whats.join(' | ') === 'TEST the meeting did not go badly | TEST stayed calm in the call | TEST sent the form on time | TEST warm tea on the porch | TEST the call was short', 'newest first → ' + whats.join(' | '));
    const kinds = await page.locator('[data-nw-win-kind]').allInnerTexts();
    ok(kinds.slice(0, 5).join('|') === "Didn't come true|Handled well|Win|Joy · Win|Relief", 'kind labels: prediction is "Didn\'t come true", handled is "Handled well", win:true with no kind is Win, no kind is a joy and so a win too (Dec 25) → ' + kinds.join('|'));
    const sources = await page.locator('[data-nw-win-source]').allInnerTexts();
    ok(sources.slice(0, 5).join('|') === 'app|app|mail|app|voice', 'sources: none = app, email shows as mail, voice → ' + sources.join('|'));
    const link = rows.nth(2).locator('a');
    ok(await link.count() === 1 && await link.getAttribute('href') === 'https://mail.example.test/msg/1', 'a win from mail links back to the origin');
    ok(await rows.nth(3).locator('a').count() === 0, 'an entry with no origin link has none');
    ok(await page.locator('[data-nw-win-kind]').nth(0).evaluate(e => e.closest('[data-nw-win]').innerText.includes('Open prediction')), 'a prediction win has "Open prediction"');
    const stored = await cloud(page, 'practice_joy_2026_12');
    ok(JSON.stringify(stored) === JSON.stringify(JOY12), 'reading the tab changed nothing in the joy doc');
    await finish(ctx, '3a');
  },

  async '3b wins tab: filters by kind and by source'() {
    console.log('\n[3b. Filters: by kind, by source, both]');
    const ctx = await openWins();
    const { page } = ctx;
    const shown = async () => (await page.locator('[data-nw-win]').allInnerTexts()).map(t => (t.match(/TEST[^\n]*/) || [''])[0]).filter(Boolean);
    const kindBar = page.locator('[data-nw-wins-kinds]'), srcBar = page.locator('[data-nw-wins-sources]');
    ok((await kindBar.locator('button').allInnerTexts()).join('|') === "All kinds|Joy|Done|Handled well|Progress|Relief|Didn't come true|Win|Humor", 'kind filter lists every kind, and Humor for the joy that "made me laugh" (Dec 22)');
    ok((await srcBar.locator('button').allInnerTexts()).join('|') === 'All sources|app|voice|Brain Dump|mail|Drive|chat|Fireflies|Sheet', 'source filter lists every source');
    await btn(kindBar, 'Handled well').click();
    ok((await shown()).join('|') === 'TEST stayed calm in the call', 'kind: Handled well → one entry');
    await btn(kindBar, 'Joy').click();
    ok((await shown()).join('|') === 'TEST warm tea on the porch', 'kind: Joy → an entry with no kind');
    await btn(kindBar, 'Win').click();
    ok((await shown()).filter(Boolean).join('|') === 'TEST sent the form on time|TEST warm tea on the porch', 'kind: Win → the consolidator win (win: true) and the joy, which counts as one (Dec 25) → ' + (await shown()).join('|'));
    await btn(srcBar, 'voice').click();
    ok((await shown()).length === 0 && /No wins match/.test(await page.locator('[data-nw-wins]').innerText()), 'Win + voice → none, with a plain line');
    await btn(kindBar, 'All kinds').click();
    ok((await shown()).join('|') === 'TEST the call was short', 'source: voice alone');
    await btn(srcBar, 'mail').click();
    ok((await shown()).join('|') === 'TEST sent the form on time', 'source: mail (stored as "email")');
    await btn(srcBar, 'All sources').click();
    ok((await shown()).length === 5 && await page.locator('[data-nw-win]').count() === 6, 'All sources → everything again');
    await finish(ctx, '3b');
  },

  async '3b optional input filters'() {
    const seed = seedWins();
    const inputs = [['fireflies', 'Fireflies'], ['sheet', 'Sheet']];
    const extra = inputs.map(([source, name]) => ({
      id: 'input_' + source, source, what: 'TEST from ' + name, win: true,
      at: '2026-12-12T17:58:00Z', time: '08:58',
    }));
    seed.practice_joy_2026_12.value = JSON.stringify({ ...JOY12, entries: [...JOY12.entries, ...extra] });
    const ctx = await openWins({ seed }), { page } = ctx;
    for (const [, name] of inputs) {
      await btn(page.locator('[data-nw-wins-sources]'), name).click();
      const rows = page.locator('[data-nw-win]');
      ok(await rows.count() === 1 && (await rows.innerText()).includes('TEST from ' + name),
        name + ' filters to the matching entry');
    }
    await finish(ctx, '3b optional sources');
  },

  async '3g wins: overlapping categories and a challenge on its own'() {
    console.log('\n[3g. A source can appear under several categories without duplicating it or treating a challenge as a joy]');
    const seed = seedWins();
    const facets = ['joy', 'win', 'challenge', 'prediction', 'worry', 'rep', 'task', 'event', 'reminder'];
    const mixed = { id: 'joy_multi', what: 'TEST shared   my first song. 💛 ', who: ['Sam'], source: 'voice',
      kind: 'handled', win: true, at: '2026-12-12T18:05:00Z', time: '09:05', facets, pred: JOY12.entries[3].pred, voice: { id: 'test-memo' } };
    const challenge = { id: 'challenge', what: 'TEST the crowd felt overwhelming', at: '2026-12-12T18:00:00Z',
      source: 'chat', kind: 'challenge', facets: ['challenge'] };
    seed.practice_joy_2026_12.value = JSON.stringify({ ...JOY12, entries: [...JOY12.entries, mixed, challenge] });
    const ctx = await openWins({ seed });
    const { page } = ctx;
    const kindBar = page.locator('[data-nw-wins-kinds]'), srcBar = page.locator('[data-nw-wins-sources]');
    const rows = page.locator('[data-nw-win]'), row = rows.filter({ hasText: 'my first song' });
    const current = async () => (await cloud(page, 'practice_joy_2026_12')).entries.find(e => e.id === mixed.id);
    const kinds = await row.locator('[data-nw-win-kind]').innerText();
    ok(await rows.count() === 8 && /Handled well · Joy · Win · Challenge · Prediction · Worry/.test(kinds), 'one row shows its original kind and all categories');
    for (const name of ['Joy', 'Win', 'Challenge', 'Prediction', 'Worry', 'Practice rep', 'Task', 'Event', 'Reminder']) {
      await btn(kindBar, name).click();
      ok(await row.count() === 1, name + ' finds the same entry exactly once');
    }
    await btn(kindBar, "Didn't come true").click();
    ok(await row.count() === 0 && await rows.count() === 1, 'Prediction and Didn’t come true are separate filters');
    await btn(kindBar, 'Challenge').click();
    await btn(srcBar, 'chat').click();
    ok(await rows.count() === 1 && (await rows.locator('[data-nw-win-kind]').innerText()) === 'Challenge', 'a challenge can stand alone and combine with source filtering');
    await btn(srcBar, 'All sources').click();
    await btn(kindBar, 'All kinds').click();
    await btn(row, 'Edit').click();
    await row.getByLabel('Edit win note').fill('TEST I kept going');
    await btn(row, 'Save edit').click();
    await btn(row, 'Edit').waitFor();
    let e = await current();
    ok(e.what === mixed.what && e.myNote === 'TEST I kept going' && JSON.stringify(e.facets) === JSON.stringify(facets) && !('facets' in e.edits[0].from),
      'an unrelated edit preserves exact words and categories');
    await btn(row, 'Edit').click();
    const picks = row.locator('[data-nw-win-facets]');
    await btn(picks, 'Challenge').click();
    await btn(picks, 'Went wrong').click();
    await btn(row, 'Save edit').click();
    await btn(row, 'Edit').waitFor();
    e = await current();
    ok(!e.facets.includes('challenge') && e.facets.includes('went_wrong') && e.win && e.kind === 'handled' && e.what === mixed.what &&
      e.voice.id === 'test-memo' && e.pred.id === mixed.pred.id && e.myNote === 'TEST I kept going' && JSON.stringify(e.edits.at(-1).from.facets) === JSON.stringify(facets),
      'reviewing categories keeps the original tags in history and preserves custom kind, note, words and source links');
    await btn(kindBar, 'Went wrong').click();
    ok(await rows.count() === 1 && await row.count() === 1, 'Went wrong selects the edited row independently of Challenge');
    await wait(page, 750);
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await row.waitFor({ state: 'hidden' });
    ok(JSON.stringify((await current()).facets) === JSON.stringify(facets), 'Undo restores the previous categories');
    await btn(page, 'Practice').click();
    await page.getByRole('tab', { name: 'Joys' }).click();
    await page.locator('[data-pr-joy]').filter({ hasText: 'my first song' }).waitFor();
    ok(await page.locator('[data-pr-joy]').filter({ hasText: challenge.what }).count() === 0, 'the Joys screen leaves out a challenge on its own');
    await page.getByRole('tab', { name: 'History' }).click();
    const history = page.locator('[data-pr-hist-item]').filter({ hasText: challenge.what });
    ok(/Challenge/.test(await history.innerText()) && !/Joy|Win/.test(await history.innerText()), 'History does not call a standalone challenge a joy or a win');
    await btn(history, 'Edit').click();
    ok(await btn(history.locator('[data-nw-win-facets]'), 'Challenge').getAttribute('aria-pressed') === 'true', 'the History editor shows the same categories');
    await btn(history.locator('[data-nw-win-facets]'), 'Challenge').click();
    await btn(history, 'Save edit').click();
    await history.getByText(/Uncategorized/).first().waitFor();
    const cleared = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.id === challenge.id);
    ok(cleared.what === challenge.what && !cleared.win && cleared.kind === 'entry' && !cleared.facets.length && cleared.edits.at(-1).from.kind === 'challenge',
      'removing the last category preserves the words and leaves an uncategorized entry');
    await finish(ctx, '3g');
  },

  async '3h attribution on Wins, Joys and History'() {
    console.log('\n[3h. The same moment shows who spoke without revealing private evidence]');
    const seed = seedWins();
    const examples = [
      ['to_me', 'Said to me'], ['other', 'Someone else'], ['uncertain', 'Who said this?'], ['mine', ''],
    ];
    const entries = examples.map(([attribution], i) => ({
      id: 'attribution_' + i, what: 'TEST moment ' + i, at: '2026-12-12T18:0' + i + ':00Z',
      source: 'email', facets: ['joy', 'win'], win: true,
      consolidator: { attribution, sender: 'TEST hidden sender', quote: 'TEST hidden quote' },
    }));
    seed.practice_joy_2026_12.value = JSON.stringify({ ...JOY12, entries: [...JOY12.entries, ...entries] });
    const ctx = await openWins({ seed });
    const { page } = ctx;
    const check = async (selector, screen) => {
      const cards = page.locator(selector);
      await cards.filter({ hasText: entries[0].what }).waitFor();
      const badges = await Promise.all(entries.map(async e =>
        (await cards.filter({ hasText: e.what }).locator('[data-nw-moment-attribution]').allInnerTexts()).join('|')));
      ok(badges.every((text, i) => text === examples[i][1]), screen + ' distinguishes incoming, other and uncertain words and leaves personal entries unmarked');
      ok(await cards.locator('[data-nw-moment-attribution]').count() === 3 && !/TEST hidden/.test((await cards.allInnerTexts()).join(' ')),
        screen + ' shows no sender or evidence quote and leaves older entries unmarked');
    };
    await check('[data-nw-win]', 'Wins');
    await btn(page, 'Practice').click();
    await page.getByRole('tab', { name: 'Joys' }).click();
    await check('[data-pr-joy]', 'Joys');
    await page.getByRole('tab', { name: 'History' }).click();
    await check('[data-pr-hist-item]', 'History');
    const stored = await cloud(page, 'practice_joy_2026_12');
    ok(entries.every(e => JSON.stringify(stored.entries.find(x => x.id === e.id)) === JSON.stringify(e)), 'viewing attribution leaves the original data unchanged');
    await finish(ctx, '3h');
  },

  async '3c win quick-add'() {
    console.log('\n[3c. Win quick-add: one-tap kind, saved as a joy-doc entry, Brain Dump line "wins: <what> (<kind>)", Saved bar with Undo]');
    const fake = fakeWith([{ text: 'Saturday, Dec 12, 2026', style: 'HEADING_1' }]);
    const ctx = await openWins({ fake });
    const { page } = ctx;
    await btn(page, 'Add a win').click();
    const panel = page.locator('[data-nw-win-add]');
    ok((await panel.locator('[data-nw-win-kindpick] button').allInnerTexts()).join('|') === "Done|Handled well|Progress|Relief|Didn't come true|Win", 'the picker has the six kinds');
    ok(await btn(panel, 'Save win').isDisabled(), 'Save is off until there are words');
    await panel.getByLabel('What was the win').fill('TEST fixed the leaky tap');
    await btn(panel, 'Handled well').click();
    ok(await btn(panel, 'Handled well').getAttribute('aria-pressed') === 'true', 'one tap picks the kind');
    await btn(panel, 'Save win').click();
    await wait(page, 1800);
    const doc = await cloud(page, 'practice_joy_2026_12');
    const e = doc.entries.find(x => x.what === 'TEST fixed the leaky tap');
    ok(!!e && e.kind === 'handled' && e.source === 'app' && /^joy_/.test(e.id) && !!e.bd && !!e.happenedAt, 'saved in practice:joy:<month> with kind "handled", source "app", a joy_ id and its Brain Dump id → ' + JSON.stringify(e));
    ok(doc.entries.length === JOY12.entries.length + 1 && JOY12.entries.every(o => JSON.stringify(doc.entries.find(x => x.id === o.id)) === JSON.stringify(o)), 'every older entry is exactly as it was (nothing moved)');
    const caps = (await cloud(page, 'dump_captures_2026_12'));
    const c = caps && caps.entries.find(x => x.id === e.bd);
    ok(!!c && c.tag === 'wins:' && c.text === 'TEST fixed the leaky tap (handled)', 'the capture is wins: "<what> (handled)" → ' + JSON.stringify(c && { tag: c.tag, text: c.text }));
    const bar = await page.locator('[data-nw-savedbar]').innerText().catch(() => '');
    ok(/Saved/.test(bar) && /Undo/.test(bar) && /Add note/.test(bar), 'the Saved bar says Saved, with Add note and Undo → ' + bar.replace(/\n/g, ' '));
    ok(await page.locator('[data-nw-win]').first().innerText().then(t => /TEST fixed the leaky tap/.test(t) && /Handled well/.test(t)), 'it is at the top of the list');
    ok(JSON.stringify(await page.evaluate(() => window.nwBrainDump.shape("TEST fixed the leaky tap (handled)", 'wins:'))) .includes('(handled)'), 'the Doc line keeps the tag and the kind');
    // Undo takes it away, and its not-yet-sent line.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    const after = await cloud(page, 'practice_joy_2026_12');
    ok(after.entries.filter(x => !x.deleted).length === JOY12.entries.filter(x => !x.deleted).length && !after.entries.some(x => x.what === 'TEST fixed the leaky tap' && !x.deleted), 'Undo removes exactly that entry → ' + JSON.stringify(after.entries.filter(x => /leaky/.test(x.what || '') || x.id === e.id)));
    ok(docTexts(fake).some(x => /^wins: TEST fixed the leaky tap \(handled\) \(from Nikhil's World, \d+:\d\d [AP]M\)$/.test(x)), 'it was sent to the Doc as one line "wins: <what> (handled)" + the stamp → ' + docTexts(fake).join(' | ').slice(0, 200));
    ok(docTexts(fake).some(x => /leaky tap/.test(x)), 'a line already in the Doc stays after Undo (the app never removes it)');
    // A Joy from the Joy button is unchanged: no kind, tag joy:.
    await page.locator('[data-nw-quick="joy"]').click();
    await page.getByLabel('What happened').fill('TEST ate lunch outside');
    await btn(page.locator('[data-nw-joy]'), 'Save joy').click();
    await wait(page, 1500);
    const j = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.what === 'TEST ate lunch outside');
    const jc = (await cloud(page, 'dump_captures_2026_12')).entries.find(x => x.id === j.bd);
    ok(!!j && !('kind' in j) && !('source' in j) && jc.tag === 'joy:' && jc.text === 'TEST ate lunch outside', 'a joy from the Joy button is saved exactly as before (no kind, no source, joy: line)');
    ok(await page.locator('[data-nw-win]').filter({ hasText: 'TEST ate lunch outside' }).locator('[data-nw-win-kind]').innerText() === 'Joy · Win', 'and it shows on the Wins tab as a joy that is a win too');
    await finish(ctx, '3c');
  },

  async '3d wins: edit kind, source, time, note'() {
    console.log('\n[3d. Kind and source can be changed afterward, with date, time and a note; Undo puts it back]');
    const ctx = await openWins();
    const { page } = ctx;
    const row = page.locator('[data-nw-win]').filter({ hasText: 'TEST stayed calm in the call' });
    await btn(row, 'Edit').click();
    ok(await row.getByLabel('Edit win date and time').count() === 1 && await row.getByLabel('Edit win note').count() === 1, 'the edit has date and time and a note');
    await btn(row.locator('[data-nw-win-kindpick]'), 'Progress').click();
    await row.getByLabel('Edit win source').selectOption('chat');
    await row.getByLabel('Edit win note').fill('TEST said it out loud');
    await btn(row, 'Save edit').click();
    await wait(page, 1500);
    let e = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.id === 'joy_c');
    ok(e.kind === 'progress' && e.source === 'chat' && e.myNote === 'TEST said it out loud' && e.what === 'TEST stayed calm in the call', 'kind, source and note are saved → ' + JSON.stringify({ k: e.kind, s: e.source, n: e.myNote }));
    ok(Array.isArray(e.edits) && e.edits.length === 1 && e.edits[0].from.kind === 'handled' && e.edits[0].from.source === 'app', 'the earlier values are kept in edits → ' + JSON.stringify(e.edits));
    ok(await page.locator('[data-nw-win]').filter({ hasText: 'TEST stayed calm in the call' }).locator('[data-nw-win-kind]').innerText() === 'Progress', 'the row shows Progress');
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/Saved/.test(bar) && /Undo/.test(bar), 'the Saved bar shows after the edit');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    e = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.id === 'joy_c');
    ok(e.kind === 'handled' && e.source === 'app' && !e.myNote, 'Undo puts kind, source and note back');
    // An old consolidator win: its source is kept as it is unless he changes it; changing the kind alone does not write a source.
    const row2 = page.locator('[data-nw-win]').filter({ hasText: 'TEST sent the form on time' });
    await btn(row2, 'Edit').click();
    await btn(row2.locator('[data-nw-win-kindpick]'), 'Done').click();
    await btn(row2, 'Save edit').click();
    await wait(page, 1500);
    const w = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.id === 'joy_b');
    ok(w.kind === 'done' && w.source === 'email' && w.win === true && w.consolidator.link === 'https://mail.example.test/msg/1', 'an old win keeps source "email", win: true and its link when only the kind changes → ' + JSON.stringify({ k: w.kind, s: w.source }));
    const caps = await cloud(page, 'dump_captures_2026_12');
    const c = caps.entries.find(x => x.id === 'd_winb');
    ok(c.text === 'TEST sent the form on time (done)' && c.tag === 'wins:' && c.status === 'device', 'its Brain Dump line (not sent yet) follows the kind → ' + c.text);
    // A joy (no kind) given a kind moves its line from joy: to wins:.
    const row3 = page.locator('[data-nw-win]').filter({ hasText: 'TEST warm tea on the porch' });
    await btn(row3, 'Edit').click();
    await btn(row3.locator('[data-nw-win-kindpick]'), 'Relief').click();
    await btn(row3, 'Save edit').click();
    await wait(page, 1500);
    const caps3 = await cloud(page, 'dump_captures_2026_12');
    const c3 = caps3.entries.find(x => x.id === 'd_joya');
    ok(c3.tag === 'wins:' && c3.text === 'TEST warm tea on the porch (relief)', 'a joy given a kind becomes a wins: line → ' + JSON.stringify({ t: c3.tag, x: c3.text }));
    await finish(ctx, '3d');
  },

  async '3e prediction win opens its prediction'() {
    console.log('\n[3e. A prediction win opens its prediction]');
    const ctx = await openWins();
    const { page } = ctx;
    const row = page.locator('[data-nw-win]').filter({ hasText: 'TEST the meeting did not go badly' });
    await btn(row, 'Open prediction').click();
    await wait(page, 600);
    const t = await row.innerText();
    ok(/TEST the meeting will go badly/.test(t) && /TEST it was fine/.test(t) && /didn't/.test(t), 'it shows what he predicted, what happened and the result → ' + t.replace(/\n/g, ' | ').slice(0, 300));
    await btn(row, 'Close prediction').click();
    ok(!/TEST the meeting will go badly/.test(await row.innerText()), 'it closes again');
    // Linking: a prediction win can be pointed at a prediction afterward.
    const row2 = page.locator('[data-nw-win]').filter({ hasText: 'TEST the call was short' });
    await btn(row2, 'Edit').click();
    await btn(row2.locator('[data-nw-win-kindpick]'), "Didn't come true").click();
    const sel = row2.getByLabel('Which prediction');
    ok(await sel.count() === 1, 'choosing "Didn\'t come true" offers the predictions');
    await sel.selectOption({ index: 1 });
    await btn(row2, 'Save edit').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.id === 'joy_e');
    ok(e.kind === 'prediction' && e.pred && e.pred.id === 'e_pred1' && e.pred.day === '2026-12-09', 'kind and the prediction link are saved → ' + JSON.stringify({ k: e.kind, p: e.pred }));
    ok(await page.locator('[data-nw-win]').filter({ hasText: 'TEST the call was short' }).getByRole('button', { name: 'Open prediction', exact: true }).count() === 1, 'and it now has "Open prediction"');
    await finish(ctx, '3e');
  },

  async '3f other screens stay as they were'() {
    console.log('\n[3f. Joy button, Joys screen, Wins & Direction and the wins: tag are unchanged]');
    const ctx = await openWins();
    const { page } = ctx;
    ok(await page.locator('[data-nw-quick="joy"]').count() === 1 && (await page.locator('[data-nw-quickbar] button').allInnerTexts()).join('|') === 'Joy|Went wrong|Predict|Dump|Feedback|Stuck', 'the quick row is unchanged');
    await page.getByRole('button', { name: 'Kaizen', exact: true }).click();
    await wait(page, 600);
    await page.getByRole('button', { name: 'Arc', exact: true }).click();
    await wait(page, 800);
    ok(await page.getByRole('button', { name: /Wins & Direction/ }).count() >= 1, 'the older Wins & Direction screen (Arc tab) is still there');
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'Joys' }).click();
    await wait(page, 800);
    const joys = await page.locator('[data-pr-joy]').allInnerTexts();
    ok(joys.length === 6 && joys.some(j => /TEST sent the form on time/.test(j)) && !joys.some(j => /Handled well|Didn't come true/.test(j)), 'the Joys screen lists the same six entries with no kind labels → ' + joys.length);
    // The wins: tag works as before: one paragraph per typed line, stamp once at the end.
    const shape = await page.evaluate(() => window.nwBrainDump.shape('TEST one\nTEST two', 'wins:', new Date('2026-12-12T20:00:00Z')));
    ok(shape.paras.length === 2 && shape.paras[0] === 'wins: TEST one' && /^wins: TEST two \(from Nikhil's World, 11:00 AM\)$/.test(shape.paras[1]), 'wins: still gives one paragraph per line → ' + JSON.stringify(shape.paras));
    // A done kind ends its line with "(done)": the stamp goes after it, not before it.
    const s2 = await page.evaluate(() => window.nwBrainDump.shape('TEST finished it (done)', 'wins:', new Date('2026-12-12T20:00:00Z')));
    ok(s2.paras.length === 1 && s2.paras[0] === "wins: TEST finished it (done) (from Nikhil's World, 11:00 AM)", 'a win of kind done keeps "(done)" last-but-the-stamp → ' + JSON.stringify(s2.paras));
    await finish(ctx, '3f');
  },

  // ───────── Codex review of commit 1dc4ba3: six bugs, each with a test that failed before its fix ─────────
  async '6a shrink: a table between the capture\'s paragraphs is never deleted (24c1zd)'() {
    console.log('\n[6a. 24c1zd: A, B, C sent; he put a table between B and C in the Doc; editing down to A must not delete the table]');
    const TABLE = 'TABLE-CELL-XY';                                        // 13 characters + its end = 14 indices, as in the review's repro
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST A' }, { text: 'task: TEST B' }, { text: TABLE, table: true }, { text: `task: TEST C ${STAMP}` }];
    const orig = paras.map(p => p.text);
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST A\nTEST B\nTEST C', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    await editText(page, histRow(page, 'TEST A'), 'TEST A');
    const docWrites = fake.writes.filter(w => w.api === 'docs');
    ok(fake.doc.paras.some(p => p.table && p.text === TABLE), 'the table is still in the Doc');
    ok(JSON.stringify(docTexts(fake)) === JSON.stringify(orig), 'the Doc is exactly as it was → ' + JSON.stringify(docTexts(fake)));
    ok(docWrites.length === 0 && forbidden(fake) === 0, 'nothing was written to the Doc, and no range that reaches the table was even sent → ' + JSON.stringify(docWrites.map(w => [w.kind, w.range || w.reason])));
    const c = await capOf(page, 'd_test1');
    ok(c.text === 'TEST A' && c.docEdit && c.docEdit.status === 'not-changed' && /next to each other/.test(c.docEdit.why || ''), 'the app copy is edited and the capture says why the Doc was left alone → ' + JSON.stringify(c.docEdit));
    ok(/Brain Dump Doc copy was not changed/.test(await histRow(page, 'TEST A').innerText()), 'History says the Doc copy was not changed');
    await finish(ctx, '6a');
    // A table somewhere else in the Doc does not stop an ordinary shrink.
    const paras2 = [{ text: HEAD, style: 'HEADING_1' }, { text: TABLE, table: true }, { text: 'task: TEST A' }, { text: 'task: TEST B' }, { text: `task: TEST C ${STAMP}` }];
    const fake2 = fakeWith(paras2);
    const ctx2 = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST A\nTEST B\nTEST C', tag: 'task:' })]), token: true, google: fake2.handler });
    await editText(ctx2.page, histRow(ctx2.page, 'TEST A'), 'TEST A');
    ok(JSON.stringify(docTexts(fake2)) === JSON.stringify([HEAD, TABLE, `task: TEST A ${STAMP}`]) && forbidden(fake2) === 0, 'a table above the capture is left alone and the shrink still happens → ' + JSON.stringify(docTexts(fake2)));
    await finish(ctx2, '6a (table elsewhere)');
  },

  async '6b wins: Remove then Undo sends the waiting line after all (Wins)'() {
    console.log('\n[6b. Wins: a win added while signed out is removed, then Undo; after signing in, its Brain Dump line must go to the Doc]');
    const fake = fakeWith([{ text: 'Saturday, Dec 12, 2026', style: 'HEADING_1' }]);
    const ctx = await openPage({ now: '2026-12-12T09:50:00', fakeFirestore: seedWins(), google: fake.handler, googleStub: true });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Wins', exact: true }).click().catch(() => {});
    await wait(page, 1200);
    await btn(page, 'Add a win').click();
    const panel = page.locator('[data-nw-win-add]');
    await panel.getByLabel('What was the win').fill('TEST fixed the leaky tap');
    await btn(panel, 'Handled well').click();
    await btn(panel, 'Save win').click();
    await wait(page, 1600);
    const bdOf = async () => (await cloud(page, 'practice_joy_2026_12')).entries.find(x => x.what === 'TEST fixed the leaky tap').bd;
    const bd = await bdOf();
    const capNow = async () => (await cloud(page, 'dump_captures_2026_12')).entries.find(x => x.id === bd);
    ok((await capNow()).status === 'device', 'signed out: the line waits (status "device")');
    ok(!docTexts(fake).some(t => /leaky tap/.test(t)), 'and is not in the Doc yet');
    const row = page.locator('[data-nw-win]').filter({ hasText: 'TEST fixed the leaky tap' });
    await btn(row, 'Remove').click();
    await wait(page, 1400);
    ok(await page.locator('[data-nw-win]').filter({ hasText: 'TEST fixed the leaky tap' }).count() === 0, 'Remove: the win is gone from the list');
    ok((await capNow()).status === 'removed', 'Remove: its waiting line is taken back (status "removed")');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1600);
    ok(await page.locator('[data-nw-win]').filter({ hasText: 'TEST fixed the leaky tap' }).count() === 1, 'Undo: the win is back in the list');
    const back = await capNow();
    ok(back.status === 'device' && back.text === 'TEST fixed the leaky tap (handled)', 'Undo: the line is back to the status it had, waiting to send → ' + JSON.stringify({ status: back.status, text: back.text }));
    await page.evaluate(() => window.nwGoogle.connect());
    await wait(page, 2400);
    ok(docTexts(fake).some(t => /^wins: TEST fixed the leaky tap \(handled\) \(from Nikhil's World, \d+:\d\d [AP]M\)$/.test(t)), 'signed in: the line goes to the Brain Dump Doc → ' + docTexts(fake).join(' | ').slice(0, 200));
    ok((await capNow()).status === 'sent', 'and the capture is "sent"');
    // A line that had already been sent is not touched by Remove or Undo (the Doc is never edited).
    await finish(ctx, '6b');
  },

  async '6i Joy: Remove then Undo restores the waiting line'() { await checkRemoveUndoLine('joy'); },
  async '6i Went wrong: Remove then Undo restores the waiting line'() { await checkRemoveUndoLine('wrong'); },

  async '6c one task: "All one task" is one task whatever the length (bappsk)'() {
    console.log('\n[6c. bappsk: 13 short lines pasted under task: and kept as one task are one paragraph, never a paste; the choice can be switched later]');
    const lines13 = Array.from({ length: 13 }, (_, i) => `TEST l${i + 1}`);
    const block = lines13.join('\n');
    const long = Array.from({ length: 4 }, (_, i) => `TEST long ${i + 1} ` + 'word '.repeat(90)).join('\n');
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]) });
    const shape = (text, one) => ctx.page.evaluate(([t, o]) => window.nwBrainDump.shape(t, 'task:', new Date('2026-11-29T22:18:00.000Z'), undefined, false, o), [text, one]);
    let sh = await shape(block, true);
    ok(sh.paste === null && sh.paras.length === 1 && sh.paras[0] === `task: ${lines13.join(VT)} ${STAMP}`, '13 lines + "All one task": one paragraph, no paste → ' + JSON.stringify(sh).slice(0, 160));
    sh = await shape(long, true);
    ok(long.length > 1500 && sh.paste === null && sh.paras.length === 1 && !/paste:/.test(sh.paras[0]), 'over 1,500 characters + "All one task": still one paragraph, no paste (' + long.length + ' characters)');
    sh = await shape(block, false);
    ok(sh.paste === null && sh.paras.length === 13, '"Each line a task" is still one paragraph per line');
    sh = await shape(long.replace(/\n/g, ' '), false);
    ok(sh.paste === null && sh.paras.length === 1, 'a task of one long line is still one paragraph');
    await finish(ctx, '6c (shape)');
    // The whole path: paste, keep one task, send, then switch to each line a task.
    const fake = fakeWith([{ text: 'Monday, Nov 30, 2026', style: 'HEADING_1' }]);
    const ctx2 = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx2;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 800);
    const box = page.getByLabel('Brain Dump text');
    await btn(page, 'task:').click();
    await box.click();
    await page.evaluate((t) => navigator.clipboard.writeText(t), block);
    await page.keyboard.press('ControlOrMeta+V');
    await wait(page, 400);
    const split = page.locator('[data-nw-dump-split]');
    ok(await btn(split, 'All one task').getAttribute('aria-pressed') === 'true', 'the paste defaults to "All one task"');
    await btn(page, 'Send').click();
    await wait(page, 1800);
    let paras = docTexts(fake);
    ok(paras.length === 2 && paras[1].startsWith('task: TEST l1' + VT + 'TEST l2' + VT) && paras[1].includes(VT + 'TEST l13 (from Nikhil'), 'the Doc: one task paragraph with all 13 lines, no pointer line → ' + JSON.stringify(paras).slice(0, 200));
    ok(!paras.some(t => /paste: /.test(t)) && !fake.docByTitle('Brain Dump Pastes Nov 2026'), 'no paste summary, no Pastes doc');
    let c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(c.taskSplit === 'one' && !c.pasted && c.status === 'sent', 'the capture is one task and was not sent as a paste → ' + JSON.stringify({ taskSplit: c.taskSplit, pasted: c.pasted, status: c.status }));
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'History' }).click();
    await page.locator('#pr-hist-date').fill('2026-11-30');
    await wait(page, 1200);
    const row = histRow(page, 'TEST l1');
    await btn(row, 'Edit').click();
    await btn(row.locator('[data-nw-dump-split]'), 'Each line a task').click();
    await btn(row, 'Save edit').click();
    await wait(page, 2000);
    paras = docTexts(fake);
    ok(paras.length === 14 && paras[1] === 'task: TEST l1' && paras[13].startsWith('task: TEST l13 (from Nikhil'), 'Each line a task: the Doc now has 13 task paragraphs → ' + JSON.stringify(paras).slice(0, 220));
    c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(c.docEdit && c.docEdit.status === 'sent' && !c.taskSplit, 'the capture records the Doc was changed (not "this capture is a paste") → ' + JSON.stringify(c.docEdit && { status: c.docEdit.status, why: c.docEdit.why }));
    ok(forbidden(fake) === 0, 'no forbidden write');
    await finish(ctx2, '6c');
  },

  async '6d waking: editing Up keeps wake.upAt and wake.minutesBetween in step (5v9gbh)'() {
    console.log('\n[6d. 5v9gbh: Up logged 9:46, corrected to 9:50 in History: History must not show 9:50 next to "09:42 to 09:46"]');
    const ctx = await openWaking12({ doc: false });
    const { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    await box.getByLabel('Up: when did you get up?').fill('2026-12-12T09:46');
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const entry = async () => (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    const e0 = await entry();
    ok(/^2026-12-12T18:46/.test(e0.wake.upAt) && e0.wake.minutesBetween === 3.3, 'logged: wake.upAt 9:46 and 3.3 minutes → ' + JSON.stringify({ upAt: e0.wake.upAt, min: e0.wake.minutesBetween }));
    let hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr, 'Edit').click();
    await hr.getByLabel('Up: date and time you got up').fill('2026-12-12T09:50');
    await btn(hr, 'Save').click();
    await wait(page, 2400);
    const e1 = await entry();
    ok(/^2026-12-12T18:50/.test(e1.happenedAt) && e1.time === '09:50' && e1.minutesEyesToUp === 68, 'happenedAt, time and minutesEyesToUp follow (as before) → ' + JSON.stringify({ happenedAt: e1.happenedAt, time: e1.time, min: e1.minutesEyesToUp }));
    ok(/^2026-12-12T18:50/.test(e1.wake.upAt) && e1.wake.minutesBetween === 7.3, 'wake.upAt is 9:50 and wake.minutesBetween is 7.3 (from 9:42:40) → ' + JSON.stringify({ upAt: e1.wake.upAt, min: e1.wake.minutesBetween }));
    ok(e1.wake.startedAt === e0.wake.startedAt && JSON.stringify(e1.wake.steps) === JSON.stringify(e0.wake.steps), 'the rest of the waking record is untouched');
    hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    const t = await hr.innerText();
    ok(/Up \(when you got up\): 9:50 AM/.test(t) && /Waking flow 09:42 to 09:50 · 7\.3 min/.test(t) && !/09:42 to 09:46/.test(t), 'History shows 9:50 everywhere → ' + t.split('\n').filter(l => /Up \(|Waking flow/.test(l)).join(' | '));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 2200);
    const e2 = await entry();
    ok(JSON.stringify(e2.wake) === JSON.stringify(e0.wake) && e2.happenedAt === e0.happenedAt, 'Undo puts all of it back → ' + JSON.stringify({ upAt: e2.wake.upAt, min: e2.wake.minutesBetween }));
    await finish(ctx, '6d');
  },

  async '6e waking: a date-only edit moves its Brain Dump line too (5v9gbh)'() {
    console.log('\n[6e. 5v9gbh: a waking entry moved from Dec 12 to Dec 11 with the same clock times: its capture follows (day and happenedAt)]');
    const ctx = await openWaking12({ doc: false });
    const { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    await box.getByLabel('Up: when did you get up?').fill('2026-12-12T09:46');
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    const wakeCap = async () => (await cloud(page, 'dump_captures_2026_12')).entries.filter(c => c.tag === 'waking:')[0];
    const c0 = await wakeCap();
    ok(!!c0 && c0.day === '2026-12-12' && /^2026-12-12T18:46/.test(c0.happenedAt), 'logged: the capture is on Dec 12 at 9:46 → ' + JSON.stringify(c0 && { day: c0.day, happenedAt: c0.happenedAt }));
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    await btn(hr, 'Edit').click();
    await hr.getByLabel('Eyes open: date and time your eyes first opened').fill('2026-12-11T08:42');
    await hr.getByLabel('Up: date and time you got up').fill('2026-12-11T09:46');
    await btn(hr, 'Save').click();
    await wait(page, 2600);
    const moved = (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(!!moved && /^2026-12-11T18:46/.test(moved.happenedAt) && moved.time === '09:46', 'the entry is dated Dec 11 now, same clock times → ' + JSON.stringify(moved && { happenedAt: moved.happenedAt, time: moved.time }));
    ok(moved.wake.minutesBetween === 3.3 && /^2026-12-11T18:42:40/.test(moved.wake.startedAt) && /^2026-12-11T18:46/.test(moved.wake.upAt), 'the flow record moved a day with Up: it starts Dec 11 9:42:40, Up 9:46, 3.3 minutes, never negative → ' + JSON.stringify({ startedAt: moved.wake.startedAt, upAt: moved.wake.upAt, min: moved.wake.minutesBetween }));
    ok(moved.wake.steps.every(st => !st.shownAt || /^2026-12-11T/.test(st.shownAt)), 'and so did each step\'s time');
    const c1 = await wakeCap();
    ok(c1.id === c0.id && c1.text === c0.text, 'the same capture, same words (the line has no date in it)');
    ok(c1.day === '2026-12-11' && /^2026-12-11T18:46/.test(c1.happenedAt), 'the capture is on Dec 11 now: day and happenedAt → ' + JSON.stringify({ day: c1.day, happenedAt: c1.happenedAt }));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 2400);
    const c2 = await wakeCap();
    ok(c2.day === '2026-12-12' && c2.happenedAt === c0.happenedAt, 'Undo: the capture is back on Dec 12 → ' + JSON.stringify({ day: c2.day, happenedAt: c2.happenedAt }));
    await finish(ctx, '6e');
  },

  async '6f done marks: only real tags are skipped, so "laundry: Done" is done'() {
    console.log('\n[6f. Done marks: a word and a colon is task text, not a tag; task:, note:, done:, class:, stagecraft:, geog:, work:, life:, private: are tags]');
    const ctx = await openPage({ now: NOW });
    const { page } = ctx;
    const split = (s) => page.evaluate((x) => window.nwBrainDump.doneSplit(x), s);
    const yes = ['laundry: Done', 'task: laundry: Done', 'laundry: done', 'Laundry:Done', 'task: wins: laundry: Done', 'buy milk: done', 'work: laundry: done', 'private: dentist: Done.',
      ...['task', 'note', 'done', 'class', 'stagecraft', 'geog', 'work', 'life', 'private'].map(t => `${t}: buy milk - Done`)];
    const no = ['task: done', 'note: done', 'work: private: done', 'done: Done', 'life:   done', 'task: laundry:', 'wins: done'];
    for (const s of yes) ok((await split(s)) !== null, `done: "${s}"`);
    for (const s of no) ok((await split(s)) === null, `not done: "${s}"`);
    let d = await split('task: laundry: Done');
    ok(d && d.head === 'task: laundry' && /done/i.test(d.mark), 'the head keeps the tag and the word: "task: laundry" → ' + JSON.stringify(d));
    d = await split('laundry: Done');
    ok(d && d.head === 'laundry', 'a leading word and colon with no tag: the head is "laundry" → ' + JSON.stringify(d));
    const sh = await page.evaluate(() => window.nwBrainDump.shape('laundry: Done', 'task:', new Date('2026-11-29T22:18:00.000Z')).paras);
    ok(sh.length === 1 && sh[0] === `task: laundry ${STAMP}: Done`, 'the stamp goes before the mark on the line the app writes → ' + JSON.stringify(sh));
    await finish(ctx, '6f');
  },

  async '6g shrink: a photo added in the Doc to a line that would go is never cut'() {
    console.log('\n[6g. Codex review: A and B sent; he put a photo at the end of B in the Doc; editing down to A must not delete the photo]');
    const IMG = '￼';                                                 // stands for the inline photo: one index, no text
    const paras = [{ text: HEAD, style: 'HEADING_1' }, { text: 'task: TEST A' }, { text: `task: TEST B ${STAMP}${IMG}`, image: true }];
    const fake = fakeWith(paras);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST A\nTEST B', tag: 'task:' })]), token: true, google: fake.handler });
    const { page } = ctx;
    await editText(page, histRow(page, 'TEST A'), 'TEST A');
    ok(fake.doc.paras.length === 3 && fake.doc.paras[2].image && forbidden(fake) === 0 && fake.writes.filter(w => w.api === 'docs').length === 0, 'the photo line is still there and nothing was written to the Doc → ' + JSON.stringify(docTexts(fake)));
    const c = await capOf(page, 'd_test1');
    ok(c.text === 'TEST A' && c.docEdit && c.docEdit.status === 'not-changed' && /photo/.test(c.docEdit.why || ''), 'the capture says why the Doc was left alone → ' + JSON.stringify(c.docEdit));
    await finish(ctx, '6g');
    // A rewrite of a line that holds a photo is refused too; a photo in a line that stays as it is does not stop the edit.
    const fake2 = fakeWith([{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST A${IMG}`, image: true }, { text: `task: TEST B ${STAMP}${IMG}`, image: true }]);
    const ctx2 = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST A\nTEST B', tag: 'task:' })]), token: true, google: fake2.handler });
    await editText(ctx2.page, histRow(ctx2.page, 'TEST A'), 'TEST A\nTEST B changed');
    ok(forbidden(fake2) === 0 && fake2.writes.filter(w => w.api === 'docs').length === 0 && fake2.doc.paras.every(p => !p.text.includes('changed')), 'rewriting a line that holds a photo is refused → ' + JSON.stringify(docTexts(fake2)));
    await finish(ctx2, '6g (rewrite)');
    const fake3 = fakeWith([{ text: HEAD, style: 'HEADING_1' }, { text: `task: TEST A${IMG}`, image: true }, { text: 'task: TEST B' }, { text: `task: TEST C ${STAMP}` }]);
    const ctx3 = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST A\nTEST B\nTEST C', tag: 'task:' })]), token: true, google: fake3.handler });
    await editText(ctx3.page, histRow(ctx3.page, 'TEST A'), 'TEST A\nTEST B');
    ok(forbidden(fake3) === 0 && JSON.stringify(docTexts(fake3)) === JSON.stringify([HEAD, `task: TEST A${IMG}`, `task: TEST B ${STAMP}`]), 'a photo in a line that is not changed stays, and the shrink still happens → ' + JSON.stringify(docTexts(fake3)));
    await finish(ctx3, '6g (untouched photo line)');
  },

  async '6h waking: correcting Up to the next day, or before the flow started, never gives negative minutes'() {
    console.log('\n[6h. Codex review of 5v9gbh: the flow record follows a date correction either way; Up before the flow started has no minutes]');
    const ctx = await openWaking12({ doc: false });
    const { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    await box.getByLabel('Up: when did you get up?').fill('2026-12-12T09:46');
    await btn(box, 'Log it').click();
    await wait(page, 2200);
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const entry = async () => (await cloud(page, 'practice_log_2026_12_12')).entries.find(x => x.practiceId === 'waking-ladder');
    const hrow = () => page.locator('[data-pr-hist-item]').filter({ hasText: 'Eyes open (the first time your eyes opened)' }).first();
    const e0 = await entry();
    // Up to the next day (Dec 13), same clock times.
    let hr = hrow();
    await btn(hr, 'Edit').click();
    await hr.getByLabel('Eyes open: date and time your eyes first opened').fill('2026-12-13T08:42');
    await hr.getByLabel('Up: date and time you got up').fill('2026-12-13T09:46');
    await btn(hr, 'Save').click();
    await wait(page, 2600);
    let e = await entry();
    ok(e.wake.minutesBetween === 3.3 && /^2026-12-13T18:42:40/.test(e.wake.startedAt) && /^2026-12-13T18:46/.test(e.wake.upAt), 'next day: the flow record moves with Up, 3.3 minutes → ' + JSON.stringify({ startedAt: e.wake.startedAt, upAt: e.wake.upAt, min: e.wake.minutesBetween }));
    ok(e.wake.steps.every(st => !st.shownAt || /^2026-12-13T/.test(st.shownAt)), 'and so do the step times');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 2200);
    e = await entry();
    ok(JSON.stringify(e.wake) === JSON.stringify(e0.wake), 'Undo gives back the flow record exactly');
    // Up earlier than the flow's start, the same day: no negative minutes.
    hr = hrow();
    await btn(hr, 'Edit').click();
    await hr.getByLabel('Up: date and time you got up').fill('2026-12-12T09:30');
    await btn(hr, 'Save').click();
    await wait(page, 2600);
    e = await entry();
    ok(/^2026-12-12T18:30/.test(e.wake.upAt) && e.wake.minutesBetween === null && e.wake.startedAt === e0.wake.startedAt, 'Up before the flow started: Up follows, the minutes are empty, the start stays → ' + JSON.stringify({ upAt: e.wake.upAt, min: e.wake.minutesBetween }));
    ok(!/-\d/.test(await hrow().innerText().then(t => (t.match(/Waking flow[^\n]*/) || [''])[0])), 'History shows no negative number');
    await finish(ctx, '6h');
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
if (require.main === module) main();
module.exports = { checks };
