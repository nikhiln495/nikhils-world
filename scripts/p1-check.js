// Local check harness for the Practice tab (Spec P1).
// Loads index.html in headless Chromium with window.storage replaced by an
// in-memory mock, and every Firebase / Firestore / Google request aborted, so
// the live database is never read or written. The AI proxy is answered by a
// local fake. Run: NODE_PATH=$(npm root -g) node scripts/p1-check.js [scenario]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const ORIGIN = 'https://nikhils-world.web.app';
const os = require('os');
const crypto = require('crypto');
// CDN scripts (React, Babel, lucide, recharts) are cached on disk between runs.
const CACHE_DIR = process.env.P1_CDN_CACHE || path.join(os.tmpdir(), 'p1-cdn-cache');
fs.mkdirSync(CACHE_DIR, { recursive: true });

const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const BLOCK = [
  /firestore\.googleapis\.com/, /firebase/i, /gstatic\.com/, /accounts\.google\.com/,
  /googleapis\.com/, /api\.anthropic\.com/,
];
const isBlocked = (url) => !FONTS.test(url) && BLOCK.some(re => re.test(url));

// Written under another name and then renamed, so another test file running at the same time never reads half a file.
function cdnStore(file, data) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, data); fs.renameSync(tmp, file);
}
// Answers a GET to unpkg.com or Google Fonts from the disk cache (fetched once through the proxy).
async function cdnFulfill(route) {
  const url = route.request().url();
  const f = path.join(CACHE_DIR, crypto.createHash('sha1').update(url).digest('hex'));
  if (fs.existsSync(f)) {
    const c = JSON.parse(fs.readFileSync(f + '.json', 'utf8'));
    return route.fulfill({ status: 200, headers: c.headers, body: fs.readFileSync(f) });
  }
  for (let i = 0; i < 3; i++) {
    try {
      const resp = await route.fetch({ timeout: 30000 });
      if (resp.status() === 200) {
        const body = await resp.body();
        const headers = { 'content-type': resp.headers()['content-type'] || 'application/javascript', 'access-control-allow-origin': '*' };
        cdnStore(f + '.json', JSON.stringify({ headers })); cdnStore(f, body); // the headers first: a file that is there has them
        return route.fulfill({ status: 200, headers, body });
      }
    } catch (_) {}
  }
  return route.abort();
}

// Runs in the page before its own scripts: the fixed clock, offline, and either the in-memory window.storage
// mock or the fake Firestore (see openPage). Exported for scripts/sw-test.js.
function pageInit({ seed, now, offline, noList, fakeFirestore }) {
    // Dec 24, 2026: while the harness runs, each key and field the page saves is written down once (NW_FIELDS_DIR), and
    // scripts/dec24-coverage-test.js then checks that the consolidator's list (NWA_FIELDS in tools/inbox/Consolidate.gs) has every one.
    const savedSeen = new Set();
    const saved = (key, text) => {
      if (typeof window.__nwSaved !== 'function' || typeof key !== 'string' || typeof text !== 'string') return;
      let v; try { v = JSON.parse(text); } catch (_) { v = text; }
      const out = [], put = (p) => { const line = key + '\t' + p; if (!savedSeen.has(line)) { savedSeen.add(line); out.push(line); } };
      const walk = (o, p) => {
        if (Array.isArray(o)) { if (!o.length) put(p + '[]'); o.forEach(x => walk(x, p + '[]')); }
        else if (o && typeof o === 'object') { const ks = Object.keys(o); if (!ks.length) put(p + '{}'); ks.forEach(k => walk(o[k], (p ? p + '.' : '') + k)); }
        else put(p);
      };
      walk(v, '');
      if (out.length) window.__nwSaved(out);
    };
    if (now) {
      const fixed = new Date(now).getTime();
      const start = Date.now();
      const RealDate = Date;
      class FakeDate extends RealDate {
        constructor(...a) { if (a.length === 0) super(fixed + (RealDate.now() - start)); else super(...a); }
        static now() { return fixed + (RealDate.now() - start); }
      }
      window.Date = FakeDate;
    }
    // A test can go back online with: window.__offline = false; window.dispatchEvent(new Event('online'))
    window.__offline = !!offline;
    if (offline) Object.defineProperty(navigator, 'onLine', { get: () => !window.__offline, configurable: true });
    if (fakeFirestore) {
      const docs = new Map(Object.entries(fakeFirestore));
      const calls = [];
      const order = [];
      window.__fakeFail = null;
      // A test can make one op fail ('reject' or an Error) or never settle ('hang').
      const gate = (op, id, data, apply) => {
        const f = typeof window.__fakeFail === 'function' ? window.__fakeFail(op, id, data) : null;
        if (f === 'hang') return new Promise(() => {});
        if (f && typeof f.then === 'function') return f.then(() => apply());
        if (f === 'reject') return Promise.reject(Object.assign(new Error('Document exceeds the maximum size'), { code: 'invalid-argument' }));
        if (f instanceof Error) return Promise.reject(f);
        return null;
      };
      const ID = '__name__';
      // Reads as Firestore bills them: 1 per doc get, 1 per doc a query returns (1 for an empty query).
      window.__fakeReads = 0;
      const snapOf = (list) => ({ docs: list, forEach: (fn) => list.forEach(fn) });
      const docSnap = (id) => ({ id, exists: docs.has(id), data: () => docs.get(id) });
      const query = (conds) => ({
        where: (f, op, v) => query([...conds, [f, op, v]]),
        get: async () => {
          calls.push(['query', conds.map(c => c.slice(1))]);
          const ok = (id) => conds.every(([f, op, v]) => f !== ID || (op === '>=' ? id >= v : op === '<' ? id < v : false));
          const hits = [...docs.keys()].filter(ok).sort().map(docSnap);
          window.__fakeReads += Math.max(1, hits.length);
          return snapOf(hits);
        },
      });
      const coll = {
        doc: (id) => ({
          id,
          get: () => { calls.push(['get', id]); window.__fakeReads++; return gate('get', id) || Promise.resolve(docSnap(id)); },
          // Stored as given (Dates stay Dates), like the SDK; merge isn't used by the app.
          set: (v) => {
            calls.push(['set', id]);
            const apply = () => { order.push('set ' + id); docs.set(id, v); if (v && !v.splitOf) saved(v.key || id, v.value); };
            const g = gate('set', id, v, apply);
            if (g) return g;
            try { apply(); } catch (e) { return Promise.reject(e); }
            return Promise.resolve();
          },
          delete: () => {
            calls.push(['delete', id]);
            const apply = () => { order.push('delete ' + id); docs.delete(id); };
            return gate('delete', id, null, apply) || (apply(), Promise.resolve());
          },
        }),
        where: (f, op, v) => query([[f, op, v]]),
        get: async () => { calls.push(['getAll']); window.__fakeReads += Math.max(1, docs.size); return snapOf([...docs.keys()].map(docSnap)); },
      };
      // runTransaction like the SDK's: tx.get remembers which version of the doc was read, tx.set is applied
      // only if the doc is still that version (else the function runs again, up to 5 times). A test can set
      // window.__fakeBeforeCommit = (attempt) => {...} to change a doc just before the commit check, as another
      // device would. Counted in window.__fakeTx = { runs, commits }.
      window.__fakeTx = { runs: 0, commits: 0 };
      const runTransaction = async (fn) => {
        for (let attempt = 1; attempt <= 5; attempt++) {
          window.__fakeTx.runs++;
          const read = new Map(), pending = [];
          const tx = {
            get: async (r) => { calls.push(['tx.get', r.id]); window.__fakeReads++; const g = gate('get', r.id); if (g) await g; read.set(r.id, docs.get(r.id)); return docSnap(r.id); },
            set: (r, v) => { pending.push([r.id, v]); return tx; },
          };
          await fn(tx);
          if (typeof window.__fakeBeforeCommit === 'function') await window.__fakeBeforeCommit(attempt);
          if ([...read].some(([id, v]) => docs.get(id) !== v)) continue;
          for (const [id, v] of pending) {
            calls.push(['tx.set', id]);
            const apply = () => { order.push('set ' + id); docs.set(id, v); if (v && !v.splitOf) saved(v.key || id, v.value); };
            const g = gate('set', id, v, apply);   // the test's failure switch applies to a commit too
            if (g) await g; else apply();
          }
          window.__fakeTx.commits++;
          return;
        }
        throw Object.assign(new Error('transaction kept conflicting'), { code: 'aborted' });
      };
      const db = { settings() {}, collection: () => coll, runTransaction };
      const fs = () => db;
      fs.FieldPath = { documentId: () => ID };
      window.firebase = { apps: [], initializeApp() { this.apps.push({}); }, firestore: fs };
      window.__fakeDocs = docs;
      window.__fakeCalls = calls;
      window.__fakeOrder = order;
      return;
    }
    const mem = new Map(Object.entries(seed));
    const log = [];
    const mock = {
      get: async (key) => { log.push(['get', key]); return mem.has(key) ? { value: mem.get(key) } : null; },
      getAll: async (key) => { log.push(['get', key]); return mem.has(key) ? { value: mem.get(key) } : null; },
      set: async (key, value) => { log.push(['set', key]); mem.set(key, value); saved(key, value); return 'cloud'; },
      updateCapture: async (key, id, mutate) => {
        log.push(['updateCapture', key, id]);
        if (window.__offline) throw new Error('The capture is waiting for its cloud save before it can be sent.');
        const value = JSON.parse(mem.get(key) || '{}');
        const n = (value.entries || []).findIndex(e => e && e.id === id);
        if (n < 0) return null;
        const current = JSON.parse(JSON.stringify(value.entries[n]));
        const next = mutate(JSON.parse(JSON.stringify(current)));
        if (next) { next.u = Date.now(); value.entries[n] = next; mem.set(key, JSON.stringify(value)); saved(key, JSON.stringify(value)); }
        return { capture: JSON.parse(JSON.stringify(next || current)), changed: !!next, where: 'cloud' };
      },
      exportAll: async () => null,
      exportAllDocs: async () => null,
      isCloudReady: () => false,
      // This device's copy is the page's own real device store (IndexedDB behind memory), as in the real app.
      get dev() { return window.__nwDevStore; },
      get deviceReady() { return window.__nwDevStore.ready; },
    };
    if (!noList) mock.listPrefix = async (prefix) => {
      log.push(['list', prefix]);
      return [...mem.keys()].filter(k => k.startsWith(prefix)).map(k => ({ id: k.replace(/[:/.#$[\]]/g, '_'), key: k, value: mem.get(k) }));
    };
    // The page's own `window.storage = {...}` assignment is ignored (non-writable).
    Object.defineProperty(window, 'storage', { get: () => mock, set: () => {}, configurable: false });
    window.__mem = mem;
    window.__storageLog = log;
}

// fakeFirestore: { docId: {value, key?} } — instead of mocking window.storage, run the page's REAL
// window.storage against an in-memory stand-in for the Firestore compat API (the real SDK stays blocked).
// In that mode the page also gets window.__fakeFail = (op, id, data) => null | 'reject' | 'hang' | Error
// (set by a test) to make a cloud write or read fail, never settle, or (a Promise) land only when that
// Promise resolves; and window.__fakeOrder, the order
// of every write ('set id' / 'delete id').
// html: a function that changes the page's HTML before it is served (e.g. a test-only SEALED_LOG_KEYS).
// The service worker is blocked here (scripts/sw-test.js covers it), and every other file at ORIGIN is served
// from the repo, so the live site is never asked for anything.
// device: { key: string } put into this page's localStorage before it starts (this device's own settings).
// google: async (route, url) => true when it answered the request (the Sheets, Docs and Drive APIs). Without it, every
// Google request is aborted, as before. Tests give it a fake (scripts/google-fake.js); the real Google is never called.
// token: put a Drive token in this page's localStorage (the way a signed-in device has one). googleStub: a fake
// google.accounts.oauth2 so "Connect Google" works without Google's script.
async function openPage({ seed = {}, now = null, proxy = null, offline = false, timezoneId = 'America/Anchorage', noList = false, fakeFirestore = null, html = null, google = null, token = false, googleStub = false, device = null, userAgent = null } = {}) {
  const browser = await chromium.launch({
    proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY } : undefined,
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, timezoneId, serviceWorkers: 'block', ...(userAgent ? { userAgent } : {}) });
  const BODY = html ? html(HTML) : HTML;
  try { await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN }); } catch (_) {}
  const page = await context.newPage();
  const errors = [];
  const blocked = [];
  const proxyCalls = [];
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const where = (m.location() || {}).url || '';
    // Aborted Firebase/Google requests are expected; count them separately.
    if (/Failed to load resource/.test(m.text()) && isBlocked(where)) return;
    errors.push(m.text() + (where ? ' @ ' + where : ''));
  });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  await page.route('**/*', async (route) => {
    const url = route.request().url();
    const bare = url.split('?')[0]; // the page with a query (e.g. ?start=waking) is the same page
    if (bare === ORIGIN + '/' || bare === ORIGIN + '/index.html') {
      return route.fulfill({ status: 200, contentType: 'text/html', body: BODY });
    }
    if (url.startsWith(ORIGIN + '/')) {
      const rel = decodeURIComponent(new URL(url).pathname).replace(/^\/+/, '');
      const file = path.join(__dirname, '..', rel);
      if (rel && !rel.includes('..') && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({ status: 200, body: fs.readFileSync(file) });
      return route.fulfill({ status: 404, body: '' });
    }
    if (/cloudfunctions\.net\/anthropic/.test(url)) {
      let body = null;
      try { body = JSON.parse(route.request().postData() || 'null'); } catch (_) {}
      proxyCalls.push(body);
      if (!proxy) return route.abort();
      const r = await proxy(body);
      return route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.json) });
    }
    if (google && /^https:\/\/(sheets|docs|www)\.googleapis\.com\//.test(url)) { if (await google(route, url)) return; }
    if (isBlocked(url)) { blocked.push(url); return route.abort(); }
    if ((/^https:\/\/unpkg\.com\//.test(url) || FONTS.test(url)) && route.request().method() === 'GET') return cdnFulfill(route);
    return route.continue();
  });

  if (process.env.NW_FIELDS_DIR) await page.exposeFunction('__nwSaved', (lines) => { try { fs.appendFileSync(path.join(process.env.NW_FIELDS_DIR, process.pid + '.txt'), lines.join('\n') + '\n'); } catch (_) {} });
  await page.addInitScript(pageInit, { seed, now, offline, noList, fakeFirestore });
  if (device) await page.addInitScript((d) => { try { Object.keys(d).forEach(k => localStorage.setItem(k, d[k])); } catch (_) {} }, device);
  if (token) await page.addInitScript(() => { try { localStorage.setItem('gdrive_token_v1', JSON.stringify({ token: 'TEST-TOKEN', expiresAt: Date.now() + 3600000 })); } catch (_) {} });
  if (googleStub) await page.addInitScript(() => { window.google = { accounts: { oauth2: { initTokenClient: (cfg) => { (window.__gScopes = window.__gScopes || []).push(cfg.scope); return ({ requestAccessToken: () => setTimeout(() => cfg.callback({ access_token: 'TEST-TOKEN', expires_in: 3600 }), 20) }) } } } }; });

  await page.goto(ORIGIN + '/');
  await page.waitForFunction(() => document.querySelector('nav button'), null, { timeout: 60000 });
  return { browser, page, errors, blocked, proxyCalls };
}

module.exports = { openPage, pageInit, cdnFulfill, isBlocked, FONTS, ORIGIN };

if (require.main === module) {
  (async () => {
    const { browser, page, errors, blocked } = await openPage();
    await page.waitForTimeout(4000);
    const labels = await page.$$eval('nav button', bs => bs.map(b => b.textContent.trim()));
    console.log('nav:', labels.join(' | '));
    console.log('console errors:', errors.length ? errors : 'none');
    console.log('blocked requests:', blocked.length);
    await browser.close();
    process.exit(errors.length ? 1 : 0);
  })();
}
