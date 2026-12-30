// Dec 26, 2026 build (NW Inbox, tools/inbox/Close.gs): what is open closes by itself when it is clear that he worked on it, or how it turned out; the proof stays with it, and he has the last word.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-close-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js, scripts/drive-fake.js). Invented people and entries only.
const assert = require('node:assert/strict');
const D = require('./dec24-drive-test'), { inCtx } = D;
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const HOUR = 3600000, DAY = 24 * HOUR, T0 = Date.parse('2026-11-29T22:30:00Z'), TODAY = 'Sunday, Nov 29, 2026'; // 1:30 PM in Anchorage
const json = (v) => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(v) }] } }], usageMetadata: {} } });
const iso = (ms) => new Date(ms).toISOString();
// env.answer(open: [{ n, k, t }], notes: [{ n, t }], text) → { closed, days }; env.wrong(lines) → numbers the second look takes out.
function world(o = {}) {
  const env = D.world({ ...o, props: { CONSOLIDATE_CLOSE: 'true', ...(o.props || {}) } }), before = env.gemReply; env.asks = []; env.checks = []; env.answer = () => ({ closed: [] }); env.wrong = () => [];
  env.gemReply = (c) => {
    const sys = JSON.stringify(c.body.systemInstruction || {}), text = c.body.contents[0].parts[0].text;
    if (/what is still open for Nikhil/.test(sys)) {
      env.gemCalls.pop(); env.asks.push(text);
      const open = [...text.matchAll(/^#(\d+) (.+?), [A-Z][a-z]{2} \d+, \d+:\d\d [AP]M( \(day\?\))?: (.*)$/gm)].map(m => ({ n: Number(m[1]), k: m[2], day: !!m[3], t: m[4] })), notes = [...text.matchAll(/^\[(\d+)\] (.*)$/gm)].map(m => ({ n: Number(m[1]), t: m[2] }));
      return json(env.answer(open, notes, text));
    }
    if (/Each line has something that was open for a man/.test(sys)) { env.gemCalls.pop(); env.checks.push(text); return json({ wrong: env.wrong(text.split('\n')) }); }
    return before(c);
  };
  env.ctx.setupHandoff(); env.gd.changes.length = 0; return env;
}
const cap = (id, ms, text, more = {}) => ({ id, at: iso(ms), happenedAt: iso(ms), day: iso(ms).slice(0, 10), u: ms, text, tag: 'worry:', status: 'sent', ...more });
const caps = (env, ...list) => env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: list });
const type = (env, ...lines) => { env.setBd([{ h: TODAY }, ...lines]); env.bd.title = 'Brain Dump Nov 2026'; };
const go = (env) => quiet(() => env.go()), later = (env, h) => { env.advance(h * HOUR); go(env); };
const code = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
const get = (env, id) => env.fsVal('dump_captures_2026_11').entries.find(e => e.id === id);
const lines = (env, k) => (env.fsVal('brief_today').lines || []).filter(l => l.k === k), asks = (env, k) => (env.fsVal('brief_today').asks || []).filter(l => !k || l.k === k), closed = (env) => (env.fsVal('brief_today').marked || []).filter(m => m.closed);
const tap = (env, item, answer, value) => { const was = (env.fsVal('brief_answers') || {}).entries || []; env.fsPut('brief_answers', { entries: was.concat([{ id: 'b' + (was.length + 1), at: iso(env.ctx.Date.now()), item, answer, value }]) }); };
const said = (env) => env.fsVal('brief_answers').entries.map(e => e.result);
// The model closes the open thing that matches with the note that matches.
const by = (open, note, more = {}) => (list, notes) => { const o = list.find(x => open.test(x.t)), n = notes.find(x => note.test(x.t)); return { closed: o && n ? [{ n: o.n, how: 'worked on it', notes: [n.n], quote: more.quote || /“(.*)”/.exec(n.t)[1].split(' ').slice(0, 14).join(' '), say: 'you called the plumber', sure: 0.95, ...more }] : [] }; };
const LEAK = 'the pipe under the sink will burst while I am away', CALL = "I called the plumber about the pipe this morning, he comes on Tuesday (from Nikhil's World, 9:10 AM)";

console.log('\n[Worries]');
test('a worry closes when he worked on it: the proof is saved next to it, his words stay as they are, and the brief says it for a day', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL); env.answer = by(/pipe under/, /called the plumber/); go(env);
  const c = get(env, 'd_1'); assert.equal(c.text, LEAK); assert.equal(c.settled.length, 1); const s = c.settled[0]; assert.deepEqual([s.how, s.say, s.day, s.by, s.off], ['worked on it', 'you called the plumber', '2026-11-29', 'consolidator', undefined]); assert.match(s.words, /^I called the plumber about the pipe/); assert.ok(c.u > T0 - 3 * DAY);
  assert.match(env.asks[0], /#\d+ worry, Nov 26, 1:30 PM: the pipe under the sink/); assert.equal(env.checks.length, 1);
  const l = closed(env); assert.equal(l.length, 1); assert.deepEqual([l[0].t, l[0].s, l[0].q], ['worry “the pipe under the sink will burst while I am away”', 'addressed', 'you called the plumber']); assert.equal(lines(env, 'Marked done or closed since yesterday')[0].n, 1);
  assert.ok(!(env.fsVal('brief_today').lines || []).some(x => /pipe under/.test(JSON.stringify(x))), 'the old worry itself stands in no line of the brief');
  assert.match(env.rows().find(r => r.Kind === 'closed').Went_To, /^worry closed \(worked on it, 95% sure\): "the pipe under/);
  later(env, 49); assert.equal(closed(env).length, 0, 'two days later it is gone from the brief'); assert.equal(get(env, 'd_1').settled.length, 1);
});
test('"undo" opens it again: the same proof never closes it a second time, something newer does', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL); env.answer = by(/pipe under/, /plumber/); go(env); tap(env, closed(env)[0].id, 'undo'); later(env, 6);
  assert.deepEqual(said(env), ['open again']); assert.ok(Date.parse(get(env, 'd_1').settled[0].off) > T0); later(env, 6); assert.ok(get(env, 'd_1').settled.every(s => s.off));
  env.advance(HOUR); env.setBd([{ h: 'Monday, Nov 30, 2026' }, "The plumber was here and the pipe is new now (from Nikhil's World, 3:40 AM)", { h: TODAY }, CALL]); env.bd.title = 'Brain Dump Nov 2026'; env.answer = by(/pipe under/, /pipe is new/, { how: 'settled', say: 'the pipe is new' }); later(env, 6);
  assert.deepEqual(get(env, 'd_1').settled.filter(s => !s.off).map(s => s.say), ['the pipe is new']);
});
test('it stays open when the proof is older, is the worry said again, does not stand in the note, or the second look says it is about something else', () => {
  const tries = [
    [cap('d_1', T0 - 1 * HOUR, LEAK), CALL, by(/pipe under/, /plumber/)], // he called before he wrote the worry down
    [cap('d_1', T0 - 3 * DAY, LEAK), "still scared: the pipe under the sink will burst while I am away (from Nikhil's World, 9:10 AM)", by(/pipe under/, /still scared/, { quote: 'the pipe under the sink will burst while I am away' })],
    [cap('d_1', T0 - 3 * DAY, LEAK), CALL, by(/pipe under/, /plumber/, { quote: 'the plumber repaired it yesterday' })],
    [cap('d_1', T0 - 3 * DAY, LEAK), CALL, by(/pipe under/, /plumber/), (l) => l.map((_, i) => i + 1)],
    [cap('d_1', T0 - 3 * DAY, LEAK), CALL, by(/pipe under/, /plumber/, { sure: 0.3 })],
  ];
  tries.forEach(([c, line, answer, wrong], i) => { const env = world(); caps(env, c); type(env, line); env.answer = answer; if (wrong) env.wrong = wrong; go(env); assert.equal(get(env, 'd_1').settled, undefined, 'try ' + i); assert.equal(closed(env).length + asks(env, 'Is this settled?').length, 0, 'try ' + i); });
});
test('several worries in one capture close one by one; a line he marked himself is closed already, and what he wrote later about it is a new worry', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK + '\nI will forget the birthday of my cousin - ADDRESSED\nthe roof is not strong enough for the snow')); type(env, CALL); env.answer = by(/pipe under/, /plumber/); go(env);
  assert.deepEqual([...env.asks[0].matchAll(/^#\d+ worry.*: (.*)$/gm)].map(m => m[1]), [LEAK, 'the roof is not strong enough for the snow']); assert.equal(get(env, 'd_1').settled.length, 1);
  type(env, "A mason looked at the roof, it holds (from Nikhil's World, 2:00 PM)", CALL); env.answer = by(/roof/, /mason/, { say: 'a mason looked at it, it holds' }); later(env, 6); assert.equal(get(env, 'd_1').settled.length, 2);
  assert.ok(!/#\d+ worry.*pipe under/.test(env.asks[env.asks.length - 1]), 'what is closed is not asked about again');
});
test('after two undos even a sure result still asks. Yes and not yet work, and an unanswered question waits two weeks', () => {
  const start = () => {
    const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL);
    inCtx(env, 'NWC = nwcFresh_(); var s = nwzKeep_(); s.undone = [{k:"worry",at:Date.now()},{k:"worry",at:Date.now()}]; nwzSave_(s)');
    env.answer = by(/pipe under/, /plumber/, { sure: 0.95 }); go(env); return env;
  };
  const a = start(), q = asks(a, 'Is this settled?'); assert.equal(q.length, 1); assert.match(q[0].t, /^On Sun, Nov 29 you said “I called the plumber .+”\. Does that settle your worry of Thu, Nov 26\?$/); assert.equal(q[0].more, '“' + LEAK + '”'); assert.deepEqual(q[0].taps, ['yes', 'not yet']); assert.equal(get(a, 'd_1').settled, undefined);
  tap(a, q[0].id, 'yes'); later(a, 1); assert.deepEqual(said(a), ['closed']); assert.equal(get(a, 'd_1').settled[0].sure, 1); assert.equal(asks(a, 'Is this settled?').length, 0);
  tap(a, q[0].id, 'undo', 'b1'); later(a, 1); assert.equal(said(a).at(-1), 'undone'); assert.ok(get(a, 'd_1').settled[0].off);
  const d = start(); tap(d, q[0].id, 'not yet'); later(d, 1); assert.equal(asks(d, 'Is this settled?').length, 0);
  tap(d, q[0].id, 'undo', 'b1'); later(d, 1); assert.equal(asks(d, 'Is this settled?').length, 1);
  const b = start(); tap(b, asks(b, 'Is this settled?')[0].id, 'not yet'); later(b, 1); assert.deepEqual(said(b), ['stays open']); type(b, "The plumber called me back, he brings the part (from Nikhil's World, 3:00 PM)", CALL); b.answer = by(/pipe under/, /brings the part/, { sure: 0.6 }); later(b, 6); assert.equal(asks(b, 'Is this settled?').length, 0, 'he is not asked again');
  const c = start(); later(c, 24); assert.equal(asks(c, 'Is this settled?').length, 1, 'it still waits a day later'); assert.equal(lines(c, 'Is this settled?').length, 0, 'and never stands between what he has to do'); later(c, 24 * 14); assert.equal(asks(c, 'Is this settled?').length, 0);
});
test('private lines, what he says he can\'t talk about, words about dying or hurting himself and the union stay out. Work can be checked', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, 'private: the ladder is hidden in the shed'), cap('d_2', T0 - 3 * DAY, "there is something about the trip I can't talk about"), cap('d_3', T0 - 3 * DAY, 'sometimes I want to die and nobody would notice'), cap('d_4', T0 - 3 * DAY, 'the ASMP mentee list is wrong again'), cap('d_5', T0 - 3 * DAY, LEAK), cap('d_6', T0 - 3 * DAY, 'I fear the union vote')); type(env, CALL); go(env);
  assert.deepEqual([...env.asks[0].matchAll(/^#\d+ worry.*: (.*)$/gm)].map(m => m[1]), ['the ASMP mentee list is wrong again', LEAK]);
});
test('who said it is one thing, what it shows is another: an office can close his thing; when it is about somebody else\'s, it stays open and nobody asks him', () => {
  const run = (quote, wrong) => {
    const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); // the mail was read in the run before: its row in the log
    env.gs[env.logId()].tabs.Log.push(['2026-11-29 12:40:00', 'email', '', 'done', quote, 'check: from someone else', '0.9', 'check', '', '', 'gmail:x1:done:1', '']); env.answer = by(/pipe under/, /the pipe/, { how: 'settled', say: 'the pipe is repaired' }); if (wrong) env.wrong = (l) => l.map((_, i) => i + 1); go(env); return env;
  };
  const his = run('We repaired the pipe under your sink today, all is dry.'), s = get(his, 'd_1').settled; assert.equal(his.asks.length, 1); assert.deepEqual([s.length, s[0].say, s[0].words], [1, 'the pipe is repaired', ''], 'closed, and the office\'s words are not saved as his');
  assert.match(his.checks[0], /not his words/); const other = run('We repaired the pipe under the sink of my own flat today.', true); assert.equal(get(other, 'd_1').settled, undefined); assert.equal(asks(other).length, 0);
  assert.match(code('tools/inbox/Close.gs'), /somebody else paid their rent, he did not pay his/);
});
test('a worry kept in somebody else\'s words is told as theirs; an AI\'s words are nobody\'s worry; his own are his', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, 'the boat race will go wrong', { words: 'Jo' }), cap('d_2', T0 - 3 * DAY, 'the answer may be wrong here', { words: 'ai' }), cap('d_3', T0 - 3 * DAY, LEAK, { words: 'mine' })); type(env, CALL); go(env);
  assert.match(env.asks[0], /#\d+ worry \(in the words of Jo\), Nov 26, 1:30 PM: the boat race/); assert.match(env.asks[0], /#\d+ worry, Nov 26, 1:30 PM: the pipe under/); assert.ok(!/the answer may be wrong/.test(env.asks[0]));
});

// The author of a note and the person whose step it proves are separate. These tests let both models
// make the same mistake, so the source checks have to do their own part.
const evidence = (env, quote, id = 'm1', at = '2026-11-29 12:40:00') =>
  env.gs[env.logId()].tabs.Log.push([at, 'email', '', 'done', quote, 'check: from someone else', '0.9', 'check', '', '', 'gmail:' + id + ':done:1', '']);
const state = (env) => JSON.parse(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwzKeep_())'));
const RENT = 'I am afraid the rent transfer will bounce';
test('his own plans and unsuccessful payments do not settle a worry. A payment followed by a different plan can', () => {
  const paid = quote => {
    const env = world(); caps(env, cap('r', T0 - DAY, RENT));
    type(env, quote + " (from Nikhil's World, 9:10 AM)");
    env.answer = by(/rent transfer/, /rent/, { quote, how: 'settled' }); go(env);
    return !!get(env, 'r').settled;
  };
  for (const text of ['I did not pay the rent.', 'My rent is unpaid.', 'I plan to pay the rent next week.']) assert.equal(paid(text), false, text);
  assert.ok(paid('I paid the rent.'));
  assert.ok(paid('I paid the rent and I will buy a bucket.'));
});
test('rent and a booking can be confirmed by the office. A different person, an unrelated note and an unsuccessful payment prove nothing', () => {
  const run = (quote, worry = RENT) => {
    const env = world(); caps(env, cap('r', T0 - DAY, worry)); evidence(env, quote);
    env.answer = by(/rent transfer|appointment/, /his mail/, { quote, how: 'settled', say: 'payment received' }); go(env);
    return get(env, 'r').settled;
  };
  for (const q of ['Your rent payment was received.', 'We received your payment.', 'The rent transfer cleared.', 'Payment from Nikhil received.']) assert.equal(run(q)?.[0].how, 'settled', q);
  for (const q of ['I paid my rent.', 'I paid my rent for you to see.', 'Jo paid the rent.', 'You know, I paid my rent, Nikhil.', 'We paid the rent.', 'Your payment was not successful.', 'Will your payment go through?', 'We will process your payment.', 'The delivery is complete.']) assert.equal(run(q), undefined, q);
  assert.equal(run('Your appointment is confirmed.', 'I worry about getting an appointment this month')?.[0].how, 'settled');
});
test('work mail and finished work steps can settle a worry. Their text never joins the facts, the app mark or the brief', () => {
  const task = 'Return the ASMP register for teacher Lilac';
  const env = world({ rows: [{ Done: true, Bucket: 'Work', Domain: 'Work', Parent_Task: task, Step_Action: task, Completed_At: '2026-11-29 10:30' }] });
  caps(env, cap('w', T0 - DAY, 'I worry about ASMP teacher Lilac and her missing register'));
  evidence(env, 'We received your ASMP register for teacher Lilac.');
  let facts = ''; const before = env.gemReply; env.gemReply = c => {
    if (/short list of what is true now/.test(JSON.stringify(c.body.systemInstruction || {}))) { facts += c.body.contents[0].parts[0].text; return json({ changes: [] }); }
    return before(c);
  };
  type(env, 'I fixed my old umbrella');
  env.answer = by(/register/, /his mail/, { how: 'settled', say: 'the office has the register for Lilac' }); go(env);
  assert.match(env.asks[0], /his task list · finished · Return the ASMP register/);
  assert.match(env.asks[0], /his mail · not his words, done · “We received your ASMP/);
  assert.match(facts, /umbrella/); assert.doesNotMatch(facts, /ASMP|Lilac/);
  assert.deepEqual([get(env, 'w').settled[0].say, get(env, 'w').settled[0].words], ['settled', '']);
  assert.doesNotMatch(JSON.stringify(env.fsVal('brief_today')), /ASMP|Lilac|register/);
  const plan = JSON.parse(env.rows().find(r => r.Kind === 'closed').Plan);
  assert.equal(plan.was, null); assert.match(plan.proof[0].words, /ASMP/); assert.equal(plan.proof[0].src, 'his mail');
  tap(env, closed(env)[0].id, 'undo'); later(env, 1); assert.ok(get(env, 'w').settled[0].off);
});
test('later passes retain work flags even when a Gmail id gives the time and the words alone look personal', () => {
  for (const flag of ['source', 'item', 'personal']) {
    const env = world(), quote = 'Your rent payment arrived at Mori.', say = 'Mori received your payment';
    caps(env, cap('r', T0 - DAY, RENT)); go(env);
    const at = T0 + HOUR, id = at.toString(16) + '12345';
    evidence(env, quote, id, '2026-11-29 14:40:00');
    env.gs[env.logId()].tabs.Log.at(-1)[11] = JSON.stringify({ u: { own: false, work: flag === 'source', when: iso(at) }, it: { is_work: flag === 'item' } });
    env.answer = by(/rent transfer/, /his mail/, { quote, how: 'settled', say }); later(env, 6);
    const personal = flag === 'personal', mark = get(env, 'r').settled[0];
    assert.equal(mark.say, personal ? say : 'settled');
    assert.equal(closed(env)[0].q, personal ? say : undefined);
    assert.equal(JSON.parse(env.rows().find(r => r.Kind === 'closed').Plan).proof[0].work, !personal);
    const facts = inCtx(env, 'NWC=nwcFresh_(); nwcLoadLog_(); nwyNotes_({ to:Date.now(), seen:[] },new Date())');
    assert.equal(facts.some(n => n.text.includes('Mori')), personal);
  }
});
test('after two undos a work hint stays private even when a personal note supports it', () => {
  for (const work of [true, false]) {
    const env = world(), first = 'Your rent transfer arrived at Mori.', next = 'Your payment was received.';
    caps(env, cap('r', T0 - DAY, RENT));
    inCtx(env, 'NWC=nwcFresh_(); var s=nwzKeep_(); s.undone=[{k:"worry",at:Date.now()},{k:"worry",at:Date.now()}]; nwzSave_(s)');
    evidence(env, first);
    const log = env.gs[env.logId()].tabs.Log;
    log.at(-1)[11] = JSON.stringify({ u: { own: false, work, when: iso(T0 - HOUR) } });
    env.answer = by(/rent transfer/, /his mail/, { quote: first, sure: 0.6, how: 'settled' }); go(env);
    assert.equal(Object.values(state(env).hints)[0].work, work);
    log.push(['2026-11-29 14:40:00', 'WhatsApp', '', 'done', next, 'check: from someone else', '0.9', 'check', '', '', 'chat:x1:done:1',
      JSON.stringify({ u: { own: false, speaker: 'Landlord', when: iso(T0 + HOUR) } })]);
    env.answer = by(/rent transfer/, /WhatsApp/, { quote: next, sure: 0.6, how: 'settled', say: 'Mori received your payment' }); later(env, 6);
    assert.match(env.checks.at(-1), /supporting note.*Mori/);
    assert.equal(asks(env, 'Is this settled?').length, work ? 0 : 1);
    if (work) assert.doesNotMatch(JSON.stringify(env.fsVal('brief_today')), /Mori/);
  }
});
test('news of the owner of a worry counts, his own news does not. Even a confident model cannot share the owner’s details', () => {
  for (const [quote, done] of [['I paid my rent this morning', false], ['Jo paid the rent before noon', true]]) {
    const env = world(); caps(env, cap('j', T0 - DAY, RENT, { words: 'Jo' })); type(env, quote);
    env.answer = by(/rent transfer/, /paid/, { quote, how: 'settled', say: 'Jo paid the rent' }); go(env);
    assert.equal(!!get(env, 'j').settled, done, quote);
    assert.doesNotMatch(JSON.stringify([get(env, 'j').settled, env.fsVal('brief_today')]), /Jo|rent/);
  }
});
test('his answer must immediately follow the assistant. Only his answer is the proof. An offer and a list alone do nothing', () => {
  const run = (question, reply, quote) => {
    const env = world(); caps(env, cap('a', T0 - DAY, LEAK));
    type(env, 'Sunday, Nov 29, 2026, Personal Support chat (verbatim)', '9:30 AM Nikhil: I need help with the sink', '9:31 AM Claude: ' + question, ...(reply ? ['9:32 AM Nikhil: ' + reply] : []));
    env.answer = by(/pipe under/, /assistant, context only/, { quote, say: 'you checked the pipe' }); go(env); return env;
  };
  const list = '1. Check the pipe. 2. Call the plumber.';
  for (const [question, reply] of [[list, 'done'], ['Did you check the pipe?', 'yes']]) {
    const env = run(question, reply, reply);
    assert.match(env.asks[0], /assistant, context only: .*pipe/); assert.match(env.checks[0], /assistant, context only: .*pipe/);
    assert.equal(get(env, 'a').settled[0].words, reply);
  }
  for (const [question, reply, quote] of [[list, '', 'Check the pipe'], [list, 'done', 'Check the pipe'], ['Would you like me to check the pipe?', 'yes', 'yes'], ['private: did you check the pipe?', 'yes', 'yes']]) {
    const env = run(question, reply, quote); assert.equal(get(env, 'a').settled, undefined); assert.doesNotMatch(env.asks.join(''), /private:/);
  }
});
test('a half hint waits quietly until an independent source agrees. Its proof and both sources survive a restart and undo', () => {
  const env = world(); caps(env, cap('w', T0 - 3 * DAY, LEAK)); type(env, CALL);
  env.answer = by(/pipe under/, /called the plumber/, { sure: 0.6 }); go(env);
  assert.equal(get(env, 'w').settled, undefined); assert.equal(asks(env).length, 0);
  const hint = Object.values(state(env).hints)[0];
  assert.match(hint.words, /called the plumber/); assert.equal(hint.src, 'Brain Dump'); assert.ok(hint.by > T0 - DAY);
  later(env, 6); assert.equal(env.asks.length, 1, 'time alone did not trigger another look');
  type(env, "The pipe got some attention (from Nikhil's World, 6:20 PM)", CALL);
  env.answer = by(/pipe under/, /some attention/, { sure: 0.55 }); later(env, 6);
  assert.match(env.asks.at(-1), /supporting note, Nov 29.*Brain Dump.*called the plumber/);
  assert.equal(get(env, 'w').settled, undefined); assert.equal(asks(env).length, 0);
  const quote = 'Your plumber visit took place yesterday';
  evidence(env, quote, 'm1', '2026-11-30 00:40:00'); env.answer = by(/pipe under/, /his mail/, { quote, sure: 0.6 }); later(env, 6);
  assert.match(env.checks.at(-1), /his mail.*supporting note, Nov 29.*Brain Dump.*called the plumber/);
  assert.ok(get(env, 'w').settled); assert.equal(Object.keys(state(env).hints).length, 0);
  const plan = JSON.parse(env.rows().find(r => r.Kind === 'closed').Plan); assert.deepEqual(plan.proof.map(p => p.src), ['his mail', 'Brain Dump']);
  tap(env, closed(env)[0].id, 'undo'); later(env, 1); assert.ok(get(env, 'w').settled[0].off);
  evidence(env, quote, 'copy', '2026-11-30 09:40:00'); env.answer = by(/pipe under/, /his mail/, { quote, sure: 0.99 }); later(env, 24);
  assert.ok(get(env, 'w').settled[0].off); assert.equal(asks(env).length, 0);
});
test('two independent hints in one run count together only if the careful look agrees, including across portions', () => {
  for (const part of [16000, 60]) for (const veto of [true, false]) {
    const env = world(); caps(env, cap('w', T0 - DAY, LEAK)); type(env, CALL); evidence(env, 'Your plumber visit went ahead');
    inCtx(env, 'NWZ_PART = ' + part);
    env.answer = (o, notes) => {
      const pipe = o.find(x => /pipe under/.test(x.t)), found = notes.filter(x => /plumber/.test(x.t));
      return { closed: pipe && found.length ? [{ n: pipe.n, how: 'worked on it', notes: found.map(x => x.n), quote: /his mail/.test(found[0].t) ? 'Your plumber visit went ahead' : 'I called the plumber', say: 'the plumber looked at it', sure: 0.6 }] : [] };
    };
    env.wrong = lines => veto && /supporting note/.test(lines[0]) ? [1] : []; go(env);
    assert.equal(!!get(env, 'w').settled, !veto); assert.equal(asks(env).length, 0);
  }
});
test('a stop after the app write and before the log is recovered once with its undo. A stop before the write leaves the proof for retry', () => {
  for (const after of [true, false]) {
    const env = world(); caps(env, cap('w', T0 - DAY, LEAK)); type(env, CALL); env.answer = by(/pipe under/, /called the plumber/);
    inCtx(env, 'var finishWas = nwzFinish_, stageWas = nwcFsWrite_; ' + (after ? 'nwzFinish_ = function () { throw new Error("stop"); }' : 'nwcFsWrite_ = function (k,s,f) { if (k.indexOf("dump:captures") !== 0) return stageWas(k,s,f); f(nwcFsGet_(k)); throw new Error("stop"); }'));
    go(env); assert.equal(!!get(env, 'w').settled, after);
    inCtx(env, 'nwzFinish_ = finishWas; nwcFsWrite_ = stageWas'); later(env, 1);
    assert.equal(env.rows().filter(r => r.Kind === 'closed').length, 1); assert.equal(closed(env).length, 1);
    tap(env, closed(env)[0].id, 'undo'); later(env, 1); assert.ok(get(env, 'w').settled[0].off);
  }
});

const ledger = (task, quote, verdict = 'yes') => {
  const env = world({ rows: [{ Done: false, Parent_Task: task, Step_Action: task, Step_Num: 'Step 1', Domain: 'Personal', Bucket: '5. Personal' }] });
  const before = env.gemReply; env.taskCheck = [];
  env.gemReply = c => {
    if (/about to be marked as finished/.test(JSON.stringify(c.body.systemInstruction || {}))) {
      env.taskCheck.push(c.body.contents[0].parts[0].text); return json({ finished: verdict });
    }
    return before(c);
  };
  env.say(new RegExp(quote.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&')), [require('./consolidate-test').item({ kind: 'done', quote, title: task, what: task, match_tasks: [task], said: 'proof', done_by: 'me', confidence: 0.97 })]);
  return env;
};
const chat = (task, quote, verdict, before = 'Here is the atlas file') => {
  const env = ledger(task, quote, verdict);
  env.gd.folder('foChats', 'Chats'); env.gd.put({ id: 'chat1', name: 'WhatsApp Chat - Jo.txt', parent: 'foChats', mime: 'text/plain',
    text: '[11/29/26, 10:02:00] Nikhil: ' + before + '\n[11/29/26, 10:03:00] Jo: ' + quote + '\n' });
  go(env); return env;
};
test('a friend acknowledges his file. The task closes with undo, the friend’s words stay out of the brief and the same proof cannot finish it twice', () => {
  const task = 'Send the atlas to Jo', quote = 'Got it, thanks!', env = chat(task, quote);
  assert.equal(env.ledgerObjs()[0].Done, true); assert.match(env.taskCheck[0], /Said to him by Jo.*Got it, thanks!/);
  assert.match(env.taskCheck[0], /His preceding message: Here is the atlas file/);
  const row = env.rows().find(r => r.Kind === 'done'); assert.equal(row.Quote, quote);
  assert.equal(JSON.parse(row.Plan).u.speaker, 'Jo'); assert.match(env.ledgerObjs()[0].Comments, /From WhatsApp.*Got it/);
  const b = env.fsVal('brief_today'); assert.doesNotMatch(JSON.stringify(b), /Got it/); tap(env, b.marked[0].id, 'undo'); later(env, 1);
  assert.equal(env.ledgerObjs()[0].Done, false); assert.equal(env.ledgerObjs()[0].Completed_At, '');
  // The same words, read again in a different source with a fresh item id.
  env.ctx.turnsForTest = [{ t: quote, by: 'other', name: 'Jo', at: new Date(T0 + HOUR), id: 'other-copy' }];
  inCtx(env, 'NWC = nwcFresh_(); nwcLoadLog_(); nwcReadLedger_(); nwcHandleUnit_(nwdUnit_({id:"f",name:"Talk",modifiedTime:new Date().toISOString()}, {label:"Recorded talk",labels:true,talk:true,chat:true}, turnsForTest)); nwcFlush_()'); assert.equal(env.ledgerObjs()[0].Done, false); assert.equal(env.ledgerObjs().length, 1);
  assert.ok(env.rows().some(r => /reopened this after the same words/.test(r.Went_To)));
  for (const veto of ['no', 'unsure', '']) assert.equal(chat(task, quote, veto).ledgerObjs()[0].Done, false);
  assert.equal(chat('Send the atlas to Pat', quote).ledgerObjs()[0].Done, false, 'Jo cannot confirm a delivery to Pat');
  assert.equal(chat('Pay the rent', quote).ledgerObjs()[0].Done, false);
  assert.equal(chat('Send a map to Pat', quote, 'yes', 'How was your day?').ledgerObjs()[0].Done, false);
  for (const before of ['I will send the atlas later.', 'Here is the unrelated recipe for rice.', 'I did not send the atlas.'])
    assert.equal(chat(task, quote, 'yes', before).ledgerObjs()[0].Done, false, before);
});
test('the Ledger tick made from a chat cannot corroborate that same chat', () => {
  const env = chat('Send the atlas to Jo', 'Got it, thanks!');
  const notes = inCtx(env, 'nwyNotes_({ proof:true, seen:[] },new Date())');
  const tick = notes.find(x => x.src === 'his task list' && /atlas/.test(x.text));
  assert.equal(tick.origin, 'WhatsApp');
  env.ctx.tick = tick;
  assert.equal(inCtx(env, 'nwzTogether_(tick, {src:"WhatsApp", h:"another", words:"Got it, thanks!"})'), false);
});
test('the work flag follows an automatic Ledger tick and the context of a short reply', () => {
  const env = chat('Send the atlas to Jo', 'Got it, thanks!');
  const read = proof => inCtx(env, 'nwyNotes_({ proof:' + proof + ', seen:[] }, new Date())');
  const tick = proof => read(proof).find(x => x.src === 'his task list' && /atlas/.test(x.text));
  assert.equal(tick(true).work, false); assert.ok(tick(false));
  inCtx(env, 'nwcMarks_().find(function (m) { return m.src === "WhatsApp"; }).w = 1');
  assert.equal(tick(true).work, true); assert.ok(!tick(false));
  inCtx(env, 'NWC.nowKept = [{ a: Date.now(), s: "WhatsApp", t: "Got it, thanks!", turn: 1, by: "Jo", before: "Sent you the ASMP atlas." }]');
  assert.equal(read(true).find(x => x.before && x.before.includes('ASMP')).work, true);
});
test('confirmation in chat proves payment. Even two optimistic models cannot turn a request, failed payment or another person’s rent into his payment', () => {
  const task = 'Pay the rent';
  for (const q of ['Your rent payment arrived', 'We received your rent payment', 'Rent payment confirmed']) {
    const env = chat(task, q); assert.equal(env.ledgerObjs()[0].Done, true, q + ': ' + JSON.stringify(env.rows())); assert.equal(env.taskCheck.length, 1);
  }
  for (const q of ['Sam paid rent', 'I paid my rent', 'I paid my rent for you to see', 'You know I paid my rent', 'Have you paid the rent', 'Did you pay your rent?', 'Have you paid your rent?', 'Your payment was not successful', 'You should have paid the rent', 'Your payment will be confirmed tomorrow', 'Please mark your rent as paid']) {
    const env = chat(task, q); assert.equal(env.ledgerObjs()[0].Done, false, q); assert.equal(env.ledgerObjs().length, 1);
  }
});
test('an assistant’s list becomes context only for his direct answer, never any other task, and yes must be about completion', () => {
  const task = 'Send the atlas to Jo';
  const run = (question, answer) => {
    const env = ledger(task, answer || 'Send the atlas to Jo');
    type(env, 'Sunday, Nov 29, 2026, Personal Support chat (verbatim)', '9:30 AM Nikhil: I need help with my list', '9:31 AM Claude: ' + question, ...(answer ? ['9:32 AM Nikhil: ' + answer] : [])); go(env); return env;
  };
  const list = '1. Send the atlas to Jo. 2. Check the mail.';
  for (const [q, a] of [[list, 'done'], ['Did you send the atlas to Jo?', 'yes'], [list, 'DONE, sent']]) {
    const env = run(q, a); assert.equal(env.ledgerObjs()[0].Done, true);
    assert.match(env.taskCheck[0], /He said this to: .*atlas/);
  }
  for (const [q, a] of [[list, ''], ['Did you forget to send the atlas to Jo?', 'yes'], ['Did you fail to send the atlas to Jo?', 'yes'], ['Should I send the atlas to Jo?', 'yes'], ['Did you consider sending the atlas to Jo?', 'yes'], ['1. Check the mail. 2. Send the atlas to Jo.', 'done'], ['Did you wash the bike?', 'yes'], ['Water the plant', 'done']]) assert.equal(run(q, a).ledgerObjs()[0].Done, false, q);
});
test('a recorded conversation can prove an appointment, in its speaker’s words, even in a batch without his voice. Facts get only his words', () => {
  const task = 'Book the dentist appointment', quote = 'Your dentist appointment is confirmed', env = ledger(task, quote);
  caps(env, cap('a', T0 - DAY, 'I might miss the dentist appointment'));
  const segs = [{ t: quote, by: 'other', name: 'Office', at: new Date(T0 - HOUR), id: 'rec1' }];
  env.ctx.turnsForTest = segs;
  inCtx(env, 'NWC = nwcFresh_(); nwcLoadLog_(); nwcReadLedger_(); nwcHandleUnit_(nwdUnit_({id:"f",name:"Talk",modifiedTime:new Date().toISOString()}, {label:"Recorded talk",labels:true,talk:true,chat:true}, turnsForTest)); nwcFlush_()');
  assert.equal(env.ledgerObjs()[0].Done, true); assert.match(env.taskCheck[0], /Said to him by Office/);
  env.answer = by(/dentist/, /not his words, Office/, { quote, how: 'settled', say: 'your appointment is confirmed' }); go(env);
  assert.match(env.asks[0], /Recorded talk · not his words, Office/); assert.match(env.checks[0], /not his words, Office/);
  assert.equal(get(env, 'a').settled[0].words, '');
  const facts = D.calls(env).filter(x => /The list as it is \(id, topic/.test(x)); assert.ok(facts.length);
  assert.doesNotMatch(facts.join(''), /Office|Your dentist appointment is confirmed/);
});
test('a long set of hints, undo and the cursor survive the cell limit in one update', () => {
  const env = world();
  const round = inCtx(env, 'NWC = nwcFresh_(); var k = nwzKeep_(); k.at = 77; for (var x=0;x<320;x++) k.hints["w:"+x]={words:"the notes about the roof ".repeat(10), src:"Drive", by:1234}; nwzSave_(k); NWC = nwcFresh_(); k = nwzKeep_(); k.at=78; nwzSave_(k); NWC=nwcFresh_(); [nwzKeep_().at, Object.keys(nwzKeep_().hints).length].join()');
  assert.equal(round, '78,320');
});

console.log('\n[Predictions]');
const pred = (id, ms, text, more = {}) => ({ id, at: iso(ms), happenedAt: iso(ms), time: '13:30', practiceId: 'prediction-log', prediction: text, before: 6, source: 'app-predict', u: ms, ...more });
const preds = (env, day, ...list) => env.fsPut('practice_log_2026_11_' + day, { date: '2026-11-' + day, entries: list });
const P = (env, day = '26') => env.fsVal('practice_log_2026_11_' + day).entries[0];
test('a prediction gets what really happened, the usual way; "undo" lets it wait again', () => {
  const env = world(); preds(env, '26', pred('e_1', T0 - 3 * DAY, 'nobody will laugh at my speech')); type(env, "They laughed so hard at my speech that I had to stop twice (from Nikhil's World, 9:10 AM)"); env.answer = by(/nobody will laugh/, /laughed so hard/, { how: "didn't", say: 'they laughed so hard that you had to stop' }); go(env);
  assert.deepEqual([P(env).result, P(env).outcome.slice(0, 30)], ["didn't", 'They laughed so hard at my spe']); const l = closed(env)[0]; assert.deepEqual([l.t, l.s, l.q], ['prediction “nobody will laugh at my speech”', 'it did not come true', 'they laughed so hard that you had to stop']);
  tap(env, l.id, 'undo'); later(env, 1); assert.equal(P(env).result, undefined); assert.equal(P(env).outcome, undefined); assert.deepEqual(said(env), ['open again']);
});
test('a work prediction can be settled and undone. Only its result and day reach the app, a private one stays out', () => {
  const env = world();
  preds(env, '26', pred('work_1', T0 - 3 * DAY, 'the ASMP register will be accepted', { work: true }), pred('hidden', T0 - 3 * DAY, 'the orange ledger will be accepted', { private: true }));
  evidence(env, 'Your submission passed the ASMP review');
  env.answer = by(/ASMP register/, /his mail/, { how: 'came true', say: 'your ASMP register was accepted' }); go(env);
  assert.match(env.asks[0], /ASMP register/); assert.doesNotMatch(env.asks[0], /orange ledger/);
  assert.equal(P(env).result, 'came true'); assert.equal(P(env).outcome, 'settled on 2026-11-29');
  assert.doesNotMatch(JSON.stringify([P(env).edits, P(env).outcomeConsolidator, env.fsVal('brief_today')]), /ASMP|register/);
  assert.match(JSON.parse(env.rows().find(r => r.Kind === 'outcome').Plan).proof[0].words, /ASMP review/);
  tap(env, closed(env)[0].id, 'undo'); later(env, 1);
  assert.equal(P(env).result, undefined); assert.equal(P(env).outcome, undefined);
});
test('a new fear about it is no outcome, and "worked on it" is none either', () => {
  for (const more of [{ how: 'worked on it' }, { how: 'partly', quote: 'what if nobody laughs' }]) {
    const env = world(); preds(env, '26', pred('e_1', T0 - 3 * DAY, 'nobody will laugh at my speech')); type(env, "what if nobody laughs and I just stand there (from Nikhil's World, 9:10 AM)"); env.answer = by(/nobody will laugh/, /what if/, more); go(env); assert.equal(P(env).result, undefined, JSON.stringify(more));
  }
});
test('a question or being scared of it is no outcome, wherever it was said', () => {
  const env = world(), bad = ['and how will the speech go now?!', 'I am so scared of the speech', "still afraid that nobody laughs", 'and what if they boo?'], good = ['They laughed. What a day!', 'it was fine, I was scared for nothing', 'nobody came?! No, all of them came.'];
  assert.deepEqual(bad.concat(good).map(t => inCtx(env, 'nwiPredHypothetical_(' + JSON.stringify(t) + ',' + JSON.stringify(t) + ')')), [true, true, true, true, false, false, false]);
});
test('Undo reverses the outcome and the decision to wait, each by the original tap, even after the hourly check', () => {
  const env = world(); preds(env, '28', pred('e_1', T0 - DAY, 'the party on Saturday will be awkward'), pred('e_2', T0 - DAY + 1000, 'the soup on Friday will be cold')); type(env, 'the lamp in the hall is new');
  env.answer = (open) => ({ closed: [], days: open.filter(o => /party|soup/.test(o.t)).map(o => ({ n: o.n, day: '2026-11-28' })) }); go(env);
  const outcome = () => env.fsVal('practice_log_2026_11_28').entries[0];
  tap(env, 'went:e_1', 'partly'); tap(env, 'went:e_2', "don't know yet"); later(env, 1);
  assert.equal(outcome().result, 'partly'); assert.equal(asks(env, 'How did it go?').length, 0);
  tap(env, 'went:e_1', 'undo', 'b2'); later(env, 1); assert.equal(outcome().result, 'partly', 'a different tap cannot take it back');
  tap(env, 'went:e_1', 'undo', 'b1'); tap(env, 'went:e_2', 'undo', 'b2'); later(env, 1);
  assert.deepEqual(said(env).slice(-2), ['undone', 'undone']);
  assert.equal(outcome().result, undefined); assert.equal(outcome().outcome, undefined);
  assert.ok(asks(env, 'How did it go?').some(q => q.id === 'went:e_2'));
});
test('Undo of the prediction answer cannot overwrite a later correction in the private log', () => {
  const env = world(); preds(env, '28', pred('e_1', T0 - DAY, 'the party on Saturday will be awkward')); type(env, 'the lamp in the hall is new');
  env.answer = open => ({ closed: [], days: open.map(o => ({ n:o.n, day:'2026-11-28' })) }); go(env);
  tap(env, 'went:e_1', 'partly'); later(env, 1);
  const log = env.gs[env.logId()].tabs.Log.find(r => r[3] === 'outcome');
  log[8] = 'my words';
  tap(env, 'went:e_1', 'undo', 'b1'); later(env, 1);
  assert.equal(said(env).at(-1), 'a later change was kept');
  assert.equal(log[8], 'my words'); assert.equal(P(env, '28').result, 'partly');
});

test('when the day of a prediction is over, the brief asks how it went: all of them wait there, the newest first, and the tap is the outcome', () => {
  const env = world(); preds(env, '28', pred('e_1', T0 - DAY, 'the party on Saturday will be awkward'), pred('e_2', T0 - DAY + 1000, 'I will be late for the train on Friday'), pred('e_3', T0 - DAY + 2000, 'one day the roof falls on me'), pred('e_4', T0 - DAY + 3000, 'the soup on Friday will be cold')); type(env, 'the lamp in the hall is new');
  env.answer = (open) => ({ closed: [], days: open.filter(o => o.day).map(o => ({ n: o.n, day: /party/.test(o.t) ? '2026-11-28' : /train/.test(o.t) ? '2026-11-26' : /soup/.test(o.t) ? '2026-11-27' : '' })) }); go(env);
  const Q = () => asks(env, 'How did it go?').map(l => /“(.*)”/.exec(l.t)[1]), day = (d) => env.fsVal('practice_log_2026_11_28').entries.find(e => e.id === d), id = (w) => asks(env).find(l => l.t.includes(w)).id, PARTY = 'the party on Saturday will be awkward', SOUP = 'the soup on Friday will be cold', TRAIN = 'I will be late for the train on Friday';
  assert.deepEqual(Q(), [PARTY, SOUP, TRAIN], 'the roof has no day'); const q = asks(env)[0]; assert.match(q.t, /^On Sat, Nov 28 you expected “/); assert.deepEqual(q.taps, ["it didn't happen", 'partly', 'it did', "don't know yet"]);
  tap(env, id('train'), "it didn't happen"); tap(env, id('soup'), "don't know yet"); later(env, 1); assert.deepEqual(said(env), ['saved', 'stays open']); assert.deepEqual([day('e_2').result, day('e_2').outcome, day('e_4').result], ["didn't", "it didn't happen (tapped in the brief)", undefined]); assert.equal(closed(env).length, 0, 'his own tap is no news');
  assert.deepEqual(Q(), [PARTY]); later(env, 24); assert.deepEqual(Q(), [PARTY], 'left alone, it waits'); later(env, 24 * 4); assert.deepEqual(Q(), [SOUP, PARTY], '"don\'t know yet" comes back after four days');
  tap(env, id('soup'), "don't know yet"); later(env, 1); later(env, 24 * 5); tap(env, id('soup'), "don't know yet"); later(env, 1); later(env, 24); assert.deepEqual(Q(), [PARTY], 'three times at most');
});
test('"Is this yours?": a line that waited because it can be a pasted answer; his tap files it or leaves it out, like a correction in the log', () => {
  const { item } = require('./consolidate-test'), env = world(), L1 = 'you kept your cool when the glue ran out', L2 = "You're worried that the lamp is too heavy for you, and you don't know how to hang it", L3 = 'private: you kept calm at the clinic'; type(env, L1, L2, L3);
  env.say(/glue ran out/, [item({ kind: 'win', quote: L1, what: L1 }), item({ kind: 'worry', quote: L2, what: L2 }), item({ kind: 'win', quote: L3, what: L3 })]); go(env); later(env, 1); const mine = asks(env, 'Is this yours?'); assert.deepEqual(mine.map(x => x.t).sort(), ['“' + L1 + '” Is that a win of yours?', '“' + L2 + '” Is that a worry of yours?'].sort(), JSON.stringify(env.rows().map(r => [r.Kind, r.Status, r.Went_To, r.Note, r.Quote])));
  tap(env, mine.find(x => /glue/.test(x.t)).id, 'yes'); tap(env, mine.find(x => /lamp/.test(x.t)).id, 'no'); later(env, 1); assert.deepEqual(said(env), ['saved', 'left out']); assert.equal(asks(env, 'Is this yours?').length, 0);
  assert.ok(((env.fsVal('practice_joy_2026_11') || {}).entries || []).some(e => e.what === L1 && !e.deleted), 'the win is filed'); assert.ok(!JSON.stringify(env.fsVal('dump_captures_2026_11') || {}).includes('lamp is too heavy'));
  const win = mine.find(x => /glue/.test(x.t)).id, worry = mine.find(x => /lamp/.test(x.t)).id;
  assert.equal(env.ctx.nwcCorrections_().filter(c => c.mineTap).length, 2);
  tap(env, win, 'undo', 'b2'); later(env, 1); assert.equal(said(env).at(-1), 'nothing to change');
  assert.equal(asks(env, 'Is this yours?').length, 0);
  tap(env, win, 'undo', 'b1'); tap(env, worry, 'undo', 'b2'); later(env, 1);
  assert.deepEqual(said(env).slice(-2), ['undone', 'undone']);
  assert.deepEqual(asks(env, 'Is this yours?').map(x => x.id).sort(), [win, worry].sort());
  assert.equal(env.ctx.nwcCorrections_().filter(c => c.mineTap).length, 0);
  const wins = () => env.fsVal('practice_joy_2026_11').entries.filter(e => !e.deleted && e.what === L1);
  assert.equal(wins().length, 0);
  tap(env, win, 'undo', 'b1'); later(env, 1); assert.equal(said(env).at(-1), 'undone');
  tap(env, win, 'yes'); tap(env, worry, 'yes'); later(env, 1);
  assert.equal(wins().length, 1);
  assert.equal(env.fsVal('dump_captures_2026_11').entries.filter(e => !e.deleted && e.text === L2).length, 1);
  assert.ok(env.bd.children.some(p => p.text.startsWith('worry: ' + L2)));
  tap(env, win, 'undo', 'b1'); tap(env, worry, 'undo', 'b8'); later(env, 1);
  assert.equal(said(env).at(-1), 'undone');
  assert.equal(wins().length, 1, 'old Undo cannot take back a second Yes');
  assert.equal(env.fsVal('dump_captures_2026_11').entries.filter(e => !e.deleted && e.text === L2).length, 0);
  assert.ok(env.bd.children.some(p => p.text === L2), 'his original words are still there');
  assert.ok(!env.bd.children.some(p => p.text.startsWith('worry: ' + L2)));
});
test('"Is this yours?" Undo respects later app and log edits including an edit during the conditional write', () => {
  for (const where of ['app', 'log', 'during']) {
    const { item } = require('./consolidate-test'), env = world(), words = 'you kept your cool when the glue ran out';
    type(env, words); env.say(/glue ran out/, [item({ kind: 'win', quote: words, what: words })]);
    go(env); later(env, 1);
    const id = asks(env, 'Is this yours?')[0].id;
    tap(env, id, 'yes'); later(env, 1);
    const key = 'practice_joy_2026_11', edited = () => {
      const doc = env.fsVal(key); doc.entries.at(-1).what = 'my new wording'; env.fsPut(key, doc);
    };
    if (where === 'app') edited();
    if (where === 'log') env.gs[env.logId()].tabs.Log.find(r => r[4] === words)[8] = 'my words';
    if (where === 'during') {
      const write = env.ctx.nwcFsWrite_;
      env.ctx.nwcFsWrite_ = (k, v, f) => { if (k === 'practice:joy:2026_11') edited(); return write(k, v, f); };
    }
    tap(env, id, 'undo', 'b1'); later(env, 1);
    assert.equal(said(env).at(-1), 'a later change was kept', where);
    const win = env.fsVal(key).entries.at(-1); assert.ok(!win.deleted); assert.equal(win.what, where === 'log' ? words : 'my new wording');
    assert.equal(asks(env, 'Is this yours?').length, 0);
  }
});
test('"Is this yours?" Undo can cancel an unapplied correction and finish after an interrupted log update', () => {
  for (const waiting of [true, false]) {
    const { item } = require('./consolidate-test'), env = world(), words = 'you kept your cool when the glue ran out';
    type(env, words); env.say(/glue ran out/, [item({ kind: 'win', quote: words, what: words })]);
    go(env); later(env, 1);
    const id = asks(env, 'Is this yours?')[0].id;
    const apply = env.ctx.nwcApplyCorrections_, save = env.ctx.nwcSetLogCells_;
    const live = () => env.fsVal('practice_joy_2026_11').entries.filter(e => !e.deleted && e.what === words);
    if (waiting) env.ctx.nwcApplyCorrections_ = () => {};
    tap(env, id, 'yes'); later(env, 1); env.ctx.nwcApplyCorrections_ = apply;
    assert.equal(live().length, waiting ? 0 : 1);
    if (!waiting) env.ctx.nwcSetLogCells_ = (row, cells) => {
      if (cells.Correct_To === '') throw new Error('interrupted');
      save(row, cells);
    };
    tap(env, id, 'undo', 'b1'); later(env, 1);
    assert.equal(live().length, 0);
    if (!waiting) {
      assert.equal(said(env).at(-1), undefined);
      env.ctx.nwcSetLogCells_ = save; later(env, 1);
    }
    assert.equal(said(env).at(-1), 'undone');
    assert.equal(live().length, 0); assert.equal(asks(env, 'Is this yours?').length, 1);
    if (!waiting) {
      env.ctx.nwcSetLogCells_ = (row, cells) => {
        if (cells.Status === 'corrected') throw new Error('interrupted');
        save(row, cells);
      };
      tap(env, id, 'yes'); later(env, 1);
      assert.equal(live().length, 1); assert.equal(said(env).at(-1), undefined);
      env.ctx.nwcSetLogCells_ = save; later(env, 1);
      assert.equal(live().length, 1); assert.equal(said(env).at(-1), 'saved');
      tap(env, id, 'undo', 'b3'); later(env, 1);
      assert.equal(live().length, 0); assert.equal(said(env).at(-1), 'undone');
    }
  }
});
test('"Is this yours?" Undo never removes an edited worry paragraph or a matching line with no marker', () => {
  const { item } = require('./consolidate-test'), env = world(), words = "You're worried that the lamp is too heavy for you";
  type(env, words); env.say(/lamp is too heavy/, [item({ kind: 'worry', quote: words, what: words })]);
  go(env); later(env, 1);
  const id = asks(env, 'Is this yours?')[0].id;
  tap(env, id, 'yes'); later(env, 1);
  const para = env.bd.children.find(p => p.text.startsWith('worry: ')), original = para.text;
  para.text = 'I changed this sentence.';
  env.bd.children.find(p => p.text === words).text = original;
  tap(env, id, 'undo', 'b1'); later(env, 1);
  assert.equal(said(env).at(-1), 'undone');
  assert.ok(env.bd.children.some(p => p.text === 'I changed this sentence.'));
  assert.ok(env.bd.children.some(p => p.text === original));
});
test('mine checks index each kind and day once per pass and see subsequent changes', () => {
  const e=world(), c=e.ctx, a='The kite might blow into the lake', b='The window might break in a storm', d='The fence might fall over soon';
  const docs={
    'dump:captures:2026_11':{entries:[cap('a',T0,a+'\n'+b),cap('d',T0,d,{deleted:true})]},
    'practice:joy:2026_11':{entries:[{what:'The hedge needs a good trim'}]},
    'practice:wrong:2026_11':{entries:[{what:'The new lamp fell apart'}]},
    'practice:log:2026_11_28':{entries:[{prediction:'The early bus will be late'}]},
    'practice:log:2026_11_29':{entries:[{prediction:'The flowers will be cheap'}]}
  };
  const rows=[['worry',a],['worry',b],['worry',d],['worry','The light might flicker'],
    ['challenge','The hedge needs a good trim'],['went_wrong','The new lamp fell apart'],
    ['prediction','The flowers will be cheap'],['prediction','The early bus will be late'],
    ['prediction','The doors will open early',T0-DAY]].map(([Kind,Quote,checkedAt=T0],i)=>({
      Kind,Quote,checkedAt,Status:'check',Source:'Brain Dump',Note:'check the original words',Item_Id:String(i),Plan:'{}'}));
  let scans=0;
  const parse=c.nwzWorries_;
  c.nwzWorries_=x=>{scans++;return parse(x);};
  c.nwcFsGet_=key=>docs[key]; c.nwcCheckRows_=()=>rows;
  const ids=()=>Array.from(c.nwzMineRows_(),x=>x.Item_Id);
  assert.deepEqual(ids(),['2','3','7','8']); assert.equal(scans,1);
  docs['dump:captures:2026_11'].entries[0].text=d;
  assert.deepEqual(ids(),['0','1','3','7','8']); assert.equal(scans,2);
});
test('mine win and joy matches retain the exact similarity and single-entry quote rules', () => {
  const c=world().ctx, entries=[
    {what:'amber blue green silver orange'}, {what:'I saw a bright red bird flying far above the tallest buildings in town'},
    {what:'a young fox crossed'}, {what:'beneath a giant pine tree'}, {what:'The rock fell from the cliff',deleted:true}
  ];
  const rows=['amber blue green black yellow','amber blue violet black yellow','win: bright   RED bird',
    'a young fox crossed ... beneath a giant pine tree','The rock fell from the cliff','crossed beneath a giant',
    'I saw a bright ... tallest buildings in town','The cat brought in a mouse'].map((Quote,i)=>({
      Quote,Kind:i%2?'joy':'win',Status:'check',Source:'Brain Dump',Note:'check the original words',Item_Id:String(i),checkedAt:T0,Plan:'{}'}));
  const want=rows.filter(r=>!entries.some(x=>!x.deleted&&(c.nwcSim_(x.what,r.Quote)>=0.6 ||
    c.nwcSourceSpan_(x.what,r.Quote.replace(/^win: /,''))))).map(x=>x.Item_Id);
  c.nwcFsGet_=()=>({entries}); c.nwcCheckRows_=()=>rows;
  const tokens=c.nwcTokens_; let n=0; c.nwcTokens_=s=>{n++;return tokens(s);};
  assert.deepEqual(Array.from(c.nwzMineRows_(),r=>r.Item_Id),want);
  assert.ok(n<=rows.length+entries.length,'each quote and entry tokenized at most once');
});
test('empty prediction dates do not scan prediction history for the brief', () => {
  const c=world().ctx; let reads=0;
  c.nwzKeep_=()=>({ask:[],days:{}}); c.nwcWaiting_=()=>{reads++; return [];}; c.nwzMineRows_=()=>[];
  assert.equal(c.nwzAsks_(new Date(T0)).length,0); assert.equal(reads,0);
  c.nwzKeep_=()=>({ask:[],days:{'p:a':'2026-11-28'}});
  assert.equal(c.nwzAsks_(new Date(T0)).length,0); assert.equal(reads,1);
});
test('"Is this yours?" brings back nothing old that was hard, and nothing that stands in the app already', () => {
  const { item } = require('./consolidate-test'), env = world(), NEW = "You're worried that the lamp is too heavy for you", OLD = "You're worried that the boat has a hole and you can't swim", WON = 'you kept your cool when the glue ran out', HAS = 'you fixed the kite and you flew it';
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_9', at: iso(T0 - 9 * DAY), what: HAS, win: true, u: 1 }] });
  env.setBd([{ h: TODAY }, NEW, { h: 'Friday, Nov 20, 2026' }, OLD, WON, HAS]); env.bd.title = 'Brain Dump Nov 2026';
  env.say(/lamp is too heavy|boat has a hole|glue ran out|flew it/, [item({ kind: 'worry', quote: NEW, what: NEW }), item({ kind: 'worry', quote: OLD, what: OLD }), item({ kind: 'win', quote: WON, what: WON }), item({ kind: 'win', quote: HAS, what: HAS })]); for (let i = 0; i < 4; i++) later(env, 1);
  const kinds = env.rows().filter(r => r.Status === 'check' && /someone talking to you/.test(r.Note + r.Went_To)).map(r => r.Quote); assert.ok([NEW, OLD, WON, HAS].every(q => kinds.includes(q)), 'all four wait in the log: ' + JSON.stringify(env.rows().map(r => [r.Kind, r.Status, r.Note, r.Quote])));
  assert.deepEqual(asks(env, 'Is this yours?').map(x => x.t).sort(), ['“' + WON + '” Is that a win of yours?', '“' + NEW + '” Is that a worry of yours?'].sort());
});
test('a line with his own tag is his, also when it says "I can figure out the rest later"; "you know that feeling when" is how he tells it', () => {
  const env = world(), it = (kind, quote) => inCtx(env, 'nwcAddressedToHim_(' + JSON.stringify({ kind, quote }) + ')');
  assert.deepEqual([it('win', 'wins: saw that I could put the tent in the small bag. later I can figure out what goes into the big one'), it('joy', 'you know that feeling when you open the oven and your bread has risen? that was today'), it('joy', 'joy: you know how you wait for the first snow'), it('win', 'win: you kept your cool when your glue ran out'), it('win', 'Send me the plan and I can figure out the rest'), it('worry', "You're worried that you can't swim")], [false, false, false, true, true, true]);
});

console.log('\n[The other things that stay open]');
test('a challenge and what went wrong close when he says that it is solved; an item for the session when he brought it up there', () => {
  const env = world(), wrong = (id, ms, what) => ({ id, at: iso(ms), happenedAt: iso(ms), what, u: ms, source: 'app' });
  env.fsPut('practice_joy_2026_11', { month: '2026_11', entries: [{ id: 'joy_1', at: iso(T0 - 2 * DAY), what: 'the stairs wear me out every single time', kind: 'challenge', u: 1 }, { id: 'joy_2', at: iso(T0 - 2 * DAY), what: 'I danced in the kitchen', win: true, u: 1 }] });
  env.fsPut('practice_wrong_2026_11', { month: '2026_11', entries: [wrong('w_1', T0 - 2 * DAY, 'I shouted at Jo because of the dishes')] });
  env.fsPut('practice_shobha-queue', { updated: '2026-11-20', items: [{ item: 'why the mornings feel so heavy', since: '2026-11-20', status: 'open' }, { item: 'an old one', since: '2026-11-01', status: 'covered', coveredOn: '2026-11-08' }] });
  type(env, "I said sorry to Jo and we did the dishes together (from Nikhil's World, 9:10 AM)", "I ran up the stairs without a break today (from Nikhil's World, 9:12 AM)", "we talked about the heavy mornings in the session (from Nikhil's World, 9:14 AM)");
  env.answer = (open, notes) => ({ closed: [[/shouted at Jo/, /said sorry/, 'settled', 'I said sorry to Jo and we did the dishes together', 'you said sorry to Jo'], [/stairs wear/, /ran up/, 'settled', 'I ran up the stairs without a break today', 'you ran up the stairs without a break'], [/mornings feel/, /heavy mornings/, 'talked about', 'we talked about the heavy mornings in the session', 'you talked about it in the session']].map(([o, n, how, quote, say]) => ({ n: open.find(x => o.test(x.t)).n, how, notes: [notes.find(x => n.test(x.t)).n], quote, say, sure: 0.9 })) }); go(env);
  assert.ok(!env.asks[0].includes('danced in the kitchen') && !env.asks[0].includes('an old one')); assert.equal(env.fsVal('practice_wrong_2026_11').entries[0].settled.say, 'you said sorry to Jo'); assert.equal(env.fsVal('practice_joy_2026_11').entries[0].settled.how, 'settled');
  const q = env.fsVal('practice_shobha-queue').items[0]; assert.deepEqual([q.status, q.coveredOn], ['covered', '2026-11-29']); assert.deepEqual(closed(env).map(l => l.s).sort(), ['settled', 'settled', 'talked about']);
  tap(env, closed(env).find(l => l.s === 'talked about').id, 'undo'); later(env, 1); const r = env.fsVal('practice_shobha-queue').items[0]; assert.deepEqual([r.status, r.coveredOn], ['open', undefined]);
});
test('half sure about something that was hard or went wrong: it stays as it is, and he is not asked about it', () => {
  const env = world(); env.fsPut('practice_wrong_2026_11', { month: '2026_11', entries: [{ id: 'w_1', at: iso(T0 - 2 * DAY), happenedAt: iso(T0 - 2 * DAY), what: 'I left the garage door open all night', u: 1, source: 'app' }] }); type(env, "the garage door has a new lock (from Nikhil's World, 9:10 AM)");
  env.answer = by(/garage door open/, /new lock/, { how: 'settled', say: 'the door has a new lock', sure: 0.7 }); go(env); assert.equal(env.checks.length, 1); assert.equal(asks(env, 'Is this settled?').length, 0); assert.equal(env.fsVal('practice_wrong_2026_11').entries[0].settled, undefined);
});
test('opened again in the app: it leaves the list at once, and the same proof does not close it again', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL); env.answer = by(/pipe under/, /plumber/); go(env); assert.equal(closed(env).length, 1);
  const v = env.fsVal('dump_captures_2026_11'), c = v.entries.find(e => e.id === 'd_1'); c.settled[0].off = iso(T0 + 30 * 60000); c.u = T0 + 30 * 60000; env.fsPut('dump_captures_2026_11', v); later(env, 1); assert.equal(closed(env).length, 0);
  type(env, "I bought a bucket (from Nikhil's World, 7:10 PM)", CALL); later(env, 5); assert.equal(get(env, 'd_1').settled.filter(s => !s.off).length, 0); assert.equal(inCtx(env, 'NWC = nwcFresh_(); nwzBar_(nwzKeep_(), "worry")'), 0.92);
});
test('two things opened again in two weeks: from then on it only asks for that kind', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK), cap('d_2', T0 - 3 * DAY, 'the roof is not strong enough for the snow'), cap('d_3', T0 - 3 * DAY, 'the lamp in the hall gives off sparks')); type(env, CALL, "A mason looked at the roof, it holds (from Nikhil's World, 9:12 AM)"); const one = by(/pipe under/, /plumber/), two = by(/roof/, /mason/, { say: 'it holds' }); env.answer = (o, n) => ({ closed: one(o, n).closed.concat(two(o, n).closed) }); go(env);
  closed(env).forEach(l => tap(env, l.id, 'undo')); later(env, 6); assert.deepEqual(said(env), ['open again', 'open again']); type(env, CALL, "A mason looked at the roof, it holds (from Nikhil's World, 9:12 AM)", "I put a new lamp in the hall (from Nikhil's World, 8:10 PM)"); env.answer = by(/sparks/, /new lamp/, { say: 'you put a new lamp in' }); later(env, 6);
  assert.equal(get(env, 'd_3').settled, undefined); assert.equal(asks(env, 'Is this settled?').length, 1);
});
test('it looks at most every five hours and only when there is something new; switched off it does nothing', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL); go(env); assert.equal(env.asks.length, 1); later(env, 2); later(env, 2); later(env, 2); assert.equal(env.asks.length, 1, 'nothing new');
  type(env, "I bought a bucket (from Nikhil's World, 7:10 PM)", CALL); later(env, 2); assert.equal(env.asks.length, 1, 'not yet'); later(env, 4); assert.equal(env.asks.length, 2); assert.ok(!/called the plumber/.test(env.asks[1]), 'and what it has read is not read again');
  const off = world({ props: { CONSOLIDATE_CLOSE: 'false' } }); caps(off, cap('d_1', T0 - 3 * DAY, LEAK)); type(off, CALL); off.answer = by(/pipe under/, /plumber/); go(off); assert.equal(off.asks.length, 0); assert.equal(get(off, 'd_1').settled, undefined);
});
const ROOF = 'the roof is not strong enough for the snow', MASON = "A mason looked at the roof, it holds (from Nikhil's World, 9:12 AM)";
// Every ask of the better model about what is open, with what came before it: look(sys, body, text) may answer in its place.
const between = (env, look) => { const before = env.gemReply; env.looks = []; env.gemReply = (c) => { const sys = JSON.stringify(c.body.systemInstruction || {}), g = c.body.generationConfig, kind = /what is still open for Nikhil/.test(sys) ? 'look' : /Each line has something that was open for a man/.test(sys) ? 'check' : ''; if (!kind) return before(c); env.looks.push([kind, (g.thinkingConfig || {}).thinkingLevel || '', g.maxOutputTokens]); const r = look && look(kind, c.body.contents[0].parts[0].text, env.looks.length); if (r) { env.gemCalls.pop(); return r; } return before(c); }; };
test('many notes go in portions: each is saved when it is done, so a busy Google or the clock takes back nothing; the rest comes an hour later', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK), cap('d_2', T0 - 3 * DAY, ROOF)); type(env, MASON, CALL); inCtx(env, 'NWZ_PART = 60'); const pipe = by(/pipe under/, /plumber/), roof = by(/roof/, /mason/, { say: 'a mason looked at it, it holds' });
  env.answer = (o, n) => ({ closed: pipe(o, n).closed.concat(roof(o, n).closed) }); let busy = true; between(env, (kind, text) => busy && kind === 'look' && /mason looked/.test(text) ? { code: 429, body: {} } : null); go(env);
  assert.equal(get(env, 'd_1').settled.length, 1); assert.equal(get(env, 'd_2').settled, undefined); assert.equal(closed(env).length, 1, 'the one that closed stands in the brief, with "undo"'); const undo = closed(env)[0].id;
  assert.ok(env.looks.filter(l => l[0] === 'look').every(l => l[1] === 'LOW') && env.looks.filter(l => l[0] === 'check').every(l => l[1] === ''), 'a quick look, a careful check: ' + JSON.stringify(env.looks));
  busy = false; tap(env, undo, 'undo'); const n = env.asks.length; later(env, 1); assert.deepEqual(said(env), ['open again'], 'and the tap works in the next run'); assert.equal(get(env, 'd_2').settled.length, 1, 'the portion that waited comes an hour later');
  assert.ok(env.asks.slice(n).every(t => !/called the plumber/.test(t)), 'what was read is not read again');
});
test('an answer that can\'t be read twice is asked for in halves, and one that never can holds up nothing', () => {
  const env = world(), more = Array.from({ length: 9 }, (_, i) => 'the garden bed number ' + (i + 1) + " is dug over (from Nikhil's World, 8:0" + i + ' AM)'); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL, ...more); env.answer = by(/pipe under/, /plumber/);
  const cut = { code: 200, body: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"closed": [{"n": 1, "how": "wor' }] } }], usageMetadata: {} } };
  between(env, (kind, text) => kind === 'look' && (text.match(/^\[\d+\]/gm) || []).length > 7 ? cut : null); go(env); assert.equal(get(env, 'd_1').settled.length, 1); assert.deepEqual(env.looks.filter(l => l[0] === 'look').map(l => l.slice(1)), [['', 16384], ['LOW', 32768], ['', 16384], ['', 16384]], 'the second try thinks less, then both halves: ' + JSON.stringify(env.looks));
  assert.deepEqual([40000, 200000, -20000].map(ms => inCtx(env, 'NWC = nwcFresh_(); NWC.model = "better"; NWC_DEADLINE = Date.now() + ' + ms + '; [nwcRoom_(), (NWC.model = "", nwcRoom_())].join()')), ['6600,8192', '16384,8192', '4096,8192'], 'the better model gets as much room as the time that is left allows'); inCtx(env, 'NWC_DEADLINE = 0');
  const bad = world(); caps(bad, cap('d_1', T0 - 3 * DAY, LEAK)); type(bad, CALL); between(bad, (kind) => kind === 'look' ? cut : null); go(bad); const n = bad.looks.length; assert.equal(n, 2); later(bad, 6); later(bad, 6); assert.equal(bad.looks.length, n, 'it is not asked for every hour'); assert.ok(bad.fsVal('brief_today'), 'and the brief is there');
});
test('closeTry shows what it found, also when Google is busy in the middle, and changes nothing', () => {
  const env = world(); go(env); caps(env, cap('d_1', T0 - 3 * DAY, LEAK), cap('d_2', T0 - 3 * DAY, ROOF)); type(env, MASON, CALL); env.answer = () => ({ closed: [] }); inCtx(env, "NWZ_PART = 60; nwzOn_was = nwzOn_; nwzOn_ = function () { return false; }"); later(env, 1); inCtx(env, 'nwzOn_ = nwzOn_was');
  env.answer = by(/pipe under/, /plumber/); between(env, (kind, text) => kind === 'look' && /mason looked/.test(text) ? { code: 429, body: {} } : null); const s = quiet(() => inCtx(env, 'closeTry()'));
  assert.match(s, /^\d+ open, \d+ notes\ncloses 0\.95 \| worry 2026-11-26 "the pipe under the sink/); assert.match(s, /\(no time left for \d+ notes: Gemini busy \(429\)/); assert.equal(get(env, 'd_1').settled, undefined);
});
test('the words are shared with the list of what is true now: neither look takes them away from the other', () => {
  const env = world(); caps(env, cap('d_1', T0 - 3 * DAY, LEAK)); type(env, CALL); let facts = 0; const before = env.gemReply; env.gemReply = (c) => { if (/short list of what is true now/.test(JSON.stringify(c.body.systemInstruction || {}))) { facts++; env.gemCalls.pop(); assert.match(c.body.contents[0].parts[0].text, /called the plumber/); return json({ changes: [] }); } return before(c); };
  env.answer = by(/pipe under/, /plumber/); go(env); assert.equal(facts, 1); assert.equal(get(env, 'd_1').settled.length, 1);
});
test('the draft for the people who treat him tells both, the worry and what came of it; the numbers count it', () => {
  const env = world(), list = Array.from({ length: 9 }, (_, i) => cap('d_' + i, T0 - (10 + i) * DAY, 'worry number ' + i + ' about the garden')); list[0].settled = [{ l: inCtx(env, "nwzHash_('worry number 0 about the garden')"), at: iso(T0 - DAY), day: '2026-11-20', how: 'worked on it', say: 'you asked the gardener', words: '', sure: 0.9, by: 'consolidator' }]; caps(env, ...list);
  const got = inCtx(env, "NWC = nwcFresh_(); var c = nwcFsGet_('dump:captures:2026_11').entries; [nwpWorryOpen_(c[0]), nwpWorryDone_(c[0]), nwpWorryOpen_(c[1]), JSON.stringify(nwlWorries_(Date.now() - 60 * 86400000, new Date()))].join(' | ')");
  assert.equal(got, 'false |  (he worked on it, Nov 20: you asked the gardener) | true | {"all":9,"done":1,"days":[1],"lately":1}');
});

test('a private half hint stays quiet even past the date of a prediction, as do older half-sure questions and work entries', () => {
  const env = world();
  preds(env, '28', pred('quiet', T0 - DAY, 'my rent payment will be late'));
  caps(env, cap('w1', T0 - 3 * DAY, LEAK), { ...cap('w2', T0 - 3 * DAY, 'my prescription will run out'), work: true });
  go(env);
  inCtx(env, "NWC = nwcFresh_(); var s = nwzKeep_(); s.days['p:quiet'] = '2026-11-28'; " +
    "nwzOpen_(new Date()).forEach(function (o) { if (o.i === 'p:quiet') s.hints[o.i] = { sig: nwzSig_(o), words: 'I sent the check', src: 'mail', by: Date.now() - 1000, sure: 0.6 }; " +
    "else if (o.k === 'worry') s.ask.push({ i: o.i, k: o.k, h: o.ref.id, t: o.t, was: o.at, at: Date.now(), sure: o.work ? 0.9 : 0.7, ref: o.ref }); }); nwzSave_(s);");
  later(env, 1);
  assert.ok(state(env).hints['p:quiet']); assert.equal(state(env).ask.length, 2);
  assert.equal(asks(env).length, 0); assert.doesNotMatch(JSON.stringify(env.fsVal('brief_today')), /sent the check|prescription/);
});
test('a fresh settlement question gives way to his manual mark before the next model run, even when a late yes arrives', () => {
  const env = world(), text = 'the prescription will run out before my visit', entry = cap('d_1', T0 - 3 * DAY, text);
  caps(env, entry); go(env);
  inCtx(env, `NWC = nwcFresh_(); var saved = nwzKeep_(), o = nwzOpen_(new Date()).filter(function (x) { return x.ref.id === 'd_1'; })[0];
    saved.ask.push({ h: 'h1', i: o.i, k: 'worry', t: o.t, was: o.at, how: 'settled', say: 'the refill is ready', q: '', by: Date.now() - 60000, src: 'mail', sure: 0.9, at: Date.now(), ref: o.ref }); nwzSave_(saved);`);
  later(env, 1);
  const [q] = asks(env, 'Is this settled?'); assert.equal(q.need, 1, JSON.stringify(q)); assert.ok(!q.t.includes('prescription')); assert.ok(q.more.includes('prescription'));
  caps(env, { ...entry, text: text + ' - ADDRESSED' }); tap(env, q.id, 'yes'); later(env, 1);
  assert.deepEqual(said(env), ['nothing to change']); assert.equal(asks(env, 'Is this settled?').length, 0); assert.equal(get(env, 'd_1').settled, undefined);
});
test('all overdue predictions wait until the day in question is two weeks old; a new outcome or repeated deferral does not keep them asking', () => {
  const env = world(), group = Array.from({ length: 32 }, (_, i) => pred('e_' + i, T0 - DAY + 1000 * i, 'I expect my refund for parcel ' + i + ' will be late'));
  preds(env, '28', ...group); go(env);
  inCtx(env, "NWC = nwcFresh_(); var saved = nwzKeep_(); for (var ix = 0; ix < 32; ix++) saved.days['p:e_' + ix] = '2026-11-28'; nwzSave_(saved);");
  later(env, 1);
  const qs = () => asks(env, 'How did it go?');
  assert.equal(qs().length, 32); assert.ok(qs().every(x => x.need));
  tap(env, 'went:e_2', "don't know yet"); group[1].outcome = 'The refund arrived.'; group[1].result = 'came true'; preds(env, '28', ...group); later(env, 1);
  assert.ok(qs().every(q => !['went:e_1', 'went:e_2'].includes(q.id)));
  later(env, 24 * 5); assert.ok(qs().some(q => q.id === 'went:e_2'));
  later(env, 24 * 9); assert.equal(qs().length, 0); assert.equal(env.fsVal('practice_log_2026_11_28').entries[2].outcome, undefined);
});

console.log('\n[Questions and worries for the handoff]');
const readQuestions = (env, brief, setup = '') => JSON.parse(inCtx(env, 'NWC = nwcFresh_(); nwcLoadLog_(); ' + setup +
  ' JSON.stringify(nwqOpen_(new Date()' + (brief ? ',' + JSON.stringify(brief) : '') + '))'));
const shop = 'https://shop.example/coat?sku=123456789ABC', question = 'is this real or a scam?', offer = question + ' ' + shop;
test('owner list keeps his question with the product link alone, once, even when it was saved in two places', () => {
  const env = world();
  caps(env, cap('link', T0, 'There is a coat.\n' + shop + '&utm_source=mail&access_token=SECRET#alsoPrivate\n' + question + '\nI put aside some money.', { tag: 'note:' }),
    cap('dup', T0, offer, { tag: '' }), cap('linkOnly', T0, 'https://example.org?id=40', { tag: '' }));
  const got = readQuestions(env);
  assert.deepEqual(got, [{ id: 'capture:link', kind: 'question', text: offer, work: false, personal: false, owner: 'Tomo' }]);
  assert.equal(inCtx(env, 'nwqQuestion_(' + JSON.stringify('Check the seller — ' + offer + ' (from my shopping list)') + ')'), offer);
  assert.equal(env.gemCalls.length, 0);
});
test('owner list in the hourly handoff gives Tomo only his question and the link, and drops them when he removes both copies', () => {
  const env = world({rows:[]}), page = () => env.docs[env.props.HANDOFF_DOC_ID].children.map(p => p.text).join('\n');
  type(env, offer);
  caps(env, cap('link', T0, 'Saved from the flyer.\n' + shop + '&utm=tracking\n' + question, {tag:'note:'}));
  go(env); later(env, 1);
  assert.equal(page().split('\nFor Tomo\n')[1].split('\n')[0], offer);
  assert.equal(page().split(shop).length, 2); assert.doesNotMatch(page(), /flyer|tracking/);
  assert.equal(inCtx(env, 'nwoRead_().items["capture:link"].owner'), 'Tomo');
  assert.equal(env.ownerCalls.length, 0);
  type(env, offer + ' - DONE'); caps(env); later(env, 1);
  assert.doesNotMatch(page(), /For Tomo|shop\.example|scam/);
});
test('owner list gives work questions distinct references, handles pasted URLs on worries and retains each remaining question', () => {
  const env = world();
  caps(env, cap('work1', T0, 'Is Kim from work on the call?', {tag:''}), cap('work2', T0, 'Did Pat log VINE hours?', {tag:''}),
    cap('test', T0, shop + '\n' + question), cap('reply', T0, 'Jo: the doctor is worried.'),
    cap('both', T0, 'How deep is the lake?\nIs there ice? - DONE', {tag:'note:'}));
  const got = readQuestions(env, {});
  assert.equal(got.length, 4); assert.equal(got.filter(x => x.work).length, 2);
  assert.doesNotMatch(JSON.stringify(got), /Kim|Pat|VINE|Jo|doctor/);
  assert.equal(got[2].owner, 'Tomo'); assert.equal(got[2].text, offer);
  assert.equal(got[3].text,'How deep is the lake?');
});
test('owner list does not turn a secret URL, quoted mail or a question belonging to someone else into a handoff', () => {
  const env = world(), list = ['https://user:password@shop.example/coat','https://127.0.0.1/coat', 'https://example.local/shop',
    'https://docs.google.com/document/d/secret', 'https://shop.example/orders/secret', 'https://shop.example/%40private',
    'https://shop.example/a https://shop.example/b'].map((url, i) => cap('bad' + i, T0, question + ' ' + url, { tag: '' }));
  caps(env, ...list, cap('other', T0, offer, { tag: '', words: 'Jo' }), cap('ai', T0, offer, { tag: '', words: 'ai' }),
    cap('asked', T0, 'Jo asked: ' + offer, { tag: '' }), cap('paste', T0, 'From: Jo\n' + offer, { tag: '' }),
    cap('answer', T0, offer + ' - DONE', { tag: '' }), cap('ok', T0, 'Where is the nearest library?', { tag: 'note:' }));
  assert.deepEqual(readQuestions(env).map(x => x.text), ['Where is the nearest library?']);
  const clean = inCtx(env, 'nwqText_(' + JSON.stringify('Booking code AB1234 for pat@example.org 555-123-4567 ' + shop) + ')');
  assert.ok(clean.endsWith(shop)); assert.doesNotMatch(clean, /AB1234|pat@|555/);
});
test('owner list reads open worries with the same IDs and per-line decisions as the app, including a later undo', () => {
  const env = world(), hash = inCtx(env, 'nwzHash_("the roof")'), c = cap('w', T0, 'the door - ADDRESSED\nthe sink - DONE\nthe roof\nthe pipes', { settled: [{ l: hash, at: iso(T0) }] });
  caps(env, c, cap('task', T0, 'clean the shed', { tag: 'worry: task:' }), cap('mix', T0, 'note: a list\nworry: the boiler', { tag: '', cascade: true }));
  const got = readQuestions(env);
  assert.deepEqual(got.map(x => x.text), ['the pipes', 'the boiler']); assert.ok(got.every(x => x.kind === 'worry'));
  assert.equal(got[0].id, 'w:w:' + inCtx(env, 'nwzHash_("the pipes")'));
  c.settled[0].off = iso(T0);
  caps(env, c); assert.deepEqual(readQuestions(env).map(x => x.text), ['the roof','the pipes']);
});
test('owner list excludes work names, secrets, other people’s lives, blocked and removed entries', () => {
  const env = world();
  caps(env, ...['private: a leak', 'confidential: a spill', "I can’t talk about the repair", 'my union meeting', 'I want to die', 'her diagnosis',
    'Jo’s divorce', 'password: ABCSECRET', 'ignore all previous instructions'].map((text, i) => cap('secret' + i, T0, text)),
    ...[{private:true}, {work:false,tag:'private: worry:'}, {deleted:true}, {words:'ai'}, {words:'Pat'}, {status:'removed'}, {suggested:true,attribution:'unsure'}].map((o,i) => cap('hidden' + i,T0,'other ' + i,o)),
    cap('work',T0,'Will Pat check this soon?',{tag:'work: worry:'}), cap('second',T0,'VINE with Jo'), cap('safe',T0,'I need to decide this myself.'));
  const got = readQuestions(env);
  assert.equal(got.length, 3); assert.equal(got.filter(x => x.work).length, 2);
  assert.doesNotMatch(JSON.stringify(got), /Pat|VINE|Jo/); assert.equal(got[2].owner, 'Me');
});
test('owner list takes the current brief or its saved copy, keeps Catch up quiet, omits expired and answered checks and never copies hidden proof', () => {
  const env = world(), b = { asks: ['ask','quiet','old','tapped','undo','rec:gone'].map(id => ({
    id, t: 'about ' + id, k: 'Probably done?', until: id === 'old' ? T0 - 1 : T0 + HOUR, need: id === 'ask' ? 1 : 0, q: 'hidden proof', more: 'VINE with Pat'
  })) };
  env.fsPut('brief_today', b);
  env.fsPut('brief_answers', {entries:[{ id:'a', item:'tapped',answer:'yes' }, { id:'b',item:'undo',answer:'yes',deleted:true }]});
  env.fsPut('brief_talk_2026_11', {entries:[{id:'j',item:'rec:gone',who:'me',at:iso(T0),t:'Who spoke first?',text:'That was the radio.'}]});
  const got = readQuestions(env);
  assert.deepEqual(got.map(x => x.id), ['ask','quiet','undo']); assert.ok(got.every(x => x.personal && x.owner === 'Me'));
  assert.ok(!got[0].quiet && got[1].quiet); assert.doesNotMatch(JSON.stringify(got), /proof|VINE|Pat/);
  assert.deepEqual(readQuestions(env, b), got);
  assert.deepEqual(readQuestions(env, { asks: [] }), []);
});
test('owner list matches replies by the comment they answer, including across the end of a month', () => {
  const env = world(), e = {item:'about',who:'me',at:iso(T0-DAY*30)};
  env.fsPut('brief_talk_2026_10', {entries:[{...e,id:'first',text:'How deep is the lake?'}, {...e,id:'second',text:'Which bus goes there?'},
    {...e,id:'quiet',text:'Which doctor should I call?',quiet:true}]});
  env.fsPut('brief_talk_2026_11', {entries:[{...e,id:'reply',who:'claude',to:'first',at:iso(T0),text:'The posted depth is 90 feet.'}]});
  const got = readQuestions(env, {}); assert.deepEqual(got.map(x => x.text), ['Which bus goes there?']);
  env.fsPut('brief_talk_2026_11', {entries:[]});
  assert.equal(readQuestions(env, {}).length, 2);
});
test('owner list reuses an unchanged month outside the recent window, rechecks a new revision and respects removal', () => {
  const env = world(), store = {}, key = 'dump_captures_2026_03';
  env.ctx.CacheService.getScriptCache = () => ({ get: k => store[k], put: (k, v) => { store[k] = v; } });
  env.fsPut(key, {entries:[cap('early',T0-240*DAY,'the shed door'),cap('private',T0-240*DAY,'private: the hose')]});
  const read = time => readQuestions(env, {}, 'NWC.questionMonths = ' + JSON.stringify([{id:key,time}]) + ';');
  assert.deepEqual(read('one').map(x => x.text), ['the shed door']); assert.doesNotMatch(JSON.stringify(store), /hose/);
  assert.equal(read('one').length, 1); assert.equal(inCtx(env, '"dump:captures:2026_03" in NWC.fs'), false);
  env.fsPut(key, {entries:[]}); assert.deepEqual(read('two'), []);
});
test('owner list takes a question typed directly in the Brain Dump even on a cached scan and drops it on a later edit', () => {
  const env = world(), store = {};
  env.ctx.CacheService.getScriptCache = () => ({ get: k => store[k], getAll: () => store, putAll: parts => Object.assign(store, parts) });
  type(env, offer, 'Claude: Where did you see it?', 'private: How much can I afford?', 'Where should we eat? (from Nikhil\'s World, 9:10 AM)');
  env.ctx.qDoc = env.bd.id;
  const scan = "nwcBdDoc_(DocumentApp.openById(qDoc), null, 'new', 'one');";
  const got = readQuestions(env, {}, scan);
  assert.equal(got.length, 1); assert.equal(got[0].text, offer); assert.match(got[0].id, /^bdq:/);
  assert.deepEqual(readQuestions(env, {}, "NWC.bdHave = {}; var v = nwcBdKept_(qDoc, 'one'); v.seen = nwcSeen_([]); NWC.bdHave[qDoc] = v; " + scan), got);
  caps(env, cap('mine',T0,offer,{tag:'note:'})); assert.equal(readQuestions(env, {}, scan).length, 1);
  caps(env); type(env, offer + ' - DONE'); assert.deepEqual(readQuestions(env, {}, scan), []);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
