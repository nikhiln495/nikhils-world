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

test('a message Claude wrote for him in the app is laid next to what he sent; one he sent as it was says only that', () => {
  const env = world(), E = (id, text, sent, more) => ({ id, at: '2026-11-29T19:00:00Z', day: '2026-11-29', item: 'row:x', who: 'claude', to: '', text: 'It is for Pat.', u: 1, msg: { to: 'Pat', subject: '', text, ...(sent ? { sent, via: 'WhatsApp', at: '2026-11-29T19:01:00Z' } : {}) }, ...more });
  env.fsPut('brief_talk_2026_11', { month: '2026_11', entries: [E('b1', 'Hi Pat, are you free on Friday for the lantern walk?', 'free friday? lantern walk!'), E('b2', 'The key hangs by the door.', 'The key hangs by the door.'), E('b3', 'Not sent yet', ''), E('b4', 'x y z', 'a b c', { deleted: true })] });
  go(env); const k = kept(env, 'learn'); assert.deepEqual(k.obs.map(o => o.x), ['A text message to a person that Claude wrote for him in the app, and what he sent. The draft: “Hi Pat, are you free on Friday for the lantern walk?” What he sent: “free friday? lantern walk!”']);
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
    const e = env.cal.get(id); if (!e) return { code: 404, body: {} }; if (c.method === 'delete') { e.status = 'cancelled'; return { code: 204, body: '' }; } return { code: 200, body: e };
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

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exitCode = failed ? 1 : 0;
