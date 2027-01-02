// NW Inbox, Fallback.gs: the short brief (Dec 30, 2026).
// The full brief is the last step of a full run. On Dec 30 the 2:20 PM run was stopped by Google at 6 minutes, before its brief, and its time used up the rest of the
// day's 80 minutes. Every hour after that was skipped, and the brief stayed at 1:21 PM.
// Now an hour without a full run still reads two things, the Ledger and the calendar, and brings those lines up to date. It takes a few seconds, asks no model, and
// says on the brief what is new and what is from the last full one (`partial`, docs/DATA-FORMAT.md).
//  - One writer: it runs inside the hourly run, under the same lock, and only writes over the brief it has read. A full brief written meanwhile stays.
//  - Checked first: a Ledger that comes back without its columns, or with far fewer rows than last time, changes nothing. No calendar: the brief says so.
//  - His corrections stay: edits and answers are kept elsewhere by line id, and the ids are the same. A question he has answered does not come back.
//  - It ends by itself: the next full brief replaces all of it, also the note that it was a short one.
// The calendar gives times only: anyone can read the app's database (docs/DATA-FORMAT.md). The app shows the names from its own copy.
// Switch: Script Property BRIEF_FALLBACK, "false" turns it off.
var NWF_BUDGET_MS = 45 * 60000;   // no time for a full run: the brief is this old
var NWF_LATE_MS = 90 * 60000;     // before a full run: this old means the run before never got to its brief
var NWF_GAP_MS = 20 * 60000;      // between two tries
var NWF_RUN_S = 40, NWF_DAY_S = 300; // seconds for one, and for all of a day, on top of CONSOLIDATE_BUDGET_MINUTES (80 of Google's 90)
var NWF_COLUMNS = ['Done', 'Bucket', 'Parent_Task', 'Step_Num', 'Step_Action', 'Deadline', 'Comments'];

// why: "budget" (this hour has no full run) or "late" (one is about to start). Never throws: a full run goes on whatever happens here. True when it was written.
function nwfRun_(why) {
  if (!(typeof nwcBriefRows_ === 'function')) return false; // while Consolidate.gs is still being installed
  if (!nwcIsLive_() || !nwiProp_('HANDOFF_DOC_ID') || nwiProp_('BRIEF_FALLBACK') === 'false') return false; // no handoff set up: the full run writes no brief either (nwcHandoff_)
  var now = new Date(), t0 = now.getTime(), day = nwcDay_(now), sent = Number(nwcGetJson_('BRIEF_SIG', {}).at) || 0;
  if (t0 - sent < (why === 'late' ? NWF_LATE_MS : NWF_BUDGET_MS)) return false;
  var st = nwiJson_('NWF_STATE', {}), used = st.day === day ? Number(st.s) || 0 : 0;
  if (t0 - (Number(st.at) || 0) < NWF_GAP_MS || used + NWF_RUN_S > NWF_DAY_S) return false;
  // The whole possible cost is noted first: a run that Google stops here has paid for itself.
  var next = { day: day, at: t0, s: used + NWF_RUN_S, rows: Number(st.rows) || 0 }, was = NWC.finishBy, ok = false;
  nwiSet_('NWF_STATE', JSON.stringify(next));
  NWC.finishBy = Math.min(was || Infinity, t0 + NWF_RUN_S * 1000); // no waiting for a busy Sheets
  try { ok = nwfWrite_(why, now, next); }
  catch (e) { NWC.notes.push('short brief: ' + e.message); }
  finally {
    NWC.finishBy = was;
    next.s = Math.round((used + (Date.now() - t0) / 1000) * 10) / 10;
    nwiSet_('NWF_STATE', JSON.stringify(next));
  }
  return ok;
}
function nwfWrite_(why, now, state) {
  var old = nwiFsValue_('brief:today'), t0 = now.getTime(), at = old ? Date.parse(old.at) : 0;
  if (old && t0 - at < (why === 'late' ? NWF_LATE_MS : NWF_BUDGET_MS)) return false; // the app has a newer one than the script remembers
  var L = nwcLedgerNow_(), bad = nwfLedgerBad_(L, state.rows);
  if (bad) { NWC.notes.push('short brief not written: ' + bad); return false; }
  var read = { ledger: new Date(NWC.ledgerAt).toISOString() }, cal = null;
  try { cal = nwfCalendar_(now); read.calendar = new Date().toISOString(); } catch (e) { NWC.notes.push('short brief: the calendar was not read'); }
  var answers = old ? nwiFsValue_('brief:answers') : null; // read before anything is written: without it an answered question could come back
  if (why === 'budget' && typeof nwulSync_ === 'function') nwulSync_(L,now);
  var body = nwfBody_(old, answers, L, cal, read, why, now);
  if (!nwcFsWrite_('brief:today', { lines: [] }, function (v) {
    if (old ? v.at !== old.at : v.at) return 0; // somebody wrote a newer one
    Object.keys(v).forEach(function (k) { delete v[k]; });
    Object.assign(v, body, { at: now.toISOString(), u: t0, device: NWC_DEVICE });
    return 1;
  })) return false;
  state.rows = L.rows.length;
  nwcPut_('BRIEF_SIG', JSON.stringify({ sig: '', at: t0 })); // no sig: the next full brief is written even when it says the same as the last full one
  try { nwcBriefDay_(body, now, []); } catch (e) { NWC.notes.push('the brief of the day was not kept: ' + e.message); }
  NWC.notes.push('short brief written: Ledger' + (cal ? ' and calendar' : ' only'));
  return true;
}
// '' when the Ledger that was read can be trusted. A sheet that is being sorted, filtered or restored can come back almost empty for a moment.
function nwfLedgerBad_(L, before) {
  var miss = NWF_COLUMNS.filter(function (c) { return !(c in L.idx); });
  if (miss.length) return 'the Ledger has no column ' + miss.join(', ');
  if (!L.rows.length) return 'the Ledger came back empty';
  return before && L.rows.length < before * 0.6 ? 'the Ledger came back with ' + L.rows.length + ' rows, last time ' + before : '';
}
// What is still to come today in his main calendar: [{ at }], the times only.
function nwfCalendar_(now) {
  var end = nwgInstant_(nwgNext_(nwcDay_(now), 1), '00:00', nwiTz_(now));
  return nwgCalendar_(now, new Date(end)).filter(function (e) { return !e.whole && e.at > now.getTime() && e.at < end; }).map(function (e) { return { at: e.at }; });
}
function nwfClock_(ms) { return nwcHandoffClock_(nwiFmt_(new Date(ms), 'HH:mm')); }
function nwfBody_(old, answers, L, cal, read, why, now) {
  old = old || {};
  var today = nwcDay_(now), same = old.day === today, full = (old.partial && old.partial.full) || old.at || '', list = [];
  nwcBriefRows_(L, now, function (rank, key, line) { list.push({ rank: rank, key: key, line: line }); });
  if (cal && cal.length) list.push({ rank: 1, key: '0', line: { k: 'Calendar', id: 'cal:today:' + today, when: nwfClock_(cal[0].at), t: cal.length === 1 ? 'the last thing with a time today' : 'the next thing with a time; ' + (cal.length - 1) + ' more today', url: 'https://calendar.google.com/calendar/u/0/r/day' } });
  var late = typeof nwhLate_ === 'function' && nwhLate_(now);
  if (late) list.push(late);
  list.sort(function (a, b) { return a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0); });
  // What he has answered since the last full brief is settled, whatever that brief still says about it.
  var said = {};
  nwaArr_(answers && answers.entries).forEach(function (e) { if (e && !e.deleted && e.applied && (!full || e.applied >= full)) said[e.item] = 1; });
  var open = function (x) { return x && x.id && !said[x.id]; };
  // Lines of the last full brief that come from somewhere else stay as they were. On a new day only the ones that are not about yesterday.
  var kept = nwaArr_(old.lines).filter(open).filter(function (x) {
    if (/^(?:watch:late:|row:|cal:today:|cal:next:|marked$|maybe$)/.test(x.id)) return false;
    if (/^cal:leave:/.test(x.id)) return same && nwfLater_(x.when, now);
    return same || /^(?:drafts|provider|way):/.test(x.id);
  });
  // `at` is when it was finished, not when it was marked: something of last week that was marked today stays today.
  var yesterday = nwcDay_(new Date(now.getTime() - 86400000)), marked = nwaArr_(old.marked).filter(function (m) { return open(m) && (same || String(m.at || '').slice(0, 10) >= yesterday); });
  var tail = marked.length ? [{ k: marked.some(function (m) { return m.closed; }) ? 'Marked done or closed since yesterday' : 'Marked done since yesterday', id: 'marked', t: String(marked.length), n: marked.length }] : [];
  var fresh = nwcOpenLines_(list.map(function (x) { return x.line; })), room = Math.max(6, NWC_BRIEF_MAX - tail.length - kept.length);
  fresh = fresh.slice(0, room);
  nwcBriefAge_(L, fresh, today); // his taps on these lines are taken by their tags
  var body = { day: today, tz: nwiTz_(now), lines: fresh.concat(kept).slice(0, NWC_BRIEF_MAX - tail.length).concat(tail), marked: marked, maybe: nwaArr_(old.maybe).filter(open),
    partial: { full: full, why: why, read: read } };
  if (old.how) body.how = old.how;
  if (old.review) body.review = old.review;
  if (typeof nwulCount_ === 'function') nwulCount_(body,old);
  var asks = nwaArr_(old.asks).filter(function (x) { return open(x) && Number(x.until) > now.getTime(); });
  if (asks.length) body.asks = asks;
  var pointers = nwaArr_(old.logRows).filter(function (x) {
    return x && open(x) && /^check:[a-f0-9]{12}$/.test(x.id) && Number.isInteger(x.row) &&
      x.row >= 2 && Number.isFinite(x.until) && x.until > now.getTime();
  }).map(function (x) { return {id:x.id,row:x.row,until:x.until}; });
  if (pointers.length) body.logRows = pointers;
  if (typeof nwcQuietChecks_ === 'function') nwcQuietChecks_(body);
  if (NWC.loops && typeof nwopBrief_ === 'function') nwopBrief_(body);
  else if (Array.isArray(old.loops)) body.loops = old.loops.filter(function (x) {
    return x && /^(?:thread|l[a-z0-9]+-[a-z0-9]+)$/.test(x.id) && Number.isFinite(x.at) &&
      /^(?:DONE|READY FOR ME|STUCK|STALE|MISSED|CONTINUE|CLOSED)$/.test(x.status);
  }).map(function (x) { return {id:x.id,status:x.status,at:x.at}; });
  var first = nwcFirst_(); // the card with people to call: from where it is kept, not from the old brief
  if (first.length) body.first = first.map(function (x) { return { at: x.at, id: x.id }; });
  return body;
}
function nwfLater_(when, now) { // "3:05 PM" is still to come today
  var m = /^(\d{1,2}):(\d\d) ([AP])M$/.exec(String(when || ''));
  return !!m && ('0' + (Number(m[1]) % 12 + (m[3] === 'P' ? 12 : 0))).slice(-2) + ':' + m[2] > nwiFmt_(now, 'HH:mm');
}
// By hand, in the editor. Writes nothing: how old the brief is, and what a short one would read now.
function checkFallback() {
  NWC = nwcFresh_();
  var out = [], old = nwiFsValue_('brief:today'), now = new Date();
  out.push(old ? 'The brief in the app is ' + Math.round((now.getTime() - Date.parse(old.at)) / 60000) + ' minutes old' + (old.partial ? ', a short one' : ', a full one') + '.' : 'There is no brief in the app.');
  try { var L = nwcReadLedger_(); out.push('Ledger: ' + (nwfLedgerBad_(L, Number(nwiJson_('NWF_STATE', {}).rows) || 0) || L.rows.length + ' rows') + '.'); } catch (e) { out.push('Ledger: not read, ' + e.message); }
  try { out.push('Calendar: ' + nwfCalendar_(now).length + ' things with a time still to come today.'); } catch (e) { out.push('Calendar: not read, ' + e.message); }
  out.push('Seconds left today: ' + Math.max(0, Math.round(nwcBudgetLeft_())) + ' for full runs; the short brief is ' + (nwiProp_('BRIEF_FALLBACK') === 'false' ? 'off' : nwcIsLive_() ? 'on' : 'off, dry run') + '.');
  Logger.log(out.join('\n'));
  return out;
}
