// Dec 25, 2026 build (app), his words of that day: "make joys and everything like that multi-entry compatible like tasks and worries … also joys should
// also count as wins". Several joys, wins, predictions, things that went wrong and pieces of feedback in one box, each its own entry with its own Brain
// Dump line and one Undo for all of them; and a joy is a win too unless he turns that off.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-many-test.js [joys|wrong|predict|feedback|wins|counts|comparison]
// The fake Firestore from p1-check.js runs the real window.storage. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const bar = (page) => page.locator('[data-nw-savedbar]').first();
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const NOW = '2026-12-22T14:00:00', JOY = 'practice_joy_2026_12', LOG = 'practice_log_2026_12_22', CAPS = 'dump_captures_2026_12', WRONG = 'practice_wrong_2026_12';
const open = async (docs = {}) => { const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), ...docs }) }); await wait(ctx.page, 2500); return ctx; };
const quick = async (page, name) => { await btn(page, name).last().click(); await wait(page, 500); };
const live = (doc) => ((doc || {}).entries || []).filter(e => !e.deleted);
const caps = async (page) => ((await cloud(page, CAPS)) || { entries: [] }).entries.filter(c => c.status !== 'removed' && !c.deleted);
// Pasting is a real paste event with its text, then the text itself (a fill does not fire one).
const paste = async (page, box, text) => {
  await box.evaluate((el, t) => { const d = new DataTransfer(); d.setData('text', t); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text);
  await box.fill(text); await wait(page, 300);
};

const parts = {
  async joys() {
    console.log('\n[1. Several joys]');
    const ctx = await open();
    const { page } = ctx, J = page.locator('[data-nw-joy]');
    await quick(page, 'Joy');
    const box = J.getByLabel('What happened', { exact: true });
    await box.fill('TEST one joy');
    ok(await J.locator('[data-nw-dump-split]').count() === 0 && await btn(J, 'Save joy').count() === 1, 'one line: as before, nothing extra on the screen');
    await box.fill('TEST saw a heron\n- TEST laughed with Fig about the soup\n2. TEST warm socks\n\n');
    await wait(page, 300);
    ok(await btn(J, 'Save 3 joys').count() === 1 && /3 joys/.test(await J.locator('[data-nw-dump-split]').innerText()), 'three lines: "Save 3 joys", with the choice to keep them as one');
    ok(await btn(J, 'Win').getAttribute('aria-pressed') === 'true', 'and Win is on');
    await wait(page, 1300);
    await btn(J, 'Save 3 joys').click(); await wait(page, 1300);
    const list = live(await cloud(page, JOY)), lines = await caps(page);
    ok(list.length === 3 && JSON.stringify(list.map(e => e.what)) === JSON.stringify(['TEST saw a heron', 'TEST laughed with Fig about the soup', 'TEST warm socks']), 'three entries in the order written, without the dash and the number');
    ok(new Set(list.map(e => e.id)).size === 3 && list.every(e => e.win === undefined && lines.some(c => c.id === e.bd && c.tag === 'joy:' && c.text.startsWith(e.what))), 'each with its own Brain Dump line; nothing is written about Win, because a joy is one');
    ok((list[1].facets || []).includes('humor') && !(list[0].facets || []).includes('humor'), 'Humor is worked out for each of them');
    ok(/^Saved/.test((await bar(page).innerText()).trim()), 'the Saved bar shows');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(live(await cloud(page, JOY)).length === 0 && (await caps(page)).length === 0, 'one Undo takes all three back, and their lines');
    // As one, a marker word, and a paste.
    await quick(page, 'Joy');
    if (await J.count() === 0) await quick(page, 'Joy');
    await box.fill('TEST line one\nTEST line two'); await wait(page, 200);
    await btn(J, 'All one joy').click(); await wait(page, 200);
    await btn(J, 'Win').click(); await wait(page, 200);
    await btn(J, 'Save joy').click(); await wait(page, 1200);
    let last = live(await cloud(page, JOY));
    ok(last.length === 1 && last[0].what === 'TEST line one\nTEST line two' && last[0].win === false, '"All one joy" keeps both lines in one entry; Win tapped off is remembered');
    if (await J.count() === 0) await quick(page, 'Joy');
    await box.fill('TEST first part\nstill the first. Next one: TEST the second'); await wait(page, 300);
    ok(await btn(J, 'Save 2 joys').count() === 1, '"next one" splits them by itself');
    await box.fill(''); await wait(page, 200);
    await paste(page, box, 'TEST pasted line 1\nTEST pasted line 2');
    ok(await btn(J, 'Save joy').count() === 1 && await J.locator('[data-nw-dump-split]').count() === 1, 'a pasted block starts as one entry, with the choice to split it');
    await finish(ctx, 'joys');
  },
  async wrong() {
    console.log('\n[2. Several things that went wrong]');
    const ctx = await open();
    const { page } = ctx, W = page.locator('[data-nw-wrong]');
    await quick(page, 'Went wrong');
    await W.getByLabel('What went wrong', { exact: true }).fill('TEST burnt the toast\nTEST missed the tram'); await wait(page, 300);
    ok(await btn(W, 'Save all 2').count() === 1, 'two lines: "Save all 2"');
    await btn(W, 'Save all 2').click(); await wait(page, 1300);
    const list = live(await cloud(page, WRONG)), lines = await caps(page);
    ok(list.length === 2 && list[0].what === 'TEST burnt the toast' && list[1].what === 'TEST missed the tram' && list.every(e => lines.some(c => c.id === e.bd && c.tag === 'wrong:')), 'two entries, each with its own line');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(live(await cloud(page, WRONG)).length === 0 && (await caps(page)).length === 0, 'one Undo for both');
    await finish(ctx, 'wrong');
  },
  async predict() {
    console.log('\n[3. Several predictions, each with its own rating]');
    const ctx = await open();
    const { page } = ctx, P = page.locator('[data-nw-predict]');
    await quick(page, 'Predict');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the kettle will whistle\nTEST the tram will be full'); await wait(page, 300);
    const rate = P.locator('[data-nw-predict-rate]');
    const score = (i, name, n) => rate.nth(i).getByRole('radiogroup', { name }).getByRole('radio', { name: String(n), exact: true });
    ok(await rate.count() === 2 && await btn(P, 'Save 2 predictions').isEnabled(), 'each has its own optional ratings, and both can be saved without scores');
    const row = await rate.first().locator('[role="radio"]').evaluateAll(els => ({ n: els.length, tops: new Set(els.map(e => Math.round(e.getBoundingClientRect().top))).size, h: Math.min(...els.map(e => e.getBoundingClientRect().height)), right: Math.max(...els.map(e => e.getBoundingClientRect().right)) }));
    ok(row.n === 22 && row.tops === 2 && row.h >= 36 && row.right <= 390, 'each 0 to 10 scale fits one row on a phone → ' + JSON.stringify(row));
    await score(0, 'How sure', 3).click();
    await score(0, 'How bad if it happens', 0).click();
    await score(1, 'How bad if it happens', 6).click();
    ok(await btn(P, 'Save 2 predictions').isEnabled(), 'severity alone does not require a likelihood rating');
    await score(1, 'How sure', 9).click();
    await rate.nth(0).getByLabel('New tag').fill('kitchen');
    await btn(rate.nth(0), 'Add tag').click();
    await btn(rate.nth(1), 'Comparison').click();
    await rate.nth(1).getByLabel('New tag').fill('travel');
    await rate.nth(0).getByLabel('Date and time').fill('2026-12-22T13:45');
    await rate.nth(1).getByLabel('Date and time').fill('2026-11-30T22:15');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the tram will be full\nTEST the kettle will whistle');
    ok(await score(0, 'How sure', 9).getAttribute('aria-checked') === 'true' && await rate.nth(1).getByLabel('Date and time').inputValue() === '2026-12-22T13:45', 'changing the order keeps the ratings and dates with the words');
    await wait(page, 1300);
    await quick(page, 'Predict');
    await quick(page, 'Predict');
    ok(await score(1, 'How bad if it happens', 0).getAttribute('aria-checked') === 'true' && await rate.first().getByLabel('New tag').inputValue() === 'travel', 'the draft restores both rows including zero and the unfinished tag');
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1300);
    const predictions = async id => live(await cloud(page, id)).filter(e => e.practiceId === 'prediction-log');
    const prior = 'practice_log_2026_11_30';
    const [one] = await predictions(LOG), [two] = await predictions(prior), lines = await caps(page);
    ok(one?.likelihood === 3 && one.severity === 0 && one.time === '13:45' && one.tags.join() === 'kitchen', 'the first day has its own ratings, tag and time');
    ok(two?.likelihood === 9 && two.severity === 6 && two.time === '22:15' && two.tags.join() === 'Comparison,travel' && two.prediction === 'TEST the tram will be full', 'the other day has the second prediction and only its tags');
    ok([one, two].every(e => e && !('before' in e) && lines.some(c => c.id === e.bd && c.tag === 'predict:' && c.happenedAt === e.happenedAt && c.day === (e === one ? '2026-12-22' : '2026-11-30'))), 'both linked captures carry the right day and time');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(!(await predictions(LOG)).length && !(await predictions(prior)).length && !(await caps(page)).length, 'one Undo removes both days and their captures');
    await quick(page, 'Predict');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the kettle will whistle\nTEST the kettle will whistle');
    await score(0, 'How sure', 0).click(); await score(1, 'How sure', 8).click();
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the kettle may beep\nTEST the kettle will whistle');
    ok(await score(0, 'How sure', 0).getAttribute('aria-checked') === 'true' && await score(1, 'How sure', 8).getAttribute('aria-checked') === 'true', 'editing the first of two identical lines keeps both of their ratings');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the kettle will whistle\nTEST the kettle will whistle');
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1200);
    const same = await predictions(LOG);
    ok(same.length === 2 && same[0].likelihood === 0 && same[1].likelihood === 8 && same.every(e => e.severity === undefined && !e.tags?.length) && same[0].id !== same[1].id, 'identical wording still gets two independent entries without a made-up severity');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(!(await predictions(LOG)).length && !(await caps(page)).length, 'one Undo also works within a day');
    // A second-day failure must not strand a partial batch or consume a draft.
    await quick(page, 'Predict');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST it will rain\nTEST the wind will stop');
    await score(0, 'How sure', 6).click(); await score(1, 'How sure', 1).click();
    await rate.nth(1).getByLabel('Date and time').fill('2026-11-30T03:12');
    const failWrite = (key, nth = 1) => page.evaluate(({ key: wanted, nth }) => {
      const real = window.storage.set;
      window.storage.set = async (key, value) => {
        if (key !== wanted || --nth) return real(key, value);
        window.storage.set = real;
        return false;
      };
    }, { key, nth });
    await failWrite('practice:log:2026_11_30');
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1200);
    ok(/not saved/i.test(await bar(page).innerText()) && !(await predictions(LOG)).length && !(await predictions(prior)).length && !(await caps(page)).length, 'a failed day rolls back the earlier day before adding any lines');
    ok(await btn(P, 'Save 2 predictions').isEnabled() && await score(0, 'How sure', 6).getAttribute('aria-checked') === 'true', 'the two predictions remain ready to retry');
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1200);
    const snapshot = async () => {
      const entries = [...await predictions(LOG), ...await predictions(prior)];
      const lines = await caps(page);
      return JSON.stringify([entries.map(({ u, ...e }) => e), lines.map(c => [c.id, c.text, c.happenedAt, c.status, c.send?.sig])]);
    };
    const original = await snapshot();
    await failWrite('practice:log:2026_11_30');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(/could not finish undo/i.test(await bar(page).innerText()) && original === await snapshot(), 'a failed second day of Undo puts the first day back with both lines intact');
    await btn(bar(page), 'OK').click();
    const history = page.locator('[data-nw-history]');
    await btn(history, 'Actions').click();
    await failWrite('dump:captures:2026_12', 2);
    await btn(history, 'Undo last action').click(); await wait(page, 1200);
    ok(/could not undo/i.test(await history.innerText()) && original === await snapshot(), 'a failure undoing the second linked line restores both days and the first line');
    await btn(history, 'Undo last action').click(); await wait(page, 1200);
    ok(!(await predictions(LOG)).length && !(await predictions(prior)).length && !(await caps(page)).length, 'retrying Undo from Actions removes both days and both lines');
    await btn(history, 'Close').click();
    await quick(page, 'Predict');
    await P.getByLabel('Prediction', { exact: true }).fill('TEST the rain will stop\nTEST the wind will rise');
    await score(0, 'How sure', 6).click(); await score(1, 'How sure', 1).click();
    await rate.nth(1).getByLabel('Date and time').fill('2026-11-30T03:12');
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1200);
    await page.evaluate(async () => {
      const key = 'practice:log:2026_11_30', doc = JSON.parse((await window.storage.get(key)).value);
      const row = doc.entries.find(e => !e.deleted && e.practiceId === 'prediction-log');
      row.edits = [{ at: new Date().toISOString(), field: 'severity', from: null, to: 7 }];
      row.severity = 7; row.u = Date.now();
      await window.storage.set(key, JSON.stringify(doc));
    });
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok((await predictions(LOG)).length === 1 && (await predictions(prior))[0]?.severity === 7 && (await caps(page)).length === 2 && /could not finish undo/i.test(await bar(page).innerText()), 'a later change on day two blocks Undo before it removes anything on day one');
    await finish(ctx, 'predict');
  },
  async feedback() {
    console.log('\n[4. Several pieces of feedback]');
    const ctx = await open();
    const { page } = ctx, B = page.locator('[data-nw-feedback]');
    await quick(page, 'Feedback');
    const box = B.getByLabel('Feedback for the app', { exact: true });
    await box.fill('TEST the first\nTEST the second'); await wait(page, 300);
    ok(await btn(B, 'Save feedback').count() === 1, 'lines of feedback start as one piece, because one is often long');
    await btn(B, 'Each line on its own').click(); await wait(page, 200);
    ok(await btn(B, 'Comparison').count() === 0, 'feedback omits Comparison');
    await btn(B, 'Save 2 pieces of feedback').click(); await wait(page, 1200);
    const list = live(await cloud(page, 'feedback_app'));
    ok(list.length === 2 && list.every(e => e.status === 'new') && list[0].text === 'TEST the first', 'split when he asks: two entries, each with its own status');
    ok(list.length === 2 && list.every(e => !e.tags?.includes('Comparison')), 'neither piece gains an unrelated label');
    await finish(ctx, 'feedback');
  },
  async wins() {
    console.log('\n[5. Several wins, and wins: lines in the Brain Dump]');
    const ctx = await open();
    const { page } = ctx;
    await btn(page, 'Wins').first().click(); await wait(page, 1000);
    await btn(page, 'Add a win').click(); await wait(page, 300);
    const A = page.locator('[data-nw-win-add]');
    await A.getByLabel('What was the win').fill('TEST paid the bill\nTEST called the bank'); await wait(page, 300);
    ok(await btn(A, 'Win').count() <= 1 && await btn(A, 'Save 2 wins').count() === 1, 'two lines: "Save 2 wins"');
    await btn(A, 'Save 2 wins').click(); await wait(page, 1300);
    const list = live(await cloud(page, JOY));
    ok(list.length === 2 && list.every(e => e.source === 'app') && (await caps(page)).length === 2, 'two wins with a line each');
    await finish(ctx, 'wins');
  },
  async comparison() {
    console.log('\n[Comparison across entry types]');
    const ctx = await open({ 'notes:2026_12_22': { date: '2026-12-22', notes: [
      { id: 'note_other', tab: 'kaizen', at: '2026-12-22T19:11:00.000Z', text: 'TEST other note', tags: ['Town'] },
    ] } });
    const { page } = ctx;
    page.setDefaultTimeout(5500);
    await quick(page, 'Dump');
    const dump = page.locator('[data-nw-dump]');
    await dump.getByLabel('Brain Dump text').fill('TEST worried about the ferry');
    await btn(dump, 'comparison:').click(); await btn(dump, 'worry:').click();
    await btn(dump, 'Send').click(); await wait(page, 1200);
    const tag = async () => (await caps(page)).find(c => c.text.includes('ferry'))?.tag;
    ok(await tag() === 'worry: comparison:', 'picking Comparison first preserves the worry as the main tag');
    await page.locator('[data-nw-notebtn]').click();
    const note = page.locator('[data-nw-quicknote]');
    await note.getByLabel('Quick note').fill('TEST two boats');
    await btn(note, 'Comparison').click(); await btn(note, 'Save note').click(); await wait(page, 800);
    const notes = (await cloud(page, 'notes_2026_12_22')).notes;
    ok(notes.some(n => n.text === 'TEST two boats' && n.tags?.includes('Comparison')), 'the quick note keeps its label');
    await btn(page, 'Practice').first().click();
    await page.getByRole('tab', {name: 'History'}).click(); await wait(page, 1000);
    const day = page.locator('[data-pr-history]'), row = day.locator('[data-pr-hist-item]').filter({hasText:'TEST worried about the ferry'}).first();
    await btn(day, 'Comparison (2)').click();
    ok((await day.innerText()).includes('TEST two boats') && !(await day.innerText()).includes('TEST other note') && await row.count() === 1, 'History can show just comparisons from different forms');
    await btn(day, 'Show all').click();
    ok((await day.innerText()).includes('TEST other note'), 'Show all restores the day');
    await btn(row, 'Edit').click(); await btn(row, 'Comparison').click();
    await btn(row, 'Save edit').click(); await wait(page, 800);
    ok(await tag() === 'worry:', 'removing Comparison leaves the worry tag intact');
    await btn(bar(page), 'Undo').click(); await wait(page, 900);
    ok(await tag() === 'worry: comparison:', 'Undo restores both labels');
    ok(await page.evaluate(() => {
      const arr = ['Town', 'COMPARISON:'];
      return window.nwComparisonTag(arr, true).length === 2 && window.nwComparisonTag(arr, false).join() === 'Town';
    }), 'case and the colon do not create duplicates or remove other labels');
    const other = day.locator('[data-pr-hist-item]').filter({ hasText: 'TEST other note' });
    await btn(other, 'Edit').click(); await btn(other, 'Comparison').click();
    const edit = patch => page.evaluate(p => nwEditNote('notes:2026_12_22', 'note_other', p), patch);
    await edit({ text: 'TEST newer words' });
    await btn(other, 'Save edit').click(); await wait(page, 700);
    const read = async () => (await cloud(page, 'notes_2026_12_22')).notes.find(n => n.id === 'note_other');
    ok((await read()).text === 'TEST newer words' && (await read()).tags.join() === 'Town,Comparison', 'changing a label does not replace a newer note');
    await edit({ tags: ['Comparison', 'Town', 'Park'] });
    await btn(bar(page), 'Undo').click(); await wait(page, 650);
    ok((await read()).tags.join() === 'Comparison,Town,Park', 'Undo protects a later tag change');
    await finish(ctx, 'comparison');
  },
  async counts() {
    console.log('\n[6. A joy counts as a win]');
    const E = (id, more) => ({ id, at: `2026-12-2${id.slice(-1)}T20:00:00.000Z`, happenedAt: `2026-12-2${id.slice(-1)}T20:00:00.000Z`, time: '11:00', what: `TEST ${id}`, who: [], u: 1, ...more });
    const ctx = await open({ 'practice:joy:2026_12': { month: '2026_12', entries: [E('joy_0'), E('joy_1', { win: false }), E('win_2', { kind: 'win', source: 'app' }), E('hard_2', { kind: 'challenge', facets: ['challenge'], source: 'app' })] } });
    const { page } = ctx;
    await btn(page, 'Wins').first().click(); await wait(page, 1200);
    await page.getByRole('group', { name: 'Kind', exact: true }).or(page.locator('body')).first().waitFor();
    await btn(page, 'Win').first().click(); await wait(page, 400);
    const shown = (await page.locator('[data-nw-win]').allInnerTexts()).join(' | ');
    ok(/TEST joy_0/.test(shown) && /TEST win_2/.test(shown) && !/TEST joy_1/.test(shown) && !/TEST hard_2/.test(shown), 'the kind "Win" lists the joy and the win, not the joy he turned off nor the challenge');
    await btn(page, 'All kinds').click(); await wait(page, 300);
    const row = page.locator('[data-nw-win]').filter({ hasText: 'TEST joy_0' }).first();
    ok(/Joy/.test(await row.innerText()), 'and it is still shown as a joy');
    await finish(ctx, 'counts');
  },
};
(async () => {
  const want = process.argv.slice(2).filter(a => a !== 'all');
  for (const name of Object.keys(parts)) if (!want.length || want.includes(name)) await parts[name]();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
