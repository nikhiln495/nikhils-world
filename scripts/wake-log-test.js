// Waking up (his Dec 2 request): "I'm up and moving" on the first two screens opens "What did you do?": every waking step as a row
// with Did it / Tried, something else, a note, and a date and time picker, so a wake-up can be logged later (a previous day, a
// forgotten log) and get credit for what he did. Run: NODE_PATH=$(npm root -g) node scripts/wake-log-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const FLOW = [{ text: 'TEST Sit up.' }, { text: 'TEST Turn the happy light on.', required: true }, { text: 'TEST Find the earphones.' }, { text: 'TEST Put your feet on the floor.' }];
const seed = () => {
  const pb = JSON.parse(F.base()['practice:playbook']);
  pb.practices.push({ id: 'wake-sequence', cat: 'wake', name: 'Wake sequence', status: 'active', stage: 'pre4', when: 'In bed', steps: [], flow: FLOW });
  return asDocs({ ...F.base(), 'practice:playbook': JSON.stringify(pb) });
};
async function openWaking() {
  const ctx = await openPage({ now: '2026-12-02T09:30:00', fakeFirestore: seed() });
  const { page } = ctx;
  await wait(page, 2500);
  await page.getByRole('button', { name: 'Practice', exact: true }).click();
  await page.waitForSelector('.pr-root h1');
  await btn(page, 'Waking up').first().click();
  await wait(page, 500);
  return ctx;
}
const R = (page) => page.locator('.pr-root');

const checks = {
  async 'up checklist'() {
    console.log("\n[Wake 1. \"I'm up and moving\" on the first screen: what did you do (Did it / Tried), a note, then logged]");
    const ctx = await openWaking();
    const { page } = ctx;
    ok(/Where are you\?/.test(await R(page).innerText()) && await btn(R(page), "I'm up and moving").count() === 1, "the first screen has I'm up and moving");
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    ok(await box.count() === 1 && /What did you do\?/.test(await box.innerText()), 'it opens "What did you do?" instead of logging at once');
    const rows = box.locator('[data-pr-wake-did-item]');
    const texts = await rows.allInnerTexts();
    ok(texts.length === 4 && FLOW.every((s, i) => texts[i].includes(s.text)), 'one row per waking step from the playbook → ' + JSON.stringify(texts.map(t => t.split('\n')[0])));
    await btn(rows.filter({ hasText: 'TEST Turn the happy light on.' }), 'Did it').click();
    await btn(rows.filter({ hasText: 'TEST Find the earphones.' }), 'Tried').click();
    ok(await btn(rows.filter({ hasText: 'TEST Turn the happy light on.' }), 'Did it').getAttribute('aria-pressed') === 'true', 'the choice shows as picked');
    await box.getByLabel('Something else I did').fill('TEST opened the curtains');
    await box.getByLabel('Note').fill('TEST could not do the whole flow today');
    await btn(box, 'Log it').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.level === 4 && e.source === 'app-waking' && e.time === '09:30', 'logged as a waking-ladder level 4 rep at the time he was up → ' + JSON.stringify(e && { level: e.level, time: e.time }));
    ok(JSON.stringify(e.wakeDone) === JSON.stringify([{ text: 'TEST Turn the happy light on.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Find the earphones.', how: 'tried', from: 'wake-sequence' }, { text: 'TEST opened the curtains', how: 'did', from: 'typed' }]),
      'what he did and tried is saved on the entry (wakeDone) → ' + JSON.stringify(e.wakeDone));
    ok(e.myNote === 'TEST could not do the whole flow today', 'the note is saved as myNote');
    ok(/Did: TEST Turn the happy light on\.; TEST opened the curtains\. Tried: TEST Find the earphones\./.test(e.note), 'the entry\'s text says what he did and tried → ' + e.note);
    ok(e.wake && e.wake.upAt && Array.isArray(e.wake.steps), 'the waking record is kept as before');
    ok(/Hey, great, you got up from bed\./.test(await R(page).innerText()), 'then the usual "you got up" screen');
    // In History, with what he did.
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const h = await page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST could not do the whole flow today' }).innerText();
    ok(/Did: TEST Turn the happy light on\., TEST opened the curtains/.test(h) && /Tried: TEST Find the earphones\./.test(h), 'History lists what he did and tried → ' + h.split('\n').slice(0, 4).join(' | '));
    // Editable later: change "Tried" to "Did it", and take one off.
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST could not do the whole flow today' });
    await btn(hr, 'Edit').click();
    const ed = hr.locator('[data-pr-edit-wakedone]');
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Find the earphones.' }), 'Did it').click();
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST opened the curtains' }), 'Not done').click();
    await btn(hr, 'Save').click();
    await wait(page, 1500);
    const e2 = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.id === e.id);
    ok(JSON.stringify(e2.wakeDone) === JSON.stringify([{ text: 'TEST Turn the happy light on.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Find the earphones.', how: 'did', from: 'wake-sequence' }]), 'History edits what he did and tried → ' + JSON.stringify(e2.wakeDone));
    await finish(ctx, 'up checklist');
  },

  async 'up later'() {
    console.log("\n[Wake 2. A wake-up logged later: date and time picker (yesterday, a forgotten log), from the second screen too]");
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), 'Eyes closed').click();
    ok(/What's in the way\?/.test(await R(page).innerText()) && await btn(R(page), "I'm up and moving").count() === 1, "the second screen has I'm up and moving too");
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    const when = box.getByLabel('When were you up?');
    ok(/^2026-12-02T09:30$/.test(await when.inputValue()), 'the date and time start at now → ' + await when.inputValue());
    await when.fill('2026-12-01T07:15');
    await btn(box.locator('[data-pr-wake-did-item]').filter({ hasText: 'TEST Sit up.' }), 'Did it').click();
    await btn(box, 'Log it').click();
    await wait(page, 1500);
    const y = await cloud(page, 'practice_log_2026_12_01');
    const e = y && y.entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.time === '07:15' && /^2026-12-01T16:15/.test(e.happenedAt || ''), 'it goes on Dec 1 at 7:15 AM (happenedAt; at stays the time it was saved) → ' + JSON.stringify(e && { time: e.time, at: e.at, happenedAt: e.happenedAt }));
    ok(e && e.wake && e.wake.minutesBetween == null && e.minutesEyesToUp == null, 'no minutes are worked out from times that were not measured (logged later)');
    ok(e && e.wake && /^2026-12-01T16:15/.test(e.wake.upAt), 'the record\'s up time is the one he picked');
    const today = await cloud(page, 'practice_log_2026_12_02');
    ok(!today || !today.entries.some(x => x.practiceId === 'waking-ladder'), 'nothing is logged on today');
    await finish(ctx, 'up later');
  },

  async 'up back'() {
    console.log("\n[Wake 3. Back from \"What did you do?\" returns to the screen he was on; nothing is logged]");
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), "I'm up and moving").click();
    await btn(page.locator('[data-pr-wake-did]'), 'Back').click();
    ok(/Where are you\?/.test(await R(page).innerText()), 'back on the first screen');
    ok(!(await cloud(page, 'practice_log_2026_12_02')), 'nothing logged');
    await finish(ctx, 'up back');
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
