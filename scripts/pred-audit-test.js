// Prediction reviews at phone width. Real app storage over the fake Firestore and invented entries only.
const assert = require('node:assert/strict');
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const key = 'practice:log:2026_12_11', id = 'practice_log_2026_12_11';
const earlier = { at: '2026-11-10T19:00:00Z', field: 'before', from: 3, to: 5, wasGuess: true, confirmed: false };
const word = 'TEST They replied   right away. 💛';
const log = {
  date: '2026-12-11',
  entries: [
    { id: 'guess', practiceId: 'prediction-log', time: '10:00', at: '2026-12-11T19:00:00Z',
      prediction: 'TEST The message might get a reply.', before: 8, tags: ['messages'], result: 'came true', after: 0,
      outcome: word, outcomeAt: '2026-12-11T20:15:00Z', wentBetter: 'TEST a quick response',
      stepNotes: [{ step: 1, note: 'TEST The message might get a reply.' }, { step: 3, note: word }, { step: 4, note: 'Yes, they replied' }],
      est: { before: true, after: true, result: true, wentBetter: true, tags: true, outcomeAt: true }, u: 1 },
    { id: 'mine', practiceId: 'prediction-log', time: '08:00', at: '2026-12-11T17:00:00Z',
      prediction: 'TEST The bus might leave early.', before: 5, edits: [earlier, { ...earlier, from: 10, to: null },
        { ...earlier, from: 10, to: 0, undone: true }, { ...earlier, from: 10, to: 0, conflict: true }], u: 1 },
  ],
};
const seed = Object.fromEntries(Object.entries({ ...F.base(), [key]: JSON.stringify(log) }).map(([key, value]) =>
  [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const rating = (scope, name, n) => scope.getByRole('radiogroup', { name }).getByRole('radio', { name: String(n), exact: true });
let passes = 0;
function ok(test, message) { assert.ok(test, message); console.log('  ✓ ' + message); passes++; }

async function main() {
  const { browser, page, errors } = await openPage({ now: '2026-12-11T12:00:00', fakeFirestore: seed });
  try {
    await btn(page, 'Practice').click();
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
    const audit = page.locator('[data-pr-pred-audit]'), card = page.locator('[data-pr-pred]').filter({ hasText: 'message might' });
    const guessed = field => card.locator('[data-pr-guess="' + field + '"]');
    const getEntry = () => page.evaluate(id => JSON.parse(window.__fakeDocs.get(id).value).entries.find(e => e.id === 'guess'), id);
    const bar = page.locator('[data-nw-savedbar]');
    const undo = async () => {
      await page.waitForTimeout(700); // the saved bar ignores accidental taps for the first 500 ms
      await btn(bar, 'Undo').click();
      await bar.filter({ hasText: 'Removed' }).waitFor();
    };
    ok((await audit.innerText()).includes('2 new · 1 completed'), 'today counts both new and completed predictions');
    const lines = await page.evaluate(e => {
      e.est = { ...e.est, prediction: true, outcome: true, consequenceBad: true, consequence: true };
      e.consequence = 'TEST more messages';
      e.consequenceBad = 2;
      return [nwPredictLine(e), nwOutcomeLine(e)];
    }, log.entries[0]);
    ok(lines[0] === log.entries[0].prediction + ' (guessed)' && lines[1] === word + ' (guessed) (came true) · result guessed',
      'linked Brain Dump lines label inferred text and results and omit unconfirmed numbers and details');
    const waiting = page.locator('[data-pr-pred-waiting]').filter({ hasText: 'bus might leave' });
    await btn(waiting, 'Edit prediction').click();
    ok(await waiting.getByLabel('Entry text', { exact: true }).inputValue() === log.entries[1].prediction, 'a waiting prediction opens for editing without first recording a result');
    await btn(waiting, 'Cancel').click();
    await btn(audit, 'Review guesses (1)').click();
    ok(await page.locator('[data-pr-pred]').count() === 1 && await card.locator('[data-pr-guess]').count() === 6, 'review shows only unconfirmed entries and labels every guess');
    ok((await guessed('before').textContent()).includes('Before guessed') && (await guessed('after').textContent()).includes('After guessed'),
      'ratings name the guessed field even when the controls wrap onto another line');
    ok(await guessed('outcome').count() === 0 && (await card.textContent()).includes(word), 'the exact original reply has no guessed badge');
    await btn(card, 'Confirm after').click();
    await guessed('after').waitFor({ state: 'hidden' });
    let e = await getEntry();
    ok(e.after === 0 && !e.est.after && e.est.before && e.edits.some(x => x.wasGuess && x.confirmed && x.from === 0 && x.to === 0), 'confirming zero clears just that badge and records it');
    await undo();
    await guessed('after').waitFor();
    e = await getEntry();
    ok(e.est.after && e.edits.some(x => x.wasGuess && x.confirmed && x.undone), 'Undo reopens the guess and retains its history');
    await btn(card, 'Edit guessed before').click();
    await rating(card, 'Before rating', 4).click();
    await btn(card, 'Save').click();
    await guessed('before').waitFor({ state: 'hidden' });
    e = await getEntry();
    ok(e.before === 4 && !e.est.before && e.est.result && e.est.tags && e.est.after, 'editing the before score leaves unrelated guesses open');
    ok(e.edits.some(x => x.field === 'before' && x.wasGuess && !x.confirmed && x.from === 8 && x.to === 4), 'the correction keeps both numbers');
    await audit.locator('summary').click();
    const stats = audit.locator('[data-pr-pred-accuracy]');
    ok((await stats.innerText()).includes('2 reviewed · average gap 3.0 · guesses averaged 1.0 too high'), 'average absolute gap and signed bias omit clears, conflicts and undone confirmations');
    const months = await stats.locator('[data-pr-pred-accuracy-month]').allInnerTexts();
    ok(months.length === 2 && months[0].includes('4.0 too high') && months[1].includes('2.0 too low'), 'monthly before scores show both directions');
    await undo();
    await guessed('before').waitFor();
    e = await getEntry();
    ok(e.before === 8 && e.est.before && e.edits.some(x => x.wasGuess && x.field === 'before' && x.undone), 'Undo of a correction restores the old guess without losing the edit');
    await btn(card, 'Edit guessed went better').click();
    await card.getByLabel('What went better than predicted').fill('TEST I got an immediate reply.');
    await btn(card, 'Save what happened').click();
    await guessed('wentBetter').waitFor({ state: 'hidden' });
    e = await getEntry();
    ok(e.wentBetter === 'TEST I got an immediate reply.' && e.est.result && e.est.outcomeAt && e.est.after, 'a came true outcome still allows correcting went better and clears only that guess');
    ok(e.outcome === word && JSON.stringify(e.stepNotes) === JSON.stringify(log.entries[0].stepNotes), 'the reply and earlier wording of the step notes stay verbatim');
    for (const field of ['after', 'tags', 'outcome date and time', 'result', 'before']) {
      await btn(card, 'Confirm ' + field).click();
      await btn(card, 'Confirm ' + field).waitFor({ state: 'hidden' });
    }
    await page.getByText('No guesses left to review.').waitFor();
    ok((await stats.innerText()).includes('3 reviewed · average gap 0.7 · guesses averaged 0.7 too low'), 'confirmations count as exact matches and reviewed entries leave the queue');
    await btn(audit, 'Show all predictions').click();
    await card.locator('[data-pr-pred-reviews] summary').click();
    ok((await card.innerText()).includes('TEST a quick response → TEST I got an immediate reply.'), 'reviewed guesses can be inspected later');
    const stale = await page.evaluate(async original => {
      try { await pEditEntry('2026_12_11', { id: original.id }, { before: 1 }, { original }); } catch (error) { return error.message; }
    }, log.entries[0]);
    ok(/prediction changed/.test(stale) && (await getEntry()).before === 8, 'a stale review cannot overwrite a score that was already confirmed');
    await page.evaluate(() => window.nwDrafts.put('practice', 'pred-outcome:2026-12-11:guess', {
      predictionVersion: 'older', value: 'TEST An older unsaved reply',
    }));
    await btn(card, 'Edit outcome').click();
    const discard = btn(card, 'Discard draft and load saved values');
    await discard.waitFor();
    ok(await btn(card, 'Save what happened').isDisabled() && (await card.getByLabel('What happened', { exact: true }).inputValue()).includes('older unsaved'),
      'a restored stale draft stays readable and cannot replace a later outcome');
    await discard.click();
    ok(await card.getByLabel('What happened', { exact: true }).inputValue() === word, 'discarding a stale draft restores the original words');
    const entries = await page.evaluate(id => JSON.parse(window.__fakeDocs.get(id).value).entries, id);
    assert.deepEqual(entries.find(x => x.id === 'mine'), log.entries[1]);
    ok(errors.length === 0, 'other entries unchanged and no console errors ' + errors.join(' '));
  } finally { await browser.close(); }
  await attribution();
  console.log('\n' + passes + ' passed, 0 failed');
}
async function attribution() {
  const oldKey = 'practice:log:2026_12_10', oldId = 'practice_log_2026_12_10';
  const guess = { ...log.entries[0], suggested: true, consolidator: { attribution: 'uncertain', captureId: 'original', quote: 'TEST private evidence' },
    happenedAt: log.entries[0].at, bd: 'original', outcomeBd: 'copy', edits: [{ ...earlier, from: 10, to: 0 }] };
  const pointers = { month: '2026_12', entries: ['happenedAt', 'outcomeAt'].map(field => ({
    id: oldKey + '#guess#' + field, key: oldKey, entryId: 'guess', field, day: log.date, u: 1,
  })) };
  const others = ['to_me', 'other'].map((attribution, i) => ({
    id: 'other' + i, practiceId: 'prediction-log', time: '08:10', at: '2026-12-11T17:10:00Z', prediction: 'TEST attribution ' + i,
    consolidator: { attribution }, u: 1,
  }));
  const entries = [guess, ...others, log.entries[1]].map(e => ({ ...e, at: e.at.replace(log.date, '2026-12-10') }));
  const captures = { month: '2026_12', entries: ['original', 'copy'].map((id, i) => ({
    id, text: 'TEST original ' + i, tag: i ? 'predict outcome:' : 'wins:', at: guess.at, day: log.date,
    dev: 'Other Phone abcd', status: 'device', u: 1,
  })) };
  const fixture = { ...seed, [id]: { ...seed[id], value: JSON.stringify({ ...log, entries: [] }) },
    [oldId]: { key: oldKey, value: JSON.stringify({ date: '2026-12-10', entries }), updatedAt: new Date(1000) },
    practice_moved_2026_12: { key: 'practice:moved:2026_12', value: JSON.stringify(pointers), updatedAt: new Date(1000) },
    dump_captures_2026_12: { key: 'dump:captures:2026_12', value: JSON.stringify(captures), updatedAt: new Date(1000) } };
  const { browser, page, errors } = await openPage({ now: '2026-12-11T12:00:00', fakeFirestore: fixture });
  try {
    await btn(page, 'Practice').click();
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click();
    const audit = page.locator('[data-pr-pred-audit]'), cards = page.locator('[data-pr-pred]');
    const card = cards.filter({ hasText: 'message might' });
    const current = () => page.evaluate(id => JSON.parse(window.__fakeDocs.get(id).value).entries.find(e => e.id === 'guess'), oldId);
    const bar = page.locator('[data-nw-savedbar]');
    const undo = async () => {
      await page.waitForTimeout(700);
      await btn(bar, 'Undo').click();
    };
    await btn(audit, 'Review guesses (3)').waitFor();
    ok((await page.locator('[data-pr-pred-record]').innerText()).includes('All time (1 logged)') &&
      await btn(page.locator('[data-pr-pred-waiting]'), 'Delete').count() === 1, 'only personal predictions count and waiting cards have Delete');
    await btn(audit, 'Review guesses (3)').click();
    const labels = await cards.locator('[data-nw-moment-attribution]').allInnerTexts();
    ok(labels.length === 3 && ['Said to me', 'Someone else', 'Who said this?'].every(x => labels.includes(x)),
      'the review queue includes attribution decisions even without estimated scores');
    await audit.locator('summary').click();
    ok((await audit.innerText()).includes('1 reviewed · average gap 2.0') && !await btn(card, 'Confirm before').count() &&
      !(await card.innerText()).includes('private evidence'), 'unconfirmed ownership excludes scores and hides private evidence');
    await btn(card, 'Mine').click();
    await btn(card, 'Confirm before').waitFor();
    let e = await current();
    ok(e.confirmedMine && e.suggested === false && e.est.before && e.consolidator.attribution === 'uncertain' &&
      e.edits.some(x => x.field === 'confirmedMine' && x.to), 'Mine preserves attribution and marks ownership separately from scores');
    await undo();
    await btn(card, 'Mine').waitFor();
    e = await current();
    ok(!e.confirmedMine && e.suggested && e.est.before, 'Undo of Mine restores the suggestion');
    await btn(card, 'Someone else').click();
    await card.waitFor({ state: 'hidden' });
    e = await current();
    ok(e.deleted && e.deletedReason === 'other' && e.deletedAt && e.prediction === guess.prediction && e.outcome === word && e.edits.length > 1,
      'Someone else records why the prediction was hidden while retaining its history and original words');
    await undo();
    await card.waitFor();
    e = await current();
    ok(!e.deleted && !e.deletedReason && e.restoredAt && e.suggested, 'Undo of Someone else restores the suggestion');
    await btn(card, 'Delete').click();
    await btn(card, 'Tap again to delete').click();
    await card.waitFor({ state: 'hidden' });
    ok((await current()).deleted, 'Delete works on the review card');
    await page.getByRole('tab', { name: 'History' }).click();
    await btn(page, 'Deleted from this day (1)').click();
    await btn(page.locator('[data-pr-hist-deleted]'), 'Restore').click();
    await page.locator('[data-pr-hist-deleted]').waitFor({ state: 'hidden' });
    const stored = await page.evaluate(id => [id, 'dump_captures_2026_12', 'practice_moved_2026_12'].map(k => JSON.parse(window.__fakeDocs.get(k).value)), oldId);
    assert.deepEqual(stored[1], captures);
    assert.deepEqual(stored[2], pointers);
    for (const other of entries.slice(1)) assert.deepEqual(stored[0].entries.find(x => x.id === other.id), other);
    ok(!(await current()).deleted && errors.length === 0, 'History restores a moved prediction and all linked captures, pointers and sibling records stay unchanged');
  } finally { await browser.close(); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
