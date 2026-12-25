// Dec 25, 2026 build (app), two pieces of his feedback: the days without a wake-up on Home, each one tap away from being entered (Dec 22), and an
// edit of a paste that changes the Docs too (Dec 23: "huh?? why? fix").
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-app-test.js [days|half|paste|older|hand|grow]
// The fake Firestore from p1-check.js runs the real window.storage; every Google request is answered by google-fake.js. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const tab = (page, name) => page.getByRole('button', { name, exact: true }).click();

// ── Days ── now is Tue, Dec 22, 2:00 PM in Anchorage. The last 14 days are Dec 21 back to Dec 8.
const NOW = '2026-12-22T14:00:00';
const FLOW = [{ text: 'TEST Sit up.' }, { text: 'TEST Turn the lamp on.' }];
const wake = (day, hm, more = {}) => ({ id: `e_${day}`, at: `2026-12-${day}T18:00:00.000Z`, u: 1, happenedAt: new Date(`2026-12-${day}T${hm}:00-09:00`).toISOString(), time: hm, practiceId: 'waking-ladder', level: 4, source: 'app-waking', note: 'Up.', wake: { steps: [] }, ...more });
const logs = (skip = []) => {
  const o = {};
  for (let d = 5; d <= 21; d++) if (!skip.includes(d)) { const day = String(d).padStart(2, '0'); o[`practice:log:2026_12_${day}`] = { date: `2026-12-${day}`, entries: [wake(day, '07:30')] }; }
  return o;
};
const seedDays = (more = {}, skip) => {
  const pb = JSON.parse(F.base()['practice:playbook']);
  pb.practices.push({ id: 'wake-sequence', cat: 'wake', name: 'Wake sequence', status: 'active', stage: 'pre4', when: 'In bed', steps: [], flow: FLOW });
  return asDocs({ ...F.base(), 'practice:playbook': pb, ...logs(skip), ...more });
};
const DAYS = {
  // Dec 20: nothing. Dec 19: only "Going back to sleep". Dec 18: the quick log. Dec 17: level 2 only. Dec 16: its wake-up was moved to Dec 15 (which has
  // no other). Dec 14: its wake-up lives in Dec 5's doc. Dec 13: logged in another time zone, so its moment falls on Dec 12 here.
  'practice:log:2026_12_19': { date: '2026-12-19', entries: [wake('19', '07:30', { source: 'app-waking-sleep', level: undefined, wake: undefined })] },
  'practice:log:2026_12_18': { date: '2026-12-18', entries: [wake('18', '07:30', { source: 'app', wake: undefined })] },
  'practice:log:2026_12_17': { date: '2026-12-17', entries: [wake('17', '07:30', { source: 'app', level: 2, wake: undefined })] },
  'practice:log:2026_12_16': { date: '2026-12-16', entries: [wake('16', '07:30', { happenedAt: '2026-12-15T16:30:00.000Z', edits: [{ at: '2026-12-16T20:00:00.000Z', field: 'happenedAt', from: '2026-12-16T16:30:00.000Z', to: '2026-12-15T16:30:00.000Z' }] })] },
  'practice:log:2026_12_05': { date: '2026-12-05', entries: [wake('05', '07:30'), wake('05', '07:30', { id: 'e_far', happenedAt: '2026-12-14T16:30:00.000Z', edits: [{ at: '2026-12-15T20:00:00.000Z', field: 'happenedAt', from: '2026-12-05T16:30:00.000Z', to: '2026-12-14T16:30:00.000Z' }] })] },
  'practice:moved:2026_12': { month: '2026_12', entries: [{ id: 'practice:log:2026_12_05#e_far#happenedAt', key: 'practice:log:2026_12_05', entryId: 'e_far', field: 'happenedAt', day: '2026-12-14', u: 1 }] },
  'practice:log:2026_12_13': { date: '2026-12-13', entries: [wake('13', '07:00', { happenedAt: '2026-12-13T01:30:00.000Z' })] },
};
const chips = async (page) => page.locator('[data-nw-wake-day]').evaluateAll(els => els.map(e => e.getAttribute('data-nw-wake-day')));
const openDays = async (more, opts = {}) => {
  const ctx = await openPage({ now: NOW, fakeFirestore: seedDays({ ...DAYS, ...more }, [14, 15, 20]), ...opts });
  await wait(ctx.page, 2500);
  return ctx;
};

// ── Pastes ──
const NOW2 = '2026-11-30T10:00:00', AT = '2026-11-29T22:18:00.000Z', STAMP = "(from Nikhil's World, 1:18 PM)", HEAD = 'Sunday, Nov 29, 2026';
const LINES = Array.from({ length: 14 }, (_, i) => `TEST line ${i + 1} of a long note`);
const TEXT = LINES.join('\n');
const pointer = (lines, stamp = STAMP) => `paste: ${lines.length} lines, ${lines.join('\n').length} characters, starts '${lines[0]}' ${stamp}`;
const PASTES = 'FAKE_PASTES_DOC';
const cap = (more = {}) => ({ id: 'd_paste1', at: AT, happenedAt: AT, u: 1, text: TEXT, tag: '', status: 'sent', sentAt: '2026-11-29T22:19:00.000Z', dev: 'Other phone', pasted: true, pasteLink: `https://docs.google.com/document/d/${PASTES}/edit#heading=h.fake1`, ...more });
const seedCaps = (caps) => asDocs({ ...F.base(), 'dump:captures:2026_11': { month: '2026_11', entries: caps } });
const docsWith = (mainParas, pasteParas) => G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: mainParas }, extraDocs: [{ id: PASTES, title: 'Brain Dump Pastes Nov 2026', paras: pasteParas }] });
const H = (text) => ({ text, style: 'HEADING_1' }), P = (text) => ({ text }), H3 = (text) => ({ text, style: 'HEADING_3' });
const texts = (d) => d.paras.map(p => p.text);
const forbidden = (fake) => fake.writes.filter(w => w.kind === 'FORBIDDEN').length;
const capOf = async (page, id = 'd_paste1') => (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === id);
async function openHistory(opts, day = '2026-11-29') {
  const ctx = await openPage({ now: NOW2, ...opts });
  const { page } = ctx;
  await wait(page, 2500);
  await tab(page, 'Practice');
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: 'History' }).click();
  await page.locator('#pr-hist-date').fill(day);
  await wait(page, 1200);
  return ctx;
}
const row = (page, text) => page.locator('[data-pr-hist-item]').filter({ hasText: text });
async function edit(page, r, text) {
  await btn(r, 'Edit').click();
  const open = page.locator('[data-pr-hist-item]').filter({ has: page.getByLabel('Edit capture text') });
  await open.getByLabel('Edit capture text').fill(text);
  await btn(open, 'Save edit').click();
  await wait(page, 2200);
}

const parts = {
  async days() {
    console.log('\n[1. Home: the days without a wake-up, and entering one of them]');
    const waking = { where: 'closed', stage: 'steps', queue: [{ text: 'TEST Sit up.' }], idx: 0, rec: { startedAt: '2026-12-22T22:50:00.000Z', ev: [], counts: [], sleeps: [] } };
    const ctx = await openDays({ 'practice:drafts': { drafts: { waking: { v: waking, at: Date.parse('2026-12-22T22:50:00Z') } } } });
    const { page } = ctx, days = page.locator('[data-nw-wake-days]');
    await page.evaluate(() => { const g = window.storage.get.bind(window.storage); window.__reads = []; window.storage.get = (k, ...a) => { window.__reads.push(k); return g(k, ...a); }; });
    ok(await btn(days, 'Days without a wake-up').count() === 1 || await days.getByRole('button').first().isVisible(), 'Home has "Days without a wake-up" under Wake up');
    ok((await chips(page)).length === 0, 'closed, it lists nothing');
    await days.getByRole('button').first().click();
    await wait(page, 1200);
    ok(JSON.stringify(await chips(page)) === JSON.stringify(['2026-12-20', '2026-12-19', '2026-12-17', '2026-12-16']), 'the four days with none: nothing saved, only back to sleep, only level 2, and the one whose wake-up was moved → ' + JSON.stringify(await chips(page)));
    ok(/4 days of the last 14 without one\. Tap a day to enter it\./.test(await days.innerText()), 'it says how many, and what a tap does');
    await days.locator('[data-nw-wake-day="2026-12-20"]').click();
    await wait(page, 700);
    const R = page.locator('.pr-root');
    ok(/Wake-up of Sun, Dec 20/.test(await R.innerText()) && /What did you do\?/.test(await R.innerText()), 'a tap opens "What did you do?" for that day');
    ok(await R.getByLabel('Current entry date and time').count() === 0, 'the other date field, which is for entries of now, is not on that screen');
    ok(await btn(R, 'Log it').isDisabled() && await R.getByLabel('When did you get up?').inputValue() === '', 'no time is filled in for him, and Log it waits for one');
    await R.getByLabel('When did you get up?').fill('07:40');
    await R.getByLabel('Eyes first open').fill('08:10');
    ok(/Eyes open is later than getting up/.test(await R.innerText()), 'an eyes-open time after getting up is pointed out');
    await R.getByLabel('Eyes first open').fill('07:10');
    await btn(R.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Turn the lamp on.' }), 'Did it').click();
    await R.getByLabel('Note').fill('TEST slept at a friend\'s place');
    await btn(R, 'Log it').click();
    await wait(page, 1800);
    const e = ((await cloud(page, 'practice_log_2026_12_20')) || { entries: [] }).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.source === 'app-waking' && e.time === '07:40' && e.happenedAt === '2026-12-20T16:40:00.000Z', 'it is saved on that day, at the time he gave → ' + JSON.stringify(e && [e.time, e.happenedAt]));
    ok(e.eyesOpen && e.eyesOpen.at === '2026-12-20T16:10:00.000Z' && e.minutesEyesToUp === undefined && e.wake.startedAt === null, 'with the eyes-open time, and no minutes worked out');
    ok(e.wakeDone.some(x => x.text === 'TEST Turn the lamp on.' && x.how === 'did') && e.myNote === 'TEST slept at a friend\'s place', 'with what he did and his note');
    ok((await cloud(page, 'practice_drafts')).drafts.waking.v.stage === 'steps', "today's wake-up in progress is untouched");
    ok(/Sun, Dec 20: logged\./.test(await R.innerText()) && !/Pick today's three/.test(await R.innerText()), 'the screen says it is logged, without today\'s plan');
    await btn(R, 'Back to the days').click();
    await wait(page, 1200);
    ok(await page.locator('[data-nw-first]').isVisible() && JSON.stringify(await chips(page)) === JSON.stringify(['2026-12-19', '2026-12-17', '2026-12-16']), 'back on Home, the list is open and that day is off it → ' + JSON.stringify(await chips(page)));
    await btn(days, 'Show 14 more days').click();
    await wait(page, 1200);
    ok(/of the last 28 without one/.test(await days.innerText()) && (await chips(page)).includes('2026-12-04') && !(await chips(page)).includes('2026-12-06'), 'it goes further back on request');
    await finish(ctx, 'days');
    const all = await openPage({ now: NOW, fakeFirestore: seedDays() });
    await wait(all.page, 2500);
    const before = await all.page.evaluate(() => { const g = window.storage.get.bind(window.storage); window.__reads = []; window.storage.get = (k, ...a) => { window.__reads.push(k); return g(k, ...a); }; return 1; });
    await wait(all.page, 1500);
    ok(before && !(await all.page.evaluate(() => window.__reads)).some(k => /practice:log:2026_12_1\d/.test(k)), 'nothing is read for the list until he opens it');
    await all.page.locator('[data-nw-wake-days]').getByRole('button').first().click();
    await wait(all.page, 1200);
    ok(/Every one of the last 14 days has one\./.test(await all.page.locator('[data-nw-wake-days]').innerText()) && (await chips(all.page)).length === 0, 'with nothing missing it says so');
    await finish(all, 'days, none missing');
  },
  async half() {
    console.log('\n[2. A day half entered: closed, it is kept, and Practice offers to continue it]');
    const ctx = await openDays({});
    const { page } = ctx, R = page.locator('.pr-root');
    await page.locator('[data-nw-wake-days]').getByRole('button').first().click();
    await wait(page, 1200);
    await page.locator('[data-nw-wake-day="2026-12-19"]').click();
    await wait(page, 700);
    await R.getByLabel('Note').fill('TEST the long flight');
    await wait(page, 1600);
    await btn(R, '✕ Close').click();
    await wait(page, 800);
    ok(await page.locator('[data-nw-first]').isVisible() && (await chips(page)).includes('2026-12-19'), 'Close goes back to the days, and the day is still there');
    ok(!((await cloud(page, 'practice_log_2026_12_19')).entries || []).some(e => e.source === 'app-waking'), 'nothing was logged');
    await tab(page, 'Practice');
    await wait(page, 900);
    const card = page.locator('[data-pr-unfinished]').filter({ hasText: 'Wake-up of Sat, Dec 19' });
    ok(await card.count() === 1, 'Practice lists it under Not finished, with its day');
    await btn(card, 'Continue').click();
    await wait(page, 700);
    ok(await R.getByLabel('Note').inputValue() === 'TEST the long flight' && /Wake-up of Sat, Dec 19/.test(await R.innerText()), 'Continue opens it with what he had written');
    await page.evaluate(() => window.dispatchEvent(new Event('nw-open-waking')));
    await wait(page, 700);
    ok(/Where are you\?/.test(await R.innerText()), 'the Wake up button still opens the wake-up of today');
    await finish(ctx, 'half');
  },
  async paste() {
    console.log('\n[3. A paste the app sent, then edited: both Docs change; Undo puts them back; a short edit]');
    const fake = docsWith([H(HEAD), P('TEST typed by hand in the Doc')], [H(HEAD), P('TEST another paste below')]);
    const ctx = await openHistory({ fakeFirestore: seedCaps([]), token: true, google: fake.handler }, '2026-11-30');
    const { page } = ctx, pastes = fake.extra.get(PASTES);
    await page.evaluate(async (t) => { window.nwBrainDump.add(t, 'note:'); await window.nwBrainDump.sendWaiting(); }, TEXT);
    await wait(page, 1500);
    const sent = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    const line0 = texts(fake.doc).find(t => /^note: paste: /.test(t)), head0 = texts(pastes).find(t => /^note: paste \(/.test(t)), link0 = fake.doc.paras.find(p => p.text === line0).link;
    ok(sent.pasted && line0 && head0 && link0 && LINES.every(l => texts(pastes).includes(l)), 'sent: the full text in the Pastes doc, one linked line in the Brain Dump');
    const next = [...LINES.slice(0, 3), 'TEST line 4, now changed', ...LINES.slice(4), 'TEST a line he added'];
    await edit(page, row(page, 'TEST line 1 of a long note'), next.join('\n'));
    const at = texts(pastes).indexOf(head0);
    ok(at >= 0 && JSON.stringify(texts(pastes).slice(at + 1, at + 1 + next.length)) === JSON.stringify(next), 'the Pastes doc has the edited text under the same heading');
    ok(pastes.paras[at].style === 'HEADING_3' && texts(pastes).includes('TEST another paste below') && forbidden(fake) === 0, 'the heading is as it was and nothing else in that Doc moved');
    const line1 = texts(fake.doc).find(t => /^note: paste: /.test(t));
    ok(line1 === `note: ${pointer(next, line0.slice(line0.indexOf("(from Nikhil's World")))}` && JSON.stringify(fake.doc.paras.find(p => p.text === line1).link) === JSON.stringify(link0), 'its line in the Brain Dump has the new counts, the same time and the same link → ' + line1);
    ok(texts(fake.doc).includes('TEST typed by hand in the Doc'), 'what he typed in the Doc is untouched');
    const c = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(c.docEdit.status === 'sent' && c.docEdit.paste === true && !c.docEdit.from && JSON.stringify(c.delivery.paste.slice(1)) === JSON.stringify(next) && c.delivery.done, 'the capture says it was sent, and its receipt holds what the Docs say now');
    ok(/Changed in the Docs too: its full text in the Pastes doc and its line in the Brain Dump\./.test(await row(page, 'TEST line 1 of a long note').innerText()) && !/was not changed/.test(await row(page, 'TEST line 1 of a long note').innerText()), 'History says so');
    // The same words again: nothing is written.
    const n = fake.writes.length;
    await page.evaluate(() => window.nwBrainDump.sendWaiting());
    ok(fake.writes.length === n, 'sending again writes nothing');
    // Undo is an edit back.
    await btn(page.locator('[data-nw-savedbar]').first(), 'Undo').click();
    await wait(page, 2200);
    const back = (await cloud(page, 'dump_captures_2026_11')).entries[0];
    ok(back.text === TEXT && JSON.stringify(texts(pastes).slice(at + 1, at + 1 + LINES.length)) === JSON.stringify(LINES) && !texts(pastes).includes('TEST a line he added') && texts(fake.doc).includes(line0), 'Undo puts both Docs back');
    // Short: the line becomes the text itself.
    await edit(page, row(page, 'TEST line 1 of a long note'), 'TEST only this stays');
    const short = texts(fake.doc).find(t => /TEST only this stays/.test(t));
    ok(short && /^note: TEST only this stays \(from Nikhil's World, /.test(short) && !fake.doc.paras.find(p => p.text === short).link && !texts(fake.doc).some(t => /paste: /.test(t)), 'made short, the line in the Brain Dump is the text itself, without a link → ' + short);
    ok(texts(pastes).includes('TEST only this stays') && !texts(pastes).some(t => /TEST line 2 of/.test(t)) && texts(pastes).includes('TEST another paste below'), 'and the Pastes doc has the same words');
    // And long again.
    await edit(page, row(page, 'TEST only this stays'), TEXT);
    ok(texts(fake.doc).some(t => /^note: paste: 14 lines/.test(t)) && LINES.every(l => texts(pastes).filter(t => t === l).length === 1) && forbidden(fake) === 0, 'made long again, it is a line with a link and one block of text, not two');
    await finish(ctx, 'paste');
  },
  async older() {
    console.log('\n[4. A paste from before the markers, sent from another time zone, and an edit the app refused at the time]');
    const far = "(from Nikhil's World, 3:48 AM)";    // the same moment on a device in India
    const mk = () => docsWith([H(HEAD), P(pointer(LINES, far)), P('TEST below')], [H(HEAD), H3(`paste ${far}`), ...LINES.map(P), H3("paste (from Nikhil's World, 9:00 AM)"), P(LINES[0]), P('TEST other text')]);
    let fake = mk();
    let ctx = await openHistory({ fakeFirestore: seedCaps([cap()]), token: true, google: fake.handler });
    const next = [...LINES.slice(1), 'TEST the last line'];
    await edit(ctx.page, row(ctx.page, 'TEST line 1 of a long note'), next.join('\n'));
    let pastes = fake.extra.get(PASTES);
    ok(JSON.stringify(texts(pastes)) === JSON.stringify([HEAD, `paste ${far}`, ...next, "paste (from Nikhil's World, 9:00 AM)", LINES[0], 'TEST other text']), 'found by its lines under a heading of the app, although the times were written in another zone; the other paste is untouched');
    ok(texts(fake.doc)[1] === pointer(next, far) && forbidden(fake) === 0, 'its line in the Brain Dump follows, with the time as it was written → ' + texts(fake.doc)[1]);
    ok(Object.keys(pastes.namedRanges).some(k => k === 'nw-app-paste:d_paste1') && Object.keys(fake.doc.namedRanges).some(k => k === 'nw-app:d_paste1'), 'both now carry their marker, so the next edit finds them at once');
    await finish(ctx, 'older');
    fake = mk();
    const refused = cap({ text: next.join('\n'), edits: [{ at: '2026-11-30T01:00:00.000Z', from: { text: TEXT, tag: '', words: '' } }], docEdit: { at: '2026-11-30T01:00:00.000Z', status: 'not-changed', why: 'this capture is a paste, and the app does not change pasted text in the Docs' } });
    ctx = await openHistory({ fakeFirestore: seedCaps([refused]), token: true, google: fake.handler });
    await ctx.page.evaluate(() => window.nwBrainDump.sendWaiting());
    await wait(ctx.page, 1500);
    pastes = fake.extra.get(PASTES);
    ok(texts(pastes).includes('TEST the last line') && texts(fake.doc)[1] === pointer(next, far) && (await capOf(ctx.page)).docEdit.status === 'sent', 'an edit it had refused only for being a paste reaches the Docs after all');
    await finish(ctx, 'refused before');
  },
  async hand() {
    console.log('\n[5. Changed by hand in the Docs: nothing of his is overwritten, and it says which part stayed]');
    let fake = docsWith([H(HEAD), P(pointer(LINES))], [H(HEAD), H3(`paste ${STAMP}`), ...LINES.slice(0, 5).map(P), P('TEST he wrote this between'), ...LINES.slice(5).map(P)]);
    let ctx = await openHistory({ fakeFirestore: seedCaps([cap()]), token: true, google: fake.handler });
    const before = JSON.stringify([texts(fake.doc), texts(fake.extra.get(PASTES))]);
    await edit(ctx.page, row(ctx.page, 'TEST line 1 of a long note'), [...LINES, 'TEST more'].join('\n'));
    ok(JSON.stringify([texts(fake.doc), texts(fake.extra.get(PASTES))]) === before && fake.writes.length === 0, 'the Pastes doc was changed by hand there: neither Doc is touched');
    ok((await capOf(ctx.page)).docEdit.status === 'not-changed' && /the Pastes doc no longer has the exact words the app wrote/.test(await row(ctx.page, 'TEST line 1 of a long note').innerText()), 'and it says why');
    await finish(ctx, 'hand');
    fake = docsWith([H(HEAD), P('TEST he rewrote the line about the paste')], [H(HEAD), H3(`paste ${STAMP}`), ...LINES.map(P)]);
    ctx = await openHistory({ fakeFirestore: seedCaps([cap()]), token: true, google: fake.handler });
    await edit(ctx.page, row(ctx.page, 'TEST line 1 of a long note'), [...LINES, 'TEST more'].join('\n'));
    ok(texts(fake.extra.get(PASTES)).includes('TEST more') && texts(fake.doc)[1] === 'TEST he rewrote the line about the paste', 'only the line was rewritten by hand: the full text changes, his line stays');
    ok(/Its full text in the Pastes doc changed too\. Its line in the Brain Dump Doc did not: the app did not find the line it wrote/.test(await row(ctx.page, 'TEST line 1 of a long note').innerText()), 'and it says which part stayed');
    await finish(ctx, 'hand, line');
  },
  async grow() {
    console.log('\n[6. A short capture that an edit makes long keeps every word where it is]');
    const fake = docsWith([H(HEAD), P(`TEST a short one ${STAMP}`), P('TEST below')], [H(HEAD)]);
    const ctx = await openHistory({ fakeFirestore: seedCaps([cap({ text: 'TEST a short one', pasted: undefined, pasteLink: undefined })]), token: true, google: fake.handler });
    await edit(ctx.page, row(ctx.page, 'TEST a short one'), TEXT);
    ok(texts(fake.doc)[1] === `${LINES.join('\u000b')} ${STAMP}` && texts(fake.doc)[2] === 'TEST below' && texts(fake.extra.get(PASTES)).length === 1, 'the whole text is in its own paragraph of the Brain Dump, with its time');
    const c = await capOf(ctx.page);
    ok(c.docEdit.status === 'sent' && !c.pasted, 'the capture says the Doc changed too');
    await edit(ctx.page, row(ctx.page, 'TEST line 1 of a long note'), 'TEST short again');
    ok(texts(fake.doc)[1] === `TEST short again ${STAMP}` && forbidden(fake) === 0, 'and a later edit finds it again');
    await finish(ctx, 'grow');
  },
};
(async () => {
  const want = process.argv.slice(2).filter(a => a !== 'all');
  for (const name of Object.keys(parts)) if (!want.length || want.includes(name)) await parts[name]();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
