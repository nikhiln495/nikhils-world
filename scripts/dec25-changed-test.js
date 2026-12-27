// Dec 25, 2026 build (app), his words of that day: "build gaps … to capture something like this". What changed since something (Wins tab), "Is it still
// like that?" on Home after 3, 10 and 30 days, the brief's lines about what is most in the way and the provider update, and entries that keep the day
// and the clock of where he was, also the wake-up of an earlier day.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-changed-test.js [form|edit|ask|brief|zone|clock]
// The fake Firestore from p1-check.js runs the real window.storage. Invented entries only. SHOTS=<folder> keeps a picture of each screen.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const tab = async (page, name) => { await btn(page, name).first().click(); await wait(page, 900); };
const shot = async (page, name, sel) => { if (process.env.SHOTS) await (sel ? page.locator(sel).first() : page).screenshot({ path: `${process.env.SHOTS}/${name}.png` }).catch(() => {}); };
const bar = (page) => page.locator('[data-nw-savedbar]').first();
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const NOW = '2026-12-22T14:00:00', JOY = 'practice_joy_2026_12';
const open = async (docs = {}, opts = {}) => { const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), ...docs }), ...opts }); await wait(ctx.page, 2500); return ctx; };
const joyDoc = (entries) => ({ 'practice:joy:2026_12': { month: '2026_12', entries } });
const at = (day, hm, zone = '-09:00') => new Date(`2026-12-${day}T${hm}:00${zone}`).toISOString();
const changed = (id, day, change, more = {}) => ({ id, at: at(day, '12:00'), happenedAt: at(day, '12:00'), time: '12:00', what: `TEST ${id} words`, who: [], source: 'app', facets: ['win', 'improvement'], win: true, change: { dir: 'easier', since: 'the TEST dinner', ...change }, u: 1, ...more });

const parts = {
  async form() {
    console.log('\n[1. What changed, written on the Wins tab]');
    const ctx = await open(joyDoc([]));
    const { page } = ctx;
    await tab(page, 'Wins');
    ok(await btn(page, 'Add a win').count() === 1 && await btn(page, 'What changed').count() === 1, 'the Wins tab has "What changed" next to "Add a win"');
    await btn(page, 'What changed').first().click(); await wait(page, 300);
    const box = page.locator('[data-nw-change-add]');
    ok(await btn(box, 'Save').isDisabled(), 'Save waits for the words');
    await page.getByLabel('What is different now').fill('TEST the kitchen is easy to be in');
    await btn(box, 'Easier, some still hard').click();
    await page.getByLabel('Since what').fill('the TEST dinner');
    await page.getByLabel('What you think is behind it').fill('TEST i asked first\nand it was fine');
    await page.getByLabel('What is still hard').fill('TEST evenings');
    ok(await btn(box, 'Easier, some still hard').getAttribute('aria-pressed') === 'true' && /Catch up after 3, 10 and 30 days/.test(await box.innerText()), 'the choice shows, and it says where to check in');
    await shot(page, 'change-form', '[data-nw-change-add]');
    await wait(page, 1300);
    await btn(box, 'Save').click(); await wait(page, 1200);
    const e = (await cloud(page, JOY)).entries[0];
    ok(e.change.dir === 'both' && e.change.since === 'the TEST dinner' && e.change.why === 'TEST i asked first\nand it was fine' && e.change.still === 'TEST evenings', 'saved with its four parts, as he wrote them → ' + JSON.stringify(e.change));
    ok(JSON.stringify(e.facets) === '["win","improvement","challenge"]' && e.win === true && e.source === 'app' && !e.kind, 'it is a win and an improvement, and the hard part makes it a challenge too');
    const cap = Object.values((await cloud(page, 'dump_captures_2026_12')).entries).find(c => c.id === e.bd);
    ok(cap && cap.text.replace(/ \([^)]*\)$/, '') === 'TEST the kitchen is easy to be in · since: the TEST dinner · why, I think: TEST i asked first / and it was fine · still hard: TEST evenings', 'one line for the Brain Dump with all of it → ' + (cap && `${cap.tag} ${cap.text}`));
    const row = page.locator('[data-nw-win]').first();
    const text = await row.innerText();
    ok(/Easier, and some of it still hard, since: the TEST dinner/.test(text) && /Why, I think: TEST i asked first/.test(text) && /Still hard: TEST evenings/.test(text), 'the row shows all of it');
    await shot(page, 'change-row');
    await btn(page, 'What changed').last().click(); await wait(page, 300);
    ok(/1 of \d/.test(await page.locator('body').innerText()) && await page.locator('[data-nw-win]').count() === 1, 'the kind "What changed" lists it');
    await btn(page, 'All kinds').click(); await wait(page, 200);
    ok(await page.evaluate(() => !document.querySelector('[data-nw-change-add]')), 'the form closes');
    // Undo, then the other two directions.
    await btn(bar(page), 'Undo').click(); await wait(page, 1000);
    ok(((await cloud(page, JOY)).entries || []).filter(x => !x.deleted).length === 0, 'Undo takes it out again');
    const add = async (what, dir, still) => {
      await page.evaluate(() => { const b = [...document.querySelectorAll('button')].filter(x => x.textContent === 'What changed'); if (!document.querySelector('[data-nw-change-add]')) b[0].click(); }); await wait(page, 300);
      await page.getByLabel('What is different now').fill(what);
      if (dir) await btn(page.locator('[data-nw-change-add]'), dir).click();
      if (still) await page.getByLabel('What is still hard').fill(still);
      await btn(page.locator('[data-nw-change-add]'), 'Save').click(); await wait(page, 1200);
      return (await cloud(page, JOY)).entries.filter(x => !x.deleted).pop();
    };
    const hard = await add('TEST mornings are heavier', 'Harder');
    ok(hard.change.dir === 'harder' && hard.kind === 'challenge' && JSON.stringify(hard.facets) === '["challenge"]' && hard.win === undefined && !hard.change.since, 'harder is a challenge and no win; what he left empty is not saved');
    const both = await add('TEST the bus is easy', '', 'TEST the crowd');
    ok(both.change.dir === 'both' && both.facets.includes('challenge'), 'easier with something still hard counts as both');
    ok(await page.getByLabel('What is different now').count() === 0, 'and the form is empty and closed after each');
    await finish(ctx, 'form');
  },
  async edit() {
    console.log('\n[2. Changing it later, taking it out, and adding it to an ordinary win]');
    const checks = [{ id: 'cc_1', at: at('13', '09:00'), how: 'still', note: 'TEST yes', u: 1 }];
    const ctx = await open(joyDoc([changed('joy_a', '10', { why: 'TEST old idea', checks }), { id: 'joy_b', at: at('11', '10:00'), happenedAt: at('11', '10:00'), time: '10:00', what: 'TEST plain win', who: [], source: 'app', kind: 'progress', facets: ['win', 'progress'], win: true, u: 1 }]));
    const { page } = ctx;
    await tab(page, 'Wins');
    const row = (t) => page.locator('[data-nw-win]').filter({ hasText: t }).first();
    ok(/Dec 13: Still like that\. TEST yes/.test(await row('TEST joy_a words').innerText()), 'an earlier answer shows with its day and note');
    await btn(row('TEST joy_a words'), 'Edit').click(); await wait(page, 500);
    ok(await page.getByLabel('What you think is behind it').inputValue() === 'TEST old idea' && await page.getByLabel('Asked again on').inputValue() === '2026-12-13T09:00', 'Edit opens with its parts and each answer with its date');
    await page.getByLabel('What you think is behind it').fill('TEST new idea');
    await page.getByLabel('What you said then').selectOption('less');
    await page.getByLabel('Note on that answer').fill('TEST a bit less');
    await page.getByLabel('Asked again on').fill('2026-12-14T08:30');
    await shot(page, 'change-edit');
    await btn(page, 'Save edit').first().click(); await wait(page, 1300);
    const a = async () => (await cloud(page, JOY)).entries.find(e => e.id === 'joy_a');
    let e = await a();
    ok(e.change.why === 'TEST new idea' && e.change.checks[0].how === 'less' && e.change.checks[0].note === 'TEST a bit less' && e.change.checks[0].at === at('14', '08:30') && e.change.since === 'the TEST dinner', 'every part can be changed, the answer and its date too → ' + JSON.stringify(e.change));
    await btn(bar(page), 'Undo').click(); await wait(page, 1200);
    e = await a();
    ok(e.change.why === 'TEST old idea' && e.change.checks[0].how === 'still', 'Undo puts it back');
    await btn(row('TEST joy_a words'), 'Edit').click(); await wait(page, 500);
    await btn(page, 'Take it out').click(); await wait(page, 200);
    await btn(page, 'Save edit').first().click(); await wait(page, 1300);
    ok(!(await a()).change && !/since: the TEST dinner/.test(await row('TEST joy_a words').innerText()), 'taken out, the entry stays an ordinary win');
    await btn(row('TEST plain win'), 'Edit').click(); await wait(page, 500);
    await btn(page, '+ What changed').click(); await wait(page, 200);
    await page.getByLabel('Since what').fill('TEST the new shoes');
    await btn(page, 'Save edit').first().click(); await wait(page, 1300);
    const b = (await cloud(page, JOY)).entries.find(x => x.id === 'joy_b');
    ok(b.change && b.change.dir === 'easier' && b.change.since === 'TEST the new shoes', 'and an ordinary win can get it');
    await finish(ctx, 'edit');
  },
  async ask() {
    console.log('\n[3. "Is it still like that?" on Home]');
    const list = [
      changed('joy_new', '20', {}),                                                              // 2 days: too early
      changed('joy_three', '19', { still: 'TEST the evenings' }),                                // 3 days
      changed('joy_ten', '12', { checks: [{ id: 'c1', at: at('15', '09:00'), how: 'more', u: 1 }] }), // 10 days, asked once
      changed('joy_hard', '18', { dir: 'harder' }, { kind: 'challenge', facets: ['challenge'], win: undefined }),
      changed('joy_gone', '05', { checks: [{ id: 'c2', at: at('08', '09:00'), how: 'gone', u: 1 }] }),
      changed('joy_quiet', '06', { quiet: true }),
      changed('joy_expired', '05', {}),
      changed('joy_settled', '19', {}, { settled: { how: 'settled', at: at('20', '09:05') } }),
      changed('joy_other', '19', {}, { suggested: true, consolidator: { attribution: 'someone', by: 'consolidator' } }),
    ];
    const ctx = await open(joyDoc(list));
    const { page } = ctx, card = page.locator('[data-nw-change-ask]');
    const entry = async (id) => (await cloud(page, JOY)).entries.find(e => e.id === id);
    const catchUp = page.locator('[data-nw-brief-catch]');
    ok(await card.count() === 0 && /Catch up: 3 questions/.test(await catchUp.innerText()), 'optional check-ins wait without interrupting, even when no brief has arrived');
    await catchUp.getByRole('button', { name: /Catch up/ }).click();
    ok(await card.count() === 1 && /On December 19, since the TEST dinner: “TEST joy_three words”/.test(await card.innerText()) && /Still hard then: TEST the evenings/.test(await card.innerText()), 'three days later Home asks, one at a time, with his words → ' + (await card.innerText().catch(() => 'no card')).slice(0, 120));
    ok((await Promise.all(['Still like that', 'Even easier', 'Less now', 'Gone'].map(n => btn(card, n).count()))).every(count => count === 1), 'four answers, one tap each');
    await shot(page, 'change-ask', '[data-nw-change-ask]');
    await btn(card, '+ Note').click();
    await page.getByLabel('Note on it').fill('TEST evenings are ok now');
    await btn(card, 'Even easier').click(); await wait(page, 1200);
    let e = await entry('joy_three');
    ok(e.change.checks.length === 1 && e.change.checks[0].how === 'more' && e.change.checks[0].note === 'TEST evenings are ok now' && e.change.checks[0].at, 'the answer and its note are saved on the entry');
    ok(/TEST joy_hard words/.test(await card.innerText()) && await btn(card, 'Harder now').count() === 1 && await btn(card, 'Easier now').count() === 1, 'then the next one; one that is harder has its own answers');
    await btn(bar(page), 'Undo').click(); await wait(page, 1300);
    e = await entry('joy_three');
    ok(!e.change.checks.some(x => !x.deleted) && /TEST joy_three words/.test(await card.innerText()), 'Undo takes the answer back and it asks again');
    await btn(card, 'Not now').click(); await wait(page, 400);
    ok(/TEST joy_hard words/.test(await card.innerText()), '"Not now" leaves that one for tomorrow');
    await btn(card, "Don't ask about this one").click(); await wait(page, 1200);
    ok((await entry('joy_hard')).change.quiet === true && /TEST joy_ten words/.test(await card.innerText()), '"Don\'t ask about this one" is kept; the one from ten days ago is next, its second time');
    await btn(card, 'Still like that').click(); await wait(page, 1200);
    ok((await entry('joy_ten')).change.checks.length === 2 && await card.count() === 0, 'answered; one said to be gone, one someone else said and one from two days ago are not asked about');
    await finish(ctx, 'ask');
    // Earlier answers never hide another change he chooses to review.
    const two = await open(joyDoc([changed('joy_x', '19', {}), changed('joy_y', '18', { checks: [{ id: 'q1', at: at('22', '09:00'), how: 'still', u: 1 }] }), changed('joy_z', '17', { checks: [{ id: 'q2', at: at('22', '09:05'), how: 'still', u: 1 }] })]));
    await two.page.locator('[data-nw-brief-catch] button').first().click();
    ok(/joy_x/.test(await two.page.locator('[data-nw-change-ask]').innerText()), 'another check-in is available even after earlier answers today');
    await finish(two, 'optional check-ins');
  },
  async brief() {
    console.log('\n[4. The brief: what is most in the way, and the provider update]');
    const lines = [
      { k: 'Most in the way', id: 'way:TESTaaaa', t: 'TEST the unsent form', first: 'Open the TEST form', helped: 'TEST a timer and one line, on Dec 3', taps: ['not'] },
      { k: 'Read', id: 'provider:2026-12-24', when: 'Thu, Dec 24, 7:00 PM', t: 'TEST the update for Dr. Pine', url: 'https://docs.google.com/document/d/FAKE/edit', taps: ['put', 'again'] },
    ];
    const ctx = await open({ 'brief:today': { day: '2026-12-22', tz: 'America/Anchorage', at: at('22', '13:00'), u: 1, device: 'NW Consolidator', lines } });
    const { page } = ctx;
    const body = await page.locator('body').innerText();
    ok(/TEST the unsent form/.test(body) && /What helped before: TEST a timer and one line, on Dec 3/.test(body), 'the open thing shows with what helped before');
    ok(await btn(page, 'Not this').count() === 1 && await btn(page, 'Put it in the handoff').count() === 1 && await btn(page, 'Write it again').count() === 1, 'its buttons say what they do');
    await shot(page, 'brief-way');
    await btn(page, 'Put it in the handoff').click(); await wait(page, 900);
    await btn(page, 'Not this').click(); await wait(page, 900);
    const ans = (await cloud(page, 'brief_answers')).entries;
    ok(ans.some(a => a.item === 'provider:2026-12-24' && a.answer === 'put') && ans.some(a => a.item === 'way:TESTaaaa' && a.answer === 'not'), 'each tap is saved for the next check');
    ok(/put it in the handoff/i.test(await page.locator('body').innerText()), 'and the line says what he chose');
    await finish(ctx, 'brief');
  },
  async zone() {
    console.log('\n[5. The wake-up of an earlier day, on the clock of where he was]');
    const pb = JSON.parse(F.base()['practice:playbook']);
    pb.practices.push({ id: 'wake-sequence', cat: 'wake', name: 'Wake sequence', status: 'active', stage: 'pre4', when: 'In bed', steps: [], flow: [{ text: 'TEST Sit up.' }] });
    const rep = (id, day, hm, zone, more = {}) => ({ id, at: at(day, hm, zone), happenedAt: at(day, hm, zone), time: hm, practiceId: 'dog-game', level: 1, source: 'app', u: 1, ...more });
    const seed = {
      'practice:playbook': pb,
      'practice:log:2026_12_13': { date: '2026-12-13', entries: [rep('a1', '13', '09:50', '-09:00'), rep('a2', '13', '21:10', '-09:00'), rep('v1', '13', '10:00', '+05:30', { source: 'voice', device: 'NW Inbox (voice memo)' })] },
      'practice:log:2026_12_18': { date: '2026-12-18', entries: [rep('b1', '18', '11:00', '+05:30')] },
    };
    const go = async (day, tz = 'Asia/Kolkata', more = {}) => {
      const ctx = await openPage({ now: tz === 'Asia/Kolkata' ? '2026-12-22T14:00:00+05:30' : NOW, timezoneId: tz, fakeFirestore: asDocs({ ...F.base(), ...seed, ...more }) });
      await wait(ctx.page, 2500);
      await ctx.page.evaluate(d => window.dispatchEvent(new CustomEvent('nw-open-waking', { detail: { day: d } })), day);
      await wait(ctx.page, 1300);
      return ctx;
    };
    const fill = async (page, up, eyes) => { await page.getByLabel('When did you get up?').fill(up); if (eyes) await page.getByLabel('Eyes first open').fill(eyes); await wait(page, 300); };
    const log = async (page, doc) => { await btn(page, 'Log it').click(); await wait(page, 1500); return ((await cloud(page, doc)) || { entries: [] }).entries.filter(e => e.practiceId === 'waking-ladder').pop(); };
    let ctx = await go('2026-12-13'), page = ctx.page;
    const zone = () => page.getByLabel('Time zone that day');
    ok(await zone().inputValue() === '-540' && /Alaska \(UTC−9\)/.test(await zone().innerText()) && /From that day's entries\./.test(await page.locator('[data-pr-wake-day-times]').innerText()), 'the phone is in India, the day was in Alaska: its own entries say so, not the one a script wrote');
    await fill(page, '05:30', '05:00');
    await shot(page, 'wake-zone', '[data-pr-wake-day-times]');
    let e = await log(page, 'practice_log_2026_12_13');
    ok(e && e.happenedAt === '2026-12-13T14:30:00.000Z' && e.time === '05:30' && e.eyesOpen.at === '2026-12-13T14:00:00.000Z' && e.wake.upAt === '2026-12-13T14:30:00.000Z', '5:30 AM there is 14:30 UTC, eyes open 5:00 AM is 14:00 UTC → ' + (e && `${e.happenedAt} ${e.time} ${e.eyesOpen && e.eyesOpen.at}`));
    const cap = (await cloud(page, 'dump_captures_2026_12')).entries.find(c => c.id === e.bd);
    ok(cap.day === '2026-12-13' && /^up: 5:30 AM · eyes open: 5:00 AM/.test(cap.text), 'its Brain Dump line is under that day, with those clock times → ' + cap.text.slice(0, 60));
    await ctx.browser.close();
    ctx = await go('2026-12-13'); page = ctx.page;
    await fill(page, '05:30'); await zone().selectOption('330'); await wait(page, 200);
    ok(/The one you picked\./.test(await page.locator('[data-pr-wake-day-times]').innerText()), 'the zone can be changed');
    e = await log(page, 'practice_log_2026_12_13');
    ok(e.happenedAt === '2026-12-13T00:00:00.000Z' && e.time === '05:30' && !e.eyesOpen, '5:30 AM in India is midnight UTC; no eyes open, none saved');
    await ctx.browser.close();
    ctx = await go('2026-12-12'); page = ctx.page;
    ok(await zone().inputValue() === '-540' && /From the entries of Sun, Dec 13\./.test(await page.locator('[data-pr-wake-day-times]').innerText()), 'a day without entries takes the nearest day\'s zone');
    await fill(page, '00:15', '23:50');
    ok(/Eyes open: the evening before, Fri, Dec 11\./.test(await page.locator('[data-pr-wake-day-times]').innerText()), 'eyes open at 11:50 PM and up at 12:15 AM: the evening before');
    e = await log(page, 'practice_log_2026_12_12');
    ok(e.happenedAt === '2026-12-12T09:15:00.000Z' && e.eyesOpen.at === '2026-12-12T08:50:00.000Z', 'saved on its day, with both moments right → ' + `${e.happenedAt} ${e.eyesOpen.at}`);
    await ctx.browser.close();
    ctx = await go('2026-12-18'); page = ctx.page;
    await fill(page, '09:00', '09:40');
    ok(await page.locator('[data-pr-wake-day-eyes-late]').count() === 1, 'eyes open 40 minutes after up is still said to be left out');
    e = await log(page, 'practice_log_2026_12_18');
    ok(e.happenedAt === '2026-12-18T03:30:00.000Z' && !e.eyesOpen, 'a day in India is on India\'s clock');
    // A draft begun in Alaska, opened in India: the clock time he typed is what counts.
    await ctx.browser.close();
    ctx = await go('2026-12-13', 'Asia/Kolkata', { 'practice:drafts': { drafts: { 'waking:2026-12-13': { v: { stage: 'upcheck', upWhen: '2026-12-13T06:10', upNote: 'TEST begun before the flight' }, at: Date.parse('2026-12-22T06:00:00Z') } } } }); page = ctx.page;
    ok(await page.getByLabel('When did you get up?').inputValue() === '06:10', 'a draft from before the flight shows the time he typed');
    e = await log(page, 'practice_log_2026_12_13');
    ok(e.happenedAt === '2026-12-13T15:10:00.000Z' && e.myNote === 'TEST begun before the flight', 'and is saved at that time there');
    await finish(ctx, 'zone');
  },
  async clock() {
    console.log('\n[6. Entries keep the day and the clock of where he was]');
    const E = (id, day, hm, zone, more) => ({ id, at: at(day, hm, zone), happenedAt: at(day, hm, zone), time: hm, u: 1, ...more });
    const seed = {
      'practice:log:2026_12_10': { date: '2026-12-10', entries: [E('p1', '10', '10:30', '-09:00', { practiceId: 'dog-game', level: 1, source: 'app', note: 'TEST in the snow' }), E('w1', '10', '10:05', '-09:00', { practiceId: 'waking-ladder', level: 4, source: 'app-waking', note: 'Up.', wake: { startedAt: null, upAt: at('10', '10:05'), steps: [] }, eyesOpen: { kind: 'time', at: at('10', '09:50') } })] },
      ...joyDoc([E('j1', '10', '20:00', '-09:00', { what: 'TEST the northern lights', who: [] })]),
    };
    const ctx = await openPage({ now: '2026-12-22T14:00:00+05:30', timezoneId: 'Asia/Kolkata', fakeFirestore: asDocs({ ...F.base(), ...seed }) });
    const { page } = ctx;
    await wait(page, 2500);
    await tab(page, 'Practice'); await page.waitForSelector('.pr-root h1');
    await page.getByRole('tab', { name: 'History' }).click();
    const day = async (iso) => { await page.locator('#pr-hist-date').fill(iso); await wait(page, 1500); return page.locator('[data-pr-history]').innerText(); };
    const ten = await day('2026-12-10');
    ok(/10:30/.test(ten) && /TEST in the snow/.test(ten) && /10:05/.test(ten) && /TEST the northern lights/.test(ten) && /20:00|8:00 PM/.test(ten), 'History of that Alaska day, read in India, has all three at their own times → ' + ten.replace(/\s+/g, ' ').slice(0, 300));
    ok(/Eyes open \(the first time your eyes opened\): 9:50 AM/.test(ten), 'eyes open too');
    await shot(page, 'history-alaska');
    // Its edit form is on the same clock, and a new time stays on it.
    const row = page.locator('[data-pr-hist-item]').filter({ hasText: 'TEST in the snow' });
    await btn(row, 'Edit').first().click(); await wait(page, 600);
    ok(await page.getByLabel('Entry date and time').inputValue() === '2026-12-10T10:30', 'its edit form starts at 10:30 AM of that day');
    await page.getByLabel('Entry date and time').fill('2026-12-10T10:45');
    await btn(page.locator('[data-pr-hist-item]').filter({ has: page.getByLabel('Entry date and time') }), 'Save').first().click(); await wait(page, 1300);
    const p1 = (await cloud(page, 'practice_log_2026_12_10')).entries.find(e => e.id === 'p1');
    ok(p1.time === '10:45' && p1.happenedAt === at('10', '10:45'), 'a new time is on that clock → ' + `${p1.time} ${p1.happenedAt}`);
    const eleven = await day('2026-12-11');
    ok(!/TEST the northern lights|TEST in the snow/.test(eleven), 'and the day after does not have them');
    await tab(page, 'Wins');
    ok(/2026-12-10 8:00 PM/.test(await page.locator('[data-nw-win]').filter({ hasText: 'TEST the northern lights' }).first().innerText()), 'the joy is on December 10, 8:00 PM, on the Wins tab too');
    await finish(ctx, 'clock');
  },
};
(async () => {
  const want = process.argv.slice(2).filter(a => a !== 'all');
  for (const name of Object.keys(parts)) if (!want.length || want.includes(name)) await parts[name]();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
