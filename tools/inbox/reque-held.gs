function requeueTranscribeHolds() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { Logger.log('Voice run in progress; try again in a minute.'); return; }
  try {
    var since = Date.parse('2026-11-24T00:50:00Z');
    var props = PropertiesService.getScriptProperties(), all = props.getProperties();
    var bucket = nwiProp_('WORKER_BUCKET'), count = 0;
    Object.keys(all).forEach(function (prop) {
      if (prop.indexOf('NWI_CLOUD_') !== 0) return;
      var state; try { state = JSON.parse(all[prop]); } catch (e) { return; }
      if (state.phase !== 'held' || !/Section \d+ failed/.test(state.reason || '') || !(state.submittedAt >= since)) return;
      var file = DriveApp.getFileById(prop.slice('NWI_CLOUD_'.length));
      if (!/^NW Inbox processed: problem/.test(file.getDescription() || '')) { Logger.log('Skipped: ' + state.name); return; }
      var list = nwiCloudFetch_('https://storage.googleapis.com/storage/v1/b/' + encodeURIComponent(bucket) + '/o?prefix=' + encodeURIComponent('jobs/' + state.key + '/'));
      (list.items || []).forEach(function (o) { nwiCloudFetch_(nwiCloudObjectUrl_(o.name, false), { method: 'delete' }); });
      file.setDescription('');
      props.deleteProperty(prop);
      count++;
      Logger.log('Re-queued: ' + state.name);
    });
    Logger.log(count + ' memo(s) re-queued. The 5-minute timer picks them up two at a time.');
  } finally { lock.releaseLock(); }
}