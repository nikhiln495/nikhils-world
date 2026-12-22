// Backfill.gs (Nov 29, 2026): puts the voice memos that were transcribed before Sort.gs was installed into the Brain Dump
// and into the sort queue. Until Nov 28, 2026 the live script was the version from before Sort.gs, so the memos from Nov 16
// on were written into the transcript docs but never copied to the Brain Dump and never sorted.
//
// Run by hand, once: backfillVoiceMemos(). It does four things, in this order:
//   1. Adds the Drive file in NWI_BACKFILL_SORT_DONE to SORT_DONE. Its items were filed by hand, so sorting it again would
//      make duplicates. Its Brain Dump line is still added.
//   2. Reads every transcript doc in TRANSCRIPTS_DOC_IDS and makes a list of the recordings from BACKFILL_FROM on (Script
//      Property, default 2026-11-16), oldest first, saved as BACKFILL_INDEX. A recording's parts are one recording: Recly
//      "..._p001", "..._p002" (several "(voice memo" entries with the file name in the older format, "(continued, part n"
//      lines under one entry in the newer). A memo that starts with "work" or "private" is left out.
//   3. Handles the first recordings (see 4).
//   4. Every voice run after that (runVoiceInbox calls nwiBackfillStep_) handles the next ones, until the list is used up.
//      BACKFILL_CURSOR holds how far it got. The last log line is "backfill done".
// For each recording that still needs it:
//   (a) its Brain Dump line goes under that day's heading in that month's "Brain Dump <Mon yyyy>", in time order among the
//       voice lines of that day (the memo in full, or one pointer line when it is long: nwiBrainDumpText_ in Voice.gs),
//       and its file ids are added to VOICE_BD_WRITTEN;
//   (b) it is put in SORT_QUEUE, ready to be sorted at once (Sort.gs).
// A step is skipped when it was done already: (a) when every file of the recording is in VOICE_BD_WRITTEN, (b) when the
// recording (its key or any of its files) is in SORT_DONE or SORT_QUEUE. A recording with both done is skipped whole. So
// running it again, or starting the whole backfill again (delete BACKFILL_CURSOR), adds nothing twice.
// Limit each batch to eight recordings. One large recording can use SORT_QUEUE_MORE by itself.
//
// Script Properties (all optional): BACKFILL_FROM (default 2026-11-16). Written by the script: BACKFILL_INDEX_0.. (the list),
// BACKFILL_CURSOR (how far it got).

var NWI_BACKFILL_FROM = '2026-11-16';
var NWI_BACKFILL_SORT_DONE = ['1aHGONsGrOGFR8DZ4egWr8YMQHDCgqyYj']; // Nov 26, 3:45 PM: its items were filed by hand with other ids
var NWI_BACKFILL_QUEUE_MAX = 8;       // recordings waiting in SORT_QUEUE, at most
var NWI_BACKFILL_BATCH_BYTES = 7000;  // soft limit for each batch
var NWI_BD_NEARLY_FULL = 950000;      // characters; a Brain Dump past this gets pointer lines only

// Run by hand from the editor. Safe to run twice (it carries on from where it was; when it is done it says so).
function backfillVoiceMemos() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('A voice run is going; try again in a minute.'); return; }
  var cur;
  try {
    NWI_DEADLINE = Date.now() + NWI_RUN_BUDGET_MS;
    nwiRecMode_();
    nwiBackfillStart_();
    nwiBackfillStep_();
    cur = nwiJson_('BACKFILL_CURSOR', null);
  } finally { lock.releaseLock(); }
  Logger.log(cur && cur.done ? 'backfill done' :
    'Backfill: ' + (cur ? cur.n + ' of ' + cur.total : '0') + ' recordings handled. The voice timer (every 15 minutes) carries on until the log says "backfill done".');
  return cur;
}

function nwiBackfillStart_() {
  if (nwiJson_('BACKFILL_CURSOR', null)) return; // started: carry on
  var done = nwiGetList_('SORT_DONE'), added = 0;
  NWI_BACKFILL_SORT_DONE.forEach(function (id) { if (done.indexOf(id) < 0) { done.push(id); added++; } });
  if (added) nwiSetList_('SORT_DONE', done.slice(-NWI_LIST_KEEP));
  var from = nwiProp_('BACKFILL_FROM') || NWI_BACKFILL_FROM;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error('BACKFILL_FROM must look like 2026-11-16, not "' + from + '".');
  nwiLog_('backfill', '', '', '', 'backfill: reading the transcript docs from ' + from + (nwiSortCfg_('SORT_ENABLED') === 'false' ? ' (SORT_ENABLED is false: Brain Dump lines only, nothing is queued for sorting)' : ''));
  var scan = nwiBackfillScan_(from);
  nwiSetText_('BACKFILL_INDEX', JSON.stringify(scan.list));
  nwiSet_('BACKFILL_CURSOR', JSON.stringify({ n: 0, total: scan.list.length, from: from, startedAt: new Date().toISOString() }));
  nwiLog_('backfill', '', '', '', 'backfill: ' + scan.list.length + ' recordings found in ' + scan.docs + ' transcript doc(s) from ' + from +
    ' (left out: ' + scan.work + ' work, ' + scan.priv + ' private, ' + scan.empty + ' with no words, ' + scan.held + ' parts held: ' + (scan.held ? 'check filenames and part numbers' : 'file name unknown') + ')');
}

// ── Reading the transcript docs ──
// The spoken lines of one saved entry: no header, "Automatic draft", "[Section …]" or Source lines, and nothing from the
// "Acoustic observations" line up to the Source line (those are AI estimates, not words).
function nwiBackfillLines_(text) {
  var keep = [], skipping = false;
  String(text || '').split(/[\r\n\u000b]+/).forEach(function (l) {
    l = l.trim();
    if (/^Acoustic observations/.test(l)) { skipping = true; return; }
    if (/^Source audio:/.test(l)) { skipping = false; return; }
    if (!skipping) keep.push(l);
  });
  var spoken = nwiSortText_([keep.join('\n')]);
  return spoken ? spoken.split('\n') : [];
}
// A recording's key, the one the live script uses for SORT_QUEUE and SORT_DONE: the Recly base name ("<stamp>_<title>" without
// _p001), or the file id for any other file. Newer entries do not say the file name, so Drive is asked for it.
function nwiBackfillKey_(id, name) {
  if (!name) name = nwiBackfillName_(id);
  var part = nwiPartOf_(name);
  return part ? part.base : id;
}
function nwiBackfillName_(id) { try { return DriveApp.getFileById(id).getName() || ''; } catch (e) { return ''; } }
function nwiBackfillAt_(day, hhmm) {
  return Utilities.parseDate(day + ' ' + hhmm + ':00', nwiTz_(day), 'yyyy-MM-dd HH:mm:ss').toISOString();
}
// { list: [{ k: key, at: ISO recorded, ids: [file ids, in order] }, …] oldest first, docs, work, priv, empty }
function nwiBackfillScan_(from) {
  var recs = {}, order = [], docs = 0, held = 0;
  nwiTranscriptIds_().forEach(function (docId) {
    var doc;
    try { doc = DocumentApp.openById(docId); } catch (e) {
      nwiLog_('backfill', '', '', '', 'backfill: check access to transcript doc ' + docId + ' and repeat backfill.');
      throw e;
    }
    docs++;
    var paras = doc.getBody().getParagraphs(), day = null, cur = null;
    for (var i = 0; i < paras.length; i++) {
      var t = paras[i].getText(), head = t.indexOf('(voice memo, ') === 0, cont = t.indexOf('(continued, part ') === 0;
      if (!head && !cont) {
        if (t.length < 40 && /^\w{3}, \w{3} \d{1,2}, \d{4}$/.test(t.trim()) && nwiIsH1_(paras[i])) { day = nwiHeadingDateKey_(t); cur = null; }
        continue;
      }
      var m = /Source audio: https:\/\/drive\.google\.com\/file\/d\/([^\/\s]+)\/view\s*$/.exec(t);
      if (!m || !day || day < from) { cur = null; continue; }
      var id = m[1], nm = /auto-transcribed from ([^)\n]+)\)/.exec(t);
      var name = nm ? nm[1].trim() : nwiBackfillName_(id), part = nwiPartOf_(name);
      var header = /^(?:\(continued, part |\(voice memo, [^)\n]*, part )(\d+)\b/.exec(t);
      if (cont && !part) {
        if (cur && cur.noName) cur.nosort = true;
        nwiLog_(id, '', '', '', 'backfill: check the missing part filename in Drive, held for review');
        held++; continue;
      }
      var key = part ? part.base : id, n = part ? part.n : 1, rec = recs[key];
      if (!rec) {
        rec = recs[key] = { k: key, ids: [], nums: {}, byNumber: {}, noName: !name };
        order.push(key);
      }
      if (header && !part) rec.nosort = true;
      if ((header && Number(header[1]) !== n) || (cont && n === 1) || (rec.byNumber[n] && rec.byNumber[n] !== id)) rec.conflict = true;
      if (rec.ids.indexOf(id) < 0) rec.ids.push(id);
      rec.nums[id] = n; rec.byNumber[n] = id;
      // An orphan has a memo header too. Only the verified first part sets the date and privacy.
      if (n === 1 && head) {
        var tm = /^\(voice memo, (\d{1,2}):(\d{2}) ([AP]M)/.exec(t);
        var hh = tm ? (Number(tm[1]) % 12) + (tm[3] === 'PM' ? 12 : 0) : 12;
        rec.day = day; rec.hhmm = ('0' + hh).slice(-2) + ':' + (tm ? tm[2] : '00');
        var lines = nwiBackfillLines_(t);
        if (!lines.length) rec.skip = 'empty';
        else if (nwiIsWorkMemo_(lines)) rec.skip = 'work';
        else if (nwiSpokenTag_(lines) === 'private') rec.skip = 'private';
      }
      cur = rec;
    }
  });
  var out = { list: [], docs: docs, work: 0, priv: 0, empty: 0, held: held };
  order.forEach(function (k) {
    var r = recs[k];
    if (!r.day || r.conflict) {
      out.held += r.ids.length;
      nwiLog_(k, '', '', '', 'backfill: check part numbers and restore a unique part 1, then repeat backfill. Recording withheld.');
      return;
    }
    r.ids.sort(function (a, b) { return r.nums[a] - r.nums[b]; });
    if (r.skip === 'work') out.work++; else if (r.skip === 'private') out.priv++; else if (r.skip === 'empty') out.empty++;
    else { var item = { k: r.k, at: nwiBackfillAt_(r.day, r.hhmm), ids: r.ids }; if (r.nosort) item.nosort = true; out.list.push(item); }
  });
  out.list.sort(function (a, b) { return a.at < b.at ? -1 : a.at > b.at ? 1 : (a.k < b.k ? -1 : a.k > b.k ? 1 : 0); });
  return out;
}

// ── One step: the next recordings (called by every voice run, and by backfillVoiceMemos) ──
function nwiBackfillStep_() {
  var cur = nwiJson_('BACKFILL_CURSOR', null);
  if (!cur || cur.done) return 0;
  if (NWI_DEADLINE && NWI_DEADLINE - Date.now() < 120000) return 0; // less than 2 minutes of this run left: the next run does it
  var text = nwiGetText_('BACKFILL_INDEX'), list;
  try { list = JSON.parse(text); } catch (e) { list = null; }
  if (!Array.isArray(list)) throw new Error('Check BACKFILL_INDEX and its saved pieces. Backfill is waiting for a readable index.');
  var set = function (arr) { var o = {}; arr.forEach(function (x) { o[x] = 1; }); return o; };
  var written = set(nwiGetList_('VOICE_BD_WRITTEN')), done = set(nwiGetList_('SORT_DONE'));
  var q = nwiSortQueueRead_(), queued = {};
  Object.keys(q).forEach(function (k) { queued[k] = 1; ((q[k] && q[k].ids) || []).forEach(function (id) { queued[id] = 1; }); });
  var sortOn = nwiSortCfg_('SORT_ENABLED') !== 'false';
  var settle = Number(nwiSortCfg_('SORT_SETTLE_MINUTES')) * 60000, now = Date.now();
  // Membership still includes all recordings. Long-lived holds must not use the eight active backfill slots.
  var active = nwiRecMode_() ? nwiRecActive_(q) : q;
  var room = NWI_BACKFILL_QUEUE_MAX - Object.keys(active).length, qSize = nwiBytes_(JSON.stringify(active));
  var take = [], i = cur.n, already = 0;
  for (; i < list.length && take.length < NWI_BACKFILL_QUEUE_MAX; i++) {
    var r = list[i];
    var needBd = r.ids.some(function (id) { return !written[id]; });
    var needSort = sortOn && !(done[r.k] || queued[r.k] || r.ids.some(function (id) { return done[id] || queued[id]; }));
    if (r.nosort) { nwiLog_(r.k, '', '', '', 'backfill: not sorted: file name unknown (a recording in parts). Check the filename before copying.'); continue; }
    if (!needBd && !needSort) { already++; continue; }
    var item = { ids: r.ids, at: r.at, first: now, last: now - settle - 1000, ready: true };
    var size = nwiBytes_(JSON.stringify(item)) + nwiBytes_(r.k) + 10; // UTF-8 bytes (Dec 13, 2026)
    if (needSort && (room <= 0 || (take.length && qSize + size > NWI_BACKFILL_BATCH_BYTES))) break;
    if (needSort) { room--; qSize += size; }
    take.push({ r: r, needBd: needBd, needSort: needSort, item: item });
  }
  var addedBd = 0, queuedN = 0;
  if (take.length) {
    var ids = [];
    take.forEach(function (t) { t.r.ids.forEach(function (id) { ids.push(id); }); });
    var found = nwiFindMemoBlocks_(ids, true);
    var jobs = [];
    take.forEach(function (t) {
      var r = t.r, hits = r.ids.filter(function (id) { return found[id]; });
      if (hits.length !== r.ids.length) {
        nwiLog_(r.k, '', '', '', 'backfill: check missing transcript parts. Restore them and repeat backfill.');
        throw new Error('Backfill waiting for all transcript parts of ' + r.k);
      }
      // Recheck saved indexes too, including ones built before orphan headers were distinguished.
      var first = found[r.ids[0]], words = first && nwiBackfillLines_(first.text);
      var firstName = first && /auto-transcribed from ([^)\n]+)\)/.exec(first.text);
      var part = nwiPartOf_(firstName ? firstName[1] : nwiBackfillName_(r.ids[0]));
      if (nwiJson_('VOICE_PARTIAL', {})[r.k] || hits.some(function (id) { return nwiFailedSections_(found[id].text); })) {
        nwiLog_(r.k, '', '', '', 'backfill: check incomplete audio sections before filing. Recording withheld.');
        t.needSort = false; return;
      }
      if (!words || !words.length || nwiIsWorkMemo_(words) || nwiSpokenTag_(words) === 'private' ||
          (r.k !== r.ids[0] && (!part || part.base !== r.k || part.n !== 1))) {
        nwiLog_(r.k, '', '', '', 'backfill: check original part 1 and privacy before copying. Recording withheld.');
        t.needSort = false; return;
      }
      if (!t.needBd) return;
      var need = r.ids.filter(function (id) { return !written[id]; }), lines = [], docId = '';
      need.forEach(function (id) { if (found[id]) { docId = docId || found[id].docId; lines = lines.concat(nwiBackfillLines_(found[id].text)); } });
      if (!lines.length) { nwiLog_(r.k, '', '', '', 'backfill: no spoken words; no Brain Dump line'); return; }
      var later = need.length < r.ids.length; // the first part has its line already: this is the rest, "(continued)"
      var tag = later ? '' : (nwiSpokenTag_(lines) || '');
      if (!later && tag) lines = nwiApplyLabels_(lines, nwiNikhilMap_(lines));
      jobs.push({ r: r, when: new Date(r.at), tag: tag, lines: lines, later: later, docId: docId, ids: need });
    });
    addedBd = nwiBackfillWriteLines_(jobs, written);
    // The queue is read again: it may have changed while the Brain Dump was written.
    q = nwiSortQueueRead_();
    take.forEach(function (t) { if (t.needSort) { q[t.r.k] = t.item; queuedN++; } });
    if (queuedN) {
      nwiSortSave_(q);
      var saved = nwiSortQueueRead_();
      take.forEach(function (t) {
        if (t.needSort && (!saved[t.r.k] || JSON.stringify(saved[t.r.k].ids) !== JSON.stringify(t.r.ids)))
          throw new Error('Backfill waiting: queue save not verified for ' + t.r.k + '. Check Script Properties and repeat backfill.');
      });
    }
  }
  cur.n = i;
  if (i >= list.length) cur.done = true;
  nwiSet_('BACKFILL_CURSOR', JSON.stringify(cur));
  if (take.length || already) {
    nwiLog_('backfill', '', '', '', 'backfill: ' + cur.n + ' of ' + cur.total + ' recordings handled (' + addedBd + ' Brain Dump lines added, ' + queuedN + ' queued for sorting, ' + already + ' already done)');
  }
  if (cur.done) nwiLog_('backfill', '', '', '', 'backfill done');
  return take.length;
}

// ── Brain Dump lines, in time order within the day ──
// jobs are oldest first. One Brain Dump doc per month is opened once, written, saved, and only then are the file ids put
// in VOICE_BD_WRITTEN. Returns how many lines were added.
function nwiBackfillWriteLines_(jobs, written) {
  var byMonth = {}, months = [], added = 0;
  jobs.forEach(function (j) { var m = nwiFmt_(j.when, 'MMM yyyy'); if (!byMonth[m]) { byMonth[m] = []; months.push(m); } byMonth[m].push(j); });
  months.forEach(function (m) {
    var doc = nwiBrainDumpDoc_(byMonth[m][0].when);
    if (!doc) { byMonth[m].forEach(function (j) { nwiLog_(j.r.k, '', '', '', 'Brain Dump not updated: no doc named "Brain Dump ' + m + '"'); }); return; }
    var body = doc.getBody(), paras = body.getParagraphs(), texts = paras.map(function (p) { return p.getText(); }), size = body.getText().length;
    var okIds = [], n = 0, marked = 0;
    byMonth[m].forEach(function (j) {
      // Written before (its marker is in the doc; a run stopped before VOICE_BD_WRITTEN was saved): not again (Nov 30, 2026).
      if (j.ids.some(function (id) { return nwiBdMarked_(doc, id); })) { j.ids.forEach(function (id) { okIds.push(id); }); marked++; return; }
      var line = nwiBrainDumpText_(j.when, j.tag, j.lines, j.later, j.docId, size > NWI_BD_NEARLY_FULL);
      if (size + line.length > NWI_DOC_FULL) { nwiLog_(j.r.k, '', '', '', 'Brain Dump not updated: "Brain Dump ' + m + '" is full (' + size + ' characters)'); return; }
      nwiBdMark_(doc, nwiBackfillInsert_(doc, paras, texts, j.when, line), j.ids);
      size += line.length + 1;
      j.ids.forEach(function (id) { okIds.push(id); });
      n++;
      nwiLog_(j.r.k, '', '', '', 'backfill: Brain Dump ' + (j.tag || 'untagged') + ' line added' + (/ voice memo, \d[\d,]* lines, /.test(line) ? ' (pointer line: long memo)' : ''));
    });
    if (!n && !marked) return;
    if (n) doc.saveAndClose();
    okIds.forEach(function (id) { written[id] = 1; });
    nwiBdWritten_(okIds);
    added += n;
  });
  return added;
}
// Puts one line under its day's heading, after the last voice line of that day that is not later than it (so the voice lines
// of a day read in time order, also when they are added in several steps); a day with no voice line yet gets it right under
// the heading. A day with no heading gets one, placed by date (the doc has the newest day first). paras and texts are the
// doc's paragraphs read once and kept up to date here, so a step does not read the whole doc for every line.
function nwiBackfillInsert_(doc, paras, texts, when, line) {
  var body = doc.getBody(), tz = nwiTz_();
  var heading = Utilities.formatDate(when, tz, 'EEEE, MMM d, yyyy'), dayKey = Utilities.formatDate(when, tz, 'yyyy-MM-dd');
  var mins = Number(Utilities.formatDate(when, tz, 'HH')) * 60 + Number(Utilities.formatDate(when, tz, 'mm'));
  var isHead = function (j) { return /^[A-Za-z]{3,9}, [A-Za-z]{3} \d{1,2}, \d{4}$/.test(texts[j].trim()) && nwiIsH1_(paras[j]); };
  var childAt = function (pos) { return pos < paras.length ? body.getChildIndex(paras[pos]) : body.getNumChildren(); };
  var put = function (pos, t, h) {
    var idx = childAt(pos), p = idx >= body.getNumChildren() ? body.appendParagraph(t) : body.insertParagraph(idx, t);
    p.setHeading(h);
    paras.splice(pos, 0, p); texts.splice(pos, 0, t);
    return p;
  };
  var hi = -1, j;
  for (j = 0; j < paras.length; j++) if (texts[j].trim() === heading && isHead(j)) { hi = j; break; }
  var at;
  if (hi < 0) {
    at = paras.length;
    for (j = 0; j < paras.length; j++) {
      if (isHead(j)) { var k = nwiHeadingDateKey_(texts[j]); if (k && k < dayKey) { at = j; break; } }
    }
    put(at, heading, DocumentApp.ParagraphHeading.HEADING1);
    hi = at;
  }
  at = hi + 1;
  for (j = hi + 1; j < paras.length; j++) {
    if (isHead(j)) break;
    var m = /\(voice, (\d{1,2}):(\d{2}) ([AP]M)\)\s*$/.exec(texts[j]);
    if (m && (Number(m[1]) % 12) * 60 + (m[3] === 'PM' ? 720 : 0) + Number(m[2]) <= mins) at = j + 1;
  }
  return put(at, line, DocumentApp.ParagraphHeading.NORMAL);
}
