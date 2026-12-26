'use strict';

// Two separate device caches and upload queues, one shared in-memory Firestore.
// Use the real localStorage fallback. No browser, SDK, app configuration or CDN.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function block(file, start, end) {
  const src = fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const a = src.indexOf(start), b = src.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error('Missing test boundary in ' + file + ' at ' + start);
  return src.slice(a, src.lastIndexOf('\n', b));
}
const init = block('scripts/p1-check.js', 'function pageInit(', '// fakeFirestore:');
const storage = new vm.Script(block('index.html', 'function sanitiseKey(', 'NW-STORAGE-LAYER END'));

function disk() {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: i => [...data.keys()][i],
    getItem: k => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: k => data.delete(k)
  };
}

function boot(cloud, localStorage, onLine) {
  class DeviceDate extends Date {
    constructor(...args) { super(...(args.length ? args : [cloud.now])); }
    static now() { return cloud.now; }
  }
  const page = {
    db: cloud.firebase.firestore(), firebase: cloud.firebase, __dbReady: Promise.resolve(true),
    __dbAvailable: true, navigator: { onLine }, localStorage, TextEncoder, Date: DeviceDate,
    addEventListener() {}, setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {}
  };
  page.window = page;
  storage.runInNewContext(page);
  return page;
}

const base = Date.parse('2027-01-02T05:00:00Z');
const iso = ms => new Date(ms).toISOString();
const read = async (page, key) => JSON.parse((await page.storage.getAll(key)).value);

// Match the edit records produced by JoyRow and pEditEntry.
function revise(doc, field, text, u) {
  const e = doc.entries[0], at = iso(u);
  const edit = field === 'what' ? { at, from: { what: e.what, who: e.who } }
    : { at, field, from: e[field], to: text };
  e.edits = [...(e.edits || []), edit];
  e[field] = text;
  e.u = u;
  return JSON.stringify(doc);
}

module.exports = async function devices() {
  const results = [];
  for (const field of ['what', 'prediction']) for (const order of [[0, 1], [1, 0]]) {
    const joy = field === 'what';
    const label = 'devices.' + (joy ? 'joy' : 'prediction') + '.' + order.join('');
    const check = (part, ok, detail) => results.push({ id: label + '.' + part, ok, detail });
    const key = joy ? 'practice:joy:2027_01' : 'practice:log:2027_01_02';
    const doc = joy ? { month: '2027_01' } : { date: '2027-01-02' };
    doc.entries = [{ id: 'row', at: iso(base), u: base, ...(joy ? { what: 'Blue mug', who: [] }
      : { practiceId: 'prediction-log', prediction: 'The mug may leak.' }) }];
    const edits = joy ? ['Tall blue mug', 'Small blue mug'] : ['The mug may tip.', 'The mug may spill.'];
    const cloud = { now: base };
    vm.runInNewContext(init + '\npageInit({fakeFirestore: {}})', { window: cloud });
    const disks = [disk(), disk()];
    const pages = disks.map(d => boot(cloud, d, true));
    const seed = await pages[0].storage.set(key, JSON.stringify(doc));
    for (const page of pages) await read(page, key);
    for (const page of pages) page.navigator.onLine = false;
    const before = cloud.__fakeCalls.length;
    const queued = [];
    for (const [i, page] of pages.entries()) {
      cloud.now += 60000;
      const value = revise(await read(page, key), field, edits[i], cloud.now);
      const result = await page.storage.set(key, value);
      pages[i] = boot(cloud, disks[i], false);
      const local = await read(pages[i], key);
      queued.push(result === 'device-only' && pages[i].storage.status().waiting === 1 && local.entries[0][field] === edits[i]);
    }
    check('queue', seed === 'cloud' && queued.every(Boolean) && before === cloud.__fakeCalls.length,
      'Both edits survive offline restart with no server operations');
    for (const i of order) {
      cloud.now += 1000;
      pages[i].navigator.onLine = true;
      await pages[i].storage.flush();
    }
    const reloaded = disks.map(d => boot(cloud, d, true));
    const merged = await Promise.all(reloaded.map(p => read(p, key)));
    const expected = edits[joy ? 1 : order[0]];
    check('sync', pages.every(p => p.storage.status().waiting === 0) &&
      merged.every(x => x.entries.length === 1 && x.entries[0].id === 'row' && x.entries[0][field] === expected),
      'Both queues empty, one active entry with the documented winner after reload');
    const saved = [...cloud.__fakeDocs.values()].map(d => d.value);
    const kept = edits.filter(s => saved.some(v => v.includes(JSON.stringify(s)))).length;
    check('history', kept === 2, kept + '/2 offline versions recoverable from saved records');
    const correction = joy ? 'Medium blue mug' : 'The mug may crack.';
    cloud.now = base + 180000;
    const result = await reloaded[0].storage.set(key, revise(merged[0], field, correction, cloud.now));
    const final = await Promise.all(disks.map(d => read(boot(cloud, d, true), key)));
    check('correction', result === 'cloud' && final.every(x => x.entries.length === 1 && x.entries[0][field] === correction),
      'Later correction survives restart on both devices');
  }
  return results;
};
