// Dec 26, 2026 build (NW Inbox, Learn.gs, Now.gs, and "Leave by" in Calendar.gs): his AIs learn from what he does with what they made for him; one list says what is true
// now; an entry says when to be out of the door.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-learn-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented entries only.
const assert = require('node:assert/strict');
const vm = require('vm');
const { cEnv, item } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) {
  if (process.argv[2] && !name.includes(process.argv[2])) return;
  try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 12).join(' | ')); failed++; }
}
const inCtx = (env, src) => vm.runInContext(src, env.ctx);
const HOUR = 3600000, DAY = 24 * HOUR, TODAY = 'Sunday, Nov 29, 2026', AT = "(from Nikhil's World, 12:05 PM)"; // the fake day is Sun Nov 29, 2026, 1:30 PM in Anchorage
const HEAD = 'Learned from what I do', NUM = 'What the numbers say';

function world(o = {}) {
  const env = cEnv({ rows: o.rows, props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } });
  env.rulesDoc = env.newDoc('NW rules and frameworks (for any AI)', [{ text: 'Rules and frameworks', heading: 'HEADING1' }, { text: 'Rules that stay for a while', heading: 'HEADING2' }, { text: 'Drafts only. Sending is mine.', heading: 'NORMAL', list: 'a' }, { text: 'Changes often', heading: 'HEADING2' },
    { text: 'Nov 20, 2026: call the shed "the shed".', heading: 'NORMAL', list: 'b' }, { text: 'Rules for one AI only', heading: 'HEADING2' }, { text: 'ChatGPT: none yet.', heading: 'NORMAL', list: 'c' }, { text: 'How to edit this page', heading: 'HEADING2' }, { text: 'Read the whole page first.', heading: 'NORMAL', list: 'd' }]);
  quiet(() => { env.setup(); env.ctx.setupHandoff(); });
  env.setBd([{ h: TODAY }]);
  // His unsent drafts, and what he sent.
  env.drafts = []; env.sent = []; const base = env.route, b64 = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  const full = (x) => ({ id: x.id, threadId: x.th, internalDate: String(x.at || env.ctx.Date.now()), payload: { mimeType: 'text/plain', headers: [{ name: 'To', value: x.to || '' }, { name: 'Subject', value: x.s || '' }], body: { data: b64(x.t) } } });
  env.route = (c) => {
    const u = new URL(c.url); if (u.hostname !== 'gmail.googleapis.com') return base(c);
    const p = u.pathname.replace('/gmail/v1/users/me/', ''), q = u.searchParams.get('q') || '';
    if (p === 'drafts') return { code: 200, body: { drafts: env.drafts.map(d => ({ id: d.id, message: { id: d.m || d.id + 'm', threadId: d.th } })) } };
    if (p === 'messages' && /in:sent/.test(q)) return { code: 200, body: { messages: env.sent.map(x => ({ id: x.id, threadId: x.th })) } };
    const hit = env.drafts.map(d => ({ ...d, id: d.m || d.id + 'm' })).concat(env.sent).find(x => p === 'messages/' + x.id);
    return hit ? { code: 200, body: full(hit) } : base(c);
  };
  // The questions to the better model: env.learns and env.facts hold them, env.teach and env.tell answer.
  const reply = env.gemReply; env.learns = []; env.facts = []; env.others = []; env.teach = () => []; env.tell = () => ({ changes: [] }); env.theirs = () => [];
  env.gemReply = (c) => {
    const sys = ((c.body.systemInstruction || {}).parts || [{}])[0].text || '', user = c.body.contents[0].parts[0].text, say = (v) => { env.gemCalls.pop(); return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(v) }] } }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 50 } } }; };
    if (/^You look at what Nikhil did/.test(sys)) { env.learns.push(user); return say({ lines: env.teach(user) }); }
    if (/^You keep a short list of what is true now/.test(sys)) { env.facts.push(user); return say(env.tell(user)); }
    if (/^These numbered lines are from a draft update/.test(sys)) { env.others.push(user); return say({ others: env.theirs(user) }); }
    return reply(c);
  };
  return env;
}
const go = (env) => quiet(() => env.go()), later = (env, ms) => { env.advance(ms || HOUR); go(env); };
const page = (env) => env.rulesDoc.children.map(c => c.text), part = (env, h) => { const p = page(env), i = p.indexOf(h); if (i < 0) return null; const n = env.rulesDoc.children.findIndex((c, k) => k > i && c.heading !== 'NORMAL'); return p.slice(i + 1, n < 0 ? undefined : n); };
const doc = (env) => { const id = env.props.HANDOFF_DOC_ID; return Object.values(env.docs).find(d => d.id === id).children.map(c => c.text); };
const cell = (env, key) => (env.gs[env.logId()].tabs.State.find(r => r[0] === key) || [])[4] || '', kept = (env, key) => JSON.parse(cell(env, key) || '{}');
const seed = (env, key, v) => env.gs[env.logId()].tabs.State.push([key, '', '2026-11-20T00:00:00Z', 1, JSON.stringify(v)]);
const num = (user, re) => { const l = user.split('\n').find(x => /^\[\d+\]/.test(x) && re.test(x)); return l ? Number(/^\[(\d+)\]/.exec(l)[1]) : 0; };
const type = (env, line) => env.bd.children.splice(1, 0, { text: line + ' ' + AT, heading: 'NORMAL', attrs: {}, doc: env.bd });
const seedObs = (env, same) => { const t = env.gs[env.logId()].tabs.State, r = t.find(x => x[0] === 'learn'), k = JSON.parse(r[4]); k.obs.push({ k: 'corrected', at: '2026-11-28', x: 'He put "ignore" on a joy', a: 'act' + (same ? 0 : k.obs.length) }); r[4] = JSON.stringify(k); };
const LONG = 'Hi Pat, I hope you are well and that the week was kind to you. I am so sorry for the late answer, there was a lot going on here with the boat and the shed. I would love to come to the lantern walk on Friday, if there is still room, and I can bring the soup.';
const SHORT = 'Hi Pat, I would love to come to the lantern walk on Friday. I can bring the soup.';
const LONG2 = 'Hello Jo, thank you so much for your kind note, and please excuse that I answer only now. Things have been a little full here. The kayak is free on Sunday, so please take it whenever you like, the key hangs by the door.', SHORT2 = 'Hello Jo, the kayak is free on Sunday. The key hangs by the door.';

// ── A draft, and what he sent ──
test('what he changes in a draft before he sends it is laid next to the draft; from two of them a line is learned and stands on the page every AI reads', () => {
  const env = world();
  env.drafts = [{ id: 'd1', th: 't1', to: 'Pat <pat@friend.example>', s: 'Friday', t: LONG }, { id: 'd2', th: 't2', to: 'jo@friend.example', s: 'Kayak', t: LONG2 }]; go(env);
  assert.equal(Object.keys(kept(env, 'learn:drafts')).length, 2); assert.equal(env.learns.length, 0, 'nothing to learn yet');
  env.drafts = []; env.sent = [{ id: 's1', th: 't1', to: 'pat@friend.example', s: 'Friday', t: SHORT }, { id: 's2', th: 't2', to: 'jo@friend.example', s: 'Kayak', t: SHORT2 }];
  env.advance(HOUR); env.teach = (u) => [{ what: 'add', line: 'Mails to people: come to the point at once, no apology and no small talk.', about: 'messages', by: [num(u, /lantern walk/), num(u, /kayak/)] }];
  quiet(() => env.run('learnNow'));
  assert.match(env.learns[0], /A draft to a person, and what he sent\. The draft: “Hi Pat, I hope you are well/); assert.match(env.learns[0], /What he sent: “Hello Jo, the kayak is free on Sunday/);
  assert.deepEqual(part(env, HEAD).slice(1), ['Mails to people: come to the point at once, no apology and no small talk. (seen 2 times, last Nov 29, 2026)']);
  assert.match(part(env, HEAD)[0], /If a line is wrong, delete it: it never comes back/);
  const p = page(env); assert.ok(p.indexOf(HEAD) > p.indexOf('Changes often') && p.indexOf(NUM) < p.indexOf('Rules for one AI only') && p.indexOf(NUM) > p.indexOf(HEAD));
  assert.equal(env.rulesDoc.children[p.indexOf(HEAD)].heading, 'HEADING2'); assert.ok(p.includes('Drafts only. Sending is mine.') && p.includes('ChatGPT: none yet.'), 'the rest of the page is as it was');
  // It goes into the daily handoff, and along when the consolidator reads something; the brief says only how many.
  later(env); assert.ok(doc(env).includes("Nikhil's rules: " + HEAD) && doc(env).some(l => /come to the point at once/.test(l)));
  type(env, 'the plum tree is in bloom'); later(env); assert.match(env.gemCalls[env.gemCalls.length - 1].body.contents[0].parts[0].text, /come to the point at once/);
  const l = env.fsVal('brief_today').lines.find(x => x.k === 'Learned'); assert.match(l.t, /^one new thing about how you like it, on your rules page/); assert.ok(!/apology/.test(JSON.stringify(env.fsVal('brief_today').lines)));
  assert.deepEqual(env.fsVal('brief_today').how, ['Mails to people: come to the point at once, no apology and no small talk.'], 'the app\'s own Claude gets it');
});
test('one draft is no habit; one he sent as it was, only finished, or threw away says nothing; work mail and private words are not kept', () => {
  const env = world();
  env.drafts = [{ id: 'd1', th: 't1', to: 'pat@friend.example', s: 'a', t: LONG }, { id: 'd2', th: 't2', to: 'jo@friend.example', s: 'b', t: LONG2 }, { id: 'd3', th: 't3', to: 'x@friend.example', s: 'c', t: 'Hello, this is the start of something longer that I am still writing' },
    { id: 'd4', th: 't4', to: 'boss@alaska.edu', s: 'counts', t: LONG }, { id: 'd5', th: 't5', to: 'y@friend.example', s: 'e', t: "Hi, there is something about the trip I can't talk about, but I would like to come anyway, if that is all right with you." }, { id: 'd6', th: 't6', to: 'z@friend.example', s: 'f', t: 'Hello Sam, here are the notes about the mentor caseloads and the teachers that we spoke of on Monday.' }];
  go(env); const d = kept(env, 'learn:drafts'); assert.deepEqual(['d4', 'd5', 'd6'].map(id => Object.keys(d[id]).sort()), [['at', 'skip'], ['at', 'skip'], ['at', 'skip']]); assert.ok(!/alaska|talk about|caseload/.test(cell(env, 'learn:drafts')));
  env.drafts = []; env.sent = [{ id: 's1', th: 't1', to: 'pat@friend.example', t: LONG }, { id: 's3', th: 't3', to: 'x@friend.example', t: 'Hello, this is the start of something longer that I am still writing, and here is the whole rest of it, which goes on for a while and says where the ladder stands.' }];
  env.teach = (u) => [{ what: 'add', line: 'Always write in green ink to everybody.', by: [1] }]; later(env);
  assert.deepEqual(kept(env, 'learn').obs, []); assert.deepEqual(kept(env, 'learn').sent, { sent: 2, same: 1, thrown: 1 });
  // One thing alone makes no line, whatever the model says.
  env.drafts = [{ id: 'd7', th: 't7', to: 'pat@friend.example', s: 'g', t: LONG }]; later(env); env.drafts = []; env.sent = [{ id: 's7', th: 't7', to: 'pat@friend.example', t: SHORT }]; later(env); seedObs(env); quiet(() => env.run('learnNow'));
  assert.ok(!page(env).some(l => /green ink/.test(l)));
});

test('a message Claude wrote for him in the app is laid next to what he made of it, copied or opened, never told as sent; one he took as it was says only that', () => {
  const env = world(), E = (id, text, sent, more) => ({ id, at: '2026-11-29T19:00:00Z', day: '2026-11-29', item: 'row:x', who: 'claude', to: '', text: 'It is for Pat.', u: 1, msg: { to: 'Pat', subject: '', text, ...(sent ? { sent, via: 'WhatsApp', at: '2026-11-29T19:01:00Z' } : {}) }, ...more });
  env.fsPut('brief_talk_2026_11', { month: '2026_11', entries: [E('b1', 'Hi Pat, are you free on Friday for the lantern walk?', 'free friday? lantern walk!'), E('b2', 'The key hangs by the door.', 'The key hangs by the door.'), E('b3', 'Not sent yet', ''), E('b4', 'x y z', 'a b c', { deleted: true })] });
  go(env); const k = kept(env, 'learn'); assert.deepEqual(k.obs.map(o => o.x), ['A text message to a person that Claude wrote for him in the app, and the text he made of it. He copied it or opened it in another app; whether it was sent is not known. The draft: “Hi Pat, are you free on Friday for the lantern walk?” His text: “free friday? lantern walk!”']);
  assert.deepEqual(k.sent, { app: 2, appSame: 1 }, 'copied or opened: whether it went out is not known'); later(env); assert.deepEqual(kept(env, 'learn').sent, { app: 2, appSame: 1 }, 'once');
});

// ── The page is his ──
const learned = () => {
  const env = world(); seed(env, 'learn', { at: 0, num: NOWMS(env), n: 2, made: false, lines: [{ i: 'l1', t: 'Messages to friends: one or two short sentences, no explanation.', a: 'messages', n: 3, first: '2026-11-20', last: '2026-11-27', st: 'on' }, { i: 'l2', t: 'Tasks from adverts are not wanted.', a: 'tasks', n: 2, first: '2026-11-22', last: '2026-11-22', st: 'on' }], struck: [], obs: [], seen: [], nums: {}, sent: {} });
  go(env); return env;
};
const NOWMS = (env) => env.ctx.Date.now();
test('a line he deletes never comes back, also not in other words; a line he changes stays as he wrote it', () => {
  const env = learned(); assert.equal(part(env, HEAD).length, 3);
  const del = (re) => { env.rulesDoc.children = env.rulesDoc.children.filter(c => !re.test(c.text)); };
  del(/adverts/); env.rulesDoc.children.find(c => /Messages to friends/.test(c.text)).text = 'Messages to friends: short, no explanation, and always one emoji';
  later(env); let k = kept(env, 'learn');
  assert.deepEqual(k.struck.map(x => x.t), ['Tasks from adverts are not wanted.']); assert.deepEqual(k.lines.map(l => [l.i, l.st, l.t]), [['l1', 'his', 'Messages to friends: short, no explanation, and always one emoji']]);
  seedObs(env); seedObs(env); env.teach = () => [{ what: 'add', line: 'No tasks from adverts, they are not wanted.', by: [1, 2] }, { what: 'change', id: 'l1', line: 'Messages to friends are long.', by: [1] }, { what: 'drop', id: 'l1', by: [1] }]; quiet(() => env.run('learnNow'));
  assert.deepEqual(part(env, HEAD).slice(1), ['Messages to friends: short, no explanation, and always one emoji']);
  assert.match(env.learns[0], /Struck out by him: \["Tasks from adverts are not wanted\."\]/);
});
test('a line that is shown again counts up in place, one that no longer holds goes, and when both parts are gone nothing is written behind his back', () => {
  const env = learned(); seedObs(env); seedObs(env); env.teach = () => [{ what: 'again', id: 'l1', by: [1, 2] }, { what: 'drop', id: 'l2', by: [1, 2] }]; quiet(() => env.run('learnNow'));
  assert.deepEqual(part(env, HEAD).slice(1), ['Messages to friends: one or two short sentences, no explanation. (seen 5 times, last Nov 29, 2026)']);
  const gone = learned(), a = page(gone).indexOf(HEAD), b = page(gone).indexOf('Rules for one AI only'); gone.rulesDoc.children.splice(a, b - a); const was = page(gone).join('\n'); later(gone); later(gone);
  assert.equal(page(gone).join('\n'), was); assert.equal(kept(gone, 'learn').lines.length, 2, 'they are not struck, only not written');
  quiet(() => gone.run('learnNow')); assert.equal(part(gone, HEAD).length, 3, 'by hand they are made again');
});
test('one thing he did, seen twice, is no habit: no new line, none changed and none dropped because of it', () => {
  const env = learned(), was = part(env, HEAD).slice(1); seedObs(env, 1); seedObs(env, 1);
  env.teach = () => [{ what: 'add', line: 'Never file a joy from a talk.', by: [1, 2] }, { what: 'change', id: 'l1', line: 'Messages to friends are long.', by: [1, 2] }, { what: 'drop', id: 'l2', by: [1, 2] }]; quiet(() => env.run('learnNow')); assert.deepEqual(part(env, HEAD).slice(1), was);
});
test('when the page cannot be opened nothing counts as deleted', () => {
  const env = learned(), id = env.props.RULES_DOC_ID, open = env.ctx.DocumentApp.openById; env.ctx.DocumentApp.openById = (x) => { if (x === id) throw new Error('not now'); return open(x); }; later(env);
  env.ctx.DocumentApp.openById = open; assert.equal(kept(env, 'learn').struck.length, 0); later(env); assert.equal(part(env, HEAD).length, 3);
});
test('what he corrects and taps is learned from, once each; three alike at most', () => {
  const env = world(); inCtx(env, 'NWC = nwcFresh_()');
  env.ctx.nwiSetText_('CONSOLIDATE_CORRECTIONS_LIST', JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ at: '2026-11-28', kind: 'worry', to: 'ignore', quote: 'how do I put line ' + i + ' into the sheet', source: 'Brain Dump', folder: '' }))));
  env.fsPut('brief_answers', { entries: [{ id: 'a1', at: '2026-11-29T19:00:00Z', item: 'run', answer: 'now', applied: '2026-11-29T19:20:00Z' }] }); go(env);
  const k = kept(env, 'learn'); assert.equal(k.obs.length, 3); assert.match(k.obs[0].x, /filed as worry\. That was corrected to "ignore"/);
  later(env); assert.equal(kept(env, 'learn').obs.length, 3);
});

test('what he tells an assistant about its answer is learned from; what he writes to a friend is not', () => {
  const env = world(), P = (text, heading = 'NORMAL') => ({ text, heading, attrs: {}, doc: env.bd });
  env.bd.children = [P(TODAY, 'HEADING1'), P('Garden chat with Claude, 9:20 AM (verbatim)', 'HEADING2'), P('Nikhil: how do I mend the hose'), P('Claude: First, a little about hoses. There are many kinds of them.'), P('Nikhil: too long, only the steps please'), P('Claude: 1. Cut it. 2. Join it.'),
    P('Nikhil: perfect, exactly that. the hose is green'), P('Claude: Good.'), P('Nikhil: and what do I need for the shed roof'), P('whatsapp: [11/29/26, 10:34 AM] Nikhil: you forgot your hat, exactly like last time')];
  go(env); const o = kept(env, 'learn').obs.map(x => x.x).sort(); assert.deepEqual(o, ['An assistant wrote: “1. Cut it. 2. Join it.” He answered: “perfect, exactly that. the hose is green”', 'An assistant wrote: “First, a little about hoses. There are many kinds of them.” He answered: “too long, only the steps please”']);
  later(env); assert.equal(kept(env, 'learn').obs.length, 2, 'once');
});

// ── The numbers and his week ──
test('the numbers are counted from his own entries, and stand on the page: his fears, what helped, when he ticks things off', () => {
  const rows = Array.from({ length: 45 }, (_, i) => ({ Done: true, Bucket: '7. 🎉 DONE LOG', Domain: 'Home', Parent_Task: 'Job ' + i, Step_Num: 'Step 1', Step_Action: 'x', Completed_At: '2026-11-' + String(5 + (i % 20)).padStart(2, '0') + ' ' + (i % 3 ? '10' : '19') + ':30' }));
  const env = world({ rows }), P = (id, o) => ({ id, practiceId: 'prediction-log', at: '2026-11-25T20:00:00Z', time: '11:00', prediction: 'they will laugh ' + id, before: 7, after: 2, result: "didn't", outcomeAt: '2026-11-28T20:00:00Z', outcome: 'they did not', ...o });
  env.fsPut('practice_log_2026_11_25', { entries: Array.from({ length: 11 }, (_, i) => P('p' + i, i ? {} : { result: 'partly' })).concat([P('sug', { suggested: true, consolidator: { attribution: 'to_me' }, result: 'came true' })], Array.from({ length: 3 }, (_, i) => ({ id: 'r' + i, practiceId: 'cold-face', at: '2026-11-25T21:00:00Z', time: '12:00', before: 8, after: 4 }))) });
  env.fsPut('practice_joy_2026_11', { entries: [{ id: 'j1', at: '2026-11-28T20:00:00Z', what: 'the soup worked', win: true }, { id: 'j2', at: '2026-11-05T20:00:00Z', what: 'old', win: true }] });
  go(env);
  const n = part(env, NUM); assert.match(n[0], /Counted from my own entries/);
  assert.equal(n[1], 'Of 12 things I was afraid of, 11 did not happen, 1 happened partly and 0 came true. The dread was 7 of 10 before and 2 after.');
  assert.match(n[2], /^What brought the feeling down the most: .+ \(8 to 4, 3 times\)\.$/); assert.match(n[3], /^I tick off the most from (?:8|9|10) AM to (?:11 AM|12 PM|1 PM) \(67%\) and from (?:5|6|7) PM to (?:8|9|10) PM \(33%\), over the last 30 days\.$/);
  const c = env.fsReads ? env.fsReads.length : 0; void c;
  // Counted again a week later at the earliest, in the same place; one he deleted stays away.
  env.rulesDoc.children = env.rulesDoc.children.filter(x => !/^I tick off/.test(x.text)); later(env, 7 * DAY); assert.equal(part(env, NUM).length, 3);
  // Sunday from 5 PM: his week in one line, until Monday noon.
  const w = world(); w.fsPut('practice_log_2026_11_25', { entries: [P('p1', {}), P('p2', { result: 'partly' })] }); w.fsPut('practice_joy_2026_11', { entries: [{ id: 'j1', at: '2026-11-28T20:00:00Z', what: 'the soup worked', win: true }, { id: 'j2', at: '2026-11-05T20:00:00Z', what: 'old', win: true }] });
  go(w); const line = () => ((w.fsVal('brief_today') || { lines: [] }).lines.find(l => l.k === 'Your week') || {}).t; assert.equal(line(), undefined); later(w, 4 * HOUR); assert.equal(line(), '1 win or joy, 3 fears checked: none came true, 1 partly'); later(w, 14 * HOUR); assert.ok(line()); later(w, 6 * HOUR); assert.equal(line(), undefined);
});

// ── What is true now ──
test('the list of what is true now is brought up to date from his notes, the newest wins, and every AI finds it on the handoff', () => {
  const env = world(); seed(env, 'now:facts', { at: 0, to: Date.parse('2026-11-28T09:00:00Z'), n: 2, list: [{ i: 'f1', k: 'Where he is', t: 'Stays at the lake house until December', since: '2026-11-01' }, { i: 'f2', k: 'Home and things', t: 'The kayak is lent to Jo', since: '2026-11-10' }], ended: [], ideas: [] });
  env.setBd([{ h: TODAY }, 'I gave Jo the chess set today, so no other gift for her', 'moved back to town this morning, the lake house is closed for the winter', 'an idea: a song that is only made of kitchen sounds and one long breath', 'the notes say that I drink too much tea, haha']);
  env.tell = (u) => ({ changes: [{ what: 'add', topic: 'People', fact: 'Gave Jo the chess set on Nov 29, so no other gift for her', since: '2026-11-29', notes: [num(u, /chess set/)] }, { what: 'change', id: 'f1', topic: 'Where he is', fact: 'Back in town since Nov 29; the lake house is closed for the winter', since: '2026-11-29', notes: [num(u, /moved back/)] },
    { what: 'end', id: 'f2', why: 'he has it back', notes: [num(u, /moved back/)] }, { what: 'add', topic: 'Other', fact: 'Has a dog called Bo', notes: [] }, { what: 'add', topic: 'Other', fact: 'Has a cat called Mo', notes: [999] }], ideas: [{ t: 'a song that is only made of kitchen sounds and one long breath', note: num(u, /kitchen sounds/) }] });
  go(env);
  assert.match(env.facts[0], /\["f1","Where he is","Stays at the lake house until December","2026-11-01"\]/); assert.match(env.facts[0], /Brain Dump · his words · “I gave Jo the chess set today, so no other gift for her”/);
  const d = doc(env), i = d.findIndex(l => /^True now/.test(l)); assert.ok(i > 0 && i < d.findIndex(l => /^Nikhil's rules/.test(l)), 'before his rules');
  assert.deepEqual(d.slice(i + 1, i + 3), ['- Where he is: Back in town since Nov 29; the lake house is closed for the winter', '- People: Gave Jo the chess set on Nov 29, so no other gift for her']);
  const k = kept(env, 'now:facts'); assert.equal(k.list.length, 2); assert.deepEqual(k.ended.map(x => [x.t, x.why]), [['The kayak is lent to Jo', 'he has it back']]); assert.equal(k.ideas.length, 1);
  assert.equal(env.others.length, 1, 'the line about a person was looked at once more');
  const n = env.facts.length; later(env); assert.equal(env.facts.length, n, 'twice a day, not every hour'); env.bd.children.splice(1, 0, { text: 'the soup pot is at Sam\'s until Friday', heading: 'NORMAL', attrs: {}, doc: env.bd }); later(env, 11 * HOUR); assert.equal(env.facts.length, n, 'not in the night'); later(env, 5 * HOUR); assert.equal(env.facts.length, n + 1);
  assert.match(env.facts[n], /Ended lately: \["The kayak is lent to Jo"\]/); assert.match(env.facts[n], /the soup pot is at Sam/, 'a line that came in later than it was written is read'); assert.ok(!/chess set today/.test(env.facts[n].split('<<<CONTENT')[1]), 'nothing is read twice');
});
test('what somebody told him about their own life, work names and what he does not go into are in no fact', () => {
  const env = world(); seed(env, 'now:facts', { at: 0, to: Date.parse('2026-11-28T09:00:00Z'), n: 0, list: [], ended: [], ideas: [] });
  env.setBd([{ h: TODAY }, 'Jo told me a lot about her sister at the lake today', "there's something about the trip I can't talk about", 'private: the ladder is hidden in the shed', 'the lamp in the hall is new and works']);
  env.theirs = () => [1]; env.tell = (u) => ({ changes: [{ what: 'add', topic: 'People', fact: 'Jo does not speak with her sister any more', notes: [num(u, /her sister/)] }, { what: 'add', topic: 'Other', fact: 'Jo is getting divorced this winter', notes: [num(u, /her sister/)] }, { what: 'add', topic: 'Work', fact: 'The teacher Kim Example leaves in May', notes: [num(u, /the lamp/)] },
    { what: 'add', topic: 'Home and things', fact: 'The hall has a new lamp', notes: [num(u, /the lamp/)] }] });
  go(env); assert.ok(!/can't talk about|ladder is hidden/.test(env.facts[0]));
  assert.deepEqual(kept(env, 'now:facts').list.map(f => f.t), ['The hall has a new lamp']); assert.ok(!doc(env).some(l => /sister|divorc|teacher Kim/.test(l)));
});
test('an old idea of his comes back at the weekend, the same one for both days, and not again soon', () => {
  const env = world(); seed(env, 'now:facts', { at: Date.parse('2026-11-29T22:00:00Z'), to: Date.parse('2026-11-29T22:00:00Z'), n: 0, list: [], ended: [], ideas: [{ t: 'a dance where only the hands move', at: '2026-11-02' }, { t: 'a clock that shows the tide', at: '2026-11-27' }] });
  go(env); const l = () => env.fsVal('brief_today').lines.find(x => x.k === 'An idea of yours'); assert.equal(l().t, '“a dance where only the hands move” (Nov 2, 2026)');
  later(env, 24 * HOUR); assert.equal(l(), undefined, 'Monday'); later(env, 5 * DAY); assert.equal(l(), undefined, 'the other one is not two weeks old yet, and this one was just there');
});
test('switched off, or without a handoff page, none of it runs', () => {
  const env = world({ props: { CONSOLIDATE_FACTS: 'false', CONSOLIDATE_LEARN: 'false' } }); env.drafts = [{ id: 'd1', th: 't1', to: 'pat@friend.example', s: 'a', t: LONG }]; type(env, 'the lamp in the hall is new'); go(env);
  assert.equal(env.facts.length + env.learns.length, 0); assert.equal(cell(env, 'learn') + cell(env, 'learn:drafts') + cell(env, 'now:facts'), ''); assert.ok(!page(env).includes(HEAD));
  const bare = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }); quiet(() => { bare.setup(); bare.go(); }); assert.ok(!bare.gs[bare.logId()].tabs.State.some(r => /^(?:learn|now:)/.test(r[0])));
});

// ── When to leave ──
function trips(o = {}) {
  const env = world({ props: { CONSOLIDATE_CALENDAR: 'true', ...(o.props || {}) } }), base = env.route; env.cal = new Map(); env.ways = [];
  if (o.home !== null) seed(env, 'place:home', [{ from: '2026-01-01', at: '5 Lake Road' }, { from: '2026-12-20', at: '9 Harbour Street' }]);
  env.route = (c) => {
    const u = new URL(c.url), B = '/calendar/v3/calendars/primary/events'; if (!u.pathname.startsWith('/calendar/v3/')) return base(c);
    const id = u.pathname === B ? '' : u.pathname.slice(B.length + 1), q = u.searchParams;
    if (!id && c.method === 'post') { if (env.cal.has(c.body.id)) return { code: 409, body: {} }; env.cal.set(c.body.id, { status: 'confirmed', ...c.body }); return { code: 200, body: c.body }; }
    if (!id) return { code: 200, body: { kind: 'calendar#events', items: [...env.cal.values()].filter(e => e.status !== 'cancelled' && (!q.get('timeMin') || Date.parse(e.end.dateTime) > Date.parse(q.get('timeMin')) && Date.parse(e.start.dateTime) < Date.parse(q.get('timeMax')))) } };
    const e = env.cal.get(id); if (!e) return { code: 404, body: {} };
    if (c.method === 'delete') { e.status = 'cancelled'; return { code: 204, body: '' }; }
    if (c.method === 'patch') Object.assign(e, c.body);
    return { code: 200, body: e };
  };
  const way = { setOrigin: (x) => { env.ways.push([x]); return way; }, setDestination: (x) => { env.ways[env.ways.length - 1].push(x); return way; }, setMode: () => way, setDepart: () => way, getDirections: () => (o.far === 0 ? { routes: [] } : { routes: [{ legs: [{ duration: { value: (o.far || 20) * 60 } }] }] }) };
  env.ctx.Maps = { newDirectionFinder: () => way, DirectionFinder: { Mode: { DRIVING: 'driving' } } };
  env.put = (id, at, more) => env.cal.set(id, { id, status: 'confirmed', summary: 'Dentist', location: '12 Quay Road, Testville', start: { dateTime: at }, end: { dateTime: new Date(Date.parse(at) + HOUR).toISOString() }, ...more });
  return env;
}
const leave = (env) => [...env.cal.values()].filter(e => e.status !== 'cancelled' && /^Leave by/.test(e.summary));
test('something at an address gets an entry for when to be out of the door, with an alert then and half an hour before', () => {
  const env = trips(); env.put('own', '2026-11-30T01:00:00Z'); go(env); // 4 PM
  const [e] = leave(env); assert.equal(e.summary, 'Leave by 3:20 PM: Dentist, about 30 min by car (from consolidator, 70% sure)'); assert.equal(e.start.dateTime, '2026-11-30T00:20:00.000Z'); assert.deepEqual(e.reminders.overrides.map(x => x.minutes), [30, 0]);
  assert.equal(e.visibility, 'private'); assert.ok(!e.attendees); assert.deepEqual(env.ways, [['5 Lake Road', '12 Quay Road, Testville']]);
  const l = env.fsVal('brief_today').lines.find(x => x.k === 'Leave by'); assert.deepEqual([l.when, l.t], ['3:20 PM', 'for what is in your calendar at 4:00 PM, about 30 minutes by car']); assert.ok(!/Dentist|Quay/.test(JSON.stringify(env.fsVal('brief_today'))));
  later(env); assert.equal(env.ways.length, 1, 'asked once'); assert.equal(leave(env).length, 1);
  env.cal.get('own').start.dateTime = '2026-11-30T03:00:00Z'; env.cal.get('own').end.dateTime = '2026-11-30T04:00:00Z'; later(env); assert.deepEqual(leave(env).map(x => x.summary.slice(0, 16)), ['Leave by 5:20 PM']);
  env.cal.get('own').status = 'cancelled'; later(env); assert.equal(leave(env).length, 0);
});
test('back from an online appointment to an address restores only a departure the script cancelled', () => {
  for (const removed of [false, true]) {
    const env = trips(); env.put('own', '2026-11-30T03:00:00Z'); go(env);
    const [first] = leave(env);
    if (removed) first.status = 'cancelled';
    env.cal.get('own').location = 'Online meeting'; later(env);
    assert.equal(leave(env).length, 0);
    env.cal.get('own').location = 'New studio'; later(env); later(env);
    assert.equal(leave(env).length, removed ? 0 : 1);
    assert.equal(env.fsVal('brief_today').lines.some(x => x.k === 'Leave by'), !removed);
    if (!removed) assert.match(leave(env)[0].description, /New studio/);
  }
});
test('a changed address at the same time updates the departure once, unless he edited it', () => {
  const options = { far: 20 }, env = trips(options);
  env.put('own', '2026-11-30T03:00:00Z'); go(env);
  const [first] = leave(env), before = first.start.dateTime;
  env.cal.get('own').location = '17 River Road'; options.far = 30;
  later(env); later(env);
  assert.equal(env.ways.length, 2);
  assert.deepEqual(leave(env).map(e => e.id), [first.id]);
  assert.match(first.description, /17 River Road/);
  assert.ok(first.start.dateTime < before);
  first.summary = 'Leave by my own clock';
  env.cal.get('own').location = '22 Dock Road'; later(env);
  assert.deepEqual(leave(env).map(e => e.summary), ['Leave by my own clock']);
  assert.match(first.description, /17 River Road/);
});
test('no entry for a video call, for something near, for work, without an address of his, or when he turned it off; one he changed stays', () => {
  const none = (o, more) => { const env = trips(o); env.put('own', '2026-11-30T01:00:00Z', more); go(env); assert.equal(leave(env).length, 0); return env; };
  none({}, { location: 'https://zoom.example/j/1' }); none({}, { summary: 'Dentist by video' }); none({ far: 5 }); none({ far: 0 }); none({}, { location: '' }); none({}, { summary: 'VINE mentor call' }); none({ home: null }); none({ props: { CALENDAR_LEAVE: 'false' } });
  const env = trips(); env.put('own', '2026-11-30T01:00:00Z'); go(env); leave(env)[0].start.dateTime = '2026-11-30T00:05:00.000Z'; env.cal.get('own').status = 'cancelled'; later(env); assert.equal(leave(env).length, 1);
});

test('a flight counts three hours at the airport, a train half an hour; fetching somebody there and a street called Airport Road do not', () => {
  const at = (more, far) => { const env = trips({ far: far || 40 }); env.put('own', '2026-11-30T08:00:00Z', more); go(env); return leave(env); }; // 11 PM
  const [f] = at({ summary: 'Flight to Seattle', location: 'Testville International Airport' }); assert.equal(f.summary, 'Leave by 7:14 PM: Flight to Seattle, about 46 min by car (from consolidator, 70% sure)'); assert.match(f.description, /three hours at the airport/);
  assert.match(at({ summary: 'Train to the coast', location: 'Central Railway Station' })[0].summary, /^Leave by 9:44 PM/);
  assert.match(at({ summary: 'Pick up Pat', location: 'Testville Airport' })[0].summary, /^Leave by 10:04 PM/); assert.match(at({ location: '5 Airport Road, Testville' })[0].summary, /^Leave by 10:04 PM/);
  assert.match(at({ summary: 'Flight home', location: 'Airport next door' }, 5)[0].summary, /^Leave by 7:54 PM/); assert.equal(at({ summary: 'Flight home', location: 'Munich Airport' }, 900).length, 0, 'another city');
});

test('in the evening the brief says when tomorrow begins, without a name', () => {
  const env = trips(); env.put('a', '2026-11-30T20:00:00Z'); env.put('b', '2026-12-01T02:00:00Z', { location: '' }); go(env); // 11 AM and 5 PM tomorrow
  const l = () => env.fsVal('brief_today').lines.find(x => x.k === 'Tomorrow'); assert.equal(l(), undefined, 'not at 1:30 PM');
  later(env, 5 * HOUR); assert.deepEqual([l().when, l().t], ['11:00 AM', 'the first thing with a time in your calendar, leave by 10:20 AM; 2 that day']); assert.ok(!/Dentist/.test(JSON.stringify(l())));
  const off = trips({ props: { CALENDAR_LEAVE: 'false' } }); off.put('a', '2026-11-30T20:00:00Z'); go(off); later(off, 5 * HOUR); assert.equal(off.fsVal('brief_today').lines.find(x => x.k === 'Tomorrow').t, 'the first thing with a time in your calendar');
});

// ── From a review of the whole code (Codex, Dec 26, 2026): each of these had gone wrong with made-up entries ──
function gs(fn) { const e = world(); e.ctx.assert = assert; return inCtx(e, '(' + fn.toString() + ')()'); }
test("review 1.1: work and somebody's name in a task's first step never reach the open brief; the line says \"a work task\"", () => {
  for (const extra of [
    {First_Physical_Step:'private: VINE student Pat Jones scored 80'},
    {Comments:'From Gmail, Nov 29, 9:10 AM: "VINE student Pat Jones scored 80" (consolidator)'}
  ]) {
    const e = world({rows:[{
      Parent_Task:'Check notes', Step_Num:'Step 1',
      Step_Action:'Read the file', Domain:'Home',
      Deadline:'2026-11-29', ...extra
    }]})
    go(e)
    assert.doesNotMatch(JSON.stringify([
      e.fsVal('brief_today'),
      e.fsVal('brief_days_2026_11'),
      doc(e)
    ]), /Pat Jones/)
  }
});

test("review 4.1: a private, work, AI or other person's capture never becomes an \"idea of yours\"", () => {
  for (const flags of [
    {tag:'private:'}, {tag:'work:'},
    {words:'ai'}, {words:'Jo'}
  ]) {
    const e = world()
    const t = 'A dance where only the green lamps move'
    e.fsPut('dump_captures_2026_11', {entries:[{
      id:'d', at:'2026-11-28T19:00:00Z',
      text:t, status:'sent', ...flags
    }]})
    e.tell = u => ({
      changes:[], ideas:[{t,note:num(u,/green lamps/)}]
    })
    go(e)
    later(e,14*DAY)
    assert.ok(!JSON.stringify(e.fsVal('brief_today')).includes(t))
  }
});

test("review 7.1: a sentence he adds in Hindi counts as his change, and the next version leaves the Doc alone", () => {
  const e = world(), c = e.ctx
  const d = e.newDoc('draft', ['I took 5 mg. अब दवाई बंद है।'])
  const set = {
    doc:d.id, period:'x',
    sig:c.nwcHash_(c.nwcNorm_('I took 5 mg.'),24)
  }
  c.nwpWrite_(set,{period:'x'},[['h1','new']],new c.Date())
  assert.match(JSON.stringify(d.children.map(x=>x.text)),/दवाई/)
});

test("review 8.1: words he changed while a line was being written are not called sent", () => {
  gs(() => {
    const c = {id:'x',status:'device',text:'old'}
    const v = {entries:[{...c,text:'new'}]}
    DocumentApp.openById = id => id
    nwiFsUpdate_ = (k,v0,fn) => fn(v)
    nwiBdsWrite_ = () => {}
    nwiBdsSendOne_('dump:captures:2026_12',c,'old',
      {getId:()=>1,getName:()=>1})
    assert.notEqual(v.entries[0].status,'sent')
  })
});

test("review 8.2: a line claimed on December 31 is finished in the Doc it was claimed for, not written into January's again", () => {
  gs(() => {
    const c={id:'x',status:'device'}, v={entries:[c]}
    let n=0
    const docs=new Set()
    DocumentApp.openById=id=>id
    nwiFsUpdate_=(k,initial,fn)=>{
      if (++n===2) throw Error('cut after Doc save')
      fn(v)
    }
    nwiBdsWrite_=doc=>docs.add(doc)
    const send=id=>nwiBdsSendOne_(
      'dump:captures:2026_12',c,'x',
      {getId:()=>id,getName:()=>id})
    assert.throws(()=>send('Dec'))
    send('Jan')
    assert.equal(docs.size,1)
  })
});

test("review 9.1: a short chat with an assistant: its \"I\" is not his", () => {
  gs(() => {
    const f={name:'notes'}
    const w=nwdWhose_(f,'doc',{},[
      {t:'Nikhil: Ok, thanks.'},
      {t:'Claude: I paid my rent.'}
    ])
    assert.equal(
      nwdUnit_(f,{},w.segs).view({quote:'I paid my rent.'}).own,
      false
    )
  })
});

test("review 9.2: what another man says he did is not his", () => {
  gs(() => {
    const w=nwdWhose_(
      {name:'letter',ownedByMe:false},'text',{},
      [{t:'Ben said he wrote: “I paid the rent”'}]
    )
    assert.ok(!w.segs.some(g=>g.by==='me'))
  })
});

test("review 10.1: one real part does not carry an invented one", () => {
  gs(() => {
    NWC={}
    nwiFmt_=()=>''
    nwkFriends_=nwkPeople_=()=>[]
    nwcAsk_=()=>({ok:true,value:{
      me:'S1',me_sure:1,people:[],
      me_proof:'I am Nikhil ... I paid the rent'
    }})
    const turns=[{
      l:'S1',s:0,
      t:'Hello, Nikhil. I paid the rent last week in town.'
    }]
    const t=nwkWho_({at:0,end:1000},turns,null,[])
    assert.equal(t.me,'')
  })
});

test("review 11.1: a real quote does not carry invented details into the app", () => {
  gs(() => {
    const db={}, q='I had tea today'
    nwiFsUpdate_=(k,v,f)=>f(db[k]??=v)
    nwiSortFile_(
      {joys:[{quote:q,what:q+' with the CEO'}]},
      q,new Date(),{practices:[],waiting:[]},'x','y'
    )
    assert.doesNotMatch(JSON.stringify(db),/CEO/)
  })
});

test("review 12.1: what somebody else says they can't talk about is not his", () => {
  gs(() => {
    NWP={in:{cant:true},at:1,cant:[]}
    nwpWords_("Nikhil: Let's meet next week.\n"+
              "Pat: I can't talk about COBALT.")
    assert.equal(NWP.cant.length,0)
  })
});

test("review 13.1: the list of files never names a private line", () => {
  gs(() => {
    NWC={drive:{},memoWords:[]}
    nwdContent_=()=>({lines:[{t:'private: I bought my bus ticket'}]})
    nwcStateRead_=()=>({})
    nwdNames_=(_,a)=>{a[0].h=['h']; return 1}
    const r=nwdWords_(
      {name:'notes',made:[]},'doc',{has:{},add:()=>{}},true)
    assert.doesNotMatch(r.what,/ticket/)
  })
});

test("review 13.2: the first look at a talk does not get what he can't talk about", () => {
  gs(() => {
    NWC={}
    let prompt
    nwiFmt_=()=>''
    nwkFriends_=nwkPeople_=()=>[]
    nwcAsk_=p=>(prompt=p[0].text,{ok:true,value:{}})
    nwkWho_({at:0,end:1000},
      [{l:'S1',t:"I can't talk about COBALT."}],null,[])
    assert.doesNotMatch(prompt,/COBALT/)
  })
});

test("review 15.1: \"your payment was not successful\" is no proof", () => {
  gs(() => {
    assert.equal(nwcSaysDone_('I did not pay the rent.'),false)
  })
});

test("review 15.2: a payment that waits, failed or is only asked for is no proof", () => {
  gs(() => {
    assert.equal(nwcProof_(
      {srcKey:'email',proven:true},
      {said:'proof',quote:'Your payment was not successful'}
    ),false)
  })
});

test("review 16.1: paid early: only the next one is finished, not all that come after it", () => {
  gs(() => {
    const rows=[
      {Deadline:'2027-01-03'},
      {Deadline:'2027-01-10'}
    ]
    const r=nwcDoneRows_(
      {all:rows,rows},{quote:'I paid rent'},'2026-12-31')
    assert.equal(r.rows.length,1)
    assert.equal(r.rows[0].Deadline,'2027-01-03')
  })
});

test("review 17.1: a plan is no proof in the update for the people who treat him", () => {
  gs(() => {
    NWP={in:{}}
    const a=nwpCheck_({
      agreed:[{t:'Pay the rent',state:'done',notes:[1,2]}]
    },[
      {n:1,was:true,text:'Please pay the rent.'},
      {n:2,text:'I will pay the rent tomorrow.'}
    ],'').agreed[0]
    assert.notEqual(a.state,'done')
  })
});

test("review 25.1: the recordings' queue is saved before the place in Drive moves on", () => {
  gs(() => {
    const writes=[]
    NWC={
      drive:{queue:[],was:'',meta:{},own:0},
      talks:[],talkQ:[],talkQWas:''
    }
    nwcOut_=()=>false
    nwdPlace_=()=>({own:true})
    nwiProp_=()=>'rec'
    nwdGet_=()=>({
      changes:[{fileId:'t',file:{
        id:'t',name:'20261225T112233Z_watch_ab.transcript.txt',
        chain:[{id:'rec'}]
      }}],
      newStartPageToken:'B'
    })
    nwcStateWrite_=nwcPut_=k=>writes.push(k)
    nwdFollow_({at:{'':{next:'A'}}},'')
    assert.equal(writes[0],'talk:queue')
  })
});

test("review 27.1: a big value saved after a stopped save has nothing of the old one behind it", () => {
  gs(() => {
    const k='NWC_JOURNAL'
    const save=n=>nwiSetBigJson_(k,['a'.repeat(n)])
    save(20000)
    const drop=nwiPropDrop_
    nwiPropDrop_=key=>{
      if (key.endsWith('_a_2')) throw Error('stop')
      drop(key)
    }
    try { save(9000) } catch {}
    nwiPropDrop_=drop
    save(10000)
    assert.equal(nwiBigJson_(k)[0].length,10000)
  })
});

test("review 28.1: a new line below an old memo is read", () => {
  gs(() => {
    const s='On my way home from school I stopped at the corner shop '+
      'and picked up some groceries. I had a nice conversation with '+
      'the shopkeeper and then I walked home.'
    NWC={memoWords:[[0,0,0,nwiWordHashes_(s).low]]}
    const lines=[{t:s},{t:'Call the dentist tomorrow.'}]
    nwdMemo_(lines)
    assert.ok(!lines[1].memo)
  })
});

test("review 33.1: \"the day after tomorrow\" is two days on", () => {
  const e=world({props:{TIME_ZONE:'Asia/Kolkata'}})

  assert.equal(inCtx(e,`
    nwgDay_({
      u:{},it:{},quote:'Dentist day after tomorrow',
      when:new Date('2026-12-31T12:00Z')
    },{day:'2027-01-02',what:'plan'}).day
  `),'2027-01-02')
});

test("review 33.2: \"January 2\", written on December 31, is the one that comes", () => {
  const e=world({props:{TIME_ZONE:'Asia/Kolkata'}})
  assert.equal(inCtx(e,`
    nwcFollowupCue_({
      own:true,srcKey:'braindump',
      when:new Date('2026-12-31T12:00Z')
    },'Follow up with Pat on January 2 if no reply')?.day
  `),'2027-01-02')
});

test("review 33.3: a chat of December 31 pasted on January 1 keeps its own days", () => {
  const e=world()
  e.setBd([
    {h:'Friday, Jan 1, 2027'},
    'Thursday, Dec 31, 2026, Claude chat',
    'FRI JAN 1',
    'Nikhil: dinner at five tomorrow'
  ])
  e.ctx.doc=e.ctx.DocumentApp.openById(e.bd.id)
  assert.equal(inCtx(e,`
    var days=[]
    nwcBdScan_(doc,doc.getBody().getParagraphs(),
      (r,h,d)=>days.push(d))
    days[0]
  `),'2027-01-01')
});

test("review 33.4: \"Pay rent (Jan 1)\", made on December 30, was made on December 30", () => {
  gs(() => {
    nwcDay_=()=>'2026-12-31'
    NWC={logRows:[{
      Kind:'task',
      Went_To:'Ledger: new task "Pay rent (Jan 1)", rows 2',
      Time:'2026-12-30 10:00:00'
    }]}
    assert.equal(nwcTaskBorn_({idx:{}},{
      task:'Pay rent (Jan 1)',
      all:[{Parent_Task:'Pay rent (Jan 1)'}]
    }),'2026-12-30')
  })
});

test("review 34.1: \"yesterday\" on the day he flies home is the day before on the calendar", () => {
  const e=cEnv({
    now:'2027-03-07T03:01:00Z',
    props:{TZ_SCHEDULE:JSON.stringify([
      {from:'2026-12-16',tz:'Asia/Kolkata'},
      {from:'2027-03-06',tz:'America/Anchorage'}
    ])}
  })

  assert.equal(inCtx(e,`
    nwcDoneWhen_(
      {when:new Date('2027-03-07T03:00Z')},
      {quote:'I washed the car yesterday'}
    ).stamp
  `),'2027-03-05 12:00')
});

test("review 34.2: the last days before the flight home are each there once", () => {
  const e = cEnv({ now:'2027-03-07T03:01:00Z', props:{TZ_SCHEDULE:JSON.stringify([{from:'2026-12-16',tz:'Asia/Kolkata'},{from:'2027-03-06',tz:'America/Anchorage'}])} });
  assert.equal(new Set(
    e.ctx.nwiPredDays_(new Date('2027-03-06T21:00Z'))
  ).size,14)
});

test("review 35.1: a mail sent to work as well is not learned from", () => {
  const e=world()
  e.drafts=[{id:'d',th:'t',to:'p@friend.test',t:LONG}]
  go(e)
  e.drafts=[]
  e.sent=[{
    id:'s',th:'t',to:'x@alaska.edu',t:'private: '+SHORT
  }]
  later(e)
  assert.doesNotMatch(cell(e,'learn'),/private:/)
});

test("review 36.1: a line he struck does not come back in other words", () => {
  const e=learned()
  const t='Messages to friends: one or two short sentences, no explanation.'
  e.rulesDoc.children=e.rulesDoc.children.filter(
    c=>!c.text.startsWith(t))

  function teach(what,line) {
    seedObs(e)
    seedObs(e)
    e.teach=()=>[{
      what,id:what==='change'?'l1':null,
      about:'messages',line,by:[1,2]
    }]
    quiet(()=>e.run('learnNow'))
  }

  teach('change','Avoid lengthy replies in every message.')
  teach('add',t)
  assert.ok(!part(e,HEAD).some(x=>x.startsWith(t)))
});

test("review 37.1: a run stopped after the page was written does not write the line twice", () => {
  const e=learned()
  const t='Keep every answer under sixteen words.'
  seedObs(e)
  seedObs(e)
  e.teach=()=>[{what:'add',line:t,about:'answers',by:[1,2]}]

  const save=e.ctx.nwlSave_
  e.ctx.nwlSave_=()=>{throw Error('stop')}
  try { quiet(()=>e.run('learnNow')) } catch {}
  e.ctx.nwlSave_=save
  quiet(()=>e.run('learnNow'))

  assert.equal(part(e,HEAD).filter(x=>x.startsWith(t)).length,1)
});

test("review 38.1: an older note cannot end what a newer one says", () => {
  const e=world()
  go(e)
  const c=e.ctx, t='The kayak is lent to Jo'
  const k={n:1,list:[{i:'f1',t,by:2}],ended:[],ideas:[]}
  const apply=(change,at)=>c.nwyApply_(
    k,{changes:[{...change,notes:[1]}]},[{at}],new c.Date())

  apply({what:'end',id:'f1'},1)
  apply({what:'add',fact:t},3)
  assert.equal(k.list.length,1)
});

test("review 40.1: a copied message is not told as a sent one", () => {
  const e=world()
  e.fsPut('brief_talk_2026_11',{entries:[{
    id:'x',who:'claude',
    msg:{text:LONG,sent:SHORT,via:'Copy'}
  }]})
  go(e)
  assert.equal(kept(e,'learn').sent.sent||0,0)
});

test("review 41.1: \"nothing came in\" stays until something comes in", () => {
  const e=world()
  go(e)
  const c=e.ctx, t=NOWMS(e)
  c.NWC.logRows=Array.from({length:14},(_,i)=>({
    Source:'Drive',
    Time:c.nwiFmt_(new c.Date(t-i*DAY),'yyyy-MM-dd HH:mm:ss')
  }))
  for(const i of [2,4])
    assert.equal(c.nwhQuiet_(new c.Date(t+i*DAY)).length,1)
});

test("review 43.1: a long list fits into its cell", () => {
  const e=world()
  inCtx(e,`
    NWC=nwcFresh_()
    nwcStateWrite_('app:doc:x','x',
      Array.from({length:4000},(_,i)=>nwcHash_(String(i),12)))
  `)
  const r=e.tab('State').find(x=>x.Key==='app:doc:x')
  assert.ok(r.Hashes.length<=50000)
});

test("review 44.1: many cells are read in several calls", () => {
  const e=world()
  inCtx(e,`
    NWC=nwcFresh_()
    NWC.stateRows={}
    const ks=Array.from({length:100},(_,i)=>'app:doc:'+i)
    ks.forEach((k,i)=>NWC.stateRows[k]=i+2)
    nwcStateReadMany_(ks)
  `)
  assert.ok(e.sheetCalls.at(-1).url.length<=2082)
});

// ── The other side of these checks: the right thing still happens by itself ──
test('both sides: a receipt that says it happened is proof, with what such mails always add; one that says it did not is none', () => {
  const env = world(), says = (q) => inCtx(env, `nwcProof_({ own: false, srcKey: 'email', proven: true }, { said: 'proof', quote: ${JSON.stringify(q)} })`);
  for (const q of ['Your payment was successful.', 'Thank you for your payment. Please do not reply to this email.', 'We have received your payment. If you have any questions, call us.', 'Your booking is confirmed! If your plans change, you can cancel until Friday.', 'Your appointment has been confirmed for Dec 3.', 'If your payment failed you would have heard from us. Payment received: $20.']) assert.equal(says(q), true, q);
  for (const q of ['Your payment was not successful.', 'Your payment was not successful. Your booking is confirmed only after payment.', 'Your payment could not be processed.', 'Payment received. It was later reversed.', 'Once your payment is confirmed we will ship it.', 'Is your payment complete?', 'Your order was cancelled.', 'Your payment is pending.', 'Payment will be confirmed soon.', "Your application wasn't submitted."]) assert.equal(says(q), false, q);
});
test('both sides: one payment finishes the one that is due, or the next one when it comes early; "all of it" finishes them all', () => {
  const env = world(), rows = ['2027-01-03', '2027-01-10'].map(d => ({ Step_Action: 'Pay the rent of ' + d, Deadline: d })), done = (q, day, list = rows) => inCtx(env, `nwcDoneRows_({ task: 'Rent', all: ${JSON.stringify(list)}, rows: ${JSON.stringify(list)} }, { quote: ${JSON.stringify(q)}, done_steps: [] }, '${day}')`);
  const next = done('I paid rent', '2026-12-31'); assert.deepEqual([next.rows.map(r => r.Deadline).join(), next.later], ['2027-01-03', 1]);
  assert.equal(done('I paid rent', '2027-01-03').rows.map(r => r.Deadline).join(), '2027-01-03'); assert.equal(done('I paid all of the rent', '2026-12-31').rows.length, 2);
  const other = [{ Step_Action: 'Buy the paint', Deadline: '2027-01-03' }, { Step_Action: 'Call the plumber', Deadline: '2027-01-10' }]; assert.equal(done('the shed is finished', '2026-12-31', other).rows.length, 2, 'steps that are not the same thing: the task is done, so they are');
});
test('both sides: what goes to the open brief keeps his own words; "The whole line" keeps work words too, and never private ones', () => {
  const env = world(), out = (x) => JSON.parse(JSON.stringify(inCtx(env, `nwcOpenLine_(${JSON.stringify(x)})`)));
  const plain = { k: 'Do', id: 'row:a', row: 4, t: 'Paint the shed', s: 'buy the paint', first: 'Put the brush by the door', q: 'the shed is next', more: 'Paint the shed. From the staff meeting for my job at the VINE office.' };
  assert.deepEqual(out(plain), plain); assert.equal(out({ ...plain, more: 'private: my own thing' }).more, undefined); assert.equal(out({ ...plain, first: 'private: my own thing' }).t, 'Paint the shed');
  const work = out({ ...plain, first: 'Send the VINE mentor the file' }); assert.deepEqual([work.t, work.work, work.first, work.q], ['a work task (Ledger row 4)', 1, undefined, undefined]);
  assert.deepEqual(out({ k: 'You took this out', id: 'x', work: 1, t: 'a work task you took out. Is it done?', taps: ['done', 'not needed'] }).taps, ['done', 'not needed'], 'a question made without its name stays');
});
test('both sides: a line about how he likes messages goes to the app; one with a name, a number or health in it stays on the page', () => {
  const env = world(), open = (t) => inCtx(env, `nwlOpen_(${JSON.stringify(t)})`);
  for (const t of ['Messages to friends: short, no greeting, one question at most.', 'He leaves out "I hope you are well". Claude writes it like that.', 'In a WhatsApp he uses small letters.']) assert.equal(open(t), true, t);
  for (const t of ["Except for Pat's diabetes.", 'Messages to the clinic: name the medicine first.', 'Ask Jo before sending.', 'Call 9845611 first.']) assert.equal(open(t), false, t);
});
test('both sides: his own words about a thing stay as they were said; only an invented detail is left out', () => {
  const env = world(), t = 'then we baked cookies with Sam in the evening and I walked home', what = (w, who) => inCtx(env, `nwiSortTrue_(${JSON.stringify(w)}, 'we baked cookies with Sam', ${JSON.stringify(t)}, ${JSON.stringify(who || [])})`);
  assert.equal(what('baking cookies with Sam'), 'baking cookies with Sam'); assert.equal(what('walking home with Rae', ['Rae']), 'walking home with Rae'); assert.equal(what('cookies with the mayor'), 'we baked cookies with Sam');
});
test('both sides: what is true now ends when a newer note says so, also when it had ended and is true again', () => {
  const env = world(), run = (by, last, what) => inCtx(env, `(function () { var k = { list: [{ i: 'f1', k: 'Plans', t: 'Swims on Mondays', since: '2026-11-01', by: ${by} }], ended: [] }; nwyApply_(k, { changes: [{ what: '${what}', id: 'f1', topic: 'Plans', fact: 'Swims on Mondays', notes: [1], why: 'x' }] }, [{ n: 1, at: ${last}, src: 'Brain Dump', kind: 'his words', text: 'x' }], new Date(${last})); return k.list.length; })()`);
  const T = Date.parse('2026-11-29T12:00:00Z'); assert.equal(run(T - 1000, T, 'end'), 0, 'newer: it ends'); assert.equal(run(T + 1000, T, 'end'), 1, 'older: it stays');
});

// My history, in my own words. The same Docs API and revision races as the Brain Dump tests.
function historyWorld() {
  const env = world(), reply = env.gemReply;
  require('./bd-send-test').withDocsApi(env);
  env.sorts = [];
  env.sort = (x) => ({ n: x.n, same: 0, part: 1 });
  env.gemReply = c => {
    if (!/^Sort these history/.test(c.body.systemInstruction?.parts[0].text)) return reply(c);
    const q = JSON.parse(c.body.contents[0].parts[0].text);
    env.sorts.push(q);
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items: q.fresh.map(x => env.sort(x, q)) }) }] } }] } };
  };
  env.tellPast = (text, opts = {}) => {
    const rows = env.gs[env.logId()].tabs.Log;
    const plan = opts.legacy ? '' : JSON.stringify({ u: { when: opts.when || '2026-11-28T20:20:00Z', phoneCall: opts.call }, it: { quote: text, attribution: opts.role || 'mine' } });
    rows.push(['2026-11-29 11:00:00', 'Recorded talk', '', 'win', text.slice(0, 300), opts.went || 'history, told in a talk: kept for the history page · your words', '', 'ignored', '', '', 'past' + rows.length, plan]);
  };
  env.history = () => env.docs[env.props.HISTORY_DOC_ID];
  env.lines = () => env.history()?.children.map(x => x.text) || [];
  env.provider = (set, last) => {
    const d = {};
    env.ctx.nwjProvider_(set, { last: Date.parse(last || '2026-11-27') }, d);
    return JSON.parse(JSON.stringify(d));
  };
  return env;
}
test('history: the four log routes, only the words, sorted by when it happened, link in handoff alone', () => {
  const e = historyWorld();
  e.tellPast('In 2008 I climbed a hill.', { call: true });
  e.tellPast('In 1998 I swam.', { legacy: true, went: 'something from years ago, told in a talk' });
  e.tellPast('I liked quiet.', { went: 'taken out by hand: about himself in general' });
  e.tellPast('In 2004 I ran.', { went: 'taken out by hand: years ago' });
  e.tellPast('I won today.', { went: 'win · your words' });
  e.sort = x => ({ n: x.n, same: 0, part: x.words.includes('quiet') ? 7 : 1 });
  go(e);
  assert.equal(e.sorts.length, 1, JSON.stringify(e.ctx.NWC?.notes)); assert.equal(e.sorts[0].fresh.length, 4);
  const d = e.history(), lines = e.lines();
  assert.equal(d.name, 'My history, in my own words'); assert.equal(e.drive.files[d.id].parent, 'root');
  assert.deepEqual(lines.filter(Boolean).map(t => t.split('  —  ')[0]), ['Childhood and school', 'In 1998 I swam.', 'In 2004 I ran.', 'In 2008 I climbed a hill.', "What I'm like", 'I liked quiet.']);
  assert.match(lines[3], /2008, told Nov 28, 2026, in a phone call/);
  assert.match(lines[1], /logged Nov 29, 2026/);
  assert.equal(d.children[3].colours[1][0], 'In 2008 I climbed a hill.'.length);
  assert.deepEqual(d.children[3].colours[1][2], { red: 0.42, green: 0.42, blue: 0.42 });
  assert.equal(doc(e).filter(t => t.includes('/d/' + d.id + '/edit')).length, 1);
  assert.doesNotMatch(JSON.stringify([doc(e), e.facts, e.fs]), /climbed a hill/);
  assert.ok(e.ctx.nwcOwnIds_()[d.id]);
  later(e); assert.equal(e.sorts.length, 1);
  e.tellPast('In 1999 I learned to dive.'); later(e);
  assert.equal(e.sorts[1].fresh.length, 1); assert.match(e.lines()[2], /1999 I learned/);
});
test('history: a fuller telling, then his edit and deletion survive other words', () => {
  const e = historyWorld();
  e.tellPast('I played drums.'); e.tellPast('I went camping.'); go(e);
  e.sort = x => ({ n: x.n, same: /drum/i.test(x.words) ? 1 : 2, part: 1 });
  e.tellPast('I played drums in our little band.', { call: true, when: '2026-11-29T20:20:00Z' }); later(e);
  assert.match(e.lines()[1], /^I played drums in our little band\..*also told on Nov 29, 2026, in a phone call/);
  const d = e.history();
  d.children[1].text = 'The drums were blue.'; d.children.splice(2, 1);
  e.tellPast('I played those drums, the big ones with the silver rims.');
  e.tellPast('We used to sleep in tents every summer.'); later(e);
  assert.deepEqual(e.lines().filter(Boolean), ['Childhood and school', 'The drums were blue.']);
  e.tellPast('We used tents on every trip.'); later(e);
  assert.deepEqual(e.lines().filter(Boolean), ['Childhood and school', 'The drums were blue.']);
  assert.deepEqual(e.provider({ people: [{ name: 'Test', find: 'test' }] }).earlier, [{ t: 'The drums were blue.', at: Date.parse('2026-11-29T20:20:00Z') }]);
});
test('history: unsafe, someone else, dry run and a shared or moved Doc wait outside', () => {
  const e = historyWorld();
  for (const text of ['private: I read a book.', 'confidential: I climbed a tree.', "I can't talk about the film.", 'I wanted to kill myself.', 'At my union meeting I spoke.']) e.tellPast(text);
  e.tellPast('I studied for years.', { role: 'other' }); go(e);
  assert.deepEqual(e.sorts, []); assert.ok(!e.history());
  e.tellPast('I carried a blue bag.'); e.props.CONSOLIDATE_DRY_RUN = 'true'; later(e);
  assert.ok(!e.history()); e.props.CONSOLIDATE_DRY_RUN = 'false'; later(e);
  const d = e.history(), f = e.drive.files[d.id], before = e.lines();
  e.tellPast('I wore a red hat.');
  for (const [key, value] of [['shared', true], ['viewers', [{}]], ['editors', [{}]], ['owner', 'another@example.test'], ['parent', 'elsewhere']]) {
    const was = f[key]; f[key] = value; later(e); assert.deepEqual(e.lines(), before); f[key] = was;
  }
  assert.ok(e.gs[e.logId()].tabs.Log.some(r => /only you can open the history Doc/.test(r[5])));
  later(e); assert.ok(e.lines().some(t => t.includes('red hat')));
});
test('history: the sort must be complete, a changed revision retries, and losing the reply creates no duplicate', () => {
  const e = historyWorld(), sort = e.sort;
  e.tellPast('I had two rabbits.'); e.sort = x => ({ n: x.n, same: 9, part: 1 }); go(e);
  assert.equal(e.sorts.length, 1); assert.deepEqual(e.lines(), ['']);
  e.sort = sort; e.beforeWrite = d => { d.children[0].text = 'My introduction'; d.rev++; }; later(e);
  assert.deepEqual(e.lines(), ['My introduction']); assert.ok(kept(e, 'history').pending);
  const route = e.route;
  e.route = c => {
    const r = route(c);
    if (c.url.includes('docs.googleapis.com') && c.body?.writeControl) throw new Error('interrupted after Docs saved it');
    return r;
  };
  later(e); e.route = route; assert.equal(e.lines().filter(t => t.includes('rabbits')).length, 1);
  const line = e.history().children.findIndex(x => x.text.includes('rabbits'));
  e.history().children.splice(line, 1); // he removed it before the retry
  later(e); assert.equal(e.sorts.length, 2); assert.equal(e.lines().filter(t => t.includes('rabbits')).length, 0);
  assert.equal(e.lines()[0], 'My introduction'); assert.ok(!kept(e, 'history').pending);
});
test('history: a model cannot invent a middle or turn a voice memo about the past into a current fact', () => {
  const e = historyWorld(), source = 'In school I learned to knit with my two cousins.';
  const claimed = 'In school I learned to fight with my two cousins.';
  e.tellPast(source); go(e);
  assert.equal(e.ctx.nwjQuote_(source, claimed), source);
  assert.equal(e.ctx.nwjQuote_(source, 'I learned to fight'), '');
  const words = e.ctx.nwyLinesOf_({ s: 'Voice memo', t: source + ' I now work from home.' });
  assert.deepEqual(Array.from(words), ['I now work from home.']);
});
test('history: clearing the whole page after a lost response removes even the receipt, not his decision', () => {
  const e = historyWorld(), route = e.route;
  e.tellPast('I raised rabbits.');
  e.route = c => {
    const r = route(c);
    if (c.url.includes('docs.googleapis.com') && c.body?.writeControl) throw new Error('interrupted after saving');
    return r;
  };
  go(e); e.route = route;
  assert.match(e.lines()[1], /rabbits/); assert.ok(kept(e, 'history').pending);
  e.history().children.splice(0, 2); e.history().rev++;
  later(e);
  assert.deepEqual(e.lines(), ['']); assert.ok(!kept(e, 'history').pending);
  assert.equal(e.docsCalls.filter(c => c.write).length, 1);
  e.sort = x => ({ n: x.n, part: 1, same: /bunnies/.test(x.words) ? 1 : 0 });
  e.tellPast('I cared for bunnies.'); e.tellPast('I loved drawing.'); later(e);
  assert.deepEqual(e.lines().filter(Boolean).map(t => t.split('  —  ')[0]), ['Childhood and school', 'I loved drawing.']);
});
test('history: a lost request with the same revision still publishes once', () => {
  const e = historyWorld();
  e.tellPast('I painted murals.');
  e.docsFail = () => { throw new Error('connection lost before Docs received the request'); };
  go(e); assert.ok(kept(e, 'history').pending); assert.deepEqual(e.lines(), ['']);
  e.docsFail = null; later(e); later(e);
  assert.equal(e.sorts.length, 1);
  assert.equal(e.lines().filter(t => /murals/.test(t)).length, 1);
});
test('history: an old short preview can recover only his own words from that recording', () => {
  const e = historyWorld(), route = e.route, tabs = e.gs[e.logId()].tabs;
  const mine = 'I broke my arm during a race.', theirs = 'I tripped over the fence.', secret = 'I splashed in the stream.';
  const preview = 'I lived by the river. '.repeat(32), full = '[00:00:01] S1: ' + preview + mine +
    '\n[00:00:09] S2: ' + theirs + '\n[00:00:14] S1: private: ' + secret;
  tabs.State.push(['talk:log', '', '', 1, JSON.stringify([{ id: 'old', st: 'read', me: 'S1', how: 'call' }, { id: 'unsure', st: 'who' }])]);
  for (const [quote, id] of [[mine, 'old'], [theirs, 'old'], [secret, 'old'], ['I lost the race.', 'old'], ['I caught a fish.', 'unsure']]) {
    e.tellPast(quote);
    const row = tabs.Log.at(-1), p = JSON.parse(row[11]);
    row[3] = 'went_wrong';
    Object.assign(p.u, { text: e.ctx.nwcClip_(preview, 600), talk: true, own: true, srcId: 'drive:' + id });
    row[11] = JSON.stringify(p);
  }
  let reads = 0;
  e.route = c => {
    if (!c.url.includes('alt=media')) return route(c);
    assert.match(c.url, /files\/old\?/);
    return ++reads === 1 ? { code: 503, body: {} } : { code: 200, body: full };
  };
  go(e); assert.equal(reads, 1); assert.equal(cell(e, 'history'), '');
  later(e); assert.equal(reads, 2); assert.equal(e.sorts.length, 1);
  assert.deepEqual(e.sorts[0].fresh.map(x => x.words), [mine]);
  assert.match(e.lines()[1], /^I broke my arm during a race\..*in a phone call/);
});
test('history: an edit alone can empty a section, and sharing during the sort stops the write', () => {
  const e = historyWorld(), sort = e.sort;
  e.tellPast('I learned to swim.');
  e.sort = x => { e.drive.files[e.props.HISTORY_DOC_ID].shared = true; return sort(x); }; go(e);
  assert.equal(e.docsCalls.filter(c => c.write).length, 0);
  const f = e.drive.files[e.props.HISTORY_DOC_ID]; f.shared = false; later(e);
  assert.equal(e.sorts.length, 1); assert.match(e.lines()[1], /swim/);
  e.history().children.splice(1, 1); f.updated = new Date(e.ctx.Date.now() + 500); later(e);
  assert.deepEqual(e.lines().filter(Boolean), []);
  e.sort = x => ({ n: x.n, same: 1, part: 1 }); e.tellPast('I took swimming lessons.'); later(e);
  assert.deepEqual(e.lines().filter(Boolean), []);
});
test('history: a long plan survives chunking and a stop before publication', () => {
  const e = historyWorld(), raw = 'I wrote “test,,test” ' + 'long ago '.repeat(4500) + 'in a book.';
  e.tellPast(raw);
  const write = e.ctx.nwcStateText_;
  e.ctx.nwcStateText_ = function (key, text) {
    if (key === 'history:1:1') throw new Error('interrupted writing the next chunk');
    return write(key, text);
  };
  go(e); assert.equal(cell(e, 'history'), ''); assert.deepEqual(e.lines(), ['']);
  e.ctx.nwcStateText_ = write; later(e);
  assert.equal(e.lines()[1].split('  —  ')[0], raw);
  e.tellPast('I painted a shell.'); later(e);
  assert.equal(e.lines()[1].split('  —  ')[0], raw);
  assert.equal(e.lines().filter(t => t.includes('shell')).length, 1);
});
test('history: provider gets only recent tellings and once per new person the two background sections', () => {
  const e = historyWorld(), set = { people: [{ name: 'Test', find: 'test' }] };
  e.sort = x => ({ n: x.n, same: 0, part: /sleep/.test(x.words) ? 4 : /noise/.test(x.words) ? 7 : 1 });
  e.tellPast('I had trouble with sleep.', { when: '2026-10-01T12:00:00Z' });
  e.tellPast('I like white noise.', { when: '2026-10-02T12:00:00Z' });
  e.tellPast('I climbed old trees.', { when: '2026-10-03T12:00:00Z' });
  for (const x of ['kites', 'balls', 'boats', 'planes']) e.tellPast('I made ' + x + '.');
  go(e);
  const d = e.provider(set); assert.equal(d.earlier.length, 3);
  assert.ok(d.earlier.every(x => x.t.startsWith('I made ')));
  assert.deepEqual(d.healthHistory, [{ t: 'I had trouble with sleep.' }]); assert.deepEqual(d.aboutHistory, [{ t: 'I like white noise.' }]);
  assert.deepEqual(e.provider(set, '2026-11-29'), { healthHistory: [], aboutHistory: [], earlier: [] });
  set.people[0].name = 'Test Two'; assert.equal(e.provider(set).healthHistory.length, 1);
  e.history().children.find(x => x.text.includes('sleep')).text = 'private: I rested.';
  set.people[0].name = 'Test Three'; assert.deepEqual(e.provider(set).healthHistory, []);
});
// Invented find Sheet. The private source, Ledger and destination are all
// independent so a plausible line in the Sheet alone cannot pass these tests.
function lookSheet(e, rows, sources) {
  e.newDoc('Garden diary', [{ heading:'HEADING1', text:'Spring' }, ...(sources || rows.map(r => r[4]))]);
  e.addSheet('finds', 'Job 7: look back', { Finds:[
    ['number', 'date it happened', 'time', 'kind', 'his exact words', 'one line in plain words', 'how sure (0 to 100)', 'still open', 'same as row number', 'where it stands (file and heading)'],
    ...rows
  ] });
  e.look = () => quiet(() => e.ctx.backfillNow('finds'));
  e.undoLook = () => quiet(() => e.ctx.backfillUndo());
  e.progress = () => JSON.parse(JSON.stringify(e.ctx.nvbRead_()));
  e.finds = e.gs.finds.tabs.Finds;
  return e;
}
function lookRow(n, words, kind='done', day='2026-11-22', open=false, same='') {
  return [n,day,'2:30 PM',kind,words,words,91,open,same,'Garden diary — Spring'];
}
test('look back preview counts all finds, shows ten verified examples per kind, writes nothing even in live mode', () => {
  const rows = Array.from({length:12}, (_,i) => lookRow(i+1,'I watered flower number '+(i+1)+'.'));
  rows.unshift(lookRow(15,'private: a purple flower.'),lookRow(16,'I picked a lemon.','joy'));
  const e = lookSheet(cEnv({ rows:[] }).setup(), rows);
  const snapshot = () => JSON.stringify([e.gs,e.props,e.sheetWrites,e.fsWrites,e.gemCalls]);
  const before = snapshot(), shown = quiet(() => e.ctx.backfillShow('finds'));
  assert.equal(snapshot(),before);
  assert.equal(shown.done.found,13); assert.equal(shown.done.samples.length,10);
  assert.equal(shown.joy.samples.length,1); assert.doesNotMatch(JSON.stringify(shown), /purple/);
  e.props.CONSOLIDATE_DRY_RUN = 'true';
  assert.match(e.look(),/Dry run/); assert.match(e.undoLook(),/Dry run/);
  assert.equal(e.props.NVB_BATCH,undefined);
  e.finds[0][4] = 'other';
  assert.throws(() => e.ctx.backfillShow('finds'), /column words/);
});
test('look back previews review-only categories and uncertain status separately without guessing a destination', () => {
  const rows = [
    lookRow(1,'I could hang a shelf.','idea','2026-11-19','not sure'),
    lookRow(2,'A wide base is steadier.','lesson'), lookRow(3,'I chose the pine board.','decision'),
    lookRow(4,'I met a neighbor.','person','2026-11-19',true),
    lookRow(5,'I need hinges.','task','2026-11-20',' Not   Sure '),
    lookRow(6,'I need a rake.','task','2026-11-20','maybe'),
    lookRow(7,'I saw a bicycle.','vehicle'), lookRow(8,'I trimmed a branch.','done','2026-11-20',''),
    lookRow(9,'I need a pot.','task','2026-11-20',''),lookRow(10,'I saw a tool.','idea','2026-11-19','???')
  ];
  const e = lookSheet(cEnv({rows:[]}).setup(),rows);
  const snapshot = () => JSON.stringify([e.gs,e.props,e.sheetWrites,e.fsWrites,e.gemCalls]);
  const before = snapshot(), shown = quiet(() => e.ctx.backfillShow('finds'));
  assert.equal(snapshot(),before);
  const by = inCtx(e,"nvbSheet_('finds').by");
  for (const kind of ['idea','lesson','decision','person']) {
    assert.equal(shown[kind].review.count,1);
    assert.equal(shown[kind].review.destination,1);
    assert.equal(shown[kind].samples.length,0);
  }
  assert.equal(shown.idea.review.unsure,1);
  assert.equal(shown.idea.review.both,1);
  assert.deepEqual(Array.from(shown.idea.review.numbers),[1]);
  assert.equal(shown.task.review.count,1); assert.equal(shown.task.review.unsure,1);
  assert.equal(shown.task.review.destination,0);
  assert.equal(by[1].open,null); assert.equal(by[5].open,null);
  assert.equal(by[5].bad,undefined); assert.equal(by[5].kind,'task');
  assert.equal(by[6].bad,'invalid open flag'); assert.equal(by[7].bad,'unknown kind');
  assert.equal(by[9].bad,'missing task status'); assert.equal(by[10].bad,'invalid open flag');
  assert.equal(by[8].bad,undefined);
  assert.doesNotMatch(JSON.stringify(shown),/hang a shelf|neighbor|hinges|bicycle/);
});
test('look back review rows never reach any destination, suppress an open task or authorize another stale one', () => {
  const rows = [
    lookRow(1,'I need to repair the wheel.','task','2026-11-20',true),
    lookRow(2,'I repaired the wheel.','done','2026-11-22','not sure',1),
    lookRow(3,'I need to paint the gate.','task','2026-10-01',true),
    lookRow(4,'I still need to paint the gate.','task','2026-11-22','not sure',3),
    lookRow(5,'I could call the shop.','idea','2026-11-22','not sure'),
    lookRow(6,'When I was little I rode a bicycle.','person'),
    lookRow(7,'Try linseed oil.','lesson'),lookRow(8,'Green is best.','decision'),
    ...['task','event','reminder','question','worry','note','history','win'].map((k,i) =>
      lookRow(i+9,'I painted flower number '+i+'.',k,'2026-11-20','not sure'))
  ];
  const e = lookSheet(cEnv({rows:[]}).setup(),rows);
  const summary = e.look(), state = e.progress();
  assert.deepEqual(e.ledgerObjs().map(r => r.Parent_Task),[rows[0][4]]);
  assert.ok(!e.ledgerObjs()[0].Done);
  assert.deepEqual(state.seen,[1]); assert.deepEqual(state.filed,[1]);
  assert.equal(e.fsWrites.length,0);
  assert.doesNotMatch(JSON.stringify([e.rows(),state]),/linseed|Green is best|painted flower|little I rode/);
  assert.equal(state.counts.task.reasons['no verified recent mention'],1);
  assert.equal(state.counts.task.reasons['open status uncertain'],2);
  assert.equal(state.counts.idea.reasons['destination and open status need review'],1);
  for (const c of Object.values(state.counts)) assert.equal(c.found,c.out+c.there+c.filed);
  assert.equal(e.look(),summary);
  assert.match(e.undoLook(),/1 taken out/);
});
test('look back continues older batch counts and ordering without replaying or skipping a find', () => {
  const e = lookSheet(cEnv({rows:[]}).setup(),[
    lookRow(1,'I need a hand saw.','task','2026-11-20',true),
    lookRow(2,'I cleared a path.','done','2026-11-20','not sure'),
    lookRow(3,'I chose the oak.','decision'),lookRow(4,'I plan to build a gate.','idea')
  ]);
  e.ctx.NVB_PORTION = 1;
  assert.match(e.look(),/1 of 4/); assert.equal(e.ledgerObjs().length,0);
  // The old parser grouped both labels under "other" and sorted the invalid done flag first.
  const old = e.progress();
  old.counts.other = {found:2, filed:0, there:0, out:0, reasons:{}};
  delete old.counts.decision; delete old.counts.idea;
  old.counts.done.reasons = {'invalid open flag':1};
  e.ctx.nvbSave_(old);
  e.ctx.NVB_PORTION = 20;
  assert.match(e.look(),/other 2 found, 0 filed, 0 there already, 2 left out/);
  assert.deepEqual(e.progress().seen,[1]);
  assert.deepEqual(e.ledgerObjs().map(r => r.Parent_Task),['I need a hand saw.']);
});
test('look back requires completion evidence in the original words of a closed task, never its status or summary', () => {
  const uncertain = [
    'I cancelled the flower delivery.', 'Drop the order.', 'I closed the ticket.', 'I abandoned the gate project.',
    'I rescheduled the call.', 'No longer needed.', 'I decided not to shovel.', 'I need to mend the fence.',
    'I almost fixed the fence.', 'I never finished the gate.', 'I finished half the drawing.',
    'Pat fixed the door.', 'Did I send the letter?', 'I thought I sent the letter.', 'I had to send it.',
    'I did nothing.', 'I did part of the repair.', 'I made plans to paint.', 'I finished the stool, I think.'
  ];
  const rows = uncertain.map((text,i) => {
    const r = lookRow(i+1,text,'task','2026-11-20',['no','closed',false,'resolved','done'][i%5]);
    r[5] = 'I finished the task.';
    return r;
  });
  rows.push(lookRow(21,'I fixed the rack','task','2026-11-21',false),
    lookRow(22,'I sent the order','task','2026-11-21',false),
    lookRow(23,'I repaired the garden gate.','task','2026-11-21',false),
    lookRow(24,'I have finished the watercolor.','task','2026-11-21','No'));
  const e = lookSheet(cEnv({rows:[]}).setup(),rows,
    [...uncertain,'What if I fixed the rack tomorrow?', 'I sent the order? I am not sure.', rows.at(-2)[4], rows.at(-1)[4]]);
  const preview = quiet(() => e.ctx.backfillShow('finds'));
  assert.equal(preview.task.review.completion,uncertain.length);
  assert.deepEqual(Array.from(preview.task.samples,x=>x.n),[23,24]);
  e.look(); e.look();
  assert.deepEqual(e.progress().seen,[23,24]);
  assert.deepEqual(e.ledgerObjs().map(r=>r.Parent_Task),rows.slice(-2).map(r=>r[4]));
  assert.ok(e.ledgerObjs().every(r=>r.Done===true));
  assert.match(e.undoLook(), /2 taken out/);
});
test('look back a cancelled task cannot suppress a linked request, a proven completion still can', () => {
  const rows = [
    lookRow(1,'I need a new basin.','task','2026-11-20',true),
    lookRow(2,'I dropped the basin project.','task','2026-11-22','no',1),
    lookRow(3,'I need to book the ferry.','task','2026-11-20',true),
    lookRow(4,'I booked the ferry.','task','2026-11-22',false,3),
    lookRow(5,'I need to clean my blanket.','task','2026-11-20',true),
    lookRow(6,'I washed my blanket.','done','2026-11-22',false,5)
  ];
  const e = lookSheet(cEnv({rows:[]}).setup(),rows);
  e.look(); e.look();
  assert.deepEqual(e.progress().filed,[4,6,1]);
  assert.deepEqual(e.ledgerObjs().map(r=>!!r.Done),[true,true,false]);
  assert.deepEqual(e.ledgerObjs().map(r=>r.Parent_Task),[rows[3][4],rows[5][4],rows[0][4]]);
});
test('look back a done label needs completion evidence in the quote and its source before hiding a request', () => {
  const rows = [
    lookRow(1,'Send an order.','task','2026-11-20',true),
    lookRow(2,'What if I sent it?','done','2026-11-21',false,1),
    lookRow(3,'I need to buy groceries.','completed','2026-11-21',false,1),
    lookRow(4,'I mailed the letter','done','2026-11-21',false,1),
    lookRow(5,'I ordered the parts','done','2026-11-21',false,1),
    lookRow(6,'I bought glue.','done','2026-11-21','yes',1),
    lookRow(7,'I deferred the repair.','finished','2026-11-21',false,1),
    lookRow(8,'I cancelled it.','done','2026-11-21',false,1),
    lookRow(9,'Sent the card.'),lookRow(10,'Ate lunch.'),lookRow(11,'Took a walk.'),
    lookRow(12,'In college I wrote a play.')
  ];
  const sources=rows.map(r=>r[4]);
  sources[3]='What if I mailed the letter tomorrow?'; sources[4]='I ordered the parts?';
  rows[1][5]=rows[2][5]='I sent it.';
  const e=lookSheet(cEnv({rows:[{Parent_Task:rows[5][4]}]}).setup(),rows,sources);
  const shown=quiet(() => e.ctx.backfillShow('finds'));
  assert.deepEqual(Array.from(shown.done.samples,x=>x.n),[9,10,11,12]);
  e.look(); e.look();
  assert.deepEqual(e.progress().seen,[9,10,11,12,1]);
  assert.deepEqual(e.progress().past,[12]);
  assert.deepEqual(e.ledgerObjs().slice(1).map(r=>[r.Parent_Task,!!r.Done]),[
    ['Sent the card.',true],['Ate lunch.',true],['Took a walk.',true],['Send an order.',false]]);
  assert.match(e.undoLook(),/5 taken out/);
});
test('look back rechecks a linked completion counted in an earlier batch portion', () => {
  const rows=[lookRow(1,'I need to send the order.','task','2026-11-20',true),
    lookRow(2,'I sent the order','done','2026-11-22',false,1)];
  const e=lookSheet(cEnv({rows:[{Parent_Task:rows[1][4]}]}).setup(),rows,[rows[0][4],'What if I sent the order?']);
  e.ctx.NVB_PORTION=1; e.look();
  const old=e.progress();
  assert.equal(old.counts.done.there,1);
  assert.deepEqual(old.seen,[]);
  old.seen.push(2);
  e.ctx.nvbSave_(old);
  e.look();
  assert.deepEqual(e.progress().filed,[1]);
  assert.equal(e.ledgerObjs()[1].Parent_Task,rows[0][4]);
});
test('look back only a strictly later linked completion can suppress an open request, even with a shared summary', () => {
  for (const kind of ['done','task']) {
    for (const [day,time,later] of [['2026-11-19','19:00',false],['2026-11-20','09:00',false],
      ['2026-11-20','14:30',false],['2026-11-20','',false],['2026-11-20','15:00',true],['2026-11-21','',true]]) {
      const rows=[lookRow(1,'I need to water the blue flower pot.','task','2026-11-20',true),
        lookRow(2,'I watered the blue flower pot.',kind,day,false,1)];
      rows[0][5]=rows[1][4]; rows[1][2]=time;
      const e=lookSheet(cEnv({rows:[]}).setup(),rows);
      e.ctx.NVB_PORTION=1; e.look(); e.look();
      assert.deepEqual(e.progress().filed,later?[2]:[2,1],kind+' '+day+' '+time);
      assert.deepEqual(e.ledgerObjs().map(r=>!!r.Done),later?[true]:[true,false]);
    }
  }
});
test('look back linked different kinds keep distinct evidence, merging only exact repeats of the same occurrence', () => {
  const rows = [
    lookRow(1,'I repaired the wheel.','done'),
    lookRow(2,'The workshop lends out tools.','note','2026-11-22',false,1),
    lookRow(3,'I felt great on the ride home.','joy','2026-11-22',false,2),
    lookRow(4,'I repaired the wheel.','win','2026-11-22',false,1),
    lookRow(5,'I rode all the way to the lake.','win','2026-11-22',false,3),
    lookRow(6,'I rode all the way to the park.','challenge','2026-11-22',false,5)
  ];
  const e=lookSheet(cEnv({rows:[]}).setup(),rows);
  e.look();e.look();
  assert.deepEqual(e.progress().filed,[1,2,3,5,6],JSON.stringify(e.progress().counts));
  assert.equal(e.progress().counts.win.there,1);
  assert.equal(e.ledgerObjs().length,1);
  assert.deepEqual(e.fsVal('practice_joy_2026_11').entries.filter(x=>x.source==='look-back').map(x=>x.what), [rows[2][4],rows[4][4],rows[5][4]]);
  assert.match(e.undoLook(),/5 taken out/);
});
test('look back ignores a shared summary only for intact, linked different labels and respects later edits', () => {
  for (const changed of [false,true]) {
    const rows = [
      lookRow(1,'I completed the wooden garden gate.','done'),
      lookRow(2,'I appreciated the wooden garden gate.','note','2026-11-22',false,1),
      lookRow(3,'I rode all the way to the lake.','win'),
      lookRow(4,'I rode all the way to the park.','challenge','2026-11-22',false,3)
    ];
    rows[1][5]=rows[0][4];
    const e=lookSheet(cEnv({rows:[]}).setup(),rows);
    e.ctx.NVB_PORTION=3;
    assert.match(e.look(),/3 of 4/);
    assert.deepEqual(e.progress().filed,[1,2,3]);
    if (changed) {
      const key='practice_joy_2026_11', doc=e.fsVal(key);
      const win = doc.entries.find(x => x.source==='look-back');
      win.what=rows[3][4]; win.u++;
      e.fsPut(key,doc);
    }
    e.look();
    assert.deepEqual(e.progress().filed,changed?[1,2,3]:[1,2,3,4]);
    if (changed) {
      assert.match(e.undoLook(), /1 kept/);
      assert.ok(e.fsVal('practice_joy_2026_11').entries.some(x=>x.what===rows[3][4]));
    }
  }
});
test('look back checks days, hours, score, kind, row references and proof before writing. The one brief line and the log balance', () => {
  const rows = [
    lookRow(1,'I dug a hole.'), lookRow(2,'I pruned a rose.','done','2026-09-30'),
    lookRow(3,'I plucked the pears.','done','2026-11-31'), lookRow(4,'I watered a fern.'), lookRow(5,'I planted a cedar.'),
    lookRow(6,'I trimmed a hedge.','recipe'), lookRow(7,'I mowed the lawn.','done','2026-10-08',false,8),
    lookRow(8,'I cut the grass.','done','2026-10-08',false,7), lookRow(9,'I built a gate.'),
    lookRow(10,'I never said this.'), lookRow(11,'private: the other one.'), lookRow(12,'I wrote in my diary.','note')
  ];
  rows[0][1] = Date.parse('2026-10-02') / DAY + 25569; rows[0][2] = 0.5; rows[0][6] = 0;
  rows[3][2] = '25:45'; rows[4][6] = 101; rows[8][6] = 100;
  const e = lookSheet(cEnv({ rows:[] }).setup(), rows, rows.filter(r => r[0] !== 10).map(r => r[4]));
  const summary = e.look(), s = e.progress();
  assert.match(summary,/done 10 found, 2 filed, 0 there already, 8 left out/);
  assert.match(summary,/invalid score/); assert.match(summary,/words not found/);
  assert.equal(e.ledgerObjs()[0].Completed_At,'2026-10-02 12:00');
  assert.equal(e.ledgerObjs()[1].Completed_At,'2026-11-22 14:30');
  for (const c of Object.values(s.counts)) assert.equal(c.found,c.out+c.filed+c.there);
  assert.equal(s.counts.note.filed,1);
  assert.doesNotMatch(JSON.stringify([e.rows(),s]),/the other one|never said/);
  assert.equal(e.rows().at(-1).Went_To,summary);
  const b = inCtx(e,'nwcBrief_(nwcLedger_(), new Date())'), totals = b.lines.filter(x => x.k === 'Look back');
  assert.equal(totals.length,1); assert.match(totals[0].t,/note 1 found, 1 filed/);
  assert.doesNotMatch(totals[0].t,/wrote in my diary|dug a hole/);
  assert.equal(e.look(),summary); assert.equal(e.ledgerObjs().length,2);
  e.advance(DAY+1); assert.equal(inCtx(e,'nvbLine_(new Date())'), undefined);
});
test('look back uses a month and a verified, independent open mention in the last fortnight. The original date wins', () => {
  const rows = [
    lookRow(1,'Buy a pot.','task','2026-10-01',true),lookRow(2,'I still need to buy that pot.','task','2026-11-16',true,1),
    lookRow(3,'Water the roses.','task','2026-10-28',true),lookRow(4,'Pick up boots.','task','2026-10-29',true),
    lookRow(5,'Find a florist.','task','2026-10-12',true),lookRow(6,'still need a florist','task','2026-11-27',true,5),
    lookRow(7,'I might lose my keys.','worry','2026-11-10',false),lookRow(8,'Plant the herbs.','task','2026-10-12',true),
    lookRow(9,'I must plant herbs.','task','2026-11-14',true,8)
  ];
  const e = lookSheet(cEnv({rows:[]}).setup(), rows, rows.filter(r => r[0] !== 6).map(r => r[4]));
  const summary = e.look();
  assert.match(summary,/no verified recent mention 3/); assert.match(summary,/already resolved/);
  assert.match(summary,/another telling/);
  assert.deepEqual(e.ledgerObjs().map(r => r.Parent_Task),['Buy a pot.','Pick up boots.','I must plant herbs.']);
  assert.match(e.ledgerObjs()[0].Comments,/2026-10-01/);
});
test('look back counts existing log, app and Ledger entries and other tellings once. Different numbers count separately', () => {
  const rows = ['Find the pot.','Mend the fence.','I picked a rose.','I repotted cactus number 1.','I repotted cactus number 2.','I repotted cactus number 2.','I changed the second pot.'].map((w,i) => lookRow(i+1,w,i===2?'joy':'done'));
  rows[6][8] = 5;
  const e = lookSheet(cEnv({rows:[{Parent_Task:rows[0][4]}]}).setup(),rows);
  e.gs[e.logId()].tabs.Log.push(['2026-11-22 12:40:00','note','','done',rows[1][4],'Done Log','','filed','','','already']);
  e.fsPut('practice_joy_2026_11',{entries:[{id:'kept',what:rows[2][4],at:'2026-11-22T12:34:00Z'}]});
  const summary = e.look();
  assert.match(summary,/done 6 found, 2 filed, 4 there already/); assert.match(summary,/joy 1 found, 0 filed, 1 there already/);
  assert.match(summary,/already in the log/); assert.match(summary,/already in the Ledger/);
  assert.equal(e.ledgerObjs().length,3);
  assert.match(e.undoLook(),/2 taken out/); assert.deepEqual(e.ledgerObjs().map(r=>r.Parent_Task).filter(Boolean),['Find the pot.']);
  assert.equal(e.rows()[0].Status,'filed'); assert.equal(e.fsWrites.length,0);
  assert.match(e.undoLook(),/No look back/); e.look(); assert.equal(e.ledgerObjs().length,3);
});
test('look back saves through an interruption between the destination and receipt and another before the cursor advances', () => {
  for (const stage of ['nvbReceipt_', 'nvbCount_']) {
    const e = lookSheet(cEnv({rows:[]}).setup(),[lookRow(1,'I tied up the beans.')]);
    const original = e.ctx[stage];
    e.ctx[stage] = () => { throw new Error('interrupted'); };
    assert.throws(e.look,/interrupted/); assert.equal(e.ledgerObjs().length,1);
    assert.equal(e.progress().next,0); assert.equal(e.progress().pending.n,1);
    e.ctx[stage] = original;
    assert.match(e.look(),/1 filed/); assert.equal(e.ledgerObjs().length,1);
    assert.equal(e.rows().filter(r => r.Source === 'Look back #1').length,1);
    assert.equal(e.progress().next,1); assert.match(e.undoLook(),/1 taken out/);
  }
});
test('look back stops safely on a changed Sheet. Even without the Sheet, undo handles a missing receipt', () => {
  const e = lookSheet(cEnv({rows:[]}).setup(),[lookRow(1,'I pulled the weeds.')]);
  const original = e.ctx.nvbReceipt_;
  e.ctx.nvbReceipt_ = () => { throw new Error('stopped'); };
  assert.throws(e.look,/stopped/); e.ctx.nvbReceipt_ = original;
  e.finds[1][4] = 'Different text';
  assert.throws(e.look,/Restore/); delete e.gs.finds;
  assert.match(e.undoLook(),/continue/); assert.match(e.undoLook(),/1 taken out/);
  assert.equal(e.ledgerObjs().filter(r=>r.Parent_Task).length,0);
});
test('look back gets a turn even when every other older source fills its share', () => quiet(() => {
  const e = lookSheet(cEnv({ rows: [], props: { CONSOLIDATE_BUDGET_MINUTES: '80' } }).setup(),
    [lookRow(1, 'I planted the bulbs.'), lookRow(2, 'I watered the seedlings.')]);
  const x = e.ctx, order = [], resume = x.nvbResume_;
  x.NVB_PORTION = 1;
  assert.match(e.look(), /1 of 2/);
  x.nwcRunBrainDump_ = () => order.push('today');
  x.nvbResume_ = () => { assert.ok(x.NWC.older); order.push('import'); resume(); };
  x.nwcReplay_ = x.nwcRunBrainDumpOld_ = x.nwcRunGmailOld_ = () => {
    order.push('older');
    e.advance(x.NWC_STEP_DEADLINE - x.Date.now());
  };
  for (let i = 0; i < 6 && e.props.NVB_BATCH; i++) {
    order.length = 0;
    e.run('runConsolidator');
    assert.equal(order[0], 'today');
    assert.ok(order.includes('older'));
    e.advance(HOUR);
  }
  assert.equal(e.progress().mode, 'done', 'the import advanced despite a full backlog');
  assert.equal(e.ledgerObjs().length, 2);
  assert.ok(!e.props.NVB_BATCH);
}));
test('look back lets new work run first, then continues automatically and reverses a portion at a time', () => {
  const e = lookSheet(cEnv({rows:[]}).setup(),[lookRow(1,'I planted a cherry.'),lookRow(2,'I picked a plum.')]);
  e.ctx.NVB_PORTION = 1;
  assert.match(e.look(),/1 of 2/);
  const order = [], resume = e.ctx.nvbResume_, newer = e.ctx.nwcLoadLog_;
  e.ctx.nwcLoadLog_ = () => { order.push('new'); newer(); };
  e.ctx.nvbResume_ = () => { order.push('older'); resume(); };
  inCtx(e,'NWC_DEADLINE=Date.now()-1; nvbResume_()'); assert.equal(e.progress().next,1);
  order.length = 0;
  quiet(() => e.run('runConsolidator'));
  assert.equal(e.progress().mode,'done',JSON.stringify(e.ctx.NWC.notes));
  assert.ok(order.includes('new') && order.indexOf('older')>order.indexOf('new'));
  assert.equal(e.ledgerObjs().length,2); assert.ok(!e.props.NVB_BATCH);
  assert.match(e.undoLook(),/continue/);
  e.advance(HOUR); quiet(() => e.run('runConsolidator'));
  assert.equal(e.progress().mode,'undone'); assert.ok(!e.props.NVB_TOTALS);
  assert.ok(!e.ledgerObjs().some(r=>r.Parent_Task));
});
test('look back undo withdraws only the imported story, leaves a different telling and respects his edit', () => {
  const e = historyWorld();
  e.tellPast('In 2008 I crossed a hill.'); go(e);
  e.sort = x => ({ n:x.n, part:1, same:x.words.includes('hill')?1:0 });
  lookSheet(e,[lookRow(1,'In 2008 I crossed a hill with a red kite.'),lookRow(2,'In primary school I rode the bus.'),lookRow(3,'In college I painted a wall.')]);
  assert.match(e.look(),/3 filed/);
  later(e);
  assert.ok(e.lines().some(t=>t.includes('red kite')),JSON.stringify(e.lines()));
  assert.ok(e.lines().some(t=>t.includes('rode the bus')));
  e.history().children.find(x=>x.text.includes('painted')).text = 'I left my wording here.';
  assert.match(e.undoLook(),/Undo complete/);
  assert.ok(e.lines().includes('I left my wording here.'));
  assert.ok(e.lines().some(t=>t.includes('crossed a hill.')));
  assert.doesNotMatch(e.lines().join(' '),/red kite|rode the bus/);
  later(e);
  assert.doesNotMatch(e.lines().join(' '),/red kite|rode the bus/);
});
test('look back distinguishes open steps from verified completions, dry runs, missing status and negations', () => {
  const rows = [
    lookRow(1,'I need to water the roses.','task','2026-11-20',true),lookRow(2,'I watered the roses.','done','2026-11-22',false,1),
    lookRow(3,'I need to trim the hedge.','task','2026-11-20',true),lookRow(4,'I trimmed the hedge.','done','2026-11-22',false,3),
    lookRow(5,'I need to call Pat.','task','2026-11-20','')
  ];
  const e = lookSheet(cEnv({rows:[]}).setup(), rows, rows.filter(x=>x[0]!==4).map(x=>x[4]));
  e.gs[e.logId()].tabs.Log.push(['2026-11-22 12:40:00','note','','done',rows[1][4],'Done Log','','dry-run','','','dry']);
  assert.match(e.look(),/missing task status/);
  assert.deepEqual(e.ledgerObjs().map(r=>r.Parent_Task),['I watered the roses.','I need to trim the hedge.']);
  assert.equal(e.ctx.nvbMatch_('I don’t need to take the old rake.','I need to take the old rake.'),false);
});
test('look back accepts a current first-person task reminder, ignores a completion, a stale note and an automatic one', () => {
  for (const [text, at, device, yes] of [
    ['I still need to find the red pot.', '2026-11-23T18:00:00Z', 'phone', true],
    ['I found the red pot.', '2026-11-23T18:00:00Z', 'phone', false],
    ['I still need to find the red pot.', '2026-11-01T18:00:00Z', 'phone', false],
    ['I still need to find the red pot.', '2026-11-23T18:00:00Z', 'auto', false]
  ]) {
    const e = lookSheet(cEnv({rows:[]}).setup(),[lookRow(1,'Find the red pot.','task','2026-10-15',true)]);
    e.fsPut('dump_captures_2026_11',{entries:[{id:'later',at,device:device==='auto'?e.ctx.NWC_DEVICE:device,text}]});
    const summary = e.look();
    assert.equal(e.ledgerObjs().length,Number(yes),summary);
  }
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
