// Run with node scripts/hourly-filing-test.js. Also runs in dec24-runtime-test.js.
// The same test can be copied beside the tests of the previous revision to compare days.
// All services, including the model, are fakes. Only the test clock pays for the calls.
const assert = require('node:assert/strict');
const { world } = require('./dec24-drive-test');
const { item } = require('./consolidate-test');

const HOUR = 3600000;
const entries = [
  'I painted the garden gate', 'I baked two loaves of bread', 'I patched a bicycle tube',
  'I knitted a woollen scarf', 'I finished a charcoal drawing', 'I arranged the tulips',
  'I flew a paper kite', 'I repaired the wooden stool', 'I built a model train',
  'I swam six lengths of the pool', 'I polished the brass handles', 'I cleaned the attic window',
  'I put up the bookshelf', 'I made a clay bowl', 'I planted the winter garlic',
  'I replaced the lamp cord', 'I completed a crossword puzzle'
];

function replay() {
  const start = Date.parse('2027-01-19T00:21:00+05:30');
  let time = start, hour = 0;
  const e = world({ now: new Date(start).toISOString(), props: {
    CONSOLIDATE_BUDGET_MINUTES: '80', CONSOLIDATE_SUGGESTIONS: 'false',
    TZ_SCHEDULE: JSON.stringify([{ from: '2027-01-01', tz: 'Asia/Kolkata' }]),
    CONSOLIDATE_DRIVE_SINCE: '2027-01-10T00:00:00Z'
  } });
  const x = e.ctx;
  x.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [time])); }
    static now() { return time; }
  };
  e.advance = ms => { time += ms; };
  const cache = {}, get = k => cache[k]?.until > time ? cache[k].value : null;
  x.CacheService = { getScriptCache: () => ({
    get, getAll: keys => Object.fromEntries(keys.map(k => [k, get(k)])),
    putAll: (values, ttl) => {
      for (const [k, value] of Object.entries(values)) cache[k] = { value, until: time + ttl * 1000 };
    }
  }) };
  const doc = e.newDoc('Brain Dump Jan 2027', [{ text: 'Tuesday, Jan 19, 2027', heading: 'HEADING1' }]);
  x.setupHandoff();
  // More than a day's work, already waiting at midnight. These are ordinary Drive files.
  const pile = 275;
  for (let i = 0; i < pile; i++) e.gd.put({
    id: 'sample' + i, name: 'paper ' + i + '.txt', mime: 'text/plain',
    text: 'I fixed my toy car number ' + i + ' today.', modified: start - 72 * HOUR + i * 1000
  });
  e.say(/./, prompt => {
    const body = prompt.split('<<<CONTENT')[1] || '';
    return entries.filter(s => body.includes(s)).concat(body.match(/I fixed my toy car number \d+ today/g) || [])
      .map(quote => item({ kind: 'win', quote, what: quote }));
  });
  // Simulated elapsed seconds for a large sheet, a changed Doc and the full brief.
  // Leave the real scanner, scheduler, queues, filing, flush and receipts in the path.
  const charge = (name, seconds) => {
    const run = x[name];
    x[name] = (...args) => { time += seconds() * 1000; return run(...args); };
  };
  charge('nwcLoadLog_', () => 4);
  const noTimeAfterScan = [], reads = Array(24).fill(0);
  charge('nwcBdScan_', () => {
    const cost = hour < 7 ? 15 : 69;
    reads[hour]++;
    if (time + cost * 1000 >= x.NWC_DEADLINE) noTimeAfterScan.push(hour);
    return cost;
  });
  charge('nwcBrief_', () => 47);
  e.gemMs = 6100;
  const fresh = [], older = [], missed = [], totals = [], scans = [];
  for (; hour < 24; hour++) {
    time = start + hour * HOUR;
    // Voice work is heavy overnight. Charge only the time the voice timer allows.
    const room = x.nwiVoiceRoom_(new x.Date());
    x.nwiAddVoiceSeconds_(Math.min(hour < 7 ? 170 : 46, room.s));
    if (hour >= 7) {
      doc.children.splice(1, 0, { text: entries[hour - 7], heading: 'NORMAL', attrs: {}, doc });
      e.drive.files[doc.id].updated = new Date(time - 60000);
    }
    const before = e.rows().length;
    e.run('runConsolidator');
    const rows = e.rows().slice(before);
    fresh.push(rows.filter(r => r.Source === 'Brain Dump' && r.Status === 'filed').length);
    older.push(rows.filter(r => r.Source === 'Drive' && r.Status === 'filed').length);
    const log = e.logRows().filter(r => r[1] === 'consolidator').at(-1)[5];
    if (/stopped at the time limit/.test(log) && !rows.length) missed.push(hour);
    scans.push(Number((/Brain Dump (\d+)/.exec(log) || [])[1] || 0));
    totals.push(JSON.parse(e.props.CONSOLIDATE_USED).seconds + JSON.parse(e.props.NWI_VOICE_SECONDS).seconds);
  }
  const saved = (e.fsVal('practice_joy_2027_01') || {}).entries || [];
  const waiting = e.tab('State').find(r => r.Key === 'drive:queue').Hashes.split(',').filter(Boolean);
  const calls = JSON.parse(e.props.CONSOLIDATE_CALLS).n;
  if (require.main === module) process.stdout.write(JSON.stringify({ fresh, older, missed, noTimeAfterScan, totals, scans, calls }) + '\n');
  assert.deepEqual(noTimeAfterScan, [], 'the new lines still have time to file after the scan');
  assert.ok(reads.every(n => n <= 1), 'no second scan of the same Doc within a run');
  assert.deepEqual(fresh, [...Array(7).fill(0), ...entries.map(() => 1)]);
  for (const text of entries) assert.equal(saved.filter(s => s.what === text).length, 1, text);
  assert.deepEqual(missed, []);
  assert.ok(Math.max(...totals) <= 80 * 60);
  assert.ok(older.some(Boolean) && waiting.length > 0);
  const filed = e.rows().filter(r => r.Source === 'Drive' && r.Status === 'filed').map(r => r.Item_Id.split(':')[1]);
  assert.equal(filed.length + waiting.length, pile);
  assert.deepEqual(filed.concat(waiting.map(q => q.split('|')[0])).sort(), Array.from({ length: pile }, (_, i) => 'sample' + i).sort());
  assert.equal(saved.length, filed.length + entries.length);
  assert.ok(calls <= 264, 'no more calls than the same day before hourly sharing');
}

module.exports = replay;
if (require.main === module) {
  const print = console.log;
  console.log = () => {};
  try { replay(); } finally { console.log = print; }
}
