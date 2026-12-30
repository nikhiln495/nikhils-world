// The October look back. Only the private State tab gets the Sheet id and
// cursor. The switch lets an idle hour skip the extra reads altogether.
var NVB_KEY = 'look:batch', NVB_PORTION = 20;
function nvbRead_() {
  if (!(typeof nwcDriveStateRead_ === 'function' && typeof nwcDriveStateSave_ === 'function')) throw new Error('Update Consolidate.gs first');
  var row = nwcStateIndex_()[NVB_KEY];
  if (!row) return null;
  var text = (nwcValues_(nwcLogId_(), 'State!E' + row + ':E' + row)[0] || [])[0];
  var batch = JSON.parse(nwcDriveStateRead_(row, text));
  if (!batch.sheet || !batch.batch || !batch.counts || !Array.isArray(batch.seen)) throw new Error('Cannot read look back state');
  return batch;
}
function nvbSave_(s) { nwcDriveStateSave_(NVB_KEY, JSON.stringify(s)); }
function nvbColumns_(head) {
  var keys = {
    n: /^(?:number|row number|no|id|find number|#)$/, day: /^(?:day|date|date it happened|date happened|when)$/,
    time: /^time(?: it happened)?$/, kind: /^(?:kind|type)$/, words: /^(?:(?:his|my) )?(?:exact words|words|quote)$/,
    line: /^(?:one line(?: in plain words)?|in plain words|plain words|summary|line|plain)$/,
    score: /^(?:how sure|confidence|score|certainty)(?: 0 (?:to )?100)?$/, open: /^(?:still )?open$/,
    same: /^same as(?: row)?(?: number)?$/, source: /^(?:where it stands(?: file and heading)?|where|source(?: file)?|file(?: and heading)?)$/,
    heading: /^(?:source )?heading$/, link: /^(?:source |file )?(?:url|link)$/
  }, columns = {};
  head.forEach(function (value, i) {
    var k = String(value).trim() === '#' ? '#' : nwcNorm_(String(value));
    Object.keys(keys).forEach(function (name) {
      if (!keys[name].test(k)) return;
      if (name in columns) throw new Error('Duplicate look back column ' + name);
      columns[name] = i;
    });
  });
  if (!('source' in columns) && 'link' in columns) columns.source = columns.link;
  Object.keys(keys).forEach(function (name) {
    if (name !== 'link' && name !== 'heading' && !(name in columns)) throw new Error('Missing look back column ' + name);
  });
  return columns;
}
function nvbClock_(value) {
  if (typeof value === 'number' && value >= 0 && value < 1) {
    var minutes = Math.floor(1440 * value + 0.00001);
    return ('0' + Math.floor(minutes / 60)).slice(-2) + ':' + ('0' + minutes % 60).slice(-2);
  }
  var m = /^(\d\d?):([0-5]\d)(?::00)?\s*([ap]m)?$/i.exec(String(value).trim());
  if (!m || (m[3] ? Number(m[1]) < 1 || Number(m[1]) > 12 : Number(m[1]) > 23)) return '';
  var hour = m[3] ? Number(m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0) : Number(m[1]);
  return ('0' + hour).slice(-2) + ':' + m[2];
}
// The source has four descriptive labels with no defined destination. Preserve the labels
// in the preview and counts. Neither a person nor a decision is a task, note or life story by default.
function nvbNeedsDestination_(kind) { return /^(?:idea|lesson|decision|person)$/.test(kind); }
function nvbKind_(value) {
  var kind = nwcNorm_(value).replace(/ /g, '_');
  if (nvbNeedsDestination_(kind)) return kind;
  if (/^(?:task|done|event|reminder|joy|win|challenge|worry|went_wrong|prediction|outcome|note|rep|question|history)$/.test(kind)) return kind;
  var names = { appointment:'event', calendar:'event', calendar_entry:'event', finished:'done', completed:'done', open_task:'task',
    wrong:'went_wrong', practice:'rep', predict:'prediction', story:'history', past:'history', open_question:'question' };
  return Object.prototype.hasOwnProperty.call(names, kind) ? names[kind] : 'other';
}
// "No" answers "still open?", not "did I do it?". Require a clear first-person action in the
// actual words of a closed task. A cancellation, a plan, a question or an uncertain account waits.
// A deliberately narrow list avoids the general "-ed" heuristic accepting "dropped" or "deferred".
function nvbFinishedTask_(words, doneLabel) {
  var text = String(words || '').trim();
  if (!text || /[?？]|[.!;]\s+\S|\b(?:if|unless|whether|almost|partly|partially|half|part of|some of|a bit|nothing|made (?:a plan|plans)|i (?:think|guess|suppose)|maybe|perhaps|possibly|probably|never|not|no|but|except|cancel\w*|defer\w*|postpon\w*|dropp?ed|abandon\w*|reschedul\w*|skipp?ed|instead|unsure|pending)\b/i.test(text) ||
      NWC_NOT_DONE_RE.test(text)) return false;
  // Explicit activity reports can omit the pronoun ("Sent the card"). Keep the closed-task
  // rule narrower. Neither the label nor a past-tense suffix is proof on its own.
  var action = text.replace(/^(?:i|we)(?:['’]ve| have)? (?:already |just |finally |successfully )?/i, '');
  if (action === text && (!doneLabel || /^did (?:i|we|he|she|they|it|you)\b/i.test(text))) return false;
  if (doneLabel && /^(?:ate|drank|took|went|got|brought|found|met|ran|swam|drove|rode|walked|cycled|exercised|visited|attended|listened|watched|played|practi[cs]ed|baked|heated|slept|flew|spoke|gave|sold|hung|dug|swept|fed|picked|pulled|tied|repotted|changed|pruned|mowed|cleared|plucked)\b/i.test(action)) return true;
  return /^(?:completed|finished|done|did|sent|submitted|paid|bought|booked|called|emailed|texted|wrote|ordered|collected|picked up|delivered|mailed|repaired|fixed|built|installed|cleaned|washed|watered|painted|planted|trimmed|made|cooked|filed|returned|renewed|replaced|signed|saved|uploaded|updated)\b/i.test(action);
}
function nvbFind_(r, c, prefix, today) {
  function get(k) { var v = r[c[k]]; return v == null ? '' : String(v).trim(); }
  var day = get('day'), rawDay = r[c.day], time = nvbClock_(r[c.time]), open = get('open');
  if (Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 100000) day = new Date((rawDay - 25569) * 86400000).toISOString().slice(0, 10);
  var f = { n:Number(get('n')), day:day, time:time, kind:nvbKind_(get('kind')), words:get('words'), line:get('line'),
    score:Number(get('score')), open:/^not\s+sure$/i.test(open) ? null : /^(?:true|yes|y|1|open)$/i.test(open), same:Number(get('same').replace(/^#/, '')),
    source:get('source'), heading:get('heading'), link:get('link') };
  f.id = prefix + f.n;
  if (!f.heading && !f.link) {
    var parts = f.source.split(/\s*(?:\||\n|›|→)\s*|\s+(?:>|—|–|::|#|\/|-)\s+/);
    if (parts.length > 1) { f.source = parts.shift(); f.heading = parts.join(' '); }
  }
  if (!/^[1-9]\d*$/.test(get('n')) || !Number.isSafeInteger(f.n)) f.bad = 'invalid number';
  else if (!Number.isSafeInteger(f.same) || f.same < 0 || f.same === f.n) f.bad = 'invalid reference';
  else if (f.kind === 'other') f.bad = 'unknown kind';
  else if (!f.words || !f.line || !f.source) f.bad = 'missing words, line or file';
  else if (!get('score') || !isFinite(f.score) || f.score < 0 || f.score > 100) f.bad = 'invalid score';
  else if (f.kind === 'done' && f.open) f.bad = 'conflicting completion';
  else if (!open && f.kind === 'task') f.bad = 'missing task status';
  else if (f.open === false && !/^(?:false|no|n|0|closed|done|resolved)?$/i.test(open)) f.bad = 'invalid open flag';
  else if (!/^\d{4}-\d\d-\d\d$/.test(day) || (day < '2026-10-01' && f.kind !== 'history') || (day > today && !nvbEvent_(f)) || (!time && get('time'))) f.bad = 'invalid date or time';
  else {
    var stamp = day + ' ' + (time || '12:00') + ':00', format = 'yyyy-MM-dd HH:mm:ss';
    try {
      var zone = time && nwiZoneWindow_(function (tz) { return nwgInstant_(day, time, tz); }) || nwiTz_(day);
      f.when = Utilities.parseDate(stamp, zone, format);
      if (nwiFmt_(f.when, format) !== stamp) f.bad = 'invalid date or time';
    } catch (e) { f.bad = 'invalid date or time'; }
  }
  if (nvbNeedsDestination_(f.kind)) f.review = f.open === null ? 'destination and open status need review' : 'destination needs review';
  else if (f.open === null) f.review = 'open status uncertain';
  else if (f.kind === 'task' && !f.open && !nvbFinishedTask_(f.words)) f.review = 'completion not confirmed';
  return f;
}
function nvbSheet_(id) {
  if (!/^[\w-]+$/.test(String(id || ''))) throw new Error('Supply the look back Sheet id');
  var tabs = nwcFetch_(nwcSheetUrl_(id, '?fields=sheets.properties.title')).sheets.map(function (s) { return s.properties.title; });
  var tab = tabs.length === 1 ? tabs[0] : tabs.filter(function (name) { return /^(?:finds|(?:job 7:?\s*)?look back)$/i.test(name); })[0];
  if (!tab) throw new Error('Choose one Finds tab for the look back');
  var grid = nwcValues_(id, "'" + tab.replace(/'/g, "''") + "'!A:Z", 'UNFORMATTED_VALUE');
  var sig = nwcHash_(JSON.stringify([id, tab, grid]), 24), prefix = 'look:' + sig + ':', c = nvbColumns_(grid.shift() || []);
  var today = nwcDay_(new Date()), by = {}, list = [];
  grid.forEach(function (row) {
    if (!row.some(function (cell) { return String(cell == null ? '' : cell).trim(); })) return;
    var f = nvbFind_(row, c, prefix, today);
    if (by[f.n]) f.bad = by[f.n].bad = 'duplicate number';
    list.push(f); by[f.n] = f;
  });
  // Resolve forward references too. An excluded earlier telling never
  // disqualifies another row whose own words and source do check out.
  list.forEach(function (f) {
    var seen = {}, p = f;
    // A link through a different kind can connect two unrelated quotes under the same label.
    // Limit same-kind equivalence to the uninterrupted chain, retaining the full group for completions.
    f.telling = f.n;
    while (!f.bad && p.same) {
      if (seen[p.n] || !by[p.same] || by[p.same].bad === 'duplicate number') { f.bad = 'invalid reference'; break; }
      if (p.n === f.telling && by[p.same].kind === f.kind) f.telling = p.same;
      seen[p.n] = true; p = by[p.same];
    }
    f.group = p.n;
  });
  // A linked, verified completion goes first even if the Sheet is in
  // chronological order. An unproven one cannot suppress the open task.
  // Preserve the sort order used by existing cursors. Ambiguous rows were sorted with closed
  // ones by the earlier parser, but are held before verification, deduplication or filing.
  function first(f) { return f.open !== true && /^(?:done|task)$/.test(f.kind); }
  list.sort(function (a, b) { return Number(first(b)) - Number(first(a)); });
  return { rows:list, by:by, batch:prefix };
}
function backfillShow(id) {
  NWC = nwcFresh_(); NWC.previewOnly = true; nwcLoadRules_();
  var result = {}, sheet = nvbSheet_(id);
  sheet.rows.forEach(function (f) {
    var group = result[f.kind] || (result[f.kind] = { found:0, samples:[] });
    group.found++;
    if (f.bad) {
      var errors = group.invalid || (group.invalid = {});
      errors[f.bad] = (errors[f.bad] || 0) + 1;
    } else if (f.review) {
      // No raw words, names or links from unchecked rows. One count per find even when both fields need attention.
      var review = group.review || (group.review = { count:0, destination:0, unsure:0, both:0, completion:0, numbers:[] });
      review.count++; review.numbers.push(f.n);
      if (nvbNeedsDestination_(f.kind)) review.destination++;
      if (f.open === null) review.unsure++;
      if (f.review === 'completion not confirmed') review.completion++;
      if (nvbNeedsDestination_(f.kind) && f.open === null) review.both++;
    } else if (group.samples.length < 10) {
      var check = nvsCheck_(f);
      if (check.ok) group.samples.push({ n:f.n, day:f.day, words:f.words, sure:f.score });
    }
  });
  Object.keys(result).forEach(function (k) { console.log(k + ' ' + JSON.stringify(result[k])); });
  return result;
}
function nvbEvent_(f) { return f.kind === 'event' || f.kind === 'reminder'; }
function nvbMatch_(a, b) {
  var x = nwiSortWords_(a), y = nwiSortWords_(b);
  if (!x || !y) return false;
  if (x === y) return true;
  var details = /\b(?:\d+|never|no|not|cancelled|\w+n't)\b/g;
  return String(x.match(details)) === String(y.match(details)) && Math.min(x.split(' ').length, y.split(' ').length) >= 5 && nwcSameWords_(x, y) >= 0.8;
}
function nvbLinkedClosure_(f, other) {
  return f.group === other.group && f.kind === 'task' && f.open && nvfLedger_(other) && other.open === false;
}
function nvbSame_(f, other) {
  if (!!f.history !== !!other.history) return false;
  if (nvbEvent_(f) || nvbEvent_(other)) {
    if (f.kind !== other.kind || f.day !== other.day || f.time !== other.time) return false;
  }
  if (f.group === other.group) {
    // Linked events from the same experience can have distinct kinds and distinct evidence.
    // Only a verified completion supersedes a linked open request. Callers compare against
    // previously verified rows, never an unfiled or uncertain completion.
    // A repeated request can follow a completion, even for the same label. Missing times
    // on the same day cannot establish order. Never use the noon fallback as evidence.
    if (nvbLinkedClosure_(f, other)) return other.day > f.day ||
      !!(other.day === f.day && other.time && f.time && other.time > f.time);
    if (f.kind === other.kind && f.telling === other.telling) return true;
    return f.day === other.day && f.time === other.time && f.words === other.words;
  }
  if (f.kind !== other.kind || (f.day !== other.day && !(f.open && other.open))) return false;
  return nvbMatch_(f.words, other.words) || nvbMatch_(f.line, other.line);
}
function nvbOld_(f, today) {
  var t = new Date(today + 'T00:00:00Z');
  t.setUTCDate(1);
  var max = new Date(+t - 86400000).getUTCDate();
  t.setUTCMonth(t.getUTCMonth() - 1);
  t.setUTCDate(Math.min(Number(today.slice(-2)), max));
  return f.open && !nvbEvent_(f) && f.day < t.toISOString().slice(0, 10);
}
function nvbRecent_(f, rows, today) {
  // Use the actual date of a second, independently verified mention, never
  // the timestamp at which an old find happened to be imported.
  var from = new Date(Date.parse(today) - 14 * 86400000).toISOString().slice(0, 10);
  if (rows.some(function (p) {
    if (p.bad || p.review || p === f || p.kind !== f.kind || p.open !== true || p.day < from || p.day > today || !nvbSame_(p, f)) return false;
    var check = nvsCheck_(p);
    return check.ok && !check.history && (check.link !== f.link || p.heading !== f.heading || p.words !== f.words);
  })) return true;
  // A fresh note he wrote in the app can also be a sign. Ignore generated
  // records, the last-edit clock and statements that he already did it.
  function step(t) { return nwiSortWords_(t).replace(/^(?:i )?(?:still )?(?:need to|must|have to|want to|should|plan to|remember to) /, ''); }
  var key = step(f.words);
  if (key.split(' ').length < 2) return false;
  var seen = {};
  for (var ms = Date.parse(today); ms >= Date.parse(from); ms -= 86400000) {
    var day = new Date(ms).toISOString().slice(0, 10).replace(/-/g, '_');
    var keys = ['notes:' + day, 'dump:captures:' + day.slice(0, 7)];
    if (keys.some(function (id) {
      if (seen[id]) return false;
      seen[id] = true;
      var doc = nwcFsGet_(id) || {};
      return (doc.notes || doc.entries || []).some(function (e) {
        if (!e || e.deleted || e.consolidator || e.device === NWC_DEVICE || e.source && e.source !== 'app' || !e.text) return false;
        var at = nwaMs_(e.at), date = at && nwcDay_(new Date(at));
        return date && date >= from && date <= today && at <= Date.now() && nvsSafe_(e.text, nvsSettings_()) &&
          /^(?:i )?(?:still )?(?:need to|must|have to|want to|should|plan to|remember to) /i.test(e.text.trim()) && step(e.text) === key;
      });
    })) return true;
  }
  return false;
}

function nvbAlready_(s, sheet, f, related) {
  if (s.seen.some(function (n) {
    var other = sheet.by[n];
    if (other.bad || other.review) return false;
    if (other.history === undefined) other.history = !!(s.past && s.past.indexOf(n) >= 0);
    var closure = nvbLinkedClosure_(f, other);
    if (nvbSame_(f, other)) {
      if (!closure) return true;
      // A batch may have started before the proof check. Don't trust its old seen list.
      var proof = nvsCheck_(other);
      if (proof.ok && !proof.history) return true;
    }
    // These are verified different finds. Don't let a similar summary or a fuzzy second pass
    // drop one label. Only exempt unchanged targets actually filed from this linked group.
    if (related && f.group === other.group && (f.kind !== other.kind || closure) && !other.history && s.filed.indexOf(n) >= 0) {
      var target = nvfTarget_(other);
      if (target) related[target.prefix] = true;
      else if (nvfLedger_(other)) related[nvfTag_(other)] = true;
    }
    return false;
  })) return 'another telling in this Sheet';
  var prior = NWC.logRows.concat(NWC.justLogged || []).some(function (r) {
    if (!r.Quote || r.Kind === 'ai_context' || /^dry(?:-run)?$/.test(r.Status) || r.Status === 'error' || r.Item_Id === f.id) return false;
    if (String(r.Item_Id || '').indexOf(s.batch) === 0) return false;
    if (!nvbMatch_(r.Quote, f.words) && !nvbMatch_(r.Quote, f.line)) return false;
    if (nvbEvent_(f) || /^(?:joy|win|challenge|rep|done|note)$/.test(f.kind)) {
      var p = nwcParsePlan_(r);
      if (!p) throw new Error('Cannot check the earlier find');
      var day = p.look ? p.look.day : (p.it || {}).day || ((p.u || {}).when && nwcDay_(new Date(p.u.when)));
      if (day && day !== f.day) return false;
      if (nvbEvent_(f) && p.look && p.look.time !== f.time) return false;
    }
    return true;
  });
  if (prior) return 'already in the log';
  if (nwcLedger_().rows.some(function (r) {
    var mark = /^(\[look:[^\]]+\] )([a-f0-9]{20}) /.exec(String(r.Comments || ''));
    if (related && mark && related[mark[1]] && nvfRowSig_(r) === mark[2]) return false;
    return [r.Parent_Task, r.Step_Action].some(function (t) { return t && (nvbMatch_(t, f.words) || nvbMatch_(t, f.line)); });
  })) return 'already in the Ledger';
  return nvfInApp_(f, related) ? 'already in the app' : '';
}
function nvbReceipt_(f, result) {
  if (result.status !== 'filed') return result;
  var u = { label:'Look back #' + f.n, link:f.link, when:f.when, own:true, text:f.words };
  var it = { kind:f.history ? 'history' : f.kind, quote:f.words, confidence:f.score / 100 };
  nwcLogRow_(u, it, { id:f.id, went:result.reason, status:f.history ? 'ignored' : 'filed', plan:{
    u:u, it:it, look:f, where:result.where, before:null, reason:result.reason
  } });
  nwcFlush_();
  return result;
}
function nvbRecover_(s) {
  var f = s.pending;
  if (!f) return null;
  f.when = new Date(f.when);
  var r = NWC.ids[f.id];
  if (r) return { status:'filed', reason:r.Went_To };
  if (f.history) return null;
  var result = nvbEvent_(f) ? nveRecover_(f) : nvfRecover_(f);
  return result && nvbReceipt_(f, result);
}
function nvbFile_(s, sheet, f) {
  function out(why) { return { status:'out', reason:why }; }
  if (f.bad) return out(f.bad);
  // LookFile uses !open to mean finished. Never let an uncertain row reach it, a calendar,
  // history, a deduplication decision or the pending-write journal.
  if (f.review) return out(f.review);
  var check = nvsCheck_(f);
  if (!check.ok) {
    // An existing entry can still be counted, but it never proves completion of a linked task.
    var existing = check.reason === 'completion not confirmed' && nvbAlready_(s, sheet, f);
    return existing ? { status:'there', reason:existing, unproven:true } : out(check.reason);
  }
  f.link = check.link; f.history = check.history;
  var related = Object.create(null), dup = nvbAlready_(s, sheet, f, related);
  if (dup) return { status:'there', reason:dup };
  if (!f.history) {
    if (!f.open && /^(worry|question)$/.test(f.kind)) return out('already resolved');
    var today = nwcDay_(new Date());
    if (nvbOld_(f, today) && !nvbRecent_(f, sheet.rows, today)) return out('no verified recent mention');
  }
  // Save enough to recover or undo even if the Sheet itself disappears.
  // Never stage excluded words. The row number only advances after the receipt.
  s.pending = f; nvbSave_(s);
  var answer = f.history ? { status:'filed', reason:'kept for the history page', where:{ history:true } } :
    nvbEvent_(f) ? nveFile_(f) : nvfFile_(f, related);
  return nvbReceipt_(f, answer);
}
function nvbCount_(s, f, result) {
  // Existing batches counted the four newly recognized labels in the 'other' bucket.
  var c = s.counts[f.kind] || (nvbNeedsDestination_(f.kind) && s.counts.other);
  if (!c) throw new Error('Missing look back counter');
  if (!/^(?:out|there|filed)$/.test(result.status) || !result.reason) throw new Error('Missing look back result');
  c[result.status]++;
  var reason = f.history && result.status === 'filed' ? 'history' : result.reason;
  c.reasons[reason] = 1 + (c.reasons[reason] || 0);
  if (result.status !== 'out' && !result.unproven) {
    s.seen.push(f.n);
    if (f.history) (s.past || (s.past = [])).push(f.n);
  }
  if (result.status === 'filed') s.filed.push(f.n);
  delete s.pending;
  s.next++; nvbSave_(s);
}
function nvbTotals_(s, reasons) {
  return Object.keys(s.counts).map(function (k) {
    var c = s.counts[k];
    if (c.found !== c.filed + c.there + c.out) throw new Error('Unfinished look back');
    return k.replace(/_/g, ' ') + ' ' + c.found + ' found, ' + c.filed + ' filed, ' + c.there + ' there already, ' + c.out + ' left out' +
      (reasons ? ' (' + Object.keys(c.reasons).map(function (r) { return r + ' ' + c.reasons[r]; }).join(', ') + ')' : '');
  }).join(' · ') || 'No finds';
}
function nvbFinish_(s) {
  var undo = s.mode === 'undo', id = s.batch + s.mode;
  var summary = undo ? 'Undo complete. ' + s.removed + ' taken out, ' + s.kept + ' kept because they changed.' : nvbTotals_(s, true);
  if (!NWC.ids[id]) {
    nwcLogRow_({ label:'Look back' }, null, { id:id, kind:'no_action', status:'ignored', went:summary, plan:{counts:s.counts} });
    nwcFlush_();
  }
  if (!undo) nwiSet_('NVB_TOTALS', JSON.stringify({ at:Date.now(), text:nvbTotals_(s, false), id:id }));
  s.result = summary; s.mode = undo ? 'undone' : 'done'; nvbSave_(s);
  nwiPropDrop_('NVB_BATCH');
  return summary;
}
function nvbLine_(now) {
  var v = nwiJson_('NVB_TOTALS', {});
  if (v.text && now.getTime() - v.at < 86400000) return { k:'Look back', id:v.id, t:v.text };
}
function nvbRemove_(plan) {
  var f = plan.look;
  f.when = new Date(f.when);
  return nvbEvent_(f) ? nveUndo_(f, plan.where) : nvfUndo_(f, plan.where);
}
function nvbUndo_(s) {
  nwiPropDrop_('NVB_TOTALS');
  var count = 0;
  if (s.pending) {
    var result = nvbRecover_(s);
    if (result) nvbCount_(s, s.pending, result);
    else { delete s.pending; nvbSave_(s); }
    // Re-read the log on the next pass when a receipt has just been added.
    if (result && !NWC.ids[s.batch + s.filed[s.filed.length - 1]].row) return 'Undo will continue next run';
  }
  while (s.filed.length && !nwcOut_() && count++ < NVB_PORTION) {
    var id = s.batch + s.filed[s.filed.length - 1], r = NWC.ids[id], p = r && nwcParsePlan_(r);
    if (!p || !p.look || p.look.id !== id || !p.where) throw new Error('Cannot verify a look back receipt');
    var f = p.look;
    var removed = r.Went_To === 'look back reversed';
    if (r.Went_To !== 'kept his later change' && !removed) {
      removed = f.history || nvbRemove_(p);
      nwcSetLogCells_(r, { Status:'corrected', Went_To:removed ? 'look back reversed' : 'kept his later change' });
      if (removed && !f.history) nwcAddCorrection_(r, 'ignore', p);
    }
    if (f.history) s.history = true;
    if (removed) s.removed++; else s.kept++;
    s.filed.pop(); nvbSave_(s);
  }
  if (s.filed.length || nwcOut_()) return 'Undo will continue next run';
  if (s.history && !nwjWithdraw_(s.batch)) return 'Undo is waiting for the history page';
  return nvbFinish_(s);
}
function nvbRun_(s, sheet) {
  if (s.mode === 'done' || s.mode === 'undone') { nwiPropDrop_('NVB_BATCH'); return s.result; }
  if (s.mode === 'undo') return nvbUndo_(s);
  sheet = sheet || nvbSheet_(s.sheet);
  if (sheet.batch !== s.batch) throw new Error('Look back Sheet changed. Restore the original rows or run backfillUndo().');
  var count = 0;
  while (s.next < sheet.rows.length && !nwcOut_() && count++ < NVB_PORTION) {
    var f = sheet.rows[s.next], result = nvbRecover_(s) || nvbFile_(s, sheet, f);
    nvbCount_(s, f, result);
  }
  if (s.next === sheet.rows.length && !nwcOut_()) return nvbFinish_(s);
  return s.next + ' of ' + sheet.rows.length + ' checked. The hourly runs will continue.';
}
function nvbResume_() {
  if (!nwcIsLive_() || !nwiProp_('NVB_BATCH') || nwcOut_()) return;
  var s = nvbRead_();
  if (!s || s.batch !== nwiProp_('NVB_BATCH')) throw new Error('Verify the look back cursor');
  var result = nvbRun_(s);
  NWC.notes.push(s.mode === 'done' ? 'Look back finished. Counts in Log.' : result);
}
function backfillNow(id) {
  return nwgByHand_(function () {
    if (!nwcIsLive_()) return 'Dry run. Use backfillShow(id) to see the finds.';
    var s = nvbRead_(), sheet = nvbSheet_(id);
    if (s && s.batch !== sheet.batch && s.mode !== 'undone') throw new Error('Restore the previous Sheet or run backfillUndo() first.');
    if (!s || s.batch !== sheet.batch) {
      s = { sheet:id, batch:sheet.batch, mode:'file', next:0, seen:[], filed:[], counts:{} };
      sheet.rows.forEach(function (f) {
        var c = s.counts[f.kind] || (s.counts[f.kind] = {found:0, filed:0, there:0, out:0, reasons:{}});
        c.found++;
      });
      nvbSave_(s);
    }
    nwiSet_('NVB_BATCH', s.batch);
    return nvbRun_(s, sheet);
  });
}
function backfillUndo() {
  return nwgByHand_(function () {
    if (!nwcIsLive_()) return 'Dry run. Nothing removed.';
    var s = nvbRead_();
    if (!s || s.mode === 'undone') return 'No look back to undo';
    if (s.mode !== 'undo') {
      s.mode = 'undo'; s.removed = 0; s.kept = 0;
      nvbSave_(s);
    }
    nwiSet_('NVB_BATCH', s.batch);
    return nvbUndo_(s);
  });
}
