// Dec 24, 2026 build (app): the brief on the first screen (taps saved as answers, undo, run on demand, offline) and the card with people to
// call, which comes by itself and never shows or stores his words.
// Run: NODE_PATH=$(npm root -g) node scripts/dec24-app-test.js [brief|taps|names|run|offline|care|typed]
// The fake Firestore from p1-check.js; no Google request leaves the page. Invented entries only.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.replace(/[:/\\.#$\[\]]/g, '_'), { key: k, value: v }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const NOW = '2026-12-24T13:40:00', AT = '2026-12-24T22:20:00.000Z'; // 1:40 PM and 1:20 PM in Anchorage
const code = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const LINES = [
  { k: 'Do', id: 'row:aa1', row: 5, when: '3:00 PM', t: 'Return the drill', first: 'Put the drill by the door', mins: '5 mins' },
  { k: 'Answer', id: 'it_rule', t: 'New rule for your AIs? "Keep the lists short"', tip: 'yes', taps: ['yes', 'no'], more: 'Your words: “from now on keep the lists short, nobody reads a long one”' },
  { k: 'Ready to send', id: 'drafts:x1', t: '1 draft in Gmail: "The ladder"', url: 'https://mail.google.com/mail/u/0/#drafts' },
  { k: 'Read', id: 'row:bb2', row: 9, when: 'today', t: 'The club letter: Read the club letter', see: 1 },
  { k: 'Do', id: 'row:cc3', row: 12, when: 'was for Mon, Dec 21', t: 'Fix the bike', first: 'Pump the tyres', old: 3 },
  { k: 'New rule', id: 'it_new', t: 'added to your rules: "Dec 24, 2026: call the shed the studio"', taps: ['undo'] },
  { k: 'Probably done?', id: 'maybe', t: 'Pay the electricity bill', n: 1 },
  { k: 'Marked done since yesterday', id: 'marked', t: '2', n: 2 },
];
const BRIEF = (o = {}) => ({ day: '2026-12-24', tz: 'America/Anchorage', at: AT, u: 1, device: 'NW Consolidator', lines: LINES,
  marked: [{ id: 'm1', t: 'Mend the strap', at: '2026-12-24 12:05', n: 1, q: 'mended the strap', never: 1 }, { id: 'm2', t: 'Clean the shed', at: '2026-12-23 18:00', n: 4, q: 'cleaned the shed' }],
  maybe: [{ id: 'y1', t: 'Pay the electricity bill', q: 'the electricity thing is probably sorted' }], ...o });
async function open(brief, more = {}, opts = {}) {
  const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), ...(brief ? { 'brief:today': JSON.stringify(brief) } : {}), ...more }), ...opts });
  await wait(ctx.page, 2500);
  return ctx;
}
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const answers = async (page) => ((await cloud(page, 'brief_answers')) || { entries: [] }).entries;
const line = (page, text) => page.locator('[data-nw-brief-line]').filter({ hasText: text });

const parts = {
  async dayPlan() {
    console.log('\n[Private schedule in Home]');
    const id = 'fixture-sheet-private-calendar', ledger = 'fixture-sheet-test-ledger', log = [['Change','Block','Action','After','Time']];
    const days = [['Day','Time','Action','Ledger tag','ID','Link','Kind'],
      ['2026-12-24','09:15','Check the little greenhouse','','mint'],
      ['2026-12-24','10:00','Fill the pot','','pot'],
      ['2026-12-25','08:00','Next day only','','soon']];
    const rows = [['Done','Parent_Task','Step_Num','Step_Action','Comments'],
      ['FALSE','Schedule','Step 1','Old pointer','NW daily source: https://docs.google.com/spreadsheets/d/'+id+'/edit']];
    let shared = false;
    const google = async (route,url) => {
      const req = route.request(), send = async data => {
        await route.fulfill({status:200,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'},json:data});
        return true;
      };
      if (req.method()==='OPTIONS') return send({});
      if (url.includes('/files/'+id+'?')) return send({id,ownedByMe:true,shared});
      if (url.includes('/'+ledger+'/values:batchGet')) return send({valueRanges:[{values:rows},{values:[]}]});
      if (url.includes('/'+id+'/values:batchGet')) return send({valueRanges:[{values:days},{values:log}]});
      if (url.includes('/'+id+'/values/DayLog!A:E:append')) {
        log.push(...req.postDataJSON().values);
        return send({});
      }
      return false;
    };
    const ctx = await open(BRIEF({lines:[]}), {}, {now:'2026-12-24T06:35:00.000Z',token:true,google,device:{__nw_ledger_link:JSON.stringify('https://docs.google.com/spreadsheets/d/'+ledger+'/edit')}});
    const {page} = ctx, panel = page.locator('[data-nw-brief] [data-nw-plan]'), list = panel.locator('[data-schedule-item=open]');
    try { await list.first().waitFor({timeout:12000}); }
    catch (err) {
      console.log('Schedule setup:', await page.locator('[data-nw-brief]').allInnerTexts(), ctx.errors);
      throw err;
    }
    ok(await list.count()===2 && (await list.first().innerText()).includes('little greenhouse'), 'plan day uses its own time zone and clock order');
    await btn(list.first(),'Done').click();
    await list.nth(1).waitFor({state:'detached',timeout:10000});
    await panel.getByText(/awaiting Drive/).waitFor({state:'hidden',timeout:10000});
    ok(await list.count()===1 && log.length===2 && log[1][2]==='done','a private tap advances the day and syncs once');
    await panel.getByRole('button',{name:/Done & skipped/}).click();
    await btn(panel,'Undo').click();
    await list.nth(1).waitFor({timeout:10000});
    await panel.getByText(/awaiting Drive/).waitFor({state:'hidden',timeout:10000});
    ok(await list.count()===2 && log.length===3 && log[2][2]==='open','Undo restores only that block');
    const logic = await page.evaluate(() => {
      const d = new Date('2026-12-24T12:00:00Z'), row = {Parent_Task:'Project',Step_Num:'Step 2',Step_Action:'Pick one',row:8,Done:'TRUE'};
      const plan = {rows:[{day:'2026-12-24',time:'09:00',label:'Pick one',id:'one',tag:nwdTag(row)}],log:[]};
      const make = rows => nwdBuild(plan,{rows},new Map(),d,[]).items[0];
      const history = nwdJournal([['a','a1','done','-'],['b','a1','open','a'],['a','a1','done','-'],['c','a1','done','a']]);
      return [make([row]).done,!make([{...row,Done:'FALSE'}]).done,make([row,row]).blocked,make([{...row,Step_Action:'Another step'}]).blocked,
        history.latest.get('a1').id==='b', nwdDay(new Date('2026-12-24T18:30:00Z'),'Asia/Kolkata')==='2026-12-25'];
    });
    ok(logic.every(Boolean),'Ledger completion, reopening, ambiguous and edited rows, retry, stale update and midnight');
    await page.evaluate(() => Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
    await btn(list.first(),'Skip today').click(); await wait(page,250);
    ok(log.length===3 && await list.count()===1 && (await panel.innerText()).includes('awaiting Drive'),'offline skip is visible and queued locally');
    await page.evaluate(() => Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true}));
    await btn(panel,'Refresh').click(); await panel.getByText(/awaiting Drive/).waitFor({state:'hidden',timeout:10000});
    ok(log.length===4 && log[3][2]==='skip','reconnect sends the queued change');
    const db = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    ok(!db.includes('little greenhouse') && !db.includes('fixture-sheet-private-calendar'),'no private plan in synced app storage');
    shared=true;
    await btn(panel,'Refresh').click(); await panel.getByText(/owner account/).waitFor({timeout:10000});
    ok(await list.count()===0 && (await panel.innerText()).includes('owner account'),'fail closed if the plan stops being private');
    await finish(ctx,'dayPlan');
  },
  // Dec 30, 2026: the brief stood still for hours, and the screen did not say what in it was still true.
  async behind() {
    console.log('\n[The brief is behind]');
    const ledger = 'fixture-sheet-test-ledger', tap = [], head = ['Done','Bucket','Parent_Task','Step_Num','Step_Action','Deadline','Completed_At','Comments'];
    const rows = [head, ['FALSE','THIS WEEK','Return the drill','Step 1','Put the drill in the car','2026-12-24 17:30','',''], ['TRUE','THIS WEEK','Fix the bike','Step 1','Pump the tyres','2026-12-24','2026-12-24 12:00','']];
    const google = async (route, url) => {
      const req = route.request(), send = async data => { await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS' }, json: data }); return true; };
      if (req.method() === 'OPTIONS') return send({});
      if (url.includes('/' + ledger + '/values:batchGet')) return send({ valueRanges: [{ values: rows }, { values: [] }] });
      if (url.includes('/' + ledger + '/')) { if (req.method() !== 'GET') tap.push(url); return send({ values: rows }); }
      if (url.includes('/calendarList')) return send({ items: [{ id: 'me', summary: 'Me', selected: true }] });
      if (url.includes('/calendars/me/events')) return send({ items: [{ id: 'e1', status: 'confirmed', summary: 'Dinner with Sam Example', start: { dateTime: '2026-12-25T03:00:00Z' }, end: { dateTime: '2026-12-25T04:00:00Z' } }] });
      return false;
    };
    const device = { __nw_ledger_link: JSON.stringify('https://docs.google.com/spreadsheets/d/' + ledger + '/edit'), __nw_cal_token: JSON.stringify({ token: 'fixture', expiresAt: Date.parse('2026-12-31T00:00:00Z') }) };
    const old = BRIEF({ at: '2026-12-24T17:40:00.000Z' }); // 8:40 AM there, five hours ago
    let ctx = await open(old, {}, { token: true, google, device }), { page } = ctx;
    const panel = page.locator('[data-nw-brief] [data-nw-plan]'), late = page.locator('[data-nw-brief-late]');
    await panel.getByText('Put the drill in the car').waitFor({ timeout: 12000 }); await panel.getByText('Dinner with Sam Example').waitFor({ timeout: 12000 });
    ok(/The last check was 5 hours ago\. Today’s schedule is newer: Ledger read 1:4\d PM, calendar read 1:4\d PM\./.test(await late.innerText()), 'it says how old the brief is and when the Ledger and the calendar were read');
    const said = await panel.innerText();
    ok(/Today, from your Ledger and calendar/.test(said) && !/Pump the tyres/.test(said) && !/Skip today|Edit schedule/.test(said), 'today comes from this device: open steps and the calendar, without a private plan');
    ok(await btn(panel, 'Done').count() === 1, 'a step has Done; a calendar entry has nowhere to keep one');
    const db = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    ok(!/Sam Example|Put the drill in the car/.test(db) && (await cloud(page, 'brief_today')).at === old.at, 'nothing of it is saved, and the brief itself is not written by the app');
    await finish(ctx, 'behind');
    // On time: nothing is said, and no second list.
    ctx = await open(BRIEF(), {}, { token: true, google, device }); page = ctx.page; await wait(page, 1500);
    ok(await page.locator('[data-nw-brief-late]').count() === 0 && !/from your Ledger and calendar/.test(await page.locator('[data-nw-brief]').innerText()), 'a brief that is on time looks as before');
    await finish(ctx, 'on time');
    // A short brief says what is new in it and what is not.
    ctx = await open(BRIEF({ partial: { full: '2026-12-24T17:40:00.000Z', why: 'budget', read: { ledger: AT, calendar: AT } } })); page = ctx.page;
    ok((await page.locator('[data-nw-brief-late]').innerText()) === 'Short update at 1:20 PM, from your Ledger and calendar. Everything else is from the last full check, 8:40 AM.', 'a short brief says what it read and when the last full one was');
    ok(await line(page, 'Return the drill').count() === 1 && await line(page, 'The ladder').count() === 1, 'its lines are there as always');
    await finish(ctx, 'short brief');
    ctx = await open(BRIEF({ partial: { full: '2026-12-23T17:40:00.000Z', why: 'late', read: { ledger: AT } } })); page = ctx.page;
    ok(/from your Ledger\. The calendar could not be read\. Everything else is from the last full check, Wed, Dec 23, 8:40 AM\./.test(await page.locator('[data-nw-brief-late]').innerText()), 'no calendar is said, and an older day has its date');
    await finish(ctx, 'short brief without the calendar');
  },
  async brief() {
    console.log('\n[1. The brief on the first screen]');
    const ctx = await open(BRIEF()), { page } = ctx, box = page.locator('[data-nw-brief]');
    ok(await box.isVisible() && /Thu, Dec 24, as of 1:20 PM/.test(await box.innerText()), 'it is on the first screen, with the day and the time it was made');
    const all = await page.locator('[data-nw-brief-line]').allInnerTexts();
    ok(all.length === 6 && /^Do · 3:00 PM · 5 mins\nReturn the drill\nFirst: Put the drill by the door/.test(all[0]), 'a line has the kind, the clock time, the minutes and the first step → ' + JSON.stringify(all[0]));
    ok(/My guess: yes/.test(all[1]) && await btn(line(page, 'New rule for your AIs'), 'Yes').count() === 1, 'a question has the suggested answer and its two taps');
    { const q = line(page, 'New rule for your AIs'); ok(!/nobody reads a long one/.test(await q.innerText()), 'the whole words are not on the first screen'); await btn(q, 'The whole line').click(); await wait(page, 300);
      ok(/nobody reads a long one/.test(await q.innerText()) && await btn(q, 'The whole line').count() === 0, '"The whole line" shows them'); }
    ok(await line(page, 'draft in Gmail').getByRole('link', { name: 'Open drafts' }).getAttribute('href') === LINES[2].url, 'drafts have a link');
    ok(/The link or number is in the Ledger, row 9/.test(all[3]), 'what was left out points to its Ledger row');
    ok(/Here for 3 days\. Do only the first step, pick a new time, or drop it\./.test(all[4]) && await btn(line(page, 'Fix the bike'), 'Drop it').count() === 1 && await btn(line(page, 'Return the drill'), 'Drop it').count() === 0, 'after 3 days it offers something else, and Drop it');
    ok(await page.locator('[data-nw-brief-ask]').count() === 1 && await page.locator('[data-nw-brief-mark]').count() === 0, '"Probably done?" is open, the marked list is closed');
    await box.getByRole('button', { name: /Marked done since yesterday: 2/ }).click();
    const marks = await page.locator('[data-nw-brief-mark]').allInnerTexts();
    ok(marks.length === 2 && /Mend the strap\nThu, Dec 24, 12:05 PM · wasn't a task · “mended the strap”/.test(marks[0]) && /Clean the shed \(4 steps\)/.test(marks[1]), 'the list says when, what he wrote, and what was no task → ' + JSON.stringify(marks));
    ok(await page.evaluate(() => { const p = document.querySelector('[data-nw-first]'); return p.scrollWidth <= p.clientWidth; }), 'nothing is wider than the 390-px screen');
    const small = await box.locator('button, a').evaluateAll(l => l.filter(b => b.getBoundingClientRect().height < 32).length);
    ok(small === 0, 'every button is at least 32 px high');
    // Hidden for the day, on this device only.
    await btn(box, 'Hide').click();
    ok(await page.locator('[data-nw-brief-line]').count() === 0 && /7 things need you\./.test(await box.innerText()), 'Hide leaves one line with the count → ' + (await box.innerText()).replace(/\n/g, ' '));
    await page.reload(); await wait(page, 2500);
    ok(await page.locator('[data-nw-brief-line]').count() === 0, 'it stays hidden after a reload');
    ok((await answers(page)).length === 0, 'looking at it and hiding it save nothing');
    // From the Practice tab.
    await btn(page, 'Practice').click(); await page.waitForSelector('.pr-root h1');
    await page.locator('[data-nw-brief-open]').click(); await wait(page);
    ok(await box.isVisible(), 'the line on the Practice tab opens the first screen');
    await btn(box, 'Show').click(); ok(await page.locator('[data-nw-brief-line]').count() === 6, 'Show brings it back');
    await finish(ctx, 'brief');
    // Before the consolidator writes it there is nothing, and the app is as it was.
    const none = await open(null);
    ok(await none.page.locator('[data-nw-brief]').count() === 0 && await none.page.locator('[data-nw-care]').count() === 0, 'with no brief there is no card');
    await finish(none, 'no brief');
  },
  async taps() {
    console.log('\n[2. Taps: done, new time, drop, yes, no, undo]');
    const ctx = await open(BRIEF()), { page } = ctx, box = page.locator('[data-nw-brief]'), bar = page.locator('[data-nw-savedbar]');
    await btn(line(page, 'Return the drill'), 'Done').click(); await wait(page, 900);
    let list = await answers(page);
    ok(list.length === 1 && list[0].item === 'row:aa1' && list[0].answer === 'yes' && !!Date.parse(list[0].at), 'Done is saved as an answer with its time → ' + JSON.stringify(list[0]));
    ok(await line(page, 'Return the drill').count() === 0 && /Return the drill: done\. Waits for the next check\./.test(await page.locator('[data-nw-brief-waits]').innerText()), 'the line goes, and the answer waits below');
    ok(/Saved\. It is carried out with the next check/.test(await bar.innerText()), 'the Saved bar says what happens next');
    await wait(page, 600); await btn(bar, 'Undo').click(); await wait(page, 900);
    list = await answers(page);
    ok(list[0].deleted === true && await line(page, 'Return the drill').count() === 1, 'Undo takes the answer back and the line returns');
    await btn(line(page, 'Return the drill'), 'New time').click();
    const when = line(page, 'Return the drill').getByLabel('New date and time');
    ok(await when.inputValue() === '2026-12-25T13:00', 'New time starts at tomorrow → ' + await when.inputValue());
    await when.fill('2026-12-26T10:30'); await btn(line(page, 'Return the drill'), 'Save new time').click(); await wait(page, 900);
    list = await answers(page);
    ok(list[1].answer === 'time' && list[1].value === '2026-12-26 10:30', 'the new time is saved the way the Ledger writes it → ' + list[1].value);
    ok(/Return the drill: Sat, Dec 26, 10:30 AM\. Waits/.test(await page.locator('[data-nw-brief-waits]').innerText()), 'and shown in words');
    await btn(line(page, 'Fix the bike'), 'Drop it').click(); await wait(page, 700);
    await btn(line(page, 'New rule for your AIs'), 'No').click(); await wait(page, 700);
    await btn(line(page, 'added to your rules'), 'Undo').click(); await wait(page, 700);
    await btn(page.locator('[data-nw-brief-ask]'), 'Yes, done').click(); await wait(page, 700);
    await box.getByRole('button', { name: /Marked done since yesterday/ }).click();
    await page.locator('[data-nw-brief-mark]').filter({ hasText: 'Clean the shed' }).getByRole('button', { name: 'Undo' }).click(); await wait(page, 700);
    list = (await answers(page)).slice(2);
    ok(JSON.stringify(list.map(e => [e.item, e.answer])) === JSON.stringify([['row:cc3', 'drop'], ['it_rule', 'no'], ['it_new', 'undo'], ['y1', 'yes'], ['m2', 'undo']]), 'each tap is its own answer → ' + JSON.stringify(list.map(e => [e.item, e.answer])));
    ok(new Set(list.map(e => e.id)).size === 5 && list.every(e => e.u > 0 && e.device), 'with its own id, time stamp and device');
    // The consolidator carried them out: the waiting lines go when the new brief is there; a failed one says why.
    await page.evaluate(() => {
      const d = window.__fakeDocs.get('brief_answers'), v = JSON.parse(d.value), t = window.__fakeDocs.get('brief_today'), b = JSON.parse(t.value);
      v.entries.forEach(e => { if (!e.deleted) { e.applied = '2026-12-24T22:45:00.000Z'; e.result = e.item === 'row:cc3' ? 'the Ledger has no bucket for dropped tasks' : 'marked done'; e.u = Date.now() + 1000; } });
      b.at = '2026-12-24T22:45:30.000Z'; b.lines = b.lines.filter(l => /bb2|cc3/.test(l.id)); b.maybe = []; b.marked = [];
      window.__fakeDocs.set('brief_answers', { ...d, value: JSON.stringify(v) }); window.__fakeDocs.set('brief_today', { ...t, value: JSON.stringify(b) });
      return window.nwbLoad();
    }); await wait(page, 500);
    ok(await page.locator('[data-nw-brief-waits]').count() === 0 && await page.locator('[data-nw-brief-line]').count() === 2, 'after the next check nothing waits');
    ok(/Your last answer: the Ledger has no bucket for dropped tasks\./.test(await line(page, 'Fix the bike').innerText()), 'an answer that could not be carried out says why');
    await finish(ctx, 'taps');
  },
  async names() {
    console.log('\n[3. Work names come from this device\'s own copy of the Ledger]');
    const rows = [{ row: 13, Parent_Task: 'Send the counts', Step_Num: 'Step 2', Step_Action: 'Send the counts for Jo Example', Bucket: 'WORK', Domain: 'Work' }];
    const c = vm.createContext({}); vm.runInContext(/function nwiSortNorm_[^\n]*\n/.exec(code('tools/inbox/Sort.gs'))[0] + 'function nwcNorm_(s) { return nwiSortNorm_(s); }\n' + /function nwcKeyTag_[\s\S]*?\n}\n/.exec(code('tools/inbox/Consolidate.gs'))[0], c);
    const tagOf = (r) => { c.k = { task: r.Parent_Task, step: String(r.Step_Num || ''), action: r.Step_Action }; return vm.runInContext('nwcKeyTag_(k)', c); };
    const work = { k: 'Do', id: 'row:' + tagOf(rows[0]), row: 13, when: '3:00 PM', t: 'a work task (Ledger row 13)', work: 1 };
    const brief = BRIEF({ lines: [work, { ...work, id: 'row:zz9', row: 14, t: 'a work task (Ledger row 14)' }], maybe: [], marked: [{ id: 'm9', t: 'a work task', at: '2026-12-24 09:00', n: 1, work: 1, tag: tagOf(rows[0]) }] });
    const ctx = await open(brief, {}, { device: { __nw_ledger_cache: JSON.stringify({ at: '2026-12-24T20:00:00Z', rows: [], workRows: rows, rules: [], head: [], idx: {}, hidden: 1 }) } }), { page } = ctx;
    const samples = [rows[0], { Parent_Task: '🧹 Clean “the” shed (Testville)', Step_Num: 3, Step_Action: "Wipe Pat's workbench, 2×" }, { Parent_Task: 'Équipe', Step_Num: '', Step_Action: '' }];
    const mine = await page.evaluate(l => l.map(r => window.nwbTag(r)), samples);
    ok(JSON.stringify(mine) === JSON.stringify(samples.map(tagOf)), 'the app and the script make the same tag of a Ledger row → ' + mine.join(', '));
    const all = await page.locator('[data-nw-brief-text]').allInnerTexts();
    ok(all[0] === 'Send the counts: Send the counts for Jo Example' && all[1] === 'a work task (Ledger row 14)', 'a work line has its name here, or its row when this device has no copy → ' + JSON.stringify(all));
    await btn(page.locator('[data-nw-brief-line]').first(), 'Done').click(); await wait(page, 900);
    const everything = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    ok(!/Jo Example|Send the counts/.test(everything) && (await answers(page)).length === 1, 'and the name is nowhere in the database');
    await finish(ctx, 'names');
  },
  async run() {
    console.log('\n[4. Check everything now]');
    const ctx = await open(BRIEF({ at: '2026-12-24T18:00:00.000Z' })), { page } = ctx, box = page.locator('[data-nw-brief]');
    ok(/The last check was 5 hours ago\./.test(await box.innerText()), 'an old brief says how old it is');
    await btn(box, 'Check everything now').click(); await wait(page, 900);
    const list = await answers(page);
    ok(list.length === 1 && list[0].item === 'run' && !list[0].applied, 'the ask is saved → ' + JSON.stringify(list[0]));
    ok(await btn(box, 'Check everything now').isDisabled() && /Asked at 1:4\d PM\. It starts with the next voice check, within about 15 minutes\./.test(await box.innerText()), 'it says when it starts, and one ask is enough');
    await page.evaluate(() => { const d = window.__fakeDocs.get('brief_answers'), v = JSON.parse(d.value); v.entries[0].applied = '2026-12-24T22:50:00.000Z'; v.entries[0].result = 'checked'; v.entries[0].u = Date.now() + 1000; window.__fakeDocs.set('brief_answers', { ...d, value: JSON.stringify(v) }); return window.nwbLoad(); });
    await wait(page, 500);
    ok(/Checked at 1:50 PM\./.test(await box.innerText()) && !(await btn(box, 'Check everything now').isDisabled()), 'and when it was done');
    await finish(ctx, 'run');
  },
  async offline() {
    console.log('\n[5. No internet: the brief opens from this device, a tap is kept and sent later]');
    const ctx = await open(BRIEF()), { page } = ctx;
    await page.evaluate(() => { window.__fakeFail = () => 'reject'; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); window.dispatchEvent(new Event('offline')); });
    await page.evaluate(() => window.nwbLoad()); await wait(page, 500);
    ok(await page.locator('[data-nw-brief-line]').count() === 6, 'the lines are there');
    await btn(line(page, 'Return the drill'), 'Done').click(); await wait(page, 1500);
    ok(/On this device only, not in the cloud yet/.test(await page.locator('[data-nw-savedbar]').innerText()) && await line(page, 'Return the drill').count() === 0, 'the tap is kept on this device, and it says so');
    await page.evaluate(() => { window.__fakeFail = null; Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => { const d = window.__fakeDocs.get('brief_answers'); return !!d && /row:aa1/.test(d.value); }, null, { timeout: 60000 });
    ok((await answers(page)).filter(e => e.item === 'row:aa1').length === 1, 'back online it is sent once');
    await ctx.browser.close();
  },
  async applied() {
    const opts = [
      ['it_rule','no','left open'],['mine:x','yes','saved'],['check:x','seen','seen'],['gone:x','keep it','kept'],
      ['provider:x','again','asked for it to be written again'],['row:aa1','time','moved to Friday'],
      ['gone:y','take it off','taken off'],['row:cc3','drop','cannot write that cell']
    ];
    const entries = opts.map(([item,answer,result],i)=>({id:'test'+i,item,answer,result,at:AT,applied:AT,u:i+100,canRestore:item==='gone:x'}));
    const ctx = await open(BRIEF(),{'brief:answers':JSON.stringify({entries})}), {page} = ctx;
    const history = page.locator('[data-nw-actions]');
    await btn(history,'Recent actions').click(); await wait(page,500);
    ok(await btn(history,'Undo').count()===6,'applied answers with receipts can be reversed. Failed and unsupported changes have no Undo');
    await btn(history,'Undo').first().click(); await wait(page,1000);
    const sent = (await answers(page)).at(-1);
    ok(sent.answer==='undo' && entries.some(e=>e.id===sent.value && e.item===sent.item),'a request names the original decision, even after its line is gone');
    await finish(ctx,'applied decisions');
  },
  async care() {
    console.log('\n[6. People to call: by itself, before anything else, with the time only]');
    const first = [{ at: '2026-12-24T21:20:00.000Z', id: 'f1' }];
    const ctx = await open(BRIEF({ first })), { page } = ctx, card = page.locator('[data-nw-care]');
    ok(await card.isVisible() && await card.evaluate(e => { const r = e.getBoundingClientRect(); return r.top <= 0 && r.left <= 0 && r.width >= window.innerWidth && r.height >= window.innerHeight; }), 'it covers the whole screen');
    const text = await card.innerText();
    ok(/^Are you safe right now\?/.test(text) && /This is about Thursday, Dec 24, 12:20 PM\. Your words are where you left them\./.test(text) && !/Return the drill|Brief/.test(text), 'the date and the time, nothing else of his → ' + JSON.stringify(text.slice(0, 160)));
    const links = await card.locator('a').evaluateAll(l => l.map(a => a.getAttribute('href')));
    ok(JSON.stringify(links) === JSON.stringify(['tel:988', 'sms:988', 'tel:14416']), 'in the US 988 comes first → ' + links.join(' '));
    // A person to call: kept on this device.
    await btn(card, 'Add a person to call').click();
    await card.getByLabel('Name of the person to call').fill('Pat Example'); await card.getByLabel('Phone number of the person to call').fill('+1 (555) 010-2345');
    await btn(card, 'Save person').click(); await wait(page);
    ok(await card.getByRole('link', { name: 'Call Pat Example' }).getAttribute('href') === 'tel:+15550102345', 'the person comes first, one tap away');
    await btn(card, 'Keep one line at the top').click(); await wait(page);
    ok(await card.count() === 0 && await page.locator('[data-nw-care-line]').isVisible(), 'it can be made one line');
    await btn(page.locator('[data-nw-care-line]'), 'Open').click(); await wait(page);
    ok(await card.isVisible(), 'and opened again');
    await page.locator('[data-nw-care-safe]').click(); await wait(page, 900);
    ok(await card.count() === 0 && await page.locator('[data-nw-care-line]').count() === 0, '"I\'m safe" closes it');
    const list = await answers(page);
    ok(list.length === 1 && list[0].item === 'first:f1' && list[0].answer === 'seen', 'the script hears only that it was seen → ' + JSON.stringify(list[0]));
    await btn(page.locator('[data-nw-savedbar]'), 'Undo').click(); await wait(page, 900);
    ok(await card.isVisible(), 'Undo restores the card and retracts its acknowledgement');
    await page.locator('[data-nw-care-safe]').click(); await wait(page, 900);
    const everything = await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]));
    ok(!/Pat Example|010-2345|5550102345/.test(everything), 'the person is not in the database');
    await page.reload(); await wait(page, 2500);
    ok(await card.count() === 0, 'it does not come back for the same time');
    await btn(page, 'System').click();
    ok(await page.locator('[data-nw-care-setup]').getByLabel('Name of the person to call').inputValue() === 'Pat Example', 'the person can be changed on the System tab');
    await finish(ctx, 'care');
    const india = await open(BRIEF({ first }), {}, { timezoneId: 'Asia/Kolkata' });
    ok(await india.page.locator('[data-nw-care] a').first().getAttribute('href') === 'tel:14416' && /112 in India or 911 in the US/.test(await india.page.locator('[data-nw-care]').innerText()), 'in India Tele-MANAS comes first');
    await finish(india, 'care in India');
  },
  async typed() {
    console.log('\n[7. What he types is looked at on this device only]');
    const lists = (s, from, to) => s.slice(s.indexOf(from), s.indexOf(to)).trim();
    const app = code('index.html'), gs = code('tools/inbox/Code.gs');
    ok(lists(app, 'var NWI_CARE_RE = new RegExp([', '/* NW-CARE-WORDS END */') === lists(gs, 'var NWI_CARE_RE = new RegExp([', '// What may be read of his words: { text, cant, care }.'), 'the word lists are the same as in tools/inbox/Code.gs');
    const ctx = await open(BRIEF()), { page } = ctx, card = page.locator('[data-nw-care]');
    await btn(page, 'System').click();
    const box = page.getByLabel('Feedback for the app (System tab)');
    await box.fill('this hill is killing me'); await btn(page, 'Practice').click(); await wait(page, 500);
    ok(await card.count() === 0, 'an everyday way of saying something does nothing');
    await btn(page, 'System').click(); await box.fill('');
    await box.pressSequentially('some days I want to die'); await wait(page, 300); // invented, to see that the card comes
    ok(await card.count() === 0, 'nothing happens while he is typing');
    await box.blur(); await wait(page, 400);
    ok(await card.isVisible() && /This is about Thursday, Dec 24, 1:4\d PM/.test(await card.innerText()) && !/want to die/.test(await card.innerText()), 'the card comes when he leaves the box, without his words'); ok(!/somebody else/.test(await card.innerText()), 'what he typed himself is his');
    ok((await answers(page)).length === 0, 'nothing about it is saved in the database');
    ok(await page.evaluate(() => { const v = nwDev.get('__nw_care', []); return v.length === 1 && Object.keys(v[0]).sort().join() === 'at,id'; }), 'on this device only the time is kept');
    await page.locator('[data-nw-care-safe]').click(); await wait(page);
    await box.focus(); await box.blur(); await wait(page);
    ok(await card.count() === 0, 'the same words do not bring it back');
    // The script read the same words later: the same moment is not asked twice.
    await page.evaluate(() => { const t = window.__fakeDocs.get('brief_today'), b = JSON.parse(t.value); b.first = [{ at: new Date(Date.now() - 120000).toISOString(), id: 'f7' }]; window.__fakeDocs.set('brief_today', { ...t, value: JSON.stringify(b) }); return window.nwbLoad(); });
    await wait(page, 500);
    ok(await card.count() === 0, 'nor does the script reading the same moment');
    // One the script found can be from a recording with somebody else in it (Dec 26, 2026): the card says that he can just close it then.
    await page.evaluate(() => { const t = window.__fakeDocs.get('brief_today'), b = JSON.parse(t.value); b.first = [{ at: new Date(Date.now() - 3 * 3600000).toISOString(), id: 'f8' }]; window.__fakeDocs.set('brief_today', { ...t, value: JSON.stringify(b) }); return window.nwbLoad(); });
    await wait(page, 500);
    ok(/This is about Thursday, Dec 24, 10:4\d AM\. Your words are where you left them\. If it was somebody else in a recording, just close this\./.test(await page.locator('[data-nw-care-when]').innerText()), 'one from a recording says what to do when it was somebody else → ' + await page.locator('[data-nw-care-when]').innerText());
    await finish(ctx, 'typed');
  },
};
(async () => {
  const pick = process.argv.slice(2).filter(a => a !== 'all');
  for (const [name, fn] of Object.entries(parts)) if (!pick.length || pick.includes(name)) await fn();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
