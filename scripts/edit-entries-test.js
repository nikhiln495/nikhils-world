const assert = require('node:assert/strict');
const fs = require('node:fs');
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');

const now = '2026-11-28T21:00:00Z';
const sheetLink = `https://docs.google.com/spreadsheets/d/${G.SHEET_ID}/edit#gid=0`;
const click = (scope, name) => scope.getByRole('button', { name, exact: true }).first().click({ timeout: 3500 });
const quick = (page, name) => page.locator(`[data-nw-quick="${name}"]`).click();
const when = '2026-11-27T08:15';
const asDocs = (entries) => Object.fromEntries(Object.entries(entries).map(([key, value]) => [
  key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) },
]));
const picker = (scope) => scope.locator('input[type="datetime-local"]').first();

const storedValue = (page, key) => page.evaluate(async key => JSON.parse((await window.storage.get(key)).value), key);
async function undoLast(page) {
  const saved = page.locator('[data-nw-savedbar]');
  await saved.getByRole('button', { name: 'Undo', exact: true }).waitFor({ timeout: 3500 });
  await page.waitForTimeout(750);
  await click(saved, 'Undo');
  await page.waitForTimeout(850);
}

const checks = {
  async 'quick entry dates'(page) {
    for (const [id, attr] of [['joy', 'joy'], ['wrong', 'wrong'], ['predict', 'predict'], ['dump', 'dump']]) {
      await quick(page, id);
      const panel = page.locator(`[data-nw-${attr}]`);
      assert.match(await picker(panel).inputValue({ timeout: 3500 }), /^2026-11-28T12:/);
      await picker(panel).fill(when);
      assert.equal(await picker(panel).inputValue(), when);
      await quick(page, id);
    }
  },
  async 'Recovered voice text stays on the device'(page) {
    await page.evaluate(() => {
      // Only invented rows. No Drive request or paid transcription.
      nwVrList = async () => ({ archive: true, rows: [], queue: {} });
      nwVrReadReview = async () => [{ audio: 'invented-audio-1', title: 'Original title', kind: 'draft', text: 'Booked a ferry' }];
    });
    await quick(page, 'dump');
    await click(page, 'Recover voice');
    await click(page, 'Load recordings');
    await click(page, 'Open recovered text');
    const list = page.getByRole('region', { name: 'Recovered text' });
    await list.locator('summary').click();
    await click(list, 'Edit text');
    await list.getByLabel('Edit recovered title').fill('Corrected title');
    await list.getByLabel('Edit recovered text').fill('Booked a train');
    await click(list, 'Save correction');
    assert.match(await list.innerText(), /Corrected title[\s\S]*Booked a train/);
    await click(list, 'Undo');
    assert.match(await list.innerText(), /Original title[\s\S]*Booked a ferry/);
    await click(list, 'Edit text');
    await list.getByLabel('Edit recovered text').fill('Booked a tram');
    await click(list, 'Save correction');
    await click(list, 'Close recovered text');
    await click(page, 'Open recovered text');
    await list.locator('summary').click();
    assert.match(await list.innerText(), /Booked a tram/);
    await click(list, 'Restore original');
    assert.match(await list.innerText(), /Booked a ferry/);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([...window.__fakeDocs])), /Booked a (train|tram|ferry)|Corrected title/);
  },
  async 'Vitals imported measurements and workouts'(page) {
    await click(page, 'Vitals');
    const key = 'apple-health-import';
    const input = { daily: { '2026-11-20': { steps: 523, hrv: 45 }, '2026-11-21': { steps: 52 } },
      workouts: [{ date: '2026-11-19', type: 'Walking', dur: 21, cal: 30 }] };
    await page.getByPlaceholder(/^Paste JSON from Health/).fill(JSON.stringify(input));
    await click(page, 'Import');
    const select = page.getByLabel('Edit imported health entry');
    await select.selectOption('2026-11-20');
    const pane = page.locator('[data-health-import-edit]');
    await pane.getByLabel('Date', { exact: true }).fill('2026-11-21');
    assert.equal(await pane.getByRole('button', { name: 'Save health entry' }).isDisabled(), true);
    await pane.getByLabel('Date', { exact: true }).fill('2026-11-22');
    await pane.getByLabel('steps').fill('928');
    await click(pane, 'Save health entry');
    await pane.waitFor({ state: 'hidden' });
    // The moved day leaves the menu immediately. The import lock clears after the storage callback.
    await page.locator('select[aria-label="Edit imported health entry"]:enabled').waitFor();
    assert.deepEqual((await storedValue(page, key)).daily, { '2026-11-21': { steps: 52 }, '2026-11-22': { steps: 928, hrv: 45 } });
    await undoLast(page);
    assert.deepEqual((await storedValue(page, key)).daily, input.daily);
    await select.selectOption('w:0');
    await pane.getByLabel('type').fill('Cycling');
    await click(pane, 'Save health entry');
    await pane.waitFor({ state: 'hidden' });
    assert.equal((await storedValue(page, key)).workouts[0].type, 'Cycling');
    await undoLast(page);
    assert.deepEqual((await storedValue(page, key)).workouts, input.workouts);
  },
  async 'Restore undo preserves later changes'(page) {
    const key = 'gatekeeper-name';
    const read = () => page.evaluate(async key => (await window.storage.get(key)).value,key);
    await page.evaluate(async key => {
      await window.storage.set(key,'Maple');
      window.confirm = () => true;
      window.restoreTest = () => window.nwRestoreBackup({format:3,entries:[{key,text:true,value:'Cedar'}]},true);
      return window.restoreTest();
    },key);
    assert.equal(await read(),'Cedar');
    await undoLast(page);
    assert.equal(await read(),'Maple');
    await page.evaluate(async key => {
      await window.restoreTest();
      await window.storage.set(key,'Birch');
    },key);
    await undoLast(page);
    assert.equal(await read(),'Birch');
  },
  async 'Fuel label undo'(page) {
    await click(page, 'Fuel');
    await click(page, 'edit label');
    const label = page.getByPlaceholder('What kind of day?');
    await label.fill('Invented day label');
    await click(page, 'Save');
    await label.waitFor({ state: 'hidden' });
    const hasLabel = async () => Object.values(await storedValue(page, 'nikhil-food-log-v1')).some(d => d.label === 'Invented day label');
    assert.equal(await hasLabel(), true);
    await undoLast(page);
    assert.equal(await hasLabel(), false);
  },
  async 'Kaizen project and generated tasks undo'(page) {
    await click(page, 'Kaizen');
    await click(page, 'Projects');
    await click(page, 'New');
    await page.getByPlaceholder('Project name').fill('Invented project');
    await click(page, 'Comparison');
    await click(page, 'Create + auto-build tasks');
    await page.waitForTimeout(850);
    const project = (await storedValue(page, 'kaizen3:projects')).find(p => p.name === 'Invented project');
    assert.ok(project);
    assert.deepEqual(project.tags, ['Comparison']);
    const attached = t => t.projectId === project.id;
    assert.ok((await storedValue(page, 'kaizen3:tasks')).some(attached));
    await undoLast(page);
    assert.ok(!(await storedValue(page, 'kaizen3:projects')).some(p => p.id === project.id));
    assert.ok(!(await storedValue(page, 'kaizen3:tasks')).some(attached));
  },
  async 'Play capture dates'(page) {
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByRole('button', { name: /^Catch \(/ }).click();
    const pane = page.locator('[data-play-catch]');
    await pane.getByLabel('Date and time').fill(when, { timeout: 3500 });
    await pane.locator('textarea').first().fill('Invented catch');
    await click(pane, 'CATCH IT');
    const row = pane.locator('[data-play-catch-entry]').filter({ hasText: 'Invented catch' });
    await click(row, 'Edit');
    await row.getByLabel('Edit catch text').fill('Changed catch');
    await row.getByLabel('Edit date and time').fill('2026-11-26T10:00');
    await click(row, 'Save edit');
    await pane.getByLabel('Edit catch text').waitFor({ state: 'hidden' });
    await pane.locator('[data-play-catch-entry]').getByText('Changed catch', { exact: true }).waitFor();
    const [hit] = await page.evaluate(async () => JSON.parse((await window.storage.get('creative-catch')).value));
    assert.equal(hit.text, 'Changed catch');
    assert.equal(hit.happenedAt, '2026-11-26T19:00:00.000Z');
    assert.match(hit.date, /^2026-11-28T21:/);
    page.once('dialog', d => d.accept());
    await click(pane.locator('[data-play-catch-entry]').filter({ hasText: 'Changed catch' }), 'delete');
    await pane.getByText('Changed catch', { exact: true }).waitFor({ state: 'hidden' });
    await undoLast(page);
    assert.deepEqual((await storedValue(page, 'creative-catch'))[0], hit);
  },
  async 'Fuel meal date'(page) {
    await click(page, 'Fuel');
    await click(page, '+ Add entry');
    await page.getByLabel('Meal date and time').fill(when, { timeout: 3500 });
    await page.getByPlaceholder('Meal label (e.g. Yogurt bowl)').fill('Invented meal');
    await click(page, 'Save');
    await page.getByRole('button', { name: '+ Add entry', exact: true }).waitFor();
    const stored = await page.evaluate(async () => JSON.parse((await window.storage.get('nikhil-food-log-v1')).value));
    const meal = Object.values(stored).flatMap(d => d.meals || []).find(m => m.label === 'Invented meal');
    assert.equal(meal.happenedAt, '2026-11-27T17:15:00.000Z');
    assert.match(meal.at, /^2026-11-28T21:/);
  },
  async 'Kaizen completed entry date'(page) {
    await click(page, 'Kaizen');
    await page.getByLabel('Ta-da date and time').fill(when, { timeout: 3500 });
    await page.getByPlaceholder('What just got done?').fill('Invented completed entry');
    await page.getByPlaceholder('What just got done?').press('Enter');
    const entry = page.locator('[title="Click to edit"]').filter({ hasText: 'Invented completed entry' });
    await entry.click();
    await click(page, 'Comparison');
    await page.getByLabel('Edit Ta-da date and time').fill('2026-11-26T10:00');
    await click(page, 'Save edit');
    await entry.waitFor();
    const stored = await page.evaluate(async () => JSON.parse((await window.storage.get('kaizen4:logs')).value));
    const edited = Object.values(stored).flatMap(d => d.done || []).find(e => e.text === 'Invented completed entry');
    assert.deepEqual(edited.tags, ['Comparison']);
    assert.equal(edited.happenedAt, '2026-11-26T19:00:00.000Z');
  },
  async 'Arc session date'(page) {
    await click(page, 'Kaizen');
    await click(page, 'Arc');
    await page.getByRole('button', { name: /Sessions & Foci/ }).click();
    await page.getByRole('button', { name: /Add manually/ }).click();
    await page.getByLabel('Session date and time').fill(when, { timeout: 3500 });
    await page.getByLabel('Session notes').fill('Invented session notes');
    await click(page, 'Save session');
    const row = page.locator('[data-nw-session]');
    await row.getByText('Brighton session', { exact: false }).click();
    await click(row, 'Edit session');
    await row.getByLabel('Edit session notes').fill('Edited session notes');
    await row.getByLabel('Quotes, one per line').fill('Invented first line\nInvented second line');
    await row.getByLabel('Edit session date and time').fill('2026-11-26T10:00');
    await click(row, 'Save edit');
    await row.getByRole('button', { name: 'Edit session' }).waitFor();
    const [hit] = await page.evaluate(async () => JSON.parse((await window.storage.get('session-summaries')).value));
    assert.equal(hit.raw_notes, 'Edited session notes');
    assert.deepEqual(hit.notable_quotes, ['Invented first line', 'Invented second line']);
    await undoLast(page);
    const [restored] = await storedValue(page, 'session-summaries');
    assert.deepEqual(restored.notable_quotes, []);
    assert.equal(restored.raw_notes, 'Invented session notes');
    assert.equal(hit.happenedAt, '2026-11-26T19:00:00.000Z');
  },
  async 'Feedback withdrawal undo'(page) {
    await click(page, 'System');
    const list = page.locator('[data-nw-feedback-list]');
    await list.getByLabel('Feedback for the app (System tab)').fill('Withdraw this invented feedback');
    await click(list, 'Save feedback');
    const row = list.locator('[data-nw-feedback-item]').filter({ hasText: 'Withdraw this invented feedback' });
    await row.waitFor();
    await undoLast(page);
    assert.equal(await row.count(), 0);
    const { entries: [original] } = await storedValue(page, 'feedback:app');
    assert.equal(original.text, 'Withdraw this invented feedback');
    assert.equal(original.status, 'new');
    assert.equal(original.revisions[0].withdrawn, true);
  },
  async 'Feedback tag protects newer writing on save and Undo'(page) {
    await click(page, 'System');
    const list = page.locator('[data-nw-feedback-list]');
    await list.getByLabel('Feedback for the app (System tab)').fill('Invented feedback');
    await click(list, 'Save feedback');
    const row = list.locator('[data-nw-feedback-item]');
    assert.doesNotMatch(await list.innerText(),/Comparison/);
    await page.evaluate(async () => {
      await nwFeedbackRevise((await nwFeedbackRead())[0].id,{tags:['Comparison'],answer:'TEST prior'});
      window.dispatchEvent(new Event('nw-feedback-changed'));
    });
    await row.getByText(/TEST prior/).waitFor();
    await click(row, 'Edit');
    assert.doesNotMatch(await list.innerText(),/Comparison/);
    await row.getByLabel('Edit feedback answer').fill('TEST changed');
    await page.evaluate(async () => nwFeedbackRevise((await nwFeedbackRead())[0].id, { text: 'Invented newer feedback' }));
    await click(row, 'Save edit');
    await row.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    const read = async () => page.evaluate(async () => nwFeedbackLatest((await nwFeedbackRead())[0]));
    assert.equal((await read()).text, 'Invented newer feedback');
    assert.deepEqual((await read()).tags, ['Comparison']);
    assert.equal((await read()).answer,'TEST changed');
    await undoLast(page);
    assert.deepEqual((await read()).tags, ['Comparison']);
    assert.equal((await read()).answer,'TEST prior');
    assert.equal((await read()).text, 'Invented newer feedback');
  },
  async 'Feedback append-only edit'(page) {
    await click(page, 'System');
    const list = page.locator('[data-nw-feedback-list]');
    await list.getByLabel('Feedback date and time').fill(when, { timeout: 3500 });
    await list.getByLabel('Feedback for the app (System tab)').fill('Invented feedback');
    await click(list, 'Save feedback');
    const row = list.locator('[data-nw-feedback-item]');
    await click(row, 'Edit');
    await row.getByLabel('Edit feedback text').fill('Updated invented feedback');
    await click(row, 'Save edit');
    await row.getByRole('button', { name: 'Edit', exact: true }).waitFor();
    await row.getByText('Updated invented feedback', { exact: true }).waitFor();
    const { entries: [hit] } = await page.evaluate(async () => JSON.parse((await window.storage.get('feedback:app')).value));
    assert.equal(hit.text, 'Invented feedback');
    assert.equal(hit.status, 'new');
    assert.equal(hit.revisions[0].text, 'Updated invented feedback');
  },
  async 'Witness history edit'(page) {
    await click(page, 'Kaizen');
    await page.getByRole('button', { name: 'History (1)', exact: true }).click();
    const row = page.locator('[data-witness-entry]');
    await click(row, 'Edit');
    await row.getByLabel('Edit transition date and time').fill(when, { timeout: 3500 });
    await row.getByLabel('Edit activity after').fill('Read the article');
    await click(row, 'Save edit');
    await row.getByText('Read the article', { exact: false }).waitFor();
    const [hit] = await page.evaluate(async () => JSON.parse((await window.storage.get('transition-log')).value));
    assert.equal(hit.happenedAt, '2026-11-27T17:15:00.000Z');
    assert.equal(hit.to, 'Read the article');
  },
  async 'Vitals check-in time'(page) {
    await click(page, 'Vitals');
    await click(page, 'Medications');
    await page.getByLabel('Medication check-in date and time').fill(when, { timeout: 3500 });
    await page.getByRole('button', { name: /Etilaam/ }).first().click();
    const row = page.locator('[data-med-check-in]').filter({ hasText: 'Etilaam' });
    await click(row, 'Edit time');
    await row.getByLabel('Edit medication date and time').fill('2026-11-26T10:00');
    await click(row, 'Save edit');
    await row.getByRole('button', { name: 'Edit time' }).waitFor();
    const stored = await page.evaluate(async () => JSON.parse((await window.storage.get('med-log-daily')).value));
    assert.equal(stored['2026-11-28'].Etilaam, true);
    assert.equal(stored['2026-11-28'].__timing.Etilaam.happenedAt, '2026-11-26T19:00:00.000Z');
  },
  async 'Practice writing and restored originals'(page) {
    const ask = 'practice:asks:2026_11_28', ramp = 'practice:ramp:2026_11_28', wrong = 'practice:wrong:2026_11';
    const read = key => page.evaluate(async k => JSON.parse((await window.storage.get(k)).value).entries[0], key);
    const answer = JSON.stringify({ works: 'First observation', question: 'What next?' });
    const turn = { id: 'try1', at: now, kind: 'try', text: 'Initial attempt', mode: 'ask', result: JSON.parse(answer) };
    const original = {
      [ask]: { id: 'a-test', at: now, kind: 'compare', words: 'A question', text: answer, prompt: 'Original prompt', myTry: 'First try' },
      [ramp]: { id: 'r-test', at: now, words: 'Plan request', result: { options: [{ title: 'Make tea', steps: [{ text: 'Set out kettle', minutes: 4, kind: 'other' }] }] } },
      [wrong]: { id: 'w-test', at: now, what: 'Wrong turn', myTry: turn.text, compare: turn.result, thread: [turn] },
    };
    await page.evaluate(async entries => {
      for (const [key, entry] of Object.entries(entries)) await window.storage.set(key, JSON.stringify({ entries: [entry] }));
    }, original);
    await click(page, 'Practice');
    await page.getByRole('tab', { name: 'History' }).click();
    const row = text => page.locator('[data-pr-hist-item]').filter({ hasText: text });
    const undo = () => undoLast(page);
    const q = row('A question');
    await click(q, 'Edit');
    await q.getByLabel('Claude’s answer · What works').fill('Corrected observation');
    await q.getByLabel('Your try').fill('Corrected try');
    await q.getByLabel('Entry note').fill('My own note');
    await picker(q).fill('2026-11-28T08:15');
    await click(q, 'Save');
    await q.locator('[data-pr-writing-edit]').waitFor({ state: 'hidden' });
    await q.getByText('Corrected observation', { exact: true }).waitFor();
    const saved = await read(ask);
    assert.equal(saved.prompt, 'Original prompt');
    assert.deepEqual(JSON.parse(saved.text), { works: 'Corrected observation', question: 'What next?' });
    assert.equal(saved.edits[0].from.text, answer);
    assert.equal(saved.myTry, 'Corrected try');
    assert.equal(saved.myNote, 'My own note');
    assert.equal(saved.happenedAt, '2026-11-28T17:15:00.000Z');
    assert.equal(saved.at, now);
    await undo();
    assert.equal((await read(ask)).text, answer);
    assert.equal((await read(ask)).myNote, undefined);
    await q.getByText('First observation', { exact: true }).waitFor();

    const plan = row('Plan request');
    await click(plan, 'Edit');
    const step = plan.getByLabel('Claude’s answer · Option 1 · Step 1 · Text');
    await step.fill('Fill the kettle');
    await click(plan, 'Save');
    await plan.locator('[data-pr-writing-edit]').waitFor({ state: 'hidden' });
    await plan.getByText(/Option 1: Make tea.*Fill the kettle/).waitFor();
    assert.deepEqual((await read(ramp)).result.options[0].steps[0], { text: 'Fill the kettle', minutes: 4, kind: 'other' });
    await undo();
    assert.deepEqual((await read(ramp)).result, original[ramp].result);

    const w = row('Wrong turn');
    await click(w, 'Edit');
    await click(w, 'Compare');
    const reply = w.locator('[data-nw-wrong-turn]');
    await click(reply, 'Edit reply');
    await reply.getByLabel('Your reply').fill('Revised attempt');
    await reply.getByLabel('Claude’s answer · What works').fill('Different assessment');
    await click(reply, 'Save');
    await w.locator('[data-nw-wrong-turn]').waitFor({ state: 'hidden' });
    const revised = await read(wrong);
    assert.equal(revised.thread[0].result.works, 'Different assessment');
    assert.equal(revised.myTry, 'Revised attempt');
    assert.deepEqual(revised.compare, revised.thread[0].result);
    await undo();
    assert.deepEqual((await read(wrong)).thread, [turn]);
  },
  async 'Homework editing, deletion, recovery and stale actions'(page) {
    const key = 'practice:homework', read = () => storedValue(page, key);
    const seed = await read();
    seed.items[0].tags = ['routine'];
    seed.items[1].note = 'Keep this note';
    seed.items[1].updates[0].note = 'Keep this update note';
    seed.items[1].updates[0].edits = [{ writing: true, from: { text: 'Original update' } }];
    delete seed.items[0].due;
    delete seed.items[0].status;
    seed.items.push({ title: 'Old assignment', status: 'done: in session' });
    await page.evaluate(([key, doc]) => window.storage.set(key, JSON.stringify(doc)), [key, seed]);
    await click(page, 'Practice');
    const active = page.locator('[data-pr-homework="open"]');
    const one = active.filter({ hasText: seed.items[0].title });
    const two = active.filter({ hasText: seed.items[1].title });
    await click(one, 'Edit homework');
    assert.equal(await active.count(), 2);
    const form = one.locator('[data-pr-writing-edit]');
    await form.getByLabel('Homework', { exact: true }).fill('Read a chapter');
    await form.getByLabel('Due').fill('Next Friday');
    await form.getByLabel('Status').fill('started');
    await form.getByLabel('Entry note').fill('By the window');
    await picker(form).fill(when);
    await click(form, 'Comparison');
    await click(form, 'Save');
    await form.waitFor({ state: 'hidden', timeout: 3500 });
    await active.getByText('Read a chapter', { exact: true }).waitFor();
    const changed = (await read()).items[0];
    assert.deepEqual(changed.tags, ['routine', 'Comparison']);
    assert.equal(changed.due, 'Next Friday');
    assert.equal(changed.status, 'started');
    assert.equal(changed.note, 'By the window');
    assert.equal(changed.assigned, '2026-11-27');
    assert.equal(changed.happenedAt, '2026-11-27T17:15:00.000Z');
    assert.equal(changed.edits[0].from.title, seed.items[0].title);
    assert.equal(changed.source, seed.items[0].source);
    await undoLast(page);
    assert.deepEqual(await read(), seed);
    await click(two, 'Delete');
    assert.deepEqual(await read(), seed);
    await click(two, 'Tap again to delete');
    await two.waitFor({ state: 'hidden' });
    const deleted = await read();
    assert.ok(Date.parse(deleted.items[1].deletedAt));
    delete deleted.items[1].deletedAt;
    assert.deepEqual(deleted, seed);
    await page.getByRole('tab', { name: 'Dr. Shobha' }).click();
    await click(page, 'Homework history (1)');
    const removed = page.locator('[data-pr-homework="deleted"]');
    const history = await removed.innerText();
    for (const expected of ['Assigned 2026-09-25', 'Removed 2026-11-28', 'Keep this note', '2026-10-01', 'Did it twice', 'Keep this update note'])
      assert.ok(history.includes(expected), 'History should include ' + expected);
    assert.equal(await removed.getByRole('button', { name: /^(Edit homework|Edit update|Add update|Delete)$/ }).count(), 0);
    await removed.locator('summary').click();
    assert.match(await removed.innerText(), /Original update/);
    assert.ok((await read()).items[1].deletedAt, 'reading the record does not restore it');
    await click(removed, 'Restore');
    await two.waitFor();
    assert.deepEqual(await read(), seed);
    await undoLast(page);
    assert.ok((await read()).items[1].deletedAt);
    await click(page.locator('[data-nw-savedbar]'), 'OK');
    await page.locator('[data-nw-history] button').first().click();
    await click(page, 'Undo last action');
    await two.waitFor();
    assert.deepEqual(await read(), seed);
    // The weekly review may reorder items, then a second device may change one before Undo.
    await click(one, 'Delete');
    await page.evaluate(async k => {
      const doc = JSON.parse((await window.storage.get(k)).value);
      doc.items.reverse();
      await window.storage.set(k, JSON.stringify(doc));
    }, key);
    await click(one, 'Tap again to delete');
    await one.waitFor({ state: 'hidden' });
    assert.ok((await read()).items[2].deletedAt);
    const later = await read();
    later.items[2].title = 'Edited on another device';
    await page.evaluate(([k, doc]) => window.storage.set(k, JSON.stringify(doc)), [key, later]);
    await undoLast(page);
    assert.deepEqual(await read(), later);
  },
  async 'Homework dismissal uses the local clock and returns without a reload'(page) {
    const key = 'practice:homework', read = () => storedValue(page, key);
    await click(page, 'Practice');
    const card = page.locator('[data-pr-homework="open"]').filter({ hasText: F.homework.items[0].title });
    await card.waitFor();
    const wake = () => page.evaluate(() => window.dispatchEvent(new Event('nw-open-waking')));
    await wake();
    await click(page, 'Standing');
    await click(page, 'Next');
    const first = page.getByText(/^First thing on today's plan:/);
    assert.match(await first.innerText(), /Self-forgiveness sentence/);
    await click(page, '✕ Close');
    await click(card, 'Dismiss until');
    const time = card.getByLabel('Show again at (local time)');
    await time.fill(when);
    await click(card, 'Dismiss');
    await card.getByRole('alert').waitFor();
    assert.deepEqual(await read(), F.homework);
    await time.fill('2026-11-29T08:23');
    await click(card, 'Dismiss');
    await card.waitFor({ state: 'hidden' });
    const hidden = await read();
    assert.equal(hidden.items[0].dismissedUntil, '2026-11-29T17:23:00.000Z');
    delete hidden.items[0].dismissedUntil;
    assert.deepEqual(hidden, F.homework);
    await wake();
    await page.getByText(/^First thing on today's plan: Count to 60/).waitFor();
    await click(page, '✕ Close');
    await undoLast(page);
    assert.deepEqual(await read(), F.homework);
    await page.clock.install({ time: new Date(now) });
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true }));
    await click(card, 'Dismiss until');
    await time.fill('2026-11-28T12:03');
    await click(card, 'Dismiss');
    await card.waitFor({ state: 'hidden' });
    assert.match(await page.locator('[data-nw-savedbar]').innerText(), /On this device only/);
    await page.getByRole('tab', { name: 'Dr. Shobha' }).click();
    await click(page, 'Dismissed homework (1)');
    const hiddenCard = page.locator('[data-pr-homework="dismissed"]');
    assert.match(await hiddenCard.innerText(), /2026-11-28 12:03/);
    await click(hiddenCard, 'Show now');
    await card.waitFor();
    assert.deepEqual(await read(), F.homework);
    await undoLast(page);
    await card.waitFor({ state: 'hidden' });
    await page.clock.fastForward(60000);
    assert.equal(await card.count(), 0);
    await page.clock.fastForward(120000);
    await card.waitFor({ timeout: 3500 });
    assert.equal(await hiddenCard.count(), 0);
    assert.equal((await read()).items[0].status, 'open');
  },
  async 'Practice lists keep sources and undo'(page) {
    const item = (key, index) => page.evaluate(async ([k, i]) => JSON.parse((await window.storage.get(k)).value).items[i], [key, index]);
    const hw = 'practice:homework', queue = 'practice:shobha-queue', gaps = 'practice:outside-map';
    const undo = () => undoLast(page);
    await click(page, 'Practice');
    await page.getByRole('tab', { name: 'Dr. Shobha' }).click();
    await click(page, 'Edit update');
    const form = page.locator('[data-pr-writing-edit]');
    await form.getByLabel('Homework update').fill('Once, not twice');
    await click(form, 'Comparison');
    await form.getByLabel('Entry note').fill('After lunch');
    await picker(form).fill(when);
    await click(form, 'Save');
    await form.waitFor({ state: 'hidden' });
    const update = (await item(hw, 1)).updates[0];
    assert.equal(update.by, 'Nikhil (app)');
    assert.equal(update.text, 'Once, not twice');
    assert.deepEqual(update.tags, ['Comparison']);
    assert.equal(update.note, 'After lunch');
    assert.equal(update.date, '2026-11-27');
    await undo();
    assert.deepEqual(await item(hw, 1), F.homework.items[1]);
    await click(page, 'Reopen');
    await page.getByText(/Queue for Dr. Shobha \(3 open\)/).waitFor();
    assert.equal((await item(queue, 2)).status, 'open');
    await undo();
    assert.deepEqual(await item(queue, 2), F.shobhaQueue.items[2]);
    await page.getByRole('tab', { name: 'Gaps' }).click();
    await click(page, 'Edit gap');
    await form.getByLabel('Option 1').fill('Window insulation');
    await click(form, 'Save');
    await form.waitFor({ state: 'hidden' });
    assert.deepEqual((await item(gaps, 0)).options, ['Window insulation']);
    await undo();
    assert.deepEqual(await item(gaps, 0), F.outsideMap.items[0]);
    await click(page, 'Edit gap');
    await form.getByLabel('Option 1').fill('My draft');
    await page.evaluate(async k => {
      const doc = JSON.parse((await window.storage.get(k)).value);
      doc.items[0].options = ['Changed elsewhere'];
      await window.storage.set(k, JSON.stringify(doc));
    }, gaps);
    await click(form, 'Save');
    await form.getByRole('alert').waitFor();
    assert.deepEqual((await item(gaps, 0)).options, ['Changed elsewhere']);
    assert.equal(await form.getByLabel('Option 1').inputValue(), 'My draft');
  },
  async 'Count attempt edit'(page) {
    await click(page, 'Practice');
    await page.getByRole('tab', { name: 'History' }).click();
    await page.locator('#pr-hist-date').fill('2026-11-27');
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'Voice fixture' });
    await click(row, 'Edit');
    await row.getByLabel('Count attempt 1 date and time').fill(when, { timeout: 3500 });
    await row.getByLabel('Count attempt 1 seconds').fill('61.5');
    await click(row, 'Save');
    await row.getByRole('button', { name: 'Save', exact: true }).waitFor({ state: 'hidden' });
    const hit = await page.evaluate(async () => JSON.parse((await window.storage.get('practice:log:2026_11_27')).value).entries[0]);
    assert.equal(hit.counts[0].seconds, 61.5);
    assert.equal(hit.counts[0].happenedAt, '2026-11-27T17:15:00.000Z');
    assert.equal(hit.counts[0].at, '2026-11-27T18:00:00.000Z');
  },
  async 'older voice rep edit'(page) {
    await click(page, 'Practice');
    await page.getByRole('tab', { name: 'History' }).click();
    await page.locator('#pr-hist-date').fill('2026-11-27');
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'Voice fixture' });
    await click(row, 'Edit');
    await picker(row).fill('2026-11-26T10:00');
    await row.getByLabel('Entry text').fill('Edited voice fixture');
    await click(row, 'Save');
    await row.getByRole('button', { name: 'Save', exact: true }).waitFor({ state: 'hidden' });
    const hit = await page.evaluate(async () => JSON.parse((await window.storage.get('practice:log:2026_11_27')).value).entries[0]);
    assert.equal(hit.source, 'voice');
    assert.equal(hit.note, 'Edited voice fixture');
    assert.equal(hit.happenedAt, '2026-11-26T19:00:00.000Z');
    assert.equal(hit.at, '2026-11-27T18:00:00.000Z');
    assert.ok(hit.u >= Date.parse(now));
    await page.locator('#pr-hist-date').fill('2026-11-26');
    await page.locator('[data-pr-hist-item]').getByText('Edited voice fixture', { exact: true }).waitFor();
  },
  async 'Ledger one tap and exact undo'(page, fake) {
    await click(page, 'Practice');
    await page.locator('[data-pr-ledger-open]').first().click();
    const row = page.locator('[data-pr-ledger-step]').filter({ hasText: 'Put the tax folder' });
    const before = fake.sheets.Ledger.map(r => r.slice());
    await click(row, 'Done');
    await row.getByRole('button', { name: 'Undone', exact: true }).waitFor({ timeout: 3500 });
    assert.equal(await page.locator('[data-pr-ledger-preview]').count(), 0);
    assert.equal(fake.sheets.Ledger[1][0], true);
    await click(row, 'Undone');
    await row.getByRole('button', { name: 'Done', exact: true }).waitFor({ timeout: 3500 });
    assert.equal(String(fake.sheets.Ledger[1][0]).toUpperCase(), String(before[1][0]).toUpperCase());
    assert.equal(fake.sheets.Ledger[1][12], before[1][12]);
  },
  async 'cascade includes tasks and worries'(page, fake) {
    await click(page, 'Practice');
    await click(page, 'Stuck');
    await page.locator('[data-pr-cascade-open]').click();
    const cascade = page.locator('[data-pr-cascade]');
    await click(cascade, 'Next');
    assert.match(await cascade.innerText(), /new line with task: for a task or worry: for a worry/i);
    await cascade.getByLabel('The cascade').fill('worry: plants drying out\nI am worried I will forget.\ntask: water the plants\ntask: set a reminder');
    await click(cascade, 'Put it in the Brain Dump');
    await page.waitForFunction(() => window.nwBrainDump.captures().some(c => c.text.includes('task: set a reminder') && c.status === 'sent'));
    const text = fake.doc.paras.map(p => p.text);
    assert.ok(text.includes('worry: plants drying out'));
    assert.ok(text.some(line => line === 'task: water the plants'));
    assert.ok(text.some(line => line.startsWith('task: set a reminder')));
    assert.ok(text.includes('I am worried I will forget.'));
  },
  // The first screen (Home since Dec 24, 2026) and Play both have the button while he is signed out.
  async 'Google retry on Home and Play'(page) {
    await page.evaluate(() => {
      window.google = { accounts: { oauth2: { initTokenClient: cfg => ({
        requestAccessToken: () => cfg.error_callback({ type: 'popup_failed_to_open' }),
      }) } } };
    });
    const button = page.getByRole('button', { name: 'Connect Google', exact: true });
    await button.click({ timeout: 3500 });
    await page.locator('[role="alert"]:visible').getByText("Google sign-in didn't work. Try again.", { exact: true }).waitFor({ timeout: 3500 });
    assert.equal(await button.isVisible(), true);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    assert.equal(await button.isVisible(), true);
    await button.click({ timeout: 3500 });
    await page.locator('[role="alert"]:visible').getByText("Google sign-in didn't work. Try again.", { exact: true }).waitFor({ timeout: 3500 });
  },
};

async function main() {
  let failed = 0;
  try { assert.match(fs.readFileSync('CLAUDE.md', 'utf8'), /Every entry the app records can be edited later, including the date and time it happened, and can carry a note\. A new entry type gets a date-and-time control, a note field and an edit path when it is added\./); }
  catch (e) { failed++; console.error('Standing rule missing'); }
  for (const [name, check] of Object.entries(checks)) {
    if (process.argv[2] && !name.startsWith(process.argv[2])) continue;
    const ledger = name.startsWith('Ledger');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [] }, sheet: { Ledger: G.ledgerValues(), Rules: G.RULES_ROWS } });
    let ctx;
    try {
      ctx = await openPage({
        now, fakeFirestore: asDocs({ ...F.base(),
          'transition-log': JSON.stringify([{ from: 'Closed notebook', to: 'Read book', secs: 5, at: '2026-11-28T18:00:00.000Z' }]), 'practice:log:2026_11_27': JSON.stringify({ date: '2026-11-27', entries: [
          { id: 'voice-fixture', practiceId: 'countdown', source: 'voice', note: 'Voice fixture', counts: [{ n: 1, seconds: 53, at: '2026-11-27T18:00:00.000Z' }], time: '09:00', at: '2026-11-27T18:00:00.000Z' },
        ] }) }), token: ledger || name.startsWith('cascade') || name.startsWith('Recovered voice'), google: fake.handler,
        device: ledger ? { __nw_ledger_link: JSON.stringify(sheetLink) } : null,
      });
      await check(ctx.page, fake);
      assert.deepEqual(ctx.errors, []);
      console.log('PASS', name);
    } catch (e) { failed++; console.error('FAIL', name, e.message); }
    finally { await ctx?.browser.close(); }
  }
  process.exitCode = failed ? 1 : 0;
}
main().catch(e => { console.error(e); process.exitCode = 1; });
