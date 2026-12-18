// Checks for tools/inbox/BdSend.gs (Dec 2, 2026; his Dec 1 feedback "voice transcription inbox to brain dump pipeline waits for me
// to send queued items"): the NW Inbox writes its own Brain Dump lines (voice memo joys, predictions, outcomes and Went wrong, and the
// Consolidator's) into the Brain Dump itself, and marks them sent, so they show in the app for editing without waiting for a device.
// Also tools/inbox/Delete.gs (his Nov 30 feedback: delete by instruction from anything with access to Firebase).
// It uses the sandbox and fakes from scripts/inbox-test.js (Docs, Drive, Firestore). Every Google service is mocked.
// Fixtures are invented entries only. Run: NODE_PATH=$(npm root -g) node scripts/bd-send-test.js [all]
const { sortEnv } = require('./inbox-test.js');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };

const NOW = '2026-11-29T22:30:00Z'; // Sun Nov 29, 1:30 PM in Anchorage
const cap = (o) => Object.assign({ id: 'd_vtest1', at: '2026-11-27T00:45:00.000Z', u: 1, text: 'TEST garlic bread with Corky · with Corky', tag: 'joy:', status: 'device', day: '2026-11-26' }, o);
const env0 = (caps, opts = {}) => {
  const env = sortEnv({ now: NOW, props: opts.props });
  env.fsPut('dump_captures_2026_11', { month: '2026_11', entries: caps });
  // The month's Brain Dump: today's heading at the top, then Nov 26's day with a line he typed.
  env.bd.children = [
    { text: 'Sunday, Nov 29, 2026', heading: 'HEADING1', attrs: {}, doc: env.bd },
    { text: 'TEST a line typed today', heading: 'NORMAL', attrs: {}, doc: env.bd },
    { text: 'Thursday, Nov 26, 2026', heading: 'HEADING1', attrs: {}, doc: env.bd },
    { text: 'TEST a line typed on Thursday', heading: 'NORMAL', attrs: {}, doc: env.bd },
  ];
  return env;
};
const caps = (env) => env.fsVal('dump_captures_2026_11').entries;
const send = (env) => env.run('(function () { return JSON.stringify(nwiBdSendRun_()); })');

function partSend() {
  console.log('\n[39. The NW Inbox writes its own Brain Dump lines, under the memo\'s day, and marks them sent]');
  {
    const env = env0([cap(), cap({ id: 'd_vtest2', text: 'TEST the bus will be late', tag: 'predict:', at: '2026-11-29T18:05:00.000Z', day: '2026-11-29' }),
      cap({ id: 'd_app1', text: 'TEST typed in the app', tag: 'note:', dev: 'iPhone Safari k3f9' }),
      cap({ id: 'd_sent1', text: 'TEST already sent', status: 'sent', dev: 'Mac Safari lxws' })]);
    const r = JSON.parse(send(env));
    const bd = env.bdTexts();
    ok(r.sent === 2, 'two waiting NW Inbox lines sent → ' + JSON.stringify(r));
    ok(bd[4] === "joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)" && bd[3] === 'Thursday, Nov 26, 2026', "the joy goes right under its own day's heading, in the app's exact shape and stamp (the memo's time) → " + JSON.stringify(bd));
    ok(bd[1] === "predict: TEST the bus will be late (from Nikhil's World, 9:05 AM)" && bd[0] === 'Sunday, Nov 29, 2026', "the prediction goes under today's heading");
    ok(!bd.some(x => /TEST typed in the app|TEST already sent/.test(x)), 'a capture made in the app (it has a device) and one already sent are left alone');
    const c = caps(env).find(x => x.id === 'd_vtest1');
    ok(c.status === 'sent' && c.dev === 'NW Inbox' && typeof c.sentAt === 'string' && JSON.stringify(c.sentParas) === JSON.stringify(["joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)"]) && c.sentDoc && c.sentDoc.id === env.bd.id && c.u > 1,
      'the capture is marked sent, with what was written and where (so an edit in the app can find it), and a newer u → ' + JSON.stringify(c));
    ok(caps(env).find(x => x.id === 'd_app1').status === 'device', "the app's own capture still waits for its device");
    ok(env.bd.named.some(n => n.name === 'nw-cap:d_vtest1'), 'the line carries a hidden marker, so it is never written twice');
    // Again: nothing twice.
    const before = JSON.stringify(env.bdTexts());
    const r2 = JSON.parse(send(env));
    ok(r2.sent === 0 && JSON.stringify(env.bdTexts()) === before, 'running again adds nothing');
  }
  {
    console.log('\n[39b. A run that stopped after the Doc was saved, before Firestore: the marker keeps it from being written twice]');
    const env = env0([cap()]);
    send(env);
    // Put the capture back to waiting, as if the "sent" write had been lost.
    const v = env.fsVal('dump_captures_2026_11'); v.entries[0].status = 'device'; delete v.entries[0].dev; env.fsPut('dump_captures_2026_11', v);
    const n = env.bdTexts().filter(x => /garlic bread/.test(x)).length;
    send(env);
    ok(env.bdTexts().filter(x => /garlic bread/.test(x)).length === n && caps(env)[0].status === 'sent', 'the line is not added again, and the capture is marked sent');
  }
  {
    console.log('\n[39c. The same line already in the Brain Dump (a device sent it at the same moment): not written again]');
    const env = env0([cap()]);
    env.bd.children.splice(3, 0, { text: "joy: TEST garlic bread with Corky · with Corky (from Nikhil's World, 3:45 PM)", heading: 'NORMAL', attrs: {}, doc: env.bd });
    send(env);
    ok(env.bdTexts().filter(x => /garlic bread/.test(x)).length === 1 && caps(env)[0].status === 'sent', 'exactly one line, marked sent');
  }
  {
    console.log('\n[39d. What it leaves for the app]');
    const long = Array.from({ length: 13 }, (_, i) => 'TEST line ' + (i + 1)).join('\n');
    const env = env0([cap({ id: 'd_vlong', text: long, tag: '' }), cap({ id: 'd_vtwo', text: 'TEST one\nTEST two', tag: 'note:' }), cap({ id: 'd_vdel', deleted: true })]);
    const r = JSON.parse(send(env));
    ok(r.sent === 0 && r.left === 2 && caps(env).filter(c => c.status === 'device' && !c.dev).length === 3, 'a paste and a capture of more than one line are left for the app (it writes the Pastes doc and soft line breaks); a deleted capture is skipped → ' + JSON.stringify(r));
  }
  {
    console.log('\n[39e. No Brain Dump doc for this month (making docs switched off): nothing is claimed, the app (which falls back to the newest doc) still sends it]');
    const env = env0([cap()], { props: { BD_NEW_DOCS: 'false' } });
    env.bd.name = 'Brain Dump November 2026'; env.drive.files[env.bd.id].name = 'Brain Dump November 2026';
    const r = JSON.parse(send(env));
    ok(r.sent === 0 && caps(env)[0].status === 'device' && !caps(env)[0].dev, 'left waiting and unclaimed');
    ok(env.logRows().some(row => /no doc named "Brain Dump Nov 2026"/.test(row[5])), 'the log says why, with the exact name it looks for');
  }
  {
    console.log('\n[39f. The Doc write fails: the claim is given back, so the app or the next run can send it]');
    const env = env0([cap()]);
    const orig = env.ctx.DocumentApp.openById;
    env.ctx.DocumentApp.openById = (id) => { const d = orig(id), b = d.getBody(); return Object.assign({}, d, { getBody: () => Object.assign({}, b, { insertParagraph: () => { throw new Error('Docs is busy'); } }) }); };
    const r = JSON.parse(send(env));
    env.ctx.DocumentApp.openById = orig;
    ok(r.sent === 0 && caps(env)[0].status === 'device' && !caps(env)[0].dev, 'still waiting, no device named → ' + JSON.stringify(caps(env)[0]));
  }
  {
    console.log('\n[39f2. The "sent" write was lost after the line was written: the NW Inbox finishes its own claim next run]');
    const env = env0([cap({ dev: 'NW Inbox', claimedAt: '2026-11-29T22:00:00.000Z' })]);
    send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().filter(x => /garlic bread/.test(x)).length === 1, 'a capture it claimed before is sent once');
  }
  {
    console.log('\n[39g. It runs on its own: in every voice run, and with BD_SEND_ENABLED=false it does nothing]');
    const env = env0([cap()]);
    env.twoRuns();
    ok(caps(env)[0].status === 'sent', 'a voice run sends it (every 15 minutes, no device needed)');
    const off = env0([cap()], { props: { BD_SEND_ENABLED: 'false' } });
    off.twoRuns();
    ok(caps(off)[0].status === 'device', 'switched off: left for the app, as before');
  }
}

// ── A fake Google Docs API (REST), on the same docs the DocumentApp fake holds (Dec 18, 2026) ──
// GET documents/<id> gives revisionId, namedRanges and body.content with start/end indices, styles and heading ids; POST :batchUpdate
// applies insertText, updateParagraphStyle, updateTextStyle (links) and createNamedRange, and refuses an old requiredRevisionId.
const DOCS_RE = /^https:\/\/docs\.googleapis\.com\/v1\/documents\/([^?:]+)(:batchUpdate)?(\?.*)?$/;
const toRest = { NORMAL: 'NORMAL_TEXT', HEADING1: 'HEADING_1', HEADING2: 'HEADING_2', HEADING3: 'HEADING_3' };
const fromRest = { NORMAL_TEXT: 'NORMAL', HEADING_1: 'HEADING1', HEADING_2: 'HEADING2', HEADING_3: 'HEADING3' };
function withDocsApi(env) {
  let hid = 1;
  env.docsCalls = [];
  const layout = (d) => { let at = 1; return d.children.map(r => { const start = at; at += r.text.length + 1; return { r, start, end: at }; }); };
  const rest = (d) => {
    d.rev = d.rev || 1;
    const named = {};
    (d.named || []).filter(n => d.children.includes(n.r)).forEach(n => { const L = layout(d).find(x => x.r === n.r); (named[n.name] = named[n.name] || { name: n.name, namedRanges: [] }).namedRanges.push({ name: n.name, ranges: [{ startIndex: L.start, endIndex: L.end - 1 }] }); });
    return { documentId: d.id, title: d.name, revisionId: 'rev' + d.rev, namedRanges: named, body: { content: [{ startIndex: 0, endIndex: 1, sectionBreak: {} }].concat(layout(d).map(({ r, start, end }) => {
      if (/^HEADING/.test(r.heading)) r.hid = r.hid || 'h.t' + (hid++);
      return { startIndex: start, endIndex: end, paragraph: { paragraphStyle: Object.assign({ namedStyleType: toRest[r.heading] || 'NORMAL_TEXT' }, r.hid ? { headingId: r.hid } : {}), elements: [{ textRun: { content: r.text + '\n' } }] } };
    })) } };
  };
  const apply = (d, q) => {
    if (q.insertText) {
      const i = q.insertText.location.index, L = layout(d), hit = L.find(x => i >= x.start && i < x.end) || L[L.length - 1];
      const off = Math.min(i - hit.start, hit.r.text.length), whole = hit.r.text.slice(0, off) + q.insertText.text + hit.r.text.slice(off);
      const pieces = whole.split('\n'), k = d.children.indexOf(hit.r);
      const made = pieces.slice(0, -1).map(t => ({ text: t, heading: hit.r.heading, attrs: {}, doc: d }));
      hit.r.text = pieces[pieces.length - 1];
      d.children.splice(k, 0, ...made);
    } else if (q.updateParagraphStyle) {
      const { startIndex: a, endIndex: b } = q.updateParagraphStyle.range;
      layout(d).forEach(x => { if (x.start < b && x.end > a) { x.r.heading = fromRest[q.updateParagraphStyle.paragraphStyle.namedStyleType]; if (!/^HEADING/.test(x.r.heading)) delete x.r.hid; } });
    } else if (q.updateTextStyle) {
      const { startIndex: a } = q.updateTextStyle.range, x = layout(d).find(y => a >= y.start && a < y.end);
      x.r.link = q.updateTextStyle.textStyle.link.url;
    } else if (q.createNamedRange) {
      const a = q.createNamedRange.range.startIndex, x = layout(d).find(y => a >= y.start && a < y.end);
      d.named = d.named || []; d.named.push({ name: q.createNamedRange.name, r: x.r });
    } else throw new Error('fake Docs API: request not handled ' + JSON.stringify(q));
  };
  const base = env.route;
  env.route = (c) => {
    const m = DOCS_RE.exec(c.url);
    if (!m) return base(c);
    const d = env.docs[decodeURIComponent(m[1])];
    env.docsCalls.push(Object.assign({ id: m[1], write: !!m[2] }, c));
    if (!d) return { code: 404, body: { error: { message: 'no doc' } } };
    if (!m[2]) return { code: 200, body: rest(d) };
    if (env.docsFail) { const f = env.docsFail(d, c); if (f) return f; }
    if (env.beforeWrite) { const f = env.beforeWrite; env.beforeWrite = null; f(d); }
    d.rev = d.rev || 1;
    if (c.body.writeControl && c.body.writeControl.requiredRevisionId !== 'rev' + d.rev) return { code: 400, body: { error: { code: 400, message: 'The required revision ID does not match the latest revision.', status: 'FAILED_PRECONDITION' } } };
    c.body.requests.forEach(q => apply(d, q));
    d.rev++;
    return { code: 200, body: { documentId: d.id, writeControl: { requiredRevisionId: 'rev' + d.rev } } };
  };
  return env;
}

// What index.html's nwCapSendSig gives (the same string as BdSend.gs's nwiBdsSig_).
const sigOf = (c) => JSON.stringify([String(c.text || ''), c.tag || '', c.happenedAt || c.at || '', c.words || '', !!c.cascade, c.taskSplit === 'one' && String(c.tag || '').split(/\s+/).includes('task:')]);
const APP_AT = '2026-11-29T22:10:00.000Z'; // Sun Nov 29, 1:10 PM in Anchorage: 20 minutes before NOW
const appCap = (o = {}) => {
  const c = Object.assign({ id: 'd_app9', at: APP_AT, happenedAt: APP_AT, u: Date.parse(APP_AT), text: 'TEST saved on the phone', tag: 'note:', status: 'device', dev: 'iPhone Safari k3f9' }, o);
  if (!('send' in o)) c.send = { sig: sigOf(c), paras: [`${c.tag ? c.tag + ' ' : ''}${c.text} (from Nikhil's World, 1:10 PM)`], paste: null, tz: 'America/Anchorage' };
  else if (o.send === null) delete c.send;
  return c;
};
const appEnv = (list, opts) => withDocsApi(env0(list, opts));
const LINE = "note: TEST saved on the phone (from Nikhil's World, 1:10 PM)";

function partApp() {
  console.log('\n[40. Entries saved in the app on any device: the NW Inbox adds them after 5 minutes, once]');
  {
    const env = appEnv([appCap(), appCap({ id: 'd_app_new', text: 'TEST just saved', at: '2026-11-29T22:28:00.000Z', happenedAt: '2026-11-29T22:28:00.000Z', u: Date.parse('2026-11-29T22:28:00.000Z') })]);
    const r = JSON.parse(send(env));
    const bd = env.bdTexts();
    ok(r.app === 1 && bd[0] === 'Sunday, Nov 29, 2026' && bd[1] === LINE, "the entry saved 20 minutes ago goes under today's heading at the top, in the app's exact words → " + JSON.stringify(bd));
    ok(!bd.some(x => /TEST just saved/.test(x)), 'the one saved 2 minutes ago still waits for its own device');
    const c = caps(env).find(x => x.id === 'd_app9');
    ok(c.status === 'sent' && c.dev === 'NW Inbox' && c.madeOn === 'iPhone Safari k3f9' && c.sentBy === 'NW Inbox' && JSON.stringify(c.sentParas) === JSON.stringify([LINE]) && c.sentDoc.id === env.bd.id && !('send' in c) && c.u > Date.parse(APP_AT),
      'marked sent, with the device that saved it kept in madeOn, what was written and where, and its send removed → ' + JSON.stringify(c));
    ok(c.text === 'TEST saved on the phone' && c.tag === 'note:' && c.at === APP_AT, 'its words, tag and time are untouched');
    ok(env.bd.named.some(n => n.name === 'nw-app:d_app9'), 'the line carries a hidden marker');
    ok(caps(env).find(x => x.id === 'd_app_new').dev === 'iPhone Safari k3f9', 'the newer one is not claimed');
    const before = JSON.stringify(env.bdTexts());
    send(env);
    ok(JSON.stringify(env.bdTexts()) === before, 'running again adds nothing');
  }
  {
    console.log('\n[40b. Its device wrote the line a moment before: not written twice]');
    const env = appEnv([appCap()]);
    env.bd.children.splice(1, 0, { text: LINE, heading: 'NORMAL', attrs: {}, doc: env.bd });
    send(env);
    ok(env.bdTexts().filter(x => x === LINE).length === 1 && caps(env)[0].status === 'sent', 'one line, marked sent');
  }
  {
    console.log('\n[40c. Its device writes the line between the read and the write: the write is refused, read again, and not added]');
    const env = appEnv([appCap()]);
    env.beforeWrite = (d) => { d.children.splice(1, 0, { text: LINE, heading: 'NORMAL', attrs: {}, doc: d }); d.rev = (d.rev || 1) + 1; };
    send(env);
    ok(env.bdTexts().filter(x => x === LINE).length === 1 && caps(env)[0].status === 'sent', 'one line, marked sent → ' + JSON.stringify(env.bdTexts()));
  }
  {
    console.log('\n[40d. A long paste: the full text goes to the Pastes doc under its own heading, the Brain Dump gets the linked pointer line]');
    const lines = Array.from({ length: 13 }, (_, i) => 'TEST pasted line ' + (i + 1));
    const c0 = appCap({ id: 'd_paste9', text: lines.join('\n'), tag: '' });
    c0.send = { sig: sigOf(c0), paras: ["paste: 13 lines, 245 characters, starts 'TEST pasted line 1' (from Nikhil's World, 1:10 PM)"], paste: ["paste (from Nikhil's World, 1:10 PM)"].concat(lines), tz: 'America/Anchorage' };
    const env = appEnv([c0]);
    const folder = env.DriveApp.createFolder('Brain Dumps'); env.drive.files[env.bd.id].parent = folder.getId();
    send(env);
    const pd = Object.values(env.docs).find(d => d.name === 'Brain Dump Pastes Nov 2026');
    ok(pd && env.drive.files[pd.id].parent === folder.getId(), "this month's Pastes doc is made in the Brain Dump's folder");
    const head = pd && pd.children.find(r => r.text === "paste (from Nikhil's World, 1:10 PM)");
    ok(head && head.heading === 'HEADING3' && pd.children.some(r => r.text === 'TEST pasted line 13'), 'the paste is there in full, its first line a heading');
    const ptr = env.bd.children.find(r => /^paste: 13 lines/.test(r.text));
    ok(ptr && ptr.link === 'https://docs.google.com/document/d/' + pd.id + '/edit#heading=' + head.hid, 'the pointer line in the Brain Dump links to that heading → ' + (ptr && ptr.link));
    const c = caps(env)[0];
    ok(c.status === 'sent' && c.pasted === true && c.pasteLink === ptr.link && !c.sentParas, 'marked sent and pasted, with the link (no sentParas, as the app does for a paste)');
    send(env);
    ok(pd.children.filter(r => r.text === 'TEST pasted line 13').length === 1, 'running again does not paste it twice');
  }
  {
    console.log('\n[40e. What it never writes]');
    const conf = appCap({ id: 'd_conf9', tag: 'confidential:' });
    const stale = appCap({ id: 'd_stale9' }); stale.text = 'TEST changed on another device';
    const env = appEnv([conf, stale, appCap({ id: 'd_del9', deleted: true }), appCap({ id: 'd_sent9', status: 'sent' })]);
    send(env);
    ok(!env.bdTexts().some(x => /TEST/.test(x) && /from Nikhil's World, 1:10/.test(x)), 'a confidential: entry, an entry changed since its send was made, a deleted one and a sent one: nothing written → ' + JSON.stringify(env.bdTexts()));
    ok(caps(env).find(x => x.id === 'd_stale9').status === 'device' && caps(env).find(x => x.id === 'd_stale9').dev === 'iPhone Safari k3f9', 'the changed one still waits for its own device');
  }
  {
    console.log('\n[40f. An entry from before this change (no send) whose words were added to the Brain Dump by hand: marked sent, nothing written]');
    const old = appCap({ id: 'd_hand9', text: 'TEST wrong: left the lock at the station, a long line typed in the app', tag: 'wrong:', send: null, dev: 'Linux Chrome zk0f' });
    const notThere = appCap({ id: 'd_wait9', text: 'TEST nobody added this one anywhere yet', send: null });
    const env = appEnv([old, notThere]);
    env.bd.children.push({ text: 'wrong: TEST wrong: left the lock at the station, a long line typed in the app (added by hand)', heading: 'NORMAL', attrs: {}, doc: env.bd });
    const before = env.bdTexts().length;
    send(env);
    const c = caps(env).find(x => x.id === 'd_hand9');
    ok(c.status === 'sent' && c.foundInDoc === true && c.dev === 'Linux Chrome zk0f' && c.sentDoc.id === env.bd.id && env.bdTexts().length === before, 'marked sent (found in the doc), not written again → ' + JSON.stringify(c));
    ok(caps(env).find(x => x.id === 'd_wait9').status === 'device', 'one not in the doc keeps waiting for its device, unwritten');
  }
  {
    console.log('\n[40g. The Docs write fails: the claim is given back to the device that saved it]');
    const env = appEnv([appCap()]);
    env.docsFail = () => ({ code: 500, body: { error: { message: 'backend error' } } });
    const r = JSON.parse(send(env));
    const c = caps(env)[0];
    ok(c.status === 'device' && c.dev === 'iPhone Safari k3f9' && !c.madeOn && r.problems.length === 1, 'still waiting, its device named again → ' + JSON.stringify(c));
    env.docsFail = null; send(env);
    ok(caps(env)[0].status === 'device', 'given back just now, so its device has 5 minutes again first');
    env.advance(6 * 60000); send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().filter(x => x === LINE).length === 1, 'a later run sends it');
  }
  {
    console.log('\n[40h. Claimed in a run that stopped before it was marked sent: finished next run, once]');
    const c0 = appCap(); c0.dev = 'NW Inbox'; c0.madeOn = 'iPhone Safari k3f9'; c0.claimedAt = '2026-11-29T22:20:00.000Z';
    const env = appEnv([c0]);
    env.bd.children.splice(1, 0, { text: LINE, heading: 'NORMAL', attrs: {}, doc: env.bd });
    send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().filter(x => x === LINE).length === 1, 'marked sent, not written twice');
    console.log('\n[40i. Claimed, then changed in the app before it was sent: given back to its device]');
    const c1 = appCap(); c1.dev = 'NW Inbox'; c1.madeOn = 'iPhone Safari k3f9'; c1.text = 'TEST changed after the claim';
    const env2 = appEnv([c1]);
    send(env2);
    const g = caps(env2)[0];
    ok(g.status === 'device' && g.dev === 'iPhone Safari k3f9' && !g.madeOn && !env2.bdTexts().some(x => /TEST changed/.test(x)), 'its device sends the new words → ' + JSON.stringify(g));
  }
  {
    console.log('\n[40j. The month\'s entry list is split (over 900,000 bytes): the line is written once, the device marks it sent]');
    const env = appEnv([]);
    const value = { month: '2026_11', entries: [appCap()] };
    env.fs.dump_captures_2026_11 = { fields: { key: { stringValue: 'dump:captures:2026_11' }, split: { mapValue: { fields: { pieces: { arrayValue: { values: [{ stringValue: 'dump_captures_2026_11__piece0' }] } } } } }, updatedAt: { timestampValue: '2026-11-29T22:10:00Z' } }, updateTime: 't900' };
    env.fs.dump_captures_2026_11__piece0 = { fields: { value: { stringValue: JSON.stringify(value) } }, updateTime: 't901' };
    send(env); send(env);
    ok(env.bdTexts().filter(x => x === LINE).length === 1, 'written once, over two runs → ' + JSON.stringify(env.bdTexts()));
    ok(env.fs.dump_captures_2026_11.updateTime === 't900' && !env.fsWrites.some(w => /dump_captures/.test(w.id)), 'the split list is never written (only the app writes split docs)');
  }
}

// ── Monthly docs (Dec 18, 2026; his ask "can we make it such that a new doc is automatically created for me?") ──
function partDocs() {
  console.log('\n[41. The NW Inbox makes the month\'s Brain Dump doc, and the next part when the current one is big]');
  {
    const env = appEnv([]);
    const folder = env.DriveApp.createFolder('Brain Dumps');
    env.bd.name = 'Brain Dump Oct 2026'; Object.assign(env.drive.files[env.bd.id], { name: 'Brain Dump Oct 2026', parent: folder.getId() });
    const r = JSON.parse(send(env));
    const nov = Object.values(env.docs).filter(d => d.name === 'Brain Dump Nov 2026');
    ok(nov.length === 1 && env.drive.files[nov[0].id].parent === folder.getId() && r.made.indexOf('Brain Dump Nov 2026') >= 0, "this month's doc is made, in the folder of last month's → " + JSON.stringify(r.made));
    send(env);
    ok(Object.values(env.docs).filter(d => d.name === 'Brain Dump Nov 2026').length === 1, 'running again makes no second one');
  }
  {
    const env = appEnv([appCap()], { props: { BD_PART_CHARS: '120' } });
    const folder = env.DriveApp.createFolder('Brain Dumps'); env.drive.files[env.bd.id].parent = folder.getId();
    env.bd.children.push({ text: 'TEST a long line that makes the doc pass its limit of 120 characters', heading: 'NORMAL', attrs: {}, doc: env.bd });
    const r = JSON.parse(send(env));
    const p2 = Object.values(env.docs).find(d => d.name === 'Brain Dump Nov 2026 part 2');
    ok(p2 && env.drive.files[p2.id].parent === folder.getId() && r.made.indexOf('Brain Dump Nov 2026 part 2') >= 0, 'over the limit: "Brain Dump Nov 2026 part 2" is made, in the same folder → ' + JSON.stringify(r.made));
    ok(p2 && p2.children.some(x => x.text === LINE) && p2.children[0].text === 'Sunday, Nov 29, 2026' && !env.bdTexts().includes(LINE), "new lines go to part 2, under today's heading; part 1 keeps what it had");
    ok(env.run('(function () { return nwiBrainDumpDoc_(new Date()).getName(); })') === 'Brain Dump Nov 2026 part 2', 'the voice memos and the Consolidator also write to the newest part');
    ok(env.bd.children.some(x => /120 characters/.test(x.text)), 'nothing is moved out of part 1');
    send(env);
    ok(!Object.values(env.docs).some(d => d.name === 'Brain Dump Nov 2026 part 3'), 'part 2 is small: no part 3');
  }
  {
    const env = withDocsApi(sortEnv({ now: '2026-11-30T20:00:00Z' }));
    const r = JSON.parse(send(env));
    ok(r.made.indexOf('Brain Dump Dec 2026') >= 0, "a day and a half before the month starts, next month's doc is made → " + JSON.stringify(r.made));
    const off = withDocsApi(sortEnv({ now: '2026-11-30T20:00:00Z', props: { BD_NEW_DOCS: 'false' } }));
    off.bd.name = 'x'; off.drive.files[off.bd.id].name = 'x';
    const r2 = JSON.parse(send(off));
    ok(r2.made.length === 0 && !Object.values(off.docs).some(d => /^Brain Dump (Nov|Dec) 2026/.test(d.name)), 'BD_NEW_DOCS=false: no doc is made');
  }
  {
    const env = sortEnv({ now: NOW });
    env.newDoc('Brain Dump Nov 2026 part 2', ['']); env.newDoc('Brain Dump Nov 2026 part 4', ['']);
    env.newDoc('Brain Dump Pastes Nov 2026', ['']); env.newDoc('Brain Dump Nov 2026 copy', ['']);
    const names = env.run('(function () { return JSON.stringify(nwiBrainDumpParts_(new Date()).map(function (p) { return p.name; })); })');
    ok(names === JSON.stringify(['Brain Dump Nov 2026', 'Brain Dump Nov 2026 part 2']), 'the parts are found in order and stop at the first gap; the Pastes doc and a copy are not parts → ' + names);
  }
}

function partDelete() {
  console.log('\n[38. deleteNwEntry: delete by instruction, the way the app does (kept, marked deleted, restorable)]');
  const env = sortEnv({ now: NOW });
  env.fsPut('practice_log_2026_11_28', { date: '2026-11-28', entries: [{ id: 'e_t1', practiceId: 'prediction-log', prediction: 'TEST the shop will be shut', u: 5 }, { id: 'e_t2', practiceId: 'countdown', u: 5 }] });
  env.fsPut('notes_2026_11_28', { date: '2026-11-28', notes: [{ id: 'note_t1', at: '2026-11-28T18:00:00.000Z', u: 5, text: 'TEST a note' }] });
  const out = env.run('(function () { return deleteNwEntry("practice:log:2026_11_28", "e_t1"); })');
  let e = env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t1');
  ok(e.deleted === true && e.prediction === 'TEST the shop will be shut' && typeof e.deletedAt === 'string' && e.deletedBy === 'NW Inbox' && e.u > 5, 'marked deleted with its words kept, a time, who, and a newer u → ' + JSON.stringify(e));
  ok(env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t2').u === 5, 'the other entry is untouched');
  ok(/deleted/.test(out), 'it says what it did → ' + out);
  env.run('(function () { return restoreNwEntry("practice:log:2026_11_28", "e_t1"); })');
  e = env.fsVal('practice_log_2026_11_28').entries.find(x => x.id === 'e_t1');
  ok(!e.deleted && typeof e.restoredAt === 'string' && e.prediction === 'TEST the shop will be shut', 'restoreNwEntry brings it back');
  env.run('(function () { return deleteNwEntry("notes:2026_11_28", "note_t1"); })');
  ok(env.fsVal('notes_2026_11_28').notes[0].deleted === true && env.fsVal('notes_2026_11_28').notes[0].text === 'TEST a note', 'a note too');
  const bad = env.run('(function () { return deleteNwEntry("kaizen4:logs", "x"); })');
  const miss = env.run('(function () { return deleteNwEntry("practice:log:2026_11_28", "nope"); })');
  ok(/not a key/.test(bad) && /no entry/.test(miss), 'a key it does not handle, or an id that is not there: nothing written, and it says so → ' + bad + ' | ' + miss);
  const fb = env.run('(function () { return deleteNwEntry("feedback:app", "f_1"); })');
  ok(/never deleted/.test(fb), 'feedback is never deleted (append-only) → ' + fb);
}

const only = process.argv[2];
try { if (!only || only === 'all' || only === 'send') partSend(); } catch (e) { failures++; console.log('  ✗ send threw:', e.message); }
try { if (!only || only === 'all' || only === 'app') partApp(); } catch (e) { failures++; console.log('  ✗ app threw:', e.stack); }
try { if (!only || only === 'all' || only === 'docs') partDocs(); } catch (e) { failures++; console.log('  ✗ docs threw:', e.stack); }
try { if (!only || only === 'all' || only === 'delete') partDelete(); } catch (e) { failures++; console.log('  ✗ delete threw:', e.message); }
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
