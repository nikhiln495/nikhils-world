// The real updateCapture method and size/splitting helpers, executed without a browser or live Firebase.
// The transaction fake enforces read-before-write and retries when any read document changes before commit.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const methodStart = html.indexOf('updateCapture: async (key, captureId, mutate) => {');
const methodEnd = html.indexOf('\n\n        // Deletes one item', methodStart);
const sizeStart = html.indexOf('      const enc = new TextEncoder();');
const sizeEnd = html.indexOf('      // cyrb53:', sizeStart);
const txStart = html.indexOf('      // Transactional capture lists:');
const txEnd = html.indexOf('      // Writes one doc.', txStart);
const mergeStart = html.indexOf('      const hasId = (e) =>');
const mergeEnd = html.indexOf('      const mergerOf =', mergeStart);
const entriesStart = html.indexOf('      const entriesWrite = async (key, id, value, at) => {');
const entriesEnd = html.indexOf('      // One save to the cloud.', entriesStart);
assert(methodStart >= 0 && methodEnd > methodStart && sizeStart >= 0 && sizeEnd > sizeStart && txStart >= 0 && txEnd > txStart && mergeStart >= 0 && mergeEnd > mergeStart && entriesStart >= 0 && entriesEnd > entriesStart, 'storage method and helpers must be present');
const method = html.slice(methodStart, methodEnd), sizeHelpers = html.slice(sizeStart, sizeEnd), txHelpers = html.slice(txStart, txEnd);
const key = 'dump:captures:2026_12', id = 'dump_captures_2026_12', captureId = 'cap-test';
const SAFE = 900000, PIECE_MAX = 700000, MB = 1024 * 1024;
const clone = value => structuredClone(value);
const FIXED_NOW = 1797678000000;
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
  static now() { return FIXED_NOW; }
}
function env() {
  const docs = new Map(), versions = new Map(), cache = new Map(), calls = [], commits = [], deleted = [];
  const state = { offline: false, queued: false, failCommit: false, afterAttempt: null, attempts: 0, metaWrites: 0, txActive: false };
  const put = (docId, value) => { docs.set(docId, clone(value)); versions.set(docId, (versions.get(docId) || 0) + 1); };
  const context = {
    TextEncoder, Date: FixedDate, Math: Object.assign(Object.create(Math), { random: () => 0.5 }),
    COLL: 'appdata', SAFE, PIECE_MAX, MB, console,
    parseObj: value => { try { const v = JSON.parse(value); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } },
    hashOf: value => require('crypto').createHash('sha256').update(value).digest('hex'),
    ready: async () => {}, sanitiseKey: k => k.replace(/[:/\.#$\[\]]/g, '_'),
    serial: async (_id, fn) => fn(), isOffline: () => state.offline, inQueue: () => state.queued,
    ref: docId => ({ id: docId, get: async options => {
      assert.equal(options.source, 'server');
      assert.equal(state.txActive, false);
      calls.push({ kind: 'verify', id: docId });
      const fields = docs.get(docId);
      return { exists: fields !== undefined, data: () => clone(fields) };
    } }), timed: async promise => promise,
    put: async (docId, fields) => {
      assert.equal(state.txActive, false);
      assert(!docs.has(docId) && fields.splitOf, 'only fresh pieces can be written separately');
      put(docId, fields);
    },
    del: docId => {
      assert.equal(state.txActive, false, 'old pieces may only be removed after commit');
      const owner = docs.get(docId).splitOf;
      assert(!((docs.get(owner)?.split || {}).pieces || []).includes(docId), 'a current piece must never be removed');
      deleted.push(docId); docs.delete(docId); versions.set(docId, (versions.get(docId) || 0) + 1);
    },
    dev: { setItem: (k, value) => cache.set(k, value) },
    metaCache: { set: () => state.metaWrites++ }, metaOf: fields => ({ split: fields.split }),
    seenSet: () => {}, measure: () => {}, measureKey: () => {},
    db: { runTransaction: async callback => {
      state.txActive = true;
      try {
      for (let attempt = 0; attempt < 5; attempt++) {
        state.attempts++;
        const reads = new Map(), writes = [];
        const tx = {
          get: async ({ id: docId }) => {
            assert.equal(writes.length, 0, 'every transaction read must precede every write');
            calls.push({ kind: 'get', id: docId }); reads.set(docId, versions.get(docId) || 0);
            const value = docs.get(docId);
            return { exists: value !== undefined, data: () => clone(value) };
          },
          set: ({ id: docId }, fields) => { calls.push({ kind: 'set', id: docId }); writes.push({ id: docId, fields: clone(fields) }); },
        };
        await callback(tx);
        if (state.afterAttempt) await state.afterAttempt({ attempt, reads, writes });
        if ([...reads].some(([docId, version]) => (versions.get(docId) || 0) !== version)) continue;
        if (state.failCommit) throw new Error('Commit failed on purpose');
        writes.forEach(w => put(w.id, w.fields)); commits.push(writes);
        return;
      }
      throw new Error('Transaction contention');
      } finally { state.txActive = false; }
    } },
  };
  vm.createContext(context);
  vm.runInContext(sizeHelpers + '\nObject.assign(globalThis, { docBytes, utf8, splitUtf8 });', context);
  vm.runInContext(txHelpers + '\n' + html.slice(mergeStart, mergeEnd) + '\n' + html.slice(entriesStart, entriesEnd) + '\nObject.assign(globalThis, { entriesWrite, mergeEntries });', context);
  const updateCapture = vm.runInContext('({' + method + '\n}).updateCapture', context);
  const value = (text = 'Remember this') => ({ month: '2026_12', entries: [{ id: captureId, at: '2026-12-19T01:00:00Z', u: 1, dev: 'Mac Safari test', status: 'device', text }, { id: 'sibling', text: 'Keep this other capture', status: 'sent', u: 1 }] });
  const plain = (v = value(), extra = {}) => put(id, { key, value: JSON.stringify(v), ...extra });
  const split = (v = value('x'.repeat(1000000)), extra = {}, gen = 'original') => {
    const raw = JSON.stringify(v), chunks = context.splitUtf8(raw, PIECE_MAX);
    const ids = Array.from(chunks, (chunk, i) => {
      const pid = id + '__split_' + gen + '_' + i;
      put(pid, { key, splitOf: id, gen, index: i, count: chunks.length, value: chunk });
      return pid;
    });
    put(id, { key, value: null, split: { gen, pieces: ids, count: ids.length, bytes: context.utf8(raw) }, ...extra });
    return ids;
  };
  const read = () => {
    const f = docs.get(id);
    return JSON.parse(f.split ? f.split.pieces.map(p => docs.get(p).value).join('') : f.value);
  };
  const claim = hit => ({ ...hit, delivery: { sig: hit.text, doc: { id: 'brain-part-1', title: 'Brain Dump Dec 2026' }, paras: [hit.text], paste: null, tz: 'UTC', day: null } });
  return { docs, cache, calls, commits, deleted, state, put, context, updateCapture, entriesWrite: context.entriesWrite, value, plain, split, read, claim };
}

const tests = [];
const test = (name, run) => tests.push({ name, run });
test('plain capture claim preserves siblings and updates the device only after commit', async () => {
  const e = env(); e.plain();
  e.state.afterAttempt = () => assert.equal(e.cache.size, 0, 'no premature cache update');
  const r = await e.updateCapture(key, captureId, e.claim);
  assert.equal(r.changed, true); assert.equal(r.where, 'cloud');
  assert.equal(e.read().entries[0].delivery.doc.id, 'brain-part-1');
  assert.deepEqual(e.read().entries[1], e.value().entries[1]);
  assert.equal(JSON.parse(e.cache.get(key)).entries[0].u, FIXED_NOW);
});
test('split capture claim commits a fresh generation before cleaning the previous pieces', async () => {
  const e = env(), old = e.split(e.value('x'.repeat(1000000)), { customMetadata: 'keep' });
  const oldFields = old.map(p => clone(e.docs.get(p)));
  e.state.afterAttempt = () => {
    old.forEach((p, i) => assert.deepEqual(e.docs.get(p), oldFields[i]));
    assert.equal(e.deleted.length, 0);
  };
  const r = await e.updateCapture(key, captureId, e.claim), manifest = e.docs.get(id);
  assert.equal(r.changed, true); assert.equal(manifest.customMetadata, 'keep');
  assert.equal(manifest.value, null); assert.notEqual(manifest.split.gen, 'original');
  assert(manifest.split.pieces.every(p => !old.includes(p)));
  old.forEach(p => assert.equal(e.docs.has(p), false)); assert.deepEqual(e.deleted, old);
  assert.equal(e.commits.length, 1); assert.equal(e.commits[0].length, manifest.split.count + 1);
  assert.equal(e.read().entries[0].delivery.doc.id, 'brain-part-1');
  assert.equal(e.read().entries[1].text, 'Keep this other capture');
  assert.deepEqual(JSON.parse(e.cache.get(key)), e.read());
  e.commits[0].forEach(w => assert(e.context.docBytes(w.id, w.fields) <= SAFE));
});
test('a receipt that pushes a plain list above SAFE uses the existing split format', async () => {
  const e = env(); e.plain(e.value('x'.repeat(880000)));
  assert(e.context.docBytes(id, e.docs.get(id)) < SAFE);
  await e.updateCapture(key, captureId, hit => ({ ...hit, delivery: { doc: { id: 'doc' }, sig: 'revision', paras: ['p'.repeat(30000)] } }));
  const f = e.docs.get(id);
  assert(f.split && f.split.count >= 2); assert.equal(e.read().entries[0].text.length, 880000);
  assert.equal(e.read().entries[0].delivery.paras[0].length, 30000);
});
test('UTF-8 split pieces reassemble emoji and Kannada without broken surrogate pairs', async () => {
  const e = env(), text = '🌈ಅ'.repeat(150000); e.split(e.value(text));
  await e.updateCapture(key, captureId, hit => ({ ...hit, delivery: { sig: 'same text', doc: { id: 'doc' }, paras: ['receipt'] } }));
  e.docs.get(id).split.pieces.forEach(p => {
    const chunk = e.docs.get(p).value;
    assert(e.context.utf8(chunk) <= PIECE_MAX);
    assert(!/[\uD800-\uDBFF]$/.test(chunk)); assert(!/^[\uDC00-\uDFFF]/.test(chunk));
  });
  assert.equal(e.read().entries[0].text, text);
});
test('missing or malformed split pieces abort before mutation and before any write', async () => {
  for (const corrupt of ['missing', 'generation', 'index', 'count', 'bytes']) {
    const e = env(), ids = e.split();
    if (corrupt === 'missing') e.docs.delete(ids[0]);
    else if (corrupt === 'bytes') e.docs.get(id).split.bytes++;
    else e.docs.get(ids[0])[{ generation: 'gen', index: 'index', count: 'count' }[corrupt]] = 'broken';
    let mutated = false;
    await assert.rejects(e.updateCapture(key, captureId, hit => { mutated = true; return e.claim(hit); }), /piece|incomplete/i);
    assert.equal(mutated, false); assert.equal(e.calls.filter(c => c.kind === 'set').length, 0);
    assert.equal(e.cache.size, 0); assert.equal(e.state.metaWrites, 0);
  }
});
test('a failed split commit leaves the old manifest, pieces and device copy unchanged', async () => {
  const e = env(); e.split(); const before = clone([...e.docs]);
  e.cache.set(key, 'old device copy'); e.state.failCommit = true;
  await assert.rejects(e.updateCapture(key, captureId, e.claim), /Commit failed/);
  assert.deepEqual([...e.docs], before); assert.equal(e.cache.get(key), 'old device copy');
  assert.equal(e.state.metaWrites, 0); assert.equal(e.deleted.length, 0);
});
test('a competing claim triggers a retry and returns the winning route without replacing it', async () => {
  const e = env(); e.plain(); let mutations = 0;
  e.state.afterAttempt = ({ attempt }) => {
    if (attempt) return;
    const v = e.read(); v.entries[0] = { ...v.entries[0], dev: 'NW Inbox', madeOn: 'Mac Safari test', delivery: { sig: v.entries[0].text, doc: { id: 'winning-doc' }, paras: [v.entries[0].text] } };
    e.plain(v);
  };
  const r = await e.updateCapture(key, captureId, hit => { mutations++; return hit.delivery ? null : e.claim(hit); });
  assert.equal(mutations, 2); assert.equal(r.changed, false);
  assert.equal(r.capture.delivery.doc.id, 'winning-doc'); assert.equal(e.read().entries[0].delivery.doc.id, 'winning-doc');
  assert.equal(e.cache.size, 0); assert.equal(e.commits[0].length, 0);
});
test('a concurrent split-manifest edit is reread and the new generation includes it', async () => {
  const e = env(); e.split(e.value('x'.repeat(1000000))); let mutatorCalls = 0;
  e.state.afterAttempt = ({ attempt }) => {
    if (attempt) return;
    const v = e.read(); v.entries[1].text = 'edited concurrently'; e.split(v);
  };
  await e.updateCapture(key, captureId, hit => { mutatorCalls++; return e.claim(hit); });
  assert.equal(mutatorCalls, 2); assert.equal(e.read().entries[1].text, 'edited concurrently');
  assert(e.docs.get(id).split.gen.endsWith('_2'));
  assert.equal([...e.docs.keys()].filter(p => p.includes('__split_') && p.includes('_1_')).length, 0, 'first attempt pieces were never committed');
});
test('a split retry cleans only the final successful attempt\'s prior generation', async () => {
  const e = env(), first = e.split(), firstFields = first.map(p => clone(e.docs.get(p))); let winningPieces;
  e.state.afterAttempt = ({ attempt }) => {
    assert.equal(e.deleted.length, 0, 'no cleanup before commit, including an abandoned attempt');
    if (attempt) return;
    const latest = e.read(); latest.entries[1].text = 'another writer changed this';
    winningPieces = e.split(latest, {}, 'concurrent');
  };
  await e.updateCapture(key, captureId, e.claim);
  assert.equal(e.state.attempts, 2); assert.deepEqual(e.deleted, winningPieces);
  first.forEach((p, i) => assert.deepEqual(e.docs.get(p), firstFields[i], 'an abandoned attempt must not schedule cleanup'));
  assert.equal(e.read().entries[1].text, 'another writer changed this');
  assert(e.docs.get(id).split.pieces.every(p => e.docs.has(p)));
});
test('a split claim retry that becomes a no-op never cleans either generation', async () => {
  const e = env(), first = e.split(); let winningPieces;
  e.state.afterAttempt = ({ attempt }) => {
    if (attempt) return;
    const latest = e.read(); latest.entries[0] = e.claim(latest.entries[0]);
    winningPieces = e.split(latest, {}, 'winning-claim');
  };
  const r = await e.updateCapture(key, captureId, hit => hit.delivery ? null : e.claim(hit));
  assert.equal(e.state.attempts, 2); assert.equal(r.changed, false); assert.equal(e.deleted.length, 0);
  first.concat(winningPieces).forEach(p => assert(e.docs.has(p)));
  assert.deepEqual(e.docs.get(id).split.pieces, winningPieces);
  assert.equal(e.cache.size, 0);
});
test('a generated ID collision does not overwrite a preexisting piece', async () => {
  const e = env(); e.plain(e.value('x'.repeat(880000)));
  const gen = FIXED_NOW.toString(36) + (0.5).toString(36).slice(2, 10) + '_1', occupied = id + '__split_' + gen + '_0';
  e.put(occupied, { sentinel: 'keep' }); const before = clone([...e.docs]);
  await assert.rejects(e.updateCapture(key, captureId, e.claim), /fresh piece generation/);
  assert.deepEqual([...e.docs], before); assert.equal(e.cache.size, 0);
});
test('an oversized transaction fails closed without any staged write or device update', async () => {
  const e = env(); e.plain();
  await assert.rejects(e.updateCapture(key, captureId, hit => ({ ...hit, delivery: { paras: ['x'.repeat(9 * MB)] } })), /too large for one delivery transaction/);
  assert.equal(e.calls.filter(c => c.kind === 'set').length, 0); assert.equal(e.cache.size, 0);
  assert.equal(e.read().entries[0].delivery, undefined);
});
test('a split list becoming plain cleans its previous pieces only after commit', async () => {
  const e = env(), pieces = e.split();
  e.state.afterAttempt = () => pieces.forEach(p => assert(e.docs.has(p)));
  await e.updateCapture(key, captureId, hit => ({ ...hit, text: 'shorter', delivery: { doc: { id: 'doc' }, sig: 'shorter', paras: ['shorter'] } }));
  assert.equal(e.docs.get(id).split, undefined); assert.equal(e.read().entries[0].text, 'shorter');
  pieces.forEach(p => assert.equal(e.docs.has(p), false)); assert.deepEqual(e.deleted, pieces);
  assert.deepEqual(JSON.parse(e.cache.get(key)), e.read());
});
test('offline, queued, duplicate and missing captures never make an unsafe claim', async () => {
  for (const mode of ['offline', 'queued', 'duplicate']) {
    const e = env(), v = e.value();
    if (mode === 'duplicate') v.entries.push(clone(v.entries[0]));
    e.plain(v); if (mode !== 'duplicate') e.state[mode] = true;
    await assert.rejects(e.updateCapture(key, captureId, e.claim));
    assert.equal(e.calls.filter(c => c.kind === 'set').length, 0); assert.equal(e.cache.size, 0);
  }
  const e = env(); e.plain();
  assert.equal(await e.updateCapture(key, 'absent', e.claim), null); assert.equal(e.cache.size, 0);
});
test('ordinary stale split saves preserve the cloud delivery, active claim and unrelated entries', async () => {
  const e = env(), original = e.value('x'.repeat(1000000)), stale = clone(original);
  const remote = clone(original);
  remote.entries[0] = { ...remote.entries[0], u: 20, dev: 'NW Inbox', madeOn: 'Mac Safari test', claimedAt: '2026-12-19T01:10:00Z', delivery: { sig: 'earlier snapshot', doc: { id: 'pinned-doc' }, paras: ['earlier snapshot'] } };
  remote.entries[1] = { ...remote.entries[1], text: 'newer sibling', u: 20 };
  e.split(remote);
  stale.entries[0].text = 'edited offline'; stale.entries[0].u = 100;
  // The upload queue contains this ordinary save itself. Only explicit delivery claims should refuse that condition.
  e.state.queued = true;
  await e.entriesWrite(key, id, JSON.stringify(stale), FIXED_NOW);
  const now = e.read();
  assert.equal(now.entries[0].text, 'edited offline'); assert.equal(now.entries[0].dev, 'NW Inbox');
  assert.equal(now.entries[0].madeOn, 'Mac Safari test'); assert.equal(now.entries[0].claimedAt, remote.entries[0].claimedAt);
  assert.deepEqual(now.entries[0].delivery, remote.entries[0].delivery); assert.equal(now.entries[0].status, 'device');
  assert.equal(now.entries[1].text, 'newer sibling'); assert.deepEqual(JSON.parse(e.cache.get(key)), now);
});
test('ordinary split save retries retain a claim and sibling added during the first attempt', async () => {
  const e = env(), stale = e.value('x'.repeat(1000000)), first = e.split(stale); let winningPieces;
  stale.entries[0].text = 'y'.repeat(1000000); stale.entries[0].u = 100;
  e.state.afterAttempt = ({ attempt }) => {
    if (attempt) return;
    const latest = e.read();
    latest.entries[0] = { ...latest.entries[0], u: 20, dev: 'NW Inbox', madeOn: 'Mac Safari test', delivery: { sig: 'first snapshot', doc: { id: 'winning-route' }, paras: ['first snapshot'] } };
    latest.entries.push({ id: 'new-sibling', text: 'arrived during save', u: 200 });
    winningPieces = e.split(latest, {}, 'concurrent-save');
  };
  await e.entriesWrite(key, id, JSON.stringify(stale), FIXED_NOW);
  const now = e.read();
  assert.equal(e.state.attempts, 2); assert.equal(now.entries[0].text, stale.entries[0].text);
  assert.equal(now.entries[0].delivery.doc.id, 'winning-route'); assert.equal(now.entries[0].dev, 'NW Inbox');
  assert.equal(now.entries.find(x => x.id === 'new-sibling').text, 'arrived during save');
  assert(e.docs.get(id).split.gen.endsWith('_2'));
  assert.deepEqual(e.deleted, winningPieces); first.forEach(p => assert(e.docs.has(p)));
});
test('ordinary capture save failures propagate for offline queueing without unsafe fallback or cache success', async () => {
  const e = env(); e.split(); const before = clone([...e.docs]);
  e.cache.set(key, 'pending device text'); e.state.failCommit = true;
  await assert.rejects(e.entriesWrite(key, id, JSON.stringify(e.value('edit')), FIXED_NOW), /Commit failed/);
  assert.deepEqual([...e.docs], before); assert.equal(e.cache.get(key), 'pending device text'); assert.equal(e.state.metaWrites, 0); assert.equal(e.deleted.length, 0);
  const bad = env(); bad.put(id, { key, value: '{broken' });
  await assert.rejects(bad.entriesWrite(key, id, JSON.stringify(bad.value()), FIXED_NOW), /could not be read/);
  assert.equal(bad.calls.filter(c => c.kind === 'set').length, 0); assert.equal(bad.cache.size, 0);
});

test('two offline form edits keep the newer entry and every alternate wording once, in either upload order', async () => {
  for (const kind of ['joy', 'wrong']) for (const reversed of [false, true]) {
    const e = env(), key = 'practice:' + kind + ':2026_12', id = key.replaceAll(':', '_');
    const edit = (v, what, who, u) => ({ ...v, what, who, u, edits: [...(v.edits || []),
      { at: new Date(u).toISOString(), from: { what: v.what, who: v.who } }] });
    const shared = edit({ id: 'mug', what: 'A mug', who: [], bd: 'same-link' }, 'Blue mug', [], 10);
    const older = edit(edit(shared, 'Tall mug', [], 20), 'Tall blue mug', ['Guest'], 30);
    const newer = edit(shared, 'Small blue mug', [], 40);
    const save = v => e.entriesWrite(key, id, JSON.stringify({ entries: [v] }), FIXED_NOW);
    const read = () => JSON.parse(e.docs.get(id).value).entries;
    for (const v of reversed ? [newer, older] : [older, newer]) await save(v);
    const [row] = read();
    assert.equal(read().length, 1);
    assert.deepEqual({ ...row, edits: row.edits.filter(x => !x.conflict) }, newer);
    assert.deepEqual(row.edits.filter(x => x.conflict).map(x => x.to), [
      { what: 'Tall mug', who: [] }, { what: 'Tall blue mug', who: ['Guest'] }
    ]);
    // A later correction from a device still missing the other history must keep it through retries.
    const correction = edit(newer, 'Medium blue mug', [], 50);
    await save(correction); await save(older); await save(correction);
    assert.equal(read()[0].what, correction.what);
    assert.deepEqual(read()[0].edits.filter(x => x.conflict), row.edits.filter(x => x.conflict));
    assert.deepEqual(read()[0].edits.filter(x => !x.conflict), correction.edits);
    await save({ id: 'mug', deleted: true, u: 60 }); await save(older);
    assert.deepEqual(read(), [{ id: 'mug', deleted: true, u: 60 }]);
  }
});
test('a split joy month keeps both edits at the same instant, the local winner and cloud-only entries', async () => {
  const e = env(), key = 'practice:joy:2026_12', id = 'practice_joy_2026_12';
  const row = what => ({ id: 'bird', what, u: FIXED_NOW, edits: [{ at: new Date(FIXED_NOW).toISOString(), from: { what: 'A bird' } }] });
  const sibling = { id: 'sibling', what: 'x'.repeat(910000) };
  await e.entriesWrite(key, id, JSON.stringify({ entries: [row('A robin'), sibling] }), FIXED_NOW);
  assert(e.docs.get(id).split);
  await e.entriesWrite(key, id, JSON.stringify({ entries: [row('A sparrow')] }), FIXED_NOW + 1);
  const saved = e.docs.get(id).split.pieces.map(p => e.docs.get(p).value).join('');
  const [entry, kept] = JSON.parse(saved).entries;
  assert.equal(entry.what, 'A sparrow');
  assert.deepEqual(entry.edits.filter(x => x.conflict).map(x => x.to), [{ what: 'A robin' }]);
  assert.deepEqual(kept, sibling);
  assert.equal(e.cache.get(key), saved);
});

test('an oversized form month stages fresh pieces and publishes only over the version it merged', async () => {
  const e = env(), key = 'practice:joy:2026_12', id = 'practice_joy_2026_12';
  const text = JSON.stringify({ entries: [{ id: 'large', what: 'x'.repeat(8 * MB) }] });
  const save = (n, value = text) => e.entriesWrite(key, id, value, FIXED_NOW + n);
  const read = () => e.docs.get(id).split.pieces.map(p => e.docs.get(p).value).join('');
  const first = await save(0);
  assert.equal(read(), text);
  assert.equal(e.cache.get(key), text);
  assert.equal(e.commits.at(-1).length, 1, 'only the manifest changed in the final transaction');
  const sibling = JSON.stringify({ entries: [{ id: 'small', what: 'A different one' }] });
  e.state.afterAttempt = ({ writes }) => {
    if (!writes.length) return;
    e.state.afterAttempt = null;
    e.put(id, { ...first, metadata: 'concurrent' });
  };
  await assert.rejects(save(1, sibling), /changed during upload/);
  assert.equal(read(), text);
  assert.equal(e.docs.size, first.split.count + 1, 'only the previous generation remains after contention');
  await save(2, sibling);
  assert.equal(e.docs.get(id).metadata, 'concurrent');
  assert.deepEqual(JSON.parse(read()).entries.map(x => x.id), ['large', 'small']);
  assert.equal(e.docs.size, e.docs.get(id).split.count + 1);
  const run = e.context.db.runTransaction;
  e.context.db.runTransaction = async callback => {
    await run(callback);
    if (e.commits.at(-1).length) throw new Error('Lost the reply after publishing');
  };
  await assert.rejects(save(3, JSON.stringify({ entries: [{ id: 'late', what: 'Another one' }] })), /Lost the reply/);
  assert.deepEqual(JSON.parse(read()).entries.map(x => x.id), ['large', 'small', 'late']);
  const day = env();
  await assert.rejects(day.entriesWrite('practice:log:2026_12_19', 'practice_log_2026_12_19', text, FIXED_NOW), /too large for one delivery/);
  assert.equal(day.docs.size, 0);
});

if (require.main !== module) module.exports = { env };
else (async () => {
  let passed = 0, failed = 0;
  for (const t of tests) {
    try { await t.run(); passed++; console.log('  ✓ ' + t.name); }
    catch (e) { failed++; console.log('  ✗ ' + t.name + '\n    ' + e.stack); }
  }
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exitCode = failed ? 1 : 0;
})();
