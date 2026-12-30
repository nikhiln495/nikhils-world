// Dec 11, 2026 build: predictions that did not come true can say what went better (feedback u5wcih), the 0 to 10 ratings of a
// prediction are editable on the Predictions screen and in the day's history (2a95fc), and the Brain Dump lines for predictions,
// outcomes and Went wrong carry the ratings, the part and a note (the exact shapes are in docs/DATA-FORMAT.md).
// Run: NODE_PATH=$(npm root -g) node scripts/pred-dump-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage. Every Google request is aborted. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');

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
const NOW = '2026-12-11T10:00:00';
const cap = (id, tag, text, extra) => ({ id, at: '2026-12-10T19:00:00.000Z', happenedAt: '2026-12-10T19:00:00.000Z', u: 1, text, tag, status: 'device', dev: 'TEST phone', day: '2026-12-10', ...extra });
const capText = (page, id) => page.evaluate(i => { const c = window.nwBrainDump.captures().find(x => x.id === i); return c ? c.text : null; }, id);
const P = (id, extra) => ({ id, time: '10:00', practiceId: 'prediction-log', source: 'app-predict', happenedAt: '2026-12-10T19:00:00.000Z', ...extra });
const seed = (entries, caps = []) => asDocs({ ...F.base(),
  'practice:log:2026_12_10': JSON.stringify({ date: '2026-12-10', entries }),
  ...(caps.length ? { 'dump:captures:2026_12': JSON.stringify({ month: '2026_12', entries: caps }) } : {}) });
async function openPred(entries, caps, tab = 'Predictions') {
  const ctx = await openPage({ now: NOW, fakeFirestore: seed(entries, caps) });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await page.getByRole('tab', { name: tab, exact: true }).click();
  if (tab === 'History') await page.locator('#pr-hist-date').fill('2026-12-10');
  await wait(page, 1200);
  return ctx;
}
const rate = (scope, group, n) => scope.getByRole('radiogroup', { name: group }).getByRole('radio', { name: String(n), exact: true });

const checks = {
  async 'independent fields'() {
    const ctx = await openPred([]);
    const { page } = ctx;
    try {
      await page.locator('[data-nw-quick="predict"]').click();
      const panel = page.locator('[data-nw-predict]');
      ok(await btn(panel, 'Save prediction').isDisabled(), 'no empty prediction');
      await panel.getByLabel('Prediction', { exact: true }).fill('TEST the lift will be slow');
      await btn(panel, 'Save prediction').click();
      const waiting = page.locator('[data-pr-pred-waiting]').filter({ hasText: 'TEST the lift will be slow' });
      const card = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the lift will be slow' });
      const entry = async () => (await cloud(page, 'practice_log_2026_12_11')).entries.find(e => e.prediction === 'TEST the lift will be slow');
      await btn(waiting, 'Add what happened').click();
      const saved = await entry();
      ok(saved.likelihood === null && saved.severity == null && saved.before == null, 'words alone save without inventing a score');
      ok(await btn(waiting, 'Save what happened').isDisabled(), 'no empty outcome');
      await btn(waiting, 'Add consequences or what went better').click();
      await rate(waiting, 'How bad was it', 0).click();
      ok(await btn(waiting, 'Save what happened').isEnabled(), 'a consequence rating of zero can stand on its own');
      await btn(waiting, 'Partly').click();
      await waiting.getByLabel('What happened because of it').fill('TEST I took the stairs');
      await waiting.getByLabel('What went better than predicted').fill('TEST I got there early');
      await btn(waiting, 'Partly').click();
      await rate(waiting, 'After rating', 2).click();
      await waiting.getByLabel('What happened', { exact: true }).fill('TEST the lift was busy');
      const reopen = async () => {
        await wait(page, 1300);
        await page.getByRole('tab', { name: 'History', exact: true }).click();
        await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
      };
      await reopen();
      await btn(waiting, 'Add what happened').click();
      ok(await rate(waiting, 'After rating', 2).getAttribute('aria-checked') === 'true' &&
        await rate(waiting, 'How bad was it', 0).getAttribute('aria-checked') === 'true', 'both ratings survive closing the form');
      await btn(waiting, 'Save what happened').click();
      await btn(card, 'Add an update').click();
      const e = await entry();
      ok(e.after === 2 && e.consequenceBad === 0 && !e.result && e.outcome === 'TEST the lift was busy' &&
        e.consequence === 'TEST I took the stairs' && e.wentBetter === 'TEST I got there early', 'clearing the result retains all other answers');
      await rate(card, 'Fear now', 0).click();
      await card.getByLabel('What happened since').fill('TEST it arrived');
      await reopen();
      await btn(card, 'Add an update').click();
      await btn(card, 'Save update').click();
      await card.locator('[data-pr-pred-update]').filter({ hasText: 'TEST it arrived' }).waitFor();
      const u = (await entry()).updates[0];
      ok(u.fear === 0 && u.outcome === 'TEST it arrived', 'fear and words survive leaving and returning to an update');
    } finally { await finish(ctx, 'independent fields'); }
  },
  async 'went better'() {
    console.log('\n[Pred 1. A prediction that did not come true can say what went better than predicted (u5wcih)]');
    const ctx = await openPred([
      P('pb1', { prediction: 'TEST the bus will not come', before: 7, outcome: 'TEST it came on time', result: "didn't", after: 2 }),
      P('pb2', { prediction: 'TEST I will be late', before: 5, outcome: 'TEST five minutes late', result: 'partly', after: 4 }),
      P('pb3', { prediction: 'TEST they will be upset', before: 6, outcome: 'TEST they were upset', result: 'came true', after: 5 }),
    ]);
    const { page } = ctx;
    const box = page.locator('[data-pr-pred-better-month]');
    ok(await box.count() === 1 && /Didn't come true: 1; what went better written for 0/.test(await box.innerText()), "the month lists the predictions that didn't come true → " + (await box.innerText()).split('\n')[0]);
    const item = box.locator('[data-pr-pred-better-item]').filter({ hasText: 'TEST the bus will not come' });
    ok(await item.count() === 1 && /Nothing written yet about what went better/.test(await item.innerText()), 'the one that did not come true is there, with nothing written yet');
    // The months line and its list are as before: only came true or partly.
    const month = (await page.locator('[data-pr-pred-month]').first().innerText());
    ok(/^Dec 2026: 3 predictions: 2 came true or partly; consequences logged for 0/.test(month) && !/TEST the bus will not come/.test(month), 'the existing month line and list are unchanged → ' + month.split('\n')[0]);
    await btn(item, 'Add what went better').click();
    const field = item.getByLabel('What went better than predicted');
    ok(await field.count() === 1, 'a plain box: "What went better than predicted"');
    ok(await item.getByLabel('What happened because of it').count() === 0, "the consequence boxes are still only for came true or partly");
    await field.fill('TEST I got a seat and read my book');
    await btn(item, 'Save what happened').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'pb1');
    ok(e.wentBetter === 'TEST I got a seat and read my book', 'saved on the prediction as wentBetter → ' + e.wentBetter);
    ok(e.prediction === 'TEST the bus will not come' && e.before === 7 && e.outcome === 'TEST it came on time' && e.result === "didn't" && e.after === 2 && e.consequence === undefined, 'every existing field is as it was');
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/^Saved/.test(bar), 'the Saved bar says Saved (cloud) → ' + bar.split('\n')[0]);
    ok(/what went better written for 1/.test(await page.locator('[data-pr-pred-better-month]').innerText()), 'the month line counts it');
    const card = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the bus will not come' });
    ok(/Went better than predicted: TEST I got a seat and read my book/.test(await card.innerText()), 'the Predictions list shows it');
    // Partly has the box when editing; came true does not.
    const partly = page.locator('[data-pr-pred]').filter({ hasText: 'TEST I will be late' });
    await btn(partly, 'Edit outcome').click();
    ok(await partly.getByLabel('What went better than predicted').count() === 1 && await partly.getByLabel('What happened because of it').count() === 1, 'a partly outcome has both boxes');
    await btn(partly, 'Cancel').click();
    const true1 = page.locator('[data-pr-pred]').filter({ hasText: 'TEST they will be upset' });
    await btn(true1, 'Edit outcome').click();
    ok(await true1.getByLabel('What went better than predicted').count() === 0, 'a came true outcome has no such box');
    // Undo from the bar takes it off.
    await btn(true1, 'Cancel').click();
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1200);
    const e2 = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'pb1');
    ok(!e2.wentBetter, 'Undo takes it off again');
    await finish(ctx, 'went better');
  },

  async 'rating edit'() {
    console.log('\n[Pred 2. The before and after rating can be edited on the Predictions screen; the Brain Dump lines follow (2a95fc)]');
    const ctx = await openPred([P('pr1', { prediction: 'TEST the meeting will go badly', before: 6, bd: 'd_pr1', outcome: 'TEST it went fine', result: "didn't", after: 2, outcomeAt: '2026-12-10T22:00:00.000Z', outcomeBd: 'd_po1' })],
      [cap('d_pr1', 'predict:', 'TEST the meeting will go badly'), cap('d_po1', 'predict outcome:', "TEST it went fine (didn't)", { happenedAt: '2026-12-10T22:00:00.000Z' })]);
    const { page } = ctx;
    const card = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the meeting will go badly' });
    ok(/before 6\/10/.test(await card.innerText()) && /after 2\/10/.test(await card.innerText()), 'it shows before 6/10 and after 2/10');
    await btn(card, 'Edit prediction').click();
    ok(await card.locator('[data-pr-edit-ratings]').count() === 1, 'Edit prediction has the ratings');
    ok((await rate(card, 'Before rating', 6).getAttribute('aria-checked')) === 'true' && (await rate(card, 'After rating', 2).getAttribute('aria-checked')) === 'true', 'the current ratings are picked');
    await rate(card, 'Before rating', 8).click();
    await rate(card, 'After rating', 3).click();
    await btn(card, 'Save').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'pr1');
    ok(e.before === 8 && e.after === 3, 'saved: before 8, after 3 → ' + JSON.stringify([e.before, e.after]));
    ok((e.edits || []).some(x => x.field === 'before' && x.from === 6) && (e.edits || []).some(x => x.field === 'after' && x.from === 2), 'the old values are kept in its edits list');
    ok(e.prediction === 'TEST the meeting will go badly' && e.outcome === 'TEST it went fine' && e.result === "didn't", 'the rest is as it was');
    const bar = await page.locator('[data-nw-savedbar]').innerText();
    ok(/^Saved/.test(bar) && /Undo/.test(bar), 'the Saved bar says Saved, with Undo → ' + bar.split('\n')[0]);
    ok(await capText(page, 'd_pr1') === 'TEST the meeting will go badly · how sure or bad: 8/10', "the prediction's Brain Dump line carries the new rating → " + await capText(page, 'd_pr1'));
    ok(await capText(page, 'd_po1') === "TEST it went fine (didn't) · after: 3/10", "the outcome's line carries the new after rating → " + await capText(page, 'd_po1'));
    const card2 = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the meeting will go badly' });
    ok(/before 8\/10/.test(await card2.innerText()) && /after 3\/10/.test(await card2.innerText()), 'the screen shows the new numbers');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    const e2 = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'pr1');
    ok(e2.before === 6 && e2.after === 2, 'Undo puts the ratings back');
    ok(await capText(page, 'd_pr1') === 'TEST the meeting will go badly' && await capText(page, 'd_po1') === "TEST it went fine (didn't)", 'and the lines as they were');
    // Edit outcome still has the after rating.
    const card3 = page.locator('[data-pr-pred]').filter({ hasText: 'TEST the meeting will go badly' });
    await btn(card3, 'Edit outcome').click();
    await rate(card3, 'After rating', 5).click();
    await btn(card3, 'Save what happened').click();
    await wait(page, 1500);
    ok((await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'pr1').after === 5 && await capText(page, 'd_po1') === "TEST it went fine (didn't) · after: 5/10", 'the after rating from Edit outcome follows to its line too');
    await finish(ctx, 'rating edit');
  },

  async 'rating history'() {
    console.log("\n[Pred 3. The same ratings from the day's history, including taking one off]");
    const ctx = await openPred([P('ph1', { prediction: 'TEST the call will be awful', before: 9, bd: 'd_ph1', source: 'app-predict' })], [cap('d_ph1', 'predict:', 'TEST the call will be awful')], 'History');
    const { page } = ctx;
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'prediction-log' });
    ok(/before 9, after –/.test(await row.first().innerText()), 'History shows before 9, after – → ' + (await row.first().innerText()).split('\n')[1]);
    await btn(row.first(), 'Edit').click();
    ok(await row.first().locator('[data-pr-edit-ratings]').count() === 1, 'History Edit has the ratings');
    await rate(row.first(), 'Before rating', 4).click();
    await rate(row.first(), 'After rating', 1).click();
    await btn(row.first(), 'Save').click();
    await wait(page, 1500);
    let e = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'ph1');
    ok(e.before === 4 && e.after === 1, 'History saves before 4 and after 1 → ' + JSON.stringify([e.before, e.after]));
    ok(await capText(page, 'd_ph1') === 'TEST the call will be awful · how sure or bad: 4/10', 'the prediction line follows → ' + await capText(page, 'd_ph1'));
    const row2 = page.locator('[data-pr-hist-item]').filter({ hasText: 'prediction-log' });
    await btn(row2.first(), 'Edit').click();
    await rate(row2.first(), 'Before rating', 4).click();   // tapping the picked number clears it
    await btn(row2.first(), 'Save').click();
    await wait(page, 1500);
    e = (await cloud(page, 'practice_log_2026_12_10')).entries.find(x => x.id === 'ph1');
    ok(e.before == null && e.after === 1, 'tapping the picked number clears the rating');
    ok(await capText(page, 'd_ph1') === 'TEST the call will be awful', 'and the line leaves the part out → ' + await capText(page, 'd_ph1'));
    await finish(ctx, 'rating history');
  },

  async 'lines'() {
    console.log('\n[Pred 4. The Brain Dump lines: prediction, outcome and Went wrong carry the ratings, the part and a note]');
    const ctx = await openPage({ now: NOW, fakeFirestore: asDocs(F.base()) });
    const { page } = ctx;
    await wait(page, 2500);
    // Predict, with a note from the Saved bar.
    await page.locator('[data-nw-quick="predict"]').click();
    await page.getByLabel('Prediction', { exact: true }).fill('TEST the class will run long');
    await rate(page, 'How sure, 0 to 10', 7).click();
    await rate(page, 'How bad if it happens', 2).click();
    await page.getByRole('button', { name: 'Save prediction' }).click();
    await wait(page, 1500);
    const pred = await page.evaluate(() => window.nwBrainDump.captures().find(c => c.tag === 'predict:'));
    ok(pred && pred.text === 'TEST the class will run long · how sure: 7/10 · how bad if it happens: 2/10', 'predict: both expectations shown separately → ' + (pred && pred.text));
    await btn(page.locator('[data-nw-savedbar]'), 'Add note').click();
    await page.getByLabel('Note for this entry').fill('TEST because the last one did');
    await btn(page.locator('[data-nw-savedbar]'), 'Save note').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.prediction === 'TEST the class will run long');
    ok(e && e.myNote === 'TEST because the last one did', 'the note is on the entry');
    ok(await capText(page, pred.id) === 'TEST the class will run long · how sure: 7/10 · how bad if it happens: 2/10 · note: TEST because the last one did', 'and on its line → ' + await capText(page, pred.id));
    // Outcome, every part.
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
    await wait(page, 1000);
    const w = page.locator('[data-pr-pred-waiting]').filter({ hasText: 'TEST the class will run long' });
    ok(/How sure 7\/10 · How bad if it happens 2\/10/.test(await w.innerText()), 'both scores are on the waiting card');
    await btn(w, 'Edit prediction').click();
    ok(!await w.getByRole('radiogroup', { name: 'Before rating' }).count(), 'a split prediction has no legacy rating');
    await rate(w, 'How sure', 0).click();
    await rate(w, 'How bad if it happens', 2).click();
    await btn(w, 'Comparison').click();
    await btn(w, 'Save').click(); await wait(page, 1200);
    const revised = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === e.id);
    ok(revised.likelihood === 0 && revised.severity === null && revised.tags[0] === 'Comparison', 'edit can set zero, clear the other score and add Comparison');
    ok(await capText(page, pred.id) === 'TEST the class will run long · how sure: 0/10 · note: TEST because the last one did', 'the linked line follows both edits');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1200);
    const restored = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === e.id);
    ok(restored.likelihood === 7 && restored.severity === 2 && !restored.tags?.length && await capText(page, pred.id) === pred.text + ' · note: TEST because the last one did', 'Undo recovers both ratings, the tags and the line');
    await btn(w, 'Add what happened').click();
    await w.getByLabel('What happened', { exact: true }).fill('TEST it ran ten minutes over');
    await rate(w, 'After rating', 5).click();
    await btn(w, 'Partly').click();
    await w.getByLabel('What happened because of it').fill('TEST I missed the bus');
    await rate(w, 'How bad was it', 4).click();
    await w.getByLabel('What went better than predicted').fill('TEST I got to talk to Sam');
    await btn(w, 'Save what happened').click();
    await wait(page, 1500);
    const out = await page.evaluate(() => window.nwBrainDump.captures().find(c => c.tag === 'predict outcome:'));
    ok(out && out.text === 'TEST it ran ten minutes over (partly) · after: 5/10 · because of it: TEST I missed the bus (how bad 4/10) · went better: TEST I got to talk to Sam', 'predict outcome: "<outcome> (<result>) · after: <after>/10 · because of it: <consequence> (how bad <n>/10)" → ' + (out && out.text));
    // An outcome with only the words and the result: nothing else on the line.
    await page.locator('[data-nw-quick="predict"]').click();
    await page.getByLabel('Prediction', { exact: true }).fill('TEST the shop will be shut');
    await page.getByRole('radiogroup', { name: 'How sure, 0 to 10' }).getByRole('radio', { name: '3', exact: true }).click();
    await page.getByRole('button', { name: 'Save prediction' }).click();
    await wait(page, 1200);
    const w2 = page.locator('[data-pr-pred-waiting]').filter({ hasText: 'TEST the shop will be shut' });
    await w2.waitFor();
    ok((await w2.innerText()).includes('How sure 3/10'), 'quick add refreshes Predictions without leaving this screen');
    await btn(w2, 'Add what happened').click();
    await w2.getByLabel('What happened', { exact: true }).fill('TEST it was open');
    await btn(w2, "Didn't").click();
    await btn(w2, 'Save what happened').click();
    await wait(page, 1500);
    const out2 = await page.evaluate(() => window.nwBrainDump.captures().filter(c => c.tag === 'predict outcome:').map(c => c.text));
    ok(out2.includes("TEST it was open (didn't)"), 'a part he did not fill is left out → ' + JSON.stringify(out2));
    // Went wrong: which part, and a note.
    await page.locator('[data-nw-quick="wrong"]').click();
    await page.locator('textarea[aria-label="What went wrong"]').fill('TEST missed the class');
    await page.locator('[data-nw-wrong]').getByRole('button', { name: 'Nothing yet' }).click();
    await page.locator('input[aria-label="Which part"]').fill('Leaving the dorm');
    await page.locator('[data-nw-wrong]').getByRole('button', { name: 'Save' }).click();
    await wait(page, 1500);
    const wr = await page.evaluate(() => window.nwBrainDump.captures().find(c => c.tag === 'wrong:'));
    ok(wr && wr.text === 'TEST missed the class · did: Nothing yet · which part: Leaving the dorm', 'wrong: adds " · which part: <part>" → ' + (wr && wr.text));
    await btn(page.locator('[data-nw-savedbar]'), 'Add note').click();
    await page.getByLabel('Note for this entry').fill('TEST the alarm did not ring');
    await btn(page.locator('[data-nw-savedbar]'), 'Save note').click();
    await wait(page, 1500);
    ok(await capText(page, wr.id) === 'TEST missed the class · did: Nothing yet · which part: Leaving the dorm · note: TEST the alarm did not ring', 'a note on the entry goes on its line → ' + await capText(page, wr.id));
    await finish(ctx, 'lines');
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
