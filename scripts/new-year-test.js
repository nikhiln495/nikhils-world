// Dec 26, 2026: over New Year. The hourly run (NW Inbox) from the last evening of December into January, in India time: every document and list of the new month and year is
// the right one, "yesterday" is last year, and nothing is made twice.
// Run: NODE_PATH=$(npm root -g) node scripts/new-year-test.js
// Every Google service is mocked (scripts/consolidate-test.js, scripts/inbox-test.js, scripts/drive-fake.js). Invented people and entries only.
const assert = require('node:assert/strict');
const { item, taskItem } = require('./consolidate-test');
const D = require('./dec24-drive-test'), { inCtx } = D;
let passed = 0, failed = 0;
const quiet = (fn) => { const log = console.log; console.log = () => {}; try { return fn(); } finally { console.log = log; } };
function test(name, fn) { if (process.argv[2] && !name.includes(process.argv[2])) return; try { quiet(fn); console.log('  ✓', name); passed++; } catch (e) { console.log('  ✗', name, '→', String(e.stack || e.message).split('\n').slice(0, 9).join(' | ')); failed++; } }
const HOUR = 3600000, INDIA = JSON.stringify([{ from: '2026-12-18', tz: 'Asia/Kolkata' }, { from: '2027-03-05', tz: 'America/Anchorage' }]);
const tell = (env, ...items) => { env.model.length = 0; env.model.push({ re: /[\s\S]/, items: (p) => { const c = String(p).split('<<<CONTENT')[1] || ''; return items.filter(it => c.includes(it.quote)); } }); };
const win = (quote) => item({ kind: 'win', quote, what: 'x' });
// Dec 31, 2026, 11:20 PM in India.
function world(o = {}) {
  const env = D.world({ now: '2026-12-31T17:50:00Z', props: { TZ_SCHEDULE: INDIA, CONSOLIDATE_DRIVE_SINCE: '2026-12-31T17:00:00.000Z', ...(o.props || {}) } });
  env.ctx.setupHandoff(); env.gd.changes.length = 0;
  return env;
}
const joys = (env, m) => ((env.fsVal('practice_joy_' + m) || {}).entries || []).filter(e => !e.deleted && e.consolidator);
const entry = (id, at, what) => ({ id, at, what, win: true, u: Date.parse(at) });
// A month's Doc: the one that is there already (the script makes the next month's Doc 36 hours ahead), else a new one.
const doc = (env, title, day, ...lines) => {
  const have = Object.values(env.docs).filter(d => d.name === title); assert.ok(have.length <= 1, title + ' is there twice'); const d = have[0] || env.newDoc(title, []);
  d.children = [{ text: day, heading: 'HEADING1' }, ...lines].map(l => (typeof l === 'string' ? { text: l, heading: 'NORMAL', attrs: {}, doc: d } : { ...l, attrs: {}, doc: d })); env.drive.files[d.id].updated = new Date(env.ctx.Date.now()); return d;
};
const later = (env, hours = 1) => { env.advance(hours * HOUR); env.go(); };

test('the last evening of December and the first night of January: each win on its own day in its own month, once', () => {
  const env = world(); doc(env, 'Brain Dump Dec 2026', 'Thursday, Dec 31, 2026', 'I swam across the whole lake without a break (from Nikhil\'s World, 11:05 PM)');
  tell(env, win('I swam across the whole lake without a break'), win('The first bread of the year came out perfect')); env.go();
  assert.deepEqual(joys(env, '2026_12').map(e => e.what), ['I swam across the whole lake without a break']); assert.equal(joys(env, '2027_01').length, 0);
  assert.equal(joys(env, '2026_12')[0].at.slice(0, 16), '2026-12-31T17:35'); assert.equal(Object.values(env.docs).filter(d => d.name === 'Brain Dump Jan 2027').length, 1, 'the Doc of the new month is there before midnight');
  doc(env, 'Brain Dump Jan 2027', 'Friday, Jan 1, 2027', 'The first bread of the year came out perfect (from Nikhil\'s World, 12:10 AM)'); later(env);
  assert.deepEqual(joys(env, '2027_01').map(e => [e.what, e.at.slice(0, 16)]), [['The first bread of the year came out perfect', '2026-12-31T18:40']], 'ten past midnight in India is January, also when it is still December in UTC');
  assert.equal(joys(env, '2026_12').length, 1); later(env, 8); later(env, 24); assert.equal(joys(env, '2026_12').length + joys(env, '2027_01').length, 2, 'nothing twice');
});
test('the brief, the handoff and the lists by month begin the new year on the right day', () => {
  const env = world(); doc(env, 'Brain Dump Dec 2026', 'Thursday, Dec 31, 2026', 'the lamp in the hall is new'); env.go();
  assert.equal(env.fsVal('brief_today').day, '2026-12-31'); later(env);
  const b = env.fsVal('brief_today'); assert.equal(b.day, '2027-01-01'); assert.ok(env.fsVal('brief_days_2027_01'), 'the days of January are kept with January'); assert.ok(env.fsVal('brief_days_2026_12'));
  assert.ok(!(env.fsVal('brief_days_2027_01').entries || []).some(e => /^2026/.test(e.day)), 'and none of December is in it');
  const page = env.docs[env.props.HANDOFF_DOC_ID].children.map(c => c.text).join('\n'); assert.match(page, /Daily handoff for Fri, Jan 1/); assert.ok(!/Dec 31|Jan 1, 2026/.test(page.split('Written by')[0]));
});
test('"yesterday" on January 1 is December 31, and a task for "January 3" is for the new year', () => {
  const env = world(); env.advance(12 * HOUR); doc(env, 'Brain Dump Dec 2026', 'Thursday, Dec 31, 2026', 'an old line');
  doc(env, 'Brain Dump Jan 2027', 'Friday, Jan 1, 2027', 'yesterday I repaired the garden gate all by myself (from Nikhil\'s World, 9:10 AM)', 'I have to call the plumber on January 3 (from Nikhil\'s World, 9:12 AM)');
  tell(env, win('yesterday I repaired the garden gate all by myself'), taskItem({ quote: 'I have to call the plumber on January 3', deadline: '2027-01-03', deadline_quote: 'January 3' })); env.go();
  const all = joys(env, '2026_12').concat(joys(env, '2027_01')); assert.equal(all.length, 1); assert.match(all[0].at, /^202(?:6-12-31|7-01-01)T/);
  const row = env.ledgerObjs().find(r => /plumber/i.test(r.Parent_Task)); assert.ok(row, 'the task is there'); assert.match(String(row.Deadline), /^2027-01-03/);
  const m = inCtx(env, "nwcAgendaDay_('january 1', '2026-12-26') + ' ' + nwcAgendaDay_('december 20', '2027-01-02') + ' ' + nwcAgendaDay_('march 5', '2026-12-26') + ' ' + nwcAgendaDay_('november 28', '2026-11-29')");
  assert.equal(m, '2027-01-01 2026-12-20 2027-03-05 2026-11-28');
});
test('a chat that goes on over midnight of New Year keeps its days', () => {
  const env = world(); env.advance(3 * HOUR);
  doc(env, 'Brain Dump Jan 2027', 'Friday, Jan 1, 2027', 'Thursday, Dec 31, 2026, 11:00 PM to 1:00 AM, Claude chat (Garden)', 'Nikhil: I baked the last bread of the old year tonight', 'Claude: Lovely.', 'FRI JAN 1', 'Nikhil: I danced on the roof just after midnight', 'Claude: Happy new year.');
  tell(env, win('I baked the last bread of the old year tonight'), win('I danced on the roof just after midnight')); env.go();
  const at = (re) => { const e = joys(env, '2026_12').concat(joys(env, '2027_01')).find(x => re.test(x.what)); return e && new Date(Date.parse(e.at) + 5.5 * HOUR).toISOString().slice(0, 10); };
  assert.equal(at(/danced on the roof/), '2027-01-01'); assert.equal(at(/last bread/), '2026-12-31');
});
test('the runs count anew each day, also over New Year', () => {
  const env = world(); doc(env, 'Brain Dump Dec 2026', 'Thursday, Dec 31, 2026', 'the lamp in the hall is new'); env.go(); const used = () => Object.keys(env.props).filter(k => /2026-12-31|2027-01-01/.test(k + ' ' + env.props[k])).map(k => env.props[k]).join(' ');
  assert.match(used(), /2026-12-31/); later(env); assert.match(used(), /2027-01-01/);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
