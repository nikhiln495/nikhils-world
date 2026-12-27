// Nikhil's World — automatic backup to Google Drive (Google Apps Script).
//
// Runs on a timer under Nikhil's own Google account and holds no keys or secrets: it signs in to Firestore
// and Drive as that account (ScriptApp.getOAuthToken()). Setup, in plain steps: docs/DRIVE-AUTO-BACKUP.md.
//
// Each run (runBackup):
//  1. Lists the appdata collection with a field mask (only updatedAt), so a run where nothing changed
//     downloads almost nothing and writes nothing.
//  2. Only when something changed: reads every doc over the Firestore REST API and builds the same
//     backup file as the app's "Sync to Drive" (format 3: one entry per key, each value exactly what the
//     app's window.storage.getAll returns — nwMergeDocs below).
//  3. Uploads it to the "Nikhil's World Backups" folder (the oldest one if there are several), named
//     nikhil-world-backup-<date>-<zone label>.json in the time zone of the device Nikhil last opened the
//     app on (the device-timezone doc; America/Anchorage if it doesn't exist).
//  4. Checks Drive has exactly that content (md5 and size), and only then moves older files with exactly
//     the same name to Drive's trash.
//  5. Rewrites nikhil-world-digest.txt: the last two weeks of entries as plain text, in one file that keeps
//     its ID, for other assistants to read ("The digest" below; runDigest() does it on demand).
//  6. Rewrites this fortnight's archive file in the "Digest archive" folder, so entries older than two weeks
//     stay readable as text (one file per two weeks, Monday to Sunday; once a fortnight is over, its file
//     is written one last time and then left alone). runDigestBackfill() writes the earlier fortnights.
// It never writes to Firestore, and never deletes or trashes anything in Drive except an older copy with
// exactly the same file name, after the new one is confirmed. Folders are never deleted. The only files
// whose content it replaces are the digest and the current (and just-ended) fortnight's archive file.

const PROJECT_ID = 'nikhils-world';            // the projectId in index.html's firebaseConfig
const INTERVAL_MINUTES = 15;                   // how often the timer runs (Apps Script allows 1, 5, 10, 15 or 30)
const FOLDER_NAME = "Nikhil's World Backups";
const DEFAULT_ZONE = 'America/Anchorage';      // when the device-timezone doc doesn't exist
const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/appdata';
const UTC_NAMED = /^nikhil-world-backup-\d{4}-\d{2}-\d{2}(-this-device)?\.json$/; // old backups: never touched

// ── Entry points ─────────────────────────────────────────────────

// One backup now. Safe to run any time; writes nothing if nothing changed since the last backup.
function runBackup() {
  const token = ScriptApp.getOAuthToken();
  const props = PropertiesService.getScriptProperties();
  const light = listDocs_(token, true);
  const signature = digestHex_(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(
    light.map(d => [d.id, d.updateTime || '', d.fields.updatedAt || '']).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))));
  if (props.getProperty('lastSignature') === signature) {
    console.log('No changes since the last backup (' + light.length + ' docs). Nothing written.');
    return { changed: false };
  }
  const docs = listDocs_(token, false);
  const merged = nwMergeDocs(docs);
  const zone = zoneOf_(docs);
  const now = new Date();
  const z = zoneInfo_(now, zone);
  const backup = { format: 3, timestamp: now.toISOString(), source: 'apps-script', zone: z.zone, label: z.label, offset: z.offset, count: merged.entries.length, entries: merged.entries };
  if (merged.conflictCopies.length) backup.conflictCopies = merged.conflictCopies;
  if (merged.unreadable.length) backup.unreadable = merged.unreadable;
  const content = JSON.stringify(backup, null, 2);
  const name = 'nikhil-world-backup-' + z.date + '-' + z.label + '.json';
  const result = uploadConfirmTrash_(token, name, content);
  props.setProperty('lastSignature', signature);
  // Only after the backup is confirmed; this never throws, so it can't stop or undo a backup.
  const digest = digestAfterBackup_(merged.entries, zone, now);
  console.log('Backed up ' + backup.count + ' keys to "' + FOLDER_NAME + '/' + name + '"' + (result.trashed.length ? '; moved ' + result.trashed.length + ' older copy(ies) with the same name to the trash.' : '.') + digest);
  return { changed: true, name: name, fileId: result.fileId, trashed: result.trashed, digest: digest.trim() };
}

// The time zone of the device Nikhil last opened the app on (the device-timezone doc), else Alaska.
function zoneOf_(docs) {
  const zoneDoc = docs.find(d => d.id === 'device-timezone');
  let zone = DEFAULT_ZONE;
  if (zoneDoc && typeof zoneDoc.fields.value === 'string') {
    try { const z = JSON.parse(zoneDoc.fields.value).zone; if (isZone_(z)) zone = z; } catch (_) {}
  }
  return zone;
}

// Rewrites the digest (nikhil-world-digest.txt) now from the live database, without making a backup.
// Safe to run any time.
function runDigest() {
  const token = ScriptApp.getOAuthToken();
  const docs = listDocs_(token, false);
  const entries = nwMergeDocs(docs).entries, zone = zoneOf_(docs), now = new Date();
  const id = writeDigest_(buildDigest_(entries, zone, now));
  const arch = writeArchives_(entries, zone, now);
  console.log('Digest written to "' + DIGEST_NAME + '" (file ' + id + '). Archive: ' + arch.join(', ') + '.');
  return id;
}

// Writes an archive file for every fortnight, from the first dated entry up to now, that has entries.
// Run it once by hand after installing; safe to run again (it rewrites the same files, never duplicates).
function runDigestBackfill() {
  const token = ScriptApp.getOAuthToken();
  const docs = listDocs_(token, false);
  const entries = nwMergeDocs(docs).entries, zone = zoneOf_(docs), now = new Date();
  const stats = {};
  buildDigest_(entries, zone, now, { stats: stats });
  const today = Utilities.formatDate(now, zone, 'yyyy-MM-dd');
  const written = [];
  if (stats.firstDay) {
    for (let p = periodOf_(stats.firstDay); p.start <= today; p = periodOf_(addDays_(p.start, DIGEST_PERIOD_DAYS))) {
      const st = {};
      const text = buildDigest_(entries, zone, now, { period: p, stats: st });
      if (!st.count && p.start !== periodOf_(today).start) continue;
      writeArchiveFile_(p, text);
      written.push(archiveName_(p));
    }
  }
  console.log('Archive files written in "' + FOLDER_NAME + '/' + DIGEST_ARCHIVE_FOLDER + '": ' + (written.length ? written.length + ' (' + written[0] + ' to ' + written[written.length - 1] + ')' : 'none (no dated entries found)') + '.');
  return written;
}

// Installs the timer once. Running it again never adds a second one.
function setupTrigger() {
  const mine = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'runBackup');
  if (mine.length) {
    mine.slice(1).forEach(t => ScriptApp.deleteTrigger(t)); // an extra copy from before, if any
    console.log('The timer was already set up. Triggers for runBackup: 1.');
    return 1;
  }
  ScriptApp.newTrigger('runBackup').timeBased().everyMinutes(INTERVAL_MINUTES).create();
  console.log('Timer set up: runBackup every ' + INTERVAL_MINUTES + ' minutes.');
  return 1;
}

// ── Firestore (read only) ────────────────────────────────────────

// Every doc in appdata: [{ id, fields (plain values), updateTime }]. light: only the updatedAt field.
function listDocs_(token, light) {
  const out = [];
  let pageToken = '';
  do {
    const url = FIRESTORE + '?pageSize=300' + (light ? '&mask.fieldPaths=updatedAt' : '') + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const r = UrlFetchApp.fetch(url, { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token, 'x-goog-user-project': PROJECT_ID } });
    const code = r.getResponseCode();
    if (code !== 200) throw new Error('Firestore said ' + code + ': ' + r.getContentText().slice(0, 500));
    const body = JSON.parse(r.getContentText() || '{}');
    (body.documents || []).forEach(d => {
      const fields = {};
      Object.keys(d.fields || {}).forEach(k => { fields[k] = plain_(d.fields[k]); });
      out.push({ id: decodeURIComponent(d.name.split('/').pop()), fields: fields, updateTime: d.updateTime || null });
    });
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return out;
}

// A Firestore REST value as a plain value (timestamps as ISO strings, like the app's backups).
function plain_(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return new Date(v.timestampValue).toISOString();
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain_);
  if ('mapValue' in v) { const o = {}; Object.keys(v.mapValue.fields || {}).forEach(k => { o[k] = plain_(v.mapValue.fields[k]); }); return o; }
  if ('referenceValue' in v) return v.referenceValue;
  if ('bytesValue' in v) return v.bytesValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  return null;
}

// ── The merge: must give exactly what the app's window.storage.getAll gives ──
// scripts/storage-test.js feeds the same docs to this function and to the app and checks every key.
// Rules (docs/DATA-FORMAT.md): split values are joined from their pieces; a key's sealed parts (and, for
// kaizen4:logs, the old Kaizen archives) are merged with its active doc; deleted markers in the active doc
// of a key in SEALED_LOG_KEYS hide items in its parts.

const SEALED_LOG_KEYS = ['kaizen4:logs'];
const LEGACY_PARTS = { 'kaizen4:logs': { ids: ['kaizen3_logs'], prefixes: ['kaizen3_logs_archive_', 'kaizen4_logs_archive_'] } };
const DATE_KEY = /^\d{4}[-_]\d{2}[-_]\d{2}/;

function nwSanitiseKey(key) { return key.replace(/[:/.#$[\]]/g, '_'); }
function nwIsInternalId(id) { return /__part_\d+$|__split_|__conflict_/.test(id); }
function nwIsLegacyPartId(id) { return id === 'kaizen3_logs' || /^kaizen[34]_logs_archive_/.test(id); }
function nwNotAKey(id, f) { return nwIsInternalId(id) || nwIsLegacyPartId(id) || !!(f && (f.sealed || f.splitOf || f.conflictOf)); }
function nwParse(s) { try { return JSON.parse(s); } catch (_) { return undefined; } }
function nwShapeOf(v) {
  if (Array.isArray(v)) return 'array';
  if (v && typeof v === 'object') {
    if (Array.isArray(v.entries)) return 'entries';
    const ks = Object.keys(v);
    if (ks.length && ks.every(k => DATE_KEY.test(k))) return 'dated';
  }
  return null;
}
function nwItemsOf(shape, v) { return shape === 'array' ? v : v.entries; }
function nwIdOf(it) { return it && typeof it === 'object' && (typeof it.id === 'string' || typeof it.id === 'number') ? String(it.id) : null; }
// cyrb53, identical to hashOf in index.html: names an item with no id in a deleted marker.
function nwHashOf(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// One doc's value, with split pieces joined. Throws if a piece is missing.
function nwAssemble(byId, id, f) {
  const sp = f && f.split;
  if (!sp) return f ? f.value : null;
  const ids = Array.isArray(sp.pieces) ? sp.pieces : [];
  if (!ids.length || ids.length !== sp.count) throw new Error(id + ' lists ' + ids.length + ' of ' + sp.count + ' pieces');
  return ids.map((pid, i) => {
    const d = byId[pid];
    if (!d || d.splitOf !== id || d.gen !== sp.gen || d.index !== i || typeof d.value !== 'string') throw new Error('piece ' + (i + 1) + ' of ' + ids.length + ' of ' + id + ' is missing');
    return d.value;
  }).join('');
}

function nwVisibleParts(parts, marks) {
  const dates = {}, ids = {}, pos = {};
  let any = false;
  (marks || []).forEach(m => {
    if (!m || typeof m !== 'object') return;
    if (typeof m.date === 'string') { dates[m.date] = true; any = true; }
    else if (m.id !== undefined && m.id !== null) { ids[String(m.id)] = true; any = true; }
    else if (typeof m.part === 'string' && typeof m.index === 'number') { pos[m.part + '#' + m.index] = String(m.hash); any = true; }
  });
  if (!any) return parts;
  return parts.map(p => {
    if (!p.parsed || typeof p.parsed !== 'object') return p;
    if (p.shape === 'dated' || p.shape === 'empty') {
      const o = {};
      Object.keys(p.parsed).forEach(k => { if (!dates[k]) o[k] = p.parsed[k]; });
      return Object.assign({}, p, { parsed: o });
    }
    if (p.shape === 'array' || p.shape === 'entries') {
      const items = nwItemsOf(p.shape, p.parsed).filter((it, i) => {
        const iid = nwIdOf(it);
        if (iid !== null && ids[iid]) return false;
        const want = pos[p.id + '#' + i];
        return !(want !== undefined && want === nwHashOf(JSON.stringify(it)));
      });
      return Object.assign({}, p, { parsed: p.shape === 'array' ? items : Object.assign({}, p.parsed, { entries: items }) });
    }
    return p;
  });
}

function nwMerge(shape, parts, active, order) {
  const ps = parts.filter(p => p.shape === shape);
  if (shape === 'dated') {
    const all = {};
    ps.forEach(p => Object.assign(all, p.parsed));
    if (active) Object.assign(all, active);
    const o = {};
    Object.keys(all).sort().forEach(k => { o[k] = all[k]; });
    return o;
  }
  const chron = [];
  const add = (items) => (order === 'newest-first' ? items.slice().reverse() : items).forEach(it => chron.push(it));
  ps.forEach(p => add(nwItemsOf(shape, p.parsed)));
  if (active) add(nwItemsOf(shape, active));
  const pos = {}, out = [];
  chron.forEach(it => {
    const iid = nwIdOf(it);
    const k = iid !== null ? 'id:' + iid : null;
    if (k && k in pos) { out[pos[k]] = it; return; }
    if (k) pos[k] = out.length;
    out.push(it);
  });
  if (order === 'newest-first') out.reverse();
  return shape === 'array' ? out : Object.assign({}, active || {}, { entries: out });
}

// A key's whole value (a string), as getAll returns it. null if it has none.
function nwValueOfKey(byId, ids, key) {
  const id = nwSanitiseKey(key);
  const f = byId[id] || null;
  const value = nwAssemble(byId, id, f);
  if (f && f.folding) return value;
  const listed = (f && Array.isArray(f.parts) ? f.parts : []).filter(p => p && typeof p.id === 'string')
    .slice().sort((a, b) => (Number(a.n) || 0) - (Number(b.n) || 0));
  const legacy = LEGACY_PARTS[key];
  if (!listed.length && !legacy) return value;
  const partIds = [];
  if (legacy) {
    const found = [];
    legacy.ids.forEach(lid => { if (byId[lid]) found.push(lid); });
    legacy.prefixes.forEach(pre => ids.filter(x => x.indexOf(pre) === 0 && !byId[x].splitOf && !nwIsInternalId(x)).sort().forEach(x => found.push(x)));
    found.sort().forEach(x => partIds.push(x));
  }
  listed.forEach(p => {
    if (!byId[p.id]) throw new Error('sealed part ' + p.id + ' is missing');
    partIds.push(p.id);
  });
  const parts = partIds.map(pid => {
    const pf = byId[pid];
    const parsed = nwParse(nwAssemble(byId, pid, pf));
    if (parsed === undefined) throw new Error('sealed part ' + pid + ' is not valid JSON');
    const empty = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && !Object.keys(parsed).length;
    return { id: pid, parsed: parsed, shape: nwShapeOf(parsed) || (empty ? 'empty' : null), order: pf.order || null };
  });
  if (!parts.length) return value;
  const active = value !== null && value !== undefined ? nwParse(value) : null;
  const firstShape = (parts.find(p => p.shape && p.shape !== 'empty') || {}).shape;
  const shape = (active != null && nwShapeOf(active)) || (f && f.shape) || firstShape;
  if (!shape || shape === 'empty') return value;
  const isEmptyObj = (v) => v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length;
  if (active === undefined || (active != null && nwShapeOf(active) !== shape && !(isEmptyObj(active) && shape === 'dated'))) return value;
  const order = (f && f.order) || (parts.find(p => p.shape === shape && p.order) || {}).order || 'oldest-first';
  const marks = SEALED_LOG_KEYS.indexOf(key) >= 0 && f && Array.isArray(f.deleted) ? f.deleted : [];
  return JSON.stringify(nwMerge(shape, nwVisibleParts(parts, marks), active, order));
}

function nwAsValue(s) {
  if (typeof s !== 'string') return { value: s === undefined ? null : s };
  try { return { value: JSON.parse(s) }; } catch (_) { return { value: s, text: true }; }
}

// docs: [{ id, fields }] with plain values. Returns { entries, conflictCopies, unreadable } exactly as the
// app's backup builds them.
function nwMergeDocs(docs) {
  const byId = {};
  docs.forEach(d => { if (d && typeof d.id === 'string') byId[d.id] = d.fields || {}; });
  const ids = Object.keys(byId).sort();
  const keys = {};
  ids.forEach(id => {
    const f = byId[id];
    if (nwNotAKey(id, f)) return;
    keys[typeof f.key === 'string' && nwSanitiseKey(f.key) === id ? f.key : id] = f;
  });
  if (ids.some(nwIsLegacyPartId) && !keys['kaizen4:logs']) keys['kaizen4:logs'] = {};
  const entries = [], unreadable = [];
  Object.keys(keys).sort().forEach(k => {
    const f = keys[k];
    try {
      const v = nwValueOfKey(byId, ids, k);
      if (v === null || v === undefined) return;
      entries.push(Object.assign({ key: k }, nwAsValue(v), { updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : null }));
    } catch (e) {
      const id = nwSanitiseKey(k);
      unreadable.push({ key: k, reason: String(e && e.message || e), docs: ids.filter(x => x === id || x.indexOf(id + '__') === 0).map(x => ({ id: x, fields: byId[x] })) });
    }
  });
  const conflictCopies = [];
  ids.filter(id => byId[id].conflictOf || /__conflict_/.test(id)).forEach(id => {
    const f = byId[id];
    const base = { id: id, key: f.key === undefined ? null : f.key, conflictOf: f.conflictOf === undefined ? null : f.conflictOf,
      deviceSavedAt: f.deviceSavedAt === undefined ? null : f.deviceSavedAt, cloudUpdatedAt: f.cloudUpdatedAt === undefined ? null : f.cloudUpdatedAt,
      savedAt: f.savedAt === undefined ? null : f.savedAt };
    if (f.split) conflictCopies.push(Object.assign(base, { docs: ids.filter(x => x === id || byId[x].splitOf === id).map(x => ({ id: x, fields: byId[x] })) }));
    else conflictCopies.push(Object.assign(base, nwAsValue(f.value)));
  });
  return { entries: entries, conflictCopies: conflictCopies, unreadable: unreadable };
}

// ── Time zones (the same list and rules as index.html) ───────────

const NW_ZONE_NAMES = {
  'America/Anchorage': ['AKST', 'AKDT'], 'America/Juneau': ['AKST', 'AKDT'], 'America/Sitka': ['AKST', 'AKDT'],
  'America/Nome': ['AKST', 'AKDT'], 'America/Yakutat': ['AKST', 'AKDT'], 'America/Adak': ['HST', 'HDT'], 'Pacific/Honolulu': ['HST', 'HST'],
  'America/Los_Angeles': ['PST', 'PDT'], 'America/Vancouver': ['PST', 'PDT'], 'America/Denver': ['MST', 'MDT'],
  'America/Edmonton': ['MST', 'MDT'], 'America/Boise': ['MST', 'MDT'], 'America/Phoenix': ['MST', 'MST'],
  'America/Chicago': ['CST', 'CDT'], 'America/Winnipeg': ['CST', 'CDT'], 'America/New_York': ['EST', 'EDT'],
  'America/Toronto': ['EST', 'EDT'], 'America/Detroit': ['EST', 'EDT'], 'America/Halifax': ['AST', 'ADT'],
  'Europe/London': ['GMT', 'BST'], 'Europe/Paris': ['CET', 'CEST'], 'Europe/Berlin': ['CET', 'CEST'],
  'Europe/Madrid': ['CET', 'CEST'], 'Europe/Rome': ['CET', 'CEST'], 'Europe/Amsterdam': ['CET', 'CEST'],
  'Europe/Zurich': ['CET', 'CEST'], 'Europe/Vienna': ['CET', 'CEST'], 'Europe/Brussels': ['CET', 'CEST'],
  'Europe/Stockholm': ['CET', 'CEST'], 'Europe/Oslo': ['CET', 'CEST'], 'Europe/Copenhagen': ['CET', 'CEST'],
  'Europe/Prague': ['CET', 'CEST'], 'Europe/Warsaw': ['CET', 'CEST'], 'Europe/Athens': ['EET', 'EEST'],
  'Europe/Helsinki': ['EET', 'EEST'], 'Europe/Bucharest': ['EET', 'EEST'], 'Europe/Kyiv': ['EET', 'EEST'],
  'Asia/Kolkata': ['IST', 'IST'], 'Asia/Calcutta': ['IST', 'IST'], 'Asia/Dubai': ['GST', 'GST'],
  'Asia/Singapore': ['SGT', 'SGT'], 'Asia/Hong_Kong': ['HKT', 'HKT'], 'Asia/Tokyo': ['JST', 'JST'], 'Asia/Seoul': ['KST', 'KST'],
  'Australia/Sydney': ['AEST', 'AEDT'], 'Australia/Melbourne': ['AEST', 'AEDT'], 'Australia/Brisbane': ['AEST', 'AEST'],
  'Australia/Adelaide': ['ACST', 'ACDT'], 'Australia/Perth': ['AWST', 'AWST'], 'Pacific/Auckland': ['NZST', 'NZDT'],
  'UTC': ['UTC', 'UTC'], 'Etc/UTC': ['UTC', 'UTC'],
};
function isZone_(z) { return typeof z === 'string' && /^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(z); }
// Minutes east of UTC from Utilities.formatDate's "Z" ("-0800", "+0530").
function offsetMin_(date, zone) {
  const z = Utilities.formatDate(date, zone, 'Z');
  const m = /^([+-])(\d\d)(\d\d)$/.exec(z);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}
function zoneInfo_(date, zone) {
  const offsetMin = offsetMin_(date, zone);
  const y = Number(Utilities.formatDate(date, 'UTC', 'yyyy'));
  const std = Math.min(offsetMin_(new Date(Date.UTC(y, 0, 1)), zone), offsetMin_(new Date(Date.UTC(y, 6, 1)), zone));
  const a = Math.abs(offsetMin);
  const offset = (offsetMin < 0 ? '-' : '+') + ('0' + Math.floor(a / 60)).slice(-2) + ':' + ('0' + (a % 60)).slice(-2);
  const named = NW_ZONE_NAMES[zone];
  const short = Utilities.formatDate(date, zone, 'z');
  const label = named ? named[offsetMin > std ? 1 : 0]
    : (/^[A-Z]{2,5}$/.test(short) && short !== 'GMT') ? short
    : offsetMin === 0 ? 'UTC' : 'UTC' + (offsetMin < 0 ? '-' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + ('0' + (a % 60)).slice(-2) : '');
  return { zone: zone, date: Utilities.formatDate(date, zone, 'yyyy-MM-dd'), label: label, offset: offset };
}

// ── Drive: upload, confirm, then trash older copies with exactly the same name ──

function digestHex_(alg, text) {
  return Utilities.computeDigest(alg, text, Utilities.Charset.UTF_8).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function backupFolder_() {
  const found = [];
  const it = DriveApp.getFoldersByName(FOLDER_NAME);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) found.push(f); }
  if (!found.length) return DriveApp.createFolder(FOLDER_NAME);
  found.sort((a, b) => a.getDateCreated().getTime() - b.getDateCreated().getTime());
  return found[0]; // the oldest; the others are left as they are
}

function uploadConfirmTrash_(token, name, content) {
  const folder = backupFolder_();
  const blob = Utilities.newBlob(content, 'application/json', name);
  const bytes = blob.getBytes().length;
  const file = folder.createFile(blob);
  const id = file.getId();
  // Confirm: Drive's own md5Checksum and size for the new file must match what was sent.
  const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?fields=id,name,size,md5Checksum',
    { method: 'get', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + token } });
  let meta = {};
  if (r.getResponseCode() === 200) meta = JSON.parse(r.getContentText() || '{}');
  const md5 = digestHex_(Utilities.DigestAlgorithm.MD5, content);
  const size = meta.size !== undefined ? Number(meta.size) : DriveApp.getFileById(id).getSize();
  const confirmed = (meta.name === undefined || meta.name === name) && size === bytes && (!meta.md5Checksum || meta.md5Checksum === md5);
  if (!confirmed) throw new Error('Drive\'s copy of ' + name + ' does not match what was sent (size ' + size + ' of ' + bytes + '). Older backups were left as they are.');
  const trashed = [];
  if (!UTC_NAMED.test(name)) {
    const same = folder.getFilesByName(name);
    while (same.hasNext()) {
      const f = same.next();
      if (f.getId() === id || f.getName() !== name || f.isTrashed()) continue;
      f.setTrashed(true);
      trashed.push(f.getId());
    }
  }
  return { fileId: id, trashed: trashed };
}

// ── The digest: recent entries as one small plain-text file, for other assistants ──
// The backup is a large JSON file with a new file ID on every run, so assistants that read Drive can't
// use it. After each confirmed backup, the script also rewrites nikhil-world-digest.txt: the last
// DIGEST_DAYS days of the app's logs, newest first, in plain text, in one file whose ID never changes
// (one link works for every assistant). A problem with the digest never stops or undoes a backup.
// Brain Dump captures are not repeated: the app already writes them to the Brain Dump docs.

const DIGEST_NAME = 'nikhil-world-digest.txt';
const DIGEST_DAYS = 14;               // how far back it goes
const DIGEST_TEXT_MAX = 1200;         // longest text kept from one field (the backup has the rest)
const DIGEST_ANSWER_MAX = 800;        // longest answer from the app's assistant
const DIGEST_MAX_CHARS = 300000;      // the whole file
const DIGEST_SKIP_KEY = /^(gdrive_token|firebase|__)|token/i; // the keys the app's own backups leave out
const DIGEST_ARCHIVE_FOLDER = 'Digest archive'; // inside the backups folder
const DIGEST_PERIOD_DAYS = 14;                  // one archive file per fortnight
const DIGEST_PERIOD_ANCHOR = '2026-01-05';      // a Monday: fortnights run Monday to the Sunday after next

// After a backup: writes the digest and the archive, and returns the end of the run's log line. Never throws.
function digestAfterBackup_(entries, zone, now) {
  const msg = (e) => (e && e.message ? e.message : String(e));
  let out;
  try { writeDigest_(buildDigest_(entries, zone, now)); out = ' Digest updated.'; }
  catch (e) { out = ' Digest not updated (the backup is fine): ' + msg(e); }
  try { writeArchives_(entries, zone, now); }
  catch (e) { out += ' Archive not updated (the backup is fine): ' + msg(e); }
  return out;
}

// ── Fortnight archive ──
// 'yyyy-MM-dd' plus n days (calendar dates, no time zone involved).
function addDays_(day, n) {
  const d = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86400000);
  return d.toISOString().slice(0, 10);
}
// The fortnight a 'yyyy-MM-dd' day falls in: { start, end } (end is the last day, inclusive).
function periodOf_(day) {
  const ms = (x) => Date.UTC(+x.slice(0, 4), +x.slice(5, 7) - 1, +x.slice(8, 10));
  const n = Math.floor((ms(day) - ms(DIGEST_PERIOD_ANCHOR)) / 86400000 / DIGEST_PERIOD_DAYS);
  const start = addDays_(DIGEST_PERIOD_ANCHOR, n * DIGEST_PERIOD_DAYS);
  return { start: start, end: addDays_(start, DIGEST_PERIOD_DAYS - 1) };
}
function archiveName_(p) { return 'nikhil-world-digest-' + p.start + '-to-' + p.end + '.txt'; }

function archiveFolder_() {
  const parent = backupFolder_();
  const it = parent.getFoldersByName(DIGEST_ARCHIVE_FOLDER);
  while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) return f; }
  return parent.createFolder(DIGEST_ARCHIVE_FOLDER);
}

// Puts the text in that fortnight's one file: its saved ID; else a file with its name in the archive
// folder; else a new one there. Only ever changes that one file's content.
function writeArchiveFile_(p, text) {
  const props = PropertiesService.getScriptProperties();
  const name = archiveName_(p), propKey = 'digestArchive:' + p.start;
  const savedId = props.getProperty(propKey);
  let file = null;
  if (savedId) { try { const f = DriveApp.getFileById(savedId); if (f && !f.isTrashed()) file = f; } catch (_) { file = null; } }
  const folder = file ? null : archiveFolder_();
  if (!file) { const it = folder.getFilesByName(name); while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) { file = f; break; } } }
  if (file) file.setContent(text);
  else file = folder.createFile(Utilities.newBlob(text, 'text/plain', name));
  if (file.getId() !== savedId) props.setProperty(propKey, file.getId());
  return file.getId();
}

// This fortnight's file, and the one before it a last time (so its final days are in it) if that hasn't
// been done yet. Earlier fortnights are never touched again. Returns the names written.
function writeArchives_(entries, zone, now) {
  const props = PropertiesService.getScriptProperties();
  const cur = periodOf_(Utilities.formatDate(now, zone, 'yyyy-MM-dd'));
  const prev = periodOf_(addDays_(cur.start, -1));
  const written = [];
  if (props.getProperty('digestArchiveClosed') !== prev.start) {
    const st = {};
    const text = buildDigest_(entries, zone, now, { period: prev, stats: st });
    if (st.count || props.getProperty('digestArchive:' + prev.start)) { writeArchiveFile_(prev, text); written.push(archiveName_(prev)); }
    props.setProperty('digestArchiveClosed', prev.start);
  }
  writeArchiveFile_(cur, buildDigest_(entries, zone, now, { period: cur }));
  written.push(archiveName_(cur));
  return written;
}

// Puts the text in the one digest file: the saved file ID; else a file with that name anywhere in
// Drive (one made by hand or by an assistant is taken over); else a new file in the backups folder.
// It only ever changes that one file's content. It never trashes or deletes anything.
function writeDigest_(text) {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('digestFileId');
  let file = null;
  if (savedId) { try { const f = DriveApp.getFileById(savedId); if (f && !f.isTrashed()) file = f; } catch (_) { file = null; } }
  if (!file) {
    const it = DriveApp.getFilesByName(DIGEST_NAME);
    while (it.hasNext()) { const f = it.next(); if (!f.isTrashed()) { file = f; break; } }
  }
  if (file) file.setContent(text);
  else file = backupFolder_().createFile(Utilities.newBlob(text, 'text/plain', DIGEST_NAME));
  if (file.getId() !== savedId) props.setProperty('digestFileId', file.getId());
  return file.getId();
}

// The digest's text. entries: nwMergeDocs(...).entries. Uses nothing but Utilities.formatDate.
// Every section says whose words it holds: keeping who said what apart matters.
// opts.period { start, end } ('yyyy-MM-dd', in the zone): an archive file with only that fortnight's dated
// entries, oldest first. opts.stats, if given, gets count (dated entries included) and firstDay (earliest of all).
function buildDigest_(entries, zone, now, opts) {
  const period = opts && opts.period, stats = (opts && opts.stats) || {};
  stats.count = 0;
  const byKey = {};
  entries.forEach(e => { if (e && typeof e.key === 'string' && !DIGEST_SKIP_KEY.test(e.key)) byKey[e.key] = e; });
  const cutoff = now.getTime() - DIGEST_DAYS * 86400000;
  const inWindow = (s) => (period ? s.day >= period.start && s.day <= period.end : s.ms >= cutoff);
  const dayOf = (d) => Utilities.formatDate(d, zone, 'EEE MMM d');
  const when = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? String(iso || '') : dayOf(d) + ', ' + Utilities.formatDate(d, zone, 'h:mm a'); };
  const clip = (v, max) => {
    let s = v == null ? '' : (typeof v === 'string' ? v : JSON.stringify(v));
    s = s.replace(/\r\n?/g, '\n').replace(/\u000b/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const m = max || DIGEST_TEXT_MAX;
    return s.length <= m ? s : s.slice(0, m).replace(/\s+$/, '') + ' … [' + (s.length - m) + ' more characters in the backup]';
  };
  const ind = (s) => String(s).split('\n').join('\n    ');
  const sub = (label, v, max) => { const s = clip(v, max); return s ? '\n    ' + (label ? label + ': ' : '') + ind(s) : ''; };
  const names = (w) => (Array.isArray(w) ? w.filter(Boolean).join(', ') : (w ? String(w) : ''));
  const itemsOf = (v) => (Array.isArray(v) ? v : (v && Array.isArray(v.entries) ? v.entries : []));
  const keyDate = (k) => { const m = /:(\d{4})_(\d{2})_(\d{2})$/.exec(k); return m ? m[1] + '-' + m[2] + '-' + m[3] : null; };
  // When an item happened: its "at", else its "date", else the key's date (with the item's local "time").
  const stamp = (it, k) => {
    const t = it.at || it.date;
    let ms = t ? new Date(t).getTime() : NaN;
    if (!isNaN(ms)) return { ms: ms, label: when(t), day: Utilities.formatDate(new Date(ms), zone, 'yyyy-MM-dd') };
    const kd = keyDate(k);
    if (!kd) return null;
    ms = new Date(kd + 'T12:00:00Z').getTime();
    return { ms: ms, label: dayOf(new Date(ms)) + (it.time ? ', ' + it.time : ''), day: kd };
  };
  const order = (a, b) => (period ? a.ms - b.ms : b.ms - a.ms); // archive: oldest first; digest: newest first
  // Items from every key starting with prefix, in the window, newest first. list(value) gives the items.
  const recent = (prefix, list) => {
    const found = [];
    Object.keys(byKey).forEach(k => {
      if (k.indexOf(prefix) !== 0) return;
      (list || itemsOf)(byKey[k].value).forEach(it => {
        if (!it || typeof it !== 'object' || it.deleted) return;
        const s = stamp(it, k);
        if (!s) return;
        if (!stats.firstDay || s.day < stats.firstDay) stats.firstDay = s.day;
        if (inWindow(s)) found.push({ ms: s.ms, label: s.label, it: it, key: k });
      });
    });
    return found.sort(order);
  };
  const out = [];
  const section = (title, lines) => { if (lines.length) out.push('', '== ' + title + ' ==', ...lines); };
  const counted = (list) => { stats.count += list.length; return list; };
  const by = (it) => (it.addedBy ? ' (added by ' + names(it.addedBy) + ')' : '');
  // A step's name: its text up to the first stop, kept short (the full instructions are in the app).
  const stepName = (n) => { const s = String(n.text || '').split(/[.:!?]/)[0].trim(); return s ? (s.length > 48 ? s.slice(0, 47) + '…' : s) : 'Step ' + n.step; };

  const dayName = (d) => dayOf(new Date(d + 'T12:00:00Z')) + ', ' + d.slice(0, 4);
  if (period) out.push("NIKHIL'S WORLD: ENTRIES FROM " + dayName(period.start).toUpperCase() + ' TO ' + dayName(period.end).toUpperCase(),
    'An archive file: one per fortnight, in the "' + DIGEST_ARCHIVE_FOLDER + '" folder inside "' + FOLDER_NAME + '". Written ' + when(now.toISOString()) + ' (' + zone + ') by the "Nikhil\'s World backup" Apps Script; once the fortnight is over it is written one last time and then left as it is.',
    'Only entries dated in these two weeks, oldest first. Long texts are cut. Everything is in full in the nikhil-world-backup-*.json files in the "' + FOLDER_NAME + '" Drive folder, and read-only at ' + FIRESTORE,
    'Brain Dump captures are not repeated here: the app writes them to the "Brain Dump <Mon YYYY>" doc, and long pastes in full to "Brain Dump Pastes <Mon YYYY>".',
    "Who wrote what: each section says whose words it holds. Answers from the app's assistant are labeled.");
  else out.push("NIKHIL'S WORLD: RECENT ENTRIES",
    'Written ' + when(now.toISOString()) + ' (' + zone + ') by the "Nikhil\'s World backup" Apps Script. It is rewritten whenever something in the app changes; the script checks every ' + INTERVAL_MINUTES + ' minutes.',
    'Covers the last ' + DIGEST_DAYS + ' days, newest first. Older entries: one file per fortnight in the "' + DIGEST_ARCHIVE_FOLDER + '" folder inside "' + FOLDER_NAME + '". Long texts are cut. Everything is in full in the newest nikhil-world-backup-*.json in the "' + FOLDER_NAME + '" Drive folder, and read-only at ' + FIRESTORE,
    'Brain Dump captures are not repeated here: the app writes them to the "Brain Dump <Mon YYYY>" doc, and long pastes in full to "Brain Dump Pastes <Mon YYYY>".',
    "Who wrote what: each section says whose words it holds. Answers from the app's assistant are labeled.");

  const fb = byKey['feedback:app'];
  if (!period) section("OPEN APP FEEDBACK (Nikhil's requests for the app, oldest first)", itemsOf(fb && fb.value)
    .filter(x => x && x.status !== 'done' && x.status !== 'fixed')
    .map(x => '- ' + when(x.at) + (x.screen ? ' · ' + x.screen : '') + (x.status && x.status !== 'new' ? ' · ' + x.status : '') + ': ' + ind(clip(x.text))));

  section("PRACTICE LOG (Nikhil's entries; step names come from the app)", counted(recent('practice:log:')).map(r => {
    const it = r.it, head = [r.label, it.practiceId || 'practice'];
    if (it.level != null) head.push('level ' + it.level);
    if (/prediction/i.test(it.practiceId || '')) {
      if (it.likelihood != null && !(it.est || {}).likelihood) head.push('how sure ' + it.likelihood + '/10');
      if (it.severity != null && !(it.est || {}).severity) head.push('how bad if it happens ' + it.severity + '/10');
    }
    if (it.before != null && it.after != null) head.push('before ' + it.before + ' → after ' + it.after);
    else if (it.before != null) head.push('before ' + it.before);
    else if (it.after != null) head.push('after ' + it.after);
    if (it.wake && it.wake.minutesBetween != null) head.push(Math.round(it.wake.minutesBetween) + ' min from start to up');
    if (it.minutesEyesToUp != null) head.push(it.minutesEyesToUp + ' min from eyes open to up');
    let s = '- ' + head.join(' · ') + by(it);
    s += sub('Situation', it.situation) + sub('Prediction', it.prediction) + sub('Outcome', it.outcome) + sub('Result', it.result);
    if (Array.isArray(it.tags) && it.tags.length) s += sub('Tags', it.tags.join(', '));
    (Array.isArray(it.stepNotes) ? it.stepNotes : []).forEach(n => { if (n && n.note && n.note !== it.prediction) s += sub(stepName(n), n.note); });
    return s + sub('Note', it.note) + sub('Note', it.myNote);
  }));

  section("JOYS (Nikhil's words)", counted(recent('practice:joy:')).map(r =>
    '- ' + r.label + (names(r.it.who) ? ' · with ' + names(r.it.who) : '') + ': ' + ind(clip(r.it.what))));
  section("WENT WRONG (Nikhil's words)", counted(recent('practice:wrong:')).map(r =>
    '- ' + r.label + (names(r.it.who) ? ' · with ' + names(r.it.who) : '') + ': ' + ind(clip(r.it.what)) + sub('What he did', r.it.did) + sub('Part', r.it.part)));
  section("TODAY'S THREE: CHECK-INS (Nikhil's words)", counted(recent('practice:three:')).map(r =>
    '- ' + r.label + ' · ' + (r.it.kind || 'entry') + (r.it.slot ? ' · ' + clip(r.it.slot, 80) : '') + ': ' + ind(clip(r.it.text))));
  section("WHAT NOW (Nikhil's words, then the app's assistant)", counted(recent('practice:ramp:')).map(r =>
    '- ' + r.label + ' · ' + (r.it.kind || 'what-now') + ': ' + ind(clip(r.it.words)) + sub("Assistant's answer", r.it.result, DIGEST_ANSWER_MAX)));
  section("ASKED IN THE APP (Nikhil's words, then the app's assistant)", counted(recent('practice:asks:')).map(r =>
    '- ' + r.label + ' · ' + (r.it.kind || 'ask') + ': ' + ind(clip(r.it.words)) + sub('His try', r.it.myTry) + sub("Assistant's answer", r.it.text || r.it.tools, DIGEST_ANSWER_MAX)));
  section("NOTES (Nikhil's words)", counted(recent('notes:', v => (v && Array.isArray(v.notes) ? v.notes : []))).map(r =>
    '- ' + r.label + (r.it.tab ? ' · ' + r.it.tab : '') + ': ' + ind(clip(r.it.text)) + sub('About', r.it.ref && r.it.ref.what)));

  const hw = byKey['practice:homework'] && byKey['practice:homework'].value;
  if (!period) section('HOMEWORK STILL OPEN (from his sessions; kept for him by an assistant, not his own words)', (hw && Array.isArray(hw.items) ? hw.items : [])
    .filter(x => x && !x.deletedAt && !(Date.parse(x.dismissedUntil) > now.getTime()) && !/^(done|replaced)/i.test(String(x.status || '').trim()))
    .map(x => '- ' + clip(x.title, 300) + (x.due ? ' · due: ' + clip(x.due, 160) : '') + (x.status ? ' · status: ' + clip(x.status, 200) : '')));
  const sq = byKey['practice:shobha-queue'] && byKey['practice:shobha-queue'].value;
  const sqOpen = (sq && Array.isArray(sq.items) ? sq.items : []).filter(x => x && x.status === 'open');
  if (!period) section('TO RAISE WITH DR. SHOBHA: ' + sqOpen.length + ' OPEN, NEWEST 12 (each says who added it)', sqOpen.slice()
    .sort((a, b) => String(b.since || b.added || '').localeCompare(String(a.since || a.added || ''))).slice(0, 12)
    .map(x => '- ' + (x.since ? x.since + ': ' : '') + ind(clip(x.item, 400)) + sub('Added by', x.by)));

  // Anything else with dated items in the window (new kinds of logs show up here without a change).
  const handled = /^(feedback:app$|practice:(log|joy|wrong|three|ramp|asks):|notes:|dump:captures:|practice:(homework|shobha-queue|drafts)$|drafts:)/;
  const other = [];
  Object.keys(byKey).forEach(k => {
    if (handled.test(k)) return;
    recent(k).filter(r => r.key === k).forEach(r => {
      const o = {};
      Object.keys(r.it).forEach(f => { if (!/^(id|u|at|date|time|device|dev|voice|bd|usage|sources|edits|trail)$/.test(f)) o[f] = r.it[f]; });
      other.push({ ms: r.ms, line: '- ' + r.label + ' · ' + k + ': ' + ind(clip(o, 400)) });
    });
  });
  stats.count += other.length;
  section(period ? 'OTHER ITEMS (raw, cut short)' : 'OTHER RECENT ITEMS (raw, cut short)', other.sort(order).slice(0, period ? 400 : 40).map(x => x.line));

  const fam = {};
  Object.keys(byKey).forEach(k => {
    const f = k.replace(/:\d{4}_\d{2}(_\d{2})?$/, ':<date>');
    const g = fam[f] || (fam[f] = { n: 0, newest: '' });
    g.n++;
    const u = byKey[k].updatedAt ? String(byKey[k].updatedAt) : '';
    if (u > g.newest) g.newest = u;
  });
  if (!period) section('EVERYTHING IN THE APP (key · how many · last changed)', Object.keys(fam).sort().map(f =>
    '- ' + f + (fam[f].n > 1 ? ' · ' + fam[f].n + ' keys' : '') + (fam[f].newest ? ' · ' + when(fam[f].newest) : '')));

  let text = out.join('\n') + '\n';
  if (text.length > DIGEST_MAX_CHARS) text = text.slice(0, DIGEST_MAX_CHARS) + '\n… [cut at ' + DIGEST_MAX_CHARS + ' characters; everything is in the backup]\n';
  return text;
}
