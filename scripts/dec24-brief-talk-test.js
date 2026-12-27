// Dec 24, 2026 build (app), his feedback on the brief: Home is the first screen, a line says its step, any line can be written about at any time
// and Claude answers it there, what he asks for becomes a tap or a change, and earlier days open with the same buttons.
// Run: NODE_PATH=$(npm root -g) node scripts/dec24-brief-talk-test.js [home|step|talk|after|work|ledger|kinds|quiet|offline|days|edit]
// The fake Firestore from p1-check.js and a fake Claude; no Google request leaves the page. Invented entries only.
const fs = require('fs');
const path = require('path');
const { openPage } = require('./p1-check');
const { makeGoogle, SHEET_ID } = require('./google-fake');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.replace(/[:/\\.#$\[\]]/g, '_'), { key: k, value: v }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const NOW = '2026-12-24T13:40:00', AT = '2026-12-24T22:20:00.000Z'; // 1:40 PM and 1:20 PM in Anchorage
const code = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// The same tag as nwcKeyTag_ (dec24-app-test.js checks that the two are the same).
const norm = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9']+/g, ' ').replace(/\s+/g, ' ').trim();
const tagOf = (r) => { const s = [r.Parent_Task, String(r.Step_Num || ''), r.Step_Action].map(norm).join('|'); let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 597399067); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };

const ROWS = [
  { row: 5, Done: 'FALSE', Bucket: '2. THIS WEEK', Domain: 'Personal', Parent_Task: '🚲 After the bike class', Step_Num: 'Step 1', Step_Action: 'Send Pat the list of parts. I said I would', First_Physical_Step: 'Open the list in the notes and tap share, https://example.com/list', Hands_On_Mins: '1 min', Deadline: '2026-12-24 10:00', Comments: 'Pat wants it before the shop opens. Pat is on +1 555 010 2345', Waiting_Time: 'None' },
  { row: 6, Done: 'FALSE', Bucket: '2. THIS WEEK', Domain: 'Personal', Parent_Task: '🚲 After the bike class', Step_Num: 'Step 2', Step_Action: 'Order the parts Pat picks', First_Physical_Step: 'Open the shop page', Hands_On_Mins: '5 mins', Deadline: '', Comments: '' },
  { row: 7, Done: 'FALSE', Bucket: '3. LATER', Domain: 'Personal', Parent_Task: 'Paint the bike shed', Step_Num: 'Step 1', Step_Action: 'List the colors for Pat', First_Physical_Step: '', Deadline: '', Comments: '' },
];
const WORK = [{ row: 13, Done: 'FALSE', Bucket: 'WORK', Domain: 'Work', Parent_Task: 'Send the counts', Step_Num: 'Step 2', Step_Action: 'Send the counts for Jo Example', First_Physical_Step: '', Deadline: '', Comments: '' }];
const R1 = `row:${tagOf(ROWS[0])}`, W1 = `row:${tagOf(WORK[0])}`;
const LINES = [
  { k: 'Do', id: R1, row: 5, when: 'was for 10:00 AM', t: '🚲 After the bike class', first: 'Open the list in the notes and tap share, (link in the Ledger)', mins: '1 min', see: 1 },
  { k: 'Do', id: 'row:zz2', row: 9, when: 'today', t: 'Fix the lamp', s: 'Buy a bulb for the hall lamp', first: 'Read the size on the old bulb', up: 'Dec 24, 9:10 AM: the shop has them again' },
  { k: 'Do', id: W1, row: 13, when: '3:00 PM', t: 'a work task (Ledger row 13)', work: 1 },
];
const BRIEF = (o = {}) => ({ day: '2026-12-24', tz: 'America/Anchorage', at: AT, u: 1, device: 'NW Consolidator', lines: LINES, marked: [{ id: 'm1', t: 'Mend the strap', at: '2026-12-24 12:05', n: 1, q: 'mended the strap' }], maybe: [], ...o });
const LEDGER = { at: '2026-12-24T22:00:00Z', rows: ROWS, workRows: WORK, rules: [], head: [], idx: {}, hidden: 1 };
const HIST = { docs: { d1: { n: 'Brain Dump Dec 2026', m: 'x', p: [
  { h: 'Tuesday, Dec 22, 2026', t: 'note: told Pat at the bike class that the parts list is in my notes' },
  { h: 'Tuesday, Dec 22, 2026', t: "there's something about the bike class and Pat i can't talk about" },
  { h: 'Monday, Jun 1, 2026', t: 'old: Pat and the bike class parts list from the summer' }] } } };
// A fake Claude: say(body) gives { answer, changes }.
const claude = (say) => async (body) => ({ status: 200, json: { model: 'test', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: JSON.stringify(say(body)) }] } });
async function open(more = {}, opts = {}) {
  const { ledger = true, brief = BRIEF(), device = {}, ...rest } = opts;
  const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), ...(brief ? { 'brief:today': JSON.stringify(brief) } : {}), ...more }), device: { ...(ledger ? { __nw_ledger_cache: JSON.stringify(LEDGER), __nw_dump_hist: JSON.stringify(HIST) } : {}), ...device }, ...rest });
  await wait(ctx.page, 2500);
  return ctx;
}
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const line = (page, text) => page.locator('[data-nw-brief-line]').filter({ hasText: text });
const talkDoc = async (page) => ((await cloud(page, 'brief_talk_2026_12')) || { entries: [] }).entries;
const answers = async (page) => ((await cloud(page, 'brief_answers')) || { entries: [] }).entries;
const everything = (page) => page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
async function send(page, scope, text) { await scope.locator('textarea').last().fill(text); await scope.locator('[data-nw-talk-send]').click(); await wait(page, 1800); }

const parts = {
  async home() {
    console.log('\n[1. Home is the first screen]');
    const ctx = await open(), { page } = ctx;
    const bar = page.locator('nav').last(), nav = await bar.locator('button').allInnerTexts();
    ok(JSON.stringify(nav.map(t => t.trim())) === JSON.stringify(['Home', 'Play', 'Kaizen', 'Fuel', 'Vitals', 'Practice', 'Wins', 'System']), 'the bar has eight tabs, Home first → ' + nav.join(' '));
    ok(await page.locator('[data-nw-wakeup]').isVisible() && await page.locator('[data-nw-brief]').isVisible(), 'it opens with Wake up and the brief');
    ok(await bar.locator('button').evaluateAll(l => l.every(b => { const s = b.querySelector('span'); return s.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= 390; })), 'every tab name fits a 390-px phone');
    ok(await page.locator('[data-nw-quickbar] button').evaluateAll(l => l.length === 6 && l.every(b => b.getBoundingClientRect().right <= 390 && b.scrollWidth <= b.clientWidth + 1)), 'so do Joy, Went wrong, Predict, Dump, Feedback and Stuck');
    ok(await page.evaluate(() => { const p = document.querySelector('[data-nw-first]'); return p.scrollWidth <= p.clientWidth; }), 'nothing is wider than the screen');
    await btn(page, 'Play').click(); await wait(page);
    ok(await page.locator('[data-nw-brief]').isVisible() === false && await page.locator('[data-nw-wakeup]').isVisible() === false, 'the Play screen has no brief on top any more');
    await btn(page, 'Home').click(); await wait(page);
    await page.locator('[data-nw-pending-open]').click(); await wait(page);
    ok(await page.getByRole('heading', { name: 'Pending' }).isVisible(), 'Pending opens from Home');
    await btn(page, 'Home').click(); await wait(page);
    ok(await page.locator('[data-nw-brief]').isVisible(), 'and Home goes back');
    await finish(ctx, 'home');
    const none = await open({}, { brief: null, ledger: false });
    ok(/No brief yet\. It is written once an hour\./.test(await none.page.locator('[data-nw-first]').innerText()), 'before the first brief it says so');
    await finish(none, 'no brief');
  },
  async step() {
    console.log('\n[2. A line says what the step is]');
    const ctx = await open(), { page } = ctx, l = line(page, 'After the bike class');
    const t = await l.innerText();
    ok(/After the bike class\nSend Pat the list of parts\. I said I would\nFirst: Open the list in the notes and tap share, https:\/\/example\.com\/list/.test(t), 'the step and the first step come from this device\'s copy of the Ledger → ' + JSON.stringify(t));
    ok(await l.getByRole('link', { name: 'https://example.com/list' }).getAttribute('href') === 'https://example.com/list' && !/The link or number is in the Ledger/.test(t), 'with the link itself');
    const lamp = await line(page, 'Fix the lamp').innerText();
    ok(/Fix the lamp\nBuy a bulb for the hall lamp\nFirst: Read the size on the old bulb\nLatest: Dec 24, 9:10 AM: the shop has them again/.test(lamp), 'without a copy the brief\'s own words, and the latest news about it → ' + JSON.stringify(lamp));
    await btn(l, 'Comment').click(); await wait(page);
    const led = await l.locator('[data-nw-brief-ledger]').innerText();
    ok(/^Ledger row 5, due Thu, Dec 24, 10:00 AM/.test(led) && /Pat wants it before the shop opens/.test(led) && /Step 2, open: Order the parts Pat picks/.test(led), 'opening it shows the Ledger\'s comments and the other steps → ' + JSON.stringify(led));
    ok(await l.getByRole('link', { name: '+1 555 010 2345' }).getAttribute('href') === 'tel:+15550102345', 'a number can be called from there');
    ok((await talkDoc(page)).length === 0 && ctx.proxyCalls.length === 0, 'opening it saves and asks nothing');
    await finish(ctx, 'step');
  },
  async talk() {
    console.log('\n[3. He writes, Claude answers, and what he asks for is done]');
    const say = [], bodies = [];
    const ctx = await open({}, { proxy: claude(b => { bodies.push(b); return say.shift(); }) }), { page } = ctx, l = line(page, 'After the bike class');
    await btn(l, 'Comment').click();
    say.push({ answer: 'It is the list of parts from the class, and it goes to Pat. You told Pat you would send it.', changes: [{ do: 'reword', value: 'Send Pat the parts list from the bike class', asked: false }, { do: 'time', value: 'soon', asked: true }] });
    await btn(l, 'Comparison').click();
    await send(page, l, 'which list, and to whom?');
    let doc = await talkDoc(page);
    ok(doc.length === 2 && doc[0].who === 'me' && doc[0].item === R1 && doc[0].day === '2026-12-24' && doc[0].text === 'which list, and to whom?' && doc[0].happenedAt && doc[1].who === 'claude' && doc[1].to === doc[0].id, 'his words and the answer are saved on that line → ' + JSON.stringify(doc[0]));
    ok(doc[0].tags?.includes('Comparison') && !doc[1].tags, 'a comment tag stays on that comment');
    const labels = l.locator('[data-nw-brief-talk] [data-nw-comparison]');
    await labels.nth(1).click(); await wait(page, 650);
    ok((await talkDoc(page))[1].tags?.includes('Comparison') && bodies.length === 1, 'tagging a saved answer sends nothing');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 700);
    ok(!(await talkDoc(page))[1].tags?.length, 'Undo only removes that label');
    const seen = await l.locator('[data-nw-brief-talk]').innerText();
    ok(/You, Thu, Dec 24, 1:4\d PM/.test(seen) && /which list, and to whom\?/.test(seen) && /Claude, Thu, Dec 24, 1:4\d PM/.test(seen) && /it goes to Pat/.test(seen), 'both show there, with the time');
    const sent = bodies[0].messages[0].content, sys = bodies[0].system[0].text;
    ok(/The step: Send Pat the list of parts/.test(sent) && /row 6 \| 🚲 After the bike class \| Step 2 \| open/.test(sent) && /comments: Pat wants it before the shop opens/.test(sent) && /He writes:\n.*which list, and to whom\?$/.test(sent), 'Claude gets the line, all steps of the task and the Ledger\'s comments');
    ok(/Other open tasks with the same words:\nrow 7 \| Paint the bike shed/.test(sent) && /told Pat at the bike class that the parts list is in my notes/.test(sent) && !/from the summer/.test(sent), 'and lines of his last weeks with the same words');
    ok(!/can't talk about/.test(JSON.stringify(bodies)), 'a line with something he can\'t talk about is not among them');
    ok(/Never guess a person/.test(sys) && bodies[0].output_config.format.type === 'json_schema' && !bodies[0].tool_choice, 'with the rules, and no forced tool');
    ok((await answers(page)).length === 0 && doc[1].changes.length === 1, 'a time that is no time is left out, and an idea changes nothing by itself');
    const asks = (await cloud(page, 'practice_asks_2026_12_24')).entries;
    ok(asks.length === 1 && asks[0].kind === 'brief' && !asks[0].words && !asks[0].prompt && !asks[0].text && asks[0].usage.input_tokens === 10, 'the saved ask has only the cost, never the Ledger\'s text');
    ok(await btn(l, 'Comments (2)').count() === 1, 'the button counts them');
    // His yes to an idea.
    await btn(l.locator('[data-nw-talk-change]'), 'Do it').click(); await wait(page, 900);
    doc = await talkDoc(page);
    ok(!!doc[1].changes[0].go && /Change the step to: Send Pat the parts list from the bike class: waits for the next check/.test(await l.locator('[data-nw-talk-change]').innerText()), 'Do it marks the change for the next check');
    await btn(l.locator('[data-nw-talk-change]'), 'Undo').click(); await wait(page, 900);
    ok(!(await talkDoc(page))[1].changes[0].go && await btn(l.locator('[data-nw-talk-change]'), 'Do it').count() === 1, 'Undo takes it back');
    // What he says is done at once.
    say.push({ answer: 'Moved in the plan to Saturday morning.', changes: [{ do: 'time', value: '2026-12-26T10:30', asked: true }] });
    await send(page, l, 'make it saturday 10:30');
    const a = await answers(page);
    ok(a.length === 1 && a[0].item === R1 && a[0].answer === 'time' && a[0].value === '2026-12-26 10:30', 'what he asks for is a tap like any other → ' + JSON.stringify(a[0]));
    ok(bodies[1].messages.length === 3 && bodies[1].messages[0].role === 'user' && bodies[1].messages[1].role === 'assistant' && /which list/.test(bodies[1].messages[0].content) && /Change the step to/.test(bodies[1].messages[1].content), 'Claude gets the earlier messages in order');
    const waits = page.locator('[data-nw-brief-waits]');
    ok(await line(page, 'After the bike class').count() === 0 && /After the bike class: Sat, Dec 26, 10:30 AM\. Waits for the next check\./.test(await waits.innerText()), 'the line moves to what waits');
    await btn(waits, 'Comments (4)').click(); await wait(page);
    ok(/make it saturday 10:30/.test(await waits.innerText()) && /Move it to Sat, Dec 26, 10:30 AM: waits for the next check/.test(await waits.innerText()), 'and its comments are still there after that');
    await btn(waits.locator('[data-nw-talk-change]').last(), 'Undo').click(); await wait(page, 900);
    ok((await answers(page))[0].deleted === true && await line(page, 'After the bike class').count() === 1, 'Undo there takes the tap back');
    await finish(ctx, 'talk');
  },
  async after() {
    console.log('\n[4. After it is done, on what was marked done, and on a question that cannot be read]');
    const say = [];
    const ctx = await open({}, { proxy: claude(() => say.shift()) }), { page } = ctx;
    await btn(line(page, 'Fix the lamp'), 'Done').click(); await wait(page, 900);
    const waits = page.locator('[data-nw-brief-waits]');
    await btn(waits, 'Comment').click(); say.push({ answer: 'Noted: the bulb is in the drawer.', changes: [] });
    await send(page, waits, 'spare bulb is in the drawer');
    ok((await talkDoc(page)).filter(m => m.item === 'row:zz2').length === 2, 'a line can be written about after Done');
    // The consolidator carried it out: it is in "Marked done" now, and the same comments are on it.
    const id = (await answers(page))[0].id;
    await page.evaluate((id) => {
      const d = window.__fakeDocs.get('brief_answers'), v = JSON.parse(d.value), t = window.__fakeDocs.get('brief_today'), b = JSON.parse(t.value);
      v.entries.forEach(e => { e.applied = '2026-12-24T22:45:00.000Z'; e.result = 'marked done'; e.u = Date.now() + 1000; });
      b.at = '2026-12-24T22:45:30.000Z'; b.lines = b.lines.filter(l => l.id !== 'row:zz2'); b.marked = [{ id: `tap:${id}`, t: 'Fix the lamp', at: '2026-12-24 13:41', n: 1, q: 'Done, tapped in the brief' }].concat(b.marked);
      window.__fakeDocs.set('brief_answers', { ...d, value: JSON.stringify(v) }); window.__fakeDocs.set('brief_today', { ...t, value: JSON.stringify(b) });
      return window.nwbLoad();
    }, id); await wait(page, 500);
    await page.getByRole('button', { name: /Marked done since yesterday: 2/ }).click();
    const mark = page.locator('[data-nw-brief-mark]').filter({ hasText: 'Fix the lamp' });
    await btn(mark, 'Comments (2)').click(); await wait(page);
    ok(/spare bulb is in the drawer/.test(await mark.innerText()), 'once it is marked done, its comments are still with it');
    say.push({ answer: 'It is open again.', changes: [{ do: 'not_done', value: '', asked: true }] });
    await send(page, mark, 'wrong, it still flickers');
    const a = (await answers(page)).slice(-1)[0];
    ok(a.item === `tap:${id}` && a.answer === 'undo', 'and "wrong" takes the done mark back → ' + JSON.stringify(a));
    // An answer that is not what was asked for.
    await page.evaluate(() => { window.__bad = 1; });
    const strap = page.locator('[data-nw-brief-mark]').filter({ hasText: 'Mend the strap' });
    await btn(strap, 'Comment').click(); say.push(7);
    await send(page, strap, 'which strap?');
    ok(/Claude's answer could not be read\. Ask again\./.test(await strap.innerText()) && (await talkDoc(page)).filter(m => m.item === 'm1').length === 1, 'an answer that cannot be read says so, and his words are kept');
    say.push({ answer: 'The strap of the bag.', changes: [] });
    await btn(strap, 'Ask Claude').click(); await wait(page, 1500);
    ok(/The strap of the bag\./.test(await strap.innerText()), 'Ask Claude asks again without typing it again');
    await finish(ctx, 'after');
  },
  async completion() {
    const ctx = await open({}, { proxy: claude(() => ({ answer: 'OK', changes: [{ do: 'done', asked: true }] })) });
    const { page } = ctx, bike = line(page, 'After the bike class'), counts = line(page, 'Send the counts');
    await btn(bike, 'Comment').click(); await send(page, bike, 'ALL DONE');
    const m = (await talkDoc(page))[0];
    ok(m.text === 'ALL DONE' && m.group === ROWS.slice(0, 2).map(tagOf).sort().join(',') && !(await answers(page)).length, 'a group reply pins its open steps without a second tap');
    const change = async (l, text) => {
      await btn(l.locator('[data-nw-talk-msg="me"]'), 'Edit').click();
      await l.getByLabel('Edit your comment').fill(text);
      await btn(l.locator('[data-nw-talk-edit]'), 'Save').click(); await wait(page, 800);
    };
    const undo = async () => { await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 800); };
    await change(bike, 'Finished.');
    ok(!(await talkDoc(page))[0].group, 'changing a group to a step drops its old group');
    await change(bike, 'All finished');
    ok((await talkDoc(page))[0].group === m.group, 'changing back pins the group again');
    await undo();
    const back = (await talkDoc(page))[0];
    ok(back.text === 'Finished.' && !back.group && back.edits.length === 3, 'Undo restores the prior scope and keeps the old words');
    await btn(counts, 'Comment').click(); await send(page, counts, 'DONE, sent');
    const tap = (await answers(page))[0];
    ok(tap && tap.item === W1 && tap.answer === 'yes' && !/DONE, sent|Jo Example/.test(await everything(page)) && !(await talkDoc(page)).some(m => m.item === W1), 'work sends only an anonymous Done tap');
    await page.locator('[data-nw-savedbar]').getByRole('button', { name: 'Undo', exact: true }).click(); await wait(page, 800);
    ok((await answers(page)).every(e => e.deleted) && await page.evaluate(() => !nwDev.get('__nw_ledger_pending', []).length), 'Undo cancels the tap and the queued work comment together');
    await btn(counts, 'Comment').click(); await send(page, counts, 'Okay, done!');
    const waits = page.locator('[data-nw-brief-waits]');
    await btn(waits, 'Comments (1)').click();
    await change(waits, 'Everything is complete!');
    const active = async () => (await answers(page)).filter(e => !e.deleted);
    ok((await active()).length === 1 && (await active())[0].value === 'all:' + tagOf(WORK[0]), 'only one anonymous group tap survives a work scope edit');
    await undo();
    ok((await active()).length === 1 && !(await active())[0].value && !/Everything is complete|Okay, done|Jo Example/.test(await everything(page)), 'Undo replaces the pending group tap without uploading the work comment or its previous wording');
    await finish(ctx, 'completion');
  },
  async work() {
    console.log('\n[5. A work line: nothing of it in the database]');
    const HEAD = ['Done', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Deadline', 'Comments'];
    const sheet = { Ledger: [HEAD, ...Array.from({ length: 11 }, () => HEAD.map(() => '')), HEAD.map(h => (h === 'Done' ? false : WORK[0][h] || ''))], Rules: [['a rule']] };
    const fake = makeGoogle({ sheet });
    const ctx = await open({}, { token: true, google: fake.handler, device: { __nw_ledger_link: JSON.stringify(`https://docs.google.com/spreadsheets/d/${SHEET_ID}`) }, proxy: claude(() => ({ answer: 'The counts for Jo.', changes: [{ do: 'reword', value: 'Send the counts to Jo Example', asked: true }, { do: 'time', value: '2026-12-26', asked: true }] })) }), { page } = ctx;
    const l = line(page, 'Send the counts');
    await btn(l, 'Comment').click();
    await send(page, l, 'Jo Example wants them on Saturday'); await wait(page, 1200);
    const cell = (fake.sheets.Ledger[12] || [])[HEAD.indexOf('Comments')];
    ok(/^Dec 24, 1:4\d PM: Jo Example wants them on Saturday$/.test(String(cell)), 'his words go straight into the Ledger row\'s Comments → ' + JSON.stringify(cell));
    const all = await everything(page);
    ok(!/Jo Example|Send the counts|wants them on Saturday/.test(all), 'and nothing of it is in the database');
    ok(await page.evaluate(() => nwDev.get('__nw_brief_talk', []).length) === 2, 'the messages are on this device');
    const a = await answers(page);
    ok(a.length === 1 && a[0].answer === 'time' && a[0].value === '2026-12-26', 'a new time goes through; other words for a work step are left out → ' + JSON.stringify(a.map(e => [e.answer, e.value])));
    await finish(ctx, 'work');
    // Not signed in: the comment waits on this device for the Ledger.
    const off = await open({}, { proxy: claude(() => ({ answer: 'Noted.', changes: [] })) });
    const w = line(off.page, 'Send the counts'); await btn(w, 'Comment').click(); await send(off.page, w, 'Jo Example is away');
    ok(await off.page.evaluate(() => nwDev.get('__nw_ledger_pending', []).length) === 1 && /waits on this device for the Ledger/.test(await w.innerText()), 'without Google it waits on this device, and says so');
    await w.locator('[data-nw-brief-talk] [data-nw-comparison]').first().click(); await wait(off.page, 650);
    const bar = off.page.locator('[data-nw-savedbar]').first();
    ok(/on this device only/i.test(await bar.innerText()), 'a label on work is explicitly local');
    await btn(bar, 'Undo').click(); await wait(off.page, 600);
    ok(/on this device only/i.test(await bar.innerText()), 'Undo of the label is local too');
    ok(!/Jo Example is away/.test(await everything(off.page)), 'and still nothing of it is in the database');
    await finish(off, 'work, not signed in');
  },
  // Dec 25, 2026 (his ask: "have the comments go as i enter them"): signed in, a comment is in the Ledger the moment he sends it.
  async ledger() {
    console.log('\n[5b. A comment goes into the Ledger as he enters it]');
    const HEAD = ['Done', 'Bucket', 'Domain', 'Parent_Task', 'Step_Num', 'Step_Action', 'First_Physical_Step', 'Hands_On_Mins', 'Deadline', 'Comments'], C = HEAD.indexOf('Comments');
    const sheet = () => ({ Ledger: [HEAD, ...Array.from({ length: 3 }, () => HEAD.map(() => '')), ...ROWS.map(r => HEAD.map(h => (h === 'Done' ? false : r[h] || '')))], Rules: [['a rule']] });
    const link = { __nw_ledger_link: JSON.stringify(`https://docs.google.com/spreadsheets/d/${SHEET_ID}`) }, fake = makeGoogle({ sheet: sheet() });
    const cell = (f = fake) => String((f.sheets.Ledger[4] || [])[C] || ''), was = cell();
    const ctx = await open({}, { token: true, google: fake.handler, device: link, proxy: claude(() => ({ answer: 'Noted.', changes: [] })) }), { page } = ctx, l = line(page, 'After the bike class');
    await btn(l, 'Comment').click();
    await send(page, l, 'Pat wants it\nbefore six');
    const at = /\n?Dec 24, 1:4\d PM: Pat wants it \/ before six$/;
    ok(at.test(cell()) && cell().replace(at, '') === was, 'the comment is in the row at once, worded as the consolidator writes it, after what was there → ' + JSON.stringify(cell()));
    ok(/Saved, and in the Ledger/.test(await page.locator('[data-nw-savedbar]').innerText()), 'and the bar says so');
    let mine = (await talkDoc(page)).find(e => e.who === 'me');
    ok(mine.led === 'app' && !/next check/.test(await l.innerText()), 'the message says it is there, so the next check does not add it again');
    ok(JSON.stringify(await page.evaluate(() => nwDev.get('__nw_ledger_pending', []))) === '[]', 'nothing waits on this device');
    await btn(l.locator('[data-nw-talk-msg="me"]'), 'Edit').click();
    await l.locator('[data-nw-talk-edit] textarea').fill('Pat wants it before seven'); await btn(l.locator('[data-nw-talk-edit]'), 'Save').click(); await wait(page, 1500);
    ok(/Dec 24, 1:4\d PM: Pat wants it before seven$/.test(cell()) && !/before six/.test(cell()), 'an edit changes that line → ' + JSON.stringify(cell()));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1500);
    ok(/Pat wants it \/ before six$/.test(cell()) && !/before seven/.test(cell()), 'Undo puts the old words back in it');
    await send(page, l, 'and a second one');
    ok(/before six\nDec 24, 1:4\d PM: and a second one$/.test(cell()), 'the next comment goes under it');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 1500);
    ok(!/second one/.test(cell()) && /before six$/.test(cell()), 'taken back at once, and only that one');
    const gone = (await talkDoc(page)).find(e => e.text === 'and a second one');
    ok(gone.deleted === true && gone.led === 'app', 'the consolidator sees what became of it');
    await finish(ctx, 'ledger');
    // Not signed in: it goes with the next check, once, and the screen says so. Nothing is queued on the device (the consolidator writes it).
    const quietly = makeGoogle({ sheet: sheet() }), off = await open({}, { google: quietly.handler, device: link, proxy: claude(() => ({ answer: 'Noted.', changes: [] })) });
    const o = line(off.page, 'After the bike class'); await btn(o, 'Comment').click(); await send(off.page, o, 'Pat is away');
    ok(!/Pat is away/.test(cell(quietly)) && /goes into the Ledger with the next check\. With Google signed in here it goes at once/.test(await o.innerText()), 'not signed in: it says that it goes with the next check');
    mine = (await talkDoc(off.page)).find(e => e.who === 'me');
    ok(mine.text === 'Pat is away' && !mine.led && await off.page.evaluate(() => nwDev.get('__nw_ledger_pending', []).length) === 0, 'saved, left to the consolidator, and queued nowhere else');
    await finish(off, 'ledger, not signed in');
    // Google refuses: the same.
    const bad = makeGoogle({ sheet: sheet() }); bad.apiDisabled = 'sheets';
    const no = await open({}, { token: true, google: bad.handler, device: link, proxy: claude(() => ({ answer: 'Noted.', changes: [] })) });
    const b = line(no.page, 'After the bike class'); await btn(b, 'Comment').click(); await send(no.page, b, 'Pat is back');
    ok((await talkDoc(no.page)).some(e => e.text === 'Pat is back' && !e.led) && /next check/.test(await b.innerText()), 'when Google refuses, it goes with the next check too');
    await no.browser.close();
  },
  async kinds() {
    console.log('\n[Lines that are no task: Claude knows what they are, and what he wrote next to them]');
    const say = [], bodies = [], lines = [
      { k: 'Not read yet', id: 'rec:a1', t: "your recording of Tue, Dec 22, 9:10 AM, about 3 minutes. I can't tell which voice is yours. Who spoke first?", taps: ['I did', 'somebody else', 'skip it'] },
      { k: 'Not read yet', id: 'rec:b2', t: "your recording of Tue, Dec 22, 9:30 AM, about 2 minutes. I can't tell which voice is yours. Who spoke first?", taps: ['I did', 'somebody else', 'skip it'] },
      { k: 'Read', id: 'provider:2026-12-25:x1', when: 'Fri, Dec 25, 4:00 PM', t: 'your update for Dr. Example, written Dec 24, 9:05 AM', url: 'https://docs.google.com/document/d/example/edit', taps: ['again'] },
      { k: 'Do', id: W1, row: 13, when: '3:00 PM', t: 'a work task (Ledger row 13)', work: 1 }];
    const ctx = await open({}, { brief: BRIEF({ lines }), proxy: claude(b => { bodies.push(b); return say.shift(); }) }), { page } = ctx;
    const a = line(page, 'Dec 22, 9:10 AM'), b = line(page, 'Dec 22, 9:30 AM'), c = line(page, 'Dr. Example'), text = (x) => x.messages[x.messages.length - 1].content;
    await btn(a, 'Comment').click(); say.push({ answer: 'Noted: that was the radio.', changes: [] }); await send(page, a, 'that was the radio in the workshop');
    await btn(b, 'Comment').click(); say.push({ answer: 'Noted: the radio too.', changes: [] }); await send(page, b, 'same as the other one');
    await btn(c, 'Comment').click(); say.push({ answer: 'Yes, by itself.', changes: [] }); await send(page, c, 'does this one update itself?');
    ok(/What this kind of line is: A recording that is not read yet/.test(text(bodies[0])) && !/he wrote on it/.test(text(bodies[0])), 'a recording: what the line is and what each tap does');
    ok(/The other lines of this brief[^\n]*\n- Not read yet · your recording of Tue, Dec 22, 9:10 AM[^\n]*\(he wrote on it: "that was the radio in the workshop"\)/.test(text(bodies[1])), '"same as the other one": the other line and his words on it are there → ' + text(bodies[1]).slice(0, 900));
    ok(/What this kind of line is: The inbox script writes this Doc by itself: every day after 5 PM/.test(text(bodies[2])), 'the update for a session: when it is written again');
    ok(!/work task|Jo Example|Send the counts/.test(bodies.map(text).join('\n')), 'a work line is not among them');
    ok(/NWP_HOUR = 17\b/.test(code('tools/inbox/Provider.gs')) && /soon < 6 \* 3600000/.test(code('tools/inbox/Provider.gs')), 'and it says what the script does (5 PM, 6 hours before)');
    await finish(ctx, 'kinds');
  },
  async quiet() {
    console.log('\n[6. Private words]');
    const lists = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to)).trim();
    ok(lists(code('index.html'), 'var NWI_CANT = ', '/* NW-CANT-WORDS END */') === lists(code('tools/inbox/Code.gs'), 'var NWI_CANT = ', "// '' | 'about' (it is mentioned"), 'the list for "I can\'t say" is the same as in tools/inbox/Code.gs');
    const ctx = await open({}, { proxy: claude(() => ({ answer: 'no', changes: [] })) }), { page } = ctx, l = line(page, 'Fix the lamp');
    await btn(l, 'Comment').click();
    await send(page, l, "there's something about this i can't talk about");
    const doc = await talkDoc(page);
    const here = () => page.evaluate(() => nwDev.get('__nw_brief_talk', []));
    ok(doc.length === 0 && (await here())[0].quiet === true && ctx.proxyCalls.length === 0 && !/can't talk about/.test(await everything(page)), 'something he can\'t talk about stays on this device, as the app says, and Claude is not asked');
    ok(await btn(l, 'Ask Claude').count() === 0 && /Saved\. It stays here/.test(await page.locator('[data-nw-savedbar]').innerText()), 'with no question about it');
    await l.locator('textarea').last().pressSequentially('some days I want to die'); // invented, to see that the card comes
    await l.locator('[data-nw-talk-send]').click(); await wait(page, 900);
    ok(await page.locator('[data-nw-care]').isVisible() && (await talkDoc(page)).length === 0 && (await here()).length === 1 && ctx.proxyCalls.length === 0, 'words that call for the card are not saved and not sent: the card comes');
    ok(!/want to die/.test(await everything(page)), 'and they are nowhere in the database, not even as a draft');
    await finish(ctx, 'quiet');
    // Dec 26, 2026, the other side: an ordinary comment on the same line is saved and answered as always, and the quiet one is not told to Claude then either.
    const c2 = await open({ 'dump:captures:2026_12': JSON.stringify({ month: '2026_12', entries: [
      { id: 'c1', at: new Date(Date.parse(NOW) - 3600000).toISOString(), tag: 'private:', text: 'violet lantern bulb COBALT' }, { id: 'c2', at: new Date(Date.parse(NOW) - 3600000).toISOString(), tag: 'note:', words: 'ai', text: 'violet lantern bulb TEAL' }, { id: 'c3', at: new Date(Date.parse(NOW) - 3600000).toISOString(), tag: 'note:', text: 'the lamp needs a violet lantern bulb OCHRE' }] }) },
      { proxy: claude(() => ({ answer: 'A small one.', changes: [] })) }), p2 = c2.page, l2 = line(p2, 'Fix the lamp');
    await btn(l2, 'Comment').click(); await send(p2, l2, "there's something about this i can't talk about"); await send(p2, l2, 'which violet lantern bulb does the lamp need?');
    const told = JSON.stringify(c2.proxyCalls); ok(c2.proxyCalls.length === 1 && (await talkDoc(p2)).length === 2 && !/can't talk about/.test(told), 'an ordinary comment after it is saved and answered, without the quiet one');
    ok(/OCHRE/.test(told) && !/COBALT|TEAL/.test(told), 'his own line about it goes along; a private one and one an AI wrote do not');
    const r = await p2.evaluate(async () => {
      const at = new Date().toISOString(), base = { id: 'bt_x1', at, day: at.slice(0, 10), item: 'row:x', who: 'me', text: 'the green words', u: Date.now() };
      await nwbTalkPut(base, false); await nwbTalkPut({ ...base, text: 'private: the green words', quiet: true, u: Date.now() + 1 }, false);
      for (let i = 0; i < 301; i++) await nwbTalkPut({ id: 'm' + i, who: 'me', at, item: 'row:y', text: 'entry ' + i }, true);
      nwLedgerQueue({ kind: 'comment', key: 'k', row: 3, line: 'old words', mid: 'm_a' }); nwLedgerQueue({ kind: 'comment', key: 'k', row: 3, line: 'other words', mid: 'm_b' }); nwLedgerRequeue('m_a', 'new words'); const one = nwPending().map(x => x.op.line).sort().join(); nwLedgerRequeue('m_a', '');
      const list = nwDev.get('__nw_brief_talk', []); return { mine: list.filter(e => /^m\d/.test(e.id)).length, moved: list.some(e => e.id === 'bt_x1'), one, two: nwPending().map(x => x.op.line).join() };
    });
    const old = (await talkDoc(p2)).find(e => e.id === 'bt_x1'); ok(r.moved && old.moved === true && old.deleted === true && !/green words/.test(JSON.stringify(old)), 'an edit that makes it private takes the words out of the database; they stay on this device');
    ok(r.mine === 301, 'his own old words on this device are never dropped to make room'); ok(r.one === 'new words,other words' && r.two === 'other words', 'a comment that waits for the Ledger goes there as it is after an edit, and not at all after an undo');
    await finish(c2, 'quiet, the other side');
  },
  async offline() {
    console.log('\n[7. No internet]');
    const ctx = await open({}, { proxy: claude(() => ({ answer: 'The hall lamp.', changes: [] })) }), { page } = ctx, l = line(page, 'Fix the lamp');
    await page.evaluate(() => { window.__fakeFail = () => 'reject'; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); window.dispatchEvent(new Event('offline')); });
    await btn(l, 'Comment').click(); await send(page, l, 'which lamp is it?');
    ok(/which lamp is it\?/.test(await l.innerText()) && /Claude answers when this device is online/.test(await l.innerText()) && ctx.proxyCalls.length === 0, 'the comment is kept, and it says when the answer comes');
    await page.evaluate(() => { window.__fakeFail = null; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => { const d = window.__fakeDocs.get('brief_talk_2026_12'); return !!d && /which lamp/.test(d.value); }, null, { timeout: 60000 });
    await btn(l, 'Ask Claude').click(); await wait(page, 1500);
    ok(/The hall lamp\./.test(await l.innerText()) && (await talkDoc(page)).length === 2, 'back online one tap gets the answer');
    await ctx.browser.close();
  },
  async days() {
    console.log('\n[8. Earlier days]');
    const day = (d, o) => ({ id: d, day: d, at: `${d}T22:20:00.000Z`, tz: 'America/Anchorage', u: 1, lines: [], marked: [], maybe: [], ...o });
    const cloudDays = { month: '2026_12', entries: [
      day('2026-12-22', { lines: [{ k: 'Do', id: 'row:qq1', t: 'Water the plants', first: 'Fill the can' }, { k: 'Read', id: R1, t: '🚲 After the bike class' }], marked: [{ id: 'm5', t: 'Clean the shed', at: '2026-12-22 18:00', n: 4, q: 'cleaned the shed' }] }),
      day('2026-12-23', { lines: [{ k: 'Do', id: 'row:qq2', t: 'Call the shop' }, { k: 'You took this out', id: 'gone:qq3', t: '“buy string” isn\'t in your note of Tue, Dec 22 any more. Take the task off your list too?', taps: ['take it off', 'keep it'] }, { k: 'You took this out', id: 'gone:qq4', t: '“juggled” isn\'t in your note of Tue, Dec 22 any more. Take that win off too?', taps: ['take it off', 'keep it'] }] })] };
    const applied = { entries: [{ id: 'ba_1', at: '2026-12-22T20:00:00.000Z', item: 'row:qq1', answer: 'yes', u: 1, applied: '2026-12-22T20:21:00.000Z', result: 'marked done' }, { id: 'ba_2', at: '2026-12-23T20:00:00.000Z', item: 'gone:qq3', answer: 'take it off', u: 1, applied: '2026-12-23T20:21:00.000Z', result: 'taken off' }] };
    const ctx = await open({ 'brief:days:2026_12': JSON.stringify(cloudDays), 'brief:answers': JSON.stringify(applied) }, { proxy: claude(() => ({ answer: 'The hardware shop.', changes: [] })) }), { page } = ctx, box = page.locator('[data-nw-brief]');
    await page.locator('[data-nw-brief-days]').click(); await wait(page, 900);
    const d = page.locator('[data-nw-brief-day]');
    ok(await d.getAttribute('data-nw-brief-day') === '2026-12-23' && /Call the shop/.test(await d.innerText()), 'it opens on the day before');
    ok(JSON.stringify(await d.locator('button[aria-pressed]').allInnerTexts()) === JSON.stringify(['All of today', 'Wed, Dec 23', 'Tue, Dec 22']), 'a button for each day, the newest first');
    const off = d.locator('[data-nw-brief-line]').filter({ hasText: 'buy string' }), juggled = d.locator('[data-nw-brief-line]').filter({ hasText: 'juggled' });
    ok(/Taken off\./.test(await off.innerText()) && await btn(off, 'Take it off').count() === 0 && await btn(juggled, 'Take it off').count() === 1 && await btn(juggled, 'Keep it').count() === 1, 'Dec 25: something he took out of his words: what he chose, or its two buttons');
    await btn(d, 'Tue, Dec 22').click(); await wait(page);
    const plants = line(page, 'Water the plants'), bike = line(page, 'After the bike class');
    ok(/Marked done\./.test(await plants.innerText()) && await btn(plants, 'Done').count() === 0 && await btn(plants, 'Comment').count() === 1, 'a line says what came of it, and can still be written about');
    ok(/Still open, due Thu, Dec 24, 10:00 AM\./.test(await bike.innerText()) && await btn(bike, 'Done').count() === 1 && await btn(bike, 'New time').count() === 1 && await btn(bike, 'Drop it').count() === 1, 'an open one has the same buttons as today');
    ok(/Clean the shed \(4 steps\)/.test(await page.locator('[data-nw-brief-day-marked]').innerText()) && await btn(page.locator('[data-nw-brief-day-marked]'), 'Undo').count() === 1, 'what was marked done that day has Undo');
    await btn(bike, 'Done').click(); await wait(page, 900);
    ok((await answers(page)).some(e => e.item === R1 && e.answer === 'yes') && /Done\. Waits for the next check\./.test(await bike.innerText()) && await btn(bike, 'Undo').count() === 1, 'Done there is a tap like today\'s');
    await btn(bike, 'Undo').click(); await wait(page, 900);
    ok((await answers(page)).find(e => e.item === R1).deleted === true && await btn(bike, 'Done').count() === 1, 'and can be taken back');
    await btn(d, 'Wed, Dec 23').click(); await wait(page);
    const shop = line(page, 'Call the shop'); await btn(shop, 'Comment').click(); await send(page, shop, 'which shop?');
    const m = await talkDoc(page);
    ok(m.length === 2 && m[0].day === '2026-12-23' && /the brief of Wed, Dec 23/.test(ctx.proxyCalls[0].messages[0].content), 'a comment on an earlier day says which day it was');
    // Today: everything the brief had, also what left it since.
    await page.evaluate(() => { const t = window.__fakeDocs.get('brief_today'), b = JSON.parse(t.value); b.at = '2026-12-24T22:50:00.000Z'; b.lines = b.lines.filter(l => l.id !== 'row:zz2'); window.__fakeDocs.set('brief_today', { ...t, value: JSON.stringify(b) }); return window.nwbLoad(); });
    await btn(d, 'All of today').click(); await wait(page, 500);
    ok(await line(page, 'Fix the lamp').count() === 1 && await line(page, 'After the bike class').count() === 1, 'All of today has also what left the brief today');
    await page.locator('[data-nw-brief-days]').click(); await wait(page);
    ok(await line(page, 'Fix the lamp').count() === 0 && await box.locator('[data-nw-brief-day]').count() === 0, 'closing it goes back to the brief of now');
    ok(await page.evaluate(() => { const p = document.querySelector('[data-nw-first]'); return p.scrollWidth <= p.clientWidth; }), 'nothing is wider than the screen');
    await finish(ctx, 'days');
  },
  async wording() {
    const ordinary = { k: 'Read', t: 'A music book will arrive', id: 'news:music', up: 'It is at the library', helped: 'Read the index' };
    const ctx = await open({}, { brief: BRIEF({ lines: [...LINES, ordinary] }), proxy: claude(() => ({ answer: 'Look for an orange cover.', changes: [] })) });
    const { page } = ctx, each = page.locator('[data-nw-brief-line]').filter({ hasText: 'Read the index' });
    await each.locator('[data-nw-brief-edit]').click();
    await each.getByLabel('Edit wording').fill('The piano book is here');
    await each.getByLabel('Edit latest').fill('Collected at noon');
    await btn(each.locator('[data-nw-brief-editor]'), 'Save').click(); await wait(page, 1100);
    ok(await line(page, 'The piano book is here').count() === 1 && /Collected at noon/.test(await each.innerText()), 'A generated title and its latest update can be corrected together');
    const entries = (await cloud(page, 'brief_edits_2026_12'))?.entries || [];
    ok(entries.length === 1 && entries[0].item === ordinary.id && entries[0].day === '2026-12-24' && entries[0].fields.t === 'The piano book is here', 'a separate edit keeps the item, day and original text intact');
    await page.evaluate(() => { NWB.brief = { ...NWB.brief, lines: NWB.brief.lines.map(x => x.id === 'news:music' ? { ...x, t: 'Automatic update', tip: 'A new tip' } : x) }; nwbEmit(); });
    await wait(page);
    ok(/The piano book is here/.test(await each.innerText()) && /A new tip/.test(await each.innerText()), 'a refresh keeps corrected fields and can update other details');
    await btn(each, 'Undo edit').click(); await wait(page, 850);
    ok(/Automatic update/.test(await each.innerText()) && !/Collected at noon/.test(await each.innerText()), 'Undo restores the latest uncorrected line');
    const work = line(page, 'Send the counts');
    await work.locator('[data-nw-brief-edit]').click();
    await work.getByLabel('Edit wording').fill('Send the totals at the office TESTWORK');
    await btn(work.locator('[data-nw-brief-editor]'), 'Save').click(); await wait(page, 900);
    ok(await line(page, 'TESTWORK').count() === 1 && !/TESTWORK/.test(await everything(page)), 'work wording stays on the device');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 600);
    ok(await line(page, 'Send the counts').count() === 1, 'Undo puts back the work line');
    const l = line(page, 'Fix the lamp');
    await btn(l, 'Comment').click(); await send(page, l, 'Which cover?');
    const ai = l.locator('[data-nw-talk-msg="claude"]');
    await btn(ai, 'Edit').click();
    await l.getByLabel('Edit answer').fill('Look for a green cover.');
    await btn(l.locator('[data-nw-talk-edit]'), 'Save').click(); await wait(page, 1000);
    const saved = (await talkDoc(page)).find(e => e.who === 'claude');
    ok(saved?.text === 'Look for a green cover.' && saved.edits[0].text === 'Look for an orange cover.' && /edited by you/i.test(await ai.innerText()), 'a correction keeps the answer, author and previous wording');
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 900);
    ok(/orange cover/.test(await ai.innerText()) && !(await answers(page)).length, 'undoing an AI edit restores the answer without approving a change');
    await finish(ctx, 'correcting the brief');
  },

  async edit() {
    console.log('\n[9. A comment can be changed and deleted]');
    const ctx = await open({}, { proxy: claude(() => ({ answer: 'Noted.', changes: [] })) }), { page } = ctx, l = line(page, 'Fix the lamp');
    await btn(l, 'Comment').click(); await l.locator('textarea').last().fill('a bulb with a wide'); await wait(page, 1500);
    ok(await page.evaluate(() => /a bulb with a wide/.test(JSON.stringify(window.storage.dev.keys().map(k => window.storage.dev.getItem(k))))) && !/a bulb with a wide/.test(await everything(page)), 'what he is typing is kept as a draft on this device');
    await page.reload(); await wait(page, 2500); await btn(l, 'Comment').click(); await wait(page, 600);
    ok(await l.locator('textarea').last().inputValue() === 'a bulb with a wide', 'and is there after a reload');
    await send(page, l, 'a bulb with a wide base');
    await btn(l.locator('[data-nw-talk-msg="me"]'), 'Edit').click();
    await l.getByLabel('Edit your comment').fill('a bulb with a narrow base'); await l.getByLabel('Date and time').fill('2026-12-24T11:00');
    await btn(l.locator('[data-nw-talk-edit]'), 'Save').click(); await wait(page, 900);
    let me = (await talkDoc(page)).find(m => m.who === 'me');
    ok(me.text === 'a bulb with a narrow base' && me.happenedAt === '2026-12-24T20:00:00.000Z' && me.edits.length === 1 && me.edits[0].text === 'a bulb with a wide base', 'the text and the time can be changed, and the old text is kept → ' + JSON.stringify(me.edits));
    await btn(l.locator('[data-nw-talk-msg="me"]'), 'Edit').click(); await btn(l.locator('[data-nw-talk-edit]'), 'Delete').click(); await btn(l.locator('[data-nw-talk-edit]'), 'Tap again to delete').click(); await wait(page, 1200);
    me = (await talkDoc(page)).find(m => m.who === 'me');
    ok(me.deleted === true && me.text === 'a bulb with a narrow base' && await l.locator('[data-nw-talk-msg="me"]').count() === 0, 'a deleted one is off the screen and keeps its words');
    await finish(ctx, 'edit');
  },
};
(async () => {
  const pick = process.argv.slice(2).filter(a => a !== 'all');
  for (const [name, fn] of Object.entries(parts)) if (!pick.length || pick.includes(name)) await fn();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
