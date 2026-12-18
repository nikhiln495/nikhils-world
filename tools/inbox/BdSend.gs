// BdSend.gs (Dec 2, 2026; his Dec 1 feedback: "voice transcription inbox to brain dump pipeline waits for me to send queued items
// when I open the dump in Nikhil's World ... it should just do that automatically ... by all means SHOW it here so I can edit").
//
// Sort.gs (voice memos) and Consolidate.gs file joys, predictions, outcomes and Went wrong into Nikhil's World with a Brain Dump line
// each: a capture in dump:captures:<YYYY_MM> with status "device" and no dev. Until now only a device with the app open wrote those
// lines into the Brain Dump. This writes them itself, on every voice run (every 15 minutes) and every Consolidator run:
//   1. finds this month's Brain Dump ("Brain Dump <Mon yyyy>", the same doc Voice.gs writes); if there is none, it claims nothing and
//      the log says so (the app still sends it, with its fallback to the newest Brain Dump doc);
//   2. claims the capture (dev "NW Inbox", read and written back only if unchanged), so a device does not send it too;
//   3. writes the line exactly as the app would (nwDumpShape and nwDumpPlan in index.html): "<tag> <text> (from Nikhil's World,
//      <time>)", right under its day's heading, else under today's heading at the top; with a hidden named range "nw-cap:<id>" saved
//      with the line, and not at all when that marker, or the same words, are already there;
//   4. marks the capture sent with sentParas and sentDoc, so an edit in the app (Edit, Mark DONE) can change the line later.
// If the Doc write fails, the claim is given back. A paste (over 12 lines or 1,500 characters) or a capture of more than one line is
// left for the app, which writes the Pastes doc and soft line breaks. App captures (they have a dev) are never touched.
// Script Property: BD_SEND_ENABLED (default true; "false" leaves every line for the app, as before).
//
// Dec 18, 2026 (his ask: "why's it taking so much longer for things to go through to the brain dump from nw?"): entries saved in the
// app wait for the device that saved them, and reached the Brain Dump only when that device opened the app again with Google
// connected. Now the NW Inbox also sends those, on the same runs (every 15 minutes), so they land within about 15 minutes whichever
// device saved them. See "App captures" below. It also makes each month's Brain Dump doc, and starts a new part when the current
// one is big (see "Monthly docs and their parts").
// More Script Properties (all optional): BD_APP_WAIT_MINUTES (5: how long an app capture waits for its own device first),
// BD_NEW_DOCS (default true; "false" makes no docs), BD_PART_CHARS (400000: the size at which the next part is started).

var NWI_BDS_DEV = 'NW Inbox';
var NWI_BDS_PASTE_LINES = 12, NWI_BDS_PASTE_CHARS = 1500; // the app's D_PASTE_LINES and D_PASTE_CHARS

// Run by hand from the editor: sends every waiting NW Inbox line now.
function sendBrainDumpLinesNow() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { nwiLog_('brain dump lines', '', '', '', 'not run: another run is going'); return 'another run is going; try again in a minute'; }
  try {
    var r = nwiBdSendRun_();
    var said = 'sent ' + r.sent + (r.left ? ', left for the app ' + r.left : '') + (r.made && r.made.length ? '; made ' + r.made.join(', ') : '') +
      (r.problems.length ? '; ' + r.problems.join('; ') : '');
    console.log(said); // the editor's Execution log shows this; a return value is not shown there
    return said;
  }
  finally { lock.releaseLock(); }
}

// Returns { sent, left, problems }. Never throws: a problem is logged and the capture waits for the next run (or the app).
function nwiBdSendRun_() {
  var out = { sent: 0, left: 0, problems: [], app: 0, made: [] };
  try { out.made = nwiBdEnsureDocs_(); } catch (e) { out.problems.push('new Brain Dump doc: ' + e.message); }
  if (String(nwiProp_('BD_SEND_ENABLED') || 'true') === 'false') return out;
  var now = new Date(), doc = null, docTried = false;
  var months = [nwiFmt_(now, 'yyyy_MM'), nwiFmt_(new Date(now.getTime() - 31 * 86400000), 'yyyy_MM')];
  months.forEach(function (mk) {
    if (NWI_DEADLINE && Date.now() > NWI_DEADLINE) return;
    var key = 'dump:captures:' + mk, v;
    try { v = nwiFsValue_(key); } catch (e) { out.problems.push(key + ': ' + e.message); return; }
    var todo = ((v && v.entries) || []).filter(function (c) {
      return c && c.id && !c.deleted && c.status === 'device' && !c.madeOn && (!c.dev || c.dev === NWI_BDS_DEV) && !/(^|\s)confidential:/i.test(String(c.tag || ''));
    });
    // App captures (Dec 18): saved on a device that has not sent them yet.
    ((v && v.entries) || []).forEach(function (c) {
      if (NWI_DEADLINE && Date.now() > NWI_DEADLINE) return;
      var why = nwiBdsAppWaiting_(c, now);
      if (!why) return;
      try { var r = nwiBdsAppOne_(key, c, why); if (r) out.app++; }
      catch (e) { out.problems.push(c.id + ': ' + e.message); }
    });
    todo.forEach(function (c) {
      if (NWI_DEADLINE && Date.now() > NWI_DEADLINE) return;
      var para = nwiBdsLine_(c);
      if (!para) { out.left++; return; }
      if (!docTried) {
        docTried = true;
        try { doc = nwiBrainDumpDoc_(now); } catch (e) { doc = null; }
        if (!doc) nwiLog_('brain dump lines', '', '', '', 'left for the app: no doc named "Brain Dump ' + nwiFmt_(now, 'MMM yyyy') + '"');
      }
      if (!doc) { out.left++; return; }
      try { if (nwiBdsSendOne_(key, c, para, doc)) out.sent++; }
      catch (e) { out.problems.push(c.id + ': ' + e.message); }
    });
  });
  if (out.sent || out.app || out.problems.length) nwiLog_('brain dump lines', '', '', '', 'sent ' + out.sent + ' NW Inbox line' + (out.sent === 1 ? '' : 's') + ' and ' + out.app + ' app entr' + (out.app === 1 ? 'y' : 'ies') + ' to the Brain Dump' + (out.left ? '; left for the app ' + out.left : '') + (out.problems.length ? '; problems: ' + out.problems.join('; ') : ''));
  return out;
}

// The one paragraph the app would write for this capture, or null when it is left for the app (a paste, or more than one line).
function nwiBdsLine_(c) {
  var lines = String(c.text || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
  if (lines.length !== 1) return null;
  if (lines.length > NWI_BDS_PASTE_LINES || lines.join('\n').length > NWI_BDS_PASTE_CHARS) return null;
  var w = c.words, who = !w || w === 'mine' ? '' : w === 'ai' ? ', AI draft' : ', words: ' + String(w).replace(/[()\n]/g, ' ').trim();
  var sfx = '(from Nikhil\'s World, ' + nwiFmt_(new Date(c.happenedAt || c.at), 'h:mm a') + who + ')';
  var body = (c.tag ? c.tag + ' ' : '') + lines[0];
  var m = /^([\s\S]*?)(\s+-\s*DONE)$/.exec(body); // DONE stays the last thing on the line (index.html, nwDumpShape)
  return m ? m[1] + ' ' + sfx + m[2] : body + ' ' + sfx;
}

// Claims, writes and marks one capture. Returns true when it is now in the Brain Dump and marked sent.
function nwiBdsSendOne_(key, c, para, doc) {
  var mine = false;
  nwiFsUpdate_(key, null, function (v) {
    var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0];
    mine = false;
    if (!hit || hit.deleted || hit.status !== 'device' || hit.madeOn || (hit.dev && hit.dev !== NWI_BDS_DEV)) return 0;
    mine = true;
    if (hit.dev === NWI_BDS_DEV) return 0; // claimed in an earlier run: nothing to write; the steps below finish it
    hit.dev = NWI_BDS_DEV; hit.claimedAt = new Date().toISOString(); hit.u = Date.now();
    return 1;
  });
  if (!mine) return false;
  try { nwiBdsWrite_(doc, c, para); }
  catch (e) {
    // Give the claim back, so the app (or the next run) can send it.
    try { nwiFsUpdate_(key, null, function (v) { var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0]; if (!hit || hit.dev !== NWI_BDS_DEV || hit.status !== 'device') return 0; delete hit.dev; delete hit.claimedAt; hit.u = Date.now(); return 1; }); } catch (x) { /* it stays claimed; the next run finishes it */ }
    throw e;
  }
  nwiFsUpdate_(key, null, function (v) {
    var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0];
    if (!hit || hit.status === 'sent') return 0;
    hit.status = 'sent'; hit.sentAt = new Date().toISOString(); hit.sentParas = [para]; hit.sentDoc = { id: doc.getId(), title: doc.getName() }; hit.u = Date.now();
    return 1;
  });
  return true;
}

// The line under its day's heading (else under today's heading at the top, made if missing), as nwDumpPlan in index.html does.
function nwiBdsWrite_(doc, c, para) {
  var mark = 'nw-cap:' + c.id;
  try { if (doc.getNamedRanges(mark).length) return; } catch (e) { /* no named ranges: the text check below */ }
  var body = doc.getBody(), paras = body.getParagraphs();
  if (paras.some(function (p) { return p.getText() === para; })) return; // a device wrote it at the same moment: not twice
  var isHead = function (p) { return String(p.getHeading()).indexOf('HEADING') === 0; };
  var dayHead = c.day ? Utilities.formatDate(new Date(c.day + 'T12:00:00Z'), 'UTC', 'EEEE, MMM d, yyyy') : '';
  var todayHead = nwiFmt_(new Date(), 'EEEE, MMM d, yyyy'), at = -1, i;
  for (i = 0; dayHead && i < paras.length; i++) if (isHead(paras[i]) && paras[i].getText().trim() === dayHead) { at = body.getChildIndex(paras[i]) + 1; break; }
  if (at < 0) {
    var first = paras.filter(isHead)[0];
    if (first && first.getText().trim() === todayHead) at = body.getChildIndex(first) + 1;
    else { body.insertParagraph(0, todayHead).setHeading(DocumentApp.ParagraphHeading.HEADING1); at = 1; }
  }
  var p = at >= body.getNumChildren() ? body.appendParagraph(para) : body.insertParagraph(at, para);
  p.setHeading(DocumentApp.ParagraphHeading.NORMAL);
  try { doc.addNamedRange(mark, doc.newRange().addElement(p).build()); } catch (e) { /* the text check above still holds */ }
  doc.saveAndClose();
}

// ── App captures (Dec 18, 2026) ──
// A capture saved in the app waits for its own device (`dev`), which sends it the moment it can. Since Dec 18 the app also keeps, on
// each capture it is waiting to send, exactly what it would write (`send`, made by index.html's nwCapSendPrep):
//   send: { sig, paras: [paragraphs for the Brain Dump], paste: [paragraphs for the Pastes doc] | null, tz: the device's time zone }
// `sig` is the capture's text, tag, time, words, cascade and "All one task" as one JSON string, so a `send` made before an edit is never
// used. When a capture has waited BD_APP_WAIT_MINUTES (5) since it last changed, the NW Inbox sends it, the way the app does
// (nwDumpSendWaiting and nwDumpPlan in index.html), through the Google Docs API with the same requests:
//   1. claims it: `dev` becomes "NW Inbox" and `madeOn` keeps the device that made it (written only if the capture is unchanged), so
//      that device no longer sends it;
//   2. a paste (over 12 lines or 1,500 characters) goes in full to "Brain Dump Pastes <Mon yyyy>" (made in the Brain Dump's folder if
//      missing) under its own heading, and the Brain Dump gets its pointer line, linked to that heading;
//   3. the lines go under the capture's day heading when the doc has it, else under today's heading at the top (made if missing), in
//      the highest part of the month's Brain Dump, in the device's time zone; with a hidden named range "nw-app:<id>" (not "nw-cap:",
//      so the Consolidator still reads the line like any line the app wrote). Nothing is written when that marker or the same
//      paragraphs are already there (a device wrote it at the same moment), and the write fails if the doc changed since it was read,
//      so it is read again (up to 3 tries) and then finds the device's lines;
//   4. marks it sent, as the app does (sentParas, sentDoc), and removes `send`.
// If a write fails, the claim is given back; so is a claimed capture changed in the app before it was sent (its device sends the new
// words). A capture without a `send` (saved before Dec 18, or edited on another device) is never
// written: when its words are already in that month's Brain Dump (added by hand), it is marked sent; otherwise it waits for its device.
// A month whose capture list is over 900,000 bytes is split in the database and only the app may write it (docs/DATA-FORMAT.md): then
// the lines are still written (with the marker, never twice), and the capture is marked sent by its device the next time it opens the
// app (the app finds the lines already in the doc and does not add them again).
var NWI_BDS_APP_WAIT_MIN = 5;
// The same string as index.html's nwCapSendSig.
function nwiBdsSig_(c) {
  var tags = String(c.tag || '').split(/\s+/).filter(Boolean);
  return JSON.stringify([String(c.text || ''), c.tag || '', c.happenedAt || c.at || '', c.words || '', !!c.cascade, c.taskSplit === 'one' && tags.indexOf('task:') >= 0]);
}
// 'send' (it has a current `send`), 'look' (no usable `send`: only checked for being in the doc already), or '' (not now).
function nwiBdsAppWaiting_(c, now) {
  if (!c || !c.id || c.deleted || c.status !== 'device' || !c.dev) return '';
  if (/(^|\s)confidential:/i.test(String(c.tag || ''))) return '';
  var usable = function () { var s = c.send; return !!s && s.sig === nwiBdsSig_(c) && Array.isArray(s.paras) && s.paras.length && s.paras.every(function (x) { return typeof x === 'string' && x; }); };
  // Claimed in an earlier run that stopped before it was marked sent: finished now (the doc check keeps it from being written twice).
  // Changed in the app after it was claimed (its `send` no longer matches): given back to the device that saved it.
  if (c.dev === NWI_BDS_DEV) return !c.madeOn ? '' : usable() ? 'resume' : 'giveback';
  var last = Math.max(Number(c.u) || 0, Date.parse(c.at) || 0, Date.parse(c.happenedAt) || 0);
  var set = nwiProp_('BD_APP_WAIT_MINUTES'), wait = set == null || String(set).trim() === '' ? NaN : Number(set);
  if (!(wait >= 0)) wait = NWI_BDS_APP_WAIT_MIN;
  if (now.getTime() - last < wait * 60000) return '';
  return usable() ? 'send' : 'look';
}
function nwiBdsFind_(list, id) { return ((list && list.entries) || []).filter(function (x) { return x && x.id === id; })[0]; }
// A time zone Apps Script knows, else the script's own.
function nwiBdsTz_(tz) {
  if (!tz) return nwiTz_();
  try { Utilities.formatDate(new Date(), tz, 'yyyy'); return tz; } catch (e) { return nwiTz_(); }
}
// The ids written while the capture list could not be changed (split): kept so the doc is not read again every run.
function nwiBdsWrittenGet_() { try { return JSON.parse(nwiProp_('BD_APP_WRITTEN') || '[]'); } catch (e) { return []; } }
function nwiBdsWrittenAdd_(id) {
  var l = nwiBdsWrittenGet_().filter(function (x) { return x !== id; });
  l.push(id);
  PropertiesService.getScriptProperties().setProperty('BD_APP_WRITTEN', JSON.stringify(l.slice(-150)));
}

// Sends one app capture. Returns true when it is in the Brain Dump (and marked sent, when the list can be written).
function nwiBdsAppOne_(key, c, why) {
  if (why === 'look') return nwiBdsAppLook_(key, c);
  if (why === 'giveback') { nwiBdsUnclaim_(key, c.id, c.madeOn); return false; }
  var now = new Date(), tz = nwiBdsTz_(c.send.tz), dev = why === 'resume' ? c.madeOn : c.dev, sig = c.send.sig, claimed = why === 'resume', locked = false;
  if (!claimed) try {
    nwiFsUpdate_(key, null, function (v) {
      var hit = nwiBdsFind_(v, c.id);
      claimed = false;
      if (!hit || hit.deleted || hit.status !== 'device' || hit.dev !== dev || !hit.send || hit.send.sig !== sig) return 0;
      hit.madeOn = dev; hit.dev = NWI_BDS_DEV; hit.claimedAt = now.toISOString(); hit.u = Date.now();
      claimed = true;
      return 1;
    });
  } catch (e) {
    if (!e.permanent) throw e;
    locked = true; // split (or not plain): only the app writes it
  }
  if (!claimed && !locked) return false;
  if (locked && nwiBdsWrittenGet_().indexOf(c.id) >= 0) return false;
  var w;
  try { w = nwiBdsAppWrite_(key, c, now, tz, !locked); }
  catch (e) {
    if (claimed) {
      try { nwiFsUpdate_(key, null, function (v) { var hit = nwiBdsFind_(v, c.id); if (!hit || hit.dev !== NWI_BDS_DEV || hit.status !== 'device' || hit.madeOn !== dev) return 0; hit.dev = dev; delete hit.madeOn; delete hit.claimedAt; hit.u = Date.now(); return 1; }); } catch (x) { /* it stays claimed; the next run finishes it */ }
    }
    throw e;
  }
  if (!w) { if (claimed) nwiBdsUnclaim_(key, c.id, dev); return false; }
  if (locked) { nwiBdsWrittenAdd_(c.id); return true; }
  nwiFsUpdate_(key, null, function (v) {
    var hit = nwiBdsFind_(v, c.id);
    if (!hit || hit.status === 'sent') return 0;
    hit.status = 'sent'; hit.sentAt = new Date().toISOString(); hit.sentBy = NWI_BDS_DEV;
    if (c.send.paste) delete hit.sentParas; else hit.sentParas = c.send.paras.slice();
    hit.sentDoc = { id: w.id, title: w.title };
    if (w.pasteLink) { hit.pasted = true; hit.pasteLink = w.pasteLink; }
    delete hit.send; hit.u = Date.now();
    return 1;
  });
  return true;
}
function nwiBdsUnclaim_(key, id, dev) {
  try { nwiFsUpdate_(key, null, function (v) { var hit = nwiBdsFind_(v, id); if (!hit || hit.dev !== NWI_BDS_DEV || hit.status !== 'device' || hit.madeOn !== dev) return 0; hit.dev = dev; delete hit.madeOn; delete hit.claimedAt; hit.u = Date.now(); return 1; }); } catch (x) { /* next run */ }
}

// Writes a claimed capture: its paste first (once), then its lines. Returns { id, title, pasteLink? } or null when there is no doc.
function nwiBdsAppWrite_(key, c, now, tz, canMark) {
  var main = nwiBrainDumpParts_(now, tz);
  if (!main.length) { nwiLog_('brain dump lines', '', '', '', 'app entry ' + c.id + ' left for its device: no doc named "' + nwiBdBase_(now, tz) + '"'); return null; }
  var mainFile = main[main.length - 1].file, link = null, pasteLink = null;
  if (c.send.paste && c.send.paste.length) {
    if (c.pasted && c.pasteLink) link = c.pasteLink;
    else {
      var pf = nwiBdsPasteDoc_(now, tz, mainFile);
      var pw = nwiBdsAdd_(pf.getId(), c.send.paste, { now: now, tz: tz, firstHeading: 'HEADING_3' });
      pasteLink = nwiBdsPasteLink_(pf.getId(), c.send.paste[0], pw.doc);
      link = pasteLink;
      if (canMark) { try { nwiFsUpdate_(key, null, function (v) { var hit = nwiBdsFind_(v, c.id); if (!hit || hit.pasted) return 0; hit.pasted = true; hit.pasteLink = pasteLink; hit.u = Date.now(); return 1; }); } catch (e) { /* kept on the sent mark below */ } }
    }
  }
  var w = nwiBdsAdd_(mainFile.getId(), c.send.paras, { now: now, tz: tz, day: c.day || null, link: link, mark: 'nw-app:' + c.id });
  return { id: mainFile.getId(), title: mainFile.getName(), pasteLink: pasteLink, skipped: w.skipped };
}
// This month's Pastes doc, made on first use in the Brain Dump's folder (as nwDumpPasteDoc does).
function nwiBdsPasteDoc_(now, tz, mainFile) {
  var name = 'Brain Dump Pastes ' + Utilities.formatDate(now, tz, 'MMM yyyy'), it = DriveApp.getFilesByName(name);
  while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === 'application/vnd.google-apps.document' && !f.isTrashed()) return f; }
  var made = DriveApp.getFileById(DocumentApp.create(name).getId());
  try { var ps = mainFile.getParents(); if (ps.hasNext()) made.moveTo(ps.next()); } catch (e) { /* stays in My Drive */ }
  nwiLog_('brain dump lines', '', '', '', 'made "' + name + '"');
  return made;
}
// The link to the paste's own heading (Google Docs opens it there), when exactly one heading has its words; else the doc itself.
function nwiBdsPasteLink_(id, headText, doc) {
  var d = doc;
  try { d = nwiDocsGet_(id); } catch (e) { /* the copy read before the write */ }
  var hits = nwiDocsParas_(d).filter(function (p) { return p.text === headText && p.headingId; });
  return 'https://docs.google.com/document/d/' + id + '/edit' + (hits.length === 1 ? '#heading=' + hits[0].headingId : '');
}

// ── The Google Docs API, as the app uses it ──
var NWI_DOCS_FIELDS = 'revisionId,title,namedRanges,body/content(startIndex,endIndex,paragraph(paragraphStyle(namedStyleType,headingId),elements(textRun(content))))';
function nwiDocsGet_(id) {
  var base = 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(id), h = { Authorization: 'Bearer ' + nwiToken_() };
  var r = UrlFetchApp.fetch(base + '?fields=' + encodeURIComponent(NWI_DOCS_FIELDS), { headers: h, muteHttpExceptions: true });
  if (r.getResponseCode() === 400) r = UrlFetchApp.fetch(base, { headers: h, muteHttpExceptions: true }); // the field list refused: the whole doc
  if (r.getResponseCode() >= 300) throw new Error('Docs read ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 600));
  return JSON.parse(r.getContentText());
}
// Top-level paragraphs: { start, end, text (without its newline), heading (named style), headingId }.
function nwiDocsParas_(doc) {
  return (((doc && doc.body) || {}).content || []).filter(function (el) { return el.paragraph; }).map(function (el) {
    var st = el.paragraph.paragraphStyle || {};
    return { start: el.startIndex, end: el.endIndex, heading: st.namedStyleType || '', headingId: st.headingId || null,
      text: (el.paragraph.elements || []).map(function (e) { return (e.textRun && e.textRun.content) || ''; }).join('').replace(/\n$/, '') };
  });
}
// What to write and where, exactly as nwDumpPlan / nwDumpPlanBase in index.html.
function nwiBdsPlan_(doc, paras, now, tz, day, look) {
  var ps = nwiDocsParas_(doc), isHead = function (p) { return /^HEADING_/.test(p.heading); };
  var body = paras.join('\n') + '\n', plan = null;
  var normal = function (at) { return [
    { insertText: { location: { index: at }, text: body } },
    { updateParagraphStyle: { range: { startIndex: at, endIndex: at + body.length }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } }]; };
  if (day) {
    var dayHead = Utilities.formatDate(new Date(day + 'T12:00:00Z'), 'UTC', 'EEEE, MMM d, yyyy');
    var hit = ps.filter(function (p) { return isHead(p) && p.text.trim() === dayHead; })[0];
    if (hit) plan = { bodyStart: hit.end, requests: normal(hit.end) };
  }
  if (!plan) {
    var head = Utilities.formatDate(now, tz, 'EEEE, MMM d, yyyy'), first = ps.filter(isHead)[0];
    if (first && first.text.trim() === head) plan = { bodyStart: first.end, requests: normal(first.end) };
    else {
      var text = head + '\n' + body;
      plan = { bodyStart: 1 + head.length + 1, requests: [
        { insertText: { location: { index: 1 }, text: text } },
        { updateParagraphStyle: { range: { startIndex: 1, endIndex: 1 + head.length + 1 }, paragraphStyle: { namedStyleType: 'HEADING_1' }, fields: 'namedStyleType' } },
        { updateParagraphStyle: { range: { startIndex: 1 + head.length + 1, endIndex: 1 + text.length }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } }] };
    }
  }
  var start = plan.bodyStart, firstLen = paras[0].length;
  if (look && look.firstHeading) plan.requests.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: start + firstLen + 1 }, paragraphStyle: { namedStyleType: look.firstHeading }, fields: 'namedStyleType' } });
  if (look && look.link) plan.requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: start + firstLen }, textStyle: { link: { url: look.link } }, fields: 'link' } });
  if (look && look.mark) plan.requests.push({ createNamedRange: { name: look.mark, range: { startIndex: start, endIndex: start + body.length - 1 } } });
  return plan;
}
// Reads fresh, then writes with requiredRevisionId; a doc that changed in between is read again (up to 3 tries). Nothing is written
// when the marker is there or every paragraph is already in the doc. Returns { skipped, doc }.
function nwiBdsAdd_(id, paras, o) {
  for (var tries = 0; tries < 3; tries++) {
    var doc = nwiDocsGet_(id);
    if (o.mark && doc.namedRanges && doc.namedRanges[o.mark]) return { skipped: true, doc: doc };
    var have = {};
    nwiDocsParas_(doc).forEach(function (p) { have[p.text] = 1; });
    if (paras.every(function (x) { return have[x]; })) return { skipped: true, doc: doc };
    var plan = nwiBdsPlan_(doc, paras, o.now, o.tz, o.day, { firstHeading: o.firstHeading, link: o.link, mark: o.mark });
    var r = UrlFetchApp.fetch('https://docs.googleapis.com/v1/documents/' + encodeURIComponent(id) + ':batchUpdate', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + nwiToken_() },
      payload: JSON.stringify({ requests: plan.requests, writeControl: { requiredRevisionId: doc.revisionId } })
    });
    var code = r.getResponseCode();
    if (code < 300) return { skipped: false, doc: doc };
    if (code === 400 && /revision|precondition/i.test(r.getContentText())) continue;
    throw new Error('Docs write ' + code + ': ' + r.getContentText().slice(0, 200));
  }
  throw new Error('the Brain Dump changed while writing, three times; tried again next run');
}

// A capture without a usable `send`: marked sent when its words are already in the Brain Dump of its month (or this month), checked at
// most every 6 hours per capture. Never written.
function nwiBdsAppLook_(key, c) {
  var looked = {};
  try { looked = JSON.parse(nwiProp_('BD_APP_LOOKED') || '{}'); } catch (e) { looked = {}; }
  if (looked[c.id] && Date.now() - looked[c.id] < 6 * 3600000) return false;
  looked[c.id] = Date.now();
  var ids = Object.keys(looked).sort(function (a, b) { return looked[a] - looked[b]; });
  while (ids.length > 100) delete looked[ids.shift()];
  PropertiesService.getScriptProperties().setProperty('BD_APP_LOOKED', JSON.stringify(looked));
  var norm = function (x) { return String(x || '').replace(/[\s\u000b]+/g, ' ').trim(); };
  var words = norm(c.text);
  if (words.length < 12) return false; // too short to tell it apart from other lines
  var when = new Date(c.happenedAt || c.at), seen = {}, found = null;
  [when, new Date()].forEach(function (d) {
    if (found) return;
    nwiBrainDumpParts_(d).forEach(function (p) {
      if (found || seen[p.file.getId()]) return;
      seen[p.file.getId()] = 1;
      var text = norm(DocumentApp.openById(p.file.getId()).getBody().getText());
      if (text.indexOf(words) >= 0) found = p;
    });
  });
  if (!found) return false;
  var n = 0;
  try {
    n = nwiFsUpdate_(key, null, function (v) {
      var hit = nwiBdsFind_(v, c.id);
      if (!hit || hit.deleted || hit.status !== 'device' || hit.dev !== c.dev) return 0;
      hit.status = 'sent'; hit.sentAt = new Date().toISOString(); hit.sentBy = NWI_BDS_DEV; hit.foundInDoc = true;
      hit.sentDoc = { id: found.file.getId(), title: found.name }; delete hit.send; hit.u = Date.now();
      return 1;
    });
  } catch (e) { if (!e.permanent) throw e; }
  if (n) nwiLog_('brain dump lines', '', '', '', 'app entry ' + c.id + ' was already in "' + found.name + '": marked sent, not written again');
  return !!n;
}

// ── Monthly docs and their parts (Dec 18, 2026; his ask: "can we make it such that a new doc is automatically created for me?") ──
// On every run: this month's "Brain Dump <Mon yyyy>" is made when it is missing; the next part ("… part 2", "… part 3") is started
// when the newest part has BD_PART_CHARS (400,000) characters or more, so each part stays small enough to download and add to a
// project; and next month's doc is made a day and a half before the month starts (so a device in a time zone ahead of his finds
// it). New docs go in the folder of the newest Brain Dump. Text already written is never moved. Returns the names made.
var NWI_BD_PART_CHARS = 400000;
function nwiBdEnsureDocs_() {
  var made = [];
  if (String(nwiProp_('BD_NEW_DOCS') || 'true') === 'false') return made;
  var now = new Date(), limit = Number(nwiProp_('BD_PART_CHARS')) || NWI_BD_PART_CHARS;
  var parts = nwiBrainDumpParts_(now), folder = nwiBdFolder_(now, parts);
  var make = function (name) {
    var f = DriveApp.getFileById(DocumentApp.create(name).getId());
    if (folder) { try { f.moveTo(folder); } catch (e) { /* stays in My Drive */ } }
    made.push(name);
    nwiLog_('brain dump docs', '', '', '', 'made "' + name + '"');
    return f;
  };
  if (!parts.length) make(nwiBdBase_(now));
  else {
    var last = parts[parts.length - 1], size = nwiBdSize_(last.file);
    if (size >= limit) make(nwiBdBase_(now) + ' part ' + (last.part + 1));
  }
  var ahead = new Date(now.getTime() + 36 * 3600000);
  if (nwiFmt_(ahead, 'yyyy_MM') !== nwiFmt_(now, 'yyyy_MM') && !nwiBrainDumpParts_(ahead).length) make(nwiBdBase_(ahead));
  return made;
}
// The folder of the newest Brain Dump (this month's, else the last 3 months'), or null (My Drive).
function nwiBdFolder_(now, parts) {
  for (var k = 0; k < 4; k++) {
    var ps = k ? nwiBrainDumpParts_(new Date(now.getFullYear(), now.getMonth() - k, 15)) : parts;
    if (ps.length) { try { var it = ps[ps.length - 1].file.getParents(); if (it.hasNext()) return it.next(); } catch (e) { /* none */ } }
  }
  return null;
}
// A doc's size in characters, read again only when the doc changed since the last look.
function nwiBdSize_(file) {
  var id = file.getId(), upd = 0, c = {};
  try { upd = file.getLastUpdated().getTime(); } catch (e) { upd = 0; }
  try { c = JSON.parse(nwiProp_('BD_SIZE_SEEN') || '{}'); } catch (e) { c = {}; }
  if (c.id === id && upd && c.upd === upd) return c.len;
  var len = DocumentApp.openById(id).getBody().getText().length;
  PropertiesService.getScriptProperties().setProperty('BD_SIZE_SEEN', JSON.stringify({ id: id, upd: upd, len: len }));
  return len;
}
