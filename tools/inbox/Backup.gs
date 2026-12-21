// Backup.gs (Dec 21, 2026): a private copy of this project's settings and timers, made before an update.
// backupInboxSettings() writes every Script Property and every trigger of this project to one JSON file in the private Drive folder
// "NW Inbox backups" (made in the root of My Drive if it is missing), then reads the file back. It changes nothing else.
// To undo an update, put the saved values back by hand (Project settings → Script properties) and paste back the saved code.
function backupInboxSettings() {
  var props = PropertiesService.getScriptProperties().getProperties();
  var triggers = ScriptApp.getProjectTriggers().map(function (t) {
    return { handler: t.getHandlerFunction(), event: String(t.getEventType()), source: String(t.getTriggerSource()), id: t.getUniqueId() };
  });
  var json = JSON.stringify({ at: new Date().toISOString(), scriptId: ScriptApp.getScriptId(), properties: props, triggers: triggers });
  var folder = null, found = DriveApp.getFoldersByName('NW Inbox backups');
  while (found.hasNext() && !folder) { var f = found.next(); if (!f.isTrashed()) folder = f; }
  if (!folder) folder = DriveApp.createFolder('NW Inbox backups');
  var name = 'NW Inbox settings ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HHmmss') + '.json';
  var file = folder.createFile(name, json, 'application/json');
  if (file.getBlob().getDataAsString() !== json) throw new Error('The backup file did not read back the same. Nothing else was changed.');
  var msg = 'Backed up ' + Object.keys(props).length + ' settings and ' + triggers.length + ' timers to "' + name + '" (' + json.length + ' characters).';
  Logger.log(msg);
  return msg;
}
