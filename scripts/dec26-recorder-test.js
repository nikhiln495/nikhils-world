// Dec 26, 2026 build (NW Inbox, tools/inbox/Recorder.gs): who writes his recordings down can be switched, and every recording is read, also one that got stuck on the way.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-recorder-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js, scripts/drive-fake.js). Invented people and recordings only.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem } = require('./consolidate-test');
const D = require('./dec24-drive-test'), { inCtx } = D;
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const MIN = 60000, HOUR = 60 * MIN, T0 = Date.parse('2026-11-29T22:30:00Z');
const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';

console.log('\n[Who writes them down]');
// A recording in the recorder's own folder, for the voice run (DriveApp). parts: seconds of each. text: the recorder's transcript, null: none.
function voice(o = {}) {
  const e = cEnv({ props: { NWI_REQUIRE_MANIFEST: 'true', RECLY_ROOT_FOLDER_ID: 'foRec', VOICE_IMPORT_AFTER: '2026-11-01T00:00:00Z', ...(o.props || {}) } }).setup();
  Object.assign(e.drive.folders, { foRec: { id: 'foRec', name: 'Recorder', parent: 'root' }, foMonth: { id: 'foMonth', name: '2026-11', parent: 'foRec' } });
  e.record = (parts, text, more = {}) => {
    const start = more.start || e.ctx.Date.now() - parts.reduce((a, b) => a + b, 0) * 1000 - 5 * MIN, ended = new Date(start + parts.reduce((a, b) => a + b, 0) * 1000 + MIN), id8 = more.id || 'AB12CD34', key = stamp(start) + '_watch_' + id8, dir = 'fo' + id8;
    e.drive.folders[dir] = { id: dir, name: key, parent: 'foMonth' };
    const files = parts.map((sec, i) => { const f = e.addFile({ name: key + '_p00' + (i + 1) + '_mono.m4a', mime: 'audio/x-m4a', size: 4000, parent: dir, created: ended, updated: ended }); e.worker[f.id] = { text: (more.worker || [])[i] === undefined ? 'Speaker 1: the worker heard part ' + (i + 1) : more.worker[i], seconds: sec }; return f; });
    const put = (name, body, mime) => e.addFile({ name: key + name, mime, text: body, size: Buffer.byteLength(body), parent: dir, created: ended, updated: ended });
    if (more.meta !== null) put('.meta.json', JSON.stringify({ schema: 1, status: 'finalized', tracks: ['mono'], source: 'watch', recordingId: id8 + '012345678901234567', startedAt: new Date(Math.floor(start / 1000) * 1000).toISOString(), drive: { folderId: dir }, parts: files.map((f, i) => ({ part: i + 1, file: f.name, track: 'mono', bytes: 4000, durationSec: parts[i] })) }), 'application/json');
    if (text !== null) put('.transcript.txt', text, 'text/plain');
    return { key, files, put };
  };
  const runs = e.jobs.length; e.used = () => e.jobs.length - runs;
  e.doc = () => Object.values(e.docs).map(d => (d.children || []).map(x => x.text).join('\n')).join('\n');
  e.block = (f) => { const all = Object.values(e.docs).flatMap(d => (d.children || []).map(x => x.text)); return all.find(t => t.includes('Source audio: https://drive.google.com/file/d/' + f.id + '/view')); };
  e.sort = () => JSON.parse(e.props.SORT_QUEUE || '{}');
  return e;
}
const TWO = '[00:00:02] S1: The kettle is on the blue shelf.\n[00:04:40] S1: I will paint the gate on Friday. The brush is in the shed and the paint is by the door. It has to dry for a day before the rain comes.\n[00:05:30] S1: Then I will sit down with a book.';
test('the recorder\'s own text is written down in one run, in the worker\'s format, without a cloud job; every part has the words of its time', () => {
  const e = voice(), r = e.record([300, 120], TWO); e.run('runVoiceInbox');
  assert.equal(e.used(), 0, 'no cloud job'); assert.equal(JSON.parse(e.props.VOICE_USED || '{"minutes":0}').minutes || 0, 0);
  const [a, b] = r.files.map(e.block);
  assert.match(a, /^\(voice memo, 1:1\d PM, 5 min 0 s, part 1 of 2, automatic draft, speakers as heard\)\nAutomatic draft — written down by the recorder \(ElevenLabs\)/); assert.match(a, /\[Section 1\/1 · 00:00:00–00:05:00\]\nSpeaker 1: The kettle is on the blue shelf\.\nSpeaker 1: I will paint the gate on Friday\./);
  assert.match(b, /^\(continued, part 2 of 2, /); assert.match(b, /\[Section 1\/1 · 00:05:00–00:07:00\]/); assert.match(b, /Speaker 1: Then I will sit down with a book\./); assert.ok(!/kettle/.test(b));
  assert.equal((a + b).replace(/Speaker 1: /g, '').match(/It has to dry for a day before the rain comes\./g).length, 1, 'nothing twice and nothing lost');
  r.files.forEach(f => assert.match(e.drive.files[f.id].desc, /^NW Inbox processed: /));
  assert.deepEqual(Object.keys(e.sort()), [], 'and it is sorted'); assert.match(e.doc(), /\(sorted into Nikhil's World: nothing to file\)/);
});
test('while that text can still come it waits; 45 minutes after the end the worker does it, also for an empty text and one in another script', () => {
  const e = voice(), r = e.record([60], null); e.run('runVoiceInbox'); assert.equal(e.used(), 0); assert.equal(e.block(r.files[0]), undefined);
  e.advance(50 * MIN); e.twoRuns(); assert.equal(e.used(), 1); assert.match(e.block(r.files[0]), /the worker heard part 1/);
  for (const text of ['', '[00:00:01] S1: ಅಲ್ಲಿ ಹೋಗೋಣ ಬನ್ನಿ ಒಂದು ನಿಮಿಷ ನೋಡೋಣ ಎಷ್ಟು ಅಂತ ಹೋಗೋಕೆ ಮುಂಚೆ ನನಗೆ ಬೇಕು total ಅಂತ']) {
    const x = voice(), q = x.record([60], text); x.advance(50 * MIN); x.twoRuns(); assert.equal(x.used(), 1, JSON.stringify(text)); assert.match(x.block(q.files[0]), /the worker heard part 1/);
  }
  // A recording that is still going on: its parts wait, and the text comes at the end.
  const g = voice(), p = g.record([300], null, { meta: null }); g.run('runVoiceInbox'); assert.equal(g.used(), 0); assert.equal(g.block(p.files[0]), undefined);
});
test('the switch in the app: on Gemini the worker writes everything down as before; when the app\'s data cannot be read the last choice holds', () => {
  const e = voice(); e.fsPut('settings_recordings', { by: 'gemini', at: '2026-11-29T20:00:00Z' }); const r = e.record([60], '[00:00:01] S1: The kettle is on the blue shelf.'); e.twoRuns();
  assert.equal(e.used(), 1); assert.match(e.block(r.files[0]), /the worker heard part 1/); assert.equal(e.props.VOICE_TEXT_BY, 'gemini');
  const route = e.route; e.route = (c) => (/appdata\/settings_recordings/.test(c.url) ? { code: 503, body: {} } : route(c)); const s = e.record([60], '[00:00:01] S1: The lamp is new.', { id: 'EF56GH78' }); e.twoRuns(); assert.equal(e.used(), 2); assert.match(e.block(s.files[0]), /the worker heard/);
  e.route = route; e.fsPut('settings_recordings', { by: 'elevenlabs', at: '2026-11-29T21:00:00Z' }); const t = e.record([60], '[00:00:01] S1: The rug is red.', { id: 'IJ90KL12' }); e.run('runVoiceInbox'); assert.equal(e.used(), 2); assert.match(e.block(t.files[0]), /Speaker 1: The rug is red\./);
});
test('Gemini off (geminiVoiceOff): the recorder\'s text is still written down, late and in any script; no sound goes to the worker, and geminiVoiceOn brings it back', () => {
  const e = voice(); e.run('geminiVoiceOff'); assert.equal(e.props.VOICE_GEMINI, 'false');
  const r = e.record([60], '[00:00:01] S1: The kettle is on the blue shelf.'), none = e.record([60], null, { id: 'EF56GH78' });
  const kn = e.record([60], '[00:00:01] S1: ಅಲ್ಲಿ ಹೋಗೋಣ ಬನ್ನಿ ಒಂದು ನಿಮಿಷ ನೋಡೋಣ ಎಷ್ಟು ಅಂತ ಹೋಗೋಕೆ ಮುಂಚೆ ನನಗೆ ಬೇಕು total ಅಂತ', { id: 'IJ90KL12' });
  e.run('runVoiceInbox'); assert.match(e.block(r.files[0]), /Speaker 1: The kettle/); assert.match(e.block(kn.files[0]), /ಅಲ್ಲಿ ಹೋಗೋಣ/);
  e.advance(3 * HOUR); e.twoRuns(); assert.equal(e.used(), 0, 'no cloud job'); assert.equal(e.block(none.files[0]), undefined); assert.equal(Object.keys(e.props).filter(k => k.startsWith('NWI_CLOUD_') && /uploading|ready|starting|waiting/.test(e.props[k])).length, 0);
  none.put('.transcript.txt', '[00:00:01] S1: The lamp is new.', 'text/plain'); e.advance(HOUR); e.twoRuns(); assert.match(e.block(none.files[0]), /Speaker 1: The lamp is new/); assert.equal(e.used(), 0);
  const back = e.record([60], null, { id: 'MN34OP56' }); e.advance(50 * MIN); e.twoRuns(); assert.equal(e.used(), 0); e.run('geminiVoiceOn'); e.twoRuns(); assert.equal(e.used(), 1); assert.match(e.block(back.files[0]), /the worker heard part 1/);
});
test('Gemini off while a job waits to start or needs a new launch: nothing more is sent, and the brief does not call it stuck', () => {
  const e = voice(), o = e.record([60], null, { start: e.ctx.Date.now() - 3 * HOUR }); delete e.worker[o.files[0].id]; e.run('runVoiceInbox'); assert.equal(e.used(), 1);
  e.run('geminiVoiceOff'); e.advance(2 * HOUR); e.twoRuns(); assert.equal(e.used(), 1, 'no second launch'); e.advance(12 * HOUR); assert.equal(inCtx(e, 'nwhStuck_(new Date())'), null);
  const p = voice({ props: { VOICE_GEMINI: 'false' } }); p.fsPut('settings_recordings', { by: 'gemini' }); const s = p.record([60], '[00:00:01] S1: The rug is red.'); p.run('runVoiceInbox'); assert.equal(p.used(), 0); assert.match(p.block(s.files[0]), /The rug is red/, 'also when the app still says Gemini');
});
test('two cloud jobs under way do not hold it up', () => {
  const e = voice(); for (const id of ['AAAA1111', 'BBBB2222']) { const o = e.record([60], null, { id, start: e.ctx.Date.now() - 3 * HOUR }); delete e.worker[o.files[0].id]; } e.run('runVoiceInbox'); assert.equal(e.used(), 2);
  const r = e.record([60], '[00:00:01] S1: The kettle is on the blue shelf.'); e.run('runVoiceInbox'); assert.equal(e.used(), 2); assert.match(e.block(r.files[0]), /Speaker 1: The kettle/);
});
test('the voices keep their names: his own is Nikhil, one the recorder knows keeps its name, the others a number', () => {
  const names = (labels) => JSON.parse(JSON.stringify(inCtx(cEnv().setup(), `nwtNames_(${JSON.stringify(labels.map(l => ({ l })))})`)));
  assert.deepEqual(names(['S2', 'Nick', 'S1', 'grandpa', 'work']), { S1: 'Speaker 1', S2: 'Speaker 2', Nick: 'Nikhil', grandpa: 'Grandpa', work: 'Speaker 3' }); assert.deepEqual(names(['S4']), { S4: 'Speaker 1' });
  const e = voice(), r = e.record([60], '[00:00:01] Nick: I fixed the lamp.\n[00:00:09] S2: And what about the door?\n[00:00:12] Nick: Tomorrow.'); e.run('runVoiceInbox');
  assert.match(e.block(r.files[0]), /Nikhil: I fixed the lamp\.\nSpeaker 2: And what about the door\?\nNikhil: Tomorrow\./);
  assert.match(e.doc(), /\(not sorted into Nikhil's World here: a talk, read in the hourly run\)/); assert.deepEqual(Object.keys(e.sort()), [], 'the hourly run reads it (Talks.gs)');
});
test('a part without speech no longer keeps a recording waiting for good, from the recorder or from the worker', () => {
  const e = voice(), r = e.record([300, 60], '[00:00:02] S1: The kettle is on the blue shelf.'); e.run('runVoiceInbox');
  assert.match(e.block(r.files[1]), /^\(continued, part 2 of 2, .+\n[\s\S]*\[No intelligible speech\]\n/); assert.deepEqual(Object.keys(e.sort()), []); assert.match(e.doc(), /\(sorted into Nikhil's World: nothing to file\)/);
  const g = voice(); g.fsPut('settings_recordings', { by: 'gemini' }); const s = g.record([300, 60], null, { worker: ['Speaker 1: The kettle is on the blue shelf.', ''] }); g.twoRuns(); g.run('sortVoiceNow');
  assert.match(g.block(s.files[1]), /\[No intelligible speech\]/); assert.deepEqual(Object.keys(g.sort()), []); assert.match(g.doc(), /\(sorted into Nikhil's World: nothing to file\)/);
  const one = voice(); one.fsPut('settings_recordings', { by: 'gemini' }); const o = one.record([60], null, { worker: [''] }); one.twoRuns(); assert.equal(one.block(o.files[0]), undefined, 'a recording with nothing in it at all is still left out'); assert.match(one.drive.files[o.files[0].id].desc, /Skipped/);
});

console.log('\n[Every recording is read]');
const WHO = { me: 'S1', me_sure: 0.95, me_proof: 'I carried the big shelf up the stairs', people: [], how: 'together', how_sure: 0.9 };
const json = (v) => ({ code: 200, body: { candidates: [{ content: { parts: [{ text: JSON.stringify(v) }] } }], usageMetadata: {} } });
const state = (env, key) => (env.gs[env.logId()].tabs.State.find(r => r[0] === key) || [])[4] || '';
const joys = (env, m = '2026_11') => ((env.fsVal('practice_joy_' + m) || {}).entries || []).filter(e => !e.deleted && e.consolidator);
const tell = (env, ...items) => { env.model.length = 0; env.model.push({ re: /[\s\S]/, items: (p) => { const c = String(p).split('<<<CONTENT')[1] || ''; return items.filter(it => c.includes(it.quote)); } }); };
const win = (quote) => item({ kind: 'win', quote, what: 'x' });
// The recorder's files as the hourly run sees them (Drive's API). at: when it began. text: its transcript, null: none. blocks: what this project's transcript Doc has of each part.
function world(o = {}) {
  const env = D.world({ ...o, props: { RECLY_ROOT_FOLDER_ID: 'foRec', RECORDINGS_FROM: '2026-11-01', ...(o.props || {}) } }), G = env.gd, before = env.gemReply;
  G.folder('foRec', 'Recorder'); G.folder('foMonth', '2026-11', 'foRec'); env.who_ = () => WHO; env.mine = () => ({ mine: '', sure: 0, proof: '', played: false }); env.asksWho = []; env.asksMine = [];
  env.gemReply = (c) => {
    const sys = JSON.stringify(c.body.systemInstruction || {}), text = c.body.contents[0].parts[0].text;
    if (/told the voices apart \(S1/.test(sys)) { env.asksWho.push(text); env.gemCalls.pop(); return json(env.who_(text)); }
    if (/Say which lines are Nikhil/.test(sys)) { env.asksMine.push(text); env.gemCalls.pop(); return json(env.mine(text)); }
    return before(c);
  };
  env.rec = (at, text, more = {}) => {
    const b = stamp(at) + '_watch_' + (more.id || 'AB12CD34'), dir = 'fo_' + b, end = at + 10 * MIN, ids = (more.parts || [1]).map(n => 'a' + n + '_' + b); G.folder(dir, b, 'foMonth');
    ids.forEach((id, i) => G.put({ id, name: b + '_p00' + (more.parts || [1])[i] + '_mono.m4a', mime: 'audio/mp4', parent: dir, bytes: Buffer.from('x'), modified: end, created: end, desc: (more.desc || [])[i] || 'NW Inbox processed: Automatic draft saved by cloud worker.' }));
    if (text !== null) G.put({ id: 't_' + b, name: b + '.transcript.txt', mime: 'text/plain', parent: dir, text, modified: end, created: end });
    (more.blocks || []).forEach((t, i) => { const id = inCtx(env, 'nwiTranscriptIds_()')[0], doc = env.docs[id]; doc.children.push({ text: '(' + (i ? 'continued, part ' + (i + 1) : 'voice memo, 9:00 AM, 5 min 0 s, part 1') + ' of ' + more.blocks.length + ', automatic draft, speakers as heard)\nAutomatic draft — every decoded audio interval processed; spoken-word accuracy and speaker labels unverified.\n' + t + '\nSource audio: https://drive.google.com/file/d/' + ids[i] + '/view', attrs: {}, doc, heading: 'NORMAL' }); });
    return { b, ids, mark: () => state(env, inCtx(env, `nwtMark_('${ids[0]}')`)) };
  };
  env.ctx.setupHandoff();
  // Only the step of this file: the recordings are there before the first run, so Drive does not say that they are new.
  env.settled = () => { env.gd.changes.length = 0; };
  return env;
}
const MEMO = '[00:00:01] S1: I repaired the garden gate this morning, all by myself. The hinge was the hard part.';
test('a memo that nothing had read is read once, on its own day; one that is still fresh is left to the usual way', () => {
  const env = world(), old = env.rec(T0 - 30 * HOUR, MEMO), young = env.rec(T0 - 3 * HOUR, '[00:00:01] S1: Three letters to the tax office are written and posted, finally.', { id: 'EF56GH78' }); env.settled();
  tell(env, win('I repaired the garden gate this morning, all by myself.'), win('Three letters to the tax office are written and posted, finally.')); env.go();
  assert.deepEqual(joys(env).map(e => [e.what, e.at.slice(0, 16)]), [['I repaired the garden gate this morning, all by myself.', new Date(T0 - 30 * HOUR).toISOString().slice(0, 16)]]);
  assert.match(old.mark(), /^here,done,/); assert.equal(young.mark(), ''); assert.equal(env.asksWho.length, 0, 'one voice: nobody to tell apart');
  assert.equal(env.rows().find(r => r.Kind === 'win').Source, 'Voice memo');
  const n = env.gemCalls.length; D.next(env); assert.equal(env.gemCalls.slice(n).filter(c => /garden gate/.test(JSON.stringify(c.body.contents))).length, 0, 'once');
  env.advance(12 * HOUR); env.go(); assert.equal(joys(env).length, 2, 'the other one after half a day, when still nothing has read it');
});
test('what the voice sorter filed from a memo is not filed again: then only what it does not look for is read', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, MEMO); env.settled(); env.props.SORT_DONE = JSON.stringify([r.b]); inCtx(env, `nwiSetList_('SORT_DONE', ['${r.b}'])`);
  tell(env, item({ kind: 'joy', quote: 'I repaired the garden gate this morning, all by myself.', what: 'x' }), item({ kind: 'challenge', quote: 'The hinge was the hard part.', what: 'x' })); env.go();
  assert.deepEqual(joys(env).map(e => e.kind), ['challenge']); assert.match(r.mark(), /^here,done,/);
});
test('a talk where it was not clear which voice is his: a better model says it line by line, and only his lines count', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, ['[00:00:01] S1: How did it go with the shelf?', '[00:00:04] S2: I carried the big shelf up the stairs all by myself this morning.', '[00:00:10] S1: I sold my boat last week and it broke my heart.', '[00:00:15] S2: And I will bring you the ladder on Friday.'].join('\n')); env.settled();
  env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); env.mine = () => ({ mine: '2,4', sure: 0.9, proof: 'I carried the big shelf up the stairs', played: false });
  tell(env, win('I carried the big shelf up the stairs all by myself this morning.'), win('I sold my boat last week and it broke my heart.')); env.go();
  assert.match(env.asksMine[0], /1 \| S1: How did it go with the shelf\?\n2 \| S2: I carried/); assert.deepEqual(joys(env).map(e => e.what), ['I carried the big shelf up the stairs all by myself this morning.']);
  const c = D.calls(env).find(x => /big shelf/.test(x)); assert.match(c, /HIS WORDS: I carried the big shelf/); assert.ok(!/HIS WORDS: I sold my boat/.test(c));
  assert.match(r.mark(), /^here,done,/); const t = JSON.parse(state(env, 'talk:log')).find(x => x.b === r.b); assert.deepEqual([t.st, t.me, t.mine], ['read', 'Nikhil', undefined]);
});
test('a long talk like that takes many questions: when the time of a run is up it stops there and the next run goes on, nothing asked twice', () => {
  const env = world(), long = Array.from({ length: 420 }, (_, i) => { const t = 5 * i, two = (n) => String(n).padStart(2, '0'); return `[${two(Math.floor(t / 3600))}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}] S${i % 2 + 1}: line number ${i + 1} is about the boat, the ladder, the shed, the long rope and the paint for the garden gate, and again about the boat, the ladder and the shed.`; });
  long[401] = '[00:33:25] S2: I carried the big shelf up the stairs all by myself this morning.'; const r = env.rec(T0 - 30 * HOUR, long.join('\n')); env.settled();
  env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); env.mine = (t) => { env.advance(100000); const ns = [...t.matchAll(/^(\d+) \| S2:/gm)].map(m => m[1]); return { mine: ns.join(','), sure: 0.9, proof: /big shelf/.test(t) ? 'I carried the big shelf up the stairs' : 'is about the boat, the ladder', played: false }; };
  tell(env, win('I carried the big shelf up the stairs all by myself this morning.')); env.go(); const one = env.asksMine.length, part = () => (JSON.parse(state(env, 'talk:log')).find(x => x.b === r.b) || {}).part;
  assert.ok(one >= 1 && one < 6, one + ' questions in the first run'); assert.ok(part().i > 0 && part().i < 420, JSON.stringify(part()).slice(0, 200)); assert.equal(r.mark(), '', 'not read yet'); assert.equal(joys(env).length, 0);
  for (let i = 0; i < 6 && !r.mark(); i++) { env.advance(HOUR); env.go(); }
  assert.match(r.mark(), /^here,done,/); assert.equal(part(), undefined); assert.deepEqual(joys(env).map(e => e.what), ['I carried the big shelf up the stairs all by myself this morning.']);
  const firsts = env.asksMine.map(t => Number(/Lines:\n(?:<+[^\n]*\n)?(\d+) \|/.exec(t)[1])); assert.deepEqual(firsts, [...new Set(firsts)].sort((a, b) => a - b), 'no part is asked about twice'); assert.ok(!Object.keys(JSON.parse(state(env, 'rec:open')).bad).includes(r.b), 'and it does not count as a failure');
});
test('without the recorder\'s text it reads this project\'s own, where the labels start anew in every section; one label in one section is one voice', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, null, { parts: [1, 2], blocks: ['[Section 1/2 · 00:00:00–00:02:00]\nSpeaker 1: How did it go with the shelf at home today?\nSpeaker 2: I carried the big shelf up the stairs all by myself this morning.\n[Section 2/2 · 00:02:00–00:04:00]\nSpeaker 1: And then I painted the little door in the hall green.\nSpeaker unsure: I sold my boat last week and it broke my heart.',
    '[Section 1/1 · 00:05:00–00:06:00]\nSpeaker 1: That is so good to hear, tell me more about the door.\nSpeaker 1: You should show it to your uncle on Sunday.\n(sorted into Nikhil\'s World: nothing to file)'] }); env.settled();
  env.who_ = () => ({ ...WHO, me: '', me_sure: 0.3 }); env.mine = () => ({ mine: '2-3,6', sure: 0.85, proof: 'I painted the little door in the hall green', played: false }); // 6 alone is less than a third of what that voice says there
  tell(env, win('I carried the big shelf up the stairs all by myself this morning.'), win('And then I painted the little door in the hall green.'), win('I sold my boat last week and it broke my heart.')); env.go();
  assert.equal(env.asksMine[0].match(/^\d+ \|/gm).length, 6); assert.ok(!/sorted into|Section|Automatic/.test(env.asksMine[0]));
  assert.deepEqual(joys(env).map(e => e.what).sort(), ['And then I painted the little door in the hall green.', 'I carried the big shelf up the stairs all by myself this morning.']); assert.match(r.mark(), /^here,done,/);
});
test('when that is not clear either, nobody is taken for him and the brief asks who spoke first; his answer goes along, "skip it" leaves it alone', () => {
  const TALK = ['[00:00:01] S1: How did it go with the shelf at your place?', '[00:00:04] S2: I carried the big shelf up the stairs all by myself this morning.'].join('\n');
  const start = () => { const env = world(), r = env.rec(T0 - 30 * HOUR, TALK); env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); env.mine = (t) => (/speaks first is somebody else/.test(t) ? { mine: '2', sure: 0.95, proof: 'I carried the big shelf up the stairs', played: false } : { mine: '2', sure: 0.5, proof: 'I carried the big shelf up the stairs', played: false }); tell(env, win('I carried the big shelf up the stairs all by myself this morning.')); env.go(); return { env, r }; };
  const line = (env) => (env.fsVal('brief_today').asks || []).find(l => l.k === 'Not read yet'), say = (env, answer) => { env.fsPut('brief_answers', { entries: [{ id: 'b1', at: new Date(env.ctx.Date.now()).toISOString(), item: line(env).id, answer }] }); D.next(env); };
  const { env, r } = start(); assert.equal(joys(env).length, 0); assert.match(line(env).t, /^your recording of .+, about 10 minutes\. I can't tell which voice is yours\. Who spoke first\?$/); assert.deepEqual(line(env).taps, ['I did', 'somebody else', 'skip it']); assert.ok(!/shelf/.test(JSON.stringify(env.fsVal('brief_today'))), 'no words of it in the app');
  say(env, 'somebody else'); assert.equal(joys(env).length, 1); assert.match(r.mark(), /^here,done,/); D.next(env); assert.equal(line(env), undefined);
  const two = start(); say(two.env, 'skip it'); assert.equal(joys(two.env).length, 0); assert.match(two.r.mark(), /^here,done,/); D.next(two.env); assert.equal(line(two.env), undefined); assert.equal(two.env.asksMine.length, 1);
});
test('the radio answers the voice question for just that recording, while a remark about a radio stays a comment', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, '[00:00:01] S1: Are you there to see the boats in the harbour?\n[00:00:04] S2: I am just here to see the tide come in today.');
  const other = env.rec(T0 - 31 * HOUR, MEMO, { id:'FACE1234' });
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); env.go();
  const l = env.fsVal('brief_today').asks.find(q=>/^rec:/.test(q.id));
  const c = { id: 'radio', item: l.id, who: 'me', t: l.t, text: 'That was the radio.', at: new Date(env.ctx.Date.now()).toISOString() };
  const key = 'brief_talk_' + c.at.slice(0,7).replace('-','_');
  assert.equal(env.ctx.nwcBriefReply_({...c,text:'I put the radio on later'}), '');
  assert.equal(env.ctx.nwcBriefReply_({...c,item:'row:radio'}), '');
  env.fsPut(key, {entries:[c]}); D.next(env); D.next(env);
  assert.match(r.mark(), /^here,done,/); assert.equal(env.fsVal(key).entries[0].led,'answered');
  assert.ok(!env.rows().some(x=>/radio/i.test(x.Quote) && x.Kind==='challenge'));
  assert.ok(!(env.fsVal('brief_today').asks || []).some(q=>q.id===l.id));
  const before = other.mark();
  assert.match(before, /^here,done,/);
  env.fsPut(key, {entries:[{...env.fsVal(key).entries[0], deleted:true, u:env.ctx.Date.now()}]});
  D.next(env); D.next(env);
  assert.equal(env.fsVal(key).entries[0].led, 'withdrawn');
  assert.equal(r.mark(), '');
  assert.ok(env.fsVal('brief_today').asks.some(q=>q.id===l.id));
  assert.equal(other.mark(), before);
});
test('a voice named later unlocks an older recording once, even behind the cursor; the same labels take no more model calls', () => {
  const env = world(), words = 'I painted the little door in the hall green all by myself.';
  const text = '[00:00:01] S1: What did you manage to get done yesterday in the hall?\n[00:00:08] S2: ' + words;
  const r = env.rec(T0 - 8 * 24 * HOUR, text);
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); tell(env, win(words)); env.go();
  D.next(env); assert.equal(env.asksMine.length, 1); assert.equal(r.mark(), ''); assert.equal(joys(env).length, 0);
  env.gd.put({ id: 't_' + r.b, text: text.replace('S2:', 'Nick:') }); D.next(env);
  assert.match(r.mark(), /^here,done,/); assert.equal(env.asksMine.length, 1, 'his name sufficed');
  D.next(env); assert.deepEqual(joys(env).map(e => e.what), [words]);
  assert.equal((env.fsVal('brief_today').asks || []).filter(q => /^rec:/.test(q.id)).length, 0);
});
test('an answer about the same voices permits another look, never a guess from a voice number, an unrelated name or a different order', () => {
  const env = world(), one = 'I painted the garden gate all by myself today.', two = 'I planted twelve tulips by the fence all by myself today.';
  const question = 'What did you manage to get done yesterday in the garden?';
  const a = env.rec(T0 - 20 * HOUR, '[00:00:01] Pat: ' + question + '\n[00:00:06] S2: ' + one);
  const b = env.rec(T0 - 24 * HOUR, '[00:00:01] S1: ' + two + '\n[00:00:10] Pat: ' + question);
  const c = env.rec(T0 - 25 * HOUR, '[00:00:01] Lee: ' + question + '\n[00:00:06] S2: ' + one);
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); tell(env, win(one), win(two));
  env.mine = t => /speaks first is somebody else/.test(t) ? { mine: '2', sure: 0.94, proof: one, played: false } :
    /another recording with these voices/.test(t) ? { mine: '1', sure: 0.92, proof: two, played: false } : { mine: '', sure: 0, proof: '', played: false };
  env.go(); assert.equal(env.asksMine.length, 3); assert.equal(joys(env).length, 0);
  const q = () => (env.fsVal('brief_today').asks || []).filter(x => /^rec:/.test(x.id));
  assert.equal(q().length, 3); assert.ok(q().every(x => !x.need && !/Pat|Lee|garden/.test(JSON.stringify(x))));
  env.fsPut('brief_answers', { entries: [{ id: 'tap1', at: new Date(env.ctx.Date.now()).toISOString(), item: q()[0].id, answer: 'somebody else' }] });
  D.next(env); D.next(env);
  assert.match(a.mark(), /^here,done,/); assert.match(b.mark(), /^here,done,/); assert.equal(c.mark(), '');
  assert.deepEqual(joys(env).map(e => e.what).sort(), [one, two].sort()); assert.equal(q().length, 1);
  assert.equal(env.asksMine.length, 5); assert.equal(env.asksMine.filter(x => /another recording with these voices/.test(x)).length, 1);
  assert.equal(inCtx(env, "nwtGroup_([{l:'S1',t:'one two three four five six seven eight'}, {l:'S2',t:'one two three four five six seven eight'}])"), '', 'voice numbers alone identify nobody');
});
test('late voice checks rotate past a missing transcript without losing its matching hint', () => {
  const env = world(), ask = 'What did you manage to get done yesterday in the garden?';
  const a = 'I finished building the wooden gate all by myself today.';
  const b = 'I planted all the tulips in the garden this morning.';
  const c = 'I fixed the latch on the little garden shed this afternoon.';
  const text = words => '[00:00:01] Pat: ' + ask + '\n[00:00:08] S2: ' + words;
  const first = env.rec(T0 - 21 * HOUR, text(a));
  const missing = env.rec(T0 - 22 * HOUR, text(b));
  const unrelated = env.rec(T0 - 23 * HOUR, text(c).replace('Pat:', 'Lee:'));
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); tell(env, win(a), win(b), win(c));
  env.mine = t => /speaks first is somebody else/.test(t) ? { mine: '2', sure: 0.96, proof: a, played: false } :
    /another recording with these voices/.test(t) ? { mine: '2', sure: 0.98, proof: b, played: false } : { mine: '', sure: 0, proof: '', played: false };
  env.go();
  const item = env.fsVal('brief_today').asks.find(q => /^rec:/.test(q.id)).id;
  env.fsPut('brief_answers', { entries: [{ id: 'tap', at: new Date(env.ctx.Date.now()).toISOString(), item, answer: 'somebody else' }] });
  env.gd.put({ id: 't_' + missing.b, text: '' });
  env.gd.put({ id: 't_' + unrelated.b, text: text(c).replace('Pat:', 'Lee:').replace('S2:', 'Nick:') });
  env.settled(); D.next(env);
  assert.match(first.mark(), /^here,done,/); assert.equal(missing.mark(), ''); assert.equal(unrelated.mark(), '');
  D.next(env);
  assert.match(unrelated.mark(), /^here,done,/, 'a missing transcript must yield the next check to another talk');
  assert.equal(missing.mark(), '');
  env.gd.put({ id: 't_' + missing.b, text: text(b) }); env.settled(); D.next(env);
  assert.match(missing.mark(), /^here,done,/, 'the matching hint still counts after its file returns');
  assert.deepEqual(joys(env).map(e => e.what).sort(), [a, b, c].sort());
  assert.equal(env.asksMine.filter(x => /another recording with these voices/.test(x)).length, 1);
});
test('the recorder starts no Drive or Sheets work after a stop, held calls or either deadline', () => {
  for (const guard of ['NWC.stop = true', 'NWC.callsKept = true', 'NWC_DEADLINE = Date.now()', 'NWC_STEP_DEADLINE = Date.now()']) {
    const env = world(), drive = env.gd.calls.length, sheets = env.sheetCalls.length;
    inCtx(env, 'NWC = nwcFresh_(); NWC_DEADLINE = NWC_STEP_DEADLINE = 0; ' + guard + '; nwtAll_();');
    assert.equal(env.gd.calls.length, drive, guard);
    assert.equal(env.sheetCalls.length, sheets, guard);
    assert.equal(inCtx(env, '!!NWC.recs'), false, 'a skipped pass has not consumed the recording step');
  }
});
test('a recorder deadline during listing preserves the cursor and outstanding questions, and permits one retry', () => {
  const env = world(), rec = env.rec(T0 - 30 * HOUR, MEMO); env.settled();
  tell(env, win('I repaired the garden gate this morning, all by myself.'));
  inCtx(env, `
    NWC = nwcFresh_(); NWC_DEADLINE = NWC_STEP_DEADLINE = 0;
    var recState = nwtState_(), listRecordings = nwtList_, listCalls = 0;
    recState.bad.pending = { n: 1, why: 'which voice', at: Date.now() - 3600000 };
    nwtSave_();
    nwtList_ = function () {
      var result = listRecordings.apply(null, arguments);
      if (++listCalls === 1) NWC_STEP_DEADLINE = Date.now();
      return result;
    };
  `);
  const before = state(env, 'rec:open'), writes = env.sheetWrites.length, calls = env.gemCalls.length;
  assert.equal(inCtx(env, 'nwtAll_(); NWC.recs'), false);
  assert.equal(inCtx(env, 'JSON.stringify(nwtState_())'), before);
  assert.equal(state(env, 'rec:open'), before);
  assert.equal(rec.mark(), ''); assert.equal(env.sheetWrites.length, writes); assert.equal(env.gemCalls.length, calls);
  assert.equal(inCtx(env, 'NWC_STEP_DEADLINE = 0; nwtAll_(); nwtAll_(); listCalls'), 2);
  assert.match(rec.mark(), /^here,done,/); assert.equal(joys(env).length, 1);
});
test('late voice checks rotate past a partial receipt still queued in the sorter', () => {
  const env = world(), text = '[00:00:01] S1: How did the work on the garden shed go yesterday?\n[00:00:08] S2: I painted the little door green all by myself.';
  const queued = env.rec(T0 - 20 * HOUR, text), waiting = env.rec(T0 - 21 * HOUR, text);
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); env.go();
  const key = inCtx(env, 'nwtMark_(' + JSON.stringify(queued.ids[0]) + ')');
  env.gs[env.logId()].tabs.State.push([key, 'Voice memo', '', 3, 'job-hash,1,1']);
  env.props.VOICE_FACETS = JSON.stringify([{ hash: 'job-hash', ids: queued.ids }]);
  // Run just the recorder step so the separate sorter cannot finish the queued item first.
  assert.equal(inCtx(env, 'NWC = nwcFresh_(); nwtProbe_(nwtState_())'), queued.b);
  env.advance(HOUR);
  // This direct step represents the next run. Discard the previous hour's deadlines.
  inCtx(env, 'NWC_DEADLINE = NWC_STEP_DEADLINE = 0;');
  assert.equal(inCtx(env, 'nwtAll_(); nwtProbe_(nwtState_())'), waiting.b);
  assert.equal(queued.mark(), 'job-hash,1,1');
});
test('late voice checks keep the text ID after a worker draft and respect an independently finished talk', () => {
  for (const read of [false, true]) {
    const env = world(), ask = 'What did you manage to get done yesterday in the garden?', words = 'I carried the wooden bench up the stairs by myself.';
    const r = env.rec(T0 - 26 * HOUR, null, { blocks: ['[Section 1/1]\nSpeaker 1: ' + ask + '\nSpeaker 2: ' + words] });
    env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); tell(env, win(words)); env.go();
    const logs = () => JSON.parse(state(env, 'talk:log')), pending = logs()[0], id = 't_' + r.b;
    assert.equal(pending.id, r.ids[0]); assert.equal(r.mark(), '');
    env.gd.put({ id, name: r.b + '.transcript.txt', mime: 'text/plain', parent: 'fo_' + r.b,
      text: '[00:00:01] S1: ' + ask + '\n[00:00:08] Nick: ' + words, created: T0, modified: T0 });
    if (read) {
      // The separate talks queue may already have read the late file before this hourly check.
      const row = env.gs[env.logId()].tabs.State.find(x => x[0] === 'talk:log');
      row[4] = JSON.stringify([pending, { ...pending, id, me: 'Nick', st: 'read' }]);
    }
    env.settled(); D.next(env); D.next(env);
    assert.equal(JSON.parse(state(env, 'rec:open')).bad[r.b], undefined);
    if (read) {
      assert.equal(r.mark(), '', 'the other reader owns the receipt');
      assert.equal(joys(env).length, 0, 'the talk is not filed twice');
    } else {
      assert.deepEqual(logs().map(t => [t.id, t.st]), [[id, 'read']], 'a later look should read text, never the audio bytes');
      assert.match(r.mark(), /^here,done,/);
      assert.deepEqual(joys(env).map(e => e.what), [words]);
    }
  }
});
test('another person named later is never taken for him even if the model insists; no more attempts until there is a change', () => {
  const env = world(), words = 'I painted the little door in the hall green all by myself.';
  const text = '[00:00:01] S1: What did you manage to get done yesterday in the hall?\n[00:00:08] S2: ' + words;
  const r = env.rec(T0 - 24 * HOUR, text);
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.4 }); tell(env, win(words)); env.go();
  env.gd.put({ id: 't_' + r.b, text: text.replace('S2:', 'Pat:') });
  env.mine = () => ({ mine: '2', sure: 0.99, proof: words, played: false }); D.next(env); D.next(env);
  assert.equal(env.asksMine.length, 2); assert.equal(r.mark(), ''); assert.equal(joys(env).length, 0);
});
test('a worker stops at 16 of 36 parts, then delivers the last sentence after the usual three tries', () => {
  const env = world(), quote = 'I finished binding the last book for the fair.', parts = Array.from({ length: 36 }, (_, i) => i + 1);
  const blocks = parts.map(n => 'Speaker 1: The box of old books on table ' + n + ' has a blue cover. '.repeat(80) + (n === 36 ? quote : ''));
  const r = env.rec(T0 - 30 * HOUR, null, { parts, blocks }), doc = env.docs[inCtx(env, 'nwiTranscriptIds_()')[0]];
  const later = doc.children.splice(-20);
  env.settled(); tell(env, win(quote)); env.go(); D.next(env); D.next(env);
  assert.equal(r.mark(), '', 'no receipt for a prefix');
  assert.ok(!D.calls(env).some(t => t.includes('box of old books')));
  const unread = () => (env.fsVal('brief_today').asks || []).some(l => l.k === 'Not read yet' && !l.need);
  assert.ok(unread());
  doc.children.push(...later);
  D.next(env); D.next(env);
  assert.match(r.mark(), /^here,done,36$/);
  assert.deepEqual(joys(env).map(e => e.what), [quote]);
  assert.equal(D.calls(env).filter(t => t.includes(quote)).length, 1);
  assert.ok(!unread());
});
test('an incomplete section waits, a fully recorded silent part counts, and a full recorder transcript can stand in for absent drafts', () => {
  const q = 'I made a wooden chair from the old oak boards.', first = 'Speaker 1: ' + q;
  for (const missing of ['[Section 1/2 · 00:00:00–00:02:00]\nSpeaker 1: The window is open.', '[Section 1/1]\n[transcription failed]']) {
    const env = world(), r = env.rec(T0 - 30 * HOUR, null, { parts: [1, 2], blocks: [first, missing] });
    env.settled(); tell(env, win(q)); env.go();
    assert.equal(r.mark(), ''); assert.equal(joys(env).length, 0);
    const last = env.docs[inCtx(env, 'nwiTranscriptIds_()')[0]].children.at(-1);
    last.text = last.text.replace(missing, '[Section 1/1]\n[No intelligible speech]');
    D.next(env); assert.match(r.mark(), /^here,done,/); assert.deepEqual(joys(env).map(e => e.what), [q]);
  }
  const env = world(), r = env.rec(T0 - 30 * HOUR, '[00:00:01] S1: ' + q, { parts: [1, 2] });
  env.settled(); tell(env, win(q)); env.go();
  assert.match(r.mark(), /^here,done,/); assert.deepEqual(joys(env).map(e => e.what), [q]);
});
test('a section heading alone is not a transcript, even with a source link and a sort note after it', () => {
  const q = 'I made the final wooden lantern for the festival.';
  for (const body of ['[No intelligible speech]', 'Speaker 1: The lantern is hanging on the wall.']) {
    const env = world(), draft = '[Section 1/2]\nSpeaker 1: ' + q + '\n[Section 2/2]';
    const r = env.rec(T0 - 30 * HOUR, null, { blocks: [draft + "\n(sorted into Nikhil's World: nothing to file)"] });
    env.settled(); tell(env, win(q)); env.go();
    assert.equal(r.mark(), ''); assert.equal(joys(env).length, 0);
    const p = env.docs[inCtx(env, 'nwiTranscriptIds_()')[0]].children.at(-1);
    p.text = p.text.replace(draft, draft + '\n' + body);
    D.next(env); D.next(env);
    assert.match(r.mark(), /^here,done,/); assert.deepEqual(joys(env).map(e => e.what), [q]);
  }
});
test('a finalized manifest can know about the next part before Drive shows its sound or the first draft names it', () => {
  const env = world(), q = 'I painted the new wooden door for the porch.';
  const r = env.rec(T0 - 30 * HOUR, null, { parts: [1, 2], blocks: ['Speaker 1: I took the old hinges off the porch door.', 'Speaker 1: ' + q] });
  const doc = env.docs[inCtx(env, 'nwiTranscriptIds_()')[0]], second = doc.children.pop();
  doc.children.at(-1).text = doc.children.at(-1).text.replace(', part 1 of 2', '');
  env.gd.files[r.ids[1]].trashed = true;
  env.gd.put({ id: 'meta', parent: 'fo_' + r.b, name: r.b + '.meta.json', mime: 'application/json', text: JSON.stringify({ status: 'finalized', parts: [{ part: 1 }, { part: 2 }] }) });
  env.settled(); tell(env, win(q)); env.go();
  assert.equal(r.mark(), ''); assert.ok(!D.calls(env).some(t => t.includes('old hinges')));
  env.gd.files[r.ids[1]].trashed = false; doc.children.push(second);
  D.next(env); D.next(env);
  assert.match(r.mark(), /^here,done,2$/); assert.deepEqual(joys(env).map(e => e.what), [q]);
});
test('the ordinary voice reader clears an old alert after the last piece, never after a progress receipt', () => {
  const env = world(), r = env.rec(T0 - 5 * 24 * HOUR, null), id = env.ctx.nwtMark_(r.ids[0]);
  const unread = () => (env.fsVal('brief_today').asks || []).some(l => l.k === 'Not read yet' && !l.need);
  env.settled(); env.go(); D.next(env); D.next(env);
  const saved = () => JSON.parse(state(env, 'rec:open'));
  assert.ok(unread()); assert.ok(Date.parse(saved().from) > saved().bad[r.b].at);
  const receipt = [id, 'Voice memo', '', 3, 'draft,1,0'];
  env.gs[env.logId()].tabs.State.push(receipt);
  D.next(env); assert.ok(unread()); assert.match(quiet(() => env.run('recordingsShow')), /not read: 1/);
  receipt[4] = 'draft,done,1';
  D.next(env); assert.ok(!unread()); assert.equal(saved().bad[r.b], undefined);
  assert.match(quiet(() => env.run('recordingsShow')), /not read: 0/);
});
test('a recording without any text is tried three times, then the brief names it; "try again" starts over', () => {
  const env = world(); env.rec(T0 - 30 * HOUR, null); env.settled(); env.go(); D.next(env); const line = () => (env.fsVal('brief_today').asks || []).find(l => l.k === 'Not read yet'); assert.equal(line(), undefined); D.next(env);
  assert.match(line().t, /It didn't work 3 times: there is no text of it yet$/); assert.deepEqual(line().taps, ['try again', 'skip it']); const bad = () => Object.values(JSON.parse(state(env, 'rec:open')).bad)[0].n; assert.equal(bad(), 3); D.next(env); assert.equal(bad(), 3);
  env.fsPut('brief_answers', { entries: [{ id: 'b1', at: new Date(env.ctx.Date.now()).toISOString(), item: line().id, answer: 'try again' }] }); D.next(env); assert.equal(bad(), 1);
});
test('Undo retry or skip on a recording only restores its own pending question', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, null), sibling = env.rec(T0 - 31 * HOUR, null, { id: '0044ABCD' });
  env.settled(); env.go(); D.next(env); D.next(env);
  const alerts = () => JSON.parse(state(env, 'rec:open')).bad;
  const initial = alerts();
  const item = 'rec:' + inCtx(env, 'nwcHash_(' + JSON.stringify(r.b) + ', 10)');
  const pending = () => env.fsVal('brief_today').asks.some(l => l.id === item);
  const tap = (id, answer, value) => {
    env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item, answer, value }] });
    D.next(env);
    return env.fsVal('brief_answers').entries[0].result;
  };
  assert.ok(pending());
  assert.equal(tap('late-voice', 'I did'), 'a later change was kept');
  assert.equal(alerts()[r.b].n, 3);
  assert.equal(JSON.parse(state(env, 'rec:open')).hint, undefined);
  assert.equal(tap('retry', 'try again'), 'it is read again');
  assert.equal(alerts()[r.b].n, 1);
  assert.equal(tap('reverse-retry', 'undo', 'retry'), 'undone');
  assert.equal(alerts()[r.b].n, 3);
  assert.ok(pending());
  assert.equal(tap('skip', 'skip it'), 'left as it is');
  const marked = r.mark();
  assert.match(marked, /^here,done,0,skip:/);
  assert.equal(alerts()[r.b], undefined);
  assert.equal(tap('skip', 'skip it'), 'left as it is', 'delivery repeated');
  assert.equal(tap('wrong', 'undo', 'wrong-tap'), 'no matching change');
  assert.equal(r.mark(), marked);
  assert.equal(tap('reverse-skip', 'undo', 'skip'), 'undone');
  assert.equal(r.mark(), '');
  assert.ok(pending());
  assert.equal(alerts()[r.b].n, initial[r.b].n);
  assert.equal(alerts()[sibling.b].n, initial[sibling.b].n);
  assert.equal(sibling.mark(), '');
  assert.equal(tap('again', 'skip it'), 'left as it is');
  assert.equal(tap('reverse-again', 'undo', 'skip'), 'undone');
  assert.match(r.mark(), /^here,done,0,skip:/, 'a repeated Undo cannot affect a later skip');
  // A real receipt supersedes the skip. The same recording ID is not proof it is safe to remove it.
  const record = env.gs[env.logId()].tabs.State.find(row => row[4] === r.mark());
  record[4] = 'here,done,4';
  assert.equal(tap('refuse', 'undo', 'again'), 'a later change was kept');
  assert.equal(r.mark(), 'here,done,4');
});
test('Undo a voice hint reopens its unanswered question and leaves a later answer alone', () => {
  const env = world(), rec = env.rec(T0 - 30 * HOUR, '[00:00:01] Pat: What did you manage to get done yesterday in the garden?\n[00:00:07] S2: I finished building the wooden gate all by myself today.');
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.2 });
  env.mine = () => ({ mine: '', sure: 0, proof: '', played: false }); env.go();
  const item = env.fsVal('brief_today').asks.find(q => /^rec:/.test(q.id)).id;
  const open = () => JSON.parse(state(env, 'rec:open'));
  const tap = (id, answer, value) => {
    env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item, answer, value }] });
    D.next(env);
    return env.fsVal('brief_answers').entries[0].result;
  };
  assert.equal(tap('late-retry', 'try again'), 'a later change was kept');
  assert.equal(tap('one', 'I did'), 'it is read again');
  assert.equal(open().hint[rec.b], 'first');
  assert.equal(tap('two', 'somebody else'), 'it is read again');
  assert.equal(tap('u1', 'undo', 'one'), 'a later change was kept');
  assert.equal(open().hint[rec.b], 'other');
  assert.equal(tap('u2', 'undo', 'two'), 'undone');
  assert.equal(open().hint[rec.b], 'first');
  assert.equal(tap('u3', 'undo', 'one'), 'undone');
  assert.equal(open().hint[rec.b], undefined);
  assert.deepEqual(open().other, {});
  assert.ok(env.fsVal('brief_today').asks.some(q => q.id === item));
  assert.equal(rec.mark(), '');
});
test('Undo clears his speaker answer without replacing a newer recording failure', () => {
  const env = world(), rec = env.rec(T0 - 30 * HOUR, '[00:00:01] Pat: What did you manage to get done yesterday in the garden?\n[00:00:07] S2: I finished building the wooden gate all by myself today.');
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.2 }); env.go();
  const item = env.fsVal('brief_today').asks.find(q => /^rec:/.test(q.id)).id;
  inCtx(env, 'NWC=nwcFresh_()');
  assert.equal(env.ctx.nwtAnswer_(item, 'I did', {id:'first'}), 'it is read again');
  const s = env.ctx.nwtState_(), newer = { ...s.bad[rec.b], n: 3, why: 'there is no text of it yet' };
  s.bad[rec.b] = newer; env.ctx.nwtSave_();
  assert.equal(env.ctx.nwtAnswer_(item, 'undo', {}, 'first'), 'undone');
  const open = JSON.parse(state(env, 'rec:open'));
  assert.deepEqual(open.bad[rec.b], newer);
  assert.deepEqual(open.other, {}); assert.equal(open.hint[rec.b], undefined);
});
test('Undo a voice hint after reading removes the hint, never refiles or retracts a completed recording', () => {
  const env = world(), words = 'I finished building the wooden gate all by myself today.';
  const r = env.rec(T0 - 30 * HOUR, '[00:00:01] Pat: What did you manage to get done yesterday in the garden?\n[00:00:07] S2: ' + words);
  env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.2 }); tell(env, win(words));
  env.mine = t => /speaks first is somebody else/.test(t) ? { mine: '2', sure: 0.97, proof: words, played: false } : { mine: '', sure: 0, proof: '', played: false };
  env.go();
  const item = env.fsVal('brief_today').asks.find(q => /^rec:/.test(q.id)).id;
  const tap = (id, answer, value) => {
    env.fsPut('brief_answers', { entries: [{ id, at: new Date(env.ctx.Date.now()).toISOString(), item, answer, value }] });
    D.next(env);
    return env.fsVal('brief_answers').entries[0].result;
  };
  assert.equal(tap('voice', 'somebody else'), 'it is read again');
  const mark = r.mark(), before = joys(env);
  assert.match(mark, /^here,done,/);
  assert.equal(before.length, 1);
  assert.equal(Object.keys(JSON.parse(state(env, 'rec:open')).other).length, 1);
  assert.equal(tap('u', 'undo', 'voice'), 'undone');
  D.next(env);
  assert.deepEqual(JSON.parse(state(env, 'rec:open')).other, {});
  assert.equal(r.mark(), mark);
  assert.deepEqual(joys(env), before);
});
test('one without speech, a copy, a memo that begins with work or private, and what was read already are settled without a question to a model', () => {
  const env = world(); env.rec(T0 - 40 * HOUR, null, { id: 'AAAA1111', desc: ['NW Inbox processed: Skipped: under 3 seconds or no intelligible speech. Nothing was written. Source retained.'] }); env.rec(T0 - 39 * HOUR, null, { id: 'BBBB2222', desc: ['NW Inbox processed: the same recording was already transcribed and filed. Nothing was filed again. Source retained.'] });
  const w = env.rec(T0 - 38 * HOUR, '[00:00:01] S1: Work: the hall list has to go to Kim.', { id: 'CCCC3333' }), p = env.rec(T0 - 37 * HOUR, '[00:00:01] S1: Private. The ladder is hidden in the shed.', { id: 'DDDD4444' }), had = env.rec(T0 - 36 * HOUR, MEMO, { id: 'EEEE5555' });
  env.gs[env.logId()].tabs.State.push([inCtx(env, `nwtMark_('${had.ids[0]}')`), 'Voice memo', '', 1, 'h1,done,1']); env.settled(); tell(env, win('I repaired the garden gate this morning, all by myself.')); env.go();
  assert.equal(joys(env).length, 0); assert.match(w.mark(), /^here,done,0/); assert.match(p.mark(), /^here,done,0/); assert.ok(!env.gemCalls.some(c => /hall list|ladder is hidden|garden gate/.test(JSON.stringify(c.body.contents)))); assert.deepEqual(JSON.parse(state(env, 'rec:open')).bad, {});
  const said = quiet(() => env.run('recordingsShow')); assert.match(said, /recordings since 2026-11-01: 5\nread: 3\nwithout speech: 1\ncopies: 1\nnot read: 0/); assert.match(said, /^written down by: elevenlabs/);
});
test('one from weeks ago: its win goes on its own day, and no new task comes of it; at most three a run, the newest first, and by hand all of them', () => {
  const env = world(), day = (d) => Date.parse('2026-11-' + d + 'T20:00:00Z'); DID = { 10: 'The soup for twelve people turned out so well.', 11: 'I swam across the whole lake without a break.', 12: 'My letter to the mayor is written and posted.', 13: 'Grandma laughed so hard at my new song tonight.' };
  Object.keys(DID).forEach((d, i) => env.rec(day(d), '[00:00:01] S1: ' + DID[d] + ' I have to call the plumber about pipe ' + d + ' tomorrow.', { id: 'AAAA111' + i })); env.settled();
  tell(env, ...['10', '11', '12', '13'].flatMap(d => [win(DID[d]), taskItem({ title: 'Call the plumber about pipe ' + d, quote: 'I have to call the plumber about pipe ' + d + ' tomorrow' })])); env.go();
  assert.deepEqual(joys(env).map(e => e.at.slice(0, 10)).sort(), ['2026-11-11', '2026-11-12', '2026-11-13']); assert.ok(!D.tasks(env).some(t => /plumber/.test(t)));
  const said = quiet(() => env.run('recordingsNow')); assert.match(said, /^read now: 1\n/); assert.equal(joys(env).length, 4);
  // Everything up to then is settled, so the next list is short.
  assert.ok(Date.parse(JSON.parse(state(env, 'rec:open')).from) > day('13')); assert.match(quiet(() => env.run('recordingsNow')), /^read now: 0\n/);
});
test('a class he only listens to is nobody\'s memory; switched off, none of it runs', () => {
  const env = world(), r = env.rec(T0 - 30 * HOUR, ['[00:00:01] S1: Welcome to the class, today we fold paper boats together.', '[00:00:08] S2: And I will show you the first fold now, slowly.'].join('\n')); env.settled(); env.who_ = () => ({ ...WHO, me: '', me_sure: 0.2, how: 'not clear', how_sure: 0.2 }); env.mine = () => ({ mine: '', sure: 0.9, proof: '', played: true }); env.go();
  assert.match(r.mark(), /^here,done,0/); assert.match(env.rows().find(x => /^talk:[0-9a-f]+$/.test(x.Item_Id)).Went_To, /^something he listened to/);
  const off = world({ props: { RECORDINGS_ALL: 'false' } }), s = off.rec(T0 - 30 * HOUR, MEMO); off.settled(); tell(off, win('I repaired the garden gate this morning, all by myself.')); off.go(); assert.equal(joys(off).length, 0); assert.equal(s.mark(), ''); assert.equal(state(off, 'rec:open'), '');
});
test('the ranges a model writes are read as they are meant', () => {
  const env = cEnv().setup(); assert.equal(inCtx(env, "nwtShort_(nwtRanges_('1-3, 5,7–9 12-40', 14))"), '1-3,5,7-9,12-14'); assert.equal(inCtx(env, "nwtShort_(nwtRanges_('#2, 0, x', 5))"), '2');
});

console.log('\n[Words of somebody else that he pasted]');
const DAY = 'Sunday, Nov 29, 2026', KEY = '2026-11-29';
function dump(env, paras, day = DAY) { // one capture of the app: each line is a paragraph, and the receipt of the app says which belong together
  env.setBd([{ h: day }, ...paras.flat()]); const doc = env.bd; doc.title = doc.title || 'Brain Dump Nov 2026';
  env.fsPut('dump_captures_2026_11', { entries: paras.filter(Array.isArray).map((x, i) => ({ id: 'd_cap' + i, status: 'sent', day: KEY, sentDoc: { id: env.bdId ? env.bdId() : doc.id }, sentParas: x })) });
}
test('under "her post:" the lines are hers, to the end of that capture; his own line above it and the next capture are his', () => {
  const env = world(); env.settled(); const lines = ['wins: I left a friendly comment under an old friend\'s song today:', 'wins: her post:', 'wins: I have been singing in the bath since I was four.', 'wins: Please help me win this contest by voting for my song (from Nikhil\'s World, 1:00 PM)'];
  dump(env, [lines, ['wins: The bread came out perfect this time (from Nikhil\'s World, 1:10 PM)']]);
  tell(env, win('I have been singing in the bath since I was four.'), win('Please help me win this contest by voting for my song'), win('I left a friendly comment under an old friend\'s song today'), win('The bread came out perfect this time')); env.go();
  assert.deepEqual(joys(env).map(e => e.what.replace(/^wins: /, '').replace(/:$/, '')).sort(), ['I left a friendly comment under an old friend\'s song today', 'The bread came out perfect this time']);
  assert.ok(!env.gemCalls.some(c => /singing in the bath/.test(JSON.stringify(c.body.contents)))); assert.ok(!env.rows().some(r => /singing in the bath|voting for my song/.test(r.Quote)));
});
test('the same inside one paragraph and in text he typed into the Doc himself: up to an empty line, or to "my reply:"', () => {
  const his = (lines, open) => JSON.parse(JSON.stringify(inCtx(cEnv().setup(), `nwcNotPasted_(${JSON.stringify(lines)}, ${!!open})`)));
  assert.deepEqual(his(['I wrote to Jo.', 'Jo\'s last message:', 'I sold my boat.', 'my reply:', 'That is a pity.']), { his: ['I wrote to Jo.', 'my reply:', 'That is a pity.'], open: false });
  assert.deepEqual(his(['what she wrote:', 'I am so tired.']), { his: [], open: true }); assert.deepEqual(his(['still hers', 'me: mine again'], true), { his: ['me: mine again'], open: false });
  // Not one of these: a line with something of his after the colon, his own post, a list of his.
  for (const l of ['her message: I have to answer it tomorrow', 'my post:', 'Things for the trip:', 'I wrote:', 'Nikhil\'s message:', 'the plan for the post:', 'What I said:', 'It said:']) assert.deepEqual(his([l, 'I baked bread.']).his, [l, 'I baked bread.'], l);
  const env = world(); env.settled(); env.setBd([{ h: DAY }, 'note: I wrote to an old friend today', 'her answer:', 'I moved to the coast and bought a boat', '', 'I baked bread for the first time in a year']);
  tell(env, win('I moved to the coast and bought a boat'), win('I baked bread for the first time in a year')); env.go();
  assert.deepEqual(joys(env).map(e => e.what), ['I baked bread for the first time in a year']);
});

test('one voice with a name on it: with somebody else\'s nothing in it is his; with his own, or with a number, it is his memo as before', () => {
  const said = 'I repaired the garden gate this morning, all by myself. The hinge was the hard part.', run = (label) => { const env = world(), r = env.rec(T0 - 30 * HOUR, '[00:00:01] ' + label + ': ' + said); env.settled(); tell(env, win('I repaired the garden gate this morning, all by myself.')); env.go(); return { env, r }; };
  const pat = run('Pat'); assert.deepEqual(joys(pat.env), []); assert.match(pat.r.mark(), /^here,done,/, 'settled: nobody is asked about it'); assert.match(pat.env.rows().find(x => x.Source === 'Recorded talk').Went_To, /only Pat speaks in it: nothing of his/);
  for (const his of ['S1', 'Speaker 1', 'Nick', 'Nikhil']) assert.equal(joys(run(his).env).length, 1, his);
});
test('Catch up has all the long enough recordings under two weeks old, without any transcript or interruption', () => {
  const env = world(); inCtx(env, "nwcIsLive_()"); const ask = (list) => { env.ctx.__bad = JSON.stringify(Object.fromEntries(list.map(([ago, min], i) => { const at = T0 - ago * 24 * HOUR; return [stamp(at) + '_watch_AB12CD3' + i, { n: 1, why: 'which voice is yours is not clear', at, end: at + min * MIN }]; }))); return JSON.parse(JSON.stringify(inCtx(env, "(function () { NWC = NWC || {}; NWC.recState = { from: '2026-11-01', bad: JSON.parse(__bad), k: {} }; return nwtBrief_(new Date(" + T0 + ")).map(function (x) { return x.line; }); })()"))); };
  const list = ask([[1, 10], [2, 12], [6, 30], [13, 8]]);
  assert.equal(list.length, 4); assert.ok(list.every(x => !x.need && x.until > T0)); assert.equal(ask([[1, 1], [14, 30]]).length, 0);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
