// Dec 25, 2026 build (NW Inbox, tools/inbox/Talks.gs): the recorder's own transcript of a talk says who was in it a few minutes after it ends; his words in
// it are read as his, once; a talk or messages with somebody who treats him is when they last spoke.
// Run: NODE_PATH=$(npm root -g) node scripts/dec25-talks-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js, scripts/drive-fake.js). Invented people and talks only.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem } = require('./consolidate-test');
const D = require('./dec24-drive-test'), { inCtx } = D;
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const HOUR = 3600000, BASE = '20261129T213000Z_watch_01ABCDEF'; // it began at 12:30 PM in Anchorage; the first run is at 1:30 PM
const CALL = ['[00:00:01] S1: Hello, thanks for calling back.', '[00:00:04] S2: Of course. How has it been since our session?', '[00:00:08] S1: So on Friday I carried the big shelf up the stairs all by myself, and-', '[00:00:15] S2: Mm-hmm.',
  '[00:00:16] S1: ... and I did not stop once. But the drums at the parade wore me out until bedtime.', '[00:00:27] S2: Dr. Plum wrote me that your new drops are there.', '[00:00:33] S1: Yeah. I have to call her front desk on Monday.', '[00:00:39] S2: Could you bring the sleep diary to our next session?',
  '[00:00:43] S1: Yes, I will bring the sleep diary.', '[00:00:46] S2: Good. Bye.', '[00:00:47] S1: Bye.'].join('\n');
const WHO = { me: 'S1', me_sure: 0.97, me_proof: 'I carried the big shelf up the stairs all by myself', people: [{ label: 'S2', name: 'Dr. Fig', sure: 0.92, proof: 'How has it been since our session' }], how: 'call', how_sure: 0.9 };
const SET = { people: [{ name: 'Dr. Fig', find: 'fig', role: 'his therapist' }, { name: 'Dr. Plum', find: 'plum', role: 'gives him the drops' }] };
const state = (env, key, text) => env.gs[env.logId()].tabs.State.push([key, '', '2026-11-29T00:00:00Z', 1, text]);
const row = (env, key) => (env.gs[env.logId()].tabs.State.find(r => r[0] === key) || [])[4] || '';
const log = (env) => JSON.parse(row(env, 'talk:log') || '[]'), said = (env) => env.rows().filter(r => r.Source === 'Recorded talk');
function world(o = {}) {
  const env = D.world({ ...o, props: { RECLY_ROOT_FOLDER_ID: 'foRec', ...(o.props || {}) } }), G = env.gd;
  if (o.set !== null) state(env, 'provider:set', JSON.stringify(o.set || SET));
  G.folder('foRec', 'Recorder'); G.folder('foMonth', '2026-11', 'foRec'); G.folder('foOne', BASE, 'foMonth');
  env.talk = o.who || (() => WHO); env.talkAsks = [];
  const before = env.gemReply;
  env.gemReply = (c) => {
    const sys = JSON.stringify(c.body.systemInstruction || {});
    if (!/was written down by a machine that told the voices apart/.test(sys)) return before(c);
    env.talkAsks.push(env.gemCalls.pop()); return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(env.talk(c.body.contents[0].parts[0].text)) }] } }], usageMetadata: {} } };
  };
  env.record = (text, more = {}) => {
    const b = more.base || BASE, at = more.at || '2026-11-29T21:35:00Z', dir = more.dir || 'foOne';
    G.put({ id: 'a_' + b, name: b + '_p001_mono.m4a', mime: 'audio/mp4', parent: dir, bytes: Buffer.from('x'), modified: at });
    if (more.sum !== null) { G.put({ id: 'n_' + b, name: b + '.notes.json', mime: 'application/json', parent: dir, text: JSON.stringify({ overview: more.sum || 'They spoke about the week.', items: [{ text: 'a shelf' }] }), modified: at }); G.put({ id: 'm_' + b, name: b + '.meta.json', mime: 'application/json', parent: dir, text: JSON.stringify({ title: 'Weekly check' }), modified: at }); }
    G.put({ id: 't_' + b, name: b + '.transcript.txt', mime: 'text/plain', parent: dir, text, modified: at });
  };
  return env;
}
const asked = (env, n = -1) => env.talkAsks.slice(n)[0].body.contents[0].parts[0].text;
const tell = (env, ...items) => { env.model.length = 0; env.model.push({ re: /[\s\S]/, items: (p) => { const c = String(p).split('<<<CONTENT')[1] || ''; return items.filter(it => c.includes(it.quote)); } }); };
const win = item({ kind: 'win', quote: 'I carried the big shelf up the stairs all by myself, and I did not stop once.', what: 'x' }), hard = item({ kind: 'challenge', quote: 'the drums at the parade wore me out until bedtime', what: 'x' });
const desk = taskItem({ title: 'Call the front desk', quote: 'I have to call her front desk on Monday', steps: [{ action: 'Call the front desk', first: '' }] });
const joys = (env) => ((env.fsVal('practice_joy_2026_11') || {}).entries || []).filter(e => !e.deleted && e.consolidator);

console.log('\n[Who was in it]');
test('a call is known as one minutes after it ends: who he is, who the other is, from words that are in it; his words are read as his', () => {
  const env = world(); env.record(CALL); tell(env, win, hard, desk); env.go();
  const t = log(env)[0]; assert.equal(log(env).length, 1); assert.deepEqual([t.me, t.how, t.st, t.ps], ['S1', 'call', 'read', [{ l: 'S2', n: 'Dr. Fig', s: 0.92, p: 0 }]]);
  assert.equal(new Date(t.at).toISOString(), '2026-11-29T21:30:00.000Z');
  assert.match(asked(env), /The people who treat him: Dr\. Fig \(his therapist\); Dr\. Plum \(gives him the drops\)/); assert.match(asked(env), /title and summary: Weekly check\nThey spoke about the week\. a shelf/);
  assert.deepEqual(joys(env).map(e => [e.what, !!e.win, e.kind || '']).sort(), [['I carried the big shelf up the stairs all by myself, and I did not stop once.', true, ''], ['the drums at the parade wore me out until bedtime', false, 'challenge']].sort(), JSON.stringify(said(env)));
  assert.equal(joys(env)[0].time, '12:30'); assert.ok(!joys(env).some(e => (e.consolidator || {}).link), 'no link to the recording in the app');
  const r = env.ledgerObjs().find(x => x.Parent_Task === 'Call the front desk'); assert.match(r.Comments, /^From Recorded talk, Nov 29, 12:30 PM: "I have to call her front desk on Monday"/);
  assert.match(env.rows().find(x => /^talk:[0-9a-f]+$/.test(x.Item_Id)).Went_To, /^a phone call with Dr\. Fig \(S2, 92% sure\), Sun, Nov 29, 12:30 PM, 1 min; his voice is S1$/);
  const c = D.calls(env).find(x => /File name: Phone call with Dr\. Fig/.test(x)); assert.match(c, /HIS WORDS: So on Friday I carried the big shelf/); assert.match(c, /Dr\. Fig: Could you bring the sleep diary/); assert.ok(!/Mm-hmm/.test(c));
  const n = () => D.calls(env).filter(x => /File name: Phone call/.test(x)).length + env.talkAsks.length, was = n(); D.next(env); assert.deepEqual([was, n()], [2, 2], 'read once');
  assert.ok(!D.files(env).some(f => /watch/.test(f.file)), "it is no line of the Files tab: " + JSON.stringify(D.files(env)));
});
test('the words given as proof may have the voice in front, a middle left out or an "uh" missing; words that were never said lower how sure it is', () => {
  const asks = CALL.replace('How has it been since our session?', 'How has it, uh, been since our session? You told me about the shelf and the parade.');
  const who = (proof) => ({ ...WHO, people: [{ ...WHO.people[0], proof }] }), sure = (proof) => { const env = world({ who: () => who(proof) }); env.record(asks); tell(env, win); env.go(); return log(env)[0].ps[0].s; };
  assert.deepEqual(['S2: How has it been since our session?', 'How has it been ... the shelf and the parade', 'I moved to the coast last year'].map(sure), [0.92, 0.92, 0.6]);
});
test('the same talk is not read a second time from the other transcript', () => {
  const env = world(), base = '20261129T224000Z_watch_04LATER'; tell(env, win); env.go(); // what was recorded before the first run is not for the other reader anyway
  env.record(CALL, { base, at: '2026-11-29T22:45:00Z' }); D.next(env);
  const g = inCtx(env, `nwiSortHash_('${base}')`), job = (o) => ({ late: [], at: '2026-11-29T22:40:00.000Z', ...o }); assert.equal(log(env)[0].g, g); assert.equal(inCtx(env, `nwiPartOf_('${base}_p001_mono.m4a').base`), base);
  env.props.VOICE_FACETS = JSON.stringify([job({ group: g, ids: ['a_' + base], hash: 'h1' }), job({ group: 'other', ids: ['a_9'], hash: 'h2' })]);
  D.next(env); assert.deepEqual(JSON.parse(env.props.VOICE_FACETS).map(j => j.hash), ['h2']);
  // And the other way round: his voice was known there and read first.
  const e2 = world(); e2.props.VOICE_HIM = JSON.stringify({ ['a_' + BASE]: 'Speaker 1' }); state(e2, inCtx(e2, `nwiVoiceSource_({ ids: ['a_${BASE}'] })`), 'h9,done,1');
  e2.record(CALL); tell(e2, win); e2.go(); assert.deepEqual([log(e2)[0].st, log(e2)[0].me, joys(e2).length], ['seen', 'S1', 0]);
});
test('the voice sorter leaves a talk that is read here: its joys and predictions are not filed twice', () => {
  // The hourly run keeps the list for it …
  const env = world(); env.record(CALL); tell(env, win); env.go(); assert.deepEqual(JSON.parse(env.props.TALKS_HERE), [log(env)[0].g]);
  // … and the sorter, which has no State, asks it. The same recording with and without it, through the project's own transcription.
  const run = (here) => {
    const e = cEnv().setup(); e.go(); e.advance(3 * 60000); const base = '20261129T223100Z_watch_05VOICE';
    if (here) e.props.TALKS_HERE = JSON.stringify([e.run(`(function () { return nwiSortHash_('${base}'); })`)]);
    const was = e.gemCalls.length; e.addAudio(base + '_p001_mono.m4a', 'Speaker 1: The soup is on the stove.\nSpeaker 2: I am glad you called about the boat.', 60); e.twoRuns(); e.run('sortVoiceNow');
    const doc = Object.values(e.docs).map(d => (d.children || []).map(x => x.text).join('\n')).join('\n');
    return [e.gemCalls.length - was > 0, /read from the recorder's own transcript/.test(doc), Object.keys(JSON.parse(e.props.SORT_QUEUE || '{}')).length];
  };
  assert.deepEqual(run(false), [true, false, 0]); assert.deepEqual(run(true), [false, true, 0]);
});
test('a memo with one voice, a silent recording and something he only listens to make no talk of his', () => {
  const env = world(), alone = '[00:00:01] S1: I have to call the baker about the bread for Sunday.\n[00:00:20] S2: Hm.'; tell(env, win, desk);
  env.record(alone); env.go(); assert.deepEqual([log(env).length, env.talkAsks.length, said(env).length], [0, 0, 0]);
  env.record('', { base: '20261129T213500Z_watch_02EMPTY' }); D.next(env); assert.equal(env.talkAsks.length, 0); assert.equal(row(env, 'talk:queue'), '');
  env.talk = () => ({ ...WHO, how: 'played' }); env.record(CALL, { base: '20261129T213800Z_watch_03SHOW' }); D.next(env);
  assert.deepEqual([log(env)[0].st, joys(env).length], ['seen', 0]); assert.match(env.rows().slice(-1)[0].Went_To, /^something he listened to/);
});
test('it waits a little for the summary, and goes on without it', () => {
  const env = world(); env.record(CALL, { sum: null, at: '2026-11-29T22:26:00Z' }); tell(env); env.go(); assert.equal(env.talkAsks.length, 0); assert.match(row(env, 'talk:queue'), /^t_/);
  D.next(env); assert.equal(log(env).length, 1); assert.ok(!/title and summary/.test(asked(env))); assert.equal(row(env, 'talk:queue'), '');
});
test('answers that are not in the words count for nothing: a made-up proof, a name nobody knows, a voice that is not there', () => {
  const env = world({ who: () => ({ me: 'S1', me_sure: 0.99, me_proof: 'I went to the moon by train', people: [{ label: 'S2', name: 'Zork', sure: 0.99, proof: 'Of course. How has it been' }, { label: 'S7', name: 'Dr. Fig', sure: 0.99, proof: 'Of course. How has it been' }], how: 'call', how_sure: 0.9 }) });
  env.record(CALL); tell(env, win); env.go();
  const t = log(env)[0]; assert.deepEqual([t.me, t.st, t.ps], ['', 'seen', [{ l: 'S2', n: '', s: 0, p: -1 }]]); assert.equal(joys(env).length, 0);
  assert.match(env.rows().slice(-1)[0].Went_To, /which voice is his is not sure/);
});
test('when it may have been somebody who treats him, the brief asks once; yes and no are both kept', () => {
  for (const yes of [true, false]) {
    const env = world({ who: () => ({ ...WHO, people: [{ label: 'S2', name: 'Dr. Fig', sure: 0.6, proof: 'How has it been since our session' }] }) }); env.ctx.setupHandoff(); env.record(CALL); tell(env); env.go();
    const b = () => env.fsVal('brief_today').lines.concat(env.fsVal('brief_today').asks || []).filter(l => /^talk:/.test(l.id)); assert.deepEqual(b().map(l => [l.k, l.t, l.taps]), [['Who was it?', 'Your recorded phone call of Sun, Nov 29, 12:30 PM, 1 minutes: was that Dr. Fig?', ['it was', 'it was not']]]);
    assert.equal(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwkLast_(0, 0))'), 'null');
    env.fsPut('brief_answers', { entries: [{ id: 'x1', at: new Date(env.ctx.Date.now()).toISOString(), item: b()[0].id, answer: yes ? 'it was' : 'it was not' }] }); D.next(env);
    assert.match(env.fsVal('brief_answers').entries[0].result, yes ? /^added: that was Dr\. Fig$/ : /^left out/); assert.deepEqual(b().map(l => l.k), yes ? ['Heard'] : []);
    const last = JSON.parse(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwkLast_(0, 0))')); assert.equal(!!last, yes); if (yes) assert.equal(last.how, 'call');
  }
});
test('a late answer cannot identify another speaker, and Not this follows the named voice in Heard', () => {
  const env = world(), t = { b: BASE, id: 'file', ask: 1, how: 'call', ps: [
    {l: 'S2', p: 0, n: 'Dr. Fig', s: 0.6}, {l: 'S3', p: 1, n: 'Dr. Plum', s: 0.54}
  ] };
  state(env, 'talk:log', JSON.stringify([t]));
  inCtx(env, 'NWC=nwcFresh_()');
  const item = env.ctx.nwkKey_(t);
  assert.match(env.ctx.nwkAnswer_(item, 'it was not', {id:'x1'}), /^left out/);
  assert.equal(env.ctx.nwkAnswer_(item, 'it was', {id:'x2'}), 'a later change was kept');
  assert.deepEqual(log(env)[0].ps[1], t.ps[1]);
  assert.equal(env.ctx.nwkAnswer_(item, 'undo', {}, 'x1'), 'undone');
  assert.deepEqual(log(env)[0], t);
  const current = env.ctx.nwkLog_()[0];
  current.ps[0].s = 0.92; current.ps[1].s = 0.97; delete current.ask;
  assert.match(env.ctx.nwkAnswer_(item, 'not', {id:'x3'}), /^left out/);
  assert.deepEqual(log(env)[0].ps.map(p=>p.p), [-1,1], 'the first named voice was shown');
});
test('a transient State read cannot drop a pending recording or answer', () => {
  const env = world();
  inCtx(env, 'NWC=nwcFresh_()');
  const read = env.ctx.nwcStateRead_;
  env.ctx.nwcStateRead_ = () => { throw new Error('unavailable'); };
  assert.throws(() => env.ctx.nwkLog_(), /unavailable/);
  assert.throws(() => env.ctx.nwtState_(), /unavailable/);
  env.ctx.nwcStateRead_ = read;
  assert.equal(env.ctx.nwkLog_().length, 0);
  assert.deepEqual(Object.keys(env.ctx.nwtState_().bad), []);
});
test('Undo a decision about who was there, including a lost acknowledgement and a newer decision', () => {
  for (const yes of [true, false]) {
    const env = world({ who: () => ({ ...WHO, people: [{ ...WHO.people[0], sure: 0.6 }] }) });
    env.ctx.setupHandoff(); env.record(CALL); tell(env); env.go();
    const before = log(env)[0];
    const item = env.fsVal('brief_today').asks.find(l => /^talk:/.test(l.id)).id;
    const tap = (id, answer, value) => {
      env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item, answer, value }] });
      D.next(env);
      return env.fsVal('brief_answers').entries[0].result;
    };
    const answer = yes ? 'it was' : 'it was not', result = tap('x1', answer);
    assert.match(result, yes ? /^added/ : /^left out/);
    assert.equal(tap('x1', answer), result, 'a retry does not replace the original');
    assert.equal(tap('u0', 'undo', 'other'), 'no matching change');
    if (yes) {
      assert.match(tap('x2', 'not'), /^left out/);
      assert.equal(tap('u1', 'undo', 'x1'), 'a later change was kept');
      assert.equal(log(env)[0].no, 1);
      assert.equal(tap('u2', 'undo', 'x2'), 'undone');
      assert.equal(log(env)[0].ps[0].s, 1);
    }
    assert.equal(tap('u3', 'undo', 'x1'), 'undone');
    assert.deepEqual(log(env)[0], before);
    assert.ok(env.fsVal('brief_today').asks.some(q => q.id === item));
    assert.equal(tap('u4', 'undo', 'x1'), 'undone');
    assert.deepEqual(log(env)[0], before);
  }
});
test('a voice that calls somebody Nikhil is not him, whatever the answer says', () => {
  const env = world(), calls = (t) => inCtx(env, `nwkCallsHim_(${JSON.stringify(t)})`);
  for (const t of ["No, because, um, Nikhil, he is late.\nIt was a long day, Nikhil.", 'Nikhil, look at this. Do you see it, Nikhil?']) assert.equal(calls(t), true, t);
  for (const t of ['Hello, this is Nikhil. I am calling about the lamp.\nYes, Nikhil here.', 'She said "Nikhil is late" and Nikhil likes lamps.', 'So I told them, Nikhil, slow down.']) assert.equal(calls(t), false, t);
  env.record(CALL.replace("So on Friday I carried", 'Nikhil, on Friday I carried').replace('Yes, I will bring the sleep diary.', 'Yes, I will bring the sleep diary, Nikhil.')); tell(env, win); env.go();
  assert.deepEqual([log(env)[0].me, log(env)[0].st, said(env).length], ['', 'seen', 1]);
});
test('a voice the recorder knows has a name in place of S1: his own is him whatever the answer says, another one is that person', () => {
  const env = world({ who: () => ({ ...WHO, me: '', me_sure: 0, me_proof: '', people: [] }) }); env.record(CALL.replace(/S1:/g, 'Nick:').replace(/S2:/g, 'Pat Quay:')); tell(env, win, hard); env.go();
  const t = log(env)[0]; assert.deepEqual([t.me, t.st, t.ps], ['Nick', 'read', [{ l: 'Pat Quay', n: 'Pat Quay', s: 0.98, p: -1 }]]); assert.equal(joys(env).length, 2);
  const c = D.calls(env).find(x => /File name: Phone call with Pat Quay/.test(x)); assert.match(c, /HIS WORDS: So on Friday I carried the big shelf/); assert.match(c, /Pat Quay: Could you bring the sleep diary/);
  const care = world({ who: () => ({ ...WHO, me: 'S2', people: [] }) }); care.record(CALL.replace(/S1:/g, 'Nikhil:').replace(/S2:/g, 'Dr. Fig:')); tell(care, win); care.go(); assert.deepEqual([log(care)[0].me, log(care)[0].ps], ['Nikhil', [{ l: 'Dr. Fig', n: 'Dr. Fig', s: 0.98, p: 0 }]]);
});
test('a long turn is cut at the ends of sentences, each piece with about its own time, and all of it is read', () => {
  const many = Array.from({ length: 260 }, (_, i) => 'Then I walked past house number ' + (i + 1) + ' on the way.').join(' '), env = world();
  env.record(['[00:00:01] S1: ' + many, '[00:20:01] S2: What a walk that was.', '[00:20:05] S1: I carried the big shelf up the stairs all by myself, and I did not stop once.', '[00:20:09] S2: I am proud of you for that one.'].join('\n')); tell(env, win); env.go(); while (log(env)[0].st !== 'read') D.next(env);
  const all = D.calls(env).filter(x => /File name: Phone call/.test(x)).join('\n'); for (let i = 1; i <= 260; i++) assert.ok(all.includes('house number ' + i + ' on the way.'), 'house ' + i + ' was read'); assert.ok(all.includes('I am proud of you'));
  assert.match(all, /12:30 PM\] HIS WORDS: Then I walked past house number 1 /); assert.match(all, /12:4\d PM\] HIS WORDS: Then I walked past/); assert.equal(joys(env)[0].time, '12:50');
});
test('a session in his calendar at that time settles who it was', () => {
  const env = world({ who: () => ({ ...WHO, people: [{ label: 'S2', name: 'Dr. Fig', sure: 0.55, proof: 'How has it been since our session' }] }) }), prev = env.route;
  env.route = (c) => (/calendar\/v3\/calendars\/primary\/events\?/.test(c.url) ? { code: 200, body: { kind: 'calendar#events', items: [{ summary: 'Session with Dr. Fig', status: 'confirmed', start: { dateTime: '2026-11-29T12:30:00-09:00' }, end: { dateTime: '2026-11-29T13:20:00-09:00' } }] } } : prev(c));
  env.record(CALL); tell(env); env.go(); assert.equal(log(env)[0].ps[0].s, 0.95); assert.match(asked(env), /In his calendar at that time: "Session with Dr\. Fig"/);
});
test('private words, work and words that call for the card are not read; the one who treats him has heard them, anybody else has not', () => {
  const text = CALL + '\n[00:00:50] S1: private: the thing with the key.\n[00:00:58] S1: I do not want to be alive anymore.\n[00:01:10] S1: The VINE mentors need their list.';
  for (const name of ['Dr. Fig', 'Kristy']) {
    const env = world({ who: () => ({ ...WHO, people: [{ label: 'S2', name, sure: 0.95, proof: 'How has it been since our session' }] }) }); env.record(text); tell(env); env.go();
    assert.ok(!/key|alive|VINE/.test(D.calls(env).join())); assert.equal(((env.fsVal('brief_today') || {}).first || []).length, name === 'Kristy' ? 1 : 0, name);
    assert.equal(JSON.parse(env.props.NWP_CARE || '[]').length, 1);
  }
});
test('a mark the voice sorter made for a recording with several people goes when the voices show that he said no such thing; his own stays, and so does one from what he typed meanwhile', () => {
  const began = Date.parse('2026-11-29T21:30:00Z'), typed = began + 20 * 60000, dark = 'I do not want to be alive anymore.';
  const run = (line, sorter) => {
    const env = world({ who: () => ({ ...WHO, people: [{ label: 'S2', name: 'Kristy', sure: 0.95, proof: 'How has it been since our session' }] }), props: { NWC_FIRST: JSON.stringify([{ at: new Date(began).toISOString(), id: 'sorter', ...sorter }, { at: new Date(typed).toISOString(), id: 'typed' }]), NWP_CARE: JSON.stringify(sorter.several ? [typed] : [began, typed]) } });
    env.run('setupHandoff'); env.record(CALL + '\n[00:00:58] ' + line); tell(env); env.go(); assert.ok(!/alive/.test(D.calls(env).join() + JSON.stringify([env.fs, env.rows(), env.props])), 'the words are nowhere');
    return { first: env.fsVal('brief_today').first.map(x => x.id), care: JSON.parse(env.props.NWP_CARE).map(t => (t === began ? 'began' : t === typed ? 'typed' : t)), all: env.fsVal('brief_today').first, env };
  };
  const hers = run('S2: ' + dark, {}); assert.deepEqual([hers.first, hers.care], [['typed'], ['typed']], 'her words');
  const his = run('S1: ' + dark, {}); assert.deepEqual([his.first, his.care], [['sorter', 'typed'], ['began', 'typed']], 'his own');
  // The sorter was not sure who it was: once it is known that it was him, his own mark takes its place; when it was not him it goes.
  const known = run('S1: ' + dark, { several: 1 }); assert.ok(known.all.length === 2 && !known.all.some(x => x.id === 'sorter') && !/several/.test(known.env.props.NWC_FIRST), known.env.props.NWC_FIRST);
  assert.deepEqual(run('S2: ' + dark, { several: 1 }).first, ['typed']);
  D.next(hers.env); assert.deepEqual(hers.env.fsVal('brief_today').first.map(x => x.id), ['typed']); assert.equal(JSON.parse(hers.env.props.NWK_WHOSE).length, 1, 'looked at once');
});
test('without the recorder\'s text: words of a voice that may be his bring up the card; the draft for the people who treat him does not say it was him, and the app gets the time and nothing else', () => {
  const run = (said) => { const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup(); env.addAudio('20261129 112000-TC.m4a', said, 60); env.twoRuns(); env.run('sortVoiceNow'); const app = (env.fsVal('brief_today') || {}).first || []; assert.ok(app.every(x => Object.keys(x).sort().join() === 'at,id'), JSON.stringify(app)); return { app, first: JSON.parse(env.props.NWC_FIRST || '[]'), care: JSON.parse(env.props.NWP_CARE || '[]').length }; };
  const two = run('Speaker 1: Some days I do not want to be alive anymore.\nSpeaker 2: I am here, tell me.'); assert.deepEqual([two.app.length, two.first[0].several, two.care], [1, 1, 0], JSON.stringify(two));
  const him = run('Nikhil: Some days I do not want to be alive anymore.\nSpeaker 2: I am here, tell me.'); assert.deepEqual([him.app.length, him.first[0].several, him.care], [1, undefined, 1], JSON.stringify(him));
  const alone = run('Speaker 1: Some days I do not want to be alive anymore.'); assert.deepEqual([alone.app.length, alone.first[0].several, alone.care], [1, undefined, 1], JSON.stringify(alone));
  assert.equal(run('Speaker 1: The soup is on the stove.\nSpeaker 2: Some days I do not want to be alive anymore.').first.length, 0);
});
test('a talk with a friend: what he did today is filed; intimate words and what he tells about years ago stay in the private log', () => {
  const env = world({ who: () => ({ ...WHO, me_proof: 'I baked the bread by myself today', people: [{ label: 'S2', name: '', sure: 0.2, proof: 'x' }], how: 'together' }) });
  env.record(['[00:00:01] S1: I baked the bread by myself today and it is so good.', '[00:00:08] S2: It smells great. How is the choir going these days?', '[00:00:12] S1: When I was little the choir master scared me.', '[00:00:18] S2: Really? You never told me that.',
    '[00:00:22] S1: I was on a dating app for a week and it made me feel small.', '[00:00:30] S2: Oh, I know what you mean. It is hard out there.', '[00:00:36] S1: I have to return the big pan on Monday.'].join('\n'));
  tell(env, item({ kind: 'win', quote: 'I baked the bread by myself today', what: 'x' }), item({ kind: 'worry', quote: 'When I was little the choir master scared me', what: 'x' }), item({ kind: 'challenge', quote: 'I was on a dating app for a week and it made me feel small', what: 'x' }),
    taskItem({ title: 'Return the big pan', quote: 'I have to return the big pan on Monday', steps: [{ action: 'Return the pan', first: '' }] }));
  env.go(); assert.deepEqual(joys(env).map(e => e.what), ['I baked the bread by myself today'], JSON.stringify(said(env)));
  const went = (re) => said(env).find(r => re.test(r.Quote)); assert.equal(went(/choir master/).Status, 'ignored'); assert.match(went(/choir master/).Went_To, /^something from years ago, told in a talk: kept for the history page/);
  assert.equal(went(/dating/).Status, 'ignored'); assert.match(went(/dating/).Went_To, /^intimate words from a talk: kept in this log only/);
  assert.ok(env.ledgerObjs().some(x => x.Parent_Task === 'Return the big pan')); assert.ok(!/choir master|dating/.test(JSON.stringify(env.fs)));
});

console.log('\n[When they last spoke]');
test('messages count too: a WhatsApp chat he exported, and one he pasted into the Brain Dump', () => {
  const env = world(), met = () => JSON.parse(row(env, 'talk:met') || '{}');
  env.gd.put({ id: 'wa1', name: 'WhatsApp Chat with Dr Fig.txt', mime: 'text/plain', text: '[11/29/26, 12:10:03 PM] Nikhil: see you soon\n[11/29/26, 12:12:09 PM] Dr Fig: see you', modified: '2026-11-29T21:20:00Z' }); tell(env); env.go();
  assert.equal(new Date(met().fig).toISOString(), '2026-11-29T21:12:00.000Z');
  env.setBd([{ h: 'Sunday, Nov 29, 2026' }, '[1:40 PM, 11/29/2026] Dr Fig: thanks for the note\n[1:42 PM, 11/29/2026] Nikhil: any time', '[1:50 PM, 11/29/2026] Rob: lunch?']); D.next(env);
  assert.equal(new Date(met().fig).toISOString(), '2026-11-29T22:42:00.000Z'); assert.deepEqual(Object.keys(met()), ['fig']);
  assert.equal(JSON.parse(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwkLast_(0, 0))')).how, 'messages'); assert.equal(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwkLast_(1, 0))'), 'null');
});
test("without the recorder's transcript this project's own says who was in it, for when they last spoke; his words are read as before", () => {
  const { cEnv } = require('./consolidate-test'), DRAFT = CALL.replace(/^\[[^\]]+\] S(\d):/gm, 'Speaker $1:');
  const run = (files, set) => {
    const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true' } }).setup(); if (set !== null) state(env, 'provider:set', JSON.stringify(SET)); env.go(); env.advance(3 * 60000); env.who = 0;
    env.route = ((was) => (c) => (/\/files\/[^/?]+\?fields=id(?:,|%2C)parents/.test(c.url) ? { code: 200, body: { id: 'x', parents: ['foOne'] } } : /\/files\?q=/.test(c.url) && /'foOne' in parents.*transcript\.txt/.test(decodeURIComponent(c.url)) ? { code: 200, body: { files } } : was(c)))(env.route);
    env.gemReply = ((was) => (c) => { if (!/told the voices apart/.test(JSON.stringify(c.body.systemInstruction || {}))) return was(c); env.who++; return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ ...WHO, people: [{ ...WHO.people[0], label: 'Speaker 2' }] }) }] } }], usageMetadata: {} } }; })(env.gemReply);
    env.addAudio('20261129 133100-New.m4a', DRAFT, 60); env.twoRuns(); env.go(); env.go(); return env;
  };
  const env = run([]), t = log(env)[0]; assert.deepEqual([env.who, log(env).length, t.id, t.me, t.st, t.how, t.ps.map(p => [p.n, p.p])], [1, 1, '', '', 'seen', 'call', [['Dr. Fig', 0]]]);
  assert.equal(new Date(t.at).toISOString(), '2026-11-29T22:31:00.000Z'); assert.ok(t.end - t.at >= 30000); assert.equal(JSON.parse(inCtx(env, 'NWC = nwcFresh_(); JSON.stringify(nwkLast_(0, 0))')).how, 'call');
  assert.match(env.rows().find(r => r.Source === 'Recorded talk').Went_To, /^a phone call with Dr\. Fig \(Speaker 2, 92% sure\).*for the names only$/); assert.ok(env.rows().some(r => r.Source === 'Voice memo'), 'his words are still read');
  // When the recorder's own is there it is read there; with nobody in the settings nothing is asked.
  assert.deepEqual([run([{ id: 'r1', name: 'x.transcript.txt', size: '900' }]).who, run([{ id: 'r1', name: 'x.transcript.txt', size: '0' }]).who, run([], null).who], [0, 1, 0]);
});
test('turns: a "mm-hmm" in between does not cut his sentence in two; an answer to a question stays', () => {
  const env = world(), T = (l) => JSON.parse(inCtx(env, `JSON.stringify(nwkTurns_(${JSON.stringify(l.join('\n'))}))`)).map(x => x.l + ': ' + x.t);
  assert.deepEqual(T(['[00:00:01] S1: I went to the-', '[00:00:03] S2: Uh-huh', '[00:00:04] S1: ...shop and-', '[00:00:06] S2: Right.', '[00:00:07] S1: ...bought a lamp.', '[00:00:09] S2: Did it fit?', '[00:00:10] S1: Yes.', '[00:00:12] S2: Okay.', 'and the rest of that line']), ['S1: I went to the shop and bought a lamp.', 'S2: Did it fit?', 'S1: Yes.', 'S2: Okay. and the rest of that line']);
  assert.deepEqual(T(['[00:00:01] S1: One thing-', '[00:00:02] S2: No wait, let me say this first please', '[00:00:09] S1: ...is the lamp.']), ['S1: One thing-', 'S2: No wait, let me say this first please', 'S1: ...is the lamp.']);
});

test('a run says in the log what its model calls took, by step, so what each costs can be looked up', () => {
  const env = world(); env.record(CALL); tell(env, win);
  env.gemReply = ((was) => (c) => { const r = was(c); r.body.usageMetadata = { promptTokenCount: 1200, candidatesTokenCount: 80, thoughtsTokenCount: 20 }; return r; })(env.gemReply); env.go();
  const line = env.logRows().filter(r => /^run: /.test(String(r[5]))).pop(), n = Number(/; model calls: [^;]*Drive (\d+) \((\d+)k in, (\d+) out\)/.exec(line[5])[1]);
  assert.ok(n >= 2, line[5]); assert.deepEqual([Number(line[3]) % 1200, Number(line[4]) % 100, Number(line[3]) >= 2400], [0, 0, true]);
});
test('what is the same for every text of a run stands first in each call, word for word, and his lists are all still in it', () => {
  const env = world(); env.record(CALL); tell(env); env.setBd([{ h: 'Sunday, Nov 29, 2026' }, "the lamp shop has a cat (from Nikhil's World, 11:00 AM)"]); env.go();
  const all = env.gemCalls.map(c => c.body.contents[0].parts[0].text).filter(t => /^Open Ledger tasks/m.test(t)), start = (t) => t.slice(0, t.search(/^Source: /m)); assert.ok(all.length >= 2);
  assert.equal(new Set(all.map(start)).size, 1); assert.match(start(all[0]), /^High recall\.[\s\S]*\nCorrections[\s\S]*\nOpen Ledger tasks \(exact names\): \[[\s\S]*\nFinished in the last 14 days/);
  for (const t of all) assert.match(t.slice(start(t).length), /^Source: [^\n]+\nNow: [^\n]+\nOpen steps[^\n]+\nOpen task lines[^\n]+\nWaiting predictions[\s\S]*<<<CONTENT/);
});

test('a finished job and an outcome from school are history, while yesterday and today still count', () => {
  const school = 'Back then I built the school stage', earlier = 'The hall flooded in my first year of school';
  const recent = 'Yesterday I painted the garden gate', now = 'This morning the bus arrived on time';
  const env = world({ who: () => ({ ...WHO, me_proof: recent }) }), before = env.gemReply, requests = [];
  require('./bd-send-test').withDocsApi(env);
  env.fsPut('practice_log_2026_11_26', { date:'2026-11-26',entries:[{
    id:'p_bus', at:'2026-11-26T18:00:00Z', practiceId:'prediction-log', source:'manual', prediction:'The bus will arrive late', before:6
  }] });
  env.gemReply = c => {
    const sys = c.body.systemInstruction?.parts[0].text || '';
    if (!/^(?:A program took sentences|Sort these history)/.test(sys)) return before(c);
    const text = c.body.contents[0].parts[0].text, sort = /^Sort/.test(sys);
    if (!sort) requests.push(text);
    const items = sort ? JSON.parse(text).fresh.map(x=>({n:x.n,part:1,same:0})) :
      text.split('\n').filter(l=>/^\d+ \| /.test(l)).map(l => ({n:Number(l.split(' | ')[0]), is:/school/.test(l.split(' | ')[2])?'past':'now'}));
    return {code:200,body:{candidates:[{content:{parts:[{text:JSON.stringify({items})}]}}],usageMetadata:{}}};
  };
  env.record(['[00:00:01] S2: How have things been going?', ...[school,earlier,recent,now].map((q,i)=>'[00:00:' + (12+6*i) + '] S1: '+q+'.'), '[00:00:45] S2: Okay, thank you.'].join('\n'));
  const done = (quote, what) => item({kind:'done',confidence:0.98, said:'plain', done_by:'me', match_tasks:[], quote,what});
  const outcome = (quote) => item({kind:'outcome',confidence:0.98,quote,prediction_ids:['p_bus'],outcome:quote,result:"didn't",after:2});
  tell(env,done(school,'Build the school stage'),outcome(earlier),done(recent,'Paint the garden gate'),outcome(now));
  env.go();
  assert.equal(requests.length,1);
  for(const q of [school,earlier,recent,now]) assert.ok(requests[0].split('\n').some(l=>l.split(' | ')[2]===q),requests[0]);
  const rows = said(env), which = q => rows.find(r=>r.Quote===q);
  for (const q of [school,earlier]) assert.match(which(q).Went_To,/kept for the history page/);
  const page = env.docs[env.props.HISTORY_DOC_ID].children.map(p=>p.text).join('\n');
  assert.match(page,/school stage/); assert.match(page,/hall flooded/);
  assert.doesNotMatch(JSON.stringify(env.ledgerObjs()),/school stage/);
  assert.equal(which(recent).Status,'filed',JSON.stringify(which(recent)));
  assert.ok(env.ledgerObjs().some(r=>r.Done === true && /garden gate/i.test(r.Parent_Task) && /^2026-11-28/.test(r.Completed_At)));
  assert.equal(which(now).Status,'filed',JSON.stringify(which(now)));
  assert.match(JSON.stringify(env.fsVal('practice_log_2026_11_26')),/arrived on time/);
  assert.doesNotMatch(JSON.stringify(env.fs),/hall flooded/);
  assert.match(env.ctx.nwkKeep_({kind:'done',quote:school}),/kept for the history page/);
  assert.equal(env.ctx.nwkKeep_({kind:'done',quote:'Today I finished the book I started years ago'}),'');
});

test('a first talk with somebody new: how he has been lately is filed on that day; his past and what he is like in general wait for the history page; a question at the table is no task', () => {
  const env = world({ who: () => ({ ...WHO, me_proof: 'lately I wake up at four every night', people: [{ label: 'S2', name: '', sure: 0.2, proof: 'x' }], how: 'call' }) }), asks = [], before = env.gemReply;
  require('./bd-send-test').withDocsApi(env);
  env.gemReply = (c) => {
    if (/^Sort these history/.test(c.body.systemInstruction?.parts[0].text)) {
      const { fresh } = JSON.parse(c.body.contents[0].parts[0].text);
      const items = fresh.map(x => ({ n: x.n, part: x.words.includes('arm') ? 4 : 7, same: 0 }));
      return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] } };
    }
    if (!/A program took sentences of Nikhil's out of a recorded talk/.test(JSON.stringify(c.body.systemInstruction || {}))) return before(c);
    const text = c.body.contents[0].parts[0].text; asks.push(text); env.gemCalls.pop();
    const is = (l) => /broke my arm/.test(l) ? { is: 'past', then: 'in school' } : /always been hard/.test(l) ? { is: 'general' } : /Do you want some tea/.test(l) ? { is: 'nothing' } : { is: 'now' };
    return { code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify({ items: text.split('\n').filter(l => /^\d+ \| /.test(l)).map(l => ({ n: Number(l.split(' | ')[0]), ...is(l.split(' | ')[2]) })) }) }] } }], usageMetadata: {} } };
  };
  env.record(['[00:00:01] S2: Tell me a little about yourself.', '[00:00:04] S1: I broke my arm in school and it healed slowly.', '[00:00:12] S1: Starting things has always been hard for me.', '[00:00:18] S1: lately I wake up at four every night and lie there.', '[00:00:26] S1: This week I cooked twice by myself.',
    '[00:00:30] S1: Do you want some tea?', '[00:00:33] S1: I have to send you the sleep diary tomorrow.', '[00:00:38] S2: Good, thank you.'].join('\n'));
  tell(env, item({ kind: 'challenge', quote: 'I broke my arm in school and it healed slowly', what: 'x' }), item({ kind: 'challenge', quote: 'Starting things has always been hard for me', what: 'x' }), item({ kind: 'challenge', quote: 'lately I wake up at four every night and lie there', what: 'x' }), item({ kind: 'win', quote: 'This week I cooked twice by myself', what: 'x' }),
    taskItem({ title: 'Ask about tea', quote: 'Do you want some tea?', steps: [{ action: 'Ask', first: '' }] }), taskItem({ title: 'Send the sleep diary', quote: 'I have to send you the sleep diary tomorrow', steps: [{ action: 'Send it', first: '' }] }));
  env.go(); assert.equal(asks.length, 1); assert.deepEqual(joys(env).map(e => e.what).sort(), ['This week I cooked twice by myself', 'lately I wake up at four every night and lie there']);
  const went = (re) => said(env).find(r => re.test(r.Quote)).Went_To; assert.match(went(/broke my arm/), /^history \(in school\), told in a talk: kept for the history page/); assert.match(went(/always been hard/), /^about himself in general, told in a talk: kept for the history page/); assert.match(went(/Do you want some tea/), /no task: kept in this log only/);
  const tasks = env.ledgerObjs().map(x => x.Parent_Task); assert.ok(tasks.includes('Send the sleep diary')); assert.ok(!tasks.includes('Ask about tea')); assert.ok(!/broke my arm|always been hard/.test(JSON.stringify(env.fs)));
  const history = env.docs[env.props.HISTORY_DOC_ID];
  assert.ok(history, JSON.stringify(env.ctx.NWC?.notes));
  const page = history.children.map(l => l.text).join('\n');
  assert.match(page, /Health\nI broke my arm in school and it healed slowly.*in a phone call/);
  assert.match(page, /What I'm like\nStarting things has always been hard for me/);
  assert.doesNotMatch(page, /wake up at four|cooked twice|tea/);
  const current = env.ctx.nwjCurrent_('I broke my arm in school and it healed slowly. This week I cooked twice by myself.');
  assert.equal(current, 'This week I cooked twice by myself.');
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
