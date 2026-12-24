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
    await page.getByLabel('Edit Ta-da date and time').fill('2026-11-26T10:00');
    await click(page, 'Save edit');
    await entry.waitFor();
    const stored = await page.evaluate(async () => JSON.parse((await window.storage.get('kaizen4:logs')).value));
    const edited = Object.values(stored).flatMap(d => d.done || []).find(e => e.text === 'Invented completed entry');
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
    await row.getByLabel('Edit session date and time').fill('2026-11-26T10:00');
    await click(row, 'Save edit');
    await row.getByRole('button', { name: 'Edit session' }).waitFor();
    const [hit] = await page.evaluate(async () => JSON.parse((await window.storage.get('session-summaries')).value));
    assert.equal(hit.raw_notes, 'Edited session notes');
    assert.equal(hit.happenedAt, '2026-11-26T19:00:00.000Z');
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
        ] }) }), token: ledger || name.startsWith('cascade'), google: fake.handler,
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
