// Dec 26, 2026 build (app): "Write it" on a line of the brief about a message, one tap to WhatsApp, Messages or Mail, what he changed kept next to it; "Call" and "Open the
// link"; every Claude call knows how he likes it.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-write-test.js [write|send|work|quick|how]
// The fake Firestore from p1-check.js and a fake Claude; no request leaves the page. Invented entries only.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.replace(/[:/\\.#$\[\]]/g, '_'), { key: k, value: v }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const NOW = '2026-12-24T13:40:00', AT = '2026-12-24T22:20:00.000Z'; // 1:40 PM and 1:20 PM in Anchorage
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1';
const norm = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9']+/g, ' ').replace(/\s+/g, ' ').trim();
const tagOf = (r) => { const s = [r.Parent_Task, String(r.Step_Num || ''), r.Step_Action].map(norm).join('|'); let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 597399067); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const R = (row, o) => ({ row, Done: 'FALSE', Bucket: '2. THIS WEEK', Domain: 'Personal', Step_Num: 'Step 1', First_Physical_Step: '', Deadline: '2026-12-24 15:00', Comments: '', ...o });
const ROWS = [R(5, { Parent_Task: '🚲 After the bike class', Step_Action: 'Text Pat that the parts are here', Comments: 'Pat wants to pick them up. Pat is on +1 555 010 2345' }),
  R(6, { Parent_Task: 'Mend the pump', Step_Action: 'Call the hardware shop and ask for a seal', Comments: 'the shop: +1 555 010 9876' }),
  R(7, { Parent_Task: 'Read about knots', Step_Action: 'Read the page on the bowline', First_Physical_Step: 'Open https://example.com/knots' }),
  R(8, { Parent_Task: 'Tell the club about the move', Step_Action: 'Write to the club', Comments: 'write to club@example.org' })];
const WORK = [R(13, { Domain: 'Work', Bucket: 'WORK', Parent_Task: 'Send the counts', Step_Action: 'Reply to Jo Example about the counts' })];
const id = (r) => `row:${tagOf(r)}`, L = (r, o) => ({ k: 'Do', id: id(r), row: r.row, when: '3:00 PM', t: r.Parent_Task, s: r.Step_Action, ...o });
const LINES = [...ROWS.map(r => L(r)), { k: 'Do', id: id(WORK[0]), row: 13, when: '3:00 PM', t: 'a work task (Ledger row 13)', work: 1 }];
const BRIEF = (o = {}) => ({ day: '2026-12-24', tz: 'America/Anchorage', at: AT, u: 1, device: 'NW Consolidator', lines: LINES, marked: [], maybe: [], ...o });
const LEDGER = { at: '2026-12-24T22:00:00Z', rows: ROWS, workRows: WORK, rules: [], head: [], idx: {}, hidden: 1 };
const claude = (say, bodies = []) => async (body) => { bodies.push(body); return { status: 200, json: { model: 'test', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: JSON.stringify(say(body)) }] } }; };
async function open(opts = {}) {
  const { brief = BRIEF(), more = {}, ...rest } = opts;
  const ctx = await openPage({ now: NOW, fakeFirestore: asDocs({ ...F.base(), 'brief:today': JSON.stringify(brief), ...more }), device: { __nw_ledger_cache: JSON.stringify(LEDGER) }, ...rest });
  await ctx.page.evaluate(() => { window.__left = []; document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[data-nw-msg-via], a[data-nw-brief-call], a[data-nw-brief-site]'); if (a) { window.__left.push(a.getAttribute('href')); e.preventDefault(); } }, true); });
  await wait(ctx.page, 2500); return ctx;
}
async function finish(ctx, label) { ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`); await ctx.browser.close(); }
const line = (page, text) => page.locator('[data-nw-brief-line]').filter({ hasText: text });
const talkDoc = async (page) => ((await cloud(page, 'brief_talk_2026_12')) || { entries: [] }).entries;
const left = (page) => page.evaluate(() => window.__left);

const parts = {
  async write() {
    console.log('\n[1. The message a step is about, written in one tap]');
    const bodies = [], ctx = await open({ proxy: claude(() => ({ answer: 'It is for Pat.', changes: [], message: { to: 'Pat', subject: '', text: 'The parts are here. When do you want to pick them up?' } }), bodies) }), { page } = ctx, l = line(page, 'After the bike class');
    await btn(l, 'Write it').click(); await wait(page, 1800);
    const sent = bodies[0].messages[0].content, sys = bodies[0].system[0].text;
    ok(/He tapped "Write it": write the message this step is about\.$/.test(sent) && /Text Pat that the parts are here/.test(sent) && !/He writes:/.test(sent), 'Claude gets the step, the comments of the Ledger and what he tapped');
    ok(/- message: only when he asks you to write a message/.test(sys) && /^You|Voice rules/.test(sys) && JSON.stringify(bodies[0].output_config.format).includes('"message"'), 'with the rule for messages');
    const box = l.getByLabel('Message to Pat'); ok(await box.inputValue() === 'The parts are here. When do you want to pick them up?', 'the message stands in a box he can change');
    const doc = await talkDoc(page); ok(doc.length === 1 && doc[0].who === 'claude' && doc[0].to === '' && doc[0].msg.to === 'Pat' && !doc[0].msg.sent, 'it is saved on that line, and nothing is written as his words → ' + JSON.stringify(doc[0].msg));
    ok(await btn(l, 'Write it').count() === 0, 'the button is gone when there is a message');
    ok(await l.evaluate(e => e.scrollWidth <= e.clientWidth + 1) && await l.locator('[data-nw-brief-message] a, [data-nw-brief-message] button').evaluateAll(b => b.length === 4 && b.every(x => x.getBoundingClientRect().right <= 390 && x.getBoundingClientRect().height >= 40)), 'WhatsApp, Messages, Mail and Copy fit a 390-px phone');
    await finish(ctx, 'write');
    const none = await open({ proxy: claude(() => ({ answer: 'It is not clear who it is for.', changes: [], message: null })) }), q = line(none.page, 'Tell the club'); await btn(q, 'Write it').click(); await wait(none.page, 1800);
    ok(/not clear who it is for/.test(await q.innerText()) && await q.locator('[data-nw-brief-message]').count() === 0 && await btn(q, 'Write it').count() === 1, 'without a message it says why, and the button stays'); await finish(none, 'no message');
    const sly = await open({ proxy: claude(() => ({ answer: 'OK', message: null, changes: [{ do: 'done', value: '', asked: true }] })) }); await btn(line(sly.page, 'Tell the club'), 'Write it').click(); await wait(sly.page, 1800);
    ok(await sly.page.evaluate(() => { const d = window.__fakeDocs.get('brief_answers'); return d ? JSON.parse(d.value).entries.filter(e => !e.deleted).length : 0; }) === 0, '"Write it" asks for a text and never ticks anything off'); await sly.browser.close();
  },
  async send() {
    console.log('\n[2. One tap opens it there; what he changed is kept]');
    const say = [], bodies = [], ctx = await open({ proxy: claude(() => say.shift(), bodies), userAgent: IPHONE }), { page } = ctx, l = line(page, 'After the bike class');
    say.push({ answer: 'It is for Pat.', changes: [], message: { to: 'Pat', subject: '', text: 'Hello Pat, the parts are here & ready.' } }); await btn(l, 'Write it').click(); await wait(page, 1800);
    const box = l.getByLabel('Message to Pat'); await box.fill('parts are here! come by?'); await l.locator('[data-nw-msg-via=WhatsApp]').click(); await wait(page, 900);
    ok((await left(page))[0] === 'whatsapp://send?phone=15550102345&text=parts%20are%20here!%20come%20by%3F', 'WhatsApp opens with the text, at the one number in the row → ' + (await left(page))[0]);
    let m = (await talkDoc(page))[0].msg; ok(m.sent === 'parts are here! come by?' && m.text === 'Hello Pat, the parts are here & ready.' && m.via === 'WhatsApp' && !!m.at, 'his words are kept next to the first ones → ' + JSON.stringify(m));
    ok(/Opened in WhatsApp Thu, Dec 24, 1:4\d PM\. When it is sent, tap Done\./.test(await l.innerText()) && await btn(l, 'Done').count() === 1 && await box.inputValue() === 'parts are here! come by?', 'it says so, and Done is there');
    await l.locator('[data-nw-msg-via=Messages]').click(); await l.locator('[data-nw-msg-via=Mail]').click(); await wait(page, 600);
    ok((await left(page))[1] === 'sms:+15550102345&body=parts%20are%20here!%20come%20by%3F' && (await left(page))[2] === 'mailto:?subject=&body=parts%20are%20here!%20come%20by%3F', 'Messages and Mail too');
    say.push({ answer: 'Shorter now.', changes: [], message: { to: 'Pat', subject: '', text: 'parts are in' } });
    await l.locator('[data-nw-brief-talk] > textarea').fill('even shorter'); await l.locator('[data-nw-talk-send]').click(); await wait(page, 2000);
    ok(/\(The message, as he changed it: parts are here! come by\?\)/.test(JSON.stringify(bodies[1].messages)) && await l.locator('[data-nw-brief-message]').count() === 2, 'he can ask for another one, and Claude sees how he had changed it');
    await finish(ctx, 'send');
    const mac = await open({ proxy: claude(() => ({ answer: 'For the club.', changes: [], message: { to: 'the club', subject: 'The move', text: 'We move on Friday.' } })) }), c = line(mac.page, 'Tell the club'); await btn(c, 'Write it').click(); await wait(mac.page, 1800);
    for (const v of ['WhatsApp', 'Messages', 'Mail']) await c.locator(`[data-nw-msg-via=${v}]`).click(); await wait(mac.page, 500);
    ok(JSON.stringify(await left(mac.page)) === JSON.stringify(['https://wa.me/?text=We%20move%20on%20Friday.', 'sms:?body=We%20move%20on%20Friday.', 'mailto:club@example.org?subject=The%20move&body=We%20move%20on%20Friday.']), 'on a computer the web link, and the one address in the row → ' + JSON.stringify(await left(mac.page)));
    await finish(mac, 'on a computer');
  },
  async work() {
    console.log('\n[3. A work message stays on the device]');
    const ctx = await open({ proxy: claude(() => ({ answer: 'For Jo.', changes: [], message: { to: 'Jo', subject: 'Counts', text: 'The secret counts are ready.' } })) }), { page } = ctx, l = line(page, 'Send the counts');
    await btn(l, 'Write it').click(); await wait(page, 1800); await l.locator('[data-nw-msg-via=Mail]').click(); await wait(page, 800);
    ok(await l.getByLabel('Message to Jo').inputValue() === 'The secret counts are ready.' && (await left(page)).length === 1, 'it is written and opens the same way');
    ok(!/secret counts/.test(await page.evaluate(() => JSON.stringify([...window.__fakeDocs.entries()]))), 'and nothing of it is in the database'); await finish(ctx, 'work');
  },
  async quick() {
    console.log('\n[4. Call, and Open the link]');
    const ctx = await open(), { page } = ctx, c = line(page, 'Mend the pump'), k = line(page, 'Read about knots'), b = line(page, 'After the bike class');
    await c.getByRole('link', { name: 'Call', exact: true }).click(); await k.getByRole('link', { name: 'Open the link', exact: true }).click();
    ok(JSON.stringify(await left(page)) === JSON.stringify(['tel:+15550109876', 'https://example.com/knots']), 'a step about a call has the number behind a button, one with a link opens it → ' + JSON.stringify(await left(page)));
    ok(await b.getByRole('link', { name: 'Call', exact: true }).count() === 0 && await btn(k, 'Write it').count() === 0, 'a text has no Call button, reading has no Write it'); await finish(ctx, 'quick');
  },
  async how() {
    console.log('\n[5. Every Claude call knows how he likes it]');
    const bodies = [], ctx = await open({ brief: BRIEF({ how: ['Messages to friends: one short sentence.', 'Answers: the answer first.'] }), proxy: claude(() => ({ answer: 'ok', changes: [], message: null }), bodies) }), { page } = ctx;
    await btn(line(page, 'After the bike class'), 'Write it').click(); await wait(page, 1500);
    ok(/How he likes it, learned from what he changes and says \(what he writes now counts more\):\n- Messages to friends: one short sentence\.\n- Answers: the answer first\.$/.test(bodies[0].system[0].text), 'the learned lines stand at the end of what Claude is told'); await finish(ctx, 'how');
    const b2 = [], bare = await open({ proxy: claude(() => ({ answer: 'ok', changes: [], message: null }), b2) }); await btn(line(bare.page, 'After the bike class'), 'Write it').click(); await wait(bare.page, 1500);
    ok(!/How he likes it/.test(b2[0].system[0].text), 'without any there is no such part'); await finish(bare, 'none learned');
  },
};
(async () => {
  const only = process.argv.slice(2).filter(a => parts[a]);
  for (const k of only.length ? only : Object.keys(parts)) { try { await parts[k](); } catch (e) { failures++; console.log('  ✗', k, '→', String(e.stack || e).slice(0, 900)); } }
  console.log(`\n${passes} passed, ${failures} failed`); process.exit(failures ? 1 : 0);
})();
