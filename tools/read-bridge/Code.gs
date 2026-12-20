const NW_URL =
  'https://firestore.googleapis.com/v1/projects/' +
  'nikhils-world/databases/(default)/documents/appdata';

function nwPrivate(item) {
  if (
    item.getSharingAccess() !== DriveApp.Access.PRIVATE ||
    item.getEditors().length ||
    item.getViewers().length
  ) {
    throw new Error('Mirror location is not private.');
  }
}

function syncNW() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;

  try {
    const started = Date.now();
    const props = PropertiesService.getScriptProperties();

    let folderId = props.getProperty('NW_TEXT_FOLDER_ID');

    if (!folderId) throw new Error('Missing NW_TEXT_FOLDER_ID');

    const folder = DriveApp.getFolderById(folderId);
    nwPrivate(folder);

    const token = ScriptApp.getOAuthToken();
    const existing = nwInventory_(folderId, token);
    const expected = new Map();
    const snapshot = new Date(started - 3000).toISOString();

    const records = Object.create(null);
    let buffer = '';
    let pendingKeys = new Set();
    let count = 0;
    let chunks = 0;
    let created = 0;
    let reused = 0;

    function flush() {
      if (!buffer) return;

      const digest = Utilities.computeDigest(
        Utilities.DigestAlgorithm.SHA_256,
        buffer,
        Utilities.Charset.UTF_8
      );

      const hash = Utilities.base64EncodeWebSafe(digest)
        .replace(/=+$/, '');

      const name = 'NW Chunk ' + hash + '.txt';

      let id = existing.get(name);
      if (id) {
        reused++;
      } else {
        id = folder.createFile(name, buffer, MimeType.PLAIN_TEXT).getId();
        existing.set(name, id);
        created++;
      }
      expected.set(name, id);

      for (const key of pendingKeys) {
        records[key].chunks.push(id);
      }

      chunks++;
      buffer = '';
      pendingKeys = new Set();
    }

    let page = '';

    do {
      const url = NW_URL + '?pageSize=50&readTime=' + encodeURIComponent(snapshot) +
        (page ? '&pageToken=' +
          encodeURIComponent(page) : '');

      const response = UrlFetchApp.fetch(url, {
        method: 'get',
        headers: {
          Authorization: 'Bearer ' + token
        },
        muteHttpExceptions: true
      });

      if (response.getResponseCode() !== 200) {
        throw new Error(
          'Firestore HTTP ' + response.getResponseCode()
        );
      }

      const data = JSON.parse(response.getContentText());

      for (const item of data.documents || []) {
        const key = item.name.split('/').pop();
        if (!key || !item.updateTime || records[key]) throw new Error('Missing or duplicate record');
        const chars = Array.from(JSON.stringify(item, nwSorted_));
        const partCount = Math.ceil(chars.length / 16000);

        records[key] = {
          sourceUpdatedAt: item.updateTime,
          partCount: partCount,
          chunks: []
        };

        for (let i = 0; i < partCount; i++) {
          const line = JSON.stringify({
            key: key,
            part: i + 1,
            total: partCount,
            data: chars.slice(
              i * 16000, (i + 1) * 16000
            ).join('')
          }) + '\n';

          if (buffer.length + line.length > 48000) {
            flush();
          }

          buffer += line;
          pendingKeys.add(key);
        }

        // Keep unrelated entries independent so a change cannot shift later chunks.
        flush();
        count++;
      }

      page = data.nextPageToken || '';

    } while (page);

    flush();

    if (!count || Object.keys(records).length !== count || expected.size !== chunks) throw new Error('Incomplete mirror');
    const checked = created ? nwInventory_(folderId, token) : existing;
    for (const [name, id] of expected) {
      if (checked.get(name) !== id) throw new Error('Chunk verification failed. Previous index retained.');
    }
    nwPrivate(folder);
    const index = JSON.stringify({
      snapshotTime: snapshot,
      version: 2,
      source: NW_URL,
      lastSuccessfulSync: new Date().toISOString(),
      recordCount: count,
      chunkCount: chunks,
      records: records
    });

    const indexId = checked.get('NW Live Mirror INDEX.txt');
    if (!indexId || indexId !== existing.get('NW Live Mirror INDEX.txt')) throw new Error('Missing or changed mirror index');
    const indexFile = DriveApp.getFileById(indexId);
    nwPrivate(indexFile);
    indexFile.setContent(index);

    console.log('Records: ' + count);
    console.log('Chunks: ' + chunks);
    console.log('New files: ' + created);
    console.log('Reused files: ' + reused);
    console.log('Elapsed seconds: ' +
      Math.round((Date.now() - started) / 1000));
    console.log('Folder: ' + folder.getUrl());
    console.log('Index: ' + indexFile.getUrl());

  } finally {
    lock.releaseLock();
  }
}

function installNWSync() {
  if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'syncNW')) {
    console.log('A sync trigger already exists.');
    return;
  }

  ScriptApp.newTrigger('syncNW')
    .timeBased()
    .everyHours(1)
    .create();

  console.log('Automatic hourly sync installed.');
}

// Only map private, content-verified text chunks. Keep prior files intact.
function nwInventory_(folderId, token) {
  if (!/^[A-Za-z0-9_-]+$/.test(folderId)) throw new Error('Invalid mirror folder');
  const found = new Map();
  let page = '';
  do {
    const q = "'" + folderId + "' in parents and trashed = false";
    const fields = 'nextPageToken,incompleteSearch,files(id,name,shared,ownedByMe,sha256Checksum,mimeType)';
    const url = 'https://www.googleapis.com/drive/v3/files?pageSize=1000&q=' + encodeURIComponent(q) +
      '&fields=' + encodeURIComponent(fields) + (page ? '&pageToken=' + encodeURIComponent(page) : '');
    const response = UrlFetchApp.fetch(url, {method: 'get', headers: {Authorization: 'Bearer ' + token}, muteHttpExceptions: true});
    if (response.getResponseCode() !== 200) throw new Error('Drive listing HTTP ' + response.getResponseCode());
    const body = JSON.parse(response.getContentText());
    if (body.incompleteSearch || !Array.isArray(body.files)) throw new Error('Incomplete mirror listing');
    for (const f of body.files) {
      const index = f.name === 'NW Live Mirror INDEX.txt';
      if (!index && !/^NW Chunk [A-Za-z0-9_-]{43}\.txt$/.test(f.name)) continue;
      if (f.ownedByMe !== true || f.shared !== false || f.mimeType !== 'text/plain') throw new Error('Unexpected mirror ownership, sharing, or type');
      if (index && found.has(f.name)) throw new Error('Duplicate mirror index');
      if (!index) {
        if (!/^[0-9a-f]{64}$/i.test(f.sha256Checksum || '')) throw new Error('Missing Drive checksum');
        const bytes = f.sha256Checksum.match(/../g).map(h => { const v = parseInt(h,16); return v < 128 ? v : v-256; });
        const expected = 'NW Chunk ' + Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '') + '.txt';
        if (expected !== f.name) continue;
      }
      found.set(f.name, f.id);
    }
    page = body.nextPageToken || '';
  } while (page);
  return found;
}

// Map field order can vary between otherwise identical Firestore reads.
function nwSorted_(key, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const sorted = Object.create(null);
  for (const k of Object.keys(value).sort()) sorted[k] = value[k];
  return sorted;
}

function checkNWBridge() {
  const folderId = PropertiesService.getScriptProperties().getProperty('NW_TEXT_FOLDER_ID');
  nwPrivate(DriveApp.getFolderById(folderId));
  const files = nwInventory_(folderId, ScriptApp.getOAuthToken());
  if (!files.has('NW Live Mirror INDEX.txt')) throw new Error('Expected mirror index is missing');
  console.log('Private index and verified chunks: ' + (files.size - 1));
}
