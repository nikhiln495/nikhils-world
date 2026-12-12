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
  state.phase = 'held'; state.reason = reason;
  nwiSet_(prop, JSON.stringify(state));
  nwiToProblem_(f, folders, reason + ' Original retained; worker checkpoints retained temporarily.');
  nwiLog_(f.name, '', '', '', 'cloud worker held: ' + reason);
  return 'problem';
}
function nwiCloudFinalize_(f, folders, state, prop, skipped) {
  var history = nwiVoiceWritten_();
  if (history.indexOf(f.id) < 0) { history.push(f.id); nwiSetList_('VOICE_WRITTEN', history.slice(-300)); }
  f.file.setDescription((f.keepInPlace ? 'NW Inbox processed: ' : '') + (skipped
    ? 'Skipped: under 3 seconds or no intelligible speech. Nothing was written. Source retained.'
    : 'Automatic draft saved by cloud worker. All decoded intervals processed; words/speakers unverified. Source retained.'));
  if (!f.keepInPlace) f.file.moveTo(folders.done);
  PropertiesService.getScriptProperties().deleteProperty(prop);
  nwiLog_(f.name, state.duration_seconds ? state.duration_seconds / 60 : '', '', '', skipped
    ? 'skipped: under 3 seconds or no intelligible speech; nothing written'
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
  return files;
}
// Parts the log named with this error but that have no saved state (found by catchUpVoiceParts): looked up by file name on the
// same schedule. Once found, the voice run's scan takes the file as a new part (its state was gone).
function nwiSrcNamesCheck_(now) {
  var list = nwiJson_('VOICE_UNREADABLE_NAMES', []), changed = false;
  list.forEach(function (w) {
    if (w.found || w.cleared || !nwiSrcDue_(w, now)) return;
    var found = null;
    try { var it = DriveApp.getFilesByName(w.name); while (it.hasNext()) { var x = it.next(); if (!x.isTrashed()) { found = x; break; } } } catch (e) { found = null; }
    changed = true;
    if (found) { w.found = now; w.id = found.getId(); nwiLog_(w.name, '', '', '', 'source can be read again; the voice run takes this part as new'); }
    else nwiSrcAfterFail_(w, w.name, w.name, now);
  });
  if (changed) nwiSet_('VOICE_UNREADABLE_NAMES', JSON.stringify(list));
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
    var list = nwiJson_('VOICE_UNREADABLE_NAMES', []);
    list.forEach(function (w) { if (w.flagged && !w.found && !w.cleared) { w.cleared = Date.now(); n++; names.push(w.name); } });
    nwiSet_('VOICE_UNREADABLE_NAMES', JSON.stringify(list));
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
  var list = nwiJson_('VOICE_UNREADABLE_NAMES', []), listed = {};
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
  if (out.noRecord.length) nwiSet_('VOICE_UNREADABLE_NAMES', JSON.stringify(list));
  return out;
}

function nwiCloudVoiceOne_(f, folders, docRef) {
  nwiCloudPreflight_();
  var prop = 'NWI_CLOUD_' + f.id, state = nwiJson_(prop, null);
  var found = nwiFindMemoBlock_(f.id, docRef), block = found ? found.text : null; // this transcript doc, else an earlier one
  if (block || nwiVoiceWritten_().indexOf(f.id) >= 0) {
    if (block) {
      nwiStoreMemoBlock_(f, block, docRef);
      // Nov 30, 2026: the Brain Dump line and the sort queue are finished from the saved transcript before the file is finished.
      var notDone = nwiCloudFinishStep_(f, state || {}, prop, function () { nwiFinishSavedMemo_(f, block, found.doc.getId()); });
      if (notDone) return notDone;
    }
    return nwiCloudFinalize_(f, folders, state || {}, prop);
  }
  if (state && (state.phase === 'held' || state.phase === 'cleared')) return 'problem';
  if (state && state.phase === 'source-waiting') return 'pending'; // Dec 12: its file could not be read; nwiCloudPendingFiles_ checks it
  if (!state) {
    var active = PropertiesService.getScriptProperties().getProperties();
    var pending = Object.keys(active).filter(function (key) {
      if (key.indexOf('NWI_CLOUD_') !== 0) return false;
      try { var s = JSON.parse(active[key]); return s.phase !== 'held' && s.phase !== 'source-waiting' && s.phase !== 'cleared' && !s.waitSince; } catch (e) { return false; } // a part waiting for part 1 does not hold a slot
    }).length;
    if (pending >= 2) return 'pending'; // keep cloud work bounded; existing jobs are still polled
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
    if (Date.now() - state.submittedAt > 70 * 60000) {
      if (state.launches >= 2) return nwiCloudHold_(f, folders, prop, state, 'No completed result after two worker launches.');
      nwiCloudStart_(state, prop); // lease/checkpoints prevent overlapping work and redoing saved sections
    }
    return 'pending';
  }
  if (result.status !== 'complete') return nwiCloudHold_(f, folders, prop, state, result.error || 'Worker did not finish every section.');
  if (result.pipeline !== NWI_CLOUD_PIPELINE || result.source_id !== f.id || String(result.source_generation) !== String(state.source_generation) ||
      !result.intervals_verified || result.completed_sections !== result.expected_sections || !(result.completed_sections > 0)) {
    return nwiCloudHold_(f, folders, prop, state, 'Worker result does not match this source or has incomplete interval coverage.');
  }
  state.duration_seconds = result.duration_seconds;
  nwiSet_(prop, JSON.stringify(state));
  // Under 3 seconds, or no intelligible speech: nothing is written; the log sheet says so (Nov 15).
  if (nwiIsEmptyMemo_(result.text, result.duration_seconds)) return nwiCloudFinalize_(f, folders, state, prop, true);
  if (!result.text) return nwiCloudHold_(f, folders, prop, state, 'Worker result has no text.');
  // Nov 30, 2026: part 1 is always the start of a recording's entry. A later part that is ready first waits (its result stays in the
  // bucket) until part 1 is written; until then the first part to finish got the header, the tag and the labels.
  var part = nwiPartOf_(f.name), orphan = false;
  if (part && part.n > 1 && !nwiPartOneWritten_(part.base)) {
    if (!state.waitSince) {
      state.waitSince = Date.now(); nwiSet_(prop, JSON.stringify(state));
      nwiLog_(f.name, '', '', '', 'waiting for part 1 of this recording before writing part ' + part.n);
    }
    if (Date.now() - state.waitSince < NWI_PART_WAIT_MS) return 'pending';
    orphan = true; // part 1 never came: written on its own, to the transcript doc only
  }
  var notDone = nwiCloudFinishStep_(f, state, prop, function () { nwiWriteMemo_(f, result.text, docRef, null, result.duration_seconds, orphan); });
  if (notDone) return notDone;
  return nwiCloudFinalize_(f, folders, state, prop);
}
// Runs the writing step. When it fails after the transcript was saved (the Brain Dump or the sort queue), the file is not finished: the
// next run finishes the missing step. After 3 failed runs the file is finished anyway and the log says what is missing.
function nwiCloudFinishStep_(f, state, prop, step) {
  try { step(); return null; }
  catch (e) {
    state.finishTries = (state.finishTries || 0) + 1;
    if (state.finishTries < 3) {
      nwiSet_(prop, JSON.stringify(state));
      nwiLog_(f.name, '', '', '', 'not finished: ' + e.message + ' (try ' + state.finishTries + ' of 3; tried again next run)');
      return 'pending';
    }
    nwiLog_(f.name, '', '', '', 'finished without: ' + e.message + ' (3 tries)');
    return null;
  }
}

// Run once before changing Voice.gs. Only this pipeline's timer is paused.
function pauseVoiceInbox() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'runVoiceInbox') ScriptApp.deleteTrigger(trigger);
  });
  Logger.log('Voice timer paused. Existing recordings and transcripts are unchanged.');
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
