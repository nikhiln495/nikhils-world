// Static check of tools/inbox/*.gs as one Apps Script project (all files share one global scope):
//  - no function is defined twice (the one loaded last would silently win);
//  - every nwi*/nwc*/nwd*/nwbd*/nwp*/nwa*/nwe*/nwk* function that is called is defined somewhere in the project;
//  - paste order (Dec 13, 2026): the files are pasted one at a time (Code.gs, Cloud Bridge.gs, Sort.gs, Voice.gs, Backfill.gs, Talks.gs, Recorder.gs, Drive.gs, Edits.gs,
//    Consolidate.gs, Provider.gs; a new file is added when its turn comes). After each paste the project is this change's files so far plus the project as it was before (the same files from
//    the base branch, default origin/main; skipped with a note when git cannot give them). No step may leave a call to a function that
//    does not exist, or a function defined twice, because the timers are paused only while pasting, not after the last file. A call that is asked for
//    first (typeof nwpRun_ === 'function') may wait for its file; in the finished project it has to be there too.
// Run: node scripts/gs-refs-check.js [dir] [--base=<git ref>]   (default dir tools/inbox, base origin/main)
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), baseArg = (args.find(a => a.startsWith('--base=')) || '').slice(7) || 'origin/main';
const dir = args.find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'tools', 'inbox');
const ORDER = ['Code.gs', 'Cloud Bridge.gs', 'Sort.gs', 'Voice.gs', 'Backfill.gs', 'Talks.gs', 'Recorder.gs', 'Drive.gs', 'Edits.gs', 'Consolidate.gs', 'Provider.gs'];
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/[^\n'"`]*$/gm, '');
function check(sources, step) {
  const defs = {}, calls = {}, out = [];
  Object.keys(sources).forEach(f => {
    const src = strip(sources[f]);
    for (const m of src.matchAll(/^function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) (defs[m[1]] = defs[m[1]] || []).push(f);
    for (const m of src.matchAll(/^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/gm)) (defs[m[1]] = defs[m[1]] || []).push(f);
    for (const m of src.matchAll(/(?<![.\w$])((?:nwi|nwc|nwd|nwbd|nwp|nwa|nwe|nwk)[A-Za-z0-9_]*)\s*\(/g)) if (!step || !src.includes('typeof ' + m[1] + " === 'function'")) (calls[m[1]] = calls[m[1]] || new Set()).add(f);
  });
  Object.keys(defs).forEach(n => { if (defs[n].length > 1) out.push('defined twice: ' + n + ' in ' + defs[n].join(', ')); });
  Object.keys(calls).forEach(n => { if (!defs[n]) out.push('called but never defined: ' + n + ' (in ' + [...calls[n]].join(', ') + ')'); });
  return { out, nDefs: Object.keys(defs).length, nCalls: Object.keys(calls).length };
}
const files = fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort();
const mine = {}; files.forEach(f => { mine[f] = fs.readFileSync(path.join(dir, f), 'utf8'); });
let bad = 0;
const r = check(mine);
r.out.forEach(x => { bad++; console.log('  ✗ ' + x); });
console.log(r.out.length ? '' : 'ok: ' + r.nDefs + ' functions, ' + r.nCalls + ' called, none missing, none twice');
// Paste order, only when the checked directory is the repo's own and the base can be read.
if (!args.find(a => !a.startsWith('--'))) {
  const { spawnSync } = require('child_process');
  const base = {};
  files.forEach(f => {
    const g = spawnSync('git', ['show', baseArg + ':tools/inbox/' + f], { cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 1 << 26 });
    if (g.status === 0) base[f] = g.stdout;
  });
  if (!base['Code.gs']) console.log('paste order: skipped (' + baseArg + ' is not available here)');
  else {
    const same = ORDER.filter(f => mine[f] === base[f]);
    for (let n = 1; n <= ORDER.length; n++) {
      const step = {}; files.forEach(f => { const i = ORDER.indexOf(f); if (i < 0 ? !(f in base) : i < n) step[f] = mine[f]; else if (f in base) step[f] = base[f]; });
      const c = check(step, true);
      c.out.forEach(x => { bad++; console.log('  ✗ after pasting ' + ORDER.slice(0, n).join(', ') + ': ' + x); });
    }
    console.log('paste order: checked ' + ORDER.length + ' steps against ' + baseArg + (same.length ? ' (' + same.join(', ') + ' unchanged)' : '') + (bad ? '' : ': ok'));
  }
}
process.exit(bad ? 1 : 0);
