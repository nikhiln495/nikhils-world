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
    var said = 'sent ' + r.sent + ' NW Inbox lines and ' + r.app + ' app entries' + (r.left ? ', left for the app ' + r.left : '') + (r.made && r.made.length ? '; made ' + r.made.join(', ') : '') +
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
  var currentMonth = nwiFmt_(now, 'yyyy_MM'), ym = currentMonth.split('_');
  // Calendar months, not 31 elapsed days (Dec 1 minus 31 days skips November, stranding its last unfinished delivery).
  var months = [currentMonth, nwiFmt_(new Date(Date.UTC(Number(ym[0]), Number(ym[1]) - 2, 15, 12)), 'yyyy_MM')];
  months.forEach(function (mk) {
    if (NWI_DEADLINE && Date.now() > NWI_DEADLINE) return;
    var key = 'dump:captures:' + mk, v;
    try {
      v = nwiFsValue_(key);
      if (!v) { var raw = nwiFsGet_(nwiFsId_(key)); if (raw && raw.fields && raw.fields.split) throw new Error('its pieces could not be read; its entries wait for the app'); }
    } catch (e) { out.problems.push(key + ': ' + e.message); return; }
    var todo = ((v && v.entries) || []).filter(function (c) {
      return c && c.id && !c.deleted && c.status === 'device' && !c.madeOn && !c.delivery && (!c.dev || c.dev === NWI_BDS_DEV) && !/(^|\s)confidential:/i.test(String(c.tag || ''));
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
  // DONE stays the last thing on the line (index.html, nwDumpShape); so does ADDRESSED on a worry (Dec 21, 2026). Since Dec 26, 2026 every way to say it: "(done)", "done", "- finished", a
  // check mark. With the stamp behind it the hourly run read the line as still open.
  var worry = /(?:^|\s)worry:/.test(c.tag || '') && !/(?:^|\s)task:/.test(c.tag || '');
  var m = /^([\s\S]*?)(\s+-\s*DONE)$/.exec(body) || (worry ? /^([\s\S]*?)(\s+-\s*ADDRESSED)$/.exec(body) : null);
  var d = m ? null : typeof nwcDoneMark_ === 'function' ? nwcDoneMark_(body) : null, at = m ? m[1].length : d && !d.top ? d.head.length : -1;
  return at > 0 ? body.slice(0, at) + ' ' + sfx + body.slice(at) : body + ' ' + sfx;
}

// Claims, writes and marks one capture. Returns true when it is now in the Brain Dump and marked sent.
function nwiBdsSendOne_(key, c, para, doc) {
  // Dec 26, 2026: the claim keeps the Doc the line goes to (a run stopped on December 31 wrote it into January's Doc again), and the words are looked at again before it is called sent: what he
  // changed in between waits for the next run, which puts his new words into that same line.
  var mine = false, to = null, at = '', same = function (hit) { return !hit || hit.text === undefined || c.text === undefined || String(hit.text) === String(c.text) && String(hit.tag || '') === String(c.tag || ''); };
  nwiFsUpdate_(key, null, function (v) {
    var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0];
    mine = false; to = (hit && hit.sendTo) || null;
    if (!hit || hit.deleted || hit.status !== 'device' || hit.madeOn || hit.delivery || (hit.dev && hit.dev !== NWI_BDS_DEV) || !same(hit)) return 0;
    mine = true;
    if (hit.dev === NWI_BDS_DEV) return 0; // claimed in an earlier run: nothing to write; the steps below finish it
    hit.dev = NWI_BDS_DEV; hit.claimedAt = new Date().toISOString(); hit.u = Date.now(); to = hit.sendTo = { id: doc.getId(), title: doc.getName() };
    return 1;
  });
  if (!mine) return false;
  // A Doc handle is closed by its own save, so each line gets a fresh one (Dec 22, 2026: a second waiting line failed as "Document is closed").
  at = (to && to.id) || doc.getId();
  try { nwiBdsWrite_(DocumentApp.openById(at), c, para); }
  catch (e) {
    // Give the claim back, so the app (or the next run) can send it.
    try { nwiFsUpdate_(key, null, function (v) { var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0]; if (!hit || hit.dev !== NWI_BDS_DEV || hit.status !== 'device') return 0; delete hit.dev; delete hit.claimedAt; if (at === doc.getId()) delete hit.sendTo; hit.u = Date.now(); return 1; }); } catch (x) { /* it stays claimed; the next run finishes it */ }
    throw e;
  }
  nwiFsUpdate_(key, null, function (v) {
    var hit = ((v && v.entries) || []).filter(function (x) { return x && x.id === c.id; })[0];
    if (!hit || hit.status === 'sent') return 0;
    if (!same(hit)) { mine = false; return 0; }
    hit.status = 'sent'; hit.sentAt = new Date().toISOString(); hit.sentParas = [para]; hit.sentDoc = { id: at, title: (to && to.title) || doc.getName() }; delete hit.sendTo; hit.u = Date.now();
    return 1;
  });
  return mine;
}

// The line is there from a run that was stopped, and he changed the words since: his new words go into it. True when something was written.
function nwiBdsPara_(range) { var el = range.getRange().getRangeElements()[0].getElement(); return el.getType && el.getType() === DocumentApp.ElementType.TEXT ? el.getParent() : el; }
// How many lines with these words have a mark, of the app or of this script.
function nwiBdsTwins_(doc, para) {
  try { return doc.getNamedRanges().filter(function (r) { try { return /^nw-(?:app|cap):/.test(r.getName()) && nwiBdsPara_(r).getText() === para; } catch (e) { return false; } }).length; } catch (e) { return 0; }
}
function nwiBdsAgain_(range, para) {
  try {
    var p = nwiBdsPara_(range);
    if (!p || !p.getText || p.getText() === para || !p.setText) return false;
    p.setText(para); return true;
  } catch (e) { return false; }
}
// The line under its day's heading (else under today's heading at the top, made if missing), as nwDumpPlan in index.html does.
function nwiBdsWrite_(doc, c, para) {
  var mark = 'nw-cap:' + c.id;
  // It is there when its own mark is there. The same words of another entry, with a mark of its own, are no proof (Dec 26, 2026: such a line was called sent and never written). The same words
  // without any mark are this line: a device wrote it at the same moment.
  var marks = null; try { marks = doc.getNamedRanges(mark); } catch (e) { marks = null; }
  if (marks && marks.length) { if (nwiBdsAgain_(marks[0], para)) doc.saveAndClose(); return; }
  var body = doc.getBody(), paras = body.getParagraphs();
  var same = paras.filter(function (p) { return p.getText() === para; }).length;
  if (same && same > nwiBdsTwins_(doc, para)) return;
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
// `sig` is the capture's text, tag, time, words, cascade and grouping as one JSON string, so a `send` made before an edit is never
// used. When a capture has waited BD_APP_WAIT_MINUTES (5) since it last changed, the NW Inbox sends it, the way the app does
// (nwDumpSendWaiting and nwDumpPlan in index.html), through the Google Docs API with the same requests:
//   1. claims it: `dev` becomes "NW Inbox" and `madeOn` keeps the device that made it. The conditional write also pins `delivery`:
//      the signature, exact paragraphs and destination Docs. An existing pending delivery is adopted, never rerouted;
//   2. a paste (over 12 lines or 1,500 characters) goes in full to the highest part of "Brain Dump Pastes <Mon yyyy>" (made in the Brain Dump's folder if
//      missing) under its own heading, and the Brain Dump gets its pointer line, linked to that heading;
//   3. the lines go under the capture's day heading when the doc has it, else under today's heading at the top (made if missing), in
//      the highest part of the month's Brain Dump, in the device's time zone; with a hidden named range "nw-app:<id>" (not "nw-cap:",
//      so the Consolidator still reads the line like any line the app wrote). The paste has "nw-app-paste:<id>". Only that identity
//      marker with those exact words proves a retry. A later revision replaces the exact earlier marked paragraphs from its receipt.
//      The atomic batch fails if the Doc changed since it was read, so it is read again (up to 3 tries);
//   4. completes the receipt and marks it sent only while its current signature is still the delivered signature. A newer edit and
//      its send remain pending, with the delivered snapshot as the baseline for the next run. No newer edit is discarded.
// If a write fails, the claim is given back but the immutable pending receipt stays for the next try. A capture without a usable send
// is never newly written; only a same-id marker plus its exact current paragraph can prove an older delivery. A manual text match
// alone cannot. A capture list in pieces is written the app's way (Sort.gs, nwiFsCommitSplit_); one that cannot be read or written is left
// for the app, with a log message: the Inbox cannot safely save its receipt.
var NWI_BDS_APP_WAIT_MIN = 5;
// The same string as index.html's nwCapSendSig.
function nwiBdsSig_(c) {
  var tags = String(c.tag || '').split(/\s+/).filter(Boolean);
  return JSON.stringify([String(c.text || ''), c.tag || '', c.happenedAt || c.at || '', c.words || '', !!c.cascade, c.taskSplit === 'one' && ['task:', 'worry:', 'wins:'].some(function (t) { return tags.indexOf(t) >= 0; })]);
}
// 'send' (it has a current `send`), 'look' (no usable `send`: only checked for being in the doc already), or '' (not now).
function nwiBdsAppWaiting_(c, now) {
  if (!c || !c.id || c.deleted || c.status !== 'device' || !c.dev) return '';
  if (/(^|\s)confidential:/i.test(String(c.tag || ''))) return '';
  var usable = function () { return nwiBdsUsable_(c); };
  // Claimed in an earlier run that stopped before it was marked sent: finished now (the doc check keeps it from being written twice).
  // Changed in the app after it was claimed (its `send` no longer matches): given back to the device that saved it.
  var pending = c.delivery && !c.delivery.done;
  if (c.dev === NWI_BDS_DEV) return !c.madeOn ? '' : pending || usable() ? 'resume' : 'giveback';
  var last = Math.max(Number(c.u) || 0, Date.parse(c.at) || 0, Date.parse(c.happenedAt) || 0);
  var set = nwiProp_('BD_APP_WAIT_MINUTES'), wait = set == null || String(set).trim() === '' ? NaN : Number(set);
  if (!(wait >= 0)) wait = NWI_BDS_APP_WAIT_MIN;
  if (now.getTime() - last < wait * 60000) return '';
  return pending ? 'resume' : usable() ? 'send' : 'look';
}
function nwiBdsUsable_(c) {
  var s = c && c.send;
  return !!s && s.sig === nwiBdsSig_(c) && Array.isArray(s.paras) && s.paras.length && s.paras.every(function (x) { return typeof x === 'string' && x; });
}
function nwiBdsFind_(list, id) { return ((list && list.entries) || []).filter(function (x) { return x && x.id === id; })[0]; }
// A time zone Apps Script knows, else the script's own.
function nwiBdsTz_(tz) {
  if (!tz) return nwiTz_();
  try { Utilities.formatDate(new Date(), tz, 'yyyy'); return tz; } catch (e) { return nwiTz_(); }
}
// A delivery is pinned before either Doc is written. A retry completes that same snapshot in those same Docs, even after a
// month/part change. Its completed snapshot is also the exact baseline for a later edit; the capture id alone is not a revision.
function nwiBdsDelivery_(c, now, tz) {
  if (c.delivery && !c.delivery.done) return JSON.parse(JSON.stringify(c.delivery));
  var prev = c.delivery || {}, target = prev.doc || c.sentDoc || nwiBdsFindMarkedDoc_(c, now, tz, 'nw-app:' + c.id);
  if (!target) {
    var parts = nwiBrainDumpParts_(now, tz);
    if (!parts.length) return null;
    var last = parts[parts.length - 1]; target = { id: last.file.getId(), title: last.name };
  }
  var d = { sig: c.send.sig, doc: target, paras: c.send.paras.slice(), paste: c.send.paste ? c.send.paste.slice() : null, tz: tz, day: c.day || null };
  if (prev.paras || c.sentParas) d.previousParas = (prev.paras || c.sentParas).slice();
  if (prev.paste || prev.previousPaste) d.previousPaste = (prev.paste || prev.previousPaste).slice();
  if (prev.pasteDoc) d.pasteDoc = prev.pasteDoc;
  if (d.paste && !d.pasteDoc) {
    var pd = nwiBdsFindMarkedDoc_(c, now, tz, 'nw-app-paste:' + c.id, true);
    if (!pd && c.pasteLink) { var m = /\/document\/d\/([^/]+)/.exec(c.pasteLink); if (m) pd = { id: m[1], title: '' }; }
    if (!pd) { var pf = nwiBdsPasteDoc_(now, tz, DriveApp.getFileById(target.id)); pd = { id: pf.getId(), title: pf.getName() }; }
    d.pasteDoc = pd;
  }
  return d;
}
// Recover a receipt lost by an older device's whole-capture save. Identity markers, not matching words, prove delivery.
function nwiBdsFindMarkedDoc_(c, now, tz, mark, paste) {
  var seen = {}, found = null, dates = [now, new Date(c.at || c.happenedAt)], months = {};
  dates.forEach(function (when) {
    var month = Utilities.formatDate(when, tz, 'yyyy_MM');
    if (months[month]) return;
    months[month] = true;
    var files = nwiBrainDumpParts_(when, tz, paste);
    files.forEach(function (p) {
      var id = p.file.getId(); if (seen[id]) return; seen[id] = true;
      var doc = nwiDocsGet_(id, 'title,namedRanges');
      if (doc.namedRanges && doc.namedRanges[mark]) {
        if (found && found.id !== id) throw new Error('capture ' + c.id + ' has markers in more than one Doc; left for review');
        found = { id: id, title: p.name };
      }
    });
  });
  return found;
}

// A claim includes both destinations. Never finish a newer claim just because the main Doc is the same.
function nwiBdsSameDelivery_(a, b) {
  return a && !a.done && a.sig === b.sig && a.doc.id === b.doc.id && (a.pasteDoc || {}).id === (b.pasteDoc || {}).id &&
    JSON.stringify(a.paras) === JSON.stringify(b.paras) && JSON.stringify(a.paste) === JSON.stringify(b.paste);
}
// Sends one app capture. An unwritable list is left for the app: writing without a durable receipt could lose edits or duplicate.
function nwiBdsAppOne_(key, c, why) {
  if (why === 'look') return nwiBdsAppLook_(key, c);
  if (why === 'giveback') { nwiBdsUnclaim_(key, c.id, c.madeOn); return false; }
  var now = new Date(), tz = nwiBdsTz_((c.delivery && !c.delivery.done ? c.delivery : c.send).tz), dev = c.dev === NWI_BDS_DEV ? c.madeOn : c.dev;
  var delivery = nwiBdsDelivery_(c, now, tz), claimed = false;
  if (!delivery) { nwiLog_('brain dump lines', '', '', '', 'app entry ' + c.id + ' left for its device: no doc named "' + nwiBdBase_(now, tz) + '"'); return false; }
  try {
    nwiFsUpdate_(key, null, function (v) {
      var hit = nwiBdsFind_(v, c.id);
      claimed = false;
      if (!hit || hit.deleted || hit.status !== 'device' || /(^|\s)confidential:/i.test(String(hit.tag || '')) || (hit.dev !== dev && !(hit.dev === NWI_BDS_DEV && hit.madeOn === dev))) return 0;
      if (hit.delivery && !hit.delivery.done) delivery = JSON.parse(JSON.stringify(hit.delivery));
      else if (!nwiBdsUsable_(hit) || hit.send.sig !== delivery.sig) return 0;
      hit.delivery = JSON.parse(JSON.stringify(delivery));
      hit.madeOn = dev; hit.dev = NWI_BDS_DEV; hit.claimedAt = now.toISOString(); hit.u = Date.now();
      claimed = true;
      return 1;
    });
  } catch (e) {
    if (!e.permanent) throw e;
    nwiLog_('brain dump lines', '', '', '', 'app entry ' + c.id + ' left for its device: its capture list cannot save a delivery receipt (' + e.message + ')');
    return false;
  }
  if (!claimed) return false;
  var w;
  try { w = nwiBdsAppWrite_(key, c.id, delivery, now); }
  catch (e) {
    nwiBdsUnclaim_(key, c.id, dev, delivery);
    throw e;
  }
  if (!w) { nwiBdsUnclaim_(key, c.id, dev, delivery); return false; }
  var sent = false;
  nwiFsUpdate_(key, null, function (v) {
    var hit = nwiBdsFind_(v, c.id);
    sent = false;
    if (!hit || hit.deleted || hit.status !== 'device' || hit.dev !== NWI_BDS_DEV || hit.madeOn !== dev || !nwiBdsSameDelivery_(hit.delivery, delivery) || /(^|\s)confidential:/i.test(String(hit.tag || ''))) return 0;
    hit.delivery.done = true; delete hit.delivery.previousParas;
    if (hit.delivery.paste) delete hit.delivery.previousPaste;
    hit.sentBy = NWI_BDS_DEV;
    if (delivery.paste) delete hit.sentParas; else hit.sentParas = delivery.paras.slice();
    hit.sentDoc = { id: w.id, title: w.title };
    if (w.pasteLink) { hit.pasted = true; hit.pasteLink = w.pasteLink; }
    else { delete hit.pasted; delete hit.pasteLink; }
    if (nwiBdsSig_(hit) === delivery.sig) {
      hit.status = 'sent'; hit.sentAt = new Date().toISOString(); delete hit.send; sent = true;
    } else {
      // The Doc has the pinned snapshot, not this later edit. Keep the edit pending, its send and its exact Doc baseline.
      hit.dev = dev; delete hit.madeOn; delete hit.claimedAt;
    }
    hit.u = Date.now();
    return 1;
  });
  return sent;
}
function nwiBdsUnclaim_(key, id, dev, delivery) {
  try { nwiFsUpdate_(key, null, function (v) { var hit = nwiBdsFind_(v, id); if (!hit || hit.dev !== NWI_BDS_DEV || hit.status !== 'device' || hit.madeOn !== dev || delivery && !nwiBdsSameDelivery_(hit.delivery, delivery)) return 0; hit.dev = dev; delete hit.madeOn; delete hit.claimedAt; hit.u = Date.now(); return 1; }); } catch (x) { /* next run */ }
}

// Writes only the pinned snapshot. A delete, confidentiality change or replaced claim is checked again before each Docs write.
function nwiBdsAppWrite_(key, id, delivery, now) {
  var canWrite = function () {
    var hit = nwiBdsFind_(nwiFsValue_(key), id);
    return hit && !hit.deleted && hit.status === 'device' && hit.dev === NWI_BDS_DEV && nwiBdsSameDelivery_(hit.delivery, delivery) && !/(^|\s)confidential:/i.test(String(hit.tag || ''));
  };
  var pasteLink = null;
  if (delivery.paste && delivery.paste.length) {
    var pw = nwiBdsAdd_(delivery.pasteDoc.id, delivery.paste, { now: now, tz: delivery.tz, firstHeading: 'HEADING_3', mark: 'nw-app-paste:' + id, previousParas: delivery.previousPaste, beforeWrite: canWrite });
    if (pw.cancelled) return null;
    pasteLink = nwiBdsPasteLink_(delivery.pasteDoc.id, delivery.paste[0], pw.doc);
  }
  var w = nwiBdsAdd_(delivery.doc.id, delivery.paras, { now: now, tz: delivery.tz, day: delivery.day || null, link: pasteLink, mark: 'nw-app:' + id, previousParas: delivery.previousParas, beforeWrite: canWrite });
  if (w.cancelled) return null;
  return { id: delivery.doc.id, title: delivery.doc.title, pasteLink: pasteLink, skipped: w.skipped };
}
// Start the next part on the regular check and when a new delivery needs one (possibly in the device's month).
// An existing receipt or marker wins before this function is called, even when its part is full.
function nwiBdsPasteDoc_(now, tz, mainFile, parts, madeNames) {
  parts = parts || nwiBrainDumpParts_(now, tz, true);
  var last = parts[parts.length - 1], name = nwiBdBase_(now, tz, true);
  if (last && (nwiBdSize_(last.file, true) < (Number(nwiProp_('BD_PART_CHARS')) || NWI_BD_PART_CHARS) || nwiProp_('BD_NEW_DOCS') === 'false')) return last.file;
  if (nwiProp_('BD_NEW_DOCS') === 'false') throw new Error('No Pastes doc yet. BD_NEW_DOCS is off.');
  if (last) {
    if (last.part >= NWI_BD_PARTS_MAX) throw new Error('Too many parts of ' + name);
    name += ' part ' + (last.part + 1);
  }
  var made = DriveApp.getFileById(DocumentApp.create(name).getId());
  try { var ps = mainFile.getParents(); if (ps.hasNext()) made.moveTo(ps.next()); } catch (e) { /* stays in My Drive */ }
  if (madeNames) madeNames.push(name); else nwiSet_('BD_DOCS_SEEN', '{}'); // first use may be after a check that found no Pastes Doc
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
function nwiDocsGet_(id, fields) {
  var base = 'https://docs.googleapis.com/v1/documents/' + encodeURIComponent(id), h = { Authorization: 'Bearer ' + nwiToken_() };
  var r = UrlFetchApp.fetch(base + '?fields=' + encodeURIComponent(fields || NWI_DOCS_FIELDS), { headers: h, muteHttpExceptions: true });
  if (r.getResponseCode() === 400) r = UrlFetchApp.fetch(base, { headers: h, muteHttpExceptions: true }); // the field list refused: the whole doc
  if (r.getResponseCode() >= 300) throw new Error('Docs read ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 600));
  return JSON.parse(r.getContentText());
}
// Top-level paragraphs: { start, end, text (without its newline), heading (named style), headingId }.
function nwiDocsParas_(doc) {
  return (((doc && doc.body) || {}).content || []).filter(function (el) { return el.paragraph; }).map(function (el) {
    var st = el.paragraph.paragraphStyle || {};
    var raw = (el.paragraph.elements || []).map(function (e) { return (e.textRun && e.textRun.content) || ''; }).join('');
    return { start: el.startIndex, end: el.endIndex, heading: st.namedStyleType || '', headingId: st.headingId || null,
      text: raw.replace(/\n$/, ''), plain: (el.paragraph.elements || []).every(function (e) { return !!e.textRun; }) && el.endIndex - el.startIndex === raw.length };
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
// A marker must be exactly one contiguous range of whole, plain paragraphs. Never infer capture identity from equal text.
function nwiBdsMarked_(doc, mark) {
  var set = doc.namedRanges && doc.namedRanges[mark];
  if (!set) return null;
  var ranges = [];
  (set.namedRanges || []).forEach(function (n) { ranges = ranges.concat(n.ranges || []); });
  if (ranges.length !== 1) throw new Error('capture marker ' + mark + ' is not one range; left for review');
  var r = ranges[0], ps = nwiDocsParas_(doc).filter(function (p) { return p.start >= r.startIndex && p.end - 1 <= r.endIndex; });
  if (!ps.length || ps[0].start !== r.startIndex || ps[ps.length - 1].end - 1 !== r.endIndex || ps.some(function (p, i) { return !p.plain || (i && ps[i - 1].end !== p.start); })) throw new Error('capture marker ' + mark + ' no longer covers only its paragraphs; left for review');
  return { start: r.startIndex, end: r.endIndex, text: ps.map(function (p) { return p.text; }).join('\n') };
}
function nwiBdsReplacePlan_(span, paras, o) {
  var text = paras.join('\n'), start = span.start, end = start + text.length;
  var requests = [
    { deleteNamedRange: { name: o.mark } },
    { deleteContentRange: { range: { startIndex: start, endIndex: span.end } } },
    { insertText: { location: { index: start }, text: text } },
    { updateParagraphStyle: { range: { startIndex: start, endIndex: end + 1 }, paragraphStyle: { namedStyleType: 'NORMAL_TEXT' }, fields: 'namedStyleType' } },
    { updateTextStyle: { range: { startIndex: start, endIndex: end }, textStyle: {}, fields: 'link' } }
  ];
  if (o.firstHeading) requests.push({ updateParagraphStyle: { range: { startIndex: start, endIndex: start + paras[0].length + 1 }, paragraphStyle: { namedStyleType: o.firstHeading }, fields: 'namedStyleType' } });
  if (o.link) requests.push({ updateTextStyle: { range: { startIndex: start, endIndex: start + paras[0].length }, textStyle: { link: { url: o.link } }, fields: 'link' } });
  requests.push({ createNamedRange: { name: o.mark, range: { startIndex: start, endIndex: end } } });
  return { requests: requests };
}
// Reads fresh and writes atomically with requiredRevisionId. Same id + same snapshot is a retry; a later snapshot replaces only
// the exact earlier words saved with its delivery receipt. Equal words belonging to another capture/day are always a new entry.
function nwiBdsAdd_(id, paras, o) {
  for (var tries = 0; tries < 3; tries++) {
    var doc = nwiDocsGet_(id);
    var marked = o.mark ? nwiBdsMarked_(doc, o.mark) : null, plan;
    if (marked) {
      if (marked.text === paras.join('\n')) return { skipped: true, doc: doc };
      if (!o.previousParas || marked.text !== o.previousParas.join('\n')) throw new Error('capture ' + o.mark + ' has different words in the Doc; left for review');
      plan = nwiBdsReplacePlan_(marked, paras, o);
    } else {
      if (o.previousParas) throw new Error('capture ' + o.mark + ' is missing its earlier marker; left for review');
      plan = nwiBdsPlan_(doc, paras, o.now, o.tz, o.day, { firstHeading: o.firstHeading, link: o.link, mark: o.mark });
    }
    if (o.beforeWrite && !o.beforeWrite()) return { cancelled: true, doc: doc };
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

// A capture without a usable send is never written. A same-id marker plus its exact current paragraph can prove an older delivery;
// words found elsewhere, including text added by hand, cannot identify a capture or prove that its latest edit was delivered.
function nwiBdsAppLook_(key, c) {
  var looked = {};
  try { looked = JSON.parse(nwiProp_('BD_APP_LOOKED') || '{}'); } catch (e) { looked = {}; }
  if (looked[c.id] && Date.now() - looked[c.id] < 6 * 3600000) return false;
  looked[c.id] = Date.now();
  var ids = Object.keys(looked).sort(function (a, b) { return looked[a] - looked[b]; });
  while (ids.length > 100) delete looked[ids.shift()];
  nwiPropPut_('BD_APP_LOOKED', JSON.stringify(looked));
  var para = nwiBdsLine_(c), sig = nwiBdsSig_(c);
  if (!para) return false;
  var found = nwiBdsFindMarkedDoc_(c, new Date(), nwiBdsTz_(c.send && c.send.tz), 'nw-app:' + c.id);
  if (!found) return false;
  var span = nwiBdsMarked_(nwiDocsGet_(found.id), 'nw-app:' + c.id);
  if (!span || span.text !== para) return false;
  var n = 0;
  try {
    n = nwiFsUpdate_(key, null, function (v) {
      var hit = nwiBdsFind_(v, c.id);
      if (!hit || hit.deleted || hit.status !== 'device' || hit.dev !== c.dev || nwiBdsSig_(hit) !== sig) return 0;
      hit.status = 'sent'; hit.sentAt = new Date().toISOString(); hit.sentBy = NWI_BDS_DEV; hit.foundInDoc = true;
      hit.sentDoc = { id: found.id, title: found.title }; hit.sentParas = [para]; delete hit.send; hit.u = Date.now();
      return 1;
    });
  } catch (e) { if (!e.permanent) throw e; }
  if (n) nwiLog_('brain dump lines', '', '', '', 'app entry ' + c.id + ' was already in "' + found.title + '": marked sent, not written again');
  return !!n;
}

// ── Monthly docs and their parts (Dec 18, 2026; his ask: "can we make it such that a new doc is automatically created for me?") ──
// On every run: this month's "Brain Dump <Mon yyyy>" is made when it is missing; the next part ("… part 2", "… part 3") is started
// when the newest part has BD_PART_CHARS (400,000) characters or more, so each part stays small enough to download and add to a
// project; and next month's doc is made a day and a half before the month starts (so a device in a time zone ahead of his finds
// it). New docs go in the folder of the newest Brain Dump. Text already written is never moved. Returns the names made.
var NWI_BD_PART_CHARS = 400000;
var NWI_BD_DOCS_MS = 55 * 60000;
function nwiBdEnsureDocs_() {
  var made = [];
  if (String(nwiProp_('BD_NEW_DOCS') || 'true') === 'false') return made;
  var now = new Date(), limit = Number(nwiProp_('BD_PART_CHARS')) || NWI_BD_PART_CHARS, month = nwiFmt_(now, 'yyyy_MM');
  // Dec 24, 2026: finding the month's parts by name took 1.9 s in every run. Once it knows the newest part, it only looks at that one's
  // size (read again when the doc changed), and at the names again after an hour or when the part is full.
  var known = nwiJson_('BD_DOCS_SEEN', {}) || {};
  var small = function (id, paste) { var f = DriveApp.getFileById(id); return !f.isTrashed() && nwiBdSize_(f, paste) < limit; };
  if (known.month === month && known.id && now.getTime() - known.at < NWI_BD_DOCS_MS) {
    try { if (small(known.id) && (known.paste === '' || known.paste && small(known.paste, true))) return made; } catch (e) { /* looked up by name below */ }
  }
  var parts = nwiBrainDumpParts_(now), folder = nwiBdFolder_(now, parts);
  var make = function (name) {
    var f = DriveApp.getFileById(DocumentApp.create(name).getId());
    if (folder) { try { f.moveTo(folder); } catch (e) { /* stays in My Drive */ } }
    made.push(name);
    nwiLog_('brain dump docs', '', '', '', 'made "' + name + '"');
    return f;
  };
  var last = parts[parts.length - 1], main = last ? last.file : make(nwiBdBase_(now));
  if (last && nwiBdSize_(main) >= limit) main = make(nwiBdBase_(now) + ' part ' + (last.part + 1));
  // Keep the first Pastes Doc on demand. Only an existing full one needs another part.
  var pastes = nwiBrainDumpParts_(now, null, true);
  var paste = pastes.length ? nwiBdsPasteDoc_(now, null, main, pastes, made) : null;
  if (!made.length) nwiSet_('BD_DOCS_SEEN', JSON.stringify({ month: month, id: main.getId(), paste: paste ? paste.getId() : '', at: now.getTime() }));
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
function nwiBdSize_(file, paste) {
  var key = paste ? 'BD_PASTE_SIZE_SEEN' : 'BD_SIZE_SEEN';
  var id = file.getId(), upd = 0, c = {};
  try { upd = file.getLastUpdated().getTime(); } catch (e) { upd = 0; }
  try { c = JSON.parse(nwiProp_(key) || '{}'); } catch (e) { c = {}; }
  if (c.id === id && upd && c.upd === upd) return c.len;
  var len = DocumentApp.openById(id).getBody().getText().length;
  nwiPropPut_(key, JSON.stringify({ id: id, upd: upd, len: len }));
  return len;
}
