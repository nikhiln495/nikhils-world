// Calendar entries from the October look back. The importer has verified the
// source, speaker and day. A retry uses the same private marker and Calendar id,
// even if the run stopped between Google's write and the saved batch position.
function nveId_(f) { return 'nve' + nwcHash_(f.id, 32); }
function nveRead_(id) {
  try {
    var ev = nwcFetch_(NWG_EVENTS + '/' + encodeURIComponent(id));
    if (!ev || ev.id !== id) throw new Error('Calendar did not return the requested entry.');
    return ev;
  } catch (err) {
    if (err.code === 404) return null;
    if (err.code === 410) return { status:'cancelled' };
    throw err;
  }
}
// Calendar can omit defaults and return the same instant with a different offset.
// The signature also protects a retry before the importer has saved the first ETag.
function nveSig_(ev) {
  var r = ev.reminders || {}, alerts = (r.overrides || []).map(function (x) { return x.method + ':' + x.minutes; }).sort();
  return nwcHash_(JSON.stringify([ev.id, nwgSig_(ev.summary, ev.start, ev.end), nwgText_(ev.description),
    ev.location || '', ev.status || 'confirmed', ev.visibility, ev.transparency || 'opaque', ev.colorId || '',
    !!r.useDefault, alerts]), 32);
}
function nveMine_(ev, id) {
  var p = (ev.extendedProperties || {}).private || {};
  return ev.id === id && p.nve === id && p.nveSig === nveSig_(ev) && !(ev.attendees || []).length &&
    !ev.attendeesOmitted && !ev.conferenceData && !(ev.attachments || []).length && !ev.recurringEventId && !(ev.recurrence || []).length;
}
function nveResult_(ev, id) {
  if (ev.status === 'cancelled') return { status:'out', reason:'calendar entry was removed' };
  if (!nveMine_(ev, id)) return { status:'there', reason:'calendar entry already exists or was changed' };
  if (!ev.etag) throw new Error('Calendar did not return the entry version.');
  return { status:'filed', reason:'private calendar entry', where:{ id:id, etag:ev.etag } };
}
function nveRecover_(f) {
  var id = nveId_(f), ev = nveRead_(id);
  if (!ev) return null;
  var result = nveResult_(ev, id);
  return result.status === 'filed' ? result : null;
}
// A matching entry may already be on the primary calendar from another source.
// Check every page, including instances of a series. Never adopt a match for undo.
function nveTwin_(e) {
  var query = 'singleEvents=true&showDeleted=true&maxResults=250&timeMin=' + encodeURIComponent(new Date(e.at - 86400000).toISOString()) +
    '&timeMax=' + encodeURIComponent(new Date(e.stop + 86400000).toISOString());
  var seen = Object.create(null), token = '';
  do {
    if (seen[token] || nwcOut_()) throw new Error('Calendar search was incomplete.');
    seen[token] = true;
    var page = nwcAgendaList_(query + (token ? '&pageToken=' + encodeURIComponent(token) : ''), 'id,status,summary,start,end');
    for (var i = 0; i < page.items.length; i++) {
      var ev = page.items[i], cancelled = ev.status === 'cancelled';
      var x = nwgEntry_(cancelled ? Object.assign({}, ev, { status:'confirmed' }) : ev);
      if (x && (nwgTwin_(e, x) || nwgSameDay_(e, x) && x.name === e.title))
        return cancelled ? { status:'out', reason:'matching calendar entry was cancelled' } : { status:'there', reason:'already in the calendar' };
    }
    token = page.nextPageToken || '';
  } while (token);
  return null;
}
function nveFile_(f) {
  if (!nwcIsLive_() || !nwgOn_()) return { status:'out', reason:'calendar writing is off' };
  var id = nveId_(f), ev = nveRead_(id);
  if (ev) return nveResult_(ev, id);
  var title = nwgTitle_(nwcSourceSpan_(f.words, f.line)) || nwgTitle_(f.words), day = f.day, time = f.time || '', reminder = f.kind === 'reminder';
  if (!title || !nwgDayOk_(day) || time && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return { status:'out', reason:'missing calendar title or invalid date or time' };
  var zone = time && nwiZoneWindow_(function (tz) { return nwgInstant_(day, time, tz); }) || nwiTz_(day);
  var at = nwgInstant_(day, time, zone);
  if (!at) return { status:'out', reason:'this clock time does not exist on that day' };
  var over = time ? at < Date.now() : day < nwcDay_(new Date());
  var e = { title:title, day:day, last:day, time:time, zone:zone, at:at, stop:at + (reminder ? 10 : 60) * 60000,
    over:over, what:over ? 'happened' : reminder ? 'reminder' : 'plan', sure:Math.round(f.score) };
  var duplicate = nveTwin_(e);
  if (duplicate) return duplicate;
  if (nwgWasOut_(e)) return { status:'out', reason:'he removed this from the calendar' };
  var source = nwcClip_([f.source, f.heading].filter(Boolean).join(' — ').replace(/[<>]/g,' ').replace(/\s+/g,' '), 300);
  var body = nwgBody_({ quote:f.words, when:new Date(at), u:{ from_label:source, link:f.link } }, e, false);
  if (!time) {
    // No time supplied. The timestamp in an ordinary Calendar description
    // would show the clock used to search that day as if it were his.
    body.description = body.description.replace(', ' + nwiFmt_(new Date(at), 'EEE, MMM d, h:mm a') + '\n', ', ' + day + '\n');
    body.extendedProperties.private.nwLen = String(body.description.length);
    body.extendedProperties.private.nwText = nwgText_(body.description);
  }
  if (reminder) body.transparency = 'transparent';
  body.id = id;
  body.extendedProperties.private.nve = id;
  body.extendedProperties.private.nveSig = nveSig_(body);
  nwcBeforeWrite_();
  try { ev = nwgSend_('post', '', body); }
  catch (err) {
    // A lost response or a conflict can both mean the insert already succeeded.
    ev = nveRead_(id);
    if (!ev) throw err;
  }
  if (!ev || ev.id !== id || !ev.etag && ev.status !== 'cancelled') ev = nveRead_(id);
  if (!ev) throw new Error('Calendar did not confirm the new entry.');
  return nveResult_(ev, id);
}
function nveUndo_(f, where) {
  var id = nveId_(f);
  if (where && where.id !== id) return false;
  var ev = nveRead_(id);
  if (!ev || ev.status === 'cancelled') return true;
  if (!nveMine_(ev, id) || !ev.etag || where && where.etag !== ev.etag) return false;
  nwcBeforeWrite_();
  try { nwgSend_('delete', id, null, ev.etag); }
  catch (err) {
    if (err.code === 412) return false; // a change between GET and DELETE wins
    if (err.code !== 404 && err.code !== 410) throw err;
  }
  return true;
}
