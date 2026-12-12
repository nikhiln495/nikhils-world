// The Practice <script type="text/babel"> is in two parts (Babel stops minifying a script past 500,000 characters and logs a
// console error). Babel turns an object-rest pattern ({ a, ...rest } = x) into a global var named _excluded, so a second part
// that has one overwrites the first part's copy and the first part then drops the wrong fields (found Dec 11 when Undo of a
// delete kept `deleted: true`). This checks: no Babel script is past 500,000 characters, and the second Practice part has no
// object-rest pattern. Run: NODE_PATH=$(npm root -g) node scripts/babel-split-test.js
const { openPage } = require('./p1-check');
let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };
(async () => {
  console.log('\n[Babel scripts: size, and no _excluded in the second Practice part]');
  const ctx = await openPage({ now: '2026-12-02T09:30:00' });
  const r = await ctx.page.evaluate(() => [...document.querySelectorAll('script[type="text/babel"]')].map(s => {
    const src = s.textContent;
    const out = Babel.transform(src, { presets: ['env', 'react'], compact: true }).code;
    return { len: src.length, second: src.startsWith('\nconst { useState, useEffect, useRef, useMemo, useCallback } = React;') && /BUILD v3 · PART 4/.test(src), excluded: /var _excluded\d*=/.test(out) };
  }));
  ok(r.length >= 9, `the page has ${r.length} Babel scripts`);
  ok(r.every(x => x.len < 500000), 'every Babel script is under 500,000 characters → ' + r.map(x => x.len).join(', '));
  const second = r.filter(x => x.second);
  ok(second.length === 1, 'the second Practice part is found');
  ok(second.length === 1 && !second[0].excluded, 'the second Practice part has no object-rest pattern (no _excluded)');
  const errs = ctx.errors.filter(e => !/Failed to load resource|net::ERR/.test(e));
  ok(errs.length === 0, 'no console errors' + (errs.length ? ' → ' + errs.join(' | ').slice(0, 400) : ''));
  await ctx.browser.close();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();
