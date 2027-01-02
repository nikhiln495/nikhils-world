// Dec 26, 2026 build (app): what closed by itself (tools/inbox/Close.gs) is shown under the entry with its proof and "Open again", behind one quiet line in the brief, and the brief only asks what cannot wait.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-close-app-test.js
// The fake Firestore from p1-check.js runs the real window.storage. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
async function finish(ctx, label) { ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`); await ctx.browser.close(); }
const NOW = '2026-12-26T15:00:00', at = (d, t) => new Date(`2026-12-${d}T${t}:00`).toISOString();
const PIPE = 'the pipe under the sink will burst while I am away', ROOF = 'the roof is not strong enough for the snow';
const hash = (t) => { let h = 2166136261; for (const ch of t.toLowerCase()) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return ('0000000' + (h >>> 0).toString(16)).slice(-8); };
const mark = (more) => ({ at: at(26, '14:20'), day: '2026-12-26', how: 'worked on it', say: 'you called the plumber', words: 'I called the plumber this morning', sure: 0.95, by: 'consolidator', ...more });

(async () => {
  console.log('\n[Under the entry]');
  {
    const cap = { id: 'd_1', at: at(23, '09:00'), happenedAt: at(23, '09:00'), day: '2026-12-23', tag: 'worry:', status: 'sent', u: 1, text: PIPE + '\n' + ROOF, settled: [{ l: hash(PIPE), ...mark() }] };
    const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), 'dump:captures:2026_12': { month: '2026_12', entries: [cap] },
      'practice:joy:2026_12': { month: '2026_12', entries: [{ id: 'joy_1', at: at(26, '09:00'), happenedAt: at(26, '09:00'), what: 'the stairs wear me out', kind: 'challenge', u: 1, settled: mark({ how: 'settled', say: 'you ran up without a break', words: '' }) }] },
      'practice:wrong:2026_12': { month: '2026_12', entries: [{ id: 'w_1', at: at(26, '08:00'), happenedAt: at(26, '08:00'), what: 'I shouted because of the dishes', u: 1, settled: mark({ how: 'settled', say: 'you said sorry', words: '' }) }] } }) }), { page } = ctx;
    await wait(page, 1500);
    const hashes = await page.evaluate((l) => l.map(x => nwSettledHash(x)), [PIPE, 'worry: ' + ROOF, '  THE roof  is not strong enough for the snow ']); ok(hashes[0] === hash(PIPE) && hashes[1] === hash(ROOF) && hashes[2] === hash(ROOF), 'the app finds the line again whatever its tag, spaces and capitals');
    await page.getByRole('button', { name: 'Dump', exact: true }).first().click().catch(() => {}); await wait(page, 600);
    const line = page.locator('[data-nw-settled]').filter({ hasText: 'the pipe under the sink' }).first(); await line.waitFor({ timeout: 8000 });
    const text = await line.innerText(); ok(/the pipe under the sink.*: Addressed, Dec 26: you called the plumber \(“I called the plumber this morning”\)/.test(text.replace(/\s+/g, ' ')), 'a worry that closed by itself says so, with what he did and his words: ' + text.slice(0, 160));
    ok(await page.locator('[data-nw-settled]').filter({ hasText: 'the roof' }).count() === 0, 'the other worry of the same note is open and has no such line');
    await line.getByRole('button', { name: 'Edit result' }).click();
    await line.getByLabel('What happened').fill('the pipe was replaced');
    await line.getByLabel('Your words').fill('They installed a new pipe.');
    await line.getByLabel('Result date').fill('2026-12-25');
    await line.getByRole('button', { name: 'Save result' }).click();
    await wait(page, 900);
    const edited = (await cloud(page, 'dump_captures_2026_12')).entries[0];
    ok(edited.settled[0].say === 'the pipe was replaced' && edited.settled[0].day === '2026-12-25' && edited.settled[0].words === 'They installed a new pipe.' && edited.settled[0].at === cap.settled[0].at && edited.text === cap.text, 'editing the result keeps the source time and both original worries');
    await page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Undo' }).click(); await wait(page, 900);
    const after = (await cloud(page, 'dump_captures_2026_12')).entries[0];
    ok(after.settled[0].say === cap.settled[0].say && after.settled[0].words === cap.settled[0].words && after.settled[0].day === cap.settled[0].day, 'Undo restores the exact result');
    const btn = line.getByRole('button', { name: 'Open again' }), box = await btn.boundingBox(); ok(box.x >= 0 && box.x + box.width <= 390, '"Open again" fits a 390-px phone');
    await btn.click(); await wait(page, 900); let c = (await cloud(page, 'dump_captures_2026_12')).entries[0]; ok(!!c.settled[0].off && c.settled[0].say === 'you called the plumber' && c.text === PIPE + '\n' + ROOF && c.u > 1, 'one tap opens it again: his words stay, and the proof stays on record');
    ok(await page.locator('[data-nw-settled]').filter({ hasText: 'the pipe' }).count() === 0, 'and the line is gone');
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click(); await wait(page, 900); c = (await cloud(page, 'dump_captures_2026_12')).entries[0]; ok(!c.settled[0].off, '"Undo" on that closes it again');
    await finish(ctx, 'worries');
  }
  console.log('\n[Challenges and what went wrong]');
  {
    const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(),
      'practice:joy:2026_12': { month: '2026_12', entries: [{ id: 'joy_1', at: at(26, '09:00'), happenedAt: at(26, '09:00'), what: 'the stairs wear me out', kind: 'challenge', facets: ['challenge'], u: 1, settled: mark({ how: 'settled', say: 'you ran up without a break', words: '' }) }, { id: 'joy_2', at: at(26, '09:30'), happenedAt: at(26, '09:30'), what: 'I danced in the kitchen', win: true, u: 1 }] },
      'practice:wrong:2026_12': { month: '2026_12', entries: [{ id: 'w_1', at: at(26, '08:00'), happenedAt: at(26, '08:00'), what: 'I shouted because of the dishes', u: 1, settled: mark({ how: 'settled', say: 'you said sorry', words: '' }) }] } }) }), { page } = ctx;
    await wait(page, 1500); await page.getByRole('button', { name: 'Wins', exact: true }).first().click(); await wait(page, 900);
    const all = page.locator('[data-nw-settled]'), win = all.filter({ hasText: 'you ran up without a break' }).first(); await win.waitFor({ timeout: 8000 });
    ok(/^Settled, Dec 26: you ran up without a break/.test((await win.innerText()).trim()), 'a challenge says that it is settled and how'); ok(await page.locator('[data-nw-win]').filter({ hasText: 'danced' }).locator('[data-nw-settled]').count() === 0, 'a win has no such line');
    await win.getByRole('button', { name: 'Edit result' }).click();
    await win.getByLabel('What happened').fill('you took a short break');
    await win.getByRole('button', { name: 'Save result' }).click(); await wait(page, 900);
    ok((await cloud(page, 'practice_joy_2026_12')).entries[0].settled.say === 'you took a short break', 'a generated result can be edited under the win');
    await page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Undo' }).click(); await wait(page, 900);
    await win.getByRole('button', { name: 'Open again' }).click(); await wait(page, 900); let j = (await cloud(page, 'practice_joy_2026_12')).entries.find(e => e.id === 'joy_1'); ok(!!j.settled.off && j.what === 'the stairs wear me out' && await all.filter({ hasText: 'you ran up' }).count() === 0, 'one tap opens it again');
    await page.evaluate(() => document.querySelectorAll('[data-nw-quickbar] button').forEach(b => { if (/^Went wrong$/.test(b.textContent.trim())) b.click(); })); await wait(page, 1200);
    const wrong = all.filter({ hasText: 'you said sorry' }).first(); await wrong.waitFor({ timeout: 8000 }); await wrong.getByRole('button', { name: 'Open again' }).click(); await wait(page, 900);
    const w = (await cloud(page, 'practice_wrong_2026_12')).entries[0]; ok(!!w.settled.off && w.what === 'I shouted because of the dishes', 'and so does what went wrong');
    await finish(ctx, 'challenges');
  }
  console.log('\n[In the brief]');
  {
    const Q1 = { need: 1, k: 'Is this settled?', id: 'settled:q1', t: 'On Fri, Dec 25 you said “the mason was here”. Does that settle your worry of Wed, Dec 23?', more: '“' + ROOF + '”', taps: ['yes', 'not yet'] }, Q2 = { need: 1, k: 'How did it go?', id: 'went:e_1', t: 'On Tue, Dec 22 you expected “the soup will be cold”', taps: ["it didn't happen", 'partly', 'it did', "don't know yet"] };
    const more = [1, 2, 3, 4, 5].map(i => ({ k: 'Is this yours?', id: 'mine:m' + i, t: '“you kept your cool, number ' + i + '” Is that a win of yours?', taps: ['yes', 'no'] }));
    const pay = { k: 'Probably done?', id: 'it:pay', need: 1, t: 'Pay for the lamp', q: 'I may have paid', taps: ['yes', 'no'] };
    const old = { ...more[0], id: 'mine:old', need: 1, t: 'Expired when offline', until: Date.parse(at(26, '14:59')) };
    const brief = JSON.stringify({ day: '2026-12-26', tz: 'America/Anchorage', at: at(26, '14:20'), u: 1, device: 'NW Consolidator', lines: [{ k: 'Marked done or closed since yesterday', id: 'marked', t: '1', n: 1 }], marked: [{ id: 'close:h1', t: 'worry “' + PIPE + '”', s: 'addressed', q: 'you called the plumber', at: at(26, '14:20'), n: 1, closed: 1 }], maybe: [], asks: [more[0], old, Q1, ...more.slice(1), Q2, pay] });
    const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), 'brief:today': brief }) }), { page } = ctx; await wait(page, 2500);
    const box = page.locator('[data-nw-brief]'), lines = page.locator('[data-nw-brief-line]'), line = lines.first(), catchUp = page.locator('[data-nw-brief-catch]'); await box.waitFor({ timeout: 8000 });
    ok(!/pipe under|roof is not/.test(await box.innerText()), 'no old worry stands on the first screen'); ok(await box.getByRole('button', { name: /Marked done or closed since yesterday: 1/ }).count() === 1, 'what closed is behind one quiet line');
    ok(await lines.count() === 2 && /the mason was here/.test(await line.innerText()) && /Pay for the lamp/.test(await box.innerText()), 'all the questions that cannot wait are visible');
    ok(!/Expired when offline|you kept your cool|Nothing needs you/.test(await box.innerText()), 'quiet and expired questions stay off the first screen');
    ok(!await catchUp.isVisible(), 'optional questions stay in the private log until it opens');
    await box.locator('[data-private-log] summary').click();
    ok(/^Catch up: 5 questions/.test((await catchUp.innerText()).trim()), 'the others wait behind "Catch up": ' + (await catchUp.innerText()).trim());
    await line.getByRole('button', { name: 'Which one?' }).click(); ok(/the roof is not strong enough/.test(await line.innerText()) && await line.getByRole('button', { name: 'Which one?' }).count() === 0, '"Which one?" shows the worry it means');
    const fit = await line.getByRole('button').evaluateAll(l => l.every(b => { const r = b.getBoundingClientRect(); return r.x >= 0 && r.right <= 390 && r.height >= 32; })); ok(fit, 'all of its buttons fit a 390-px phone');
    await box.getByRole('button', { name: /Marked done or closed/ }).click(); const m = page.locator('[data-nw-brief-mark]').first(), text = await m.innerText(); ok(/worry “the pipe under the sink.*”: addressed/.test(text.replace(/\s+/g, ' ')) && /· you called the plumber/.test(text) && !/“you called/.test(text), 'the list says what was closed and why: ' + text.replace(/\s+/g, ' ').slice(0, 150));
    const saved = async () => (await cloud(page, 'brief_answers')).entries.filter(e => !e.deleted).map(e => e.item + '|' + e.answer).join(' ');
    await m.getByRole('button', { name: 'Undo' }).click(); await wait(page, 700); await line.getByRole('button', { name: 'Not yet' }).click(); await wait(page, 700); ok(await saved() === 'close:h1|undo settled:q1|not yet', 'the taps are saved for the next run: ' + await saved());
    ok(await lines.count() === 1 && /the soup will be cold/.test(await line.innerText()), 'the question he answered leaves immediately'); ok(await line.getByRole('button', { name: 'Which one?' }).count() === 0 && await line.getByRole('button', { name: "Don't know yet" }).count() === 1, '"How did it go?" has its four answers, "Don\'t know yet" is one of them');
    await line.getByRole('button', { name: "It didn't happen" }).click(); await wait(page, 700);
    const task = page.locator('[data-nw-brief-ask]');
    ok(await lines.count() === 0 && /I may have paid/.test(await task.innerText()), 'a needed question stays until he answers it');
    await task.getByRole('button', { name: 'Yes, done' }).click(); await wait(page, 700);
    ok(/it:pay\|yes$/.test(await saved()) && /Nothing needs you/.test(await box.innerText()), 'the third answer is saved and Catch up is optional');
    await catchUp.getByRole('button', { name: /Catch up/ }).click(); ok(await lines.count() === 5, 'one tap shows them all'); await lines.first().getByRole('button', { name: 'No', exact: true }).click(); await wait(page, 700); ok(/mine:m1\|no$/.test(await saved()) && await lines.count() === 4, 'and they are answered there: ' + await saved());
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click(); await wait(page, 700); ok(await lines.count() === 5, '"Undo" brings a question back'); await finish(ctx, 'brief');
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
