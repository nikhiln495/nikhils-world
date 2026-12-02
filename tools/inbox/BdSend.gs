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

var NWI_BDS_DEV = 'NW Inbox';
var NWI_BDS_PASTE_LINES = 12, NWI_BDS_PASTE_CHARS = 1500; // the app's D_PASTE_LINES and D_PASTE_CHARS

// Run by hand from the editor: sends every waiting NW Inbox line now.
function sendBrainDumpLinesNow() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) { nwiLog_('brain dump lines', '', '', '', 'not run: another run is going'); return 'another run is going; try again in a minute'; }
  try { var r = nwiBdSendRun_(); return 'sent ' + r.sent + (r.left ? ', left for the app ' + r.left : '') + (r.problems.length ? '; ' + r.problems.join('; ') : ''); }
  finally { lock.releaseLock(); }
}

// Returns { sent, left, problems }. Never throws: a problem is logged and the capture waits for the next run (or the app).
function nwiBdSendRun_() {
  var out = { sent: 0, left: 0, problems: [] };
  if (String(nwiProp_('BD_SEND_ENABLED') || 'true') === 'false') return out;
  var now = new Date(), doc = null, docTried = false;
  var months = [nwiFmt_(now, 'yyyy_MM'), nwiFmt_(new Date(now.getTime() - 31 * 86400000), 'yyyy_MM')];
  months.forEach(function (mk) {
    if (NWI_DEADLINE && Date.now() > NWI_DEADLINE) return;
    var key = 'dump:captures:' + mk, v;
    try { v = nwiFsValue_(key); } catch (e) { out.problems.push(key + ': ' + e.message); return; }
    var todo = ((v && v.entries) || []).filter(function (c) {
      return c && c.id && !c.deleted && c.status === 'device' && (!c.dev || c.dev === NWI_BDS_DEV) && !/(^|\s)confidential:/i.test(String(c.tag || ''));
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
  if (out.sent || out.problems.length) nwiLog_('brain dump lines', '', '', '', 'sent ' + out.sent + ' NW Inbox line' + (out.sent === 1 ? '' : 's') + ' to the Brain Dump' + (out.left ? '; left for the app ' + out.left : '') + (out.problems.length ? '; problems: ' + out.problems.join('; ') : ''));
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
    if (!hit || hit.deleted || hit.status !== 'device' || (hit.dev && hit.dev !== NWI_BDS_DEV)) return 0;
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
