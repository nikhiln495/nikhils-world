// Asynchronous, authenticated Cloud Run Jobs bridge. No public worker endpoint/API key.
var NWI_CLOUD_PIPELINE = 'nw-cloud-v1';
function nwiCloudPreflight_() {
  ['WORKER_BUCKET', 'CLOUD_RUN_JOB', 'CLOUD_RUN_REGION'].forEach(function (key) {
    if (!nwiProp_(key)) throw new Error('Cloud worker not configured: missing ' + key + '. Do not restart the timer until deployment completes.');
  });
  if (nwiProp_('WORKER_BUCKET') === nwiCfg_('BUCKET_NAME')) throw new Error('Use the dedicated worker bucket, not the one-day temporary bucket.');
}
function nwiCloudFetch_(url, options, allowMissing) {
  options = options || {};
  options.headers = { Authorization: 'Bearer ' + nwiToken_() };
  options.muteHttpExceptions = true;
  var response = UrlFetchApp.fetch(url, options), code = response.getResponseCode();
  if (allowMissing && code === 404) return null;
  if (code < 200 || code >= 300) throw new Error('Cloud worker HTTP ' + code + ': ' + response.getContentText().slice(0, 250));
  var text = response.getContentText();
  return text ? JSON.parse(text) : {};
}
function nwiCloudObjectUrl_(key, media) {
  return 'https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(nwiProp_('WORKER_BUCKET')) + '/o/' + encodeURIComponent(key) + (media ? '?alt=media' : '');
}
function nwiCloudRead_(key) { return nwiCloudFetch_(nwiCloudObjectUrl_(key, true), {}, true); }
function nwiCloudWrite_(key, value) {
  return nwiCloudFetch_('https://storage.googleapis.com/upload/storage/v1/b/' + encodeURIComponent(nwiProp_('WORKER_BUCKET')) + '/o?uploadType=media&name=' + encodeURIComponent(key), {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(value)
  });
}
function nwiCloudKey_(f) {
  var raw = [NWI_CLOUD_PIPELINE, nwiCfg_('VERTEX_MODEL'), f.id, f.size, f.file.getLastUpdated().getTime()].join(':');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8).map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
}
function nwiCloudStart_(state, prop) {
  state.phase = 'starting';
  state.submittedAt = Date.now();
  state.launches = (state.launches || 0) + 1;
  nwiSet_(prop, JSON.stringify(state)); // an interrupted HTTP request may still start a job
  var url = 'https://run.googleapis.com/v2/projects/' + encodeURIComponent(nwiCfg_('GCP_PROJECT')) + '/locations/' + encodeURIComponent(nwiProp_('CLOUD_RUN_REGION')) + '/jobs/' + encodeURIComponent(nwiProp_('CLOUD_RUN_JOB')) + ':run';
  var operation = nwiCloudFetch_(url, { method: 'post', contentType: 'application/json', payload: JSON.stringify({
    overrides: { containerOverrides: [{ env: [{ name: 'JOB_KEY', value: state.key }] }] }
  }) });
  state.phase = 'waiting';
  state.operation = operation.name || '';
  nwiSet_(prop, JSON.stringify(state));
}
function nwiCloudHold_(f, folders, prop, state, reason) {
  state.phase = 'held'; state.reason = String(reason).slice(0, nwiFitBytes_(reason, 2000));
  nwiSet_(prop, JSON.stringify(state));
  nwiToProblem_(f, folders, reason + ' Original retained; worker checkpoints retained temporarily.');
  nwiLog_(f.name, '', '', '', 'cloud worker held: ' + reason);
  return 'problem';
}
function nwiCloudFinalize_(f, folders, state, prop, skipped) {
  if (!skipped && !nwiFindMemoBlock_(f.id, null)) {
    nwiLog_(f.name, '', '', '', 'check: transcript not verified. Restore the document or run catchUpVoiceParts for missing audio text.');
    return 'pending';
  }
  var history = nwiVoiceWritten_();
  if (history.indexOf(f.id) < 0) { history.push(f.id); nwiSetList_('VOICE_WRITTEN', history.slice(-300)); }
  var recover = nwiBigJson_('VOICE_RECOVER', []);
  if (recover.some(function (w) { return w.id === f.id && !w.completed; })) {
    recover.forEach(function (w) { if (w.id === f.id) w.completed = Date.now(); });
    nwiSetBigJson_('VOICE_RECOVER', recover);
  }
  var incomplete = state.partial && state.partial.gaveUp;
  f.file.setDescription((f.keepInPlace ? 'NW Inbox processed: ' : '') + (skipped
    ? 'Skipped: under 3 seconds or no intelligible speech. Nothing was written. Source retained.'
    : incomplete ? 'Incomplete draft retained. Check failed sections against the original audio before filing.'
    : 'Automatic draft saved by cloud worker. All decoded intervals processed; words/speakers unverified. Source retained.'));
  if (!f.keepInPlace) f.file.moveTo(folders.done);
  nwiPropDrop_(prop);
  nwiLog_(f.name, state.duration_seconds ? state.duration_seconds / 60 : '', '', '', skipped
    ? 'skipped: under 3 seconds or no intelligible speech; nothing written'
    : incomplete ? 'check: incomplete draft retained. Review failed sections against the original audio.'
    : 'cloud draft saved — audio intervals processed; speech accuracy unverified');
  return skipped ? 'skipped' : 'done';
}
// Poll pending jobs even when the recursive scan is visiting a different folder.
// Dec 12, 2026: a part whose file Drive cannot find ("No item with the given ID could be found") is no longer held for good. The
// cause, from this code: any error from DriveApp.getFileById, even once (Drive not answering, or Recly replacing or removing the
// file), turned the part into a hold that no run ever looked at again, so its words were never written or sorted. Now the part is
// kept waiting with its state, its job and the worker's result (nothing is deleted), the error is logged once, and Drive is asked
// again after 1 hour, 6 hours, then once a day for 14 days. When it can be read, the part goes on from where it was (so it is
// written, and sorted by the late-part rule: only what is new is filed). After 14 days: one "check:" row; it stays waiting until
// clearUnreadableParts.
var NWI_SRC_WAIT_STEPS = [3600000, 6 * 3600000]; // then once a day
var NWI_SRC_WAIT_DAYS = 14;
function nwiSrcNextCheck_(w) {
  var step = NWI_SRC_WAIT_STEPS[w.checks || 0] || 24 * 3600000;
  return (w.last || w.since) + step;
}
// One check of a waiting part (w: the state's .unreadable, or a name-only entry). Returns true when it is due and was looked at.
function nwiSrcDue_(w, now) {
  if (w.flagged && now - w.since >= NWI_SRC_WAIT_DAYS * 86400000) return false; // after 14 days: no more checks, until cleared
  return now >= nwiSrcNextCheck_(w);
}
function nwiSrcAfterFail_(w, label, name, now) {
  w.checks = (w.checks || 0) + 1; w.last = now;
  if (!w.flagged && now - w.since >= NWI_SRC_WAIT_DAYS * 86400000) {
    w.flagged = true;
    var p = nwiPartOf_(name || '');
    nwiLog_(name, '', '', '', 'check: ' + (p ? 'recording ' + p.base + ', part ' + p.n + ' (' + name + ')' : label) + ' could not be read since ' +
      nwiFmt_(new Date(w.first || w.since), 'MMM d, yyyy') + '; it stays waiting until you clear it (run clearUnreadableParts)');
  }
}
function nwiSrcWait_(state, key, message, since, first) {
  var now = Date.now();
  state.unreadable = { since: since || now, first: first || since || now, checks: 0, error: String(message || '').slice(0, 300) };
  state.was = state.phase;
  state.phase = 'source-waiting';
  nwiSet_(key, JSON.stringify(state));
}
function nwiCloudPendingFiles_(files) {
  var seen = {}, props = PropertiesService.getScriptProperties().getProperties(), now = Date.now();
  files.forEach(function (f) { seen[f.id] = true; });
  Object.keys(props).forEach(function (key) {
    if (key.indexOf('NWI_CLOUD_') !== 0) return;
    var state;
    try { state = JSON.parse(props[key]); } catch (e) { return; }
    var id = key.slice('NWI_CLOUD_'.length);
    if (state.phase === 'held' || state.phase === 'cleared') return;
    if (state.phase === 'source-waiting') {
      if (!seen[id] && !nwiSrcDue_(state.unreadable, now)) return;
      var back = null;
      try { back = DriveApp.getFileById(id); if (back.isTrashed()) throw new Error('Source is in Trash'); }
      catch (e) {
        nwiSrcAfterFail_(state.unreadable, state.name || id, state.name || id, now);
        nwiSet_(key, JSON.stringify(state));
        return;
      }
      state.phase = state.was || 'waiting'; delete state.was;
      state.unreadable.readAt = now; state.lastUnreadable = state.unreadable; delete state.unreadable;
      nwiSet_(key, JSON.stringify(state));
      nwiLog_(state.name || id, '', '', '', 'source can be read again; this part goes on from where it was');
    }
    if (seen[id]) return;
    try {
      var file = DriveApp.getFileById(id);
      if (file.isTrashed()) throw new Error('Source is in Trash');
      files.push({ file: file, id: id, name: state.name || file.getName(), size: state.size,
        mime: file.getMimeType(), keepInPlace: !!state.keepInPlace,
        recorded: state.recorded ? new Date(state.recorded) : file.getLastUpdated() });
      seen[id] = true;
    } catch (e) {
      nwiSrcWait_(state, key, e.message);
      nwiLog_(state.name || id, '', '', '', 'pending source unavailable: ' + e.message + ' (kept waiting; checked again after 1 hour, 6 hours, then once a day for 14 days)');
    }
  });
  nwiSrcNamesCheck_(now);
  // Dec 13, 2026 (Codex review of PR 47): a file the catch-up found with no transcript and no saved state (VOICE_RECOVER; it sits
  // in a folder no scan reads, like "Voice Inbox - Done") is sent to be transcribed where it is (left in place). Once it has a saved
  // state the loop above carries it; once its words are written it is not sent again. The list is kept, never emptied.
  var written = nwiVoiceWritten_(), redone = nwiGetList_('SORT_LATE_REDONE');
  nwiBigJson_('VOICE_RECOVER', []).forEach(function (w) {
    if (!w || !w.id || w.completed || redone.indexOf(w.id) >= 0 || seen[w.id] || props['NWI_CLOUD_' + w.id]) return;
    // Dec 13, 2026 (Codex's second review): one marked written whose transcript is missing (rewrite) is sent until it is stored.
    if (written.indexOf(w.id) >= 0 && !(w.rewrite && !nwiFindMemoBlocks_([w.id])[w.id])) return;
    try {
      var file = DriveApp.getFileById(w.id);
      if (file.isTrashed()) throw new Error('Source is in Trash');
      var name = file.getName(), ext = ((/\.([A-Za-z0-9]+)$/.exec(name) || [])[1] || '').toLowerCase();
      files.push({ file: file, id: w.id, name: name, mime: NWI_AUDIO_EXT[ext] || file.getMimeType(), size: file.getSize(), keepInPlace: true,
        recorded: nwiRecordedDate_(name, file.getLastUpdated()) });
      seen[w.id] = true;
    } catch (e) { nwiLog_(w.name || w.id, '', '', '', 'not sent to be transcribed yet: ' + e.message + ' (tried again next run)'); }
  });
  return files;
}
// Parts the log named with this error but that have no saved state (found by catchUpVoiceParts): looked up by file name on the
// same schedule. Once found, the voice run's scan takes the file as a new part (its state was gone).
function nwiSrcNamesCheck_(now) {
  var list = nwiBigJson_('VOICE_UNREADABLE_NAMES', []), changed = false;
  list.forEach(function (w) {
    if (w.found || w.cleared || !nwiSrcDue_(w, now)) return;
    var found = null;
    try { var it = DriveApp.getFilesByName(w.name); while (it.hasNext()) { var x = it.next(); if (!x.isTrashed()) { found = x; break; } } } catch (e) { found = null; }
    changed = true;
    if (found) {
      // Dec 13, 2026: found by its name, so it is taken only when it is the one file of that name (nwiVoiceIdByName_); with no saved
      // state and no transcript it is sent to be transcribed where it is, since the folder it sits in may be one no scan reads.
      var hit = nwiVoiceIdByName_(w.name);
      if (hit.two) { if (!w.two) { w.two = now; nwiLog_(w.name, '', '', '', 'check: two files are named ' + w.name + '; not guessed which one is the part'); } return; }
      if (!hit.id) return;
      w.found = now; w.id = hit.id;
      if (!nwiProp_('NWI_CLOUD_' + w.id) && nwiVoiceWritten_().indexOf(w.id) < 0 && !nwiFindMemoBlocks_([w.id])[w.id]) nwiVoiceRecover_(w.id, w.name);
      nwiLog_(w.name, '', '', '', 'source can be read again; the voice run takes this part as new');
    }
    else nwiSrcAfterFail_(w, w.name, w.name, now);
  });
  if (changed) nwiSetBigJson_('VOICE_UNREADABLE_NAMES', list);
}
// Run by hand after reviewing a "check:" row: the parts still unreadable 14 days on are marked cleared. Nothing is deleted: the
// state, the job and the worker's result stay; a cleared part is just not checked again.
function clearUnreadableParts() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('Voice run in progress; try again in a minute.'); return; }
  try {
    var props = PropertiesService.getScriptProperties().getProperties(), n = 0, names = [];
    Object.keys(props).forEach(function (key) {
      if (key.indexOf('NWI_CLOUD_') !== 0) return;
      var s; try { s = JSON.parse(props[key]); } catch (e) { return; }
      if (s.phase !== 'source-waiting' || !s.unreadable || !s.unreadable.flagged) return;
      s.phase = 'cleared'; s.unreadable.cleared = Date.now();
      nwiSet_(key, JSON.stringify(s)); n++; names.push(s.name || key);
      nwiLog_(s.name || key, '', '', '', 'cleared by hand after 14 days unreadable; kept, not checked again');
    });
    var list = nwiBigJson_('VOICE_UNREADABLE_NAMES', []);
    list.forEach(function (w) { if (w.flagged && !w.found && !w.cleared) { w.cleared = Date.now(); n++; names.push(w.name); } });
    nwiSetBigJson_('VOICE_UNREADABLE_NAMES', list);
    Logger.log(n + ' part' + (n === 1 ? '' : 's') + ' cleared' + (names.length ? ': ' + names.join(', ') : '') + '. Parts waiting less than 14 days are not cleared.');
  } finally { lock.releaseLock(); }
}
// catchUpVoiceParts: parts that hit this error before Dec 12 (held with "Source unavailable", or only named in the log).
function nwiCloudSweepUnavailable_(rows) {
  var props = PropertiesService.getScriptProperties().getProperties(), out = { waiting: 0, names: [], noRecord: [] }, byName = {};
  Object.keys(props).forEach(function (key) {
    if (key.indexOf('NWI_CLOUD_') !== 0) return;
    var s; try { s = JSON.parse(props[key]); } catch (e) { return; }
    if (s.name) byName[s.name] = true;
    if (s.phase !== 'held' || !/^Source unavailable/.test(s.reason || '')) return;
    var first = null;
    (rows || []).forEach(function (r) { if (r[1] === s.name && /^pending source unavailable/.test(String(r[5]))) { var t = new Date(r[0]).getTime(); if (isFinite(t) && (!first || t < first)) first = t; } });
    s.phase = s.submittedAt ? 'waiting' : (s.source_generation ? 'ready' : 'uploading'); // the phase it was in before the hold
    s.heldReason = s.reason; delete s.reason;
    nwiSrcWait_(s, key, 'held before Dec 12: ' + s.heldReason, Date.now(), first);
    out.waiting++; out.names.push(s.name || key);
  });
  var list = nwiBigJson_('VOICE_UNREADABLE_NAMES', []), listed = {};
  list.forEach(function (w) { listed[w.name] = true; });
  var done = {}; // a part the log shows as written (or read again) later is not waiting
  (rows || []).forEach(function (r) { if (/^(cloud draft saved|skipped: under 3 seconds|source can be read again)/.test(String(r[5]))) done[String(r[1])] = true; });
  (rows || []).forEach(function (r) {
    var name = String(r[1] || '');
    if (!name || byName[name] || listed[name] || done[name] || !/^pending source unavailable/.test(String(r[5]))) return;
    listed[name] = true;
    var t = new Date(r[0]).getTime();
    list.push({ name: name, since: Date.now(), first: isFinite(t) ? t : Date.now(), checks: 0 });
    out.noRecord.push(name);
  });
  if (out.noRecord.length) nwiSetBigJson_('VOICE_UNREADABLE_NAMES', list);
  return out;
}

// ── The same recording twice (Dec 22, 2026) ──
// A memo can reach Drive twice: through Recly and by hand. The first copy is transcribed and filed. A second file with the same bytes
// is marked as already transcribed and left alone. VOICE_PRINTS holds [md5, file ID] of the recordings started, newest last. A copy
// saved in another format has other bytes: Sort.gs compares the words of the two (nwiSortTwin_).
var NWI_PRINTS_KEEP = 400;
function nwiVoiceMd5_(id) {
  var r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=md5Checksum&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + nwiToken_() }, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return '';
  var m = String(JSON.parse(r.getContentText()).md5Checksum || '');
  return /^[0-9a-f]{32}$/.test(m) ? m.slice(0, 16) : '';
}
// '' (not a copy), 'wait' (the first copy is still being transcribed) or the first copy's file ID.
function nwiVoiceTwin_(f) {
  if (f.keepInPlace && !/_p0*1_/.test(f.name)) return ''; // a later part of a Recly recording is never a copy on its own
  var md5 = '';
  try { md5 = nwiVoiceMd5_(f.id); } catch (e) { md5 = ''; }
  if (!md5) return '';
  var list = nwiBigJson_('VOICE_PRINTS', []), hit = list.filter(function (x) { return x[0] === md5 && x[1] !== f.id; })[0];
  if (hit) {
    if (nwiVoiceWritten_().indexOf(hit[1]) >= 0) return hit[1];
    var s = nwiJson_('NWI_CLOUD_' + hit[1], null);
    if (s && s.phase !== 'held' && s.phase !== 'cleared') return 'wait';
    list = list.filter(function (x) { return x !== hit; }); // the first copy failed: this one is transcribed instead
  }
  if (!list.some(function (x) { return x[1] === f.id; })) { list.push([md5, f.id]); nwiSetBigJson_('VOICE_PRINTS', list.slice(-NWI_PRINTS_KEEP)); }
  return '';
}
function nwiVoiceTwinDone_(f, folders) {
  f.file.setDescription('NW Inbox processed: the same recording was already transcribed and filed. Nothing was filed again. Source retained.');
  if (!f.keepInPlace) f.file.moveTo(folders.done);
  nwiLog_(f.name, '', '', '', 'the same recording as one already transcribed; not filed again');
}
function nwiCloudVoiceOne_(f, folders, docRef) {
  nwiCloudPreflight_();
  var prop = 'NWI_CLOUD_' + f.id, state = nwiJson_(prop, null);
  var found = nwiFindMemoBlock_(f.id, docRef), block = found ? found.text : null; // this transcript doc, else an earlier one
  if (block) {
    var notDone = nwiCloudFinishStep_(f, state || {}, prop, function () {
      nwiStoreMemoBlock_(f, block, docRef);
      nwiFinishSavedMemo_(f, block, found.doc.getId());
    });
    if (notDone) return notDone;
    return nwiCloudFinalize_(f, folders, state || {}, prop);
  }
  if (!state && nwiVoiceWritten_().indexOf(f.id) >= 0 && !nwiVoiceRewrite_(f.id)) {
    nwiLog_(f.name, '', '', '', 'check: marked written but transcript not verified. Check the original and transcript documents.');
    return 'pending';
  }
  // Dec 26, 2026: the recorder's own text of this part, when that is who he wants to write it down (Recorder.gs). null: the worker does it.
  if ((!state || state.phase === 'recorder') && typeof nwtWrite_ === 'function') {
    var own = nwtWrite_(f, folders, docRef, prop, state);
    if (own !== null) return own;
    state = null;
  }
  if (state && (state.phase === 'held' || state.phase === 'cleared')) return 'problem';
  if (state && state.phase === 'source-waiting') return 'pending';
  if ((!state || state.phase === 'uploading' || state.phase === 'ready') && typeof nwtGemini_ === 'function' && !nwtGemini_()) return 'pending'; // Dec 31, 2026: Gemini is off (Recorder.gs)
  if (state && state.retryAt && Date.now() < state.retryAt) return 'pending'; // Dec 12: a failed section, tried again later // Dec 12: its file could not be read; nwiCloudPendingFiles_ checks it
  if (!state) {
    var active = PropertiesService.getScriptProperties().getProperties();
    var pending = Object.keys(active).filter(function (key) {
      if (key.indexOf('NWI_CLOUD_') !== 0) return false;
      try { var s = JSON.parse(active[key]); return s.phase !== 'held' && s.phase !== 'source-waiting' && s.phase !== 'cleared' && !s.waitSince && !s.finishTries && !(s.retryAt > Date.now()); } catch (e) { return false; } // a part waiting for part 1 does not hold a slot
    }).length;
    if (pending >= 2) return 'pending'; // keep cloud work bounded; existing jobs are still polled
    var twin = nwiVoiceTwin_(f); // Dec 22, 2026: the same recording, by hand and through Recly, is transcribed once
    if (twin === 'wait') return 'pending';
    if (twin) { nwiVoiceTwinDone_(f, folders); return 'done'; }
    var cap = Number(nwiCfg_('DAILY_CAP_MINUTES')), kbps = Number(nwiCfg_('AUDIO_KBPS_ESTIMATE'));
    if (!(cap > 0) || !isFinite(cap) || !(kbps > 0) || !isFinite(kbps)) throw new Error('Invalid daily allowance/bitrate estimate');
    var est = f.size / (kbps * 125) / 60, day = nwiFmt_(new Date(), 'yyyy-MM-dd');
    var used = nwiJson_('VOICE_USED', {});
    if (used.day !== day) used = { day: day, minutes: 0 };
    if (f.size <= 0 || f.size > 500 * 1024 * 1024 || est > cap) {
      return nwiCloudHold_(f, folders, prop, {}, 'Input exceeds size or estimated daily allowance; review before retrying.');
    }
    if (used.minutes + est > cap) { nwiLog_(f.name, est, '', '', 'waiting: daily submission allowance'); return 'cap'; }
    // Reserve once per source. Chunk retries have a separate persisted maximum of 3.
    used.minutes += est;
    nwiSet_('VOICE_USED', JSON.stringify(used));
    state = { key: nwiCloudKey_(f), phase: 'uploading', size: f.size, attempts: 0, reservedMinutes: est, reservedDay: day,
      name: f.name, recorded: (f.recorded || new Date()).toISOString(), keepInPlace: !!f.keepInPlace };
    nwiSet_(prop, JSON.stringify(state));
  }
  var prefix = 'jobs/' + state.key;
  if (state.phase === 'uploading') {
    if (state.attempts >= 3) return nwiCloudHold_(f, folders, prop, state, 'Audio upload did not complete after three attempts.');
    state.attempts++;
    nwiSet_(prop, JSON.stringify(state));
    var metadata = nwiCloudFetch_(nwiCloudObjectUrl_(prefix + '/source', false), {}, true);
    if (!metadata || Number(metadata.size) !== state.size) {
      nwiGcsUpload_(f, nwiProp_('WORKER_BUCKET'), prefix + '/source');
      metadata = nwiCloudFetch_(nwiCloudObjectUrl_(prefix + '/source', false));
    }
    state.source_generation = metadata.generation;
    nwiCloudWrite_(prefix + '/request.json', { pipeline: NWI_CLOUD_PIPELINE, source_id: f.id, source_generation: metadata.generation, size: state.size, prompt: NWI_PROMPT });
    state.phase = 'ready';
    nwiSet_(prop, JSON.stringify(state));
  }
  if (state.phase === 'ready') {
    nwiCloudStart_(state, prop);
    nwiLog_(f.name, '', '', '', 'cloud worker queued; original retained until complete');
    return 'pending';
  }
  var result = nwiCloudRead_(prefix + '/result.json');
  if (!result) {
    if (Date.now() - state.submittedAt > 70 * 60000 && (typeof nwtGemini_ !== 'function' || nwtGemini_())) {
      if (state.launches >= 2) return nwiCloudHold_(f, folders, prop, state, 'No completed result after two worker launches.');
      nwiCloudStart_(state, prop); // lease/checkpoints prevent overlapping work and redoing saved sections
    }
    return 'pending';
  }
  // Dec 12, 2026: a failed section is never sorted. The job is run again (up to 3 more times); the recording waits for it.
  if (result.status !== 'complete') {
    var failedJob = nwiFailedFromError_(result.error);
    if (failedJob) return nwiCloudPartial_(f, folders, prop, state, failedJob, result, docRef);
    return nwiCloudHold_(f, folders, prop, state, result.error || 'Worker did not finish every section.');
  }
  if (result.pipeline !== NWI_CLOUD_PIPELINE || result.source_id !== f.id || String(result.source_generation) !== String(state.source_generation) ||
      !result.intervals_verified || result.completed_sections !== result.expected_sections || !(result.completed_sections > 0)) {
    return nwiCloudHold_(f, folders, prop, state, 'Worker result does not match this source or has incomplete interval coverage.');
  }
  state.duration_seconds = result.duration_seconds;
  nwiSet_(prop, JSON.stringify(state));
  // Under 3 seconds, or no intelligible speech: nothing is written; the log sheet says so (Nov 15).
  // Dec 26, 2026: in a recording with several parts it is written down as a part without speech. Until then its recording waited for it for good ("2 of 3 parts queued").
  if (nwiIsEmptyMemo_(result.text, result.duration_seconds)) {
    var alone = nwiPartOf_(f.name);
    if (typeof nwtSilent_ !== 'function' || !alone || !nwiRecKey_(alone.base) || !(alone.n > 1 || NWI_PART_TOTALS[alone.base] > 1)) return nwiCloudFinalize_(f, folders, state, prop, true);
    result.text = NWT_SILENT;
  }
  if (!result.text) return nwiCloudHold_(f, folders, prop, state, 'Worker result has no text.');
  var failedText = nwiFailedSections_(result.text);
  if (failedText) return nwiCloudPartial_(f, folders, prop, state, failedText, result, docRef);
  // Nov 30, 2026: part 1 is always the start of a recording's entry. A later part that is ready first waits (its result stays in the
  // bucket) until part 1 is written; until then the first part to finish got the header, the tag and the labels.
  var part = nwiPartOf_(f.name), orphan = false;
  var first = part && part.n > 1 && nwiVoiceFirst_(f.name);
  if (part && part.n > 1 && !first) {
    if (!state.waitSince) {
      state.waitSince = Date.now(); nwiSet_(prop, JSON.stringify(state));
      nwiLog_(f.name, '', '', '', 'waiting for part 1 of this recording before writing part ' + part.n);
    }
    if (Date.now() - state.waitSince < NWI_PART_WAIT_MS) return 'pending';
    orphan = true; // part 1 never came: written on its own, to the transcript doc only
  }
  var notDone = nwiCloudFinishStep_(f, state, prop, function () { nwiWriteMemo_(f, result.text, docRef, null, result.duration_seconds, orphan, first); });
  if (notDone) return notDone;
  return nwiCloudFinalize_(f, folders, state, prop);
}
// ── Dec 12, 2026: failed sections ──
// The worker transcribes in sections. When one fails, the job ends "failed" with an error like "Section 3 failed after 3 attempts; no
// complete draft published", or (seen once) the text carries the section's placeholder line. Until Dec 12 the other parts of the
// recording were sorted anyway, from the partial words. Now the part is marked partial, its recording is not sorted, and the job is
// run again as a new job (the old one and its result stay in the bucket) after 1 hour, 6 hours and a day. When it completes, it is
// written and the recording is sorted as normal. After 3 more tries: a text with a failed section is written (so the words are kept)
// and the job that never gave text is held as before; either way the recording is not sorted (VOICE_PARTIAL), and the line under
// the memo says why.
var NWI_PARTIAL_RETRY_MS = [3600000, 6 * 3600000, 24 * 3600000];
function nwiFailedFromError_(err) {
  err = String(err || '');
  var m = /Section (\d+)(?:\/(\d+))? failed/i.exec(err);
  if (m) return ['section ' + m[1] + (m[2] ? ' of ' + m[2] : '')];
  return /no complete draft published/i.test(err) ? ['a section'] : null;
}
// The worker's placeholder for a section it could not transcribe, under its "[Section 2/3 · …]" line.
function nwiFailedSections_(text) {
  var out = [], sec = null;
  String(text || '').split('\n').forEach(function (l) {
    var h = /^\[Section (\d+)\/(\d+)/.exec(l);
    if (h) { sec = 'section ' + h[1] + ' of ' + h[2]; if (/\b(failed|not transcribed|could not be transcribed|no complete draft)/i.test(l)) out.push(sec); return; }
    if (/no complete draft published|^\[(section \d+ )?(transcription )?failed[^\]]*\]$/i.test(l.trim())) { var lab = sec || 'a section'; if (out.indexOf(lab) < 0) out.push(lab); }
  });
  return out.length ? out : null;
}
function nwiCloudPartial_(f, folders, prop, state, failed, result, docRef) {
  var p = state.partial || { tries: 0, first: Date.now(), keys: [] };
  var part = nwiPartOf_(f.name), what = failed.join(', ');
  p.sections = failed.slice(0, 20); p.error = String(result.error || '').slice(0, 300);
  if (p.tries < NWI_PARTIAL_RETRY_MS.length) {
    var wait = NWI_PARTIAL_RETRY_MS[p.tries];
    p.tries++; p.keys.push(state.key);
    state.partial = p;
    state.key = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, state.key + ':retry:' + p.tries, Utilities.Charset.UTF_8)
      .map(function (b) { return ('0' + ((b + 256) % 256).toString(16)).slice(-2); }).join('');
    state.phase = 'uploading'; state.attempts = 0; state.launches = 0;
    delete state.submittedAt; delete state.operation; delete state.source_generation; delete state.waitSince;
    state.retryAt = Date.now() + wait;
    nwiSet_(prop, JSON.stringify(state));
    nwiLog_(f.name, '', '', '', what + ' could not be transcribed' + (p.error ? ' (' + p.error + ')' : '') + '; not written or sorted yet; transcribed again in ' +
      (wait < 86400000 ? (wait / 3600000) + ' hour' + (wait === 3600000 ? '' : 's') : '1 day') + ' (try ' + p.tries + ' of ' + NWI_PARTIAL_RETRY_MS.length + ')');
    return 'pending';
  }
  var marks = nwiJson_('VOICE_PARTIAL', {}), key = part ? part.base : f.id;
  marks[key] = { why: (part ? 'part ' + part.n + ', ' : '') + what + ' could not be transcribed after ' + p.tries + ' more tries', at: Date.now() };
  // Persist the block first. If saving it fails the worker stays partial and the next run retries this step.
  try { nwiSetBigJson_('VOICE_PARTIAL', marks); }
  catch (e) {
    nwiLog_(f.name, '', '', '', 'check: incomplete recording held. Check Script Properties storage, then run runVoiceInbox. ' + e.message);
    return 'pending';
  }
  p.gaveUp = Date.now(); state.partial = p; delete state.retryAt;
  nwiSet_(prop, JSON.stringify(state));
  nwiLog_(f.name, '', '', '', 'not sorted: ' + marks[key].why + '; the words are incomplete');
  if (result.status !== 'complete' || !result.text) return nwiCloudHold_(f, folders, prop, state, (result.error || 'A section failed.') + ' Tried ' + p.tries + ' more times.');
  // The words it has are kept: written as usual (the sorter does not sort this recording).
  state.duration_seconds = result.duration_seconds;
  var notDone = nwiCloudFinishStep_(f, state, prop, function () { nwiWriteMemo_(f, result.text, docRef, null, result.duration_seconds, false); });
  if (notDone) return notDone;
  return nwiCloudFinalize_(f, folders, state, prop);
}
// Runs the writing step. When it fails after the transcript was saved (the Brain Dump or the sort queue), the file is not finished: the
// next run finishes the missing step. After 3 failed runs the log asks for a check. The original and job remain available.
function nwiCloudFinishStep_(f, state, prop, step) {
  try { step(); return null; }
  catch (e) {
    state.finishTries = (state.finishTries || 0) + 1;
    if (state.finishTries < 3) {
      nwiSet_(prop, JSON.stringify(state));
      nwiLog_(f.name, '', '', '', 'not finished: ' + e.message + ' (try ' + state.finishTries + ' of 3; tried again next run)');
      return 'pending';
    }
    nwiSet_(prop, JSON.stringify(state));
    var saved = nwiFindMemoBlock_(f.id, null);
    nwiLog_(f.name, '', '', '', 'check: ' + (saved ? 'transcript saved, filing unfinished' : 'transcript not verified') +
      '. Check document access and run runVoiceInbox again. ' + e.message);
    return 'pending';
  }
}

// Run once before changing Voice.gs (or pasting new files). Dec 13, 2026: it pauses every timed run, not only the voice timer: the
// voice and Fireflies timers are removed, and the consolidator's hourly run is switched off (CONSOLIDATE_ENABLED false; its value
// before is kept in NWI_PAUSED). A timed voice run that still fires while paused does nothing. resumeVoiceInbox puts it all back.
function pauseVoiceInbox() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    var fn = trigger.getHandlerFunction();
    if (fn === 'runVoiceInbox' || fn === 'runFireflies') ScriptApp.deleteTrigger(trigger);
  });
  if (!nwiVoicePaused_()) nwiSet_('NWI_PAUSED', JSON.stringify({ at: Date.now(), consolidate: nwiProp_('CONSOLIDATE_ENABLED') }));
  nwiSet_('CONSOLIDATE_ENABLED', 'false');
  Logger.log('Voice timer paused (and Fireflies, and the consolidator\'s hourly run). Existing recordings and transcripts are unchanged. Run resumeVoiceInbox when done.');
}
// The pause in effect ({ at, consolidate }), or null.
function nwiVoicePaused_() { var p = nwiJson_('NWI_PAUSED', null); return p && !p.resumed ? p : null; }
// Run once after pasting the files: the timers come back (setupInbox's set) and CONSOLIDATE_ENABLED goes back to exactly what it was
// before the pause. Dec 13, 2026 (Codex's second review): until then resume always turned the consolidator on, even when it had been
// off before the pause. Not set before the pause: it is removed again. With no saved value (a pause by an older copy of this file),
// CONSOLIDATE_ENABLED is left as it is, and the output says so: set it by hand.
function resumeVoiceInbox() {
  var p = nwiVoicePaused_(), restored = '';
  if (p && Object.prototype.hasOwnProperty.call(p, 'consolidate')) {
    if (p.consolidate === null || p.consolidate === undefined) nwiPropDrop_('CONSOLIDATE_ENABLED');
    else nwiSet_('CONSOLIDATE_ENABLED', p.consolidate);
    restored = 'CONSOLIDATE_ENABLED is back to its value before the pause: ' + (p.consolidate === null || p.consolidate === undefined ? 'not set (the consolidator\'s default)' : p.consolidate) + '.';
  } else restored = 'No value saved by a pause, so CONSOLIDATE_ENABLED was left as it is (' + nwiProp_('CONSOLIDATE_ENABLED') + '); set it by hand if it should change.';
  nwiSetTriggers_();
  if (p) { p.resumed = Date.now(); nwiSet_('NWI_PAUSED', JSON.stringify(p)); } // kept, marked resumed
  Logger.log('Voice timer back on' + (nwiProp_('ENABLE_FIREFLIES') === 'true' ? ', Fireflies' : '') + '. ' + restored);
}
// Run once after installing BOTH Voice.gs and CloudWorker.gs. Preserves history.
function installCloudInbox() {
  var expected = { VOICE_INBOX_FOLDER_ID: '1eK3WUc2Xzms-BryXZOnI4JPbZkJVmSVl', RECLY_ROOT_FOLDER_ID: '1b1150ALWKLMQssqBl-biUAZS4O7sA_7z' };
  Object.keys(expected).forEach(function (key) {
    var current = nwiProp_(key);
    if (current && current !== expected[key]) throw new Error(key + ' differs from the verified folder. Review before changing it.');
  });
  nwiSet_('WORKER_BUCKET', 'nikhils-world-nw-voice-worker-v1');
  nwiSet_('CLOUD_RUN_JOB', 'nw-voice-worker');
  nwiSet_('CLOUD_RUN_REGION', 'us-central1');
  Object.keys(expected).forEach(function (key) { nwiSet_(key, expected[key]); });
  if (!nwiProp_('VOICE_IMPORT_AFTER')) nwiSet_('VOICE_IMPORT_AFTER', '2026-11-12T03:29:00Z');
  // Set only when missing: a value he chose (e.g. ENABLE_FIREFLIES true) is never switched back off (Nov 15).
  if (nwiProp_('ENABLE_ACOUSTIC_NOTES') === null) nwiSet_('ENABLE_ACOUSTIC_NOTES', 'false');
  if (nwiProp_('ENABLE_FIREFLIES') === null) nwiSet_('ENABLE_FIREFLIES', 'false');
  checkVoiceInbox();
  nwiCloudFetch_('https://storage.googleapis.com/storage/v1/b/' + nwiProp_('WORKER_BUCKET'));
  nwiCloudFetch_('https://run.googleapis.com/v2/projects/' + nwiCfg_('GCP_PROJECT') + '/locations/' + nwiProp_('CLOUD_RUN_REGION') + '/jobs/' + nwiProp_('CLOUD_RUN_JOB'));
  setupInbox();
  Logger.log('Cloud worker connected. Both inputs enabled. One voice timer installed; originals retained.');
}
