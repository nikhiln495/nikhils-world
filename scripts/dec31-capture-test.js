// Dec 31, 2026 build (app), his Dec 30 pick from three designs: "only the write/photo/record all thing, everything else stay as is". Three buttons under
// the Brain Dump box. A photo goes to the Drive folder "NW Screenshots" with its address on the entry's last line; a recording goes to "Nikhil's World
// Voice Inbox", which the NW Inbox reads. Until Drive has a file it stays on this device, and it goes by itself later.
// Run: NODE_PATH=$(npm root -g) node scripts/dec31-capture-test.js [write|photo|waits|retry|record|limits]
// Google and the microphone are fakes. Invented entries only.
const zlib = require('zlib');
const { randomBytes } = require('crypto');
const { openPage } = require('./p1-check');
const { makeGoogle } = require('./google-fake');
const F = require('./p1-fixtures');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
const wait = (page, ms = 300) => page.waitForTimeout(ms);
const asDocs = (o) => Object.fromEntries(Object.entries(o).map(([key, value]) => [key.replace(/[:/.#$[\]]/g, '_'), { key, value: typeof value === 'string' ? value : JSON.stringify(value), updatedAt: new Date(1000) }]));
const btn = (scope, name) => scope.getByRole('button', { name, exact: true });
const PHOTOS = 'NW Screenshots', VOICE = "Nikhil's World Voice Inbox";

// A real PNG of one color, so the browser can open it. noise: colors that do not compress, for a large photo.
function png(w, h, noise = false) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]), l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(data.length); e.writeUInt32BE(crc(t)); return Buffer.concat([l, t, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = noise ? randomBytes(h * (1 + w * 3)) : Buffer.alloc(h * (1 + w * 3), 120);
  for (let y = 0; y < h; y++) raw[y * (1 + w * 3)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}

// Drive as this build uses it: find a folder, find a file in it by name, upload, trash. Docs and Sheets go to the usual fake.
function fakeDrive() {
  const g = makeGoogle({ doc: { title: 'Brain Dump Dec 2026', paras: [{ text: 'Tue, Dec 22, 2026', style: 'HEADING_1' }, { text: 'TEST earlier line', style: 'NORMAL_TEXT' }] } });
  const D = { g, files: [], sent: 0, mode: 'ok', folders: { F_PHOTO: PHOTOS, F_VOICE: VOICE }, trashed: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Location' };
  const json = (route, body, status = 200, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers: { ...cors, ...headers }, body: JSON.stringify(body) });
  const add = (name, parent, bytes, mime) => { const f = { id: `FILE_${D.files.length + 1}`, name, size: String(bytes), mimeType: mime, parents: [parent] }; D.files.push(f); return f; };
  D.handler = async (route, url) => {
    const u = new URL(url), req = route.request(), m = req.method();
    if (m === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return true; }
    if (u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      D.sent++;
      if (D.mode === 'fail') { await json(route, { error: { code: 500, message: 'Backend Error' } }, 500); return true; }
      if (u.searchParams.get('uploadType') === 'resumable') { D.meta = JSON.parse(req.postData()); await json(route, {}, 200, { Location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=TEST' }); return true; }
      const parts = req.postData().split('\r\n\r\n'), meta = JSON.parse(parts[1].split('\r\n--')[0]), data = Buffer.from(parts[2].split('\r\n--')[0], 'base64');
      const f = add(meta.name, meta.parents[0], D.mode === 'short' ? data.length - 5 : data.length, (parts[1].match(/Content-Type: (\S+)/) || [])[1]);
      f.head = data.subarray(0, 4).toString('hex');
      if (D.mode === 'lost') { await route.abort(); return true; } // it arrived, the answer did not
      await json(route, f); return true;
    }
    if (u.pathname === '/upload/drive/v3/files' && m === 'PUT') { const b = req.postDataBuffer(); await json(route, add(D.meta.name, D.meta.parents[0], b.length, req.headers()['content-type'])); return true; }
    if (u.pathname === '/drive/v3/files' && m === 'GET') {
      const q = (u.searchParams.get('q') || '').replace(/\\'/g, '\u0001'), name = ((q.match(/name\s*=\s*'([^']*)'/) || [])[1] || '').replace(/\u0001/g, "'");
      if (/vnd\.google-apps\.folder/.test(q) && Object.values(D.folders).includes(name)) { await json(route, { files: Object.entries(D.folders).filter(e => e[1] === name).map(([id]) => ({ id, name, mimeType: 'application/vnd.google-apps.folder' })) }); return true; }
      const parent = (q.match(/'([^']+)' in parents/) || [])[1];
      if (parent && D.folders[parent]) { await json(route, { files: D.files.filter(f => f.parents[0] === parent && (!name || f.name === name)) }); return true; }
    }
    if (/^\/drive\/v3\/files\/FILE_/.test(u.pathname) && m === 'PATCH') { D.trashed.push(u.pathname.split('/').pop()); await json(route, { id: D.trashed[D.trashed.length - 1] }); return true; }
    return g.handler(route, url);
  };
  D.in = (folder) => D.files.filter(f => D.folders[f.parents[0]] === folder);
  return D;
}
// A microphone that gives a few bytes a second. deny: he said no to it.
const microphone = (page, deny = false) => page.evaluate((no) => {
  window.__mic = { stopped: 0 };
  const media = { getUserMedia: async () => { if (no) throw new DOMException('denied', 'NotAllowedError'); return { getTracks: () => [{ stop: () => { window.__mic.stopped++; } }] }; } };
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: media });
  window.MediaRecorder = class {
    static isTypeSupported(t) { return t === 'audio/mp4'; }
    constructor(s, o) { this.mimeType = o.mimeType; this.state = 'inactive'; window.__mic.bits = o.audioBitsPerSecond; }
    start() { this.state = 'recording'; this.t = setInterval(() => this.ondataavailable({ data: new Blob(['TESTsound'], { type: this.mimeType }) }), 200); }
    stop() { this.state = 'inactive'; clearInterval(this.t); this.ondataavailable({ data: new Blob(['TESTend'], { type: this.mimeType }) }); setTimeout(() => this.onstop(), 10); }
  };
}, deny);
const NOW = '2026-12-22T14:00:00', CAPS = 'dump_captures_2026_12';
const open = async (D, extra = {}) => {
  const ctx = await openPage({ now: NOW, fakeFirestore: asDocs(F.base()), google: D.handler, token: true, googleStub: true, ...extra });
  await wait(ctx.page, 2500);
  await btn(ctx.page, 'Dump').last().click(); await wait(ctx.page, 500);
  return { ...ctx, panel: ctx.page.locator('[data-nw-dump]') };
};
const caps = (page) => page.evaluate(i => { const d = window.__fakeDocs.get(i); return d ? JSON.parse(d.value).entries.filter(c => c.status !== 'removed' && !c.deleted) : []; }, CAPS);
const waiting = (page) => page.evaluate(() => nwDev.get('__nw_media_list', []));
const bytesHere = (page) => page.evaluate(() => window.__nwDevStore ? nwDev.get('__nw_media_list', []).filter(x => (nwDev.get('__nw_media:' + x.id) || '').length > 10).length : -1);
const pick = async (page, panel, ...files) => { await panel.getByLabel('Choose photos').setInputFiles(files.map((buffer, i) => ({ name: `test${i}.png`, mimeType: 'image/png', buffer }))); await wait(page, 900); };
async function finish(ctx, label, expected = 0) {
  const errors = ctx.errors.filter(e => !(expected && /Failed to load resource|net::ERR/.test(e)));
  ok(errors.length === 0, `${label}: no console errors${errors.length ? ' → ' + errors.join(' | ').slice(0, 600) : ''}`);
  await ctx.browser.close();
}

const parts = {
  async write() {
    console.log('\n[1. Write]');
    const D = fakeDrive(), ctx = await open(D), { page, panel } = ctx;
    const row = panel.getByRole('group', { name: 'Write, photo or record' });
    ok((await row.getByRole('button').allInnerTexts()).join() === 'Write,Photo,Record', 'three buttons: Write, Photo, Record');
    await btn(row, 'Write').click();
    ok(await panel.getByLabel('Brain Dump text').evaluate(e => e === document.activeElement), 'Write puts the cursor in the box');
    ok(await btn(panel, 'Send').isDisabled(), 'nothing written, no photo: Send is off');
    await page.keyboard.type('TEST plain words'); await btn(panel, 'Send').click(); await wait(page, 1500);
    const c = await caps(page);
    ok(c.length === 1 && c[0].text === 'TEST plain words' && !D.sent, 'words alone go as before, and nothing is uploaded');
    await finish(ctx, 'write');
  },
  async photo() {
    console.log('\n[2. A photo with an entry]');
    const D = fakeDrive(), ctx = await open(D), { page, panel } = ctx;
    await panel.getByLabel('Brain Dump text').fill('TEST the poster I liked');
    await pick(page, panel, png(40, 30), png(20, 20));
    ok(await panel.locator('[data-nw-photo]').count() === 2 && !D.sent, 'two picked photos are shown; nothing has left the device yet');
    await btn(panel.locator('[data-nw-photo]').last(), 'Remove').click(); await wait(page);
    ok(await panel.locator('[data-nw-photo]').count() === 1 && (await waiting(page)).length === 1, 'Remove takes one off');
    await btn(panel, 'Send').click(); await wait(page, 2000);
    const f = D.in(PHOTOS), c = await caps(page);
    ok(f.length === 1 && /^20261222T2300\d\dZ_app-\w{4}\.png$/.test(f[0].name) && f[0].mimeType === 'image/png' && f[0].head === '89504e47', `the photo is in "${PHOTOS}", whole, named by its time in UTC`);
    ok(c.length === 1 && c[0].text === `TEST the poster I liked (photo: https://drive.google.com/file/d/${f[0].id}/view)`, 'his words are unchanged, with the photo\'s address on the same line');
    ok(!JSON.stringify(await page.evaluate(() => [...window.__fakeDocs.values()].map(d => d.value))).includes('iVBOR'), 'the photo itself is not in the database');
    ok((await waiting(page)).length === 0 && await panel.locator('[data-nw-photo]').count() === 0, 'and it is no longer kept on the device');
    await pick(page, panel, png(16, 16)); await btn(panel, 'Send').click(); await wait(page, 2000);
    ok((await caps(page)).some(x => /^Photo: https:\/\/drive\.google\.com\/file\/d\/FILE_2\/view$/.test(x.text)), 'a photo without words is an entry too');
    await finish(ctx, 'photo');
  },
  async waits() {
    console.log('\n[3. Offline or signed out: the file waits here]');
    const D = fakeDrive(), ctx = await open(D, { token: false }), { page, panel } = ctx;
    await panel.getByLabel('Brain Dump text').fill('TEST no signal'); await pick(page, panel, png(24, 24));
    await btn(panel, 'Send').click(); await wait(page, 1500);
    const list = await waiting(page), c = await caps(page);
    ok(list.length === 1 && !list[0].draft && await bytesHere(page) === 1 && !D.sent, 'not signed in: the photo is kept on this device');
    ok(c.length === 1 && c[0].text === `TEST no signal (photo: ${list[0].name} in NW Screenshots)`, 'the entry goes through, with the file name');
    ok(/1 file waits on this device/.test(await panel.innerText()), 'the panel says one file waits');
    const kinds = await page.evaluate(() => { const l = nwDev.get('__nw_media_list', []); return window.storage.deviceBreakdown ? JSON.stringify(window.storage.deviceBreakdown()) : l.length; });
    ok(!/"caches?":\{[^}]*__nw_media/.test(String(kinds)), 'it is not counted as a cache, so "Clear caches" leaves it alone');
    await page.evaluate(() => { localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() + 3600000 })); window.dispatchEvent(new Event('nw-google-connected')); });
    await wait(page, 1800);
    ok(D.in(PHOTOS).length === 1 && D.in(PHOTOS)[0].name === list[0].name && (await waiting(page)).length === 0, 'once he is signed in it goes by itself, under that name');
    await finish(ctx, 'waits');
  },
  async retry() {
    console.log('\n[4. An upload that fails]');
    const D = fakeDrive(), ctx = await open(D), { page, panel } = ctx;
    D.mode = 'fail';
    await panel.getByLabel('Brain Dump text').fill('TEST server down'); await pick(page, panel, png(24, 24)); await btn(panel, 'Send').click(); await wait(page, 2500);
    ok((await waiting(page)).length === 1 && await bytesHere(page) === 1, 'Drive answers with an error: the photo stays on this device');
    D.mode = 'short'; await page.evaluate(() => nwMediaSendWaiting()); await wait(page, 400);
    ok((await waiting(page)).length === 1 && D.files.length === 1, 'Drive kept only part of it: it still stays here');
    D.files = []; D.mode = 'lost'; await page.evaluate(() => nwMediaSendWaiting()); await wait(page, 400);
    const before = D.sent;
    ok((await waiting(page)).length === 1 && D.files.length === 1, 'it arrived but the answer was lost: kept for now');
    D.mode = 'ok'; const r = await page.evaluate(() => nwMediaSendWaiting()); await wait(page, 400);
    ok(D.sent === before && D.files.length === 1 && (await waiting(page)).length === 0 && Object.keys(r.links).length === 1, 'the next try finds it by name and does not send it twice');
    await finish(ctx, 'retry', 1);
  },
  async record() {
    console.log('\n[5. Record]');
    const D = fakeDrive(), ctx = await open(D), { page, panel } = ctx;
    await microphone(page);
    await btn(panel, 'Record').click(); await wait(page, 700);
    ok(await panel.locator('[data-nw-rec-time]').count() === 1 && await btn(panel, 'Stop and save').count() === 1 && await btn(panel, 'Photo').count() === 0, 'recording: a timer, Stop and save, Cancel');
    await btn(panel, 'Cancel').click(); await wait(page, 700);
    ok(!D.sent && (await waiting(page)).length === 0 && await page.evaluate(() => window.__mic.stopped) === 1, 'Cancel keeps nothing and turns the microphone off');
    await btn(panel, 'Record').click(); await wait(page, 700); await btn(panel, 'Stop and save').click(); await wait(page, 1800);
    const f = D.in(VOICE);
    ok(f.length === 1 && /^20261222T2300\d\dZ_app-\w{4}\.m4a$/.test(f[0].name) && f[0].mimeType === 'audio/mp4', `Stop and save: it is in "${VOICE}", named by when it began`);
    ok((await caps(page)).length === 0 && /writes it down by itself/.test(await panel.innerText()), 'no Brain Dump line is made here: the NW Inbox writes it down');
    ok(await page.evaluate(() => window.__mic.stopped) === 2, 'the microphone is off');
    await btn(page.locator('[data-nw-savedbar]').first(), 'Undo').click(); await wait(page, 900);
    ok(D.trashed.join() === f[0].id, 'Undo moves it to the Drive trash');
    await btn(panel, 'Record').click(); await wait(page, 500);
    await btn(page, 'Dump').last().click(); await wait(page, 1800);
    ok(await panel.count() === 0 && D.in(VOICE).length === 2, 'the panel closed in the middle: what was said is kept');
    await finish(ctx, 'record');
  },
  async limits() {
    console.log('\n[6. Private words, a blocked microphone, a large photo]');
    const D = fakeDrive(), ctx = await open(D), { page, panel } = ctx;
    await btn(panel, 'confidential:').click(); await wait(page);
    ok(await btn(panel, 'Photo').isDisabled() && await btn(panel, 'Record').isDisabled() && /for written words only/.test(await panel.innerText()), 'confidential: Photo and Record are off, and it says why');
    await btn(panel, 'confidential:').click(); await wait(page);
    await microphone(page, true); await btn(panel, 'Record').click(); await wait(page, 400);
    ok(/microphone is blocked/.test(await panel.innerText()) && await btn(panel, 'Record').count() === 1, 'a blocked microphone: it says what to do');
    await pick(page, panel, png(2600, 900, true)); await wait(page, 2500);
    const [item] = await waiting(page);
    const size = await page.evaluate((id) => new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = 'data:image/jpeg;base64,' + nwDev.get('__nw_media:' + id); }), item.id);
    ok(item.mime === 'image/jpeg' && size.join() === '2200,762' && item.bytes < 7000000, `a large photo is made smaller, its shape kept (${size.join(' x ')}, ${Math.round(item.bytes / 1000)} KB)`);
    await panel.getByLabel('Choose photos').setInputFiles([{ name: 'test.txt', mimeType: 'text/plain', buffer: Buffer.from('TEST') }]); await wait(page, 500);
    ok((await waiting(page)).length === 1 && /Choose a photo/.test(await panel.innerText()), 'a file that is not a photo is refused, in words');
    await finish(ctx, 'limits');
  },
};
(async () => {
  const want = process.argv.slice(2).filter(a => a !== 'all');
  for (const name of Object.keys(parts)) if (!want.length || want.includes(name)) await parts[name]();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
