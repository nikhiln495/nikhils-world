// Dec 26, 2026 build (NW Inbox): the part of every message that is the same for a whole run (the rules and his lists) is sent once and kept by Google for that run, so each message after it
// holds only what belongs to its own text. The model reads the same words as before; when the part can't be kept, or is gone, a message goes whole.
// Run: NODE_PATH=$(npm root -g) node scripts/dec26-lists-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js). Invented people and lines only.
const assert = require('node:assert/strict');
const { cEnv, item, taskItem } = require('./consolidate-test');
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }

const HOST = 'https://aiplatform.googleapis.com/v1/', AT = 'projects/nikhils-world/locations/global', NAME = AT + '/cachedContents/77';
// Three mails, so three messages in one run. o.keep: what Google answers when it is asked to keep the start; o.gone: the kept part is refused from that message on.
function world(o = {}) {
  const env = cEnv({ props: { CONSOLIDATE_SUGGESTIONS: 'true', ...(o.props || {}) } }).setup(), route = env.route;
  env.ctx.NWC_KEEP_MIN = o.min === undefined ? 50 : o.min;
  env.kept = []; env.dropped = []; env.sent = [];
  env.route = (c) => {
    if (c.url === HOST + AT + '/cachedContents') { env.kept.push(c); return o.keep || { code: 200, body: { name: NAME, usageMetadata: { totalTokenCount: 9000 } } }; }
    if (c.url === HOST + NAME && c.method === 'delete') { env.dropped.push(c); return { code: 200, body: {} }; }
    if (/:generateContent$/.test(c.url)) {
      env.sent.push(c.body);
      if (c.body.cachedContent && o.gone) return { code: 404, body: { error: { message: 'not found' } } };
    }
    return route(c);
  };
  ['The kite needs a new tail.', 'The drum needs a new skin.', 'The bench needs a new leg.'].slice(0, o.mails || 3).forEach((body, i) => env.addMail({ id: 'k' + i, from: 'Pat <pat@friend.example>', subject: 'Shed ' + i, body, internalDate: Date.parse('2026-11-29T21:0' + i + ':00Z') }));
  env.model.push({ re: /[\s\S]/, items: (p) => { const t = String(p).split('<<<CONTENT')[1] || ''; return [['kite', 'Mend the kite', 'The kite needs a new tail'], ['drum', 'Mend the drum', 'The drum needs a new skin'], ['bench', 'Mend the bench', 'The bench needs a new leg']].filter(x => t.includes(x[2])).map(x => taskItem({ title: x[1], quote: x[2], steps: [{ action: x[1] }] })); } });
  return env;
}
const text = (b) => b.contents.map(c => c.parts.map(p => p.text || '').join('\n')).join('\n');
const lists = (b) => /^Open Ledger tasks \(exact names\): /m.test(text(b)), mails = (env) => env.sent.filter(b => /<<<CONTENT/.test(text(b)) && /\bneeds a new\b/.test(text(b)));
const tasks = (env) => env.ledgerObjs().map(r => r.Parent_Task).filter(n => / needs a new /.test(n)).sort(), ALL = ['The bench needs a new leg', 'The drum needs a new skin', 'The kite needs a new tail'];

test('the second and third text of a run are sent without the lists; the lists are kept once, whole, and dropped when the run ends', () => {
  const env = world(); env.go(); const m = mails(env); assert.equal(m.length, 3);
  assert.deepEqual(m.map(b => [lists(b), !!b.systemInstruction, b.cachedContent || '']), [[true, true, ''], [false, false, NAME], [false, false, NAME]]);
  assert.equal(env.kept.length, 1); const k = env.kept[0].body;
  assert.equal(k.model, AT + '/publishers/google/models/' + env.gemCalls[0].model); assert.equal(k.ttl, '600s'); assert.ok(env.kept[0].headers.Authorization);
  const start = k.contents[0].parts[0].text, first = text(m[0]);
  assert.ok(first.startsWith(start + '\n'), 'word for word the start of the first message'); assert.equal(k.systemInstruction.parts[0].text, m[0].systemInstruction.parts[0].text);
  assert.match(start, /^Corrections[\s\S]*^(?:All p|P)ractices \([\s\S]*^Open Ledger tasks \(exact names\): \[[\s\S]*^Finished in the last 14 days/m);
  for (const b of m.slice(1)) { assert.match(text(b), /^(?:Open Ledger tasks added[^\n]*\n)?Source: /); assert.match(text(b), /^Waiting predictions/m); assert.deepEqual(b.generationConfig, m[0].generationConfig); }
  assert.equal(env.dropped.length, 1); assert.deepEqual(tasks(env), ALL);
});
test('a task that was added while the run goes on is told in the messages after it', () => {
  const env = world(); env.go(); const m = mails(env), first = ALL.find(n => text(m[0]).includes(n));
  assert.ok(first && !new RegExp('^Open Ledger tasks[^\n]*' + first, 'm').test(text(m[0]))); assert.match(text(m[1]), new RegExp('^Open Ledger tasks added since that list was made \\(exact names\\): \\["' + first + '"\\]', 'm'));
  assert.ok(!env.kept[0].body.contents[0].parts[0].text.includes(first), 'the kept part is the list as it was');
});
test('one text alone, short lists, or the setting "false": nothing is kept and every message is whole', () => {
  for (const o of [{ mails: 1 }, { min: 9e6 }, { props: { CONSOLIDATE_KEEP_LISTS: 'false' } }]) {
    const env = world(o); env.go(); const m = mails(env);
    assert.ok(m.length >= 1 && m.every(b => lists(b) && b.systemInstruction && !b.cachedContent && !/\u0001/.test(text(b))), JSON.stringify(o)); assert.equal(env.kept.length + env.dropped.length, 0);
  }
});
test('when Google does not keep it, every message goes whole and the log says so once', () => {
  const env = world({ keep: { code: 403, body: { error: { message: 'no' } } } }); env.go(); const m = mails(env);
  assert.equal(env.kept.length, 1); assert.ok(m.length === 3 && m.every(b => lists(b) && b.systemInstruction && !b.cachedContent)); assert.equal(env.dropped.length, 0);
  assert.deepEqual(tasks(env), ALL);
  assert.equal((env.ctx.NWC.notes.join('|').match(/could not be kept \(Google said 403\)/g) || []).length, 1);
});
test('when what was kept is gone, the same message is sent again whole, and nothing is lost', () => {
  const env = world({ gone: true }); env.go(); const m = mails(env);
  assert.deepEqual(m.map(b => [lists(b), b.cachedContent || '']), [[true, ''], [false, NAME], [true, ''], [true, '']]);
  assert.equal(text(m[1]).split('Source: ')[1].split('\nNow')[0], text(m[2]).split('Source: ')[1].split('\nNow')[0]); assert.deepEqual(tasks(env), ALL);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
