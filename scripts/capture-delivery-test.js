// PR 51 delivery regressions. Runs the actual Brain Dump functions from index.html without a browser.
// Google calls and storage are in-memory fakes; no live services are accessed.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const G = require('./google-fake');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (a, b) => { const start = html.indexOf(a), end = html.indexOf(b, start); assert(start >= 0 && end > start, a); return html.slice(start, end); };
const source = [
  cut('function nwFieldsMatch(', 'Object.assign(window, { nwFieldsMatch'),
  cut('const D_ITEM_TAGS =', '// Brain Dump captures (Nov 15)'),
  cut('const nwCapKey =', '</script>'),
  cut('const nwCapOne =', '// The capture as it is now'),
  cut('let nwDumpSending =', 'window.nwBrainDump ='),
].join('\n');
const mergeSource = cut('const hasId =', 'const mergerOf =');
const KEY = 'dump:captures:2026_12', ME = 'Test Browser abcd';
const copy = x => JSON.parse(JSON.stringify(x));
const markedText = (doc, name) => { const r = doc.namedRanges[name].namedRanges[0].ranges[0]; return doc.paras.map(p => p.text + '\n').join('').slice(r.startIndex - 1, r.endIndex - 1); };
let clock = Date.parse('2026-12-19T10:00:00Z');
class TestDate extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return clock; } }

function setup(options = {}) {
  const fake = G.makeGoogle({ doc: { title: 'Brain Dump Dec 2026', paras: [] }, ...options });
  const mem = new Map(), device = new Map();
  let context, beforeGoogle = null, beforeTransaction = null;
  const storage = {
    deviceLabel: () => ME,
    get: async key => mem.has(key) ? { value: mem.get(key) } : null,
    set: async (key, value) => { context.mergeA = mem.get(key) || '{}'; context.mergeB = value; context.mergeKey = key; mem.set(key, vm.runInContext('mergeEntries(mergeA, mergeB, mergeKey)', context)); return 'cloud'; },
    updateCapture: async (key, id, mutate) => {
      if (beforeTransaction) await beforeTransaction(key, id);
      const v = JSON.parse(mem.get(key) || '{}'), n = (v.entries || []).findIndex(e => e.id === id);
      if (n < 0) return null;
      const current = copy(v.entries[n]), next = mutate(copy(current));
      if (next) { next.u = TestDate.now(); v.entries[n] = next; mem.set(key, JSON.stringify(v)); }
      return { capture: copy(next || current), changed: !!next, where: 'cloud' };
    },
  };
  const fetch = async (url, options = {}) => {
    if (beforeGoogle) await beforeGoogle(url, options);
    let response;
    const req = { method: () => options.method || 'GET', postDataJSON: () => options.body ? JSON.parse(options.body) : null, headers: () => ({ authorization: 'Bearer TEST' }) };
    const handled = await fake.handler({ request: () => req, fulfill: async r => { response = r; } }, url);
    assert(handled && response, 'All Google requests are mocked');
    const body = response.body ? JSON.parse(response.body) : {};
    if (response.status >= 300) throw Object.assign(new Error(body.error.message), { status: response.status, body });
    return body;
  };
  context = vm.createContext({
    Date: TestDate, Intl, Set, Map, JSON, console,
    window: { storage, nwGoogle: { token: () => 'TEST' } },
    nwGFetch: fetch, nwGoogleOnline: () => true, nwGErr: e => e.message,
    nwDev: { get: (k, fallback) => device.has(k) ? device.get(k) : fallback, set: (k, v) => { device.set(k, copy(v)); return true; } },
    NW_DEV: { dump: 'device-dump' },
    pMonthKey: d => `${d.getFullYear()}_${String(d.getMonth() + 1).padStart(2, '0')}`,
    nwMovedSync: async () => {}, parseObj: s => { try { return JSON.parse(s); } catch (_) { return {}; } }, hashOf: s => String(s.length),
  });
  vm.runInContext(mergeSource + '\n' + source, context);
  const call = (expression, variables = {}) => { Object.assign(context, variables); return vm.runInContext(expression, context); };
  return {
    fake, mem, context, call,
    hookGoogle: f => { beforeGoogle = f; }, hookTransaction: f => { beforeTransaction = f; },
    capture: id => JSON.parse(mem.get(KEY)).entries.find(e => e.id === id),
    mutate: (id, f) => { const v = JSON.parse(mem.get(KEY)); f(v.entries.find(e => e.id === id)); mem.set(KEY, JSON.stringify(v)); },
    add: async (text, extra = {}) => { const c = call("nwCapAdd(input, 'task:', extra)", { input: text, extra }); await c.saved; return c.id; },
    send: () => call('nwDumpSendWaiting()'),
  };
}

let passes = 0;
async function test(name, run) { await run(); passes++; console.log('  ✓ ' + name); }
async function main() {
  await test('a label uses the latest capture, preserves concurrent wording and refuses a stale Undo', async () => {
    const t = setup(), id = await t.add('TEST paint the fence'), cap = t.capture(id);
    t.mutate(id, e => { e.text = 'TEST paint the shed'; });
    await t.call("nwCapEdit(cap, { tag: 'task: comparison:' }, { tag: 'task:' })", { cap });
    assert.equal(t.capture(id).text, 'TEST paint the shed');
    assert.equal(t.capture(id).edits.at(-1).from.text, 'TEST paint the shed');
    assert.equal(t.capture(id).tag, 'task: comparison:');
    t.mutate(id, e => { e.tag = 'worry: comparison:'; });
    await assert.rejects(t.call("nwCapEdit(cap, { tag: 'task:' }, { tag: 'task: comparison:' })"), /capture changed/);
    assert.equal(t.capture(id).tag, 'worry: comparison:');
  });

  await test('a colon and line break finish each listed task, never a seventh task or an adjacent capture', async () => {
    const t = setup();
    const tasks = ['TEST swept floor', 'folded towels', 'dried dishes', 'rinsed brush', 'sorted mail', 'fed fish'];
    const input = 'all done:\n' + tasks.join('\n');
    const id = await t.add(input), other = await t.add('TEST fill bucket');
    const waiting = t.capture(id), expected = waiting.send.paras;
    assert.equal(expected.length, 6);
    assert.deepEqual(expected.slice(0, 5), tasks.slice(0, 5).map(s => 'task: ' + s + ' - DONE'));
    assert.match(expected[5], /^task: fed fish \(from .+\) - DONE$/);
    assert.ok(!t.capture(other).send.paras[0].includes('DONE'));
    await t.send(); await t.send();
    const cap = t.capture(id);
    assert.equal(cap.text, input);
    assert.deepEqual(cap.sentParas, expected);
    assert.equal(t.call('nwCapItems(cap).filter(t => nwIsDoneLine(t.line)).length', { cap }), 6);
    const old = { ...cap, sentParas: ['task: all done:', ...expected.map(l => l.replace(/ - DONE$/, ''))] };
    assert.equal(t.call('nwCapItems(old).length', { old }), 6);
    const edit = t.call('nwCapEditPatch(old, {})', { old });
    assert.deepEqual(copy(edit.docEdit.from), old.sentParas);
    assert.deepEqual(copy(edit.docEdit.to), expected);
    for (const sep of ['\r\n', '\n\n', '\v']) {
      const pasted = ['ALL DONE: ', 'TEST swept floor - DONE', 'folded towels'].join(sep);
      const paras = t.call("nwDumpShape(pasted, 'task:', new Date(), '', false, true).paras", { pasted });
      assert.equal(paras.length, 2);
      assert.equal(paras[0], 'task: TEST swept floor - DONE');
      assert.match(paras[1], /^task: folded towels \(from .+\) - DONE$/);
    }
    for (const line of ['all done:', 'almost all done:\nTEST wash', 'all done?\nTEST wash', 'all done:\nTEST wash\nnew task\nrinse',
      'all done:\nTEST wash\nworry: left out', 'all done:\nTEST wash\nnot finished', "all done:\nTEST wash\ndidn't rinse", 'all done:\nTEST wash\ntomorrow rinse'])
      assert.equal(t.call("nwDoneList(line, 'task:')", { line }), null, line);
    for (const [tag, words] of [['worry:', ''], ['note:', ''], ['task:', 'ai'], ['task:', 'TEST speaker'], ['task: worry:', '']])
      assert.equal(t.call('nwDoneList(input, tag, words)', { input, tag, words }), null);
  });

  await test('a corrected old list remains editable only at its exact range with every word intact', async () => {
    for (const changed of [false, true]) {
      const t = setup(), input = 'all done:\nTEST swept floor\nfolded towels';
      const id = await t.add(input); await t.send();
      const cap = t.capture(id);
      cap.sentParas = ['task: all done:', ...cap.sentParas.map(l => l.replace(/ - DONE$/, ''))];
      const edit = t.call('nwCapEditPatch(cap, {text: "TEST new words"})', { cap });
      if (changed) {
        const line = t.fake.doc.paras.find(p => p.text.includes('swept floor'));
        line.text = line.text.replace('floor', 'steps');
      }
      const result = await t.call('nwDumpEditDoc(cap)', { cap: { ...cap, ...edit } });
      assert.equal(result.changed, !changed);
      assert.ok(markedText(t.fake.doc, 'nw-app:' + id).includes(changed ? 'swept steps' : 'TEST new words'));
    }
  });

  await test('a completion belongs to the grouped task under it, with its original words and stamp', async () => {
    const t = setup();
    const done = input => t.call('nwIsDoneLine(input)', { input });
    for (const header of ['ALL DONE', 'all complete!', 'Completed.', 'All finished']) {
      const input = header + '\nTEST bike\nOil chain';
      const lines = t.call("nwDumpShape(input, 'task:', new Date(), '', false, true).paras", { input });
      assert.equal(lines.length, 1);
      assert.ok(lines[0].startsWith('task: ' + header + '\vTEST bike\vOil chain (from '));
      assert.ok(done(lines[0]));
      assert.ok(!done('worry: ' + input));
    }
    for (const input of ['Send the list - DONE, sent', 'Send the list: done,sent!', 'Send the list (Done, sent)']) {
      const line = t.call("nwDumpShape(input, 'task:').paras[0]", { input });
      assert.ok(done(line), line);
      assert.match(line, /^task: Send the list \(from .+\).+done, *sent/i);
    }
    for (const line of ['task: not all done', 'task: ALL DONE?\nTEST bike', 'task: ALL DONE except one\nTEST bike', 'task: DONE, sent?', 'task: get it done, sent', 'task: not done, sent', 'task: ALL DONE'])
      assert.equal(done(line), false, line);
  });
  await test('only tagged cascade lines get completion buttons, and mixed tags preserve done marks', async () => {
    const t = setup();
    const cap = { text: 'Cascade:\n  Worry: TEST rain\nTEST note\ntask: TEST check forecast', tag: 'note:', cascade: true };
    assert.deepEqual(copy(t.call('nwCapItems(cap).map(item => item.i)', { cap })), [1, 3]);
    assert.deepEqual(copy(t.call('nwCapShapeParas(cap).paras.slice(0, 3)')), ['note: Cascade:', 'Worry: TEST rain', 'TEST note']);
    assert.equal(t.call("nwIsDoneLine('worry: done')"), false);
    assert.equal(t.call("nwIsDoneLine('worry: get it done')"), false);
    const lines = t.call("nwDumpShape(input, 'worry: wins:').paras", { input: 'TEST one\n\nTEST two (done)' });
    assert.equal(lines.length, 2);
    assert.equal(lines[0], 'worry: wins: TEST one');
    assert.match(lines[1], /^worry: wins: TEST two \(from .+\) \(done\)$/);
  });
  await test('distinct dated captures with identical words/time are both sent, and an edit changes only its marked capture', async () => {
    const t = setup();
    const first = await t.add('TEST water the plants', { happenedAt: '2026-12-18T10:00:00Z', day: '2026-12-18' });
    assert.equal((await t.send()).error, '');
    const second = await t.add('TEST water the plants', { happenedAt: '2026-12-19T10:00:00Z', day: '2026-12-19' });
    assert.equal((await t.send()).error, '');
    const repeated = t.fake.doc.paras.filter(p => /TEST water the plants/.test(p.text));
    assert.equal(repeated.length, 2);
    assert(t.fake.doc.namedRanges['nw-app:' + first] && t.fake.doc.namedRanges['nw-app:' + second]);
    await t.call("nwCapEdit(cap, {text:'TEST water the plants - DONE'})", { cap: t.capture(second) });
    assert.equal(t.fake.doc.paras.filter(p => /TEST water the plants/.test(p.text)).length, 2);
    assert.equal(t.fake.doc.paras.filter(p => /TEST water the plants.* - DONE$/.test(p.text)).length, 1);
    assert.equal(t.capture(second).docEdit.status, 'sent');
    assert.equal(t.capture(first).text, 'TEST water the plants');
    assert(!/ - DONE$/.test(markedText(t.fake.doc, 'nw-app:' + first)));
    assert(/ - DONE$/.test(markedText(t.fake.doc, 'nw-app:' + second)));
  });
  await test('a same-capture retry after the sent receipt failed stays in its original part', async () => {
    const t = setup(); const id = await t.add('TEST retry one capture');
    let failed = false;
    t.hookTransaction(() => { if (!failed && t.fake.doc.paras.some(p => /TEST retry one capture/.test(p.text))) { failed = true; throw new Error('TEST receipt failed'); } });
    assert.match((await t.send()).error, /receipt failed/);
    assert.equal(t.fake.doc.paras.filter(p => /TEST retry one capture/.test(p.text)).length, 1);
    assert(!t.capture(id).delivery.done);
    t.fake.extra.set('PART2', { id: 'PART2', title: 'Brain Dump Dec 2026 part 2', revision: 1, paras: [], namedRanges: {} });
    t.fake.driveFiles.push({ id: 'PART2', name: 'Brain Dump Dec 2026 part 2', modifiedTime: '2026-12-19T11:00:00Z' });
    t.hookTransaction(null);
    assert.equal((await t.send()).error, '');
    assert.equal(t.fake.doc.paras.filter(p => /TEST retry one capture/.test(p.text)).length, 1);
    assert.equal(t.fake.extra.get('PART2').paras.length, 0);
    assert.equal(t.capture(id).sentDoc.id, t.fake.DOC_ID);
    assert.equal(t.capture(id).status, 'sent');
  });
  await test('a durable marker recovers the original part even when an older sender saved no receipt', async () => {
    const t = setup(); const id = await t.add('TEST recover old marker');
    assert.equal((await t.send()).error, '');
    t.mutate(id, c => { c.status = 'device'; delete c.delivery; delete c.sentDoc; delete c.sentParas; delete c.sentAt; });
    t.fake.extra.set('PART2', { id: 'PART2', title: 'Brain Dump Dec 2026 part 2', revision: 1, paras: [], namedRanges: {} });
    t.fake.driveFiles.push({ id: 'PART2', name: 'Brain Dump Dec 2026 part 2', modifiedTime: '2026-12-19T11:00:00Z' });
    await t.call('nwCapReady(true)');
    assert.equal((await t.send()).error, '');
    assert.equal(t.capture(id).sentDoc.id, t.fake.DOC_ID);
    assert.equal(t.fake.doc.paras.filter(p => /TEST recover old marker/.test(p.text)).length, 1);
    assert.equal(t.fake.extra.get('PART2').paras.length, 0);
  });
  await test('marker recovery does not treat a manual Doc edit as an authorized replacement baseline', async () => {
    const t = setup(); const id = await t.add('TEST original source words'); await t.send();
    const line = t.fake.doc.paras.find(p => /TEST original source words/.test(p.text));
    const oldLength = line.text.length; line.text = line.text.replace('original source', 'manually edited');
    const range = t.fake.doc.namedRanges['nw-app:' + id].namedRanges[0].ranges[0]; range.endIndex += line.text.length - oldLength;
    t.mutate(id, c => { c.status = 'device'; delete c.delivery; delete c.sentParas; });
    await t.call('nwCapReady(true)');
    const count = t.fake.writes.length, result = await t.send();
    assert.match(result.error, /different words/);
    assert.equal(result.sent, 0);
    assert.equal(t.fake.writes.length, count);
    assert(t.fake.doc.paras.some(p => /manually edited/.test(p.text)));
  });
  await test('an edit during Docs delivery remains pending, then replaces the same marked range', async () => {
    const t = setup(); const id = await t.add('TEST earlier words');
    let edited = false;
    t.hookGoogle((url, o) => {
      if (!edited && /:batchUpdate$/.test(url) && o.method === 'POST') {
        edited = true;
        t.mutate(id, c => { c.text = 'TEST later words'; c.u = TestDate.now() + 1; t.call('nwCapSendPrep(editedCapture, currentDevice, true)', { editedCapture: c, currentDevice: ME }); });
      }
    });
    const firstSend = await t.send();
    assert.equal(firstSend.error, '');
    assert.equal(firstSend.sent, 0, 'The newer content is still pending, so this capture is not counted sent');
    assert.equal(t.capture(id).status, 'device');
    assert.equal(t.capture(id).text, 'TEST later words');
    assert(t.capture(id).send);
    assert(t.capture(id).delivery.done);
    t.hookGoogle(null);
    const nextSend = await t.send();
    assert.equal(nextSend.error, '');
    assert.equal(nextSend.sent, 1);
    assert.equal(t.capture(id).status, 'sent');
    assert.equal(t.fake.doc.paras.filter(p => /TEST (earlier|later) words/.test(p.text)).length, 1);
    assert(t.fake.doc.paras.some(p => /TEST later words/.test(p.text)));
  });
  await test('a claim made by the Inbox during app lookup is authoritative; app writes nothing', async () => {
    const t = setup(); const id = await t.add('TEST simultaneous claim');
    let claimed = false;
    t.hookTransaction(() => {
      if (claimed) return; claimed = true;
      t.mutate(id, c => { c.madeOn = c.dev; c.dev = 'NW Inbox'; c.delivery = { sig: c.send.sig, doc: { id: 'INBOX_PART', title: 'Brain Dump Dec 2026 part 2' }, paras: c.send.paras, paste: null, tz: 'UTC' }; });
    });
    assert.equal((await t.send()).error, '');
    assert.equal(t.fake.writes.filter(w => w.api === 'docs').length, 0);
    assert.equal(t.capture(id).delivery.doc.id, 'INBOX_PART');
  });
  await test('an explicit edit on a claimed capture refreshes send while keeping the pending receipt', async () => {
    const t = setup(); const id = await t.add('TEST before claim edit');
    t.mutate(id, c => { c.madeOn = c.dev; c.dev = 'NW Inbox'; c.delivery = { sig: c.send.sig, doc: { id: t.fake.DOC_ID, title: 'Brain Dump Dec 2026' }, paras: c.send.paras.slice(), paste: null, tz: 'UTC' }; });
    await t.call('nwCapReady(true)');
    await t.call("nwCapEdit(cap, {text:'TEST after claim edit'})", { cap: t.capture(id) });
    const c = t.capture(id);
    assert.equal(c.dev, 'NW Inbox');
    assert.equal(c.status, 'device');
    assert(c.delivery.paras[0].includes('before claim edit'));
    assert(c.send.paras[0].includes('after claim edit'));
    assert.notEqual(c.send.sig, c.delivery.sig);
    assert.equal(t.fake.writes.length, 0);
  });
  await test('a newer offline content save cannot erase the cloud delivery or take its active claim', async () => {
    const t = setup(); const id = await t.add('TEST stale device words');
    const stale = copy(t.capture(id));
    t.mutate(id, c => { c.madeOn = c.dev; c.dev = 'NW Inbox'; c.claimedAt = 'TEST claim'; c.delivery = { sig: c.send.sig, doc: { id: 'PINNED_PART', title: 'Brain Dump Dec 2026' }, paras: c.send.paras.slice(), paste: null, tz: 'UTC' }; });
    stale.text = 'TEST newer offline edit'; stale.u = TestDate.now() + 100;
    await t.context.window.storage.set(KEY, JSON.stringify({ month: '2026_12', entries: [stale] }));
    const c = t.capture(id);
    assert.equal(c.text, 'TEST newer offline edit');
    assert.equal(c.delivery.doc.id, 'PINNED_PART');
    assert.equal(c.dev, 'NW Inbox');
    assert.equal(c.madeOn, ME);
    assert.equal(c.claimedAt, 'TEST claim');
  });
  await test('a successful explicit edit becomes the exact baseline for a later queued update', async () => {
    const t = setup(); const id = await t.add('TEST first version'); await t.send();
    await t.call("nwCapEdit(cap, {text:'TEST second version'})", { cap: t.capture(id) });
    assert(t.capture(id).delivery.paras[0].includes('second version'));
    assert.equal(t.capture(id).delivery.sig, t.call('nwCapSendSig(cap)', { cap: t.capture(id) }));
    t.mutate(id, c => { c.status = 'device'; c.text = 'TEST third version'; t.call('nwCapSendPrep(editedCapture, currentDevice, true)', { editedCapture: c, currentDevice: ME }); });
    await t.call('nwCapReady(true)');
    assert.equal((await t.send()).error, '');
    assert.equal(t.fake.doc.paras.filter(p => /TEST (first|second|third) version/.test(p.text)).length, 1);
    assert(t.fake.doc.paras.some(p => /TEST third version/.test(p.text)));
  });
  await test('deletion observed after claim but before Docs write cancels the write and sent mark', async () => {
    const t = setup(); const id = await t.add('TEST deleted before write');
    let n = 0;
    t.hookTransaction(() => { if (++n === 2) t.mutate(id, c => { c.deleted = true; }); });
    const r = await t.send();
    assert.match(r.error, /removed/);
    assert.equal(r.sent, 0);
    assert.equal(t.fake.writes.filter(w => w.api === 'docs').length, 0);
    assert.equal(t.capture(id).deleted, true);
    assert.equal(t.capture(id).status, 'device');
  });
  await test('a paste changed to a short capture removes the pointer link and keeps its old paste as history', async () => {
    const t = setup(), text = Array.from({ length: 14 }, (_, i) => 'TEST former paste ' + i).join('\n');
    const c = t.call("nwCapAdd(input, 'note:')", { input: text }); await c.saved; await t.send();
    const oldPaste = t.fake.docByTitle('Brain Dump Pastes Dec 2026');
    assert(t.fake.doc.paras.some(p => p.link));
    t.mutate(c.id, x => { x.status = 'device'; x.text = 'TEST now a short note'; t.call('nwCapSendPrep(editedCapture, currentDevice, true)', { editedCapture: x, currentDevice: ME }); });
    await t.call('nwCapReady(true)');
    assert.equal((await t.send()).error, '');
    const line = t.fake.doc.paras.find(p => /TEST now a short note/.test(p.text));
    assert(line && !line.link);
    assert.equal(t.capture(c.id).pasted, false);
    assert.equal(t.capture(c.id).pasteLink, undefined);
    assert(oldPaste.paras.some(p => p.text === 'TEST former paste 0'));
  });
  await test('review 46: only new pastes roll over at 400,000 characters, before a claim pins the destination', async () => {
    const title = 'Brain Dump Pastes Dec 2026', text = 'TEST lavender '.repeat(120);
    for (const size of [399999, 400000]) {
      const t = setup({ extraDocs: [{ id: 'p1', title, paras: [{ text: 'x'.repeat(size) }] }] });
      const c = t.call("nwCapAdd(input, 'note:')", { input: text }); await c.saved;
      const expected = size === 400000 ? title + ' part 2' : title;
      let sizes = 0;
      t.hookGoogle(url => {
        if (url.endsWith('/p1?fields=body/content(endIndex)')) sizes++;
        if (url.includes('/' + t.fake.DOC_ID + ':batchUpdate')) throw new Error('TEST interrupted');
      });
      assert.match((await t.send()).error, /interrupted/);
      assert.equal(sizes, 1);
      const doc = t.fake.docByTitle(expected);
      assert(doc.namedRanges['nw-app-paste:' + c.id]);
      assert.equal(t.capture(c.id).delivery.pasteDoc.id, doc.id);
      const made = t.fake.writes.filter(w => w.api === 'drive');
      assert.equal(made.length, size === 400000 ? 1 : 0);
      if (made.length) assert.deepEqual(made[0].parents, ['FAKE_BRAIN_DUMP_FOLDER']);
      // Even the part just under the threshold is now full. A retry must finish there.
      t.hookGoogle(url => assert(!url.includes('body/content(endIndex)')));
      assert.equal((await t.send()).error, '');
      assert.equal(t.capture(c.id).delivery.pasteDoc.id, doc.id);
      assert.equal(doc.paras.filter(p => p.text.startsWith('TEST lavender')).length, 1);
      assert.equal(t.fake.writes.filter(w => w.api === 'drive').length, made.length);
    }
  });
  await test('review 46: failed size lookup leaves a paste unclaimed, then reuses a part the Inbox just made', async () => {
    const title = 'Brain Dump Pastes Dec 2026';
    const t = setup({ extraDocs: [{ id: 'p2', title: title + ' part 2', paras: [{ text: 'x'.repeat(400000) }] }] });
    const c = t.call("nwCapAdd(input, 'note:')", { input: 'TEST hydrangea '.repeat(120) }); await c.saved;
    t.hookGoogle(url => { if (url.includes('body/content(endIndex)')) throw new Error('TEST lookup failed'); });
    assert.match((await t.send()).error, /lookup failed/);
    assert(!t.capture(c.id).delivery);
    assert.equal(t.fake.writes.length, 0);
    t.hookGoogle(url => {
      if (!url.endsWith('/p2?fields=body/content(endIndex)')) return;
      t.fake.extra.set('p3', { id: 'p3', title: title + ' part 3', revision: 1, paras: [], namedRanges: {} });
      t.fake.driveFiles.push({ id: 'p3', name: title + ' part 3' });
    });
    assert.equal((await t.send()).error, '');
    assert.equal(t.capture(c.id).delivery.pasteDoc.id, 'p3');
    assert.equal(t.fake.writes.filter(w => w.api === 'drive').length, 0);
  });
  await test('review 46: a paste starts in the highest part; its interrupted delivery, recovery and edits stay there', async () => {
    const title = 'Brain Dump Pastes Dec 2026';
    const t = setup({ extraDocs: [{ id: 'p1', title, paras: [], modifiedTime: '2026-12-19T11:00:00Z' },
      { id: 'p2', title: title + ' part 2', paras: [] }, { id: 'copy', title: title + ' part 3 copy', paras: [] }] });
    t.fake.driveFiles.push({ id: 'other', name: title + ' part 4', ownedByMe: false });
    const text = Array.from({ length: 14 }, (_, i) => 'TEST flower list ' + i).join('\n');
    const c = t.call("nwCapAdd(input, 'note:')", { input: text }); await c.saved;
    const two = t.fake.extra.get('p2');
    t.hookGoogle(url => { if (url.includes('/' + t.fake.DOC_ID + ':batchUpdate')) throw new Error('TEST interrupted'); });
    assert.match((await t.send()).error, /interrupted/);
    assert.equal(t.capture(c.id).delivery.pasteDoc.id, 'p2');
    assert.equal(two.paras.filter(p => p.text === 'TEST flower list 13').length, 1);
    t.fake.extra.set('p3', { id: 'p3', title: title + ' part 3', revision: 1, paras: [], namedRanges: {} });
    t.fake.driveFiles.push({ id: 'p3', name: title + ' part 3' });
    t.hookGoogle(null);
    assert.equal((await t.send()).error, '');
    assert.match(t.capture(c.id).pasteLink, /\/p2\//);
    t.mutate(c.id, x => { x.status = 'device'; delete x.delivery; delete x.pasteLink; });
    await t.call('nwCapReady(true)');
    assert.equal((await t.send()).error, '');
    assert.equal(t.capture(c.id).delivery.pasteDoc.id, 'p2');
    assert.equal(two.paras.filter(p => p.text === 'TEST flower list 13').length, 1);
    await t.call('nwCapEdit(cap, {text: edited})', { cap: t.capture(c.id), edited: text.replace('flower list 13', 'flower list changed') });
    assert.equal(two.paras.filter(p => p.text === 'TEST flower list changed').length, 1);
    for (const id of ['p1', 'p3', 'copy']) assert.equal(t.fake.extra.get(id).paras.length, 0);
  });
  await test('review 46: a concurrent claim changing only the paste destination stops the stale writer', async () => {
    const t = setup(), text = Array.from({ length: 14 }, (_, i) => 'TEST pot ' + i).join('\n');
    const c = t.call("nwCapAdd(input, 'note:')", { input: text }); await c.saved;
    let n = 0;
    t.hookTransaction(() => { if (++n === 2) t.mutate(c.id, x => { x.delivery.pasteDoc.id = 'another'; }); });
    assert.match((await t.send()).error, /changed hands/);
    assert.equal(t.capture(c.id).status, 'device');
    assert.equal(t.fake.writes.filter(w => w.api === 'docs').length, 0);
  });
  await test('the same words in another dated paste do not suppress a new paste; retries use its marker', async () => {
    const t = setup();
    const text = Array.from({ length: 14 }, (_, i) => 'TEST shared paste line ' + i).join('\n');
    const addPaste = async happenedAt => { const c = t.call("nwCapAdd(input, 'note:', {happenedAt})", { input: text, happenedAt }); await c.saved; return c.id; };
    const a = await addPaste('2026-12-18T10:00:00Z'); await t.send();
    const b = await addPaste('2026-12-19T10:00:00Z'); assert.equal((await t.send()).error, '');
    const p = t.fake.docByTitle('Brain Dump Pastes Dec 2026');
    assert.equal(p.paras.filter(x => x.text === 'TEST shared paste line 0').length, 2);
    assert(p.namedRanges['nw-app-paste:' + a] && p.namedRanges['nw-app-paste:' + b]);
    t.mutate(b, c => { c.status = 'device'; c.delivery.done = false; });
    await t.call('nwCapReady(true)'); assert.equal((await t.send()).error, '');
    assert.equal(p.paras.filter(x => x.text === 'TEST shared paste line 0').length, 2);
  });
  await test('legacy ambiguous text cannot be edited without a capture marker', async () => {
    const t = setup();
    const line = "task: TEST repeated old capture (from Nikhil's World, 10:00 AM)";
    t.fake.doc.paras = [{ text: line }, { text: line }];
    const result = await t.call('nwDumpEditDoc(cap)', { cap: { id: 'TEST_legacy', sentDoc: { id: t.fake.DOC_ID }, docEdit: { from: [line], to: [line + ' - DONE'] } } });
    assert.equal(result.changed, false);
    assert.match(result.why, /cannot tell which/);
    assert.equal(t.fake.writes.length, 0);
  });
  console.log(`\nCapture delivery: ${passes} passed, 0 failed`);
}
if (require.main === module) main().catch(e => { console.error(e.stack); process.exitCode = 1; });
module.exports = { setup };
