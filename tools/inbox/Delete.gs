// Delete.gs (Dec 2, 2026; his Nov 30 feedback: "need to be able to delete a prediction...or anything with a button manually (just like
// editing) and automated if i instruct anything that has access to Firebase").
//
// The same delete as the app's Delete button (docs/DATA-FORMAT.md, "Deleting an entry"): the entry stays in its doc with every word,
// marked deleted: true with deletedAt, deletedBy and a newer u, so every reader leaves it out, every device's copy agrees (merged by
// id, newer u wins), and restoreNwEntry (or Restore in the app) brings it back. Nothing is removed. Run from the editor, for example:
//   deleteNwEntry('practice:log:2026_11_28', 'e_mwabc123')
// Keys: practice:log|asks|ramp:<day>, practice:joy|three|wrong:<month>, dump:captures:<month> (entries) and notes:<day> (notes).
// Feedback is never deleted (append-only). Only plain docs are written (nwiFsUpdate_); a doc with parts or pieces is done in the app.

var NWI_DEL_ENTRIES = /^(practice:(asks|log|ramp):\d{4}_\d\d_\d\d|practice:(joy|three|wrong):\d{4}_\d\d|dump:captures:\d{4}_\d\d)$/;
var NWI_DEL_NOTES = /^notes:\d{4}_\d\d_\d\d$/;

function deleteNwEntry(key, id, by) { return nwiDelSet_(key, id, true, by); }
function restoreNwEntry(key, id, by) { return nwiDelSet_(key, id, false, by); }

function nwiDelSet_(key, id, del, by) {
  key = String(key || ''); id = String(id || '');
  if (key === 'feedback:app') return 'feedback is never deleted (it is append-only); nothing written';
  var field = NWI_DEL_ENTRIES.test(key) ? 'entries' : NWI_DEL_NOTES.test(key) ? 'notes' : null;
  if (!field) return key + ' is not a key this deletes from; nothing written';
  var found = false;
  var n = nwiFsUpdate_(key, null, function (v) {
    var hit = ((v && v[field]) || []).filter(function (x) { return x && String(x.id) === id; })[0];
    if (!hit) return 0;
    found = true;
    if (del ? hit.deleted === true : !hit.deleted) return 0;
    var at = new Date().toISOString();
    if (del) { hit.deleted = true; hit.deletedAt = at; hit.deletedBy = by || NWI_BDS_DEV; }
    else { delete hit.deleted; hit.restoredAt = at; }
    hit.u = Date.now();
    return 1;
  });
  var said = !found ? 'no entry ' + id + ' in ' + key + '; nothing written'
    : !n ? id + ' in ' + key + ' was already ' + (del ? 'deleted' : 'there') + '; nothing written'
    : (del ? 'deleted ' : 'restored ') + id + ' in ' + key + (del ? ' (kept, marked deleted; restoreNwEntry brings it back)' : '');
  nwiLog_('delete', '', '', '', said);
  return said;
}
