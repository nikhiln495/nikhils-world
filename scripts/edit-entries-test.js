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
  async 'older voice rep edit'(page) {
    await click(page, 'Practice');
    await page.getByRole('tab', { name: 'Day history' }).click();
    await page.locator('#pr-hist-date').fill('2026-11-27');
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'Voice fixture' });
    await click(row, 'Edit');
    await picker(row).fill('2026-11-26T10:00');
    await row.getByLabel('Entry text').fill('Edited voice fixture');
    await click(row, 'Save');
    const hit = await page.evaluate(async () => JSON.parse((await window.storage.get('practice:log:2026_11_27')).value).entries[0]);
    assert.equal(hit.source, 'voice');
    assert.equal(hit.note, 'Edited voice fixture');
    assert.equal(hit.happenedAt, '2026-11-26T19:00:00.000Z');
    assert.equal(hit.at, '2026-11-27T18:00:00.000Z');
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
  async 'cascade includes tasks'(page) {
    await click(page, 'Practice');
    await click(page, 'Stuck');
    await page.locator('[data-pr-cascade-open]').click();
    const cascade = page.locator('[data-pr-cascade]');
    await click(cascade, 'Next');
    assert.match(await cascade.innerText(), /Include any tasks/);
    await cascade.getByLabel('The cascade').fill('Task: water the plants');
    await click(cascade, 'Put it in the Brain Dump');
    await page.waitForFunction(() => window.nwBrainDump.captures().some(c => c.text === 'Cascade: Task: water the plants'));
  },
  async 'Google retry on Play'(page) {
    await page.evaluate(() => {
      window.google = { accounts: { oauth2: { initTokenClient: cfg => ({
        requestAccessToken: () => cfg.error_callback({ type: 'popup_failed_to_open' }),
      }) } } };
    });
    const button = page.getByRole('button', { name: 'Connect Google', exact: true });
    await button.click({ timeout: 3500 });
    await page.getByText("Google sign-in didn't work. Try again.", { exact: true }).waitFor({ timeout: 3500 });
    assert.equal(await button.isVisible(), true);
  },
};

async function main() {
  let failed = 0;
  try { assert.match(fs.readFileSync('CLAUDE.md', 'utf8'), /Every entry the app records can be edited later, including the date and time it happened\. A new entry type gets a date-and-time control and an edit path when it is added\./); }
  catch (e) { failed++; console.error('Standing rule missing'); }
  for (const [name, check] of Object.entries(checks)) {
    const ledger = name.startsWith('Ledger');
    const fake = G.makeGoogle({ sheet: { Ledger: G.ledgerValues(), Rules: G.RULES_ROWS } });
    let ctx;
    try {
      ctx = await openPage({
        now, seed: { ...F.base(), 'practice:log:2026_11_27': JSON.stringify({ date: '2026-11-27', entries: [
          { id: 'voice-fixture', practiceId: 'countdown', source: 'voice', note: 'Voice fixture', time: '09:00', at: '2026-11-27T18:00:00.000Z' },
        ] }) }, token: ledger, google: fake.handler,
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
