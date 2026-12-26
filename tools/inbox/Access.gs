// Access.gs (Dec 26, 2026), by hand only: which of the permissions in appsscript.json Google has given this project, and asking for the ones that are missing.
// Google's permission page has a box for each of them. One that was left empty stops nothing until it is needed: on Dec 26, 2026 the calendar could be read, and the first
// entry came back with "insufficient authentication scopes".
var NWX_SCOPES = ['cloud-platform', 'devstorage.read_write', 'documents', 'gmail.readonly', 'gmail.compose', 'calendar.events.owned', 'drive', 'script.external_request', 'script.scriptapp', 'spreadsheets', 'userinfo.email'];
function nwxMissing_() {
  var got = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL).getAuthorizedScopes(); if (!got || !got.length) return []; // Google does not say
  var have = got.map(function (s) { return String(s).replace(/^https:\/\/www\.googleapis\.com\/auth\//, ''); });
  return NWX_SCOPES.filter(function (s) { return have.indexOf(s) < 0; });
}
// Says what is missing. Asks for nothing and changes nothing.
function accessShow() {
  var gone = nwxMissing_(), said = gone.length ? 'missing: ' + gone.join(', ') : 'all ' + NWX_SCOPES.length + ' permissions are there';
  console.log(said); return said;
}
// Opens Google's permission page when something is missing (tick every box there, then run this again). Then it tries the calendar: an entry of one minute, private, without
// an alert, that is taken out again at once.
function accessNow() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var id = 'ng' + nwcHash_('trial|' + Date.now(), 32), at = Date.now() - 3600000, t = function (ms) { return { dateTime: new Date(at + ms).toISOString() }; };
  nwcFetch_(NWG_EVENTS + '?sendUpdates=none', { method: 'post', contentType: 'application/json', payload: JSON.stringify({ id: id, summary: 'A trial of the consolidator, taken out at once', start: t(0), end: t(60000), visibility: 'private', transparency: 'transparent', reminders: { useDefault: false, overrides: [] } }) });
  nwcFetch_(NWG_EVENTS + '/' + id + '?sendUpdates=none', { method: 'delete' });
  var said = accessShow() + '; the calendar takes entries'; console.log(said); return said;
}
