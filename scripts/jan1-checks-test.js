// Jan 1, 2027 build (app): a "Check row N of the private log" line shows the words behind it, can be edited, corrected and made a task there, and all of them can be marked as seen at once.
// Run: NODE_PATH=$(npm root -g) node scripts/jan1-checks-test.js
// The fake Firestore and a fake Google. Invented entries only.
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { openPage } = require('./p1-check');
const { base } = require('./p1-fixtures');
const G = require('./google-fake');
const now = '2026-12-24T13:40:00', until = Date.parse('2027-01-05T00:00:00Z');
const idOf = (item) => 'check:' + crypto.createHash('sha256').update(item).digest('hex').slice(0, 12);
const log = [['Time', 'Source', 'Source_Link', 'Kind', 'Quote', 'Went_To', 'Confidence', 'Status', 'Correct_To', 'Note', 'Item_Id']];
for (let n = 2; n <= 31; n++) log.push(['2026-12-23 10:00:00', 'Brain Dump', 'https://docs.google.com/document/d/fixture-doc/edit', n % 2 ? 'event' : 'note', `The fern needs water, line ${n}`, 'Suggested · speaker uncertain (Good) — goes to the calendar step', 'low', 'check', '', '', `bd:x:${n}`]);
for (const [n, kind] of [[3, 'task'], [5, 'done'], [6, 'win'], [7, 'joy'], [8, 'outcome'], [10, 'task_update']]) log[n - 1][3] = kind;
// The Inbox refuses "task" in the log on a row like this one, so the app has to write the task itself.
log[2][11] = JSON.stringify({ it: { title: 'Water the fern', steps: [{ action: 'Fill the can' }, { action: 'Water the fern slowly' }], deadline: '2026-12-26', deadline_quote: 'on Saturday' }, uncertain: true });
const fake = G.makeGoogle({ sheet: { Ledger: G.ledgerValues(), Rules: G.RULES_ROWS } }), sheet = fake.sheets.Ledger, head = sheet[0], rowsNow = sheet.length;
const added = () => fake.sheets.Ledger.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]]))).filter(r => /fern/i.test(r.Parent_Task || ''));
log[1] = ['2026-12-23 11:00:00', 'email', 'javascript:alert(1)', 'task_update', 'Please cancel the lamp', 'your words — no open Ledger task matches this update', 'low', 'check', '', '', 'gmail:lamp'];
const asks = log.slice(1).map((r, i) => ({ k: 'Check', id: idOf(r[10]), t: `Check row ${i + 2} of the private log (Wed, Dec 23).`, taps: ['seen'], until, ...(i ? {} : { need: 1 }) }))
  .concat([{ k: 'Check', id: 'check:000000000000', t: 'Check row 9 of the private log (Wed, Dec 23).', taps: ['seen'], until }, { k: 'Answer', id: 'bd:rule:1', t: 'New rule? "Water on Mondays"', taps: ['yes', 'no'], until }]);
let reads = 0;
async function google(route, url) {
  const u = new URL(url), req = route.request(), path = decodeURIComponent(u.pathname);
  const send = async (json) => { await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,OPTIONS' }, json }); return true; };
  if (req.method() === 'OPTIONS') return send({});
  if (u.searchParams.get('q')?.includes('NW Consolidator log')) return send({ files: [{ id: 'private-log', shared: false }] });
  if (path.includes('/private-log/values:batchGet')) {
    reads++;
    return send({ valueRanges: u.searchParams.getAll('ranges').map(r => { const m = /^Log!([AH])(\d+):[KL]\2$/.exec(r), row = log[Number(m[2]) - 1]; return { values: [m[1] === 'A' ? row : row.slice(7)] }; }) });
  }
  const put = /\/private-log\/values\/Log!I(\d+)$/.exec(path);
  if (put && req.method() === 'PUT') { log[Number(put[1]) - 1][8] = req.postDataJSON().values[0][0]; return send({}); }
  return fake.handler(route, url);
}
const docs = base();
docs['brief:today'] = JSON.stringify({ day: '2026-12-24', tz: 'America/Anchorage', at: '2026-12-24T22:20:00.000Z', u: 1, device: 'NW Consolidator', lines: [], marked: [], maybe: [], asks });
const fakeFirestore = Object.fromEntries(Object.entries(docs).map(([key, value]) => [key.replace(/[:/\\.#$\[\]]/g, '_'), { key, value }]));

(async () => {
  const ctx = await openPage({ now, google, token: true, fakeFirestore, device: { __nw_ledger_link: JSON.stringify(`https://docs.google.com/spreadsheets/d/${G.SHEET_ID}/edit`) } }), { page } = ctx, box = page.locator('[data-nw-brief]');
  const btn = (scope, name) => scope.getByRole('button', { name, exact: true }), lines = box.locator('[data-nw-brief-check]');
  const answers = () => page.evaluate(() => JSON.parse(window.__fakeDocs.get('brief_answers')?.value || '{"entries":[]}').entries.filter(e => !e.deleted));
  const undo = async () => { await page.waitForTimeout(700); await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await page.waitForTimeout(500); };
  try {
    await box.getByText('“Please cancel the lamp”').waitFor({ timeout: 20000 });
    assert.match(await lines.first().innerText(), /Check · email · Wed, Dec 23[\s\S]*an update to a task\. No open task fits it\./);
    assert.equal(await lines.first().getByRole('link').count(), 0, 'only a Google link is opened');
    await box.locator('[data-private-log] summary').click();
    assert.ok(await btn(box, 'Catch up: 1 question ▸').count() === 1 && await btn(box, "Lines the Inbox wasn't sure about: 30 ▸").count() === 1, 'real questions and unsure lines are apart');
    console.log('✓ the words behind a check, why it is asked, and real questions apart from unsure lines');

    await btn(box, "Lines the Inbox wasn't sure about: 30 ▸").click();
    const list = box.locator('[data-nw-brief-checks] [data-nw-brief-check]');
    await list.getByText('“The fern needs water, line 3”').waitFor();
    assert.equal(await list.count(), 10);
    assert.ok(reads <= 3, 'the rows are read together: ' + reads);
    await btn(box, 'Show 10 more').click(); await btn(box, 'Show 10 more').click();
    await list.getByText('This line has moved or is settled.').waitFor();
    assert.equal(await list.getByText('The fern needs water, line 9”').count(), 1, 'a row that is another item now is not shown as this one');
    console.log('✓ read together, ten at a time, and a moved row is never taken for another');

    const third = list.filter({ hasText: 'line 3”' });
    for (const name of ['Make it a task', 'Edit', 'Comment', 'Not mine', 'Seen']) assert.equal(await btn(list, name).count(), 29 + (name === 'Seen' || name === 'Comment' ? 1 : 0), name + ' is on every line that is still there');
    await btn(third, 'Make it a task').click();
    const form = third.locator('[data-nw-check-task]');
    assert.equal(await form.getByLabel('Task', { exact: true }).inputValue(), 'Water the fern');
    assert.equal(await form.getByLabel('Steps', { exact: true }).inputValue(), 'Fill the can\nWater the fern slowly');
    assert.equal(await form.getByLabel('Last day', { exact: true }).inputValue(), '2026-12-26');
    if (process.env.SHOT) { await third.scrollIntoViewIfNeeded(); await third.screenshot({ path: process.env.SHOT + '-task.png' }); }
    await form.locator('[data-nw-check-add]').click();
    await third.waitFor({ state: 'detached' });
    await page.locator('[data-nw-savedbar]').getByText(/It is in the Ledger now/).waitFor();
    let got = added();
    assert.deepEqual(got.map(r => [r.Parent_Task, r.Step_Action, r.Deadline]), [['Water the fern', 'Fill the can', '2026-12-26'], ['Water the fern', 'Water the fern slowly', '2026-12-26']]);
    assert.equal(got[0].First_Physical_Step, 'Fill the can');
    assert.match(got[0].Comments, /^From Brain Dump, Wed, Dec 23, 10:00 AM: "The fern needs water, line 3" \(consolidator\) https:\/\/docs\.google\.com\//);
    assert.equal(log[2][8], '', 'nothing is corrected in the log, which would teach the Inbox something else');
    await undo();
    await third.waitFor(); assert.equal(added().length, 0, 'Undo takes the rows out again');
    console.log('✓ every line can become a task, at once in the Ledger with where it came from, and Undo takes it out');

    const win = list.filter({ hasText: 'line 6' });
    await btn(win, 'Edit').click();
    await win.getByText('The private log keeps the original. These words stay on this device.').waitFor();
    await win.getByLabel('Edit wording').fill('Repot the fern'); await btn(win, 'Save').click();
    await win.getByText('Your words. The log has: “The fern needs water, line 6”').waitFor();
    await btn(win, 'Make it a task').click();
    assert.equal(await win.getByLabel('Task', { exact: true }).inputValue(), 'Repot the fern');
    const open = sheet[1][head.indexOf('Parent_Task')];
    await win.getByLabel('Task', { exact: true }).fill(open); await win.locator('[data-nw-check-add]').click();
    await win.getByText(/has an open task with this name already/).waitFor();
    await win.getByLabel('Task', { exact: true }).fill('Repot the fern'); await win.locator('[data-nw-check-add]').click();
    await win.waitFor({ state: 'detached' });
    got = added(); assert.deepEqual(got.map(r => [r.Parent_Task, r.Step_Action]), [['Repot the fern', 'Repot the fern']]);
    await undo(); await win.waitFor(); assert.equal(added().length, 0);
    await btn(win, 'Undo edit').click(); await win.getByText('“The fern needs water, line 6”').first().waitFor();
    assert.equal(await win.locator('[data-nw-check-was]').count(), 0);
    assert.equal(log[5][4], 'The fern needs water, line 6', 'the log keeps the original');
    console.log('✓ the words can be edited and put back, the edited words become the task, and no task is made twice');

    await btn(third, 'Not mine').click(); await third.waitFor({ state: 'detached' });
    assert.equal(log[2][8], 'not mine');
    log[3][7] = 'filed';
    await btn(list.filter({ hasText: 'line 4”' }), 'Not mine').click();
    await page.locator('[data-nw-savedbar]').getByText(/Inbox changed this line meanwhile/).waitFor();
    assert.equal(log[3][8], '');
    console.log('✓ a correction goes into the log, comes out again, and never onto a line that changed');

    const before = (await answers()).length;
    await box.locator('[data-nw-brief-seenall]').click();
    await box.locator('[data-nw-brief-checks]').waitFor({ state: 'detached' });
    const all = (await answers()).slice(before);
    assert.equal(all.length, 29); assert.ok(all.every(e => e.answer === 'seen' && e.applied && e.batch === all[0].batch));
    assert.equal(await box.getByText('“Please cancel the lamp”').count(), 1, 'one that needs him stays');
    await undo();
    await btn(box, "Lines the Inbox wasn't sure about: 29 ▾").waitFor();
    await box.locator('[data-nw-brief-seenall]').click();
    await box.locator('[data-nw-brief-checks]').waitFor({ state: 'detached' });
    await btn(box, 'Recent actions').click();
    await box.getByText('29 lines marked as seen').waitFor();
    console.log('✓ all at once, with one Undo, and one line in Recent actions');

    if (process.env.SHOT) { await page.setViewportSize({ width: 390, height: 1100 }); await btn(box, 'Recent actions').click(); await box.screenshot({ path: process.env.SHOT + '-checks.png' }); }
    const db = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    assert.doesNotMatch(db, /fern|cancel the lamp/i);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone');
    assert.deepEqual(ctx.errors, []);
    console.log('✓ none of the words in appdata, fits a phone, no console errors\n\n7 passed, 0 failed');
  } catch (e) { console.error(ctx.errors.slice(0, 3), (await box.innerText().catch(() => '')).slice(0, 1200)); throw e; } finally { await ctx.browser.close(); }
  const off = await openPage({ now, fakeFirestore });
  try {
    await off.page.locator('[data-nw-brief-check]').first().getByText(/Connect Google to see the words/).waitFor({ timeout: 20000 });
    console.log('✓ without Google it says how to see them');
  } finally { await off.browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
