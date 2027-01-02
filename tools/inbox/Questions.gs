// Questions.gs. Read the things that already need an answer. Nothing here asks
// a new question, moves an item out of Catch up or marks anything done.
function nwqSafe_(text) {
  return typeof nwcEvidenceOk_ === 'function' && nwcEvidenceOk_(text) && nwyOk_(text) && !NWD_SECRET_LINE.test(text) &&
    !/\b(?:javascript|data|file|mailto):/i.test(text) &&
    !/\b(?:her|his|their|[\p{L}]+['’]s) (?:diagnosis|medical|health|medication|depression|illness|cancer|therapy|salary|finances|marriage|relationship|family problems)\b/iu.test(text);
}
function nwqWork_(text) {
  return nwcWorkText_(text) || /\b(?:at work|from work|work meeting|my (?:boss|manager)|co-?workers?|colleagues?)\b/i.test(text);
}

// A URL may be the very thing he wants checked. Don't visit it. Exclude
// sign-in, file sharing and account links, credentials and private hosts. Keep
// product selectors, never tracking codes, fragments or other query values.
function nwqLink_(raw) {
  var m = /^(https?:\/\/)([a-z0-9.-]+)(\/[^?#]*)?(?:\?([^#]*))?(?:#.*)?$/i.exec(raw);
  if (!m || raw.length > 1200 || !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,}$/i.test(m[2]) ||
      /(?:^|\.)(?:local|internal|localhost|home|lan|mail|accounts?|calendar|docs|sheets|drive|photos|meet|zoom|dropbox|sharepoint|onedrive|icloud|gmail)(?:\.|$)/i.test(m[2])) return '';
  var path = m[3] || '';
  if (!/^[-a-z0-9._~/]*$/i.test(path) || /[a-z0-9_-]{48}|\/\.|\b(?:login|sign-?in|session|oauth|token|auth|account|reset|verify|invite|orders?|checkout|billing|profile|password|booking|reservation|private|share|shared)\b/i.test(path)) return '';
  var params = (m[4] || '').split('&').filter(function (s) { return /^(?:id|pid|sku|asin|item|product(?:_?id)?|variant|offer)=[a-z0-9_-]{1,24}$/i.test(s); });
  var link = m[1] + m[2] + path + (params.length ? '?' + params.join('&') : '');
  return nwqSafe_(link) && !nwqWork_(link) ? link : '';
}
var NWQ_URL = /https?:\/\/[^\s<>"“”'’]+/gi;
function nwqText_(text) {
  text = String(text || '');
  if (!nwqSafe_(text) || nwqWork_(text)) return '';
  var links = [], s = text.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(NWQ_URL, function (u) {
    links.push(nwqLink_(u.replace(/[,.;!\])]+$/, '')) || '(link withheld)');
    return '\x01';
  });
  s = s.replace(/\b(booking|confirmation|reservation|reference|order|claim|account) (?:code|number|id)\s*[:=# -]*[a-z0-9-]{4,}/gi, '$1 (code withheld)');
  return nwcHandoffClean_(s).replace(/\x01/g, function () { return links.shift(); });
}
function nwqShopping_(text) {
  return /https?:\/\//i.test(text) && /\b(?:scam|fake|legit(?:imate)?|genuine|trustworthy|safe to buy|real or|is this real|seller|worth buying)\b/i.test(String(text).replace(NWQ_URL, ' '));
}

// nwqQuestion_(text) → just the literal question with its link, or '' when
// there isn't one or we can't tell which URL it belongs to. Never carry along
// the title of a task, surrounding notes, quoted mail or another speaker.
function nwqQuestion_(text) {
  text = String(text || '');
  if (!/[?？]/.test(text) || !nwqSafe_(text) || nwqWork_(text) || nwcDoneMark_(text) ||
      /\b(?:answered|addressed|resolved|settled|never mind|no need to (?:check|ask))\b\s*[.!]?\s*$/i.test(text)) return '';
  var links = text.match(NWQ_URL) || [], url = links.length ? nwqLink_(links[0].replace(/[,.;!\])]+$/, '')) : '';
  if (links.length && (links.length !== 1 || !url)) return '';
  var s = text.replace(NWQ_URL, ' ').trim().replace(/^(?:(?:task|note|question|link|work|life|worry|comparison):\s*)+/i, '');
  var qs = s.match(/[^.!?？;\n\r\v]+[?？]+/g) || [];
  if (qs.length !== 1) return '';
  var q = qs[0].trim().replace(/^(?:[“"‘'(-]+|(?:for |ask )?(?:tomo|chat ?gpt|claude|gemini)[,: -]+|(?:question|link):\s*)+/i, '').trim();
  if (url) {
    var shop = /\b(?:is|are|can|could|would|does|do|should|what|how)\b[^?？]*[?？]+$/i.exec(q);
    if (shop && nwqShopping_(q + ' ' + url) && !/\b(?:asked|said|wrote|sent|told|texted|says|asks)\b|^[\p{L}]+:\s/iu.test(q.slice(0, shop.index))) q = shop[0];
  }
  if ((!NWC_CHAT_QUESTION.test(q) && !(url && /^(?:legit|real|scam|safe)\b/i.test(q))) || nwiPredReported_(s, q)) return '';
  var clean = nwqText_(q);
  return clean ? clean + (url ? ' ' + url : '') : '';
}

function nwqWorkQuestion_(text) {
  return nwqWork_(text) && nwcEvidenceOk_(text) && !nwcDoneMark_(text) && !NWD_SECRET_LINE.test(text) &&
    NWC_CHAT_QUESTION.test(text.replace(NWC_TAGS_RE, '').trim()) && /[?？]\s*$/.test(text);
}

// Called on his own directly typed paragraphs, after the Brain Dump reader
// has identified pasted material and speakers. App entries have better IDs,
// can be edited or withdrawn, and are read from the app itself below.
function nwqDoc_(h, raw, mark) {
  if (typeof nwopOther === 'function' && nwopOther(raw) || mark.origin || mark.aiRules || !/[?？]/.test(raw) || NWC_BD_STAMP.test(raw) ||
      /^(?:(?:note|work|life):\s*)*(?:worry|done|wins):/i.test(raw.trim())) return null;
  var work = nwqWorkQuestion_(raw), text = work ? 'Work question' : nwqQuestion_(raw);
  return text ? { id: 'bdq:' + h, text: mark.work ? 'Work question' : text, work: !!mark.work || work } : null;
}

function nwqMine_(e, now) {
  return e.id && !e.quiet && !e.private && !e.confidential && !e.removed && !/^(?:removed|done|answered|addressed|resolved)$/.test(e.status) &&
    (!(e.suggested || e.attribution) || e.attribution === 'mine') && (!e.words || /^(?:mine|nikhil)$/i.test(e.words)) &&
    !/(?:^|\s)(?:private|confidential|done):/i.test(e.tag || '') && nwaMs_(e.at) <= now.getTime();
}
function nwqFromText_(e, key, put) {
  var raw = String(e.text || '').trim(), tags = String(e.tag || ''), work = !!(e.work || e.is_work || typeof nwopWorkItem === 'function' && nwopWorkItem(e) || /\bwork:/i.test(tags) || nwqWork_(raw + '\n' + (e.t || '')));
  if (typeof nwopOther === 'function' && nwopOther(raw)) return;
  // Keep AI requests out of task extraction, even when their owner is named.
  if (NWC.loops && !work && !/\bworry:/.test(tags) && !nwzWorries_(e).length &&
      (!e.t || nwqSafe_(e.t)) && nwopMine_(raw) && !raw.split(/[\n\r\v]/).some(function (line) {
        return nwopOther(line) || NWC_SPEAKER.test(line) || nwcOtherLine_(line) || NWC_PASTE_HEAD_RE.test(line);
      })) {
    put(key, 'question', raw, false, false); return;
  }
  if (!raw || !nwcEvidenceOk_(raw) || e.t && !nwqSafe_(e.t) || NWD_SECRET_LINE.test(raw) ||
      typeof nwcAiJob_ === 'function' && nwcAiJob_(raw, false)) return;
  // A chat paste, a message forwarded from someone else or a draft is not
  // his question. A link pasted next to his own question is fine.
  if (NWC_CHAT_PASTE_RE.test(raw) || raw.split(/[\n\r\v]+/).some(function (l) {
    return NWC_SPEAKER.test(l) || nwcOtherLine_(l) || /^(?:>|from:|sent:|subject:|(?:\p{L}+ ){0,2}\p{L}+ (?:wrote|asked|said):)/iu.test(l.trim());
  })) return;
  var worries = nwzWorries_(e);
  if (worries.length) {
    var shopping = nwqShopping_(raw) && worries.filter(function (x) { return !/^\/\//.test(x.t); }).length <= 1 ? nwqQuestion_(raw) : '';
    worries.forEach(function (w) {
      if (w.closed || w.quiet || nwiPredReported_(raw, w.t) || !w.t.replace(NWQ_URL, '').trim()) return;
      if (/^\/\//.test(w.t) && (!shopping || worries.length > 1)) return;
      put('w:' + e.id + ':' + w.h, 'worry', shopping || w.t, work || w.work, false);
    });
    if (!e.cascade || /\bworry:/i.test(tags)) return;
  }
  var lines = raw.split(/[\n\r\v]+/).filter(function (l) { return l.trim() && !/^(?:\s*\w+:\s*)*worry:/i.test(l); });
  var one = work && nwqWorkQuestion_(raw) ? 'Work question' : nwqQuestion_(lines.join('\n'));
  if (one) { put(key, 'question', one, work, false); return; }
  if (lines.length < 2) return;
  lines.forEach(function (l) {
    if (/https?:\/\//i.test(raw) && !/https?:\/\//i.test(l)) return;
    var q = nwqQuestion_(l);
    if (q) put(key + ':' + nwcHash_(q, 12), 'question', q, work, false);
  });
}

function nwqItem_(id, kind, raw, work, personal) {
  if (!id || !nwcEvidenceOk_(raw) || NWD_SECRET_LINE.test(raw)) return;
  work = !!(work || nwqWork_(raw));
  var text = work ? 'Work ' + kind + ' (private log ' + nwcHash_(id) + ')' : nwqText_(raw);
  if (!text) return;
  personal = !!personal || !!(typeof nwoMustDo_ === 'function' && nwoMustDo_(raw)) ||
    /\b(?:only i can|i (?:have|need) to decide|should i (?:choose|consent|agree|accept|reject|sign|pay|marry))\b/i.test(raw);
  return { id: id, kind: kind, text: text, work: work, personal: personal,
    owner: personal ? 'Me' : !work && nwqShopping_(text) ? 'Tomo' : '' };
}
// Store only safe candidates and the IDs needed to tell which ones have
// answers. Reuse a month only with the very same Firestore updateTime.
function nwqMonth_(d, now) {
  var key = d.key || nwaKey_(d.id).key, cache = CacheService.getScriptCache();
  var slot = d.time && !(key in NWC.fs) && (NWC.loops ? 'nwq:loops2:' : 'nwq:2:') + d.id + ':' + d.time;
  if (slot) {
    try { var old = JSON.parse(cache.get(slot)); if (old && old.rows && old.talk) return old; } catch (e) {}
  }
  var doc = nwcFsGet_(key), rows = [], talk = [];
  nwaLive_(doc && doc.entries).forEach(function (e) {
    if (nwaMs_(e.at) > now.getTime()) slot = '';
    if (!nwqMine_(e, now)) return;
    var collect = function (list) {
      return function () {
        var x = nwqItem_.apply(null, arguments);
        if (!x) return;
        if (NWC.loops) {
          x.at = nwaMs_(e.at);
          if (!x.work && nwopNorm(e.text) === nwopNorm(x.text)) x.words = e.text;
        }
        list.push(x);
      };
    };
    if (/^dump:/.test(key)) {
      nwqFromText_(e, 'capture:' + e.id, collect(rows));
    } else if (e.item && (e.who === 'me' || e.who === 'claude' && String(e.text || '').trim())) {
      var t = { id: e.id, item: e.item, day: e.day, at: e.at, to: e.to, who: e.who };
      if (e.who === 'me') {
        if (typeof nwcBriefReply_ === 'function' && nwcBriefReply_(e)) t.reply = true;
        else nwqFromText_(e, 'comment:' + e.id, collect(t.rows = []));
      }
      talk.push(t);
    }
  });
  var value = { rows: rows, talk: talk };
  if (slot && doc) { try { cache.put(slot, JSON.stringify(value), 21600); } catch (e) {} }
  return value;
}

// Use the fresh brief when called from the hourly run. The optional fallback
// reads its saved copy. asks includes both needed questions and Catch up.
function nwqOpen_(now, brief) {
  brief = brief || nwcFsGet_('brief:today') || {};
  var out = [], seen = Object.create(null), answered = Object.create(null), threads = Object.create(null);
  var add = function (x) {
    if (!x || typeof nwopOther === 'function' && nwopOther(x.text)) return;
    var sig = x.text.toLowerCase().trim().replace(/\s+/g, ' ');
    if (!seen[sig]) { seen[sig] = true; out.push(x); }
  };
  nwaLive_((nwcFsGet_('brief:answers') || {}).entries).forEach(function (e) {
    if (e.item && e.answer && !(e.applied && nwaMs_(brief.at) > nwaMs_(e.applied))) answered[e.item] = true;
  });
  var docs = NWC.questionMonths;
  if (!docs) {
    // A manual handoff may not have run the app reader. Reuse loaded months
    // and the same recent months that Close.gs reads.
    var keys = Object.keys(NWC.fs).filter(function (k) { return /^(?:dump:captures|brief:talk):\d{4}_\d\d$/.test(k); });
    for (var i = 0; i < 4; i++) {
      var m = nwiFmt_(new Date(now.getTime() - i * 27 * 86400000), 'yyyy_MM');
      ['dump:captures:', 'brief:talk:'].forEach(function (p) { if (keys.indexOf(p + m) < 0) keys.push(p + m); });
    }
    docs = keys.map(function (k) { return { key: k }; });
  }
  docs.forEach(function (d) {
    var month = nwqMonth_(d, now);
    month.rows.forEach(add);
    month.talk.forEach(function (e) { (threads[e.item] = threads[e.item] || []).push(e); });
  });
  Object.keys(threads).forEach(function (item) {
    var all = threads[item].sort(function (a, b) { return nwaMs_(a.at) - nwaMs_(b.at); });
    all.forEach(function (e, i) {
      if (e.who !== 'me') return;
      if (e.reply) { answered[item] = true; return; }
      if (!e.rows || all.some(function (a) { return a.who === 'claude' && (a.to ? a.to === e.id : a === all[i + 1] && a.day === e.day); })) return;
      e.rows.forEach(add);
    });
  });
  Object.keys(NWC.bdQuestions || {}).forEach(function (key) {
    NWC.bdQuestions[key].forEach(function (q) { add(nwqItem_(q.id, 'question', q.text, q.work, false)); });
  });
  nwaLive_(brief.asks).forEach(function (x) {
    if (answered[x.id] || x.quiet || x.private || x.confidential || !x.t || x.until && x.until <= now.getTime()) return;
    // The brief's own checks are his to decide. No proof excerpts or hidden
    // details, in particular no text from the "whole line" field.
    var prefix = /[?？]$/.test(x.k || '') && x.t.indexOf(x.k) < 0 ? x.k + ' ' : '';
    var item = nwqItem_(x.id, 'question', prefix + x.t, x.work || nwqWork_([x.more, x.q].join('\n')), true);
    if (item && !x.need) item.quiet = true;
    add(item);
  });
  return out;
}
