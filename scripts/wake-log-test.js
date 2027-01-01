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
    await btn(box, 'Count it as a step I did').click();   // Dec 12: a typed line is a note unless he marks it as a step (scripts/dec12-test.js 5b)
    await box.getByLabel('Note').fill('TEST could not do the whole flow today');
    await btn(box, 'Log it').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.level === 4 && e.source === 'app-waking' && e.time === '09:30', 'logged as a waking-ladder level 4 rep at the time he was up → ' + JSON.stringify(e && { level: e.level, time: e.time }));
    // Dec 11: every step of the routine is saved with its status; one left alone is saved as not marked.
    ok(JSON.stringify(e.wakeDone) === JSON.stringify([{ text: 'TEST Sit up.', how: 'unmarked', from: 'wake-sequence' }, { text: 'TEST Turn the happy light on.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Find the earphones.', how: 'tried', from: 'wake-sequence' }, { text: 'TEST Put your feet on the floor.', how: 'unmarked', from: 'wake-sequence' }, { text: 'TEST opened the curtains', how: 'did', from: 'typed' }]),
      'every step is saved on the entry (wakeDone) with its status; a step left alone is "not marked" → ' + JSON.stringify(e.wakeDone));
    ok(e.myNote === 'TEST could not do the whole flow today', 'the note is saved as myNote');
    ok(/Did: TEST Turn the happy light on\.; TEST opened the curtains\. Tried: TEST Find the earphones\./.test(e.note), 'the entry\'s text says what he did and tried → ' + e.note);
    ok(e.wake && e.wake.upAt && Array.isArray(e.wake.steps), 'the waking record is kept as before');
    ok(/Hey, great, you got up from bed\./.test(await R(page).innerText()), 'then the usual "you got up" screen');
    // The current wake-up ends at Home even when there is open homework and no practice plan.
    ok(!(await R(page).innerText()).includes(F.homework.items[0].title), 'no fallback homework on the completion screen');
    await btn(R(page), 'Go to Home').click();
    await page.locator('[data-nw-first] [aria-label="Brief"]').waitFor({ state: 'visible', timeout: 5000 });
    ok(await page.locator('[data-nw-wakeup]').isVisible(), 'one tap opens Home with the brief');
    await btn(page, 'Practice').click();
    ok(await page.locator('[data-pr-up-cheer]').count() === 0, 'Practice no longer has the finished wake-up open');
    // In History, with what he did.
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const h = await page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST could not do the whole flow today' }).filter({ hasText: '· Practice' }).innerText();
    ok(/Did: TEST Turn the happy light on\., TEST opened the curtains/.test(h) && /Tried: TEST Find the earphones\./.test(h), 'History lists what he did and tried → ' + h.split('\n').slice(0, 4).join(' | '));
    // Editable later: change "Tried" to "Did it", and take one off.
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST could not do the whole flow today' }).filter({ hasText: '· Practice' });
    await btn(hr, 'Edit').click();
    const ed = hr.locator('[data-pr-edit-wakedone]');
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Find the earphones.' }), 'Did it').click();
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST opened the curtains' }), 'Not done').click();
    await btn(hr, 'Save').click();
    await wait(page, 1500);
    const e2 = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.id === e.id);
    ok(JSON.stringify(e2.wakeDone) === JSON.stringify([{ text: 'TEST Sit up.', how: 'unmarked', from: 'wake-sequence' }, { text: 'TEST Turn the happy light on.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Find the earphones.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Put your feet on the floor.', how: 'unmarked', from: 'wake-sequence' }]), 'History edits what he did and tried (a typed item set to Not done is taken off) → ' + JSON.stringify(e2.wakeDone));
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
    const when = box.getByLabel('Up: when did you get up?');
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

  async 'steps up'() {
    console.log("\n[Wake 4. \"I'm up and moving\" on a step screen opens \"What did you do?\" with the steps tapped so far pre-marked (Dec 11)]");
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), 'Eyes closed').click();
    await btn(R(page), 'Next').click();
    ok(/Step 1 of 4/.test(await R(page).innerText()), 'step 1 of 4 on screen');
    await btn(R(page), 'Done, next').click();   // Sit up: Done
    await btn(R(page), 'Done, next').click();   // happy light (required): Done
    ok(/Step 3 of 4/.test(await R(page).innerText()) && /TEST Find the earphones\./.test(await R(page).innerText()), 'step 3 (earphones) on screen');
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    ok(await box.count() === 1, 'a step screen opens "What did you do?" instead of logging at once');
    ok(!(await cloud(page, 'practice_log_2026_12_02')), 'nothing is logged yet');
    const rows = box.locator('[data-pr-wake-did-item]');
    const texts = await rows.allInnerTexts();
    ok(texts.length === 4 && FLOW.every((st, i) => texts[i].includes(st.text)), 'every step of the routine is listed, in order → ' + JSON.stringify(texts.map(t => t.split('\n')[0])));
    const pressed = async (text, how) => (await btn(rows.filter({ hasText: text }), how).getAttribute('aria-pressed')) === 'true';
    for (let i = 0; i < FLOW.length; i++) {
      const row = rows.nth(i);
      const counts = await Promise.all(['Did it', 'Tried', 'Not done', 'N/A'].map(name => btn(row, name).count()));
      ok(await row.getByRole('button').count() === 4 && counts.every(n => n === 1), 'step ' + (i + 1) + ' offers Did it, Tried, Not done and N/A exactly once each');
    }
    ok(await pressed('TEST Sit up.', 'Did it') && await pressed('TEST Turn the happy light on.', 'Did it'), 'steps tapped Done in this run are pre-marked Did it');
    ok(!(await pressed('TEST Find the earphones.', 'Did it')) && !(await pressed('TEST Find the earphones.', 'Tried')) && !(await pressed('TEST Find the earphones.', 'Not done')), 'the step on screen starts unmarked');
    ok(!(await pressed('TEST Put your feet on the floor.', 'Did it')) && !(await pressed('TEST Put your feet on the floor.', 'Not done')), 'the steps after it start unmarked');
    await btn(rows.filter({ hasText: 'TEST Find the earphones.' }), 'Tried').click();
    await btn(rows.filter({ hasText: 'TEST Put your feet on the floor.' }), 'Not done').click();
    await box.getByLabel('Note').fill('TEST up, but not all of it');
    await btn(box, 'Log it').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && JSON.stringify(e.wakeDone) === JSON.stringify([
      { text: 'TEST Sit up.', how: 'did', from: 'wake-sequence' }, { text: 'TEST Turn the happy light on.', how: 'did', from: 'wake-sequence' },
      { text: 'TEST Find the earphones.', how: 'tried', from: 'wake-sequence' }, { text: 'TEST Put your feet on the floor.', how: 'none', from: 'wake-sequence' }]),
      'every step is saved with its status → ' + JSON.stringify(e && e.wakeDone));
    ok(e && e.wake && e.wake.steps.length === 3 && e.wake.steps.map(x => x.outcome).join() === 'done,done,' && e.wake.steps.every(x => x.shownAt) && Array.isArray(e.wake.sleeps || []) && e.wake.upAt,
      'the wake record is as before: steps with their times and outcomes; the step on screen was not marked done for him → ' + JSON.stringify(e && e.wake && e.wake.steps.map(x => [x.n, x.outcome])));
    ok(/Not done: TEST Put your feet on the floor\./.test(e.note) && /Did: TEST Sit up\.; TEST Turn the happy light on\./.test(e.note), "the entry's text says what was and wasn't done → " + e.note);
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const h = await page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST up, but not all of it' }).filter({ hasText: '· Practice' }).innerText();
    ok(/Did: TEST Sit up\., TEST Turn the happy light on\./.test(h) && /Tried: TEST Find the earphones\./.test(h) && /Not done: TEST Put your feet on the floor\./.test(h), 'History lists what was done, tried and not done → ' + h.split('\n').slice(0, 7).join(' | '));
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST up, but not all of it' }).filter({ hasText: '· Practice' });
    await btn(hr, 'Edit').click();
    const ed = hr.locator('[data-pr-edit-wakedone]');
    ok(await ed.locator('[data-pr-edit-wakedone-item]').count() === 4, 'the edit lists the four steps');
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Sit up.' }), 'Not done').click();
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Put your feet on the floor.' }), 'Did it').click();
    await btn(hr, 'Save').click();
    await wait(page, 1500);
    const e2 = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.id === e.id);
    ok(JSON.stringify(e2.wakeDone.map(x => [x.text, x.how])) === JSON.stringify([['TEST Sit up.', 'none'], ['TEST Turn the happy light on.', 'did'], ['TEST Find the earphones.', 'tried'], ['TEST Put your feet on the floor.', 'did']]), 'the edit can change any step, including to Not done, and Not done is kept on save → ' + JSON.stringify(e2.wakeDone.map(x => x.how)));
    await finish(ctx, 'steps up');
  },

  async 'steps skipped'() {
    console.log('\n[Wake 5. "Not today" steps are pre-marked Not done; the last screens]');
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), 'Eyes closed').click();
    await btn(R(page), 'Next').click();
    await btn(R(page), 'Not today').click();     // Sit up: Not today
    await btn(R(page), 'Done, next').click();    // light (required): Done
    await btn(R(page), "I'm up and moving").click();
    const rows = page.locator('[data-pr-wake-did] [data-pr-wake-did-item]');
    ok((await btn(rows.filter({ hasText: 'TEST Sit up.' }), 'Not done').getAttribute('aria-pressed')) === 'true', '"Not today" shows as Not done');
    ok((await btn(rows.filter({ hasText: 'TEST Turn the happy light on.' }), 'Did it').getAttribute('aria-pressed')) === 'true', 'a Done step shows as Did it');
    // Tapping the marked button clears it.
    await btn(rows.filter({ hasText: 'TEST Sit up.' }), 'Not done').click();
    ok((await btn(rows.filter({ hasText: 'TEST Sit up.' }), 'Not done').getAttribute('aria-pressed')) === 'false', 'tapping a marked button takes the mark off');
    await btn(page.locator('[data-pr-wake-did]'), 'Back').click();
    ok(/Step 3 of 4/.test(await R(page).innerText()), 'Back returns to the step he was on');
    await finish(ctx, 'steps skipped');
  },

  async 'last step'() {
    console.log('\n[Wake 6. On the last step, with every earlier step already marked, one tap still logs]');
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), 'Eyes closed').click();
    await btn(R(page), 'Next').click();
    await btn(R(page), 'Done, next').click();
    await btn(R(page), 'Done, next').click();
    await btn(R(page), 'Not today').click();     // earphones: Not today
    ok(/Step 4 of 4/.test(await R(page).innerText()), 'the last step is on screen');
    await btn(R(page), "I'm up and moving").click();
    await wait(page, 1500);
    ok(await page.locator('[data-pr-wake-did]').count() === 0, 'no checklist: it logs at once');
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.wakeDone && JSON.stringify(e.wakeDone.map(x => x.how)) === JSON.stringify(['did', 'did', 'none', 'did']), 'every step has its status on the entry → ' + JSON.stringify(e && e.wakeDone && e.wakeDone.map(x => x.how)));
    ok(e && e.wake && e.wake.steps.map(x => x.outcome).join() === 'done,done,skipped,done', 'the wake record is as before (the last step was done by the tap) → ' + JSON.stringify(e && e.wake && e.wake.steps.map(x => x.outcome)));
    ok(/Hey, great, you got up from bed\./.test(await R(page).innerText()), 'then the usual "you got up" screen');
    await finish(ctx, 'last step');
  },

  async 'last step open'() {
    console.log('\n[Wake 7. On the last step with an earlier step still unmarked, "I\'m up and moving" opens the checklist]');
    const at = Date.parse('2026-12-02T18:25:00Z');
    const draft = { drafts: { waking: { at, v: { where: 'closed', blocks: [], stage: 'steps', idx: 3, queue: FLOW.map(f => ({ ...f, from: 'wake-sequence' })), tried: [], noMore: false, notes: {}, prevStage: null, did: {}, rec: { startedAt: '2026-12-02T18:20:00.000Z', eyes: null, counts: [], sleeps: [], ev: [
      { k: 'shown', n: 1, text: 'TEST Sit up.', from: 'wake-sequence', t: '2026-12-02T18:20:00.000Z' }, { k: 'done', n: 1, text: 'TEST Sit up.', from: 'wake-sequence', t: '2026-12-02T18:21:00.000Z' },
      { k: 'shown', n: 2, text: 'TEST Turn the happy light on.', from: 'wake-sequence', t: '2026-12-02T18:21:00.000Z' }, { k: 'done', n: 2, text: 'TEST Turn the happy light on.', from: 'wake-sequence', t: '2026-12-02T18:22:00.000Z' },
      { k: 'shown', n: 3, text: 'TEST Find the earphones.', from: 'wake-sequence', t: '2026-12-02T18:22:00.000Z' }, { k: 'shown', n: 4, text: 'TEST Put your feet on the floor.', from: 'wake-sequence', t: '2026-12-02T18:23:00.000Z' }] } } } } };
    const fs0 = { ...seed(), ...asDocs({ 'practice:drafts': JSON.stringify(draft) }) };
    const ctx = await openPage({ now: '2026-12-02T09:30:00', fakeFirestore: fs0 });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await btn(page, 'Waking up').first().click();
    await wait(page, 600);
    ok(/Step 4 of 4/.test(await R(page).innerText()), 'the saved flow resumes on the last step');
    await btn(R(page), "I'm up and moving").click();
    await wait(page, 600);
    const box = page.locator('[data-pr-wake-did]');
    ok(await box.count() === 1, 'step 3 has no status, so the checklist opens');
    const rows = box.locator('[data-pr-wake-did-item]');
    const pressed = async (text, how) => (await btn(rows.filter({ hasText: text }), how).getAttribute('aria-pressed')) === 'true';
    ok(await pressed('TEST Sit up.', 'Did it') && await pressed('TEST Turn the happy light on.', 'Did it') && !(await pressed('TEST Find the earphones.', 'Did it')), 'steps 1 and 2 pre-marked, step 3 not');
    await finish(ctx, 'last step open');
  },

  async 'standing'() {
    console.log("\n[Wake 8. Standing already: the checklist still lists the routine's own steps]");
    const ctx = await openWaking();
    const { page } = ctx;
    await btn(R(page), 'Standing').click();
    await btn(R(page), "I'm up and moving").click();
    const rows = page.locator('[data-pr-wake-did] [data-pr-wake-did-item]');
    const texts = await rows.allInnerTexts();
    ok(texts.length === 4 && FLOW.every((st, i) => texts[i].includes(st.text)), "the routine's four steps are listed, not only the plan's first item → " + JSON.stringify(texts.map(t => t.split('\n')[0])));
    await finish(ctx, 'standing');
  },

  async 'history routine'() {
    console.log("\n[Wake 9. An entry logged with typed Did items can be ticked against the routine's own steps afterward (his Dec 7 ask)]");
    const entry = { id: 'e_typed1', time: '09:46', practiceId: 'waking-ladder', level: 4, note: 'Up.', source: 'app-waking', at: '2026-12-02T18:46:00.000Z', happenedAt: '2026-12-02T18:46:00.000Z', myNote: 'TEST four things this morning',
      wakeDone: ['TEST happy light on', 'TEST stretched', 'TEST earphones in and music on', 'TEST mindful 2 minutes'].map(t => ({ text: t, how: 'did', from: 'typed' })),
      wake: { startedAt: '2026-12-02T18:30:00.000Z', upAt: '2026-12-02T18:46:00.000Z', minutesBetween: 16, backs: 0, steps: [] } };
    const fs0 = { ...seed(), ...asDocs({ 'practice:log:2026_12_02': JSON.stringify({ date: '2026-12-02', entries: [entry] }) }) };
    const ctx = await openPage({ now: '2026-12-02T09:50:00', fakeFirestore: fs0 });
    const { page } = ctx;
    await wait(page, 2500);
    await page.getByRole('button', { name: 'Practice', exact: true }).click();
    await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST four things this morning' });
    await btn(hr, 'Edit').click();
    await wait(page, 600);
    const ed = hr.locator('[data-pr-edit-wakedone]');
    const items = ed.locator('[data-pr-edit-wakedone-item]');
    const texts = await items.allInnerTexts();
    ok(FLOW.every(st => texts.some(t => t.includes(st.text))) && texts.some(t => t.includes('TEST stretched')), "the four typed items stay, and the routine's own steps are listed to tick → " + JSON.stringify(texts.map(t => t.split('\n')[0])));
    await btn(items.filter({ hasText: 'TEST Turn the happy light on.' }), 'Did it').click();
    await btn(items.filter({ hasText: 'TEST Find the earphones.' }), 'Tried').click();
    await btn(items.filter({ hasText: 'TEST Put your feet on the floor.' }), 'Not done').click();
    await btn(hr, 'Save').click();
    await wait(page, 1500);
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.id === 'e_typed1');
    const by = (t) => (e.wakeDone.find(x => x.text === t) || {}).how;
    ok(e.wakeDone.filter(x => x.from === 'typed').length === 4 && e.wakeDone.filter(x => x.from === 'typed').every(x => x.how === 'did'), 'the four typed items are all still there → ' + e.wakeDone.length);
    ok(by('TEST Turn the happy light on.') === 'did' && by('TEST Find the earphones.') === 'tried' && by('TEST Put your feet on the floor.') === 'none', 'the routine steps he ticked are saved: did, tried, not done');
    ok(by('TEST Sit up.') === undefined, 'a step he did not touch is not added');
    ok(e.wake && e.wake.upAt === '2026-12-02T18:46:00.000Z' && e.myNote === 'TEST four things this morning', 'the rest of the entry is unchanged');
    await finish(ctx, 'history routine');
  },

  async 'eyes open'() {
    console.log('\n[Wake 10. The eyes-open question says any time counts, and the first time is kept (his Dec 7, 10:15 AM ask)]');
    const ctx = await openWaking();
    const { page } = ctx;
    const card = page.locator('[data-pr-eyes]');
    const t = await card.innerText();
    ok(/About when did your eyes first open\?/.test(t), 'the question is still there');
    ok(/any time your eyes opened counts/i.test(t) && /before you went back to sleep/i.test(t) && /hours/i.test(t), 'it says plainly that any time his eyes opened counts, even before going back to sleep for hours → ' + t.replace(/\s+/g, ' ').slice(0, 300));
    ok(/first time is kept/i.test(t), 'it says the first time is kept');
    await btn(card, '60+ min ago').click();
    ok(/Eyes open about 08:30 or earlier\./.test(await card.innerText()), 'a first answer is shown → ' + (await card.innerText()).replace(/\s+/g, ' ').slice(-60));
    await btn(card, 'Just now').click();
    await btn(card, '30 min ago').click();
    ok(/Eyes open about 08:30 or earlier\./.test(await card.innerText()), 'a later answer does not replace the first one');
    await btn(card, 'Pick a time').click();
    const inp = card.getByLabel('Time your eyes first opened');
    ok(await inp.inputValue() === '08:30', 'Pick a time keeps the time already there');
    await inp.fill('07:41');
    ok(/Eyes open about 07:41/.test(await card.innerText()), 'an earlier time replaces it');
    await btn(card, 'Just now').click();
    ok(/Eyes open about 07:41/.test(await card.innerText()), 'and it stays after a later tap');
    // Going back to sleep and waking again does not reset it.
    await page.locator('[data-pr-sleep]').click();
    await wait(page, 600);
    await btn(R(page), "I'm awake again").click();
    await btn(card, 'Just now').click();
    ok(/Eyes open about 07:41/.test(await card.innerText()), 'after going back to sleep and waking again, the first time is still kept');
    await finish(ctx, 'eyes open');
  },

  async 'dump line'() {
    console.log('\n[Wake 11. A waking entry goes to the Brain Dump as a waking: line (what is going on word for word, steps by their short names), and Undo, a History edit and Delete follow it (Dec 11)]');
    const ctx = await openWaking();
    const { page } = ctx;
    const waking = () => page.evaluate(() => window.nwBrainDump.captures().filter(c => c.tag === 'waking:').map(c => ({ id: c.id, text: c.text, status: c.status, deleted: !!c.deleted })));
    await page.locator('#pr-wk-situation').fill('TEST I woke up slowly, then my\nphone buzzed');
    ok(await btn(page, 'Use note as app feedback').count() === 1, 'the "right now" line can be sent as app feedback too (Jan 1, 2027)');
    await btn(page.locator('[data-pr-eyes]'), '60+ min ago').click();
    await btn(R(page), 'Eyes closed').click();
    await btn(R(page), "Heavy, can't move").click();
    await btn(R(page), 'Next').click();
    await btn(R(page), 'Done, next').click();
    await btn(R(page), 'Done, next').click();
    await btn(R(page), "I'm up and moving").click();
    const box = page.locator('[data-pr-wake-did]');
    const rows = box.locator('[data-pr-wake-did-item]');
    await btn(rows.filter({ hasText: 'TEST Find the earphones.' }), 'Tried').click();
    await btn(rows.filter({ hasText: 'TEST Put your feet on the floor.' }), 'Not done').click();
    await box.getByLabel('Note').fill('TEST slow start');
    ok((await waking()).length === 0, 'nothing is sent before the entry is logged');
    await btn(box, 'Log it').click();
    await wait(page, 1500);
    const caps = await waking();
    const EXPECT = "TEST I woke up slowly, then my\nphone buzzed · up: 9:30 AM · eyes open: 8:30 AM · in the way: Heavy, can't move · Did: TEST Sit up; TEST Turn the happy light on · Tried: TEST Find the earphones · Not done: TEST Put your feet on the… · note: TEST slow start";
    ok(caps.length === 1 && caps[0].text === EXPECT, 'one waking: line: what is going on word for word, up time, eyes-open time, what was in the way, Did, Tried, Not done, note → ' + JSON.stringify(caps.map(c => c.text)));
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder');
    ok(e && e.bd === caps[0].id && JSON.stringify(e.inTheWay) === JSON.stringify(["Heavy, can't move"]), 'the entry keeps the line id (bd) and what was in the way → ' + JSON.stringify(e && [e.bd, e.inTheWay]));
    ok(!(await page.evaluate(() => window.nwBrainDump.captures().some(c => /Claude/i.test(c.text)))), 'the line does not mention Claude');
    // History edit: a step Did it, another Not done → the line changes.
    await page.getByRole('button', { name: 'Back to Today', exact: true }).click();
    await page.getByRole('tab', { name: 'History' }).click();
    await wait(page, 1200);
    const hr = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST slow start' }).filter({ hasText: '· Practice' });
    ok(await hr.count() === 1 && await page.locator('[data-pr-hist-item]').filter({ hasText: "TEST I woke up slowly" }).count() >= 1, 'History shows the waking entry');
    await btn(hr, 'Edit').click();
    const ed = hr.locator('[data-pr-edit-wakedone]');
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Put your feet on the floor.' }), 'Did it').click();
    await btn(ed.locator('[data-pr-edit-wakedone-item]').filter({ hasText: 'TEST Find the earphones.' }), 'Not done').click();
    await btn(hr, 'Save').click();
    await wait(page, 1500);
    const c2 = (await waking())[0];
    ok(c2.text.endsWith(' · Did: TEST Sit up; TEST Turn the happy light on; TEST Put your feet on the… · Not done: TEST Find the earphones · note: TEST slow start') && !/Tried:/.test(c2.text), 'a History edit updates the same line (nwDumpLineEdit) → ' + c2.text.split('\n').pop());
    ok((await waking()).length === 1, 'still one line');
    // Undo of that edit puts it back.
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    ok((await waking())[0].text === EXPECT, 'Undo of the edit puts the line back as it was');
    // Delete takes it back too.
    const hr2 = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST slow start' }).filter({ hasText: '· Practice' });
    await btn(hr2, 'Delete').click();
    await btn(hr2, 'Tap again to delete').click();
    await wait(page, 1500);
    const c3 = (await cloud(page, 'dump_captures_2026_12')).entries.find(x => x.id === caps[0].id);
    ok(c3 && c3.deleted === true, 'Delete marks the waiting line deleted, so it is never sent → ' + JSON.stringify(c3 && { status: c3.status, deleted: c3.deleted }));
    await finish(ctx, 'dump line');
  },

  async 'dump line undo'() {
    console.log('\n[Wake 12. Undo of the log takes the waking: line back; going back to sleep sends no line; a note added from the bar goes on the line]');
    const ctx = await openWaking();
    const { page } = ctx;
    const waking = () => page.evaluate(() => window.nwBrainDump.captures().filter(c => c.tag === 'waking:').map(c => ({ id: c.id, text: c.text, status: c.status })));
    await page.locator('[data-pr-sleep]').click();
    await wait(page, 1200);
    ok((await waking()).length === 0, 'going back to sleep sends no waking: line');
    await btn(R(page), "I'm awake again").click();
    await btn(R(page), "I'm up and moving").click();
    await btn(page.locator('[data-pr-wake-did]'), 'Log it').click();
    await wait(page, 1500);
    let caps = await waking();
    ok(caps.length === 1 && /^up: 9:30 AM$/.test(caps[0].text), 'only the parts he filled in: just the up time → ' + JSON.stringify(caps.map(c => c.text)));
    // Undo first (the bar has Undo until a note is saved from it).
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click();
    await wait(page, 1500);
    ok(!(await cloud(page, 'practice_log_2026_12_02')).entries.some(x => x.source === 'app-waking'), 'Undo removes the entry');
    const after = (await cloud(page, 'dump_captures_2026_12')).entries.find(x => x.id === caps[0].id);
    ok(after && after.status === 'removed', 'and takes the waiting line back (it is never sent) → ' + JSON.stringify(after && after.status));
    // Log again, then add a note from the bar.
    await btn(R(page), 'Back to Today').click();
    await wait(page, 600);
    await btn(page, 'Waking up').first().click();
    await wait(page, 500);
    await btn(R(page), "I'm up and moving").click();
    await btn(page.locator('[data-pr-wake-did]'), 'Log it').click();
    await wait(page, 1000);
    const again = page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Log again' });
    if (await again.count()) await again.click();   // the same entry within 60 s asks first
    await wait(page, 1500);
    await btn(page.locator('[data-nw-savedbar]'), 'Add note').click();
    await page.getByLabel('Note for this entry').fill('TEST added from the bar');
    await btn(page.locator('[data-nw-savedbar]'), 'Save note').click();
    await wait(page, 1500);
    caps = await waking();
    const live = caps.filter(c => c.status !== 'removed');
    ok(live.length === 1 && live[0].text === 'up: 9:30 AM · note: TEST added from the bar', 'a note added from the bar goes on the line → ' + JSON.stringify(live.map(c => c.text)));
    const e = (await cloud(page, 'practice_log_2026_12_02')).entries.find(x => x.practiceId === 'waking-ladder' && x.source === 'app-waking');
    ok(e && e.myNote === 'TEST added from the bar', 'and on the entry');
    await finish(ctx, 'dump line undo');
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
