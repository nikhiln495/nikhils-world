// The Docs have their own grammar. Never submit a paragraph to the general
// Drive reader, an assistant, or the personal evidence / corrections pipeline.
var NWS_TITLES = [
  'Gemini: NW Brief updates (proposed)',
  'Gemini: older mail finds (proposed)',
  'Gemini: practices from saved posts (proposed)'
];
var NWS_STATE = 'gemini:review';
var NWS_CHANGED = 'The Ledger row changed or could not be verified. Nothing changed.';
var NWS_KEPT = 'A later edit was kept.';

function nwsDoc_(f) {
  return !!f && f.mimeType === NWC_MIME_DOC && NWS_TITLES.indexOf(f.name) >= 0;
}
// Save before Drive advances its cursor. A stopped run tries again next hour.
function nwsArrived_(f) {
  if (nwcIsLive_() && nwsDoc_(f)) nwiSet_('NWS_DIRTY', '1');
}

function nwsParse_(text, source) {
  var lines = String(text).replace(/[\ufeff\u200b]/g, '').split(/[\r\n\v\f\u2028\u2029]/).map(function (s) {
    return s.replace(/[\t\u00a0\u202f]/g, ' ').trim();
  });
  var start = lines.indexOf('UPDATES START BELOW THIS LINE'), block = null, date, out = [];
  if (start < 0) return out;
  lines.slice(start + 1).forEach(function (line) {
    if (/^UPDATE\b/.test(line)) {
      // Even a broken second header invalidates an unfinished block.
      var h = /^UPDATE (\d{4}-\d\d-\d\d)(?:[ T]([01]\d|2[0-3]):([0-5]\d)(?::\d\d)?(?: ?([A-Z]{1,5}))?)?$/.exec(line);
      block = null;
      if (!h || !nwgDayOk_(h[1])) return;
      date = { day: h[1], time: h[2] ? h[2] + ':' + h[3] : '', zone: h[4] || '' };
      block = [];
    } else if (line === 'END OF UPDATE') {
      if (block) {
        var rows = source === 2 ? nwsPractices_(block) : block.map(function (s) { return nwsLine_(s, source); }).filter(Boolean);
        rows.forEach(function (x) { x.date = date; x.source = source; out.push(x); });
      }
      block = null;
    } else if (block && line) block.push(line);
  });
  return out;
}
function nwsLine_(line, source) {
  var a = line.replace(/^(?:\d+[.)]|[-•])\s*/, '').split(/\s*\|\s*/);
  if (a.length !== 5 && a.length !== 6 || a.some(function (v) { return !v; })) return null;
  var kind = a[0], row = /^Ledger row (\d+)$/i.exec(a[1]);
  if (!/^(ADD|CHANGE|CLOSE|NOTE)$/.test(kind) || source === 1 && kind === 'CHANGE') return null;
  if (row ? +row[1] < 2 || kind === 'ADD' : !/^(no row|calendar|brief)$/i.test(a[1]) || /^(CHANGE|CLOSE)$/.test(kind)) return null;
  var x = { kind: kind, row: row ? +row[1] : 0, text: a[2], reason: a.length === 6 ? a[3].replace(/^because:\s*/i, '') : '',
    from: a[a.length - 2], confidence: a[a.length - 1] };
  if (kind === 'ADD' && (/^calendar$/i.test(a[1]) || /^(?:add\s+)?(?:calendar[: ]|.*\bevent\b|.*\bto (?:the |my )?calendar\b)/i.test(x.text))) {
    x.calendar = true;
  } else if (/^brief$/i.test(a[1]) || kind === 'NOTE' && !row) x.brief = true;
  if (kind === 'CHANGE') {
    // Free prose is an update for Comments. Only a named field can replace text.
    var m = /^(step(?: action)?|first (?:physical )?step|deadline)\s*:\s*(.+)$/i.exec(x.text);
    if (m) {
      x.col = /^first/i.test(m[1]) ? 'First_Physical_Step' : /^deadline/i.test(m[1]) ? 'Deadline' : 'Step_Action';
      x.value = m[2];
    }
  }
  return x;
}
function nwsPractices_(lines) {
  var out = [], p, field;
  lines.forEach(function (s) {
    s.replace(/^(?:PRACTICE\s*)?\d+[.)]?\s+(?=NAME\b)/, '').replace(/\b(NAME|WHEN|FIRST STEP|STEPS|FROM)\s*\|/g, '$1:').split(/\s*\|\s*(?=(?:NAME|WHEN|FIRST STEP|STEPS|FROM)\s*[:–—-])/).forEach(function (line) {
      var m = /^(?:\d+[.)]\s*|[-•]\s*)?(NAME|WHEN|FIRST STEP|STEPS|FROM)\s*[:|–—-]\s*(.*)$/.exec(line);
      if (m && m[1] === 'NAME') p = { kind: 'PRACTICE', steps: [] };
      if (!p) return;
      if (m) field = m[1];
      var v = m ? m[2] : line;
      if (field === 'STEPS') {
        v.split(/\s*(?:;|→|\s+\d+[.)]\s+)\s*/).forEach(function (step) {
          step = step.replace(/^(?:\d+[.)]|[-•])\s*/, '').trim();
          if (step) p.steps.push(step);
        });
      } else if (m) {
        var key = { NAME:'name', WHEN:'when', 'FIRST STEP':'now', FROM:'from' }[field];
        p[key] = v;
        if (field === 'FROM') {
          if (p.name && p.when && p.now && p.steps.length && p.from) out.push(p);
          p = null;
        }
      }
    });
  });
  return out;
}

// Identity excludes position, batch, date, confidence, explanation and source.
// Include dates and amounts inside an action. Preserve non-Latin names.
function nwsIdentity_(x) {
  var words = (x.kind === 'CLOSE' ? '' : x.name || x.text).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  return nwcHash_(JSON.stringify([x.kind, x.row, !!x.calendar, !!x.brief, words]), 32);
}

// An observed row number alone is never authority to edit it. Keep fingerprints
// of the open rows from the existing hourly Ledger read, even on quiet hours.
// If the cache expired, the sheet's own modification time can still prove an
// unchanged sheet. An old proposal without either proof stays review-only.
function nwsFingerprint_(r) {
  return nwcHash_(JSON.stringify(r), 32);
}
function nwsObserve_(L) {
  var before = {}, now = NWC.ledgerAt || Date.now();
  try {
    // CacheService limits each value to 100 KB. One batched read/write
    // covers a large Ledger, too. Missing chunks confer no authority.
    var cache = CacheService.getScriptCache(), groups = {}, next = {};
    var keyOf = function (row) { return 'nws:' + L.id + ':' + Math.floor(row / 1200); };
    L.rows.forEach(function (r) {
      if (!nwcIsDone_(r)) (groups[keyOf(r.row)] = groups[keyOf(r.row)] || []).push(r);
    });
    var keys = Object.keys(groups);
    if (!keys.length) return before;
    var prev = cache.getAll(keys);
    keys.forEach(function (key) {
      if (nwcOut_()) return;
      var old = JSON.parse(prev[key] || '{}'), page = {};
      Object.assign(before, old);
      groups[key].forEach(function (r) {
        var hash = nwsFingerprint_(r);
        page[r.row] = old[r.row] && old[r.row][0] === hash ? old[r.row] : [hash, now];
      });
      next[key] = JSON.stringify(page);
    });
    if (!nwcOut_()) cache.putAll(next, 21600);
  } catch (e) { /* no cached proof */ }
  return before;
}
function nwsBind_(x, L, before) {
  var r = L.rows.filter(function (v) { return v.row === x.row; })[0];
  if (!r || nwcIsDone_(r) || !nwcFindByKey_(L, nwcRowKey_(L, r))) return;
  var d = x.date, at = nwgInstant_(d.day, d.time, d.zone === 'IST' ? 'Asia/Kolkata' : d.zone === 'UTC' || d.zone === 'Z' ? 'UTC' : '');
  if (!at || at > Date.now() || d.zone && !/^(IST|UTC|Z)$/.test(d.zone)) return;
  var old = before[x.row], hash = nwsFingerprint_(r);
  if (!old || old[0] !== hash || old[1] > at) {
    if (!NWC.suggestionLedgerAt) NWC.suggestionLedgerAt = +DriveApp.getFileById(L.id).getLastUpdated();
    if (!(NWC.suggestionLedgerAt <= at)) return;
  }
  x.expected = hash;
  x.target = [r.Parent_Task, r.Step_Action].filter(Boolean).join(' · ');
}

// Queue and decisions live only in the private log. The public brief carries
// a State row number and version, never quotes, source links or action ids.
function nwsRead_() {
  if (NWC.suggestions) return NWC.suggestions;
  // Do not import words or accept events if the private log was shared.
  var file = DriveApp.getFileById(nwcLogId_()), me = Session.getEffectiveUser().getEmail();
  if (!me || file.isTrashed() || !file.getOwner() || file.getOwner().getEmail() !== me ||
      file.getSharingAccess() !== DriveApp.Access.PRIVATE || file.getEditors().length || file.getViewers().length)
    throw Error('Check the private Inbox log permissions.');
  var row = nwcStateIndex_()[NWS_STATE], doc = { items: [], stamps: {} };
  if (row) {
    var raw = (nwcValues_(nwcLogId_(), 'State!E' + row + ':E' + row)[0] || [])[0];
    doc = JSON.parse(nwcDriveStateRead_(row, raw));
    if (!doc.stamps || !Array.isArray(doc.items)) throw new Error('Cannot read the suggestion list');
  } else if (nwiProp_('NWS_VERSION')) throw new Error('Suggestion history is missing');
  return NWC.suggestions = doc;
}
function nwsSave_(doc) {
  doc.version = Utilities.getUuid();
  nwcDriveStateSave_(NWS_STATE, JSON.stringify(doc));
  nwiSet_('NWS_VERSION', doc.version);
}
function nwsRun_() {
  if (!nwcIsLive_() || NWC.stop || nwcOut_() || NWC_DEADLINE && NWC_DEADLINE - Date.now() < 5000) return;
  var L = nwcLedger_(), before = nwsObserve_(L), feed = NWC.drive && NWC.drive.listed;
  if (feed && nwiProp_('NWS_LISTED') && !nwiProp_('NWS_DIRTY')) return;
  var doc, seen = {}, added = [], changed = false, complete = true;
  NWS_TITLES.forEach(function (name, source) {
    if (nwcOut_() || NWC_DEADLINE && NWC_DEADLINE - Date.now() < 5000) { complete = false; return; }
    var files = DriveApp.getFilesByName(name), hits = [];
    while (files.hasNext()) {
      var f = files.next(), owner = f.getOwner();
      if (!f.isTrashed() && f.getMimeType() === NWC_MIME_DOC && owner && owner.getEmail() === Session.getEffectiveUser().getEmail()) hits.push(f);
    }
    if (hits.length !== 1) {
      if (hits.length) { complete = false; NWC.notes.push('Duplicate suggestion title. This source waits.'); }
      return;
    }
    var file = hits[0], stamp = file.getId() + ':' + file.getLastUpdated().getTime();
    if (!doc) {
      doc = nwsRead_();
      doc.items.forEach(function (x) { seen[x.key] = true; });
    }
    if (doc.stamps[source] === stamp) return;
    try {
      var lines = DocumentApp.openById(file.getId()).getBody().getText();
      nwsParse_(lines, source).forEach(function (x) {
        x.key = nwsIdentity_(x);
        if (seen[x.key]) return;
        if (x.row) nwsBind_(x, L, before);
        if (x.calendar) x.event = nwsEvent_(x);
        if (source === 1 && !NWC.leaveOlder && !/https:/.test(x.from)) x.link = nwsMail_(x);
        x.id = 'gemini:' + Utilities.getUuid();
        seen[x.key] = true;
        added.push(x);
      });
      doc.stamps[source] = stamp;
      changed = true;
    } catch (e) { complete = false; NWC.notes.push('A suggestion source could not be read. Retrying next hour.'); }
  });
  if (changed) {
    doc.items = added.concat(doc.items);
    nwsSave_(doc);
  } else if (doc && doc.version && doc.version !== nwiProp_('NWS_VERSION')) nwiSet_('NWS_VERSION', doc.version);
  if (complete && feed) {
    if (!nwiProp_('NWS_LISTED')) nwiSet_('NWS_LISTED', '1');
    if (nwiProp_('NWS_DIRTY')) nwiPropDrop_('NWS_DIRTY');
  }
  return complete;
}

// Resolve a sender, subject and date to one thread. Only request identifiers,
// never message bodies. No mail lookup when the backlog is left to other tools.
function nwsMail_(x) {
  var m = /^([^,]+),\s*(.+),\s*([a-z]+ \d{1,2},? \d{4})$/i.exec(x.from);
  if (!m || nwcOut_() || NWC_DEADLINE && NWC_DEADLINE - Date.now() < 5000) return '';
  var day = nwcAgendaDay_(m[3].toLowerCase(), x.date.day);
  if (!day) return '';
  var start = nwgInstant_(day,'',''), end = nwgInstant_(nwgNext_(day,1),'','');
  var term = function (s) { return s.replace(/[^\p{L}\p{N} .@_-]/gu,' ').replace(/[. ]+$/,'').trim(); };
  if (!start || !end || !term(m[1]) || !term(m[2])) return '';
  var q = 'after:' + (start/1000 - 1) + ' before:' + end/1000 + ' from:"' + term(m[1]) + '" subject:"' + term(m[2]) + '"';
  try {
    var res = nwcFetch_('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=2&fields=messages(threadId),nextPageToken&q=' + encodeURIComponent(q));
    var msgs = res.messages || [];
    if (!res.nextPageToken && msgs.length === 1 && /^[\w-]+$/.test(msgs[0].threadId || ''))
      return 'https://mail.google.com/mail/u/0/#all/' + msgs[0].threadId;
  } catch (_) { /* no verified link */ }
  return '';
}

// An explicit event with an unambiguous day and time. Never use a day
// mentioned only in the explanation. Never infer attendees or a destination.
function nwsEvent_(x) {
  var s = x.text.replace(/^add\s+/i, '').replace(/^calendar(?: event)?\s*:\s*/i, '').replace(/\.$/, '');
  var clock = /(?:,?\s+)(?:at\s+|from\s+)?(\d\d?:\d\d(?:\s*[ap]m)?)(?:\s*(?:[-–—]|to)\s*(\d\d?:\d\d(?:\s*[ap]m)?))?(?:\s+(IST|UTC))?$/i.exec(s);
  if (!clock) return null;
  var title = s.slice(0, clock.index), day = '', m = /\s+on\s+([^\n]+)$/i.exec(title) || /\s+(today|tomorrow|\d{4}-\d\d-\d\d)$/i.exec(title);
  if (m) day = nwcAgendaDay_(m[1].toLowerCase(), x.date.day);
  if (!day) return null;
  title = title.slice(0, m.index).replace(/\s+event$/i, '').trim();
  var zone = !clock[3] ? nwiTz_(day) : clock[3].toUpperCase() === 'IST' ? 'Asia/Kolkata' : 'UTC';
  function read(t) {
    var n = nwcAgendaClock_(t.toLowerCase());
    return n < 0 ? '' : ('0' + Math.floor(n / 60)).slice(-2) + ':' + ('0' + n % 60).slice(-2);
  }
  var time = read(clock[1]), end = clock[2] && read(clock[2]);
  if (!title || !time || clock[2] && !end || /\d:\d|\b(?:or|instead|cancel)\b/i.test(title)) return null;
  var at = nwgInstant_(day, time, zone), stop = end ? nwgInstant_(day, end, zone) : at + 1800000;
  if (!at || stop <= at) return null;
  return { title: title, day: day, last: day, time: time, at: at, stop: stop, zone: zone, what: 'plan', sure: /^sure$/i.test(x.confidence) ? 95 : 75 };
}
function nwsCalendar_(x, e, undo) {
  if (!nwgOn_()) return 'Calendar writing is off. Nothing changed.';
  var event = x.event;
  if (!event || nwcWorkText_(x.text) || nwcPrivateLine_(x.text)) return 'Could not verify a private event and time. Nothing changed.';
  var body = nwgBody_({ quote:x.text, when:new Date(e.at), u:{ from_label:'Gemini' } }, event, false);
  var near = { id:body.id }, current = nwgStill_(near);
  var mine = current && current.extendedProperties['private'].nwReview === e.id;
  if (undo) {
    if (!mine || !near.etag) return NWS_KEPT;
    nwgSend_('delete', body.id, null, near.etag);
    nwgTook_(body.id);
    return 'undone';
  }
  if (mine) { e.link = current.htmlLink; return 'added to calendar'; }
  var cal = nwgCalendar_(new Date(event.at - 86400000), new Date(event.stop + 86400000));
  if (current || cal.some(function (v) { return nwgTwin_(event, v); })) return 'Already in the calendar. Nothing changed.';
  body.extendedProperties['private'].nwReview = e.id;
  try { e.link = (nwgSend_('post', '', body) || {}).htmlLink; }
  catch (err) { if (err.code === 409) return 'Calendar entry already exists. Nothing changed.'; throw err; }
  return 'added to calendar';
}

// Use the brief's existing tap, journal and inverse operations. Do not accept
// an operation or arbitrary log id supplied by an answer.
function nwsApply_(x, e) {
  if (x.calendar) return nwsCalendar_(x, e, false);
  if (x.brief) return 'kept in the brief';
  var L = nwcLedgerNow_();
  if (x.kind === 'ADD' && !x.row) {
    if (x.deadline && !nwcWritable_(L, 'Deadline')) return 'The date cannot be written. Nothing changed.';
    var title = x.text.replace(/^add (?:task:\s*)?/i, '').trim();
    if (!title || nwcTalkQuiet_(title) || !NWC.ids['talk:' + e.id + ':0'] && nwcAnyTaskNamed_(L, [title]).length)
      return 'No new task added. Check the Ledger.';
    NWC.suggestionGuard = x;
    var added;
    try { added = nwcTalkTask_({ id:e.id, item:x.id, deadline:x.deadline }, { value:title, go:e.at }, 0); }
    finally { NWC.suggestionGuard = null; }
    if (added === 'added') {
      var matches = L.rows.filter(function (v) { return v.Parent_Task === title; });
      if (matches.length === 1) e.addedRow = matches[0].row;
    }
    return added === 'added' ? 'added to the Ledger' : 'No new task added. Check the Ledger.';
  }
  var r = L.rows.filter(function (v) { return v.row === x.row; })[0];
  // A lost acknowledgement after a completed write must not run it again.
  if (x.kind === 'CLOSE' && NWC.ids['tap:' + e.id]) return NWC.ids['tap:' + e.id].Status === 'filed' ? 'marked done' : NWS_CHANGED;
  var prior = nwcBriefReceipt_(x.id, e.id);
  if (prior && prior.cells && !prior.undone && prior.cells.every(function (c) {
    var now = nwcFindByKey_(L, c.after);
    return now && nwcShown_(now[c.col]) === c.value;
  })) return 'updated the Ledger';
  if (!r || !x.expected || x.expected !== nwsFingerprint_(r) || nwcIsDone_(r) ||
      !nwcFindByKey_(L, nwcRowKey_(L, r)) || /stale|dropped|done log/i.test(r.Bucket)) return NWS_CHANGED;
  NWC.suggestionGuard = x;
  try {
    if (x.kind === 'ADD') {
      var step = nwcTalkDo_({ id:e.id, item:x.id }, { do:'step', value:x.text, go:e.at }, 0);
      if (!/^added(, row [0-9]+)?$/.test(step)) return 'No step added. Check the task in the Ledger.';
      if (step !== 'added') e.addedRow = Number(step.split(' ').pop());
      return 'added to the Ledger';
    }
    if (x.kind === 'CLOSE') {
      return nwcTapDone_(L, r, {id:e.id, at:x.doneAt || e.at}) === 'marked done' ? 'marked done' : NWS_CHANGED;
    }
    if (!/^(CHANGE|NOTE)$/.test(x.kind)) return 'Nothing changed.';
    var cells = [], comment = 'Gemini: ' + x.text;
    if (x.col) {
      if (!/^(Deadline|Step_Action|First_Physical_Step)$/.test(x.col) || !x.value ||
          x.col === 'Deadline' && (!/^\d{4}-\d\d-\d\d(?: ([01]\d|2[0-3]):[0-5]\d)?$/.test(x.value) || !nwgDayOk_(x.value.slice(0, 10)))) return 'Could not verify that change. Nothing changed.';
      var after = Object.assign({}, r); after[x.col] = x.value;
      var other = nwcFindByKey_(L, nwcRowKey_(L, after));
      if (other && other !== r) return NWS_CHANGED;
      cells.push({ row:r.row, col:x.col, value:x.value });
      comment += ' (was ' + r[x.col] + ')';
    }
    if (x.deadline && x.col !== 'Deadline') cells.push({ row:r.row, col:'Deadline', value:x.deadline });
    cells.push(nwcCommentCell_(r, nwcTalkLine_(comment, e.at)));
    if (cells.some(function (c) { return !nwcWritable_(L, c.col); })) return 'Ledger column unavailable. Nothing changed.';
    return nwcBriefWrite_(L, cells, x.id, e.id) === cells.length ? 'updated the Ledger' : NWS_CHANGED;
  } finally { NWC.suggestionGuard = null; }
}
function nwsUndo_(x, tap) {
  if (tap.result === 'kept in the brief' || tap.answer === 'no') return 'undone';
  if (tap.result === 'added to calendar') return nwsCalendar_(x, tap, true);
  if (tap.result === 'added to the Ledger') return nwcBriefRestore_('talkedit:' + tap.id + ':0', tap.at);
  if (tap.result === 'updated the Ledger') return nwcBriefRestore_(x.id, tap.id);
  if (tap.result === 'marked done') {
    var log = NWC.ids['tap:' + tap.id], plan = log && nwcParsePlan_(log), w = plan && plan.where && plan.where.ledger;
    if (!w || !w.done || !w.keys || w.keys.length !== 1) return NWS_KEPT;
    if (log.Status === 'corrected' && log.Correct_To === 'ignore') return 'undone';
    var r = nwcFindByKey_(nwcLedgerNow_(), w.keys[0]);
    if (!r || !nwcIsDone_(r) || r.Completed_At !== w.done.stamp || log.Correct_To || nwcFreshCorrect_(log)) return NWS_KEPT;
    return nwcReopened_(log, { i:log.Item_Id, k:w.keys.map(nwcKeyTag_), t:r.Parent_Task }, null, 'Undo') ? 'undone' : NWS_KEPT;
  }
  return 'No matching change.';
}
function nwsAnswer_(e) {
  if (!nwcIsLive_() || !e.id || !/^(yes|no|undo)$/.test(e.answer) || !isFinite(Date.parse(e.at))) return 'Nothing changed.';
  var doc = nwsRead_(), x = doc.items.filter(function (v) { return v.id === e.item && v.kind !== 'PRACTICE'; })[0];
  if (!x) return 'Suggestion not found. Nothing changed.';
  var tap = x.tap;
  if (e.answer === 'undo') {
    if (!tap || tap.id !== e.value) return 'No matching change.';
    if (tap.undo) return tap.undo;
    tap.undo = tap.result === 'cancelled' ? 'undone' : nwsUndo_(nwsEdited_(x, tap.edit) || x, tap);
    nwsSave_(doc);
    return tap.undo;
  }
  if (tap) {
    if (tap.id !== e.id) return 'Already answered.';
    e.canRestore = tap.canRestore;
    return tap.result;
  }
  var approved = nwsEdited_(x, e.edit);
  var result = e.answer === 'no' ? 'declined' : e.cancel ? 'cancelled' :
    approved ? nwsApply_(approved, e) : 'Check the edited fields. Nothing changed.';
  e.canRestore = /^(declined|marked done|added to the Ledger|updated the Ledger|kept in the brief|added to calendar)$/.test(result);
  x.tap = { id:e.id, at:e.at, checkedAt:Date.now(), answer:e.answer, result:result, edit:e.edit, canRestore:e.canRestore };
  if (e.addedRow) x.tap.addedRow = e.addedRow;
  if (e.link) x.tap.link = e.link;
  if (result === 'kept in the brief') x.tap.noteDay = approved.deadline || nwcDay_(new Date(e.at));
  nwsSave_(doc);
  return result;
}

// Only the editable fields travel from the form. An edit cannot change the
// operation or refresh an expired proof for the original Ledger row.
function nwsEdited_(original, edit) {
  if (!edit) return original;
  var x = Object.assign({}, original), day = edit.day;
  if (typeof edit.text !== 'string' || !edit.text.trim() || day && !nwgDayOk_(day)) return null;
  x.text = edit.text;
  if (x.calendar) {
    var zone = x.event ? x.event.zone : nwiTz_(day);
    if (!day || !/^([01]\d|2[0-3]):[0-5]\d$/.test(edit.time) || !(+edit.minutes > 0 && +edit.minutes <= 1440)) return null;
    var at = nwgInstant_(day, edit.time, zone);
    if (!at) return null;
    x.event = { title:x.text, day:day, last:day, time:edit.time, at:at, stop:at + edit.minutes * 60000, zone:zone, what:'plan', sure:95 };
    return x;
  }
  if (edit.row !== x.row) {
    if (!x.row && !/^(NOTE|ADD)$/.test(x.kind) || !edit.target || edit.target.row !== edit.row || !(edit.row >= 2)) return null;
    x.row = edit.row;
    x.expected = nwsFingerprint_(edit.target);
    x.brief = false;
  }
  if (x.kind === 'CHANGE') {
    x.col = edit.col;
    x.value = x.col === 'Deadline' ? day : x.text;
    if (x.col && !/^(Deadline|Step_Action|First_Physical_Step)$/.test(x.col)) return null;
  }
  if (x.kind === 'CLOSE' && day) {
    var done = nwgInstant_(day, '', '');
    if (!done || done > Date.now()) return null;
    x.doneAt = new Date(done).toISOString();
  } else if (day) x.deadline = day;
  return x;
}

// State is append-only for these events. Its key index is already read by
// Inbox. Skip conversations and practice receipts entirely, even large ones.
// A lost response to append can duplicate an id. The first receipt wins.
function nwsDecisions_() {
  if (!nwcIsLive_() || nwcOut_()) return;
  var index = nwcStateIndex_(), after = +nwiProp_('NWS_TAP_ROW') || 0;
  var keys = Object.keys(index).filter(function (key) {
    return /^review:tap:[\w-]+:\d+$/.test(key) && index[key] > after;
  }).sort(function (a,b) { return index[a] - index[b]; });
  if (!keys.length) return;
  nwsRead_(); // Verify the log before reading events.
  var pending = [], cancel = {};
  for (var i = 0; i < keys.length && !nwcOut_(); i++) {
    var key = keys[i], row = index[key], parts = key.split(':'), n = +parts[3];
    if (!n) continue;
    var rows = nwcValues_(nwcLogId_(), 'State!A' + row + ':E' + (row + n - 1));
    if (rows.length !== n || rows.some(function (r,j) { return r[0] !== (j ? 'review:part:' + parts[2] + ':' + j : key); }))
      throw Error('Incomplete review. Waiting for the private log.');
    var e = JSON.parse(rows.map(function (r) { return r[4]; }).join(''));
    if (e.id !== parts[2]) throw Error('Unmatched review.');
    pending.push({ e:e, row:row });
    if (e.answer === 'undo') cancel[e.value] = e.item;
  }
  pending.some(function (entry) {
    if (nwcOut_()) return true;
    var e = entry.e;
    e.cancel = cancel[e.id] === e.item;
    nwsAnswer_(e);
    nwiSet_('NWS_TAP_ROW', String(entry.row));
    return false;
  });
}
