// Jan 1, 2027 build (app): every block of the daily schedule opens in place. What it is about, its link and timer, a place to write,
// comments with answers, and Edit; each with Undo, offline, and nothing of it in appdata.
// Run: NODE_PATH=$(npm root -g) node scripts/jan1-day-open-test.js
// The fake Firestore and a fake Google. Invented entries only.
const assert = require('node:assert/strict');
const { openPage } = require('./p1-check');
const { makeGoogle } = require('./google-fake');
const { base } = require('./p1-fixtures');
const now = '2026-12-24T06:35:00.000Z', plan = 'fixture-sheet-private-calendar', ledger = 'fixture-sheet-test-ledger', guide = 'https://docs.google.com/document/d/fixture-scene-guide/edit';
const log = [['Change', 'Block', 'Action', 'After', 'Time'],
  ['old1', 'work/scene3', JSON.stringify({ text: 'Mira: We can leave at dusk.', label: 'Write one exchange', start: '2026-12-23T04:00:00.000Z' }), '-', '2026-12-23T04:00:00.000Z']];
const days = [['Day', 'Time', 'Action', 'Ledger tag', 'ID', 'Link', 'Kind', 'Details'],
  ['*', '13:00', 'Lunch away from the screen', '', 'lunch', '', 'anchor'],
  ['2026-12-23', '09:30', 'Write one exchange', '', 'scene3', guide, 'optional'],
  ['2026-12-24', '09:30', 'Connect it to the ending', '', 'scene4', guide, 'optional', 'Day 4 of the small scene.\nMira wants to stay. 6 minutes at most.'],
  ['2026-12-24', '11:00', 'Check the greenhouse row', '', 'linked', `https://docs.google.com/spreadsheets/d/${ledger}/edit#gid=77&range=A4:X4`, 'step'],
  ['2026-12-24', '12:00', 'Buy the seeds', 'TAG', 'seeds', '', 'step'],
  ['2026-12-24', '15:00', 'Nothing behind this one', '', 'bare', '', 'optional']];
const head = ['Done', 'Bucket', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Deadline', 'Completed_At', 'Comments'];
const rows = [head, ['FALSE', 'THIS WEEK', 'Schedule', 'Step 1', 'Old pointer', '', '', '', '', `NW daily source: https://docs.google.com/spreadsheets/d/${plan}/edit`],
  ['FALSE', 'THIS WEEK', 'Garden', 'Step 1', 'Order the seeds online', 'Open the seed shop page', '10 mins', '', '', 'The shop closes at six'],
  ['FALSE', 'THIS WEEK', 'Greenhouse', 'Step 1', 'Look at the broken pane', 'Walk to the door', '', '', '', 'Left side'],
  ['FALSE', 'THIS WEEK', 'Kitchen', 'Step 1', 'Wipe the shelf', '', '', '2026-12-24 17:00', '', '']];
const g = makeGoogle({ doc: { title: 'Brain Dump Dec 2026', paras: [{ text: 'Thu, Dec 24, 2026', style: 'HEADING_1' }, { text: 'Older entry' }] } });
const dump = () => g.doc.paras.map(p => p.text).join('\n');
const last = (prefix) => { const r = log.filter(x => x[1].startsWith(prefix)).at(-1); return r && JSON.parse(r[2]); };
async function google(route, url) {
  const u = new URL(url), req = route.request(), path = decodeURIComponent(u.pathname);
  if (req.method() === 'OPTIONS') return g.handler(route, url);
  const send = async (json) => { await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, json }); return true; };
  if (path.endsWith('/files/' + plan)) return send({ id: plan, ownedByMe: true, shared: false });
  if (path.includes(`/${plan}/values/DayLog`)) { log.push(...req.postDataJSON().values); return send({}); }
  if (path.includes(`/${plan}/values`)) return send({ valueRanges: [{ values: days }, { values: log }] });
  if (path.endsWith('/spreadsheets/' + ledger)) return send({ sheets: [{ properties: { sheetId: 77, title: 'Ledger' } }] });
  if (path.includes(`/${ledger}/values:batchGet`)) return send({ valueRanges: u.searchParams.getAll('ranges').map(r => ({ values: /Rules/.test(r) ? [] : rows })) });
  if (path.includes(`/${ledger}/values:batchUpdate`)) {
    for (const d of req.postDataJSON().data || []) { const m = /!([A-Z]+)(\d+)/.exec(d.range); rows[Number(m[2]) - 1][m[1].charCodeAt(0) - 65] = d.values[0][0]; }
    return send({});
  }
  if (path.includes(`/${ledger}/values`)) return send({ values: rows });
  return g.handler(route, url);
}
const proxy = async () => ({ json: { model: 'test', stop_reason: 'end_turn', usage: { input_tokens: 2, output_tokens: 3 }, content: [{ type: 'text', text: 'Read her last line once, then write only what he answers.' }] } });
const docs = base();
docs['brief:today'] = JSON.stringify({ day: '2026-12-24', tz: 'Asia/Kolkata', at: now, u: 1, lines: [], marked: [], maybe: [] });
const fakeFirestore = Object.fromEntries(Object.entries(docs).map(([key, value]) => [key.replace(/[:/\\.#$\[\]]/g, '_'), { key, value }]));
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });

(async () => {
  const ctx = await openPage({ now, google, token: true, fakeFirestore, proxy, device: { __nw_ledger_link: JSON.stringify(`https://docs.google.com/spreadsheets/d/${ledger}/edit`) } }), { page } = ctx;
  const panel = page.locator('[data-nw-brief] [data-nw-plan]'), item = (text) => panel.locator('[data-schedule-item]').filter({ hasText: text }).first();
  const settled = () => page.waitForFunction((id) => !nwDev.get('__nw_day_changes:' + id, []).length && !nwDev.get('__nw_day_dump:' + id, []).length, plan, { timeout: 15000 });
  // What follows a save (the Ledger row, the Brain Dump) comes a moment after it: wait for the result itself, never for a fixed time.
  const until = async (ok, label) => { for (let n = 0; n < 150; n++) { if (ok()) return; await page.waitForTimeout(100); } assert.fail(label); };
  const online = (on) => page.evaluate((v) => { Object.defineProperty(navigator, 'onLine', { value: v, configurable: true }); window.dispatchEvent(new Event(v ? 'online' : 'offline')); }, on);
  // The bar ignores a tap in its first half second, and says so when Undo is through.
  const undo = async () => { await page.waitForTimeout(700); await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await page.locator('[data-nw-savedbar]').getByText(/^(Put back|Taken back)/).waitFor({ timeout: 15000 }); await settled(); };
  try {
    days[5][3] = await page.evaluate((r) => nwbTag(r), { Parent_Task: 'Garden', Step_Num: 1, Step_Action: 'Order the seeds online' });
    await btn(panel, 'Refresh').click();
    await item('Connect it to the ending').waitFor({ timeout: 15000 });
    // Each row opens, also one with nothing behind it, by its words or by Open.
    const every = await panel.locator('[data-schedule-item=open]').count();
    assert.equal(every, 6);
    assert.equal(await panel.locator('[data-nw-day-openbtn]').count(), every);
    for (let n = 0; n < every; n++) {
      const row = panel.locator('[data-schedule-item=open]').nth(n);
      await row.locator('[data-nw-day-openbtn]').click();
      assert.equal(await row.locator('[data-nw-day-open]').count(), 1);
      assert.equal(await row.getByLabel('Work on it here').count(), 1);
      assert.equal(await row.getByLabel('Comment on this step').count(), 1);
      assert.equal(await row.locator('[data-nw-day-edit-open]').count(), 1);
    }
    await item('Nothing behind this one').locator('[data-nw-day-toggle]').click();
    await item('Nothing behind this one').getByText(/Nothing is linked to this step/).waitFor();
    console.log('✓ every block opens, with a place to write, comments and Edit');

    const scene = item('Connect it to the ending');
    await scene.locator('[data-nw-day-toggle]').click();
    await scene.getByText(/Mira wants to stay/).waitFor();
    assert.equal(await scene.getByRole('link', { name: 'Open doc' }).getAttribute('href'), guide);
    assert.match(await scene.locator('[data-nw-day-thread]').innerText(), /Wed, Dec 23 · Write one exchange\s+Mira: We can leave at dusk\./);
    await btn(scene, 'Timer, 6:00').click();
    await btn(scene, 'Start timer').waitFor();
    console.log('✓ what it is about, its link, what he wrote earlier in the thread, a timer');

    // Writing: kept as he types, also through a reload and offline; saved on his tap; older versions stay.
    const box = scene.getByLabel('Work on it here'), draft = 'Teo: Then I will wait on that hill.\nMira: Stay.';
    await box.fill(draft);
    await page.reload({ waitUntil: 'commit' });
    await item('Connect it to the ending').waitFor({ timeout: 60000 });
    await scene.locator('[data-nw-day-toggle]').click();
    assert.equal(await box.inputValue(), draft);
    await box.fill('Teo: The boat is here.\n\nMira: Stay.');
    await online(false);
    await scene.locator('[data-nw-day-save]').click();
    await panel.getByText(/1 change on this device awaiting Drive/).waitFor();
    assert.equal(log.length, 2, 'nothing is sent while offline');
    await online(true);
    await btn(panel, 'Refresh').click();
    await settled();
    assert.equal(last('work/scene4').text, 'Teo: The boat is here.\n\nMira: Stay.');
    await until(() => /About my schedule: Connect it to the ending\nTeo: The boat is here\.[\s\S]*Mira: Stay\. \(from Nikhil's World, \d{1,2}:\d\d [AP]M, words: his draft\)/.test(dump()), 'what he wrote is in the Brain Dump as his draft');
    await box.fill('Teo: The boat left.');
    await scene.locator('[data-nw-day-save]').click();
    await until(() => /The boat left/.test(dump()) && !/The boat is here/.test(dump()), 'the Brain Dump holds the latest version, once');
    await btn(scene, 'Earlier versions (1)').click();
    await scene.getByText('The boat is here').first().waitFor();
    await undo();
    assert.equal(last('work/scene4').text, 'Teo: The boat is here.\n\nMira: Stay.');
    await until(() => /The boat is here/.test(dump()) && !/The boat left/.test(dump()), 'Undo in the Brain Dump');
    console.log('✓ writing: draft through a reload, offline, versions, Undo, one marked draft in the Brain Dump');

    // A comment: kept in the plan, sent to the Brain Dump, edited, answered, taken back.
    await scene.getByLabel('Comment on this step').fill('Her answer should be shorter');
    await btn(scene, 'Add comment').click();
    await scene.locator('[data-nw-day-note=me]').waitFor(); await settled();
    assert.equal(ctx.proxyCalls.length, 0);
    await until(() => /Her answer should be shorter \(from Nikhil's World, \d{1,2}:\d\d [AP]M\)/.test(dump()), 'the comment is in the Brain Dump');
    await btn(scene.locator('[data-nw-day-note=me]'), 'Edit').click();
    await scene.getByLabel('Edit comment').fill('Her answer should be one word');
    await btn(scene, 'Save comment').click();
    await scene.locator('[data-nw-day-note]').filter({ hasText: 'Her answer should be one word' }).waitFor(); await settled();
    await until(() => /one word/.test(dump()) && !/should be shorter/.test(dump()), 'the edit is in the Brain Dump');
    await scene.getByLabel('Comment on this step').fill('What is he afraid of?');
    await btn(scene, 'Ask Claude').click();
    await scene.locator('[data-nw-day-note=ai]').waitFor({ timeout: 15000 }); await settled();
    const sent = JSON.stringify(ctx.proxyCalls[0]);
    assert.ok(/Day 4 of the small scene/.test(sent) && /We can leave at dusk/.test(sent) && /The boat is here/.test(sent) && /What is he afraid of/.test(sent), 'Claude gets the step, the thread, what he wrote and his question');
    assert.ok(!/Read her last line once/.test(dump()), 'an answer is not his words');
    await scene.getByLabel('Comment on this step').fill('private: only for me');
    await btn(scene, 'Ask Claude').click();
    await scene.locator('[data-nw-day-note]').filter({ hasText: 'private: only for me' }).waitFor(); await settled();
    assert.equal(ctx.proxyCalls.length, 1);
    assert.ok(!/only for me/.test(dump()));
    await undo();
    assert.equal(await scene.locator('[data-nw-day-note]').filter({ hasText: 'private: only for me' }).count(), 0);
    console.log('✓ comments: Brain Dump, edit, an answer with the facts, private words stay, Undo');

    // Edit: words, time and day; the sheet's own words stay and come back; a newer change in the sheet wins.
    await scene.locator('[data-nw-day-edit-open]').click();
    await scene.getByLabel('Wording').fill('Join the two halves');
    await scene.getByLabel('Time', { exact: true }).fill('10:15');
    await btn(scene, 'Save changes').click();
    const joined = item('Join the two halves');
    await joined.waitFor(); await settled();
    assert.match(await joined.innerText(), /10:15 am/);
    assert.equal(days[3][2], 'Connect it to the ending');
    await undo();
    await item('Connect it to the ending').waitFor();
    await scene.locator('[data-nw-day-edit-open]').click();
    await scene.getByLabel('Day', { exact: true }).fill('2026-12-25');
    await btn(scene, 'Save changes').click();
    await page.locator('[data-nw-savedbar]').getByText('Moved to Fri, Dec 25').waitFor(); await settled();
    assert.equal(await panel.getByText('Connect it to the ending').count(), 0);
    await undo();
    await item('Connect it to the ending').waitFor();
    const over = await page.evaluate(() => {
      const log = [['e1', 'edit/a', JSON.stringify({ set: { label: 'Mine', url: 'javascript:alert(1)' }, was: { label: 'Sheet', url: '' } }), '-', '']], at = new Date('2026-12-24T12:00:00Z');
      const show = (label) => nwdBuild({ rows: [{ day: '2026-12-24', time: '09:00', label, id: 'a', tag: '', url: '', details: '' }], log }, { rows: [] }, new Map(), at, []).items[0];
      return [show('Sheet').label, show('Sheet').url, show('Newer in the sheet').label];
    });
    assert.deepEqual(over, ['Mine', '', 'Newer in the sheet']);
    console.log('✓ edit: words, time, day, Undo, and a newer change in the sheet wins');

    // A Ledger step shows its row, and a comment goes into that row. A link to a Ledger row shows what is there.
    await item('Check the greenhouse row').locator('[data-nw-day-toggle]').click();
    await item('Check the greenhouse row').locator('[data-nw-day-linked]').getByText('Look at the broken pane').waitFor({ timeout: 10000 });
    const seeds = item('Buy the seeds');
    await seeds.locator('[data-nw-day-toggle]').click();
    await seeds.getByText('First: Open the seed shop page').waitFor();
    await seeds.getByLabel('Comment on this step').fill('Take the red ones');
    await btn(seeds, 'Add comment').click();
    await seeds.locator('[data-nw-day-note=me]').waitFor(); await settled();
    await until(() => /^The shop closes at six\nDec 2\d, \d{1,2}:\d\d [AP]M: Take the red ones$/.test(rows[2][9]), 'the comment is a line of the Ledger row');
    await page.locator('[data-nw-savedbar]').waitFor();
    assert.ok(!/red ones/.test(dump()));
    await undo();
    await until(() => rows[2][9] === 'The shop closes at six', 'Undo takes the line out of the Ledger row');
    // A step that is on today only by its Ledger deadline: a new day is a tap for the next check, and it leaves today at once.
    const shelf = item('Wipe the shelf');
    await shelf.locator('[data-nw-day-toggle]').click();
    await shelf.locator('[data-nw-day-edit-open]').click();
    await shelf.getByLabel('Day', { exact: true }).fill('2026-12-26');
    await btn(shelf, 'Save changes').click();
    await page.waitForFunction(() => JSON.parse(window.__fakeDocs.get('brief_answers')?.value || '{}').entries?.some(e => e.answer === 'time' && e.value === '2026-12-26 17:00'));
    await page.waitForTimeout(300);
    assert.equal(await panel.getByText('Wipe the shelf').count(), 0);
    await undo();
    await item('Wipe the shelf').waitFor();
    console.log('✓ Ledger steps: the row, the linked row, a comment in the row and out again, a new day');

    // Done saves what is still in the box, and a finished block still opens.
    await item('Nothing behind this one').locator('[data-nw-day-toggle]').click();
    await item('Nothing behind this one').getByLabel('Work on it here').fill('Typed, not saved');
    await btn(item('Nothing behind this one'), 'Done').click();
    await panel.getByText('Nothing behind this one').waitFor({ state: 'hidden', timeout: 10000 }); await settled();
    await until(() => last('work/bare')?.text === 'Typed, not saved', 'Done saves what is still in the box');
    await panel.getByRole('button', { name: /Done & skipped/ }).click();
    await item('Nothing behind this one').locator('[data-nw-day-toggle]').click();
    assert.equal(await item('Nothing behind this one').getByLabel('Work on it here').inputValue(), 'Typed, not saved');
    console.log('✓ Done keeps what he typed, and a finished block still opens');

    if (process.env.SHOT) { await page.setViewportSize({ width: 390, height: 1500 }); await scene.locator('[data-nw-day-toggle]').click(); await page.waitForTimeout(300); await scene.screenshot({ path: process.env.SHOT + '-open.png' }); await scene.locator('[data-nw-day-edit-open]').click(); await scene.locator('[data-nw-day-edit]').screenshot({ path: process.env.SHOT + '-edit.png' }); await btn(scene, 'Cancel').click(); await scene.locator('[data-nw-day-toggle]').click(); await panel.screenshot({ path: process.env.SHOT + '-list.png' }); }
    const db = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    const leaked = db.match(/.{0,60}(?:The boat|at dusk|should be one word|red ones|Typed, not saved|two halves|afraid of|last line once|greenhouse row|fixture-scene-guide).{0,60}/g) || [];
    assert.deepEqual(leaked, [], 'nothing of it in appdata');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'fits a phone');
    assert.deepEqual(ctx.errors, []);
    console.log('✓ nothing of it in appdata, fits a phone, no console errors\n\n8 passed, 0 failed');
  } catch (e) {
    console.error(ctx.errors.slice(0, 3), (await panel.innerText().catch(() => '')).slice(0, 1500), log.slice(-3), dump().slice(0, 600));
    throw e;
  } finally { await ctx.browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
