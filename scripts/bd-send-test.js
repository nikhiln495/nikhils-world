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
    const env = withDocsApi(env0([cap(), cap({ id: 'd_vtest2', text: 'TEST the bus will be late', tag: 'predict:', at: '2026-11-29T18:05:00.000Z', day: '2026-11-29' }),
      cap({ id: 'd_app1', text: 'TEST typed in the app', tag: 'note:', dev: 'iPhone Safari k3f9' }),
      cap({ id: 'd_sent1', text: 'TEST already sent', status: 'sent', dev: 'Mac Safari lxws' })]));
    const r = JSON.parse(send(env));
    const bd = env.bdTexts();
    ok(r.sent === 2 && !r.problems.length, 'two waiting NW Inbox lines sent without a delivery problem → ' + JSON.stringify(r));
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
    (d.named || []).filter(n => d.children.includes(n.first || n.r) && d.children.includes(n.last || n.r)).forEach(n => {
      const L = layout(d), first = L.find(x => x.r === (n.first || n.r)), last = L.find(x => x.r === (n.last || n.r));
      (named[n.name] = named[n.name] || { name: n.name, namedRanges: [] }).namedRanges.push({ name: n.name, ranges: [{ startIndex: first.start + (n.startOffset || 0), endIndex: n.endOffset == null ? last.end - 1 : last.start + n.endOffset }] });
    });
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
    } else if (q.deleteContentRange) {
      const { startIndex: a, endIndex: b } = q.deleteContentRange.range, L = layout(d);
      const first = L.find(x => a >= x.start && a < x.end), last = L.find(x => b > x.start && b <= x.end);
      if (first && last && a === first.start && b === last.end && last !== L[L.length - 1]) {
        // An entire span of blocks above a following paragraph (e.g. a provider handoff).
        d.children.splice(d.children.indexOf(first.r), L.indexOf(last) - L.indexOf(first) + 1); return;
      }
      if (!first || !last || b > last.end - 1) throw new Error('fake Docs: unsupported deletion boundary');
      first.r.text = first.r.text.slice(0, a - first.start) + last.r.text.slice(b - last.start);
      const i = d.children.indexOf(first.r), j = d.children.indexOf(last.r);
      d.children.splice(i + 1, j - i);
    } else if (q.updateParagraphStyle) {
      const { startIndex: a, endIndex: b } = q.updateParagraphStyle.range;
      layout(d).forEach(x => { if (x.start < b && x.end > a) { x.r.heading = fromRest[q.updateParagraphStyle.paragraphStyle.namedStyleType]; if (!/^HEADING/.test(x.r.heading)) delete x.r.hid; } });
    } else if (q.updateTextStyle) {
      const { startIndex: a, endIndex: b } = q.updateTextStyle.range;
      layout(d).filter(x => x.start < b && x.end > a).forEach(x => {
        if (q.updateTextStyle.textStyle.foregroundColor) {
          x.r.colours = (x.r.colours || []).concat([[a - x.start, b - x.start, q.updateTextStyle.textStyle.foregroundColor.color.rgbColor]]);
          return;
        }
        if (q.updateTextStyle.textStyle.link) x.r.link = q.updateTextStyle.textStyle.link.url; else delete x.r.link;
      });
    } else if (q.createNamedRange) {
      const { startIndex: a, endIndex: b } = q.createNamedRange.range, L = layout(d);
      const first = L.find(y => a >= y.start && a < y.end), last = L.find(y => b > y.start && b <= y.end);
      d.named = d.named || []; d.named.push({ name: q.createNamedRange.name, r: first.r, first: first.r, last: last.r, startOffset: a - first.start, endOffset: b - last.start });
    } else if (q.deleteNamedRange) {
      d.named = (d.named || []).filter(n => n.name !== q.deleteNamedRange.name);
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
    env.drive.files[d.id].updated = new Date(new Date(NOW).getTime() + d.rev * 1000);
    return { code: 200, body: { documentId: d.id, writeControl: { requiredRevisionId: 'rev' + d.rev } } };
  };
  return env;
}

// What index.html's nwCapSendSig gives (the same string as BdSend.gs's nwiBdsSig_).
const sigOf = (c) => JSON.stringify([String(c.text || ''), c.tag || '', c.happenedAt || c.at || '', c.words || '', !!c.cascade, c.taskSplit === 'one' && String(c.tag || '').split(/\s+/).some(t => t === 'task:' || t === 'worry:')]);
const APP_AT = '2026-11-29T22:10:00.000Z'; // Sun Nov 29, 1:10 PM in Anchorage: 20 minutes before NOW
const appCap = (o = {}) => {
  const c = Object.assign({ id: 'd_app9', at: APP_AT, happenedAt: APP_AT, u: Date.parse(APP_AT), text: 'TEST saved on the phone', tag: 'note:', status: 'device', dev: 'iPhone Safari k3f9' }, o);
  if (!('send' in o)) c.send = { sig: sigOf(c), paras: [`${c.tag ? c.tag + ' ' : ''}${c.text} (from Nikhil's World, 1:10 PM)`], paste: null, tz: 'America/Anchorage' };
  else if (o.send === null) delete c.send;
  return c;
};
const appEnv = (list, opts) => withDocsApi(env0(list, opts));
const LINE = "note: TEST saved on the phone (from Nikhil's World, 1:10 PM)";
const appLine = (doc, text = LINE, id = 'd_app9') => {
  const paragraph = { text, heading: 'NORMAL', attrs: {}, doc };
  doc.children.splice(1, 0, paragraph);
  doc.named = doc.named || []; doc.named.push({ name: 'nw-app:' + id, r: paragraph });
  return paragraph;
};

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
    const c = appCap({ text: 'TEST rain\nTEST traffic', tag: 'worry: life:', taskSplit: 'one' });
    const line = "worry: life: TEST rain\u000bTEST traffic (from Nikhil's World, 1:10 PM)";
    c.send.paras = [line];
    const stale = { ...c, id: 'd_split', taskSplit: '' };
    const env = appEnv([c, stale]);
    send(env);
    ok(env.bdTexts().filter(x => x === line).length === 1 && caps(env).find(x => x.id === c.id).status === 'sent',
      'NW Inbox sends a grouped worry as one paragraph');
    ok(caps(env).find(x => x.id === stale.id).status === 'device', 'a change to per-line worries invalidates the grouped send');
  }
  {
    console.log('\n[40b. Its device wrote the line a moment before: not written twice]');
    const env = appEnv([appCap()]);
    appLine(env.bd);
    send(env);
    ok(env.bdTexts().filter(x => x === LINE).length === 1 && caps(env)[0].status === 'sent', 'one line, marked sent');
  }
  {
    console.log('\n[40c. Its device writes the line between the read and the write: the write is refused, read again, and not added]');
    const env = appEnv([appCap()]);
    env.beforeWrite = (d) => { appLine(d); d.rev = (d.rev || 1) + 1; };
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
    console.log('\n[review 46. Pastes have their own parts, and a retry keeps both destinations]');
    const lines = Array.from({ length: 13 }, (_, i) => 'TEST long paste line ' + i);
    const c = appCap({ text: lines.join('\n'), tag: '' });
    c.send = { sig: sigOf(c), paras: ["paste: 13 lines, 301 characters, starts 'TEST long' (from Nikhil's World, 1:10 PM)"], paste: ["paste (from Nikhil's World, 1:10 PM)", ...lines], tz: 'America/Anchorage' };
    const env = appEnv([c], { props: { BD_PART_CHARS: '300' } }), name = 'Brain Dump Pastes Nov 2026';
    const folder = env.DriveApp.createFolder('Brain Dumps'); env.drive.files[env.bd.id].parent = folder.getId();
    const doc = title => Object.values(env.docs).find(d => d.name === title);
    const full = env.newDoc(name, ['x'.repeat(300)]);
    env.docsFail = d => d.id === env.bd.id ? { code: 503, body: { error: { message: 'interrupted before the pointer' } } } : null;
    const first = JSON.parse(send(env)), two = doc(name + ' part 2');
    ok(two && env.drive.files[two.id].parent === folder.getId() && first.made.includes(two.name), 'a full Pastes Doc alone starts part 2 in the Brain Dump folder');
    ok(first.problems.length && caps(env)[0].delivery.pasteDoc.id === two.id && two.children.some(p => p.text === lines[12]) && !env.bdTexts().includes(c.send.paras[0]), 'the full paste is there, the pointer is still waiting');
    env.docsFail = null; env.advance(15 * 60000);
    const second = JSON.parse(send(env)), three = doc(name + ' part 3');
    ok(three && second.made.includes(three.name) && !three.children.some(p => p.text === lines[12]), 'part 2 filled up, yet a retry adds nothing to part 3');
    const ptr = env.bd.children.find(p => p.text === c.send.paras[0]);
    ok(ptr && ptr.link.includes('/' + two.id + '/') && caps(env)[0].status === 'sent' && two.children.filter(p => p.text === lines[12]).length === 1, 'the pointer links back to part 2, delivered exactly once');
    const v = env.fsVal('dump_captures_2026_11'); v.entries[0] = c; env.fsPut('dump_captures_2026_11', v);
    env.advance(15 * 60000); send(env);
    ok(caps(env)[0].delivery.pasteDoc.id === two.id && caps(env)[0].status === 'sent' && two.children.filter(p => p.text === lines[12]).length === 1, 'without the receipt its marker still identifies the right part');
    ok(full.children[0].text === 'x'.repeat(300) && !doc(name + ' part 4') && three.children.length === 1, 'the original stays intact and an empty part does not roll again');
    env.drive.files[two.id].trashed = true;
    env.newDoc(name + ' part 5 copy', ['TEST copy']);
    const foreign = env.newDoc(name + ' part 6', ['TEST foreign']);
    env.drive.files[foreign.id].owner = 'another@example.org';
    const remaining = env.ctx.nwiBrainDumpParts_(new Date(NOW), null, true);
    ok(remaining.map(p => p.part).join(',') === '1,3', 'a gap leaves later parts available, while a copy and another owner’s Doc stay out');
  }
  {
    const c = appCap({ text: 'TEST claim', tag: '' }), title = 'Brain Dump Pastes Nov 2026';
    c.send.paste = ['TEST a heading', 'TEST a paste'];
    const env = appEnv([c]), original = env.newDoc(title, ['']), two = env.newDoc(title + ' part 2', ['']);
    const base = env.route; let changed = false;
    env.route = call => {
      const m = DOCS_RE.exec(call.url);
      if (!changed && m && !m[2] && caps(env)[0].dev === 'NW Inbox') {
        changed = true;
        const v = env.fsVal('dump_captures_2026_11');
        v.entries[0].delivery.pasteDoc = { id: original.id, title };
        env.fsPut('dump_captures_2026_11', v);
      }
      return base(call);
    };
    send(env);
    ok(changed && caps(env)[0].status === 'device' && two.children.length === 1 && !env.bdTexts().includes(c.send.paras[0]), 'a changed paste destination alone stops the stale writer');
    send(env);
    ok(caps(env)[0].status === 'sent' && original.children.some(p => p.text === 'TEST a paste') && two.children.length === 1, 'the next run completes the claim where it says');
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
    console.log('\n[40f. An entry from before this change: equal words added by hand are not proof this capture was delivered]');
    const old = appCap({ id: 'd_hand9', text: 'TEST wrong: left the lock at the station, a long line typed in the app', tag: 'wrong:', send: null, dev: 'Linux Chrome zk0f' });
    const notThere = appCap({ id: 'd_wait9', text: 'TEST nobody added this one anywhere yet', send: null });
    const env = appEnv([old, notThere]);
    env.bd.children.push({ text: 'wrong: TEST wrong: left the lock at the station, a long line typed in the app (added by hand)', heading: 'NORMAL', attrs: {}, doc: env.bd });
    const before = env.bdTexts().length;
    send(env);
    const c = caps(env).find(x => x.id === 'd_hand9');
    ok(c.status === 'device' && !c.foundInDoc && c.dev === 'Linux Chrome zk0f' && env.bdTexts().length === before, 'kept waiting, nothing written: equal words cannot identify its capture or date → ' + JSON.stringify(c));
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
    appLine(env.bd);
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
    console.log('\n[40j. The month\'s entry list is in pieces that do not add up: leave it for the app rather than write without a receipt]');
    const env = appEnv([]);
    const value = { month: '2026_11', entries: [appCap()] };
    env.fs.dump_captures_2026_11 = { fields: { key: { stringValue: 'dump:captures:2026_11' }, split: { mapValue: { fields: { pieces: { arrayValue: { values: [{ stringValue: 'dump_captures_2026_11__piece0' }] } } } } }, updatedAt: { timestampValue: '2026-11-29T22:10:00Z' } }, updateTime: 't900' };
    env.fs.dump_captures_2026_11__piece0 = { fields: { value: { stringValue: JSON.stringify(value) } }, updateTime: 't901' };
    send(env); send(env);
    ok(!env.bdTexts().includes(LINE) && env.logRows().some(row => /its pieces could not be read; its entries wait for the app/.test(row[5])), 'left pending over two runs, with an explicit log reason → ' + JSON.stringify(env.bdTexts()));
    ok(env.fs.dump_captures_2026_11.updateTime === 't900' && !env.fsWrites.some(w => /dump_captures/.test(w.id)), 'a list that cannot be read whole is never written');
  }
}

// Interleavings missing from the original tests: the user edits during a send, the final status write fails, or another writer
// pins a different destination while this writer is reading Drive. These use the same mocked APIs and updateTime preconditions.
function partAppSafety() {
  const edit = (env, text, tag = 'task:') => {
    const value = env.fsVal('dump_captures_2026_11'), c = value.entries[0];
    c.text = text; c.tag = tag; c.u = Date.parse(NOW);
    c.send = { sig: sigOf(c), paras: [`${tag ? tag + ' ' : ''}${text} (from Nikhil's World, 1:10 PM)`], paste: null, tz: 'America/Anchorage' };
    env.fsPut('dump_captures_2026_11', value);
    return c.send.paras[0];
  };
  const failSentMarks = env => {
    const base = env.route;
    env.failSent = true;
    env.route = call => {
      const value = call.body && call.body.fields && call.body.fields.value;
      if (env.failSent && /firestore/.test(call.url) && value && JSON.parse(value.stringValue).entries?.some(c => c.status === 'sent')) return { code: 500, body: { error: { message: 'TEST final status write unavailable' } } };
      return base(call);
    };
  };
  console.log('\n[42. Capture identity, immutable delivery receipts and edits during delivery]');
  {
    const yesterday = appCap({ id: 'd_yesterday', at: '2026-11-28T22:10:00.000Z', happenedAt: '2026-11-28T22:10:00.000Z', u: 1, day: '2026-11-28' });
    const today = appCap({ id: 'd_today', day: '2026-11-29' });
    const env = appEnv([yesterday, today]);
    send(env);
    ok(env.bdTexts().filter(text => text === LINE).length === 2 && caps(env).every(c => c.status === 'sent'), 'same words and clock time on different days remain two captures, both delivered');
    ok(['nw-app:d_yesterday', 'nw-app:d_today'].every(name => env.bd.named.some(n => n.name === name)), 'each occurrence has its own identity marker');
    send(env);
    ok(env.bdTexts().filter(text => text === LINE).length === 2, 'retrying those distinct captures adds neither twice');
  }
  {
    const env = appEnv([appCap()]); let latest;
    env.beforeWrite = () => { latest = edit(env, 'TEST edited during the Docs write'); };
    send(env);
    const pending = caps(env)[0];
    ok(pending.status === 'device' && pending.send.sig === sigOf(pending) && pending.delivery.done && pending.delivery.paras[0] === LINE, 'an edit with a fresh valid send payload is still pending after the old snapshot was written');
    env.advance(6 * 60000); send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().includes(latest) && !env.bdTexts().includes(LINE), 'the next run replaces the exact old capture by identity, then marks the new revision sent');
    ok(env.bd.named.filter(n => n.name === 'nw-app:d_app9').length === 1, 'replacement keeps exactly one capture marker');
  }
  {
    const env = appEnv([appCap()]), base = env.route; let edited = false, latest;
    env.route = call => {
      const m = DOCS_RE.exec(call.url);
      if (!edited && m && !m[2] && caps(env)[0].dev !== 'NW Inbox') { edited = true; latest = edit(env, 'TEST edited before the claim'); }
      return base(call);
    };
    send(env);
    ok(caps(env)[0].status === 'device' && !env.bdTexts().includes(LINE), 'an edit between the list read and claim invalidates the old signature; nothing stale is written');
    env.advance(6 * 60000); send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().includes(latest), 'the valid newer capture is sent on its next eligible run');
  }
  {
    const env = appEnv([appCap()]), base = env.route; let edited = false, latest;
    env.route = call => {
      const value = call.body && call.body.fields && call.body.fields.value;
      if (!edited && /firestore/.test(call.url) && value && JSON.parse(value.stringValue).entries?.some(c => c.status === 'sent')) {
        edited = true; latest = edit(env, 'TEST edited before the sent CAS commits');
      }
      return base(call); // the fake rejects the now-stale updateTime; the real callback reruns against the new version
    };
    send(env);
    ok(edited && caps(env)[0].status === 'device' && caps(env)[0].send.sig === sigOf(caps(env)[0]), 'an edit at final status commit survives the CAS retry and is not falsely marked sent');
    env.advance(6 * 60000); send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().includes(latest) && !env.bdTexts().includes(LINE), 'that finalization-race edit also reaches the same Doc once');
  }
  for (const change of ['deleted', 'confidential', 'owner']) {
    const env = appEnv([appCap()]), base = env.route; let changed = false;
    env.route = call => {
      const m = DOCS_RE.exec(call.url);
      if (!changed && m && !m[2] && caps(env)[0].dev === 'NW Inbox') {
        changed = true;
        const value = env.fsVal('dump_captures_2026_11'), c = value.entries[0];
        if (change === 'deleted') c.deleted = true;
        if (change === 'confidential') c.tag = 'confidential:';
        if (change === 'owner') { c.dev = 'Mac Safari other'; delete c.madeOn; }
        env.fsPut('dump_captures_2026_11', value);
      }
      return base(call);
    };
    send(env);
    ok(changed && !env.bdTexts().includes(LINE) && caps(env)[0].status === 'device', change + ' changed after the claim: recheck stops the Docs write and sent mark');
  }
  {
    const env = appEnv([appCap()]), base = env.route;
    const other = env.newDoc('Brain Dump Nov 2026 part 2', ['']); let pinned = false;
    env.route = call => {
      const value = call.body && call.body.fields && call.body.fields.value;
      if (!pinned && /firestore/.test(call.url) && value && JSON.parse(value.stringValue).entries?.some(c => c.delivery && !c.delivery.done)) {
        pinned = true;
        const latest = env.fsVal('dump_captures_2026_11'), c = latest.entries[0];
        c.delivery = { sig: c.send.sig, doc: { id: env.bd.id, title: env.bd.name }, paras: c.send.paras.slice(), paste: null, tz: c.send.tz, day: c.day || null };
        env.fsPut('dump_captures_2026_11', latest);
      }
      return base(call);
    };
    send(env);
    ok(pinned && caps(env)[0].delivery.doc.id === env.bd.id && env.bdTexts().includes(LINE) && !other.children.some(p => p.text === LINE), 'a concurrent app transaction wins the route pin: the Inbox adopts it after its CAS retry instead of writing the newest part');
  }
  for (const rollover of ['part', 'month']) {
    const env = appEnv([appCap()]);
    if (rollover === 'part') env.props.BD_PART_CHARS = String(env.bdTexts().join('\n').length + 10);
    failSentMarks(env);
    const first = JSON.parse(send(env)), pinned = caps(env)[0].delivery;
    ok(first.problems.length === 1 && pinned.doc.id === env.bd.id && !pinned.done && env.bdTexts().includes(LINE), rollover + ' rollover: a failed sent mark retains the original pending delivery receipt');
    env.failSent = false;
    env.advance(rollover === 'month' ? 2 * 86400000 : 15 * 60000);
    send(env);
    const copies = Object.values(env.docs).flatMap(d => d.children.filter(p => p.text === LINE));
    ok(copies.length === 1 && caps(env)[0].status === 'sent' && caps(env)[0].sentDoc.id === env.bd.id, rollover + ' rollover: retry checks its original Doc, without adding a copy to the new Doc');
  }
  {
    const env = appEnv([appCap()]); failSentMarks(env); send(env);
    const latest = edit(env, 'TEST edited after an interrupted delivery');
    env.failSent = false; env.advance(15 * 60000); send(env);
    ok(caps(env)[0].status === 'device' && caps(env)[0].delivery.done && caps(env)[0].send.sig === sigOf(caps(env)[0]), 'retrying an interrupted old snapshot does not mistake its marker for delivery of a newer edit');
    env.advance(6 * 60000); send(env);
    ok(caps(env)[0].status === 'sent' && env.bdTexts().includes(latest) && !env.bdTexts().includes(LINE), 'the newer revision then replaces that marker safely, with no old copy left');
  }
  {
    const env = appEnv([appCap()]); appLine(env.bd);
    const p2 = env.newDoc('Brain Dump Nov 2026 part 2', ['']);
    send(env);
    ok(caps(env)[0].sentDoc.id === env.bd.id && !p2.children.some(p => p.text === LINE), 'an older device that lost the delivery receipt still recovers the same-ID marker in a previous part');
  }
  {
    const env = appEnv([appCap()]);
    env.beforeWrite = () => { edit(env, 'TEST edited while the Doc was sending'); };
    send(env);
    env.bd.children.find(p => p.text === LINE).text = 'TEST manually corrected directly in the Doc';
    env.advance(6 * 60000);
    const next = JSON.parse(send(env));
    ok(caps(env)[0].status === 'device' && next.problems.length === 1 && env.bdTexts().includes('TEST manually corrected directly in the Doc'), 'a manual change to the marked content is not overwritten or falsely marked sent; it waits for review');
  }
  {
    const body = Array.from({ length: 13 }, (_, i) => 'TEST old paste line ' + (i + 1));
    const c = appCap({ id: 'd_paste_edit', text: body.join('\n'), tag: '' });
    c.send = { sig: sigOf(c), paras: ['TEST old paste pointer'], paste: ['TEST paste heading', ...body], tz: 'America/Anchorage' };
    const env = appEnv([c]);
    env.beforeWrite = () => {
      const value = env.fsVal('dump_captures_2026_11'), latest = value.entries[0];
      latest.text = body.map(line => line.replace('old', 'new')).join('\n'); latest.u = Date.parse(NOW);
      latest.send = { sig: sigOf(latest), paras: ['TEST new paste pointer'], paste: ['TEST revised paste heading', ...latest.text.split('\n')], tz: 'America/Anchorage' };
      env.fsPut('dump_captures_2026_11', value);
    };
    send(env); env.advance(6 * 60000); const next = JSON.parse(send(env));
    const pd = Object.values(env.docs).find(d => d.name === 'Brain Dump Pastes Nov 2026');
    ok(!next.problems.length && caps(env)[0].status === 'sent' && pd.children.some(p => p.text === 'TEST new paste line 13') && !pd.children.some(p => p.text === 'TEST old paste line 13'), 'a long paste edited during delivery replaces its own whole marked range, including every paragraph');
    ok(env.bdTexts().includes('TEST new paste pointer') && !env.bdTexts().includes('TEST old paste pointer') && pd.named.filter(n => n.name === 'nw-app-paste:d_paste_edit').length === 1, 'its main pointer is replaced and the paste keeps one stable identity marker');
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

if (require.main !== module) module.exports = { withDocsApi };
else {
const only = process.argv[2];
try { if (!only || only === 'all' || only === 'send') partSend(); } catch (e) { failures++; console.log('  ✗ send threw:', e.message); }
try { if (!only || only === 'all' || only === 'app') partApp(); } catch (e) { failures++; console.log('  ✗ app threw:', e.stack); }
try { if (!only || only === 'all' || only === 'safety') partAppSafety(); } catch (e) { failures++; console.log('  ✗ app safety threw:', e.stack); }
try { if (!only || only === 'all' || only === 'docs') partDocs(); } catch (e) { failures++; console.log('  ✗ docs threw:', e.stack); }
try { if (!only || only === 'all' || only === 'delete') partDelete(); } catch (e) { failures++; console.log('  ✗ delete threw:', e.message); }
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
}
