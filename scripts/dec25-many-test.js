// Dec 25, 2026 build (app), his words of that day: "make joys and everything like that multi-entry compatible like tasks and worries … also joys should
// also count as wins". Several joys, wins, predictions, things that went wrong and pieces of feedback in one box, each its own entry with its own Brain
// Dump line and one Undo for all of them; and a joy is a win too unless he turns that off.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-many-test.js [joys|wrong|predict|feedback|wins|counts]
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
    ok(await rate.count() === 2 && await btn(P, 'Save 2 predictions').isDisabled(), 'each has its own 0 to 10, and Save waits for both');
    const row = await rate.first().locator('[role="radio"]').evaluateAll(els => ({ n: els.length, tops: new Set(els.map(e => Math.round(e.getBoundingClientRect().top))).size, h: Math.min(...els.map(e => e.getBoundingClientRect().height)), right: Math.max(...els.map(e => e.getBoundingClientRect().right)) }));
    ok(row.n === 11 && row.tops === 1 && row.h >= 36 && row.right <= 390, '0 to 10 is one row on a phone → ' + JSON.stringify(row));
    await rate.nth(0).getByRole('radio', { name: '3', exact: true }).click();
    await rate.nth(1).getByRole('radio', { name: '9', exact: true }).click(); await wait(page, 200);
    await btn(P, 'Save 2 predictions').click(); await wait(page, 1300);
    const list = live(await cloud(page, LOG)).filter(e => e.practiceId === 'prediction-log'), lines = await caps(page);
    ok(list.length === 2 && list[0].before === 3 && list[1].before === 9 && list[1].prediction === 'TEST the tram will be full' && list.every(e => lines.some(c => c.id === e.bd && c.tag === 'predict:')), 'two predictions with their own ratings and lines');
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    ok(live(await cloud(page, LOG)).filter(e => e.practiceId === 'prediction-log').length === 0 && (await caps(page)).length === 0, 'one Undo for both');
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
    await btn(B, 'Save 2 pieces of feedback').click(); await wait(page, 1200);
    const list = live(await cloud(page, 'feedback_app'));
    ok(list.length === 2 && list.every(e => e.status === 'new') && list[0].text === 'TEST the first', 'split when he asks: two entries, each with its own status');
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
