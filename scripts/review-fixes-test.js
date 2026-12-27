// Fixes for the reviews of PR #36 (edit recorded entries): Ledger Done / Undone, What now? partial saves,
// dates of entries with no stored time, Brain Dump Undo, Google sign-in expiry, History reads, Arc sessions.
// Run: NODE_PATH=$(npm root -g) node scripts/review-fixes-test.js [name prefix]
// In-memory window.storage or the fake Firestore from p1-check.js; every Google request is answered by google-fake.js.
// The live Firestore, Drive, the Ledger and the Brain Dump are never touched.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const mem = (page, key) => page.evaluate(k => window.__mem.get(k) ?? null, key);
const memJSON = async (page, key) => { const v = await mem(page, key); return v == null ? null : JSON.parse(v); };
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${G.SHEET_ID}/edit#gid=0`;
const dev = (extra = {}) => ({ __nw_ledger_link: JSON.stringify(SHEET_URL), ...extra });
const newFake = () => G.makeGoogle({ sheet: { Ledger: G.ledgerValues(), Rules: G.RULES_ROWS }, doc: { title: 'Brain Dump Nov 2026', paras: [] } });
const writes = (fake, kind) => fake.writes.filter(w => w.api === 'sheets' && (!kind || w.kind === kind));
const step = (page, text) => page.locator('[data-pr-ledger-step]').filter({ hasText: text });
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });

async function openPractice(opts) {
  const ctx = await openPage(opts);
  await ctx.page.waitForTimeout(3000);
  await ctx.page.getByRole('button', { name: 'Practice', exact: true }).click();
  await ctx.page.waitForSelector('.pr-root h1');
  await wait(ctx.page, 400);
  return ctx;
}
const openLedger = (fake, opts = {}) => openPractice({ seed: F.base(), now: '2026-11-03T08:10:00', token: true, google: fake.handler, device: dev(), ...opts });
// Go offline after the page opened online (pageInit only fakes navigator.onLine when a test starts offline).
const goOffline = (page) => page.evaluate(() => {
  Object.defineProperty(navigator, 'onLine', { get: () => !window.__offline, configurable: true });
  window.__offline = true; window.dispatchEvent(new Event('offline'));
});
const goOnline = (page) => page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}

const checks = {
  async 'linked Ledger helpers'() {
    await require('./ledger-completion-test')();
    ok(true, 'Linked actions respect prior values, newer changes and the offline queue');
  },
  async 'offline undone'() {
    console.log('\n[P1 Offline Undone: Done online, Undone offline, reopen Practice Today, reconnect, send]');
    const fake = newFake();
    const before = fake.sheets.Ledger[1].slice();
    const ctx = await openLedger(fake);
    const { page } = ctx;
    await page.waitForSelector('[data-pr-ledger-open]');
    await page.locator('[data-pr-ledger-open]').first().click();
    await btn(step(page, 'Put the tax folder'), 'Done').click();
    await btn(step(page, 'Put the tax folder'), 'Undone').waitFor({ timeout: 4000 }).catch(() => {});
    ok(fake.sheets.Ledger[1][0] === true, 'online: Done writes TRUE to the sheet');
    await goOffline(page);
    await btn(step(page, 'Put the tax folder'), 'Undone').click();
    await wait(page, 800);
    const t1 = await page.locator('.pr-root').innerText().catch(() => '');
    ok(/1 change kept on this device, not in the Ledger yet/.test(t1) && /Mark undone: File the tax form · step 1/i.test(t1), 'offline: the Undone waits on this device and is listed in plain words → ' + (t1.match(/kept on this device[^\n]*\n[^\n]*/) || [''])[0]);
    ok(fake.sheets.Ledger[1][0] === true, 'offline: nothing sent yet');
    // Reopen Practice Today.
    await page.getByRole('button', { name: 'Kaizen', exact: true }).click();
    await wait(page, 400);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1', { timeout: 4000 }).catch(() => {});
    await wait(page, 600);
    ok(await page.locator('[data-pr-ledger]').count() === 1, 'reopened: Practice Today shows the Ledger strip (no crash)');
    await goOnline(page);
    await wait(page, 500);
    await page.locator('[data-pr-ledger-sendpending]').click();
    await wait(page, 1200);
    ok(JSON.stringify(fake.sheets.Ledger[1]) === JSON.stringify(before), 'back online, Send to Ledger: the row is exactly as before Done');
    const t2 = await page.locator('[data-pr-ledger]').innerText();
    ok(!t2.includes('kept on this device'), 'the waiting list is empty');
    if (!(await step(page, 'Put the tax folder').count())) await page.locator('[data-pr-ledger-open]').first().click().catch(() => {});
    ok(await btn(step(page, 'Put the tax folder'), 'Done').count() === 1 && await btn(step(page, 'Put the tax folder'), 'Undone').count() === 0, 'the step offers Done again, not Undone');
    await finish(ctx, 'offline undone');
  },

  async 'stale undo record'() {
    console.log('\n[P1 Stale Undo record: the sheet decides whether a step is done]');
    const fake = newFake();
    const ctx = await openLedger(fake);
    const { page } = ctx;
    const undoList = () => page.evaluate(() => nwDev.get('__nw_ledger_undo', []));
    await page.waitForSelector('[data-pr-ledger-open]');
    await page.locator('[data-pr-ledger-open]').first().click();
    await btn(step(page, 'Put the tax folder'), 'Done').click();
    await btn(step(page, 'Put the tax folder'), 'Undone').waitFor({ timeout: 4000 }).catch(() => {});
    ok((await undoList()).length === 1, 'Done keeps one Undo record on this device');
    // Someone unticks the step in the sheet itself. The app has not read the sheet again yet.
    fake.sheets.Ledger[1][0] = false; fake.sheets.Ledger[1][12] = '';
    const n0 = writes(fake, 'update').length;
    // Marking the same step done again (What now? and Today's three use this path) re-reads the row first.
    const r1 = await page.evaluate(() => nwLedgerToggleDone({ kind: 'done', parent: 'File the tax form', stepNum: 1, stepAction: 'Put the tax folder on the desk', row: 2, completedAt: nwLedgerStamp() }, false, () => {}));
    ok(r1 === true && fake.sheets.Ledger[1][0] === true && writes(fake, 'update').length > n0, 'the sheet shows FALSE: Done is written again, not skipped because of the Undo record');
    // The sheet shows TRUE: a second Done is skipped, nothing written.
    const n1 = writes(fake, 'update').length;
    await page.evaluate(() => nwLedgerToggleDone({ kind: 'done', parent: 'File the tax form', stepNum: 1, stepAction: 'Put the tax folder on the desk', row: 2, completedAt: nwLedgerStamp() }, false, () => {}));
    ok(writes(fake, 'update').length === n1, 'the sheet shows TRUE: nothing written');
    // Unticked in the sheet again, then Refresh: the record is dropped, the step offers Done.
    fake.sheets.Ledger[1][0] = false; fake.sheets.Ledger[1][12] = '';
    await page.locator('[data-pr-ledger]').getByRole('button', { name: 'Refresh', exact: true }).click();
    await wait(page, 900);
    ok((await undoList()).length === 0, 'after Refresh, the Undo record for a step the sheet shows not done is dropped');
    if (!(await step(page, 'Put the tax folder').count())) await page.locator('[data-pr-ledger-open]').first().click();
    ok(await btn(step(page, 'Put the tax folder'), 'Done').count() === 1 && await btn(step(page, 'Put the tax folder'), 'Undone').count() === 0, 'the step offers Done, not Undone');
    const modes = await page.evaluate(() => {
      const rows = nwDev.get('__nw_ledger_cache', {}).rows;
      const lg = { row: 2, task: 'File the tax form', stepNum: '1', stepAction: 'Put the tax folder on the desk' };
      const notDone = nwThreeUndoMode(rows, lg);
      const doneRows = rows.map(r => r.row === 2 ? { ...r, Done: 'TRUE' } : r);
      return { notDone, doneNoRecord: nwThreeUndoMode(doneRows, lg) };
    });
    ok(modes.notDone === 'local' && modes.doneNoRecord === null, "Today's three: Undone changes only Today's three when the sheet shows not done; no Undone when the sheet shows done and no cells were kept → " + JSON.stringify(modes));
    await finish(ctx, 'stale undo');

    // A record left on this device for a step the sheet shows not done: on open, no Undone, and Done writes.
    const fake2 = newFake();
    const id = JSON.stringify([G.SHEET_ID, 'File the tax form', 1, 'Put the tax folder on the desk']);
    const stale = [{ id, inverse: { kind: 'undone', sheetId: G.SHEET_ID, parent: 'File the tax form', stepNum: 1, stepAction: 'Put the tax folder on the desk', cells: [{ target: { parent: 'File the tax form', stepNum: 1, stepAction: 'Put the tax folder on the desk' }, col: 'Done', before: false, after: true }] } }];
    const ctx2 = await openLedger(fake2, { device: dev({ __nw_ledger_undo: JSON.stringify(stale) }) });
    const p2 = ctx2.page;
    await p2.waitForSelector('[data-pr-ledger-open]');
    await p2.locator('[data-pr-ledger-open]').first().click();
    ok(await btn(step(p2, 'Put the tax folder'), 'Undone').count() === 0 && await btn(step(p2, 'Put the tax folder'), 'Done').count() === 1, 'a stale record on open: Done is offered, Undone is not');
    await btn(step(p2, 'Put the tax folder'), 'Done').click();
    await wait(p2, 900);
    ok(fake2.sheets.Ledger[1][0] === true, 'and Done writes TRUE');
    await finish(ctx2, 'stale undo on open');
  },

  async 'linked slot undo'() {
    const fake = newFake();
    const before = structuredClone(fake.sheets.Ledger);
    const ctx = await openLedger(fake, { seed: { ...F.base(), 'practice:three-start': JSON.stringify({ start: '2026-10-20' }) } });
    const { page } = ctx;
    const slot = page.locator('[data-pr-three-slot="academic"]');
    const undo = async () => { await wait(page, 850); await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 900); };
    await page.waitForSelector('[data-pr-ledger-open]');
    await btn(slot, 'Pick').click();
    await page.locator('[data-pr-three-ledger]').first().click();
    await btn(slot, 'Done').click();
    await btn(slot, 'Undone').waitFor();
    await undo();
    const doc = await memJSON(page, 'practice:three:2026_11');
    ok(JSON.stringify(fake.sheets.Ledger) === JSON.stringify(before) && (await btn(slot, 'Done').count()) === 1 &&
      !doc.entries.some(e => e.kind === 'done' && !e.deleted), "Today's three: Saved bar Undo restores the sheet and the app pick");
    await btn(slot, 'Done').click();
    await btn(slot, 'Undone').waitFor();
    const complete = structuredClone(fake.sheets.Ledger);
    await btn(slot, 'Undone').click();
    await btn(slot, 'Done').waitFor();
    await undo();
    ok(JSON.stringify(fake.sheets.Ledger) === JSON.stringify(complete) && (await btn(slot, 'Undone').count()) === 1,
      'Undo after Undone restores the same completion and its original timestamp');
    await finish(ctx, 'linked slot undo');
  },
  async 'what now partial save'() {
    console.log('\n[P2 What now?: the Ledger write worked, the Practice log write did not]');
    const plan = { patterns: ['The tax folder keeps coming up'], options: [{ title: 'Short start', steps: [
      { text: 'Put the tax folder on the desk', ledger_row: 2, minutes: 2, start: '08:15', kind: 'academic' },
      { text: 'Walk to the mailbox', ledger_row: null, minutes: 10, start: '08:17', kind: 'nourishment' },
    ] }], parked: [], new_tasks: [], question: '' };
    const proxy = async () => ({ status: 200, json: { model: 'claude-sonnet-5-5', usage: { input_tokens: 9, output_tokens: 3 }, content: [{ type: 'text', text: JSON.stringify(plan) }] } });
    const fake = newFake();
    fake.sheets.Ledger[1][17] = 'TEST previous duration';
    const original = structuredClone(fake.sheets.Ledger);
    const ctx = await openLedger(fake, { proxy });
    const { page } = ctx;
    await page.waitForSelector('[data-pr-ledger-open]');
    await page.locator('textarea[aria-label="What is in your head"]').fill('The tax folder is on my mind.');
    await btn(page, 'What now?').first().click();
    await page.waitForSelector('[data-pr-now-option]');
    await page.locator('[data-pr-now-option]').first().click();
    await btn(page.locator('[data-pr-now-plan]'), 'Start').click();
    await page.locator('#pr-now-mins').fill('7');
    // The Practice log write fails (nothing stored); everything else saves.
    await page.evaluate(() => { const real = window.storage.set; window.__failLog = true; window.storage.set = async (k, v) => (window.__failLog && k.startsWith('practice:log:') ? false : real(k, v)); });
    await btn(page.locator('[data-pr-now-run]'), 'Done').click();
    await wait(page, 1000);
    ok(fake.sheets.Ledger[1][0] === true, 'the Ledger write went through');
    ok(await page.locator('[data-pr-now-run]').count() === 1, 'the step form stays open');
    const move = page.locator('[aria-label="Move step 1 down"]');
    ok(await move.isDisabled() && await page.locator('[aria-label="Remove step 1"]').isDisabled() &&
      await page.locator('[data-pr-now-option]').first().isDisabled(), 'another step cannot replace the one awaiting retry');
    ok(await btn(page.locator('[data-nw-savedbar]'), 'Undo').isVisible(), 'the Ledger change alone can still be undone after a failed log save');
    const t = await page.locator('[data-pr-now-run]').innerText().catch(() => '');
    ok(/marked done in the Ledger/i.test(t) && /log entry was not saved/i.test(t), 'it says plainly what was saved and what was not → ' + JSON.stringify((t.match(/[^\n]*Ledger[^\n]*/) || [''])[0]));
    const retry = btn(page.locator('[data-pr-now-run]'), 'Save the log entry again');
    ok(await retry.count() === 1, 'a button retries only the log entry');
    await page.evaluate(() => { window.__failLog = false; });
    const n = writes(fake, 'update').length;
    await retry.click();
    await wait(page, 900);
    const log = await memJSON(page, 'practice:log:2026_11_03');
    const en = log && log.entries.find(x => x.practiceId === 'what-now');
    ok(en && en.actualMins === 7 && en.ledgerStep === true, 'the retry saves the log entry with the same minutes');
    ok(writes(fake, 'update').length === n, 'the retry writes nothing to the Ledger');
    ok(await page.locator('[data-pr-now-run]').count() === 0, 'then the step form closes');
    ok(await move.isEnabled(), 'the order can be changed again after a successful save');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 900);
    const restored = await memJSON(page, 'practice:log:2026_11_03');
    ok(JSON.stringify(fake.sheets.Ledger) === JSON.stringify(original) && !restored.entries.some(x => x.id === en.id && !x.deleted) &&
      await btn(page.locator('[data-pr-now-plan]'), 'Undone').count() === 0, 'one Undo after retry restores the previous duration, reopens the step and removes its log');
    await finish(ctx, 'what now partial');
  },

  async 'no timestamp'() {
    console.log('\n[P2 Entries with no stored time stay on their own day]');
    const seed = { ...F.base(),
      'practice:log:2026_11_20': JSON.stringify({ date: '2026-11-20', entries: [{ id: 'old1', practiceId: 'countdown', source: 'voice', note: 'Counted in the car' }] }),
      'kaizen4:logs': JSON.stringify({ '2026-11-20': { brainDump: '', highlight: '', micro: '', reflection: '', done: [{ id: 'tada1', text: 'Old win with no time' }] } }),
    };
    let ctx = await openPractice({ seed, now: '2026-11-28T21:00:00' });
    let { page } = ctx;
    await page.getByRole('tab', { name: 'History' }).click();
    await page.locator('#pr-hist-date').fill('2026-11-20');
    await wait(page, 800);
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' });
    await btn(row, 'Edit').click();
    const start = await row.getByLabel('Entry date and time', { exact: true }).inputValue();
    ok(start.startsWith('2026-11-20T'), 'Practice: the date starts on the day it is stored under, not today → ' + start);
    await row.getByLabel('Entry note').fill('Edited note only');
    await btn(row, 'Save').click();
    await wait(page, 800);
    const e = (await memJSON(page, 'practice:log:2026_11_20')).entries[0];
    ok(e.myNote === 'Edited note only' && e.happenedAt === undefined && e.time === undefined, 'saving a note edit leaves the date and time unset → ' + JSON.stringify({ happenedAt: e.happenedAt, time: e.time }));
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' }).count() === 1, 'it is still listed on Nov 20');
    await page.locator('#pr-hist-date').fill('2026-11-28');
    await wait(page, 800);
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' }).count() === 0, 'and not on today');
    // Editing the date moves it, and only then.
    await page.locator('#pr-hist-date').fill('2026-11-20');
    await wait(page, 800);
    await btn(page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' }), 'Edit').click();
    await page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' }).getByLabel('Entry date and time', { exact: true }).fill('2026-11-19T07:30');
    await btn(page.locator('[data-pr-hist-item]').filter({ hasText: 'Counted in the car' }), 'Save').click();
    await wait(page, 800);
    const e2 = (await memJSON(page, 'practice:log:2026_11_20')).entries[0];
    ok(e2.time === '07:30' && /^2026-11-19T/.test(new Date(Date.parse(e2.happenedAt) - 9 * 3600e3).toISOString()), 'editing the date sets it → ' + e2.happenedAt);
    await finish(ctx, 'no timestamp practice');

    ctx = await openPage({ seed, now: '2026-11-28T21:00:00' });
    page = ctx.page;
    await wait(page, 2500);
    await btn(page, 'Kaizen').first().click();
    await btn(page, 'Reflect').first().click();
    await page.getByText('1 wins', { exact: true }).first().click();
    await page.getByText('Old win with no time', { exact: true }).click();
    const tada = await page.getByLabel('Edit Ta-da date and time').inputValue();
    ok(tada.startsWith('2026-11-20T'), 'Kaizen Ta-da: the date starts on its day, not today → ' + tada);
    await page.getByLabel('Edit Ta-da text').fill('Old win, edited');
    await btn(page, 'Save edit').click();
    await wait(page, 900);
    const k = JSON.parse(await mem(page, 'kaizen4:logs'))['2026-11-20'].done[0];
    ok(k.text === 'Old win, edited' && k.happenedAt === undefined, 'saving a text edit leaves its date unset → ' + JSON.stringify(k));
    await finish(ctx, 'no timestamp kaizen');
  },

  async 'undo restores capture'() {
    console.log('\n[P2 Undo puts a linked Brain Dump capture back on its day and time]');
    const at = '2026-11-27T17:00:00.000Z', outAt = '2026-11-27T20:00:00.000Z';
    const cap = (id, tag, text, when) => ({ id, at: when, happenedAt: when, day: '2026-11-27', text, tag, status: 'device', dev: 'other-device' });
    const seed = { ...F.base(),
      'practice:joy:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'joy1', at, happenedAt: at, time: '08:00', what: 'Sunny walk', who: [], bd: 'd_joy1' }] }),
      'practice:wrong:2026_11': JSON.stringify({ month: '2026_11', entries: [{ id: 'w1', at, happenedAt: at, time: '08:00', what: 'Spilled tea', did: '', who: [], part: '', bd: 'd_w1' }] }),
      'practice:log:2026_11_27': JSON.stringify({ date: '2026-11-27', entries: [{ id: 'pr1', practiceId: 'prediction-log', source: 'app-predict', before: 6, prediction: 'Class will be loud', tags: [], time: '08:00', at, happenedAt: at, bd: 'd_pr1',
        outcome: 'It was fine', result: "didn't", outcomeAt: outAt, outcomeBd: 'd_po1', stepNotes: [{ step: 1, text: 'Prediction', note: 'Class will be loud' }] }] }),
      'dump:captures:2026_11': JSON.stringify({ entries: [cap('d_joy1', 'joy:', 'Sunny walk', at), cap('d_w1', 'wrong:', 'Spilled tea', at), cap('d_pr1', 'predict:', 'Class will be loud', at), cap('d_po1', 'predict outcome:', "It was fine (didn't)", outAt)] }),
    };
    const ctx = await openPractice({ seed, now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    const capOf = async (id) => (await memJSON(page, 'dump:captures:2026_11')).entries.find(c => c.id === id);
    await page.getByRole('tab', { name: 'History' }).click();
    const day = async () => { await page.locator('#pr-hist-date').fill('2026-11-26'); await wait(page, 300); await page.locator('#pr-hist-date').fill('2026-11-27'); await wait(page, 900); };
    const cases = [
      ['Joy', 'Sunny walk', 'd_joy1', 'Edit joy date and time', 'Save edit', at],
      ['Went wrong', 'Spilled tea', 'd_w1', 'Edit date and time', 'Save edit', at],
      ['prediction', 'Class will be loud', 'd_pr1', 'Entry date and time', 'Save', at],
      ['outcome', 'It was fine', 'd_po1', 'Outcome date and time', 'Save what happened', outAt],
    ];
    for (const [label, text, id, dateLabel, save, orig] of cases) {
      await day();
      const row = page.locator('[data-pr-hist-item]').filter({ hasText: text }).filter({ hasText: label === 'outcome' ? 'Prediction outcome' : label === 'prediction' ? 'Practice' : label }).first();
      await btn(row, 'Edit').click();
      await row.getByLabel(dateLabel, { exact: true }).fill('2026-11-25T09:00');
      await btn(row, save).click();
      await wait(page, 900);
      const moved = await capOf(id);
      ok(moved.day === '2026-11-25' && /^2026-11-25T18:00/.test(moved.happenedAt), `${label}: the edit moves its capture to Nov 25 9:00 AM → ${moved.day} ${moved.happenedAt}`);
      await page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Undo', exact: true }).first().click();
      await wait(page, 900);
      const back = await capOf(id);
      ok(back.day === '2026-11-27' && back.happenedAt === orig, `${label}: Undo puts the capture back on its day and time → ${back.day} ${back.happenedAt}`);
    }
    await finish(ctx, 'undo capture');
  },

  async 'google expiry'() {
    console.log('\n[P2 Google sign-in: after the token expires, the button shows again with one plain line]');
    const ctx = await openPage({ seed: F.base(), now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    await page.evaluate(() => localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() + 3600000 })));
    await page.reload();
    await wait(page, 2500);
    const connect = page.getByRole('button', { name: 'Connect Google', exact: true });
    ok(await connect.count() === 0, 'Home, signed in: no Connect Google button');
    // The token runs out while Home is open (4 s left before the 60 s safety margin).
    // (No reload here: the page's fixed test clock starts again on each load.) A focus reads the new token's end time.
    await page.evaluate(() => { localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() + 64000 })); window.dispatchEvent(new Event('focus')); });
    await wait(page, 1500);
    ok(await connect.count() === 0, 'a token with a few seconds left: still signed in');
    await wait(page, 4000);
    ok(await connect.count() >= 1, 'when the token expires, Connect Google shows again');
    const text = await page.locator('body').innerText();
    ok(text.includes('Your Google sign-in ended. Tap Connect Google to sign in again.'), 'with one plain line saying to sign in');
    // Signed in again, then the app goes to the background and the token runs out there.
    await page.evaluate(() => localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() + 3600000 })));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await wait(page, 400);
    ok(await connect.count() === 0, 'a fresh token: the button goes away when the app comes back');
    await page.evaluate(() => localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() - 1000 })));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await wait(page, 400);
    ok(await connect.count() >= 1 && (await page.locator('body').innerText()).includes('Your Google sign-in ended.'), 'expired while in the background: the app coming back to the front shows the button and the line');
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await wait(page, 1200);
    ok(await page.locator('[data-pr-ledger] [data-nw-google-ended]').count() === 1 && await page.locator('[data-pr-ledger]').getByRole('button', { name: 'Connect Google', exact: true }).count() === 1, 'Practice: the Ledger strip shows the same line and Connect Google');
    await finish(ctx, 'google expiry');
  },

  async 'history reads'() {
    console.log('\n[P2 History: opening one day reads that day, not the whole archive]');
    const docs = { ...F.base() };
    const iso = (d) => d.toISOString().slice(0, 10);
    for (let d = new Date('2026-10-01T12:00:00Z'); d <= new Date('2026-11-28T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      const day = iso(d), k = day.replace(/-/g, '_'), at = `${day}T18:00:00.000Z`;
      docs[`practice:log:${k}`] = JSON.stringify({ date: day, entries: [{ id: `l${k}`, practiceId: 'countdown', source: 'app', note: `Log ${day}`, time: '09:00', at }] });
      docs[`practice:asks:${k}`] = JSON.stringify({ date: day, entries: [{ id: `a${k}`, at, time: '09:00', kind: 'coach-me', words: `Ask ${day}`, text: 'answer' }] });
      docs[`notes:${k}`] = JSON.stringify({ date: day, notes: [{ id: `n${k}`, at, u: 1, tab: 'practice', text: `Note ${day}` }] });
      docs[`practice:ramp:${k}`] = JSON.stringify({ date: day, entries: [{ id: `r${k}`, at, time: '09:00', kind: 'what-now', words: `Ramp ${day}`, result: { patterns: [], options: [], parked: [], new_tasks: [] } }] });
    }
    for (const mk of ['2026_06', '2026_07', '2026_08', '2026_09', '2026_10', '2026_11']) {
      const at = `${mk.replace('_', '-')}-15T18:00:00.000Z`;
      docs[`practice:three:${mk}`] = JSON.stringify({ month: mk, entries: [{ id: `t${mk}`, at, date: at.slice(0, 10), kind: 'checkin', text: `Check ${mk}` }] });
      docs[`practice:joy:${mk}`] = JSON.stringify({ month: mk, entries: [{ id: `j${mk}`, at, time: '09:00', what: `Joy ${mk}`, who: [] }] });
      docs[`practice:wrong:${mk}`] = JSON.stringify({ month: mk, entries: [{ id: `w${mk}`, at, time: '09:00', what: `Wrong ${mk}`, who: [] }] });
      docs[`dump:captures:${mk}`] = JSON.stringify({ entries: [{ id: `d${mk}`, at, text: `Dump ${mk}`, tag: 'note:', status: 'sent', dev: 'x' }] });
    }
    const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
    const ctx = await openPractice({ fakeFirestore: asDocs(docs), now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1500);
    const loaded = () => page.waitForFunction(() => !document.querySelector('[data-pr-history]')?.innerText.includes('Reading the day'), null, { timeout: 15000 }).catch(() => {});
    const openDay = async (day) => {
      await page.evaluate(() => { window.__fakeReads = 0; });
      await page.locator('#pr-hist-date').fill(day);
      await wait(page, 200); await loaded(); await wait(page, 600);
      return page.evaluate(() => window.__fakeReads);
    };
    const r1 = await openDay('2026-11-20');
    console.log(`    reads to open one History day (59 days, 6 months of data): ${r1}`);
    ok(r1 <= 15, `opening one History day takes at most 15 Firestore reads → ${r1}`);
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-20' }).count() === 1, "the day's entries are listed");
    await openDay('2026-11-10');
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' });
    await btn(row, 'Edit').click();
    await row.getByLabel('Entry date and time', { exact: true }).fill('2026-11-20T08:00');
    await page.evaluate(() => { window.__fakeReads = 0; });
    await btn(row, 'Save').click();
    await wait(page, 300); await loaded(); await wait(page, 1200);
    const r2 = await page.evaluate(() => window.__fakeReads);
    console.log(`    reads for saving an edit and refreshing the day: ${r2}`);
    ok(r2 <= 25, `saving an edit and refreshing takes at most 25 reads → ${r2}`);
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' }).count() === 0, 'the moved entry leaves Nov 10');
    const r3 = await openDay('2026-11-20');
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' }).count() === 1, 'and shows on Nov 20');
    ok(r3 <= 16, `the day with a moved entry still takes few reads → ${r3}`);
    // Moved back to its own day: listed there again, gone from Nov 20, and its pointer is removed.
    const back = page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' });
    await btn(back, 'Edit').click();
    await back.getByLabel('Entry date and time', { exact: true }).fill('2026-11-10T09:30');
    await btn(back, 'Save').click();
    await wait(page, 300); await loaded(); await wait(page, 1000);
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' }).count() === 0, 'moved back: gone from Nov 20');
    await openDay('2026-11-10');
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Log 2026-11-10' }).count() === 1, 'and listed on Nov 10 again');
    const idx = await page.evaluate(async () => JSON.parse((await window.storage.get('practice:moved:2026_11')).value).entries);
    ok(idx.length === 1 && idx[0].deleted === true, 'its pointer is left as a deleted marker → ' + JSON.stringify(idx));
    // A joy (a month doc) moved to a day in another month.
    await openDay('2026-11-15');
    const joy = page.locator('[data-pr-hist-item]').filter({ hasText: 'Joy 2026_11' });
    await btn(joy, 'Edit').click();
    await joy.getByLabel('Edit joy date and time', { exact: true }).fill('2026-10-03T10:00');
    await btn(joy, 'Save edit').click();
    await wait(page, 300); await loaded(); await wait(page, 1000);
    const r4 = await openDay('2026-10-03');
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Joy 2026_11' }).count() === 1, `a joy moved to Oct 3 shows there (its doc is November's) → ${r4} reads`);
    await openDay('2026-11-15');
    ok(await page.locator('[data-pr-hist-item]').filter({ hasText: 'Joy 2026_11' }).count() === 0, 'and not on Nov 15');
    await finish(ctx, 'history reads');
  },

  async 'arc session date'() {
    console.log('\n[P2 Arc: a session\'s date is happenedAt, else its date, in the list, the foci analysis and Session direction]');
    const sessions = [
      { id: 's_old', date: '2026-11-01', happenedAt: '2026-11-25T18:00:00.000Z', type: 'Brighton', title: 'Brighton session — 2026-11-01', key_themes: [], key_insight: 'Moved to Nov 25', raw_notes: 'Moved to Nov 25', manual: true },
      { id: 's_mid', date: '2026-11-20', type: 'Shobha', title: 'Shobha session — 2026-11-20', key_themes: [], key_insight: 'Nov 20 only', raw_notes: 'Nov 20 only', manual: true },
    ];
    const catches = [
      { id: 'c_s1', kind: 'session', date: '2026-11-02T18:00:00.000Z', happenedAt: '2026-11-26T18:00:00.000Z', text: 'Session catch moved to Nov 26', fileLink: '{"_sessionType":"Brighton"}' },
      { id: 'c_s2', kind: 'session', date: '2026-11-21T18:00:00.000Z', text: 'Session catch on Nov 21', fileLink: '{"_sessionType":"Shobha"}' },
    ];
    const foci = { foci: [{ theme: 'Ease', description: 'x', domain: 'physical', sessions_count: 2, trajectory: 'active', latest_assignment: 'y' }], cross_pattern: 'p', nervous_system_note: 'n', next_edge: 'e' };
    const proxy = async () => ({ status: 200, json: { model: 'claude-sonnet-5-5', usage: { input_tokens: 9, output_tokens: 3 }, content: [{ type: 'text', text: JSON.stringify(foci) }] } });
    const ctx = await openPage({ seed: { ...F.base(), 'session-summaries': JSON.stringify(sessions), 'creative-catch': JSON.stringify(catches) }, now: '2026-11-28T21:00:00', proxy });
    const { page } = ctx;
    await wait(page, 2500);
    await btn(page, 'Kaizen').first().click();
    await btn(page, 'Arc').first().click();
    await wait(page, 800);
    const arc = await page.locator('body').innerText();
    const a = arc.indexOf('Session catch moved to Nov 26'), b = arc.indexOf('Session catch on Nov 21');
    ok(a >= 0 && b >= 0 && a < b && /Nov 26/.test(arc), 'Session direction: sorted and dated by happenedAt (Nov 26 before Nov 21)');
    await page.getByRole('button', { name: /Sessions & Foci/ }).click();
    await wait(page, 600);
    const rows = await page.locator('[data-nw-session]').allInnerTexts();
    ok(rows.length === 2 && rows[0].includes('Nov 25') && rows[1].includes('2026-11-20'), 'the stored sessions list: newest by happenedAt, else date → ' + JSON.stringify(rows.map(r => r.split('\n').slice(0, 3).join(' | '))));
    await page.getByRole('button', { name: /Update foci/ }).click();
    await wait(page, 1200);
    const call = ctx.proxyCalls[ctx.proxyCalls.length - 1];
    const text = call ? JSON.stringify(call.messages) : '';
    const x = text.indexOf('[2026-11-25 — Brighton]'), y = text.indexOf('[2026-11-20 — Shobha]');
    ok(x >= 0 && y >= 0 && x < y, 'the foci analysis sends each session with its happenedAt day (else its date), newest first');
    await finish(ctx, 'arc session date');
  },

  async 'panel time'() {
    console.log('\n[My review P2: a quick panel left open saves the time of the save, not the time it opened]');
    const ctx = await openPractice({ seed: F.base(), now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    const later = (h) => page.evaluate((h) => {
      const D = window.Date, add = h * 3600e3;
      window.Date = class extends D { constructor(...a) { if (a.length === 0) super(D.now() + add); else super(...a); } static now() { return D.now() + add; } };
    }, h);
    const quick = (id) => page.locator(`[data-nw-quick="${id}"]`).click();
    // Joy
    await quick('joy');
    await page.locator('[data-nw-joy] textarea').first().fill('Late joy');
    await later(3);
    await btn(page.locator('[data-nw-joy]'), 'Save joy').click();
    await wait(page, 700);
    const joys = (await memJSON(page, 'practice:joy:2026_11'))?.entries || [];
    const joy = joys.find(e => e.what === 'Late joy');
    ok(joy && /^2026-11-29T09:/.test(joy.happenedAt), 'Joy: opened at 9 PM, saved 3 hours later → dated at the save → ' + (joy && joy.happenedAt));
    // Went wrong
    await quick('wrong');
    await page.locator('[data-nw-wrong] textarea[aria-label="What went wrong"]').fill('Late wrong');
    await later(2);
    await btn(page.locator('[data-nw-wrong]'), 'Save').click();
    await wait(page, 700);
    const wrongs = (await memJSON(page, 'practice:wrong:2026_11'))?.entries || [];
    const w = wrongs.find(e => e.what === 'Late wrong');
    ok(w && /^2026-11-29T11:/.test(w.happenedAt), 'Went wrong: dated at the save → ' + (w && w.happenedAt));
    // A date he picked is kept as picked.
    await quick('joy');
    await page.locator('[data-nw-joy] textarea').first().fill('Picked joy');
    await page.locator('[data-nw-joy]').getByLabel('Date and time').fill('2026-11-27T08:15');
    await later(1);
    await btn(page.locator('[data-nw-joy]'), 'Save joy').click();
    await wait(page, 700);
    const picked = ((await memJSON(page, 'practice:joy:2026_11'))?.entries || []).find(e => e.what === 'Picked joy');
    ok(picked && picked.happenedAt === '2026-11-27T17:15:00.000Z', 'a date he picked is saved as picked → ' + (picked && picked.happenedAt));
    await finish(ctx, 'panel time');
  },

  async 'three keeps now'() {
    console.log("\n[My review P2: Today's three is not dated by the Practice field left set for the next rep]");
    const seed = { ...F.base(), 'practice:three-start': JSON.stringify({ start: '2026-11-20' }) };
    const ctx = await openPractice({ seed, now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    // He set the next Practice entry to yesterday morning and has not logged a rep yet.
    await page.getByLabel('Practice entry date and time', { exact: true }).fill('2026-11-27T08:00');
    await wait(page, 300);
    await page.locator('[data-pr-three-checkin] summary').click();
    await page.locator('#pr-three-checkin').fill('Did the reading');
    await btn(page, 'Save check-in').click();
    await wait(page, 800);
    const doc = await memJSON(page, 'practice:three:2026_11');
    const e = (doc?.entries || []).find(x => x.kind === 'checkin' && x.text === 'Did the reading');
    ok(e && e.date === '2026-11-28' && /^2026-11-29T06:/.test(e.happenedAt), "a check-in is dated when it is saved, today → " + (e && `${e.date} ${e.happenedAt}`));
    await finish(ctx, 'three keeps now');
  },

  async 'queued done already done'() {
    console.log('\n[My review P2: a Done waiting on this device for a step the sheet already shows done does not block Send to Ledger]');
    const fake = newFake();
    const ctx = await openLedger(fake);
    const { page } = ctx;
    await page.waitForSelector('[data-pr-ledger-open]');
    await page.locator('[data-pr-ledger-open]').first().click();
    await goOffline(page);
    await btn(step(page, 'Put the tax folder'), 'Done').click();
    await btn(step(page, 'Fill in page one'), 'Done').click();
    await wait(page, 600);
    // Meanwhile he ticks the first step in the sheet itself.
    fake.sheets.Ledger[1][0] = true;
    const n = writes(fake, 'update').length;
    await goOnline(page);
    await wait(page, 500);
    await page.locator('[data-pr-ledger-sendpending]').click();
    await wait(page, 1500);
    const t = await page.locator('[data-pr-ledger]').innerText();
    ok(!t.includes('kept on this device'), 'both waiting changes leave the list');
    ok(fake.sheets.Ledger[2][0] === true, 'the second step is written');
    ok(!writes(fake, 'update').slice(n).some(w => w.range === 'Ledger!A2' || w.range === 'Ledger!M2'), 'the step the sheet already shows done is not written again');
    await finish(ctx, 'queued done');
  },

  async 'note panel reads'() {
    console.log('\n[My review P2: the Note panel reads today and yesterday, not every notes doc]');
    const docs = { ...F.base() };
    for (let d = new Date('2026-09-01T12:00:00Z'); d <= new Date('2026-11-28T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      const day = d.toISOString().slice(0, 10), k = day.replace(/-/g, '_');
      docs[`notes:${k}`] = JSON.stringify({ date: day, notes: [{ id: `n${k}`, at: `${day}T18:00:00.000Z`, u: 1, tab: 'practice', text: `Note ${day}` }] });
    }
    const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
    const ctx = await openPage({ fakeFirestore: asDocs(docs), now: '2026-11-28T21:00:00' });
    const { page } = ctx;
    await wait(page, 2500);
    await page.evaluate(() => { window.__fakeReads = 0; });
    await page.locator('[data-nw-notebtn]').click();
    await wait(page, 1500);
    const reads = await page.evaluate(() => window.__fakeReads);
    const list = await page.$$eval('[data-nw-note-text]', els => els.map(e => e.innerText));
    ok(JSON.stringify(list) === JSON.stringify(['Note 2026-11-28', 'Note 2026-11-27']), "the panel lists today's and yesterday's notes → " + JSON.stringify(list));
    ok(reads <= 6, `opening the Note panel with 89 days of notes takes at most 6 reads → ${reads}`);
    await finish(ctx, 'note panel reads');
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
