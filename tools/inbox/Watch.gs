// Watch.gs (Dec 26, 2026): says in the brief when something stopped coming in. On Dec 25, 2026 nothing from Drive was read from 3:21 to 10:06 PM and nothing said so.
// Four things are watched, and a line stands in the brief only while one of them is wrong:
//   - a source (Gmail, Drive, the Brain Dump, the app, voice memos …) that gave an error in every run for NWH_QUIET_MS or longer;
//   - a source that brings something nearly every day and brought nothing that was read for more than a day (a rule can leave everything out without any error);
//   - a recording of the last three days whose transcript is stuck;
//   - a permission Google does not give the script (Access.gs), at once: until Dec 26, 2026 two things were switched on for five days that it was never allowed to do.
// The brief is saved in the app, so a line never holds a file name, a sender or the text of an error.
// Kept by the script: NWC_HEALTH = { "<step>": { since, last, why } }, only while a step fails.
var NWH_QUIET_MS = 3 * 3600000, NWH_DAY = 86400000;
var NWH_STEPS = { 'Brain Dump': 'your Brain Dump', 'App entries': "what you save in Nikhil's World", 'Voice memos': 'your voice memos', 'Screenshots': 'your screenshots', 'Gmail': 'your mail', 'Drive': 'your Drive files', 'Fireflies': 'the Fireflies transcripts', 'Personal sheets': 'your sheets', 'Calendar': 'your calendar', 'handoff Doc': 'the handoff Doc', 'comments in the brief': 'your comments in the brief', 'answers': 'your taps in the brief' };
var NWH_SOURCES = { 'Brain Dump': 'your Brain Dump', 'email': 'your mail', 'Voice memo': 'your voice memos', 'Drive': 'your Drive files' };

function nwhWhy_(e) {
  var m = String((e && e.message) || e || ''), c = Number(e && e.code) || Number((/\b([45]\d\d)\b/.exec(m) || [])[1]) || 0;
  if (e && e.cap || /daily model cap/i.test(m)) return 'today\'s model calls are used up; it goes on after midnight';
  if (c === 401 || c === 403 || /permission|authoriz|scope/i.test(m)) return 'Google refuses it: the script needs your permission again';
  if (c === 404) return 'something it reads is not there any more';
  if (c === 429 || c >= 500 || /busy|timed? ?out|unavailable/i.test(m)) return 'Google was busy each time';
  return 'an error each time; the NW Inbox log has it';
}
NWH_STEPS['Brain Dump filing'] = 'filing new Brain Dump lines';
NWH_STEPS['Older Drive files'] = 'your older Drive files';
NWH_STEPS['Older app entries'] = 'your older app entries';
NWH_STEPS['Older voice memos'] = 'your older voice memos';
NWH_STEPS['Older screenshots'] = 'your older screenshots';
// After each step of a run (nwcRun_). err: what stopped it, or null. The end of its share of the time is no error.
function nwhStep_(name, err) {
  if (!nwcIsLive_() || !NWH_STEPS[name]) return;
  var h = NWC.health = NWC.health || nwcGetJson_('NWC_HEALTH', {}), now = Date.now();
  if (err && (err.step || /time limit reached|share of the time/.test(err.message || ''))) return;
  if (err) h[name] = { since: (h[name] || {}).since || now, last: now, why: err.filing ? 'no filing time left after reading the Doc' : nwhWhy_(err) };
  else if (h[name]) delete h[name]; else return;
  NWC.healthNew = true;
}
function nwhSave_() { if (NWC && NWC.healthNew) { nwcPut_('NWC_HEALTH', JSON.stringify(NWC.health)); NWC.healthNew = false; } }
function nwhAt_(ms) { return nwcHandoffLabel_(nwcDay_(new Date(ms))) + ', ' + nwcHandoffClock_(nwiFmt_(new Date(ms), 'HH:mm')); }

// A source of the log that is quiet: the time of the last row that was read, when it had some on at least 5 of the 6 days before the last one and has none for 30 hours.
// Dec 26, 2026: once it is quiet it stays on the list until something comes in again, two weeks at most; until then the warning went away after four days although nothing came.
function nwhQuiet_(now) {
  var by = {}, out = [], kept = nwcGetJson_('NWC_QUIET', {}), was = JSON.stringify(kept);
  (NWC.logRows || []).forEach(function (r) {
    if (!NWH_SOURCES[r.Source] || /^ignored: newsletter/.test(String(r.Went_To)) || !r.Time) return;
    var s = by[r.Source] = by[r.Source] || { days: {}, last: '' }, t = String(r.Time); s.days[t.slice(0, 10)] = 1; if (t > s.last) s.last = t;
  });
  var edge = nwiFmt_(new Date(now.getTime() - 30 * 3600000), 'yyyy-MM-dd HH:mm:ss');
  Object.keys(by).forEach(function (k) {
    var s = by[k], n = 0;
    if (s.last >= edge || kept[k] && s.last > kept[k].last) delete kept[k];
    if (s.last >= edge) return;
    for (var d = 2; d <= 7; d++) if (s.days[nwcDay_(new Date(now.getTime() - d * NWH_DAY))]) n++;
    if (n >= 5 && !kept[k]) kept[k] = { last: s.last, at: now.getTime() };
    if (kept[k] && now.getTime() - kept[k].at < 14 * NWH_DAY) out.push({ k: k, last: s.last });
  });
  if (JSON.stringify(kept) !== was) nwcPut_('NWC_QUIET', JSON.stringify(kept));
  return out;
}
// Recordings of the last three days whose transcript is stuck: held by the worker, or waiting for more than 12 hours.
function nwhStuck_(now) {
  if (typeof nwtGemini_ === 'function' && !nwtGemini_()) return null; // Dec 31, 2026: he turned Gemini off, so they wait on purpose (Recorder.gs)
  var props = NWI_HELD_PROPS || PropertiesService.getScriptProperties().getProperties(), n = 0, first = 0;
  Object.keys(props).forEach(function (k) {
    if (k.indexOf('NWI_CLOUD_') !== 0) return;
    var s = null; try { s = JSON.parse(props[k]); } catch (e) { return; }
    var at = s && Date.parse(s.recorded || ''), age = now.getTime() - at;
    if (!(at > 0) || age > 3 * NWH_DAY || s.phase === 'cleared') return;
    if (s.phase === 'held' || age > 12 * 3600000) { n++; first = first ? Math.min(first, at) : at; }
  });
  return n ? { n: n, first: first } : null;
}
// What needs a permission that is not there, by what it is for.
var NWH_ACCESS = { 'calendar.events.owned': 'putting entries into your calendar', 'gmail.compose': 'writing mail drafts', 'gmail.readonly': 'reading your mail', 'drive': 'reading your Drive', 'documents': 'writing your Docs', 'spreadsheets': 'your Ledger' };
function nwhAccess_() {
  var gone = []; try { gone = nwxMissing_(); } catch (e) { return ''; }
  if (nwcCfg_('CONSOLIDATE_CALENDAR') !== 'true') gone = gone.filter(function (s) { return s !== 'calendar.events.owned'; });
  if (nwcCfg_('CONSOLIDATE_DRAFTS') !== 'true') gone = gone.filter(function (s) { return s !== 'gmail.compose'; });
  return gone.map(function (s) { return NWH_ACCESS[s]; }).filter(Boolean).join(' and ');
}
// One warning even if several steps are behind. Use only fixed labels, never
// data from a source or an error message. Both kinds of brief refresh it.
function nwhLate_(now) {
  var turns = nwiJson_('NWC_TURNS', {}), missing = [], names = {
    'Gemini proposals': 'checking Gemini suggestions', 'Due follow-ups': 'checking follow-ups',
    'Prediction review': 'reviewing predictions', Calendar: 'updating the calendar',
    learning: 'learning from changes', 'true now': 'updating what is true now',
    'open things': 'checking what is still open', history: 'updating history'
  };
  Object.keys(names).forEach(function (name) {
    var t = turns[name];
    if (t && now.getTime() - (t.done || t.since) >= NWH_DAY) missing.push(names[name]);
  });
  if (!missing.length) return null;
  return { rank: 0.45, key: 'late', line: { k: 'Behind', id: 'watch:late:' + nwcDay_(now),
    t: 'The hourly check has gone 24 hours without finishing ' + missing.join(', ') + '. It will try again.' } };
}
function nwhBrief_(now) {
  var no = nwhAccess_(), out = no ? [{ rank: 0.4, key: '0', line: { k: 'Needs your yes', id: 'watch:access:' + nwcDay_(now), t: no + ': Google has no permission from you for it. At the Mac open the NW Inbox script, run accessNow and tick every box' } }] : [], add = function (id, t) { out.push({ rank: 0.5, key: String(out.length), line: { k: 'Not coming in', id: 'watch:' + id + ':' + nwcDay_(now), t: t } }); }, h = NWC.health || nwcGetJson_('NWC_HEALTH', {}), bad = {};
  Object.keys(h).forEach(function (k) {
    var x = h[k]; if (!NWH_STEPS[k] || now.getTime() - x.since < NWH_QUIET_MS || now.getTime() - x.last > 12 * 3600000) return;
    bad[k] = 1; add(nwcHash_(k, 8), NWH_STEPS[k] + ', since ' + nwhAt_(x.since) + ' (' + x.why + '). Nothing is lost: it is read as soon as it works');
  });
  try { nwhQuiet_(now).forEach(function (q) { var step = q.k === 'email' ? 'Gmail' : q.k === 'Voice memo' ? 'Voice memos' : q.k; if (!bad[step]) add(nwcHash_(q.k, 8), NWH_SOURCES[q.k] + ': nothing new was read since ' + nwcHandoffLabel_(q.last.slice(0, 10)) + ', ' + nwcHandoffClock_(q.last.slice(11, 16)) + ', and usually something comes every day'); }); } catch (e) { /* the log's times could not be read */ }
  try { var s = nwhStuck_(now); if (s) add('voice', (s.n === 1 ? 'the transcript of one recording is' : 'the transcripts of ' + s.n + ' recordings are') + ' stuck, the first from ' + nwhAt_(s.first) + '. The recordings are safe in Drive'); } catch (e) { /* looked at again next time */ }
  var late = nwhLate_(now);
  return out.slice(0, 3).concat(late ? [late] : []);
}
