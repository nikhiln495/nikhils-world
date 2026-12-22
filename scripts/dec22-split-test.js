// Dec 22, 2026 build, part 6 (NW Inbox): a month's capture list over 900,000 bytes is kept in pieces, the way the app keeps it. Until this
// build the Inbox left such a list alone, so voice memos and phone captures would have stopped reaching the Brain Dump on their own.
// Run: NODE_PATH=$(npm root -g) node scripts/dec22-split-test.js
// Every Google service is mocked. Invented entries only. The app's own reader (from index.html) checks what the Inbox wrote.
const assert = require('node:assert/strict');
const vm = require('vm');
const { sortEnv } = require('./inbox-test');
const { env: storageEnv } = require('./capture-storage-test');
let passed = 0, failed = 0;
const jobs = [];
const test = (name, fn) => jobs.push(async () => {
  try { await fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.message).split('\n').slice(0, 7).join(' | ')); failed++; }
});
const KEY = 'dump:captures:2026_12', ID = 'dump_captures_2026_12', NOW = '2026-12-22T06:00:00Z';
const bytes = (s) => Buffer.byteLength(s);
const cap = (id, text, o = {}) => ({ id, at: '2026-12-20T05:00:00.000Z', u: 5, text, tag: '', status: 'sent', dev: 'Mac Safari lxws', ...o });
// About `n` bytes of entries with Hindi and emoji all through, so a cut by characters or in the middle of one would show.
const list = (n) => { const entries = [], line = 'नमस्ते 😂 the lake trip, canoe and tent. '; for (let i = 0, size = 0; size < n; i++) { const c = cap('d_' + i, line.repeat(200)); entries.push(c); size += bytes(JSON.stringify(c)); } return { month: '2026_12', entries }; };
const make = (value) => { const env = sortEnv({ now: NOW }); env.fsPut(ID, value); env.fs[ID].fields.key.stringValue = KEY; return env; };
const plain = (v) => 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'nullValue' in v ? null : 'arrayValue' in v ? (v.arrayValue.values || []).map(plain) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields).map(([k, x]) => [k, plain(x)])) : new Date(v.timestampValue);
const doc = (env, id) => env.fs[id] && Object.fromEntries(Object.entries(env.fs[id].fields).map(([k, v]) => [k, plain(v)]));
const pieces = (env) => Object.keys(env.fs).filter(k => k.startsWith(ID + '__split_')).sort();
// What the app reads: its own readCaptureValue, on these docs.
const appReads = async (env) => {
  const e = storageEnv();
  [ID, ...pieces(env)].forEach(k => e.docs.set(k, doc(env, k)));
  return JSON.parse(await vm.runInContext('readCaptureValue', e.context)({ get: async ({ id }) => ({ exists: e.docs.has(id), data: () => e.docs.get(id) }) }, ID, e.docs.get(ID)));
};
const add = (env, c) => vm.runInContext(`nwiFsUpdate_('${KEY}', { month: '2026_12', entries: [] }, function (v) { v.entries.push(${JSON.stringify(c)}); return 1; })`, env.ctx);
const backups = (env) => Object.values(env.drive.files).filter(f => f.parent === env.props.PREDICTION_BACKUP_FOLDER_ID);
const split = (n = 1000000) => { const env = make({ month: '2026_12', entries: [] }), v = list(n); vm.runInContext(`nwiFsUpdate_('${KEY}', null, function (v) { v.entries = ${JSON.stringify(v.entries)}; return 1; })`, env.ctx); return { env, value: v }; };

test('one more entry takes the list over 900,000 bytes: it goes into pieces of at most 700,000, and the app reads all of it', async () => {
  const value = list(890000), env = make(value), fresh = cap('d_new', 'नया 😂 '.repeat(2000));
  assert.equal(add(env, fresh), 1);
  const main = doc(env, ID), names = pieces(env);
  assert.equal(main.value, null);
  assert.equal(main.key, KEY);
  assert.deepEqual(main.split.pieces, names);
  assert.equal(names.length, 2);
  names.forEach((n, i) => { const p = doc(env, n); assert(bytes(p.value) <= 700000); assert.deepEqual([p.splitOf, p.index, p.count, p.gen, p.key], [ID, i, 2, main.split.gen, KEY]); });
  assert.deepEqual(await appReads(env), { month: '2026_12', entries: [...value.entries, fresh] });
  assert(backups(env).some(f => f.text.includes('d_0')), 'the list as it was is in the private backup');
});
test('a list already in pieces takes an entry: new pieces, the old ones go, every other entry is the same', async () => {
  const { env, value } = split(), before = pieces(env);
  assert.equal(before.length, 2);
  const fresh = cap('d_new', 'one more');
  add(env, fresh);
  assert.deepEqual(await appReads(env), { month: '2026_12', entries: [...value.entries, fresh] });
  assert.equal(pieces(env).length, 2);
  assert.deepEqual(env.fsDeletes.sort(), before, 'only the pieces of the save before this one');
  const kept = JSON.parse(backups(env).pop().text);
  assert.equal(kept.joined, JSON.stringify(value), 'the backup holds the joined list, since its pieces are gone');
});
test('the app saved while this ran: nothing of it is lost, and its pieces are not touched before the list is read again', async () => {
  const { env, value } = split(), theirs = cap('d_app', 'typed on the phone in between');
  let once = true;
  env.fsCommitFail = () => {
    if (!once) return null;
    once = false; env.fsCommitFail = null;
    add(env, theirs); // another writer's whole save, before this commit lands
    return null;
  };
  const mine = cap('d_mine', 'from a voice memo');
  add(env, mine);
  assert.deepEqual((await appReads(env)).entries.map(c => c.id).slice(-2), ['d_app', 'd_mine']);
  assert.equal((await appReads(env)).entries.length, value.entries.length + 2);
  assert.equal(pieces(env).length, 2);
});
test('a piece replaced while the list is read: it is read again, not taken as shorter', async () => {
  const { env, value } = split(), base = env.route;
  let hits = 0;
  env.route = (c) => {
    if (c.method === 'get' && /__split_/.test(c.url) && ++hits === 1) { const keep = env.route; env.route = base; add(env, cap('d_app', 'x')); env.route = keep; }
    return base(c);
  };
  add(env, cap('d_mine', 'y'));
  assert.deepEqual((await appReads(env)).entries.map(c => c.id).slice(-2), ['d_app', 'd_mine']);
  assert.equal((await appReads(env)).entries.length, value.entries.length + 2);
});
test('a piece that is gone for good: nothing is written or deleted, and the list never counts as empty', () => {
  const { env } = split(), names = pieces(env);
  delete env.fs[names[1]];
  const before = JSON.stringify(env.fs), writes = env.fsWrites.length;
  assert.throws(() => add(env, cap('d_mine', 'y')), (e) => e.permanent === true && /missing piece/.test(e.message));
  assert.equal(JSON.stringify(env.fs), before);
  assert.equal(env.fsWrites.length, writes);
  assert.equal(vm.runInContext(`nwiFsValue_('${KEY}')`, env.ctx), null);
});
test('a commit that fails leaves the list and its pieces as they were', async () => {
  const { env, value } = split(), before = JSON.stringify(env.fs);
  env.fsCommitFail = () => ({ code: 500, body: { error: { message: 'internal' } } });
  assert.throws(() => add(env, cap('d_mine', 'y')), /Firestore write 500/);
  assert.equal(JSON.stringify(env.fs), before);
  assert.deepEqual(await appReads(env), value);
});
test('a list that is short again is one plain doc, with no pieces left', () => {
  const { env } = split();
  vm.runInContext(`nwiFsUpdate_('${KEY}', null, function (v) { v.entries = v.entries.slice(0, 3); return 1; })`, env.ctx);
  assert.equal(env.fsVal(ID).entries.length, 3);
  assert.equal('split' in env.fs[ID].fields, false);
  assert.deepEqual(pieces(env), []);
});
test('only capture lists go in pieces: another record over 900,000 bytes, or already in pieces, is left for the app', () => {
  const env = make({ month: '2026_12', entries: [] });
  env.fsPut('practice_joy_2026_12', { month: '2026_12', entries: [] });
  const long = JSON.stringify(list(1000000).entries);
  assert.throws(() => vm.runInContext(`nwiFsUpdate_('practice:joy:2026_12', null, function (v) { v.entries = ${long}; return 1; })`, env.ctx), (e) => e.permanent === true && /900,000/.test(e.message));
  env.fs.practice_joy_2026_12.fields.split = { mapValue: { fields: {} } };
  assert.throws(() => vm.runInContext(`nwiFsUpdate_('practice:joy:2026_12', null, function (v) { return 1; })`, env.ctx), (e) => e.permanent === true && /not a plain doc \(split\)/.test(e.message));
  env.fs[ID].fields.parts = { arrayValue: {} };
  assert.throws(() => add(env, cap('d', 'x')), (e) => e.permanent === true && /not a plain doc \(parts\)/.test(e.message));
});
test('a voice memo line reaches a list in pieces, and the consolidator reads it back', () => {
  const { env, value } = split();
  vm.runInContext('NWC = { fs: {} }; nwcBeforeWrite_ = function () {};', env.ctx);
  vm.runInContext(`nwcCapture_('2026_12', [{ id: 'd_v1', at: '${NOW}', u: 9, text: 'saw a kingfisher', tag: 'joy:', status: 'device', dev: 'NW Inbox (voice memo)' }])`, env.ctx);
  const back = vm.runInContext(`nwcFsGet_('${KEY}')`, env.ctx);
  assert.equal(back.entries.length, value.entries.length + 1);
  assert.equal(back.entries.at(-1).text, 'saw a kingfisher');
  vm.runInContext(`nwcCapture_('2026_12', [{ id: 'd_v1', text: 'again' }])`, env.ctx);
  assert.equal(vm.runInContext(`nwcFsGet_('${KEY}')`, env.ctx).entries.length, value.entries.length + 1, 'the same line is not added twice');
});
(async () => { for (const j of jobs) await j(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); })();
