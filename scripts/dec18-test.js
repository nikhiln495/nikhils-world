// Dec 18, 2026 build (his ask: "why's it taking so much longer for things to go through to the brain dump from nw?" and "can we make
// it such that a new doc is automatically created for me?"): each capture waiting on this device carries what it would write (`send`),
// so the NW Inbox can add it after 5 minutes; a capture's lines already in the doc are not written twice; the app writes to the newest
// part of the month's Brain Dump ("Brain Dump Nov 2026 part 2").
// Run: NODE_PATH=$(npm root -g) node scripts/dec18-test.js [name prefix]
// The fake Firestore from p1-check.js runs the real window.storage; every Google request is answered by google-fake.js.
// Fixtures are invented entries only. The live Firestore, Drive and Docs are never touched.
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value, updatedAt: new Date(1000) }]));
const cloud = (page, id) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value) : null; }, id);
const seedCaps = (caps) => asDocs({ ...F.base(), 'dump:captures:2026_11': JSON.stringify({ month: '2026_11', entries: caps }) });
async function finish(ctx, label) {
  ok(ctx.errors.length === 0, `${label}: no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}
const NOW = '2026-11-30T10:00:00';
const TODAY = 'Monday, Nov 30, 2026';
const sigOf = (c) => JSON.stringify([String(c.text || ''), c.tag || '', c.happenedAt || c.at || '', c.words || '', !!c.cascade, c.taskSplit === 'one' && String(c.tag || '').split(/\s+/).some(t => t === 'task:' || t === 'worry:')]);

const checks = {
  async '1 send'() {
    console.log('\n[1. A capture saved on this device carries what it would write, for the NW Inbox; a confidential: one does not]');
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]) });
    const { page } = ctx;
    await wait(page, 2500);
    const id = await page.evaluate(async () => { const c = window.nwBrainDump.add('TEST call the library about the hold', 'task:'); await c.saved; return c.id; });
    await wait(page, 600);
    let c = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === id);
    const shape = await page.evaluate((x) => window.nwBrainDump.shape(x.text, x.tag, new Date(x.happenedAt || x.at), x.words, x.cascade, false), c);
    ok(c && c.send && c.send.sig === sigOf(c) && JSON.stringify(c.send.paras) === JSON.stringify(shape.paras) && c.send.paste === null && c.send.tz === 'America/Anchorage',
      'send holds the exact paragraphs the app would write, the sig and this device\'s time zone → ' + JSON.stringify(c && c.send));
    ok(c.status === 'device' && c.text === 'TEST call the library about the hold' && c.tag === 'task:', 'the capture itself is as before');
    const long = Array.from({ length: 14 }, (_, i) => 'TEST pasted line ' + (i + 1)).join('\n');
    const id2 = await page.evaluate(async (t) => { const c = window.nwBrainDump.add(t, ''); await c.saved; return c.id; }, long);
    await wait(page, 600);
    c = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === id2);
    ok(c.send && c.send.paras.length === 1 && /^paste: 14 lines/.test(c.send.paras[0]) && c.send.paste.length === 15 && c.send.paste[14] === 'TEST pasted line 14', 'a paste: the pointer line and the full text for the Pastes doc');
    const worry = await page.evaluate(async text => {
      const c = window.nwBrainDump.add(text, 'worry: life:', { taskSplit: 'one' });
      await c.saved;
      return c.id;
    }, long);
    c = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === worry);
    ok(c.send.sig === sigOf(c) && JSON.parse(c.send.sig)[5] === true && c.send.paste === null && c.send.paras.length === 1 &&
      c.send.paras[0].startsWith('worry: life: ' + long.replace(/\n/g, '\u000b')), 'a long grouped worry keeps its soft breaks and grouping in the waiting payload');
    const id3 = await page.evaluate(async () => { const c = window.nwBrainDump.add('TEST a private line', 'confidential:'); await c.saved; return c.id; });
    await wait(page, 600);
    ok(!JSON.stringify(await cloud(page, 'dump_captures_2026_11')).includes(id3) && !JSON.stringify(await cloud(page, 'dump_captures_2026_11')).includes('TEST a private line'), 'a confidential: capture never reaches the database, send or not');
    await finish(ctx, '1');
  },

  async '2 once'() {
    console.log('\n[2. The NW Inbox wrote the line a moment before this device sends: not written twice, marked sent]');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: TODAY, style: 'HEADING_1' }, { text: 'TEST a line he typed' }] } });
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    // Save and send once (add() itself does not send; the Dump screen calls sendWaiting after it, as here).
    const c = await page.evaluate(async () => { const c = window.nwBrainDump.add('TEST return the blender', 'task:'); await c.saved; await window.nwBrainDump.sendWaiting(); return { id: c.id }; });
    await wait(page, 500);
    const before = fake.doc.paras.map(p => p.text);
    const line = before.find(t => /TEST return the blender/.test(t));
    ok(!!line, 'the device sent it as usual → ' + JSON.stringify(before));
    // Mark it waiting again, as if the "sent" mark had not reached this device, and send again.
    await page.evaluate(async (id) => {
      const r = await window.storage.get('dump:captures:2026_11'); const v = JSON.parse(r.value);
      v.entries.forEach(e => { if (e.id === id) { e.status = 'device'; delete e.sentAt; delete e.sentParas; delete e.sentDoc; e.u = Date.now() + 5; } });
      await window.storage.set('dump:captures:2026_11', JSON.stringify(v));
      await window.nwBrainDump.ready(true);
      return window.nwBrainDump.sendWaiting();
    }, c.id);
    await wait(page, 1500);
    const after = fake.doc.paras.map(p => p.text);
    ok(after.filter(t => t === line).length === 1, 'the same line is not added again → ' + JSON.stringify(after));
    const cap = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === c.id);
    ok(cap.status === 'sent' && !cap.send, 'marked sent, its send removed → ' + JSON.stringify(cap));
    await finish(ctx, '2');
  },

  async '3 parts'() {
    console.log('\n[3. The app writes to the newest part of the month\'s Brain Dump]');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: 'Sunday, Nov 29, 2026', style: 'HEADING_1' }, { text: 'TEST old line' }] },
      extraDocs: [{ id: 'FAKE_PART2', title: 'Brain Dump Nov 2026 part 2', paras: [{ text: TODAY, style: 'HEADING_1' }], modifiedTime: '2026-11-01T10:00:00Z' },
        { id: 'FAKE_PASTES', title: 'Brain Dump Pastes Nov 2026', paras: [{ text: '' }], modifiedTime: '2026-11-30T09:00:00Z' }] });
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    await page.evaluate(async () => { const c = window.nwBrainDump.add('TEST water the plants', 'task:'); await c.saved; return window.nwBrainDump.sendWaiting(); });
    await wait(page, 2500);
    const p2 = fake.extra.get('FAKE_PART2').paras.map(p => p.text);
    ok(p2[0] === TODAY && /^task: TEST water the plants \(from Nikhil's World/.test(p2[1]), 'the line is in part 2 (even though part 1 changed more recently) → ' + JSON.stringify(p2));
    ok(!fake.doc.paras.some(p => /water the plants/.test(p.text)) && fake.extra.get('FAKE_PASTES').paras.every(p => !/water/.test(p.text)), 'part 1 and the Pastes doc are untouched');
    await finish(ctx, '3');
  },

  async '4 words'() {
    console.log('\n[4. A capture waiting for another device says the NW Inbox adds it after 5 minutes]');
    const other = { id: 'd_other1', at: '2026-11-30T17:40:00.000Z', happenedAt: '2026-11-30T17:40:00.000Z', u: 1, text: 'TEST saved on the other phone', tag: 'note:', status: 'device', dev: 'Other Phone abcd' };
    other.send = { sig: sigOf(other), paras: ["note: TEST saved on the other phone (from Nikhil's World, 8:40 AM)"], paste: null, tz: 'America/Anchorage' };
    const old = { id: 'd_other2', at: '2026-11-30T17:41:00.000Z', happenedAt: '2026-11-30T17:41:00.000Z', u: 1, text: 'TEST saved before the update', tag: 'note:', status: 'device', dev: 'Other Phone abcd' };
    const claimed = { id: 'd_other3', at: '2026-11-30T17:42:00.000Z', happenedAt: '2026-11-30T17:42:00.000Z', u: 1, text: 'TEST taken by the inbox', tag: 'note:', status: 'device', dev: 'NW Inbox', madeOn: 'Other Phone abcd' };
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([other, old, claimed]) });
    const { page } = ctx;
    await wait(page, 2500);
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 1200);
    const body = await page.locator('body').innerText();
    const line = (t) => (body.split('\n').find(x => x.includes(t)) || '');
    ok(/waiting for your Other \(Phone\) to add it to the Brain Dump doc \(next time it opens this app with Google connected\); if it has not after 5 minutes, the NW Inbox adds it/.test(line('TEST saved on the other phone')),
      'one with a send: the old words, then that the NW Inbox adds it → ' + line('TEST saved on the other phone'));
    ok(/next time it opens this app with Google connected\)/.test(line('TEST saved before the update')) && !/NW Inbox/.test(line('TEST saved before the update')), 'one saved before this change: the old words only → ' + line('TEST saved before the update'));
    ok(/the NW Inbox is adding it/.test(line('TEST taken by the inbox')), 'one the NW Inbox has taken says so → ' + line('TEST taken by the inbox'));
    const cap = (await cloud(page, 'dump_captures_2026_11')).entries.find(x => x.id === 'd_other1');
    ok(cap.dev === 'Other Phone abcd' && cap.send && cap.send.sig === other.send.sig, "this device leaves another device's capture (and its send) alone");
    await finish(ctx, '4');
  },

  async '5 dated captures'() {
    console.log('\n[5. Equal words and clock times on different days remain separate; Mark DONE changes only its capture]');
    const fake = G.makeGoogle({ doc: { title: 'Brain Dump Nov 2026', paras: [{ text: 'Sunday, Nov 29, 2026', style: 'HEADING_1' }, { text: 'TEST original words stay' }] } });
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]), token: true, google: fake.handler });
    const { page } = ctx;
    await wait(page, 2500);
    const ids = await page.evaluate(async () => {
      const first = window.nwBrainDump.add('TEST daily plant watering', 'task:', { happenedAt: '2026-11-29T19:00:00.000Z', day: '2026-11-29' });
      await first.saved; await window.nwBrainDump.sendWaiting();
      const second = window.nwBrainDump.add('TEST daily plant watering', 'task:', { happenedAt: '2026-11-30T19:00:00.000Z', day: '2026-11-30' });
      await second.saved; await window.nwBrainDump.sendWaiting();
      return [first.id, second.id];
    });
    ok(fake.doc.paras.filter(p => /TEST daily plant watering/.test(p.text)).length === 2, 'both days have their own paragraph, even with identical words and time');
    ok(ids.every(id => fake.doc.namedRanges['nw-app:' + id]), 'each paragraph has its own stable capture marker');
    await page.locator('[data-nw-quick="dump"]').click();
    await wait(page, 800);
    const row = page.locator('[data-nw-capture]').filter({ hasText: 'TEST daily plant watering' }).filter({ hasText: 'Nov 30' });
    await row.getByRole('button', { name: 'Mark DONE', exact: true }).click();
    await wait(page, 1600);
    const c = (await cloud(page, 'dump_captures_2026_11')).entries.find(e => e.id === ids[1]);
    ok(c.docEdit && c.docEdit.status === 'sent', 'the chosen dated capture is editable despite matching text on another day');
    const tasks = fake.doc.paras.filter(p => /TEST daily plant watering/.test(p.text));
    ok(tasks.length === 2 && tasks.filter(p => / - DONE$/.test(p.text)).length === 1, 'only one of the two captures was changed');
    const marked = id => { const r = fake.doc.namedRanges['nw-app:' + id].namedRanges[0].ranges[0]; return fake.doc.paras.map(p => p.text + '\n').join('').slice(r.startIndex - 1, r.endIndex - 1); };
    ok(!/ - DONE$/.test(marked(ids[0])) && / - DONE$/.test(marked(ids[1])), 'the Nov 30 marker is DONE; the Nov 29 marker still holds the unchanged text');
    ok(c.delivery && c.delivery.done && JSON.stringify(c.delivery.paras) === JSON.stringify(c.sentParas), 'the successful edit updates its delivery baseline too');
    await finish(ctx, '5');
  },

  async '6 stale capture save'() {
    console.log('\n[6. A newer stale-device content save preserves the cloud delivery destination and active Inbox claim]');
    const ctx = await openPage({ now: NOW, fakeFirestore: seedCaps([]) });
    const { page } = ctx;
    await wait(page, 2500);
    const result = await page.evaluate(async () => {
      const c = window.nwBrainDump.add('TEST stale-device original', 'task:'); await c.saved;
      const key = 'dump:captures:2026_11', docId = 'dump_captures_2026_11';
      const old = JSON.parse((await window.storage.get(key)).value);
      const remote = window.__fakeDocs.get(docId), value = JSON.parse(remote.value), hit = value.entries.find(e => e.id === c.id);
      hit.madeOn = hit.dev; hit.dev = 'NW Inbox'; hit.claimedAt = new Date().toISOString();
      hit.delivery = { sig: hit.send.sig, doc: { id: 'TEST_PINNED_DOC', title: 'Brain Dump Nov 2026' }, paras: hit.send.paras.slice(), paste: null, tz: 'America/Anchorage' };
      window.__fakeDocs.set(docId, { ...remote, value: JSON.stringify(value) });
      const local = old.entries.find(e => e.id === c.id); local.text = 'TEST newer offline words'; local.u = Date.now() + 100;
      await window.storage.set(key, JSON.stringify(old));
      return JSON.parse(window.__fakeDocs.get(docId).value).entries.find(e => e.id === c.id);
    });
    ok(result.text === 'TEST newer offline words', 'the newer user words survive');
    ok(result.delivery && result.delivery.doc.id === 'TEST_PINNED_DOC', 'the durable destination cannot be erased by the stale snapshot');
    ok(result.dev === 'NW Inbox' && !!result.madeOn && !!result.claimedAt && result.status === 'device', 'the active Inbox claim stays in force');
    await finish(ctx, '6');
  },
};

async function main() {
  const only = process.argv[2];
  for (const [name, run] of Object.entries(checks)) {
    if (only && only !== 'all' && !name.startsWith(only)) continue;
    try { await run(); } catch (e) { failures++; console.log('  ✗', name, 'threw:', e.message.split('\n')[0]); }
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}
if (require.main === module) main();
module.exports = { checks };
