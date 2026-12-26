// Dec 22, 2026 build (app): humor and improvement labels, the Wins tab with wins: lines from the Brain Dump, waiting predictions first with
// one tap for the result, several tasks in one Brain Dump entry ("new task" or an empty line between them), an answer on feedback.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-app-test.js
// The fake Firestore from p1-check.js; no Google request leaves the page. Invented words only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.replace(/[:/\\.#$\[\]]/g, '_'), { key: k, value: v }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const NOW = '2026-12-12T09:50:00';
async function open(more, tab) {
  const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), ...more }) });
  await wait(ctx.page, 2500);
  if (tab) { await ctx.page.getByRole('button', { name: tab, exact: true }).click(); await wait(ctx.page, 900); }
  return ctx;
}
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const at = (day, hm = '20:00') => `2026-12-${day}T${hm}:00.000Z`;
const joy = (id, what, day, o = {}) => ({ id, at: at(day), happenedAt: at(day), time: '11:00', what, who: [], ...o });
const month = (entries) => JSON.stringify({ month: '2026_12', entries });
const cap = (id, tag, text, day, o = {}) => ({ id, at: at(day), happenedAt: at(day), u: 1, text, tag, status: 'sent', sentAt: at(day), dev: 'Other Phone abcd', day: `2026-12-${day}`, ...o });

const parts = {
  async wins() {
    console.log('\n[1. Humor and improvement on the Wins tab; wins: lines from the Brain Dump]');
    const ctx = await open({
      'practice:joy:2026_12': month([
        joy('joy_a', 'TEST the dog sneezed at my speech and we were laughing', '10'),
        joy('joy_b', 'TEST warm tea on the porch', '09'),
        joy('joy_c', 'TEST a joke I did not find funny', '08', { edits: [{ at: at('08'), from: { facets: ['joy', 'humor'], win: null } }], facets: ['joy'] }),
        joy('joy_d', 'TEST packed faster than last time', '07', { win: true, kind: 'win', facets: ['win', 'improvement'], source: 'braindump', consolidator: { source: 'Brain Dump' } }),
        joy('joy_e', 'TEST fixed the lamp', '06', { win: true, source: 'braindump', bd: 'd_filed' }),
      ]),
      'dump:captures:2026_12': month([
        cap('d_new', 'wins:', 'TEST swept under the bed', '11'), cap('d_filed', 'wins:', 'TEST fixed the lamp in the hall', '06'),
        cap('d_words', 'wins:', 'TEST: Packed faster than last time!', '07'), cap('d_note', 'note:', 'TEST not a win', '11'),
      ]),
    }, 'Wins');
    const { page } = ctx;
    const row = (t) => page.locator('[data-nw-win]').filter({ hasText: t });
    const kind = (t) => row(t).locator('[data-nw-win-kind]').innerText();
    ok(await kind('the dog sneezed') === 'Joy · Win · Humor', 'an older joy whose words say it was funny shows Humor → ' + await kind('the dog sneezed'));
    ok(await kind('warm tea') === 'Joy · Win' && await kind('did not find funny') === 'Joy · Win', 'a plain joy does not (it is a win too since Dec 25), and a label he took off stays off');
    ok(await kind('packed faster') === 'Win · Improvement', 'Improvement shows → ' + await kind('packed faster'));
    const lines = await page.locator('[data-nw-win-capture]').allInnerTexts();
    ok(lines.length === 1 && /swept under the bed/.test(lines[0]), 'only the wins: line that has no entry yet shows as a line → ' + JSON.stringify(lines));
    const count = await page.locator('[data-nw-wins-count]').innerText(), shown = await page.locator('[data-nw-win]').count() + lines.length;
    ok(count === `${shown} of ${shown}`, `and it is counted → ${count}`);
    await btn(page.locator('[data-nw-wins-kinds]'), 'Humor').click(); await wait(page);
    const funny = await page.locator('[data-nw-win]').allInnerTexts();
    ok(funny.some(t => /the dog sneezed/.test(t)) && funny.every(t => /Humor/.test(t)) && await page.locator('[data-nw-win-capture]').count() === 0, 'the Humor filter shows the funny ones only → ' + JSON.stringify(funny.map(t => t.slice(0, 90))));
    await btn(page.locator('[data-nw-wins-kinds]'), 'All kinds').click(); await wait(page);
    ok((await cloud(page, 'practice_joy_2026_12')).entries.find(e => e.id === 'joy_a').facets === undefined, 'showing the label writes nothing');
    // Taking Humor off by hand: saved, and it stays off.
    await btn(row('the dog sneezed'), 'Edit').click();
    const open1 = page.locator('[data-nw-win]').filter({ has: page.getByLabel('Edit win', { exact: true }) });
    await open1.locator('summary').first().click().catch(() => {});
    const hum = open1.locator('[data-nw-win-facets]').getByRole('button', { name: 'Humor', exact: true });
    ok(await hum.getAttribute('aria-pressed') === 'true', 'Edit shows Humor as chosen');
    await hum.click();
    await btn(open1, 'Save edit').click(); await wait(page, 1500);
    ok(await kind('the dog sneezed') === 'Joy · Win', 'after a tap it is off → ' + await kind('the dog sneezed'));
    const waiting = page.locator('[data-nw-win-capture]');
    await btn(waiting, 'Edit capture').click();
    await waiting.getByLabel('Edit capture text').fill('TEST swept under the table');
    await btn(waiting, 'Save edit').click(); await wait(page, 1200);
    ok(/under the table/.test(await waiting.innerText()), 'a Win still waiting for sorting can be edited at its source');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1200);
    ok(/under the bed/.test(await waiting.innerText()), 'Undo puts back the original capture in Wins');
    await finish(ctx, 'wins');
  },
  async add() {
    console.log('\n[2. Joy and Win forms: "Also: Humor · Improvement"]');
    const ctx = await open({}, 'Wins');
    const { page } = ctx;
    await btn(page, 'Add a win').click();
    const form = page.locator('[data-nw-win-add]'), also = form.locator('[data-nw-also]');
    await form.getByLabel('What was the win').fill('TEST learned the new knot');
    ok(await btn(also, 'Humor').getAttribute('aria-pressed') === 'false', 'nothing is chosen for plain words');
    await btn(also, 'Improvement').click();
    await btn(form, 'Save win').click(); await wait(page, 1500);
    let list = (await cloud(page, 'practice_joy_2026_12')).entries;
    ok(JSON.stringify(list[0].facets) === '["win","improvement"]' && list[0].kind === 'win', 'the win has its Improvement label → ' + JSON.stringify(list[0].facets));
    ok(await page.locator('[data-nw-win-kind]').first().innerText() === 'Win · Improvement', 'and the list shows it');
    await btn(page, 'Practice').click(); await page.waitForSelector('.pr-root h1');
    await page.locator('[data-nw-quick="joy"]').click(); await wait(page, 500);
    const j = page.locator('[data-nw-joy]');
    await j.getByLabel('What happened', { exact: true }).fill('TEST the parrot said my name lol');
    ok(await btn(j.locator('[data-nw-also]'), 'Humor').getAttribute('aria-pressed') === 'true', 'funny words turn Humor on by themselves');
    await btn(j, 'Save joy').click(); await wait(page, 1500);
    list = (await cloud(page, 'practice_joy_2026_12')).entries;
    const saved = list.find(e => /parrot/.test(e.what));
    ok(JSON.stringify(saved.facets) === '["joy","humor"]', 'saved with it → ' + JSON.stringify(saved.facets));
    // Editing it on the Joys screen: still the joy form (who was there, note, date), with the two labels in it.
    const mine = async () => (await cloud(page, 'practice_joy_2026_12')).entries.find(e => e.id === saved.id);
    await page.getByRole('tab', { name: 'Joys', exact: true }).click();
    const row = page.locator('[data-pr-joy]').filter({ hasText: 'parrot' });
    await btn(row, 'Edit').click(); await wait(page);
    await row.getByLabel('Edit who was there').fill('Pat');
    const rowAlso = row.locator('[data-nw-also]');
    ok(await btn(rowAlso, 'Humor').getAttribute('aria-pressed') === 'true' && await btn(rowAlso, 'Improvement').getAttribute('aria-pressed') === 'false', 'a funny joy keeps its own edit form, with its labels');
    await btn(rowAlso, 'Humor').click(); await btn(rowAlso, 'Improvement').click();
    await btn(row, 'Save edit').click(); await wait(page, 1500);
    let e = await mine();
    ok(JSON.stringify([e.who, e.facets]) === '[["Pat"],["joy","improvement"]]', 'the person and the labels he tapped are saved → ' + JSON.stringify([e.who, e.facets]));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1500);
    e = await mine();
    ok(JSON.stringify([e.who, e.facets]) === '[[],["joy","humor"]]', 'Undo puts both back → ' + JSON.stringify([e.who, e.facets]));
    await finish(ctx, 'forms');
  },
  async predictions() {
    console.log('\n[3. Predictions: waiting first, one tap for the result]');
    const p = (id, prediction, day, o = {}) => ({ id, at: at(day), happenedAt: at(day), time: '11:00', practiceId: 'prediction-log', before: 6, prediction, source: 'app-predict', ...o });
    const log = (day, entries) => ({ [`practice:log:2026_12_${day}`]: JSON.stringify({ date: `2026-12-${day}`, entries }) });
    const ctx = await open({ ...log('11', [p('w1', 'TEST the bus will be late', '11'), p('w2', 'TEST nobody will come', '11')]), ...log('10', [p('w3', 'TEST the soup will be cold', '10'), p('w4', 'TEST I will forget the words', '10'), p('w5', 'TEST rain', '10'), p('w6', 'TEST a long line', '10')]),
      ...log('09', [p('d1', 'TEST the train will be full', '09', { outcome: 'TEST it was', result: 'came true', outcomeAt: at('10') })]) }, 'Practice');
    const { page } = ctx;
    await page.getByRole('tab', { name: 'Predictions', exact: true }).click(); await wait(page, 1200);
    const top = await page.locator('[data-pr-predictions]').innerText();
    ok(top.indexOf('WAITING FOR WHAT HAPPENED (6)') >= 0 || /^waiting for what happened \(6\)/i.test(top.trim()), 'the waiting list is the first thing on the screen → ' + top.trim().slice(0, 60));
    const cards = page.locator('[data-pr-pred-waiting]');
    ok(await cards.count() === 5, 'five show at first');
    await btn(page, 'Show all 6').click(); await wait(page);
    ok(await cards.count() === 6, 'one tap shows all six');
    const bus = cards.filter({ hasText: 'the bus will be late' });
    await btn(bus, "Didn't").click(); await wait(page, 1500);
    let e = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === 'w1');
    ok(e.result === "didn't" && !!e.outcomeAt && !e.outcome, 'one tap saves the result and its time → ' + JSON.stringify({ result: e.result, outcomeAt: e.outcomeAt }));
    ok(await bus.count() === 0 && await cards.count() === 5, 'it leaves the waiting list');
    const line = async () => (await page.evaluate(() => window.nwBrainDump.captures().filter(c => c.tag === 'predict outcome:').map(c => c.text)));
    ok(JSON.stringify(await line()) === `["– (didn't)"]`, 'and has its Brain Dump line → ' + JSON.stringify(await line()));
    const bar = page.locator('[data-nw-savedbar]');
    await btn(bar, 'Add note').click();
    await page.getByLabel('Note for this entry').fill('TEST it was two minutes early');
    await btn(bar, 'Save note').click(); await wait(page, 1500);
    e = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === 'w1');
    ok(e.outcome === 'TEST it was two minutes early' && e.result === "didn't" && !e.myNote, 'the note is what happened → ' + JSON.stringify(e.outcome));
    ok(JSON.stringify(await line()) === `["TEST it was two minutes early (didn't)"]`, 'on its line too → ' + JSON.stringify(await line()));
    await btn(bar, 'Undo').click(); await wait(page, 1500);
    e = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === 'w1');
    ok(!e.result && !e.outcomeAt && !e.outcome && (await line()).length === 0 && await bus.count() === 1,
      'Undo after Add note restores the waiting prediction and takes back its linked outcome line');
    await btn(cards.filter({ hasText: 'nobody will come' }), 'Partly').click(); await wait(page, 1500);
    await btn(bar, 'Undo').click(); await wait(page, 1500);
    e = (await cloud(page, 'practice_log_2026_12_11')).entries.find(x => x.id === 'w2');
    ok(!e.result && !e.outcomeAt && await cards.filter({ hasText: 'nobody will come' }).count() === 1, 'Undo: it waits again → ' + JSON.stringify({ result: e.result, outcomeAt: e.outcomeAt }));
    await btn(cards.filter({ hasText: 'the soup will be cold' }), 'Add what happened').click(); await wait(page);
    ok(await cards.filter({ hasText: 'the soup will be cold' }).getByLabel('What happened', { exact: true }).count() === 1, 'the full form is still there');
    await finish(ctx, 'predictions');
  },
  async mix() {
    console.log('\n[4. Several tasks in one Brain Dump entry]');
    const ctx = await open({}, 'Practice');
    const { page } = ctx;
    await page.locator('[data-nw-quick="dump"]').click(); await wait(page, 800);
    const box = page.getByLabel('Brain Dump text'), split = page.locator('[data-nw-dump-split]'), panel = page.locator('[data-nw-dump]');
    const caps = async () => ((await cloud(page, 'dump_captures_2026_12')) || { entries: [] }).entries.filter(c => !c.deleted && c.status !== 'removed').map(c => [c.tag, c.text, c.taskSplit || '']);
    await btn(panel, 'task:').click();
    await box.fill('TEST pack the red bag\nTEST socks\nTEST charger\nnew task\nTEST call the bank\nNext task: TEST water the fern');
    await wait(page);
    ok(/^3 tasks/.test(await split.innerText()) && await btn(split, 'Mix: split at "new task"').getAttribute('aria-pressed') === 'true', '"new task" splits by itself → ' + (await split.innerText()).replace(/\n/g, ' | '));
    await btn(split, 'All one task').click();
    ok(/^1 task\b/.test(await split.innerText()), 'All one task is still one tap away');
    await btn(split, 'Mix: split at "new task"').click();
    await btn(panel, 'Send').click(); await wait(page, 1800);
    let got = await caps();
    ok(JSON.stringify(got) === JSON.stringify([['task:', 'TEST pack the red bag\nTEST socks\nTEST charger', 'one'], ['task:', 'TEST call the bank', ''], ['task:', 'TEST water the fern', '']]), 'three entries, the marker words left out → ' + JSON.stringify(got));
    ok(await box.inputValue() === '', 'the box is empty');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1500);
    ok((await caps()).length === 0, 'Undo takes all three back → ' + JSON.stringify(await caps()));
    // Dictated in one breath.
    await btn(panel, 'task:').click();
    await box.fill('TEST buy lemons. New task, TEST text Pat about Sunday. Separate: TEST find the tape');
    await wait(page);
    ok(/^3 tasks/.test(await split.innerText()), 'markers between sentences count too → ' + (await split.innerText()).split('\n')[0]);
    // Empty lines split only when he asks.
    await box.fill('TEST one\nTEST two\n\nTEST three');
    await wait(page);
    ok(await btn(split, 'Each line a task').getAttribute('aria-pressed') === 'true' && /^3 tasks/.test(await split.innerText()), 'an empty line changes nothing by itself');
    await btn(split, 'Mix: split at empty lines').click();
    ok(/^2 tasks/.test(await split.innerText()), 'one tap: two tasks');
    // Words that only look like a marker stay one task.
    await box.fill('TEST write a new task list for the team\nTEST separate the whites');
    await wait(page);
    ok(await btn(split, 'Each line a task').getAttribute('aria-pressed') === 'true' && await btn(split, 'Mix: split at "new task"').count() === 0, '"a new task list" and "separate the whites" are ordinary words');
    await finish(ctx, 'mix');
  },
  async feedback() {
    console.log('\n[5. Feedback shows its answer]');
    const ctx = await open({ 'feedback:app': JSON.stringify({ entries: [{ id: 'f_1', at: at('10'), date: '2026-12-10', screen: 'wins', text: 'TEST please add a bell', status: 'new', revisions: [{ status: 'done', answer: 'TEST It is on the Wins tab.', at: at('11') }] }] }) }, 'System');
    const { page } = ctx;
    await wait(page, 800);
    const item = page.locator('[data-nw-feedback-item]').filter({ hasText: 'please add a bell' });
    ok(await item.locator('[data-nw-feedback-answer]').innerText() === 'Answer: TEST It is on the Wins tab.' && /done/.test(await item.locator('[data-nw-feedback-meta]').innerText()), 'status and answer show under the words');
    await btn(item, 'Edit').click();
    await item.getByLabel('Edit feedback answer').fill('TEST It is on the Play tab.');
    await btn(item, 'Save edit').click(); await wait(page, 900);
    const beforeUndo = (await cloud(page, 'feedback_app')).entries[0];
    ok(beforeUndo.revisions[0].answer === 'TEST It is on the Wins tab.' && beforeUndo.revisions[1].answer === 'TEST It is on the Play tab.' &&
      /Play tab/.test(await item.innerText()), 'the answer is editable and the previous revision remains intact');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 900);
    ok(/Wins tab/.test(await item.innerText()) && /done/.test(await item.locator('[data-nw-feedback-meta]').innerText()), 'Undo restores the answer and preserves the status');
    await finish(ctx, 'feedback');
  },
};
(async () => {
  const want = process.argv.slice(2);
  for (const [name, fn] of Object.entries(parts)) {
    if (want.length && !want.includes('all') && !want.includes(name)) continue;
    try { await fn(); } catch (e) { failures++; console.log('  ✗', name, 'stopped:', String(e && e.message).split('\n').slice(0, 4).join(' | ')); }
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
