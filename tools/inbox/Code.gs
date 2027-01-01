// NW Inbox — a separate Apps Script project ("NW Inbox"), not part of tools/drive-backup.gs.
// Code.gs: settings, helpers, setupInbox(). Voice.gs: voice memos to text. Fireflies.gs: Fireflies to Drive.
// Secrets are Script Properties. The transcript destinations are the docs listed in TRANSCRIPTS_DOC_IDS (Voice.gs). See INSTALL.md.
// No Anthropic / Claude API is called anywhere here. Transcription is Gemini on Vertex AI only.

var NWI_DEFAULTS = {
  GCP_PROJECT: 'nikhils-world',
  VERTEX_MODEL: 'gemini-3.5-flash-lite', // supported audio/transcription pilot
  VERTEX_REGION: 'global',              // supported global endpoint
  TIME_ZONE: 'America/Anchorage',        // the fallback; TZ_SCHEDULE (below) changes it by date
  DAILY_CAP_MINUTES: '120',
  INLINE_MAX_MB: '20',                   // bigger files go through the Cloud Storage bucket
  AUDIO_KBPS_ESTIMATE: '32',             // low on purpose: guesses a memo longer than it is, so the cap errs safe
  ENABLE_FIREFLIES: 'false',
  ENABLE_ACOUSTIC_NOTES: 'true',
  FIREFLIES_DOC_NAME: 'Fireflies Transcript {date} {context}'
};
var NWI_TRANSCRIPTS_TITLE = 'NW Inbox — Automatic Voice Memo Transcripts';
// The first transcript doc. Since Nov 29, 2026 it is no longer the only allowed one: the docs that may be written are the
// ones in TRANSCRIPTS_DOC_IDS (Voice.gs, nwiTranscriptIds_), which starts with this one.
var NWI_AUTO_DOC_ID = '18IPx6CCBQF9otXvNJt7fbMQ5bNfDSFwcuvey_II6Rxs';
var NWI_ROLLING_TITLE = "Nikhil's World \u2014 Voice, last 7 days";
var NWI_LOG_TITLE = 'NW Inbox log';
var NWI_VOICE_FOLDER = "Nikhil's World Voice Inbox";
var NWI_FF_FOLDER = 'Fireflies Meetings';
var NWI_SHOBHA_LINK = 'sqs-iyvc-zvp';
var NWI_FF_DAILY_LIMIT = 500;
var NWI_FF_STOP_AT = 400; // 80% of the free plan, even during the 14-day trial

// Dec 22, 2026: one read of a Script Property took 36 to 53 ms in the live script (timed that day), and one scan of the December Brain
// Dump read CONSOLIDATE_SUGGESTIONS about 2,700 times: about 145 of the 190 seconds the scan took, so a run had no time left to file
// anything. While a run holds them (nwiPropsHold_, the consolidator's runs), every property is read once, in one call, and every write
// below (nwiPropPut_, nwiPropDrop_) changes the store and that copy together. Without a hold, every read goes to the store, as before.
// getProperties() calls elsewhere read the store itself, which every write here reaches first.
var NWI_HELD_PROPS = null;
function nwiPropsHold_(on) { NWI_HELD_PROPS = on ? PropertiesService.getScriptProperties().getProperties() : null; }
function nwiPropRaw_(name) {
  if (NWI_HELD_PROPS) return Object.prototype.hasOwnProperty.call(NWI_HELD_PROPS, name) ? NWI_HELD_PROPS[name] : null;
  return PropertiesService.getScriptProperties().getProperty(name);
}
function nwiPropPut_(name, value) {
  PropertiesService.getScriptProperties().setProperty(name, value);
  if (NWI_HELD_PROPS) NWI_HELD_PROPS[name] = String(value);
}
function nwiPropDrop_(name) {
  PropertiesService.getScriptProperties().deleteProperty(name);
  if (NWI_HELD_PROPS) delete NWI_HELD_PROPS[name];
}
function nwiProp_(name) {
  var v = nwiPropRaw_(name);
  // Both the voice reader and the unchanged consolidator expect a comma-separated list.
  if (name === 'TRANSCRIPTS_DOC_IDS' && v === '@pieces') {
    v = nwiGetText_(name + '_BIG');
    if (!v) throw new Error('Check the transcript document list. Its saved pieces are missing.');
  }
  return v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim();
}
// Dec 13, 2026 (Codex's third review of PR 47): a Script Property holds at most 9,216 BYTES, and every size here is counted in UTF-8
// bytes, never characters (a Hindi letter is 3 bytes, an emoji 4). Until then the pieces and the queue were cut by characters, so a
// recording named or quoted in Hindi made a piece of 24,000 bytes and the save stopped with "Argument too large". nwiBytes_ counts a
// lone surrogate as 3 bytes (what it becomes when it is encoded), so it never throws like encodeURIComponent does.
var NWI_PROP_MAX_BYTES = 9216;   // the limit of the service
var NWI_PIECE_BYTES = 8000;      // what one piece or one value of ours holds (room to spare under the limit)
function nwiBytes_(s) {
  s = String(s);
  var n = 0, c, d;
  for (var i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length && (d = s.charCodeAt(i + 1)) >= 0xDC00 && d <= 0xDFFF) { n += 4; i++; }
    else n += 3;
  }
  return n;
}
// How many UTF-16 units from the start of s fit in max bytes, never ending between the two halves of a character outside the BMP
// (an emoji). Always at least one character, so a loop that takes pieces always ends.
function nwiFitBytes_(s, max) {
  var n = 0, i = 0, c, d, w, step;
  while (i < s.length) {
    c = s.charCodeAt(i); step = 1;
    if (c < 0x80) w = 1;
    else if (c < 0x800) w = 2;
    else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length && (d = s.charCodeAt(i + 1)) >= 0xDC00 && d <= 0xDFFF) { w = 4; step = 2; }
    else w = 3;
    if (n + w > max && i > 0) break;
    n += w; i += step;
  }
  return i;
}
function nwiSet_(name, value) {
  value = String(value);
  var bytes = nwiBytes_(value);
  if (name === 'TRANSCRIPTS_DOC_IDS' && bytes > NWI_PIECE_BYTES) {
    nwiSetText_(name + '_BIG', value);
    nwiPropPut_(name, '@pieces');
    return;
  }
  if (bytes > NWI_PROP_MAX_BYTES) throw new Error('Script Property ' + name + ' would hold ' + bytes + ' bytes; the limit is ' + NWI_PROP_MAX_BYTES + '. Nothing was stored.');
  nwiPropPut_(name, value);
}
function nwiCfg_(name) {
  var v = nwiProp_(name);
  if (v !== null) return v;
  if (name === 'BUCKET_NAME') return nwiCfg_('GCP_PROJECT') + '-nw-inbox-temp';
  return NWI_DEFAULTS[name] || '';
}
function nwiJson_(name, fallback) {
  // Earlier Voice and Backfill readers are still installed during the first paste steps.
  if (name === 'VOICE_PARTS' || name === 'VOICE_PARTIAL') return nwiBigJson_(name, fallback);
  if (name === 'SORT_QUEUE') {
    var all = JSON.parse(nwiGetText_('SORT_QUEUE_MORE') || '{}'), main = JSON.parse(nwiProp_(name) || '{}');
    Object.keys(main).forEach(function (k) { all[k] = main[k]; });
    return all;
  }
  var v = nwiProp_(name);
  if (!v) return fallback;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}
// Script Properties hold 9 KB per value: long text and long id lists are stored in pieces of 8,000 bytes (Dec 13, 2026: it said characters). The pieces are joined
// BEFORE the text is split, because a piece boundary can cut an id in two (until Nov 29, 2026 each piece was split on its own, which
// lost the id at every boundary of a long list). The pieces are read as stored (not trimmed), so a space at the end of a piece is kept.
// Since Nov 30, 2026 a save is all or nothing: the new pieces are written under a new name (<name>_a_0, _a_1, … or <name>_b_0, …),
// then <name>_GEN is switched to them, and only then are the old pieces removed. A run stopped part way through a save leaves the
// list as it was (until then the pieces were overwritten in place, so a stop could leave pieces from two versions). A list saved
// the old way (<name>_0, <name>_1, …, no <name>_GEN) is still read, and is removed at its next save.
function nwiGetText_(name) {
  var gen = nwiPropRaw_(name + '_GEN');
  var prefix = gen ? name + '_' + gen + '_' : name + '_', text = '', i = 0, v;
  while ((v = nwiPropRaw_(prefix + i)) !== null && v !== undefined) { text += v; i++; }
  return text;
}
function nwiSetText_(name, text) {
  var old = nwiPropRaw_(name + '_GEN');
  // The last piece goes first (Dec 26, 2026): a run that Google stops in here leaves the first ones, and the next save finds and drops them. The other way round a last piece was left alone, and
  // was read as the end of a later text.
  var there = function (k) { var v = nwiPropRaw_(k); return v !== null && v !== undefined; };
  var drop = function (prefix) { var n = 0; while (there(prefix + n)) n++; for (var j = n - 1; j >= 0; j--) nwiPropDrop_(prefix + j); };
  text = String(text);
  if (!text) { drop(old ? name + '_' + old + '_' : name + '_'); nwiPropDrop_(name + '_GEN'); return; }
  var gen = old === 'a' ? 'b' : 'a', prefix = name + '_' + gen + '_';
  drop(prefix); // left over from a save that was stopped
  for (var i = 0; text.length > 0; i++) { var take = nwiFitBytes_(text, NWI_PIECE_BYTES); nwiPropPut_(prefix + i, text.slice(0, take)); text = text.slice(take); } // pieces of at most 8,000 BYTES
  for (var k = i; k < i + 60; k++) if (there(prefix + k)) nwiPropDrop_(prefix + k); // nothing of an older text behind it
  nwiPropPut_(name + '_GEN', gen);
  drop(old ? name + '_' + old + '_' : name + '_');
}
// Dec 13, 2026 (Codex's second review of PR 47): a JSON value that can grow past one Script Property (9 KB). VOICE_RECOVER overflowed at
// 77 recordings with real Drive ids. Up to 8,000 bytes it is stored as it was, in the property itself (so a copy of the code from before
// reads it). Bigger, it is stored in pieces (nwiSetText_, all or nothing) under <name>_BIG, and the property itself holds {"__big":1}.
// The pieces are written before the marker, and the marker is replaced before the pieces are removed: a stop part way leaves a value
// that reads whole, old or new.
function nwiBigJson_(name, fallback) {
  var v = nwiProp_(name);
  if (!v) return fallback;
  var o = JSON.parse(v);
  if (o && !Array.isArray(o) && o.__big === 1) return JSON.parse(nwiGetText_(name + '_BIG'));
  return o;
}
function nwiSetBigJson_(name, value) {
  var s = JSON.stringify(value);
  if (nwiBytes_(s) <= NWI_PIECE_BYTES) {
    nwiSet_(name, s);
    if (nwiPropRaw_(name + '_BIG_GEN') !== null && nwiPropRaw_(name + '_BIG_GEN') !== undefined) nwiSetText_(name + '_BIG', '');
    return;
  }
  nwiSetText_(name + '_BIG', s);
  nwiSet_(name, JSON.stringify({ __big: 1 }));
}
// ── Private things (Dec 24, 2026) ──
// His rules: when he says there is something he can't say or talk about, his words stay where they are: no guess, no question, nothing passed
// on. Words about wanting to die or hurting himself go to no list, draft, Doc, log or model; the app shows him the date and time with people
// to call. Every reader asks here before its text goes anywhere (Sort.gs, Consolidate.gs; the app has the same two lists, nwCareWords).
var NWI_CANT = "(?:can(?:['’]?t|not| not)|could(?:n['’]?t| not)|(?:am|['’]?m) not (?:able|allowed|ready|supposed|going) to|not (?:able|allowed|ready) to|won['’]?t|don['’]?t (?:want|wanna) (?:to )?|do not want to|(?:would|['’]d) rather not|rather not)";
var NWI_CANT_RE = new RegExp('\\b' + NWI_CANT + "\\s*(?:really |actually |even |ever |just |quite )*(?:" + [
  '(?:talk|speak) about(?! (?:how|this enough|it enough|that enough))', "say (?:what|why|who|which|it|this|more|anything|out loud|that(?! (?:i|it|he|she|they|we|you|the|my|there)\\b))(?! enough)", '(?:get|go) into (?:it|this|that|detail|details|the details)',
  'name (?:it|this|that|them)', "(?:tell|share (?:this |it |that )?with) (?:you|anyone|anybody|people|them|her|him|claude|dr\\.? \\w+)(?: (?:about|why|it|this|that|what(?! to))\\b)", '(?:discuss|share|disclose|mention) (?:it|this|that|what)'].join('|') + ')\\b', 'i');
var NWI_CANT_THING_RE = new RegExp("\\b(?:something|a thing|things|stuff|parts?|one thing)(?: that| which)?(?: i| that i)? " + NWI_CANT + "\\s*(?:really |actually |even )*(?:say|tell|share|mention|discuss|name|explain|talk about|speak about)\\b", 'i');
function nwiCantSay_(s) { s = String(s || ''); return NWI_CANT_RE.test(s) || NWI_CANT_THING_RE.test(s); }
// '' | 'about' (it is mentioned: kept out of everything) | 'now' (he may mean it: the app shows the card).
var NWI_CARE_RE = new RegExp([
  "\\b(?:want(?:ed|s|ing)?|wanna|wish(?:ed|ing)?|ready) (?:to |i (?:was|were|could|would) )?(?:just )?(?:die|be dead|dead|never wake up|not wake up|not exist|stop existing|disappear forever)\\b(?! (?:laughing|of (?:laughter|embarrassment|boredom)))",
  "\\bi(?:['’]d| would) (?:just |honestly |really |actually )*rather (?:just |honestly |really |actually )*(?:die|be dead|not (?:be alive|exist|wake up))\\b(?! than (?:to )?(?:eat|drink|watch|hear|listen|wear|use|touch|read|sit|do|have|see|pay|work|talk|ask|drive|cook|go(?! through))\\b)",
  "\\b(?:kill(?:ing)?|hang(?:ing)?|drown(?:ing)?|shoot(?:ing)?|starv(?:e|ing)) (?:myself|my self)\\b", "\\bend(?:ing)? (?:my (?:own )?life|it all)\\b", "\\b(?:take|taking) my (?:own )?life\\b(?! back)", "\\bsuicid(?:e|al)\\b", "\\bself[- ]?harm\\w*\\b",
  "\\b(?:cut(?:ting)?|harm(?:ing|ed)?|hurt(?:ing)?|burn(?:ing|ed)?|punish(?:ing)?) (?:myself|my self)\\b(?! (?:some slack|a break|a slice|a piece|off\\b|short\\b|ski|climb|swim|fall|lift|trip|slip|bik|run|cook|on the|in the|at the|while|when i|playing|doing|with the|by accident|accidentally))",
  "\\b(?:don['’]?t|do not|didn['’]?t) (?:want to|wanna) (?:be (?:here|alive|around)(?: any ?more)?|live(?: any ?more)?|exist|wake up(?: any ?more)?)\\b(?! (?:in|with|there|at)\\b)", "\\b(?:no (?:reason|point) (?:to|in) (?:liv(?:e|ing)|go(?:ing)? on)|not worth living|better off (?:dead|without me)|can['’]?t go on(?: living)?\\b(?! (?:the|a|my|this|that|vacation|holiday|trips?)))\\b",
  // Dec 25, 2026: also no energy, will or reason to go on living, in its many forms.
  "\\b(?:less|no(?:t (?:much|any))?|little|lost|losing|without)\\b[^.!?\\n]{0,90}\\b(?:energy|motivat\\w+|enthusias\\w+|will|reasons?|desire|strength|drive|excite\\w*|interest\\w*|willing\\w*|hope|less)\\b[^.!?\\n]{0,40}\\bto (?:even |keep |go on |want to )*(?:live|living|be alive|stay alive)\\b(?! (?:in|with|there|at|like|by|near|on|for|together|alone|here|off|up|through|closer|somewhere|stream\\w*|chat|blog)\\b)",
  "\\bwhat(?:['’]?s| is|['’]?d be| would be) the (?:point|use) (?:of|in) (?:living|life|being alive|going on)\\b(?! (?:in|with|there|at|to|so|an?|the|my|this|that|vacation|holiday|trips?|here|sciences?|skills|insurance|hacks?|jackets?)\\b)"].join('|'), 'i');
var NWI_CARE_NOT_RE = /\b(?:no|not|never|don['’]?t|do not|didn['’]?t|without|any|isn['’]?t|wasn['’]?t|aren['’]?t|denied|deny(?:ing)?)\b[^.!?\n]{0,40}\b(?:suicid(?:e|al)|kill(?:ing)? myself|(?:hurt|harm|cut)(?:ting|ing)? myself|self[- ]?harm\w*|(?:want|wanting|wish) to die)\b/i;
// A training or a helpline, someone else, a question put to him, a rule about such words, or how it was in the past.
var NWI_CARE_OTHER_RE = /\bsuicide (?:prevention|awareness|hotline|helpline|lifeline|training|squad|attempts?|risk (?:form|assessment|screen\w*))\b|\b(?:he|she|they|who|someone|people|a friend|his|her|their)\b[^.!?\n]{0,30}\bsuicid(?:e|al)\b|\b(?:are|were|do|did|have|if) (?:you|we)\b|\b(?:anything|something|things?|words?|lines?|questions?|talk|rules?) about\b|\b(?:used to|in the past|back then|years? ago|when i was|previously|at that time|(?:earlier|before|then),? i would)\b/i;
// The answer "no" to such a question, with none of the words above in it ("no such plans"): private too, and no reason for the card.
var NWI_CARE_ABOUT_RE = /\b(?:no|any|without) (?:such|suicidal) (?:thoughts?|plans?|intent(?:ions?)?)\b/i;
function nwiCare_(s) {
  s = String(s || '');
  if (!NWI_CARE_RE.test(s)) return NWI_CARE_ABOUT_RE.test(s) ? 'about' : '';
  var now = (s.match(/[^.!?;\n\r\v]+[.!?;]?/g) || []).some(function (p) { return NWI_CARE_RE.test(p) && !NWI_CARE_NOT_RE.test(p) && !NWI_CARE_OTHER_RE.test(p) && !(/\?$/.test(p) && !/\bI\b/.test(p)); });
  return now ? 'now' : 'about';
}
// What may be read of his words: { text, cant, care }. A text of up to 120 words that is about dying or hurting himself stays out whole; in a
// longer one, the sentence and the two on either side. A line with something he can't say stays out; in a long spoken turn (over 60 words)
// the sentence and the ones beside it.
function nwiSplitSaid_(t) { return t.replace(/([.!?])\s+/g, '$1\n').split('\n'); }
function nwiKeepOut_(text) {
  text = String(text || '');
  var care = nwiCare_(text), cant = nwiCantSay_(text), words = function (t) { return t.trim().split(/\s+/).length; };
  if (!care && !cant) return { text: text, cant: false, care: '' };
  if (care && words(text) <= 120) return { text: '', cant: cant, care: care };
  if (care) {
    var all = nwiSplitSaid_(text), out = {};
    all.forEach(function (p, i) { if (nwiCare_(p)) for (var k = -2; k <= 2; k++) out[i + k] = 1; });
    text = all.filter(function (p, i) { return !out[i]; }).join('\n');
  }
  text = text.split(/(\n)/).map(function (line) {
    if (!nwiCantSay_(line)) return line;
    if (words(line) <= 60) return '';
    var parts = nwiSplitSaid_(line), drop = {};
    parts.forEach(function (p, i) { if (nwiCantSay_(p)) drop[i - 1] = drop[i] = drop[i + 1] = 1; });
    return parts.filter(function (p, i) { return !drop[i]; }).join(' ');
  }).join('');
  return { text: /[\p{L}\p{N}]/u.test(text) ? text : '', cant: cant, care: care };
}

// ── Voice recovery helpers (moved here from Sort.gs on Dec 13, 2026) ──
// Cloud Bridge.gs and Sort.gs call each other, so whichever of the two is pasted first would call functions that are not there yet.
// The four below are the ones Cloud Bridge.gs needs from Sort.gs; Code.gs is pasted first, so after every paste step (Code.gs, Cloud
// Bridge.gs, Sort.gs, Voice.gs, Backfill.gs, Consolidate.gs) each function that is called exists. scripts/gs-refs-check.js checks that.
// The Drive id of a voice file named in the log (Dec 13, 2026, Codex review of PR 47: files are matched by id, not by name). The id
// this project has for it (VOICE_PARTS, a saved worker state), else the one file of that name that has a stored transcript or was
// written; else, when there is exactly one file of that name, that one (known: false, it has no saved state). Two or more files of
// that name that nothing tells apart: { id: '', two: true }.
function nwiVoiceIdByName_(name) {
  var part = nwiPartOf_(name), rec = part ? nwiBigJson_('VOICE_PARTS', {})[part.base] : null;
  var saved = rec && rec.ids && rec.ids[part.n];
  var props = PropertiesService.getScriptProperties().getProperties(), byState = [];
  Object.keys(props).forEach(function (k) {
    if (k.indexOf('NWI_CLOUD_') !== 0) return;
    var st; try { st = JSON.parse(props[k]); } catch (e) { return; }
    if (st && st.name === name) byState.push(k.slice('NWI_CLOUD_'.length));
  });
  if (saved) byState.push(saved);
  if (part && part.n === 1 && rec && rec.n1 !== false && rec.id) byState.push(rec.id);
  var cands = [];
  try { var it = DriveApp.getFilesByName(name); while (it.hasNext()) { var x = it.next(); if (!x.isTrashed || !x.isTrashed()) cands.push(x.getId()); } } catch (e) { return { id: '' }; }
  if (part && part.n === 1 && cands.length > 1) return { id: '', two: true };
  if (!cands.length && !byState.length) return { id: '' };
  var written = nwiVoiceWritten_(), found = nwiFindMemoBlocks_(cands, true);
  var known = cands.filter(function (id) { return found[id] || written.indexOf(id) >= 0; });
  byState.forEach(function (id) { if (known.indexOf(id) < 0) known.push(id); });
  if (known.length === 1) return { id: known[0], known: true };
  if (known.length > 1) return { id: '', two: true };
  return cands.length === 1 ? { id: cands[0], known: false } : { id: '', two: true };
}
// The recent-parts cache expires. Rebuild only the first-part evidence we can verify in the transcript docs.
function nwiVoiceFirst_(name) {
  var part = nwiPartOf_(name);
  if (!part) return null;
  var firstName = part.base + name.slice(part.base.length).replace(/^_p(\d+)/, function (_, digits) { return '_p' + ('0001').slice(-digits.length); });
  var hit = nwiVoiceIdByName_(firstName);
  if (!hit.id || !hit.known) return null;
  var original;
  try { original = nwiPartOf_(DriveApp.getFileById(hit.id).getName()); } catch (e) { return null; }
  if (!original || original.base !== part.base || original.n !== 1) return null;
  var block = nwiFindMemoBlock_(hit.id, null);
  if (!block || !/^\(voice memo, /.test(block.text) || /^\(voice memo, [^)\n]*, part (?!1\b)/.test(block.text)) return null;
  var lines = nwiSortText_([block.text]).split('\n');
  if (nwiFirstSpoken_(lines) < 0) return null;
  var rec = nwiBigJson_('VOICE_PARTS', {})[part.base];
  if (!rec || rec.id !== hit.id || rec.n1 === false) rec = { id: hit.id, n1: true, at: Date.now(), ids: { 1: hit.id } };
  rec.tag = nwiIsWorkMemo_(lines) ? 'work' : nwiSpokenTag_(lines) || '';
  return rec;
}
// Files sent to be transcribed again by the catch-up (Dec 13): VOICE_RECOVER = [{ id, name, at, rewrite? }]. Kept, never removed.
// rewrite: true (Codex's second review): the file is marked written (VOICE_WRITTEN) but its transcript is in no transcript doc; it is
// transcribed again, once, until its transcript is stored. Stored with nwiSetBigJson_ (it overflowed one property at 77 recordings).
function nwiVoiceRecovering_(id) { return nwiBigJson_('VOICE_RECOVER', []).some(function (w) { return w.id === id && !w.completed; }); }
function nwiVoiceRewrite_(id) { return nwiBigJson_('VOICE_RECOVER', []).some(function (w) { return w.id === id && !w.completed && w.rewrite; }); }
function nwiVoiceRecover_(id, name, written) {
  var list = nwiBigJson_('VOICE_RECOVER', []), had = null;
  list.forEach(function (w) { if (w.id === id) had = w; });
  if (had && !had.completed && (had.rewrite || !written)) return false;
  if (had) { delete had.completed; had.rewrite = true; had.again = Date.now(); }
  else list.push(written ? { id: id, name: name, at: Date.now(), rewrite: true } : { id: id, name: name, at: Date.now() });
  nwiSetBigJson_('VOICE_RECOVER', list);
  nwiLog_(name, '', '', '', written ? 'sent to be transcribed again: it is marked written but its transcript is not in the transcript doc' : 'sent to be transcribed: it has no transcript and no saved state');
  return true;
}
function nwiGetList_(name) {
  return nwiGetText_(name).split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
}
function nwiSetList_(name, arr) { nwiSetText_(name, arr.join(',')); }
// How many ids VOICE_BD_WRITTEN and SORT_DONE keep (the oldest go first). 1,000 (Nov 30, 2026; it was 3,000, up to about 250 KB of the
// 500 KB that every Script Property of the project shares). The backfill of Nov 16 to 28 found far fewer recordings, and a Brain Dump
// line also has its own marker in the doc (Voice.gs, nwiBdMarked_), so an id that drops off the list is not written twice.
var NWI_LIST_KEEP = 1000;
// A stop shorter than a day overrides the schedule for that interval only.
// Both ends are instants (ISO with Z or an offset). A calendar wall clock can
// also ask which stop it falls in by trying the clock in each stop's zone.
function nwiZoneWindow_(instant) {
  var windows = nwiJson_('TZ_WINDOWS', null), best = -Infinity, zone = '';
  var stamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;
  if (Array.isArray(windows)) windows.forEach(function (w) {
    if (!w || !w.tz || !stamp.test(w.from) || !stamp.test(w.until)) return;
    var from = Date.parse(w.from), until = Date.parse(w.until);
    if (!(from < until && from >= best)) return;
    try {
      var ms = typeof instant === 'function' ? instant(w.tz) : instant;
      if (ms >= from && ms < until) {
        Utilities.formatDate(new Date(ms), w.tz, 'HH:mm');
        best = from; zone = w.tz;
      }
    } catch (e) { /* an unknown zone leaves the schedule in effect */ }
  });
  return zone;
}
// Time zone by date (Nov 15): Script Property TZ_SCHEDULE, e.g.
// [{"from":"2026-12-16","tz":"Asia/Kolkata"},{"from":"2027-03-06","tz":"America/Anchorage"}].
// The latest entry whose date is not after today wins; with none (or an unreadable list) it is TIME_ZONE.
// Dec 22, 2026: `at` (a Date, or a day as yyyy-MM-dd) asks for the zone he was in then, so a line from Alaska read after he landed in
// India keeps its Alaska time, and a memo recorded in India is never stamped with an Alaska day. An entry starts at midnight in its
// own zone. Without `at` it is now.
function nwiTz_(at) {
  var day = /^\d{4}-\d{2}-\d{2}$/.test(String(at || '')) ? String(at) : '';
  var ms = day ? NaN : at && isFinite(+new Date(at)) ? +new Date(at) : Date.now(), pick = null;
  var stop = !day && nwiZoneWindow_(ms);
  if (stop) return stop;
  var base = nwiCfg_('TIME_ZONE'), sched = nwiJson_('TZ_SCHEDULE', null);
  if (!Array.isArray(sched) || !sched.length) return base;
  sched.forEach(function (s) {
    if (!s || !s.tz || !/^\d{4}-\d{2}-\d{2}$/.test(s.from || '') || (pick && s.from < pick.from)) return;
    try { if (day ? s.from <= day : Utilities.parseDate(s.from + ' 00:00:00', s.tz, 'yyyy-MM-dd HH:mm:ss').getTime() <= ms) pick = s; } catch (e) { /* an unknown zone name is skipped */ }
  });
  return pick ? pick.tz : base;
}
// Seconds the voice runs used today (Script Property NWI_VOICE_SECONDS = { day, seconds }), so the consolidator's daily budget counts the
// whole project's trigger time, not only its own (Nov 30, 2026).
// Google can stop an execution without running finally. Charge the limit first, then return
// the unused seconds under the same lock. A turn handed to the consolidator shares that limit.
var NWI_HARD_STOP_MS = 360000;
function nwiAddVoiceSeconds_(seconds, reserved) {
  var now = new Date(), day = Utilities.formatDate(now, nwiTz_(), 'yyyy-MM-dd'), hour = Utilities.formatDate(now, nwiTz_(), 'HH'), used = nwiJson_('NWI_VOICE_SECONDS', {});
  var refund = used.day === day ? reserved || 0 : 0;
  if (used.day !== day) used = { day: day, seconds: 0 };
  used.seconds = Math.round((Number(used.seconds) + seconds - refund) * 10) / 10;
  used.inHour = Math.round(((used.hour === hour ? (Number(used.inHour) || 0) - refund : 0) + seconds) * 10) / 10;
  used.hour = hour;
  nwiSet_('NWI_VOICE_SECONDS', JSON.stringify(used));
}
function nwiVoiceSecondsToday_() {
  var used = nwiJson_('NWI_VOICE_SECONDS', {});
  return used.day === Utilities.formatDate(new Date(), nwiTz_(), 'yyyy-MM-dd') ? Number(used.seconds) || 0 : 0;
}
// ── The day's run time, shared out by the hour (Dec 24, 2026) ──
// CONSOLIDATE_BUDGET_MINUTES is for the voice runs and the consolidator together. On Dec 23 it was used up at 12:20 PM, so for the rest of
// the day nothing he wrote was read. Divide the remaining seconds by the remaining local hours. Both timers draw on the same
// hour, including a run requested from the app. Unused time carries forward. The two minimums also apply on a short day, scaled down.
var NWI_KEEP_NEW_S = 60, NWI_KEEP_VOICE_S = 45;
var NWI_REQUEST_S = 155; // one fresh pass including a slow Doc, filing and the brief
var NWI_VOICE_MIN_S = 20;          // under this a voice run waits, but one short run an hour always goes ahead
var NWI_LIGHT_EVERY_MS = 55 * 60000;
// Seconds the hours after this one keep. runs: how many consolidator runs are still to come today (this hour's too, when it has not run).
function nwiKept_(laterHours, runs) { return runs * NWI_KEEP_NEW_S + laterHours * NWI_KEEP_VOICE_S; }
// When less is left than every hour's part (the time was used before this was installed, or a run went far past its end), each part gets
// smaller by the same share, so the last hour still has one. 1 when there is enough.
function nwiPartSize_(left, hours) { return Math.max(0, Math.min(1, left / Math.max(1, nwiKept_(hours, hours)))); }
function nwiMidnight_(now) {
  var zone = nwiTz_(now), day = Utilities.formatDate(now, zone, 'yyyy-MM-dd');
  return Utilities.parseDate(day + ' 00:00:00', zone, 'yyyy-MM-dd HH:mm:ss').getTime();
}
function nwiHourRoom_(now, left, c, v) {
  var day = nwiFmt_(now, 'yyyy-MM-dd'), hour = nwiFmt_(now, 'HH'), hours = 24 - Number(hour);
  function spent(x) { return x.day === day && x.hour === hour ? Number(x.inHour) || 0 : 0; }
  // Add this hour back before dividing, then subtract it exactly once. Repeated triggers cannot each take another share.
  var used = spent(c) + spent(v), share = (left + used) / hours, room = Math.max(0, share - used);
  var scale = nwiPartSize_(left + used, hours), voice = NWI_KEEP_VOICE_S * scale, fresh = NWI_KEEP_NEW_S * scale;
  // A changed Doc alone can cost more than a minute. Keep most of the extra until filing has run.
  var before = nwiProp_('CONSOLIDATE_RAN') !== day + ' ' + hour;
  var keep = before ? fresh + Math.max(0, share - voice - fresh) * 0.75 : 0;
  var voiceDue = Math.max(0, voice - spent(v)), filing = Math.max(0, room - voiceDue);
  // A request can draw on the hours' combined surplus. Only actual elapsed time is charged.
  // Dividing what remains again next hour spreads the cost evenly through midnight.
  var later = hours - 1, available = left - voiceDue - nwiKept_(later, later);
  return { first: before, available: available, filing: filing, requested: Math.max(filing, Math.min(NWI_REQUEST_S, available)), voice: Math.max(0, room - keep), short: scale < 1 };
}
// How long this voice run may go on, in seconds. light: its time is used, so only one short run an hour goes ahead, this long.
function nwiVoiceRoom_(now) {
  var day = nwiFmt_(now, 'yyyy-MM-dd');
  var c = nwiJson_('CONSOLIDATE_USED', {}), v = nwiJson_('NWI_VOICE_SECONDS', {}), voice = v.day === day ? Number(v.seconds) || 0 : 0;
  var left = Number(nwcCfg_('CONSOLIDATE_BUDGET_MINUTES')) * 60 - (c.day === day ? Number(c.seconds) || 0 : 0) - voice;
  var plan = nwiHourRoom_(now, left, c, v);
  return { s: plan.voice, light: plan.short || plan.voice < NWI_VOICE_MIN_S };
}
// Dec 24, 2026: the consolidator's hourly run that found a voice run going leaves a note (NWI_CONS_WAITS). The voice run calls this when it
// is through and has let the lock go: that run gets its turn now, in the time this execution has left of Google's 6 minutes. When that is
// under NWI_TURN_MIN_MS, the next voice run does it. Dec 26, 2026: 60 seconds are kept for what comes after its last step (until then 40: at 12:19 PM the handoff
// page and one long answer of the model took more, Google stopped it at 6 minutes, and that hour had no brief).
var NWI_CONS_WAITS = 'CONSOLIDATE_WAITS', NWI_TURN_MIN_MS = 120000, NWI_EXEC_MS = 330000;
function nwiConsolidatorTurn_(runStart) {
  if (!Number(PropertiesService.getScriptProperties().getProperty(NWI_CONS_WAITS))) return false;
  var left = NWI_EXEC_MS - (Date.now() - runStart);
  if (left < NWI_TURN_MIN_MS) return false;
  NWI_DEADLINE = 0;
  nwcRun_(true, left - 60000, runStart); // a step can go a little past its end
  return true;
}
// Dec 24, 2026 (asked for on Dec 7: run it whenever he wants). "Check everything now" in the app adds an entry { item: 'run' } to
// brief:answers. The voice run, every 15 minutes, sees it and leaves the same note a turned-away hourly run leaves. An ask counts for 2
// hours. A run that finishes checking incoming sources answers it.
function nwiPendingRun_(doc, now) {
  var ran = Number(nwiProp_('CONSOLIDATE_RAN_MS')) || 0;
  return ((doc && doc.entries) || []).some(function (e) {
    var at = e && e.item === 'run' && !e.deleted && !e.applied ? Date.parse(e.at) : NaN;
    return at > now - 2 * 3600000 && at <= now + 5 * 60000 && at > ran;
  });
}
function nwiAskedRun_() {
  if (nwiProp_('CONSOLIDATE_ENABLED') === 'false' || !nwiProp_('CONSOLIDATE_LOG_SHEET_ID')) return false;
  var now = Date.now(), asked = nwiPendingRun_(nwiFsValue_('brief:answers'), now);
  if (asked) nwiSet_(NWI_CONS_WAITS, String(now));
  return asked;
}
// Seconds each step of the voice runs took, one line an hour in the NW Inbox log ("voice runs"). steps: { name: ms }.
function nwiVoiceSteps_(steps, ms) {
  var now = new Date(), hour = nwiFmt_(now, 'yyyy-MM-dd HH'), kept = nwiJson_('NWI_VOICE_STEPS', null);
  if (kept && kept.hour !== hour) {
    nwiLog_('voice runs', kept.all / 60, '', '', 'time: ' + kept.label + ', ' + kept.runs + ' run' + (kept.runs === 1 ? '' : 's') + ', ' + Math.round(kept.all) + ' s (' + nwiStepText_(kept.s) + ')');
    kept = null;
  }
  if (!kept) kept = { hour: hour, label: nwiFmt_(now, 'MMM d, h a'), runs: 0, all: 0, s: {} };
  kept.runs++; kept.all = Math.round((kept.all + ms / 1000) * 10) / 10;
  Object.keys(steps).forEach(function (k) { kept.s[k] = Math.round(((kept.s[k] || 0) + steps[k] / 1000) * 10) / 10; });
  nwiSet_('NWI_VOICE_STEPS', JSON.stringify(kept));
}
// "Drive 208, Older Brain Dump days 79, App entries 8": seconds, the longest first, steps under a second left out.
function nwiStepText_(secs) {
  return Object.keys(secs).filter(function (k) { return secs[k] >= 1; }).sort(function (a, b) { return secs[b] - secs[a]; }).map(function (k) { return k + ' ' + Math.round(secs[k]); }).join(', ') || 'each step under 1 s';
}
function nwiFmt_(date, pattern) { return Utilities.formatDate(date, nwiTz_(date), pattern); }
function nwiToken_() { return ScriptApp.getOAuthToken(); }

function nwiFolderByName_(name, parent) {
  var it = parent ? parent.getFoldersByName(name) : DriveApp.getFoldersByName(name);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed || !f.isTrashed()) return f; }
  return parent ? parent.createFolder(name) : DriveApp.createFolder(name);
}
function nwiVoiceFolders_() {
  var id = nwiProp_('VOICE_INBOX_FOLDER_ID');
  var inbox = id ? DriveApp.getFolderById(id) : nwiFolderByName_(NWI_VOICE_FOLDER, null);
  return { inbox: inbox, done: nwiFolderByName_('Done', inbox), problem: nwiFolderByName_('Problem', inbox) };
}
function nwiFfFolder_() {
  var id = nwiProp_('FIREFLIES_FOLDER_ID');
  return id ? DriveApp.getFolderById(id) : nwiFolderByName_(NWI_FF_FOLDER, null);
}

// ── Log sheet "NW Inbox log": time, file, minutes, input tokens, output tokens, status ──
function nwiLogSheet_() {
  var id = nwiProp_('NW_LOG_SHEET_ID');
  var ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    var it = DriveApp.getFilesByName(NWI_LOG_TITLE);
    while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === 'application/vnd.google-apps.spreadsheet') { ss = SpreadsheetApp.openById(f.getId()); break; } }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(NWI_LOG_TITLE);
    ss.getSheets()[0].appendRow(['time', 'file', 'minutes', 'input tokens', 'output tokens', 'status']);
    try { DriveApp.getFileById(ss.getId()).moveTo(nwiVoiceFolders_().inbox); } catch (e) { /* stays in My Drive */ }
  }
  nwiSet_('NW_LOG_SHEET_ID', ss.getId());
  return ss.getSheets()[0];
}
function nwiLog_(file, minutes, inTok, outTok, status) {
  try {
    if (!nwiLogOnce_(file, status)) return;
    nwiLogSheet_().appendRow([nwiFmt_(new Date(), 'yyyy-MM-dd HH:mm:ss'), file, minutes === '' ? '' : Math.round(minutes * 10) / 10, inTok, outTok, status]);
  } catch (e) { Logger.log('log sheet failed: ' + e.message); }
}

// Dec 12, 2026: the log had grown to about 66,000 rows, mostly rows that say nothing new. The same status for the same file is
// written once a day (a memo waiting on the daily allowance was logged every 15 minutes; so was "another run is going").
function nwiLogOnce_(file, status) {
  var day = nwiFmt_(new Date(), 'yyyy-MM-dd'), h = nwiSortHash_(String(file) + '|' + String(status)).slice(0, 10);
  var seen = nwiJson_('NWI_LOG_TODAY', {});
  if (seen.day !== day || !seen.h) seen = { day: day, h: [] };
  if (seen.h.indexOf(h) >= 0) return false;
  seen.h.push(h);
  if (seen.h.length > 500) seen.h = seen.h.slice(-500);
  try { nwiSet_('NWI_LOG_TODAY', JSON.stringify(seen)); } catch (e) { /* the row is written anyway */ }
  return true;
}

// Dec 12, 2026: rows older than 30 days move to the spreadsheet "NW Inbox log archive" (next to the log), once a day, at most 5,000
// rows a run. The rows are copied, read back and compared; only then are they taken out of the log. If a run stops between the two,
// NWI_LOG_ARCHIVE_PENDING says what was copied, and the next run finishes it without copying anything twice. No row is lost.
var NWI_LOG_KEEP_DAYS = 30, NWI_LOG_ARCHIVE_MAX = 5000, NWI_LOG_ARCHIVE_TITLE = 'NW Inbox log archive';
var NWI_LOG_HEAD = ['time', 'file', 'minutes', 'input tokens', 'output tokens', 'status'];
function nwiLogArchiveSheet_(logId) {
  var id = nwiProp_('NW_LOG_ARCHIVE_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    var it = DriveApp.getFilesByName(NWI_LOG_ARCHIVE_TITLE);
    while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === 'application/vnd.google-apps.spreadsheet') { ss = SpreadsheetApp.openById(f.getId()); break; } }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(NWI_LOG_ARCHIVE_TITLE);
    ss.getSheets()[0].appendRow(NWI_LOG_HEAD);
    try { DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFileById(logId).getParents().next()); } catch (e) { /* stays in My Drive */ }
  }
  nwiSet_('NW_LOG_ARCHIVE_ID', ss.getId());
  return ss.getSheets()[0];
}
function nwiLogRowsSig_(rows) {
  return nwiSortHash_(JSON.stringify(rows.map(function (r) { return r.map(function (c) { return nwiIsDate_(c) ? c.toISOString() : String(c); }); })));
}
function nwiIsDate_(v) { return Object.prototype.toString.call(v) === '[object Date]'; }
function nwiLogRowTime_(v) {
  if (nwiIsDate_(v)) return v.getTime();
  var s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return NaN;
  try { return Utilities.parseDate(s, nwiTz_(String(s).slice(0, 10)), 'yyyy-MM-dd HH:mm:ss').getTime(); } catch (e) { return NaN; }
}
function nwiArchiveLog_() {
  var day = nwiFmt_(new Date(), 'yyyy-MM-dd'), pend = nwiJson_('NWI_LOG_ARCHIVE_PENDING', null);
  if (!pend && nwiProp_('NWI_LOG_ARCHIVE_DAY') === day) return;
  var log = nwiLogSheet_(), logId = nwiProp_('NW_LOG_SHEET_ID'), arch = null, W = NWI_LOG_HEAD.length; // the archive is made only when a row moves
  if (pend) {
    arch = nwiLogArchiveSheet_(logId);
    var copied = arch.getLastRow() >= pend.at + pend.n ? arch.getRange(pend.at + 1, 1, pend.n, W).getValues() : [];
    if (copied.length && nwiLogRowsSig_(copied) === pend.sig) {
      var still = log.getLastRow() >= pend.n + 1 ? log.getRange(2, 1, pend.n, W).getValues() : [];
      if (still.length && nwiLogRowsSig_(still) === pend.sig) log.deleteRows(2, pend.n);
    }
    nwiPropDrop_('NWI_LOG_ARCHIVE_PENDING');
  }
  var last = log.getLastRow();
  if (last < 2) { nwiSet_('NWI_LOG_ARCHIVE_DAY', day); return; }
  var cutoff = Date.now() - NWI_LOG_KEEP_DAYS * 86400000, look = Math.min(last - 1, NWI_LOG_ARCHIVE_MAX), times = log.getRange(2, 1, look, 1).getValues(), k = 0;
  while (k < times.length) { var t = nwiLogRowTime_(times[k][0]); if (!(t < cutoff)) break; k++; } // the log is in time order; stop at the first newer (or unreadable) time
  if (!k) { nwiSet_('NWI_LOG_ARCHIVE_DAY', day); return; }
  arch = arch || nwiLogArchiveSheet_(logId);
  var vals = log.getRange(2, 1, k, W).getValues(), at = arch.getLastRow(), sig = nwiLogRowsSig_(vals);
  nwiSet_('NWI_LOG_ARCHIVE_PENDING', JSON.stringify({ at: at, n: k, sig: sig }));
  arch.getRange(at + 1, 1, k, W).setValues(vals);
  if (nwiLogRowsSig_(arch.getRange(at + 1, 1, k, W).getValues()) !== sig) {
    nwiPropDrop_('NWI_LOG_ARCHIVE_PENDING');
    nwiSet_('NWI_LOG_ARCHIVE_DAY', day);
    nwiLog_('log archive', '', '', '', 'the copy to ' + NWI_LOG_ARCHIVE_TITLE + ' did not read back the same; nothing was taken out of the log (tried again tomorrow)');
    return;
  }
  log.deleteRows(2, k);
  nwiPropDrop_('NWI_LOG_ARCHIVE_PENDING');
  if (k < NWI_LOG_ARCHIVE_MAX) nwiSet_('NWI_LOG_ARCHIVE_DAY', day);
  nwiLog_('log archive', '', '', '', 'moved ' + k + ' row' + (k === 1 ? '' : 's') + ' older than ' + NWI_LOG_KEEP_DAYS + ' days to ' + NWI_LOG_ARCHIVE_TITLE);
}

// Every row of "NW Inbox log" (the heading row first), for the catch-up and the archive (Dec 12, 2026).
function nwiLogRows_() { return nwiLogSheet_().getDataRange().getValues(); }
// Every row of "NW Inbox log archive" (the heading row first), or [] when there is none yet. Read only: it is never made for this
// (Dec 13, 2026: the catch-up reads it too, since rows older than 30 days move there).
function nwiLogArchiveRows_() {
  var id = nwiProp_('NW_LOG_ARCHIVE_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    try { var it = DriveApp.getFilesByName(NWI_LOG_ARCHIVE_TITLE); while (it.hasNext()) { var f = it.next(); if (f.getMimeType() === 'application/vnd.google-apps.spreadsheet') { ss = SpreadsheetApp.openById(f.getId()); break; } } } catch (e) { ss = null; }
  }
  return ss ? ss.getSheets()[0].getDataRange().getValues() : [];
}

// ── Setup: safe to run twice ──
function setupInbox() {
  nwiPilotPreflight_();
  if (nwiProp_('RECLY_ROOT_FOLDER_ID') && !nwiProp_('VOICE_IMPORT_AFTER')) nwiSet_('VOICE_IMPORT_AFTER', new Date().toISOString());
  var report = [];
  var folders = nwiVoiceFolders_();
  report.push('Voice Inbox folder, Done and Problem: ready.');
  nwiFfFolder_();
  report.push('Fireflies Meetings folder: ready.');
  nwiLogSheet_();
  report.push('Log sheet "' + NWI_LOG_TITLE + '": ready.');
  try { nwiRollingDoc_(); report.push('Rolling doc: ready.'); } catch (e) { report.push('Rolling doc: FAILED ' + e.message); }
  try { nwiEnsureBucket_(); report.push('Cloud Storage bucket ' + nwiCfg_('BUCKET_NAME') + ' with 1-day delete rule: ready.'); }
  catch (e) { report.push('Cloud Storage bucket: FAILED ' + e.message + ' (turn on the Cloud Storage API, then run setupInbox again. Small memos still work without it.)'); }
  if (!nwiProp_('FIREFLIES_START_DATE')) { nwiSet_('FIREFLIES_START_DATE', nwiFmt_(new Date(), 'yyyy-MM-dd')); report.push('FIREFLIES_START_DATE set to today.'); }
  var missing = [];
  if (!nwiProp_('FIREFLIES_API_KEY')) missing.push('FIREFLIES_API_KEY (required for Fireflies; the Voice Inbox works without it)');
  ['GCP_PROJECT', 'VERTEX_MODEL', 'VERTEX_REGION', 'TIME_ZONE', 'DAILY_CAP_MINUTES', 'FIREFLIES_DOC_NAME', 'BUCKET_NAME', 'TRANSCRIPTS_DOC_ID', 'VOICE_INBOX_FOLDER_ID', 'FIREFLIES_FOLDER_ID'].forEach(function (k) {
    if (!nwiProp_(k)) report.push('Not set (optional, using ' + (k.indexOf('_ID') > 0 ? 'search by name' : 'default "' + nwiCfg_(k) + '"') + '): ' + k);
  });
  missing.forEach(function (m) { report.push('MISSING Script Property: ' + m); });
  nwiSetTriggers_();
  report.push('Voice trigger: every 15 minutes. Fireflies enabled: ' + nwiCfg_('ENABLE_FIREFLIES'));
  Logger.log(report.join('\n'));
  return report;
}
function nwiPilotPreflight_() {
  if (nwiCfg_('VERTEX_MODEL') !== 'gemini-3.5-flash-lite') {
    throw new Error('This pilot is configured for gemini-3.5-flash-lite. Update VERTEX_MODEL in Script Properties; existing properties override defaults.');
  }
  if (nwiCfg_('VERTEX_REGION') !== 'global') {
    throw new Error('Set VERTEX_REGION to global for this pilot.');
  }
  nwiTranscriptsDoc_(); // validate destination before setup changes anything
}
function nwiSetTriggers_() {
  var enabled = nwiCfg_('ENABLE_FIREFLIES') === 'true';
  var want = { runVoiceInbox: function (b) { return b.everyMinutes(15); } };
  if (enabled) want.runFireflies = function (b) { return b.everyHours(2); };
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'runVoiceInbox' || t.getHandlerFunction() === 'runFireflies') ScriptApp.deleteTrigger(t);
  });
  Object.keys(want).forEach(function (fn) { want[fn](ScriptApp.newTrigger(fn).timeBased()).create(); });
}
function nwiEnsureBucket_() {
  var bucket = nwiCfg_('BUCKET_NAME'), project = nwiCfg_('GCP_PROJECT');
  var region = nwiCfg_('VERTEX_REGION');
  var lifecycle = { rule: [{ action: { type: 'Delete' }, condition: { age: 1 } }] };
  var headers = { Authorization: 'Bearer ' + nwiToken_() };
  var get = UrlFetchApp.fetch('https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket), { headers: headers, muteHttpExceptions: true });
  if (get.getResponseCode() === 404) {
    var make = UrlFetchApp.fetch('https://storage.googleapis.com/storage/v1/b?project=' + encodeURIComponent(project), {
      method: 'post', contentType: 'application/json', headers: headers, muteHttpExceptions: true,
      payload: JSON.stringify({ name: bucket, location: region === 'global' ? 'US' : region.toUpperCase(), lifecycle: lifecycle, iamConfiguration: { uniformBucketLevelAccess: { enabled: true } } })
    });
    if (make.getResponseCode() >= 300) throw new Error('create bucket ' + make.getResponseCode() + ': ' + make.getContentText().slice(0, 200));
    return;
  }
  if (get.getResponseCode() >= 300) throw new Error('read bucket ' + get.getResponseCode() + ': ' + get.getContentText().slice(0, 200));
  var patch = UrlFetchApp.fetch('https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket), {
    method: 'patch', contentType: 'application/json', headers: headers, muteHttpExceptions: true, payload: JSON.stringify({ lifecycle: lifecycle })
  });
  if (patch.getResponseCode() >= 300) throw new Error('set delete rule ' + patch.getResponseCode() + ': ' + patch.getContentText().slice(0, 200));
}
