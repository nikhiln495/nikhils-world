// The consolidator's list of every key and field the app saves (NWA_FIELDS in tools/inbox/Consolidate.gs; Dec 24, 2026, addendum parts 4 and 7).
//  1. A key or field the app saved in any browser test of this run, or a key the app has a name for, that is not in the list: fails.
//  2. A field that is said to be read has to reach the text the model gets, on the right side: his words as his, Claude's as Claude's.
//  3. Every line of the list has a known status, and a skipped field says why.
// Run: NODE_PATH=$(npm root -g) node scripts/dec24-coverage-test.js     (scripts/harness.js runs it last, with what the browser tests saved: NW_FIELDS_DIR)
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { cEnv } = require('./consolidate-test');
const { docs } = require('./app-fields-fixture');
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.message).split('\n').slice(0, 40).join('\n      ')); failed++; } }
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
const env = quiet(() => cEnv({ now: '2026-12-02T12:00:00Z' }).setup());
const run = (src) => vm.runInContext(src, env.ctx);
const clone = (v) => JSON.parse(JSON.stringify(v));
const idOf = (key) => key.replace(/[:\/.#$\[\]]/g, '_');
const fields = JSON.parse(run('JSON.stringify(NWA_FIELDS)'));

// ── 3 ──
test('every line of the list has a status that means something, and what is not read says where it is or why', () => {
  for (const [key, rows] of Object.entries(fields)) for (const [what, , names, why] of rows) {
    assert.ok(['his', 'did', 'read', 'ai', 'use', 'else', 'skip'].includes(what), key + ': ' + what);
    if (/^(else|skip)$/.test(what)) assert.ok(why && why.split(' ').length > 2, key + ' ' + names + ': no reason');
  }
});

// ── 2 ──
// What the reader makes of all the made-up documents: [{ key, by, label, text }], one for each line the model would see.
function lines(all) {
  for (const k of Object.keys(env.fs)) delete env.fs[k];
  for (const [key, v] of Object.entries(all)) env.fsPut(idOf(key), v);
  return JSON.parse(run(`(function () {
    NWC = nwcFresh_(); NWC_DEADLINE = 0; NWC_STEP_DEADLINE = 0; NWC.appCategoriesFrom = 0; var out = [];
    nwaDocs_().forEach(function (d) {
      var at = nwaKey_(d.id), v = nwcFsGet_(at.key);
      if (/drafts/.test(at.name)) { var n = NWC.rows.length; nwaDrafts_(at, v); NWC.rows.slice(n).forEach(function (r) { out.push({ key: at.name, by: 'draft', label: r[5], text: r[4] }); }); return; }
      if (!NWA_READ[at.name]) return;
      nwaBlocks_(d, at).forEach(function (b) { nwaReady_(b); nwaTexts_(b, -1, {}).forEach(function (s) { out.push({ key: at.name, by: 'head', label: '', text: nwaHead_(s, 0, 1) }); s.segs.forEach(function (g) { out.push({ key: at.name, by: g.by, label: g.label, text: g.text }); }); }); });
    });
    return JSON.stringify(out); })()`));
}
const names = {}, nameOf = (key) => { if (!(key in names)) { const hit = JSON.parse(run('JSON.stringify(nwaKey_(' + JSON.stringify(idOf(key)) + '))')); names[key] = hit ? hit.name : null; } return names[key]; };
const base = quiet(() => lines(docs)), whole = JSON.stringify(base);
const isDay = (k) => /^\d{4}-\d\d-\d\d$/.test(k);
// The places a path names in a value: [{ holder, key }]
function places(v, p) {
  let at = [{ o: { root: v }, k: 'root' }];
  for (const step of p ? p.replace(/\[\]/g, '.[]').split('.').filter(Boolean) : []) {
    const next = [];
    for (const { o, k } of at) {
      const x = o[k];
      if (x === null || typeof x !== 'object') continue;
      if (step === '[]') { if (Array.isArray(x)) x.forEach((_, i) => next.push({ o: x, k: i })); }
      else if (step === '<day>' || step === '<name>') Object.keys(x).forEach(n => next.push({ o: x, k: n }));
      else if (step in x) next.push({ o: x, k: step });
    }
    at = next;
  }
  return at.filter(({ o, k }) => o[k] !== null && o[k] !== undefined && o[k] !== '');
}
const texts = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(texts) : []);
const has = (list, by, t) => list.some(l => by.includes(l.by) && l.text.replace(/\s+/g, ' ').includes(t.replace(/\s+/g, ' ').slice(0, 60)));
// Text the app puts together, or that holds two things, is checked where it is split (dec24-reads-app-test.js).
const MIXED = { 'practice:log:<day>': ['entries[].note'], 'practice:asks:<day>': ['entries[].words', 'entries[].prompt'], 'creative-catch': ['[].fileLink'], 'dump:captures:<month>': ['entries[].text'] };
let checked = 0;
for (const [name, rows] of Object.entries(fields)) {
  const want = rows.filter(([what]) => ['his', 'did', 'read', 'ai'].includes(what)).flatMap(([what, where, names]) => (names ? names.split(' ') : ['']).map(n => ({ what, path: where + (where && n ? '.' : '') + n })));
  if (!want.length) continue;
  test(name + ': ' + want.length + ' field(s) reach the text', () => {
    const keys = Object.keys(docs).filter(k => nameOf(k) === name), bad = [];
    assert.ok(keys.length, 'no made-up document in scripts/app-fields-fixture.js');
    for (const w of want) {
      checked++;
      const found = keys.flatMap(k => places(docs[k], w.path).map(p => p.o[p.k]));
      if (!found.length) { bad.push(w.path + ': not in the made-up entries'); continue; }
      // Without this field the text has to be another one.
      const less = clone(docs);
      for (const k of keys) { const holder = { v: less[k] }; if (w.path === '') delete less[k]; else for (const p of places(holder.v, w.path).reverse()) { if (Array.isArray(p.o)) p.o.splice(p.k, 1); else delete p.o[p.k]; } }
      if (JSON.stringify(quiet(() => lines(less))) === whole) { bad.push(w.path + ': leaving it out changes nothing'); continue; }
      if ((MIXED[name] || []).includes(w.path)) continue;
      const by = { his: ['me', 'draft'], did: ['did'], ai: ['ai'] }[w.what];
      if (!by) continue;
      const mine = base.filter(l => l.key === name || /^practice:(?:log|asks)/.test(l.key) && /^practice:(?:log|asks)/.test(name)), words = found.flatMap(texts).filter(t => /[a-z]{3}/i.test(t) && !/^\d{4}-/.test(t));
      if (words.length && !words.some(t => has(mine, by, t))) bad.push(w.path + ': its words are not on a ' + by[0] + ' line');
      if (w.what === 'ai') { const as = words.find(t => t.length > 12 && has(mine, ['me', 'did'], t)); if (as) bad.push(w.path + ': stands on a line of his: ' + as); }
    }
    assert.deepEqual(bad, []);
  });
}
test('the made-up entries have no field the list does not know', () => {
  const bad = [];
  for (const [key, v] of Object.entries(docs)) {
    env.ctx.__v = JSON.stringify(v);
    JSON.parse(run('JSON.stringify(nwaPaths_(JSON.parse(__v)).filter(function (p) { return p && !nwaField_(' + JSON.stringify(nameOf(key)) + ', p); }))')).forEach(p => bad.push(key + ' ' + p));
  }
  assert.deepEqual(bad, []);
});

// ── 1 ──
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
test('every key the app has a name for is in the list', () => {
  const named = [...html.slice(html.indexOf('const WHAT = ['), html.indexOf('const whatOf =')).matchAll(/\[\/\^([^/]+)\$\/, /g)].map(m => m[1]);
  assert.ok(named.length > 25, 'the names were not found in index.html');
  const sample = named.flatMap(n => (n.includes('(-v2)?') ? [n.replace('(-v2)?', ''), n.replace('(-v2)?', '-v2')] : [n])).map(n => n.replace('(\\d{4})_(\\d\\d)_(\\d\\d)', '2026_11_30').replace('(\\d{4})_(\\d\\d)', '2026_11').replace('(.+)', 'wins'));
  assert.deepEqual(sample.filter(k => !nameOf(k)), []);
});
const dir = process.env.NW_FIELDS_DIR;
if (dir && fs.existsSync(dir)) test('every key and field the app saved in this run of the browser tests is in the list', () => {
  const seen = new Set();
  fs.readdirSync(dir).forEach(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach(l => { if (l) seen.add(l); }));
  const bad = {}, keys = new Set();
  for (const line of seen) {
    const [key, was] = line.split('\t'), p = was.replace(/\{\}$/, ''); // {}: a group with nothing in it
    if (/^(?:big|fold|grow|mystery|q|size|test|warn|zz):|^some[-_]future[:_]doc$/.test(key)) continue; // keys storage-test.js and p1-test.js make up
    const name = nameOf(key.replace(/__(?:part|split|conflict)_.*/, ''));
    if (!name) { bad[key.replace(/\d{4}_\d\d(?:_\d\d)?/, '<day>')] = 'a key that is not in the list'; continue; }
    keys.add(name);
    env.ctx.__p = p.split('.').map(s => (isDay(s.replace(/\[\]$/, '')) || /^\d{4}_\d\d_\d\d$/.test(s) ? '<day>' : s)).join('.');
    if (/drafts/.test(name)) continue;
    if (p && !/^(?:\[\]|entries\[\]|notes\[\]|items\[\]|practices\[\]|entries|notes)$/.test(p) && !run('!!nwaField_(' + JSON.stringify(name) + ', __p)')) bad[name + ' ' + env.ctx.__p] = 'a field that is not in the list';
  }
  console.log('      ' + seen.size + ' saved fields of ' + keys.size + ' keys looked at');
  assert.deepEqual(bad, {});
});
console.log(`\n${passed} passed, ${failed} failed (${checked} fields followed into the text)`);
process.exitCode = failed ? 1 : 0;
