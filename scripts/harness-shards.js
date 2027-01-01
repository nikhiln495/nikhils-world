// Only CI splits suites. Keep the existing CLI (including "all") for local runs.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

// Relative costs from full runs. Each weight is one existing CLI selection,
// in numerical order. A larger weight starts earlier on a less loaded runner.
const costs = {
  'v3-test.js': [160, 300, 130, 120, 150, 110, 65],
  'dec12-test.js': [80, 110, 175, 55, 95, 180],
  'storage-test.js': [45, 32, 40, 32, 22, 22, 1, 20, 35, 25, 22, 21, 55, 250],
  'v5-test.js': [145, 85, 150, 95, 100],
  'p1-test.js': [100, 175, 90, 220], // starts at step 2
  'v4a-test.js': [90, 105, 85, 135],
  'notes-test.js': [30, 55, 30, 30, 30, 25, 35, 25, 105, 30, 30],
};
function selections(file) {
  if (!costs[file]) return [];
  const src = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const runner = src.slice(src.lastIndexOf('const which = process.argv'));
  let numbers;
  if (file === 'dec12-test.js') {
    // Each check has a numbered prefix. The runner uses startsWith, including
    // multiple cases with the same prefix. Reject any unnumbered addition.
    const cases = src.slice(src.indexOf('const checks = {'), src.lastIndexOf('const only = process.argv'));
    const keys = [...cases.matchAll(/^  async ['"](\d+)[a-z]/gm)].map(m => m[1]);
    assert.equal(keys.length, (cases.match(/^  async /gm) || []).length);
    numbers = [...new Set(keys)];
  } else if (runner.includes('const parts = {')) {
    numbers = [...runner.matchAll(/\b(\d+): /g)].map(m => m[1]);
  } else {
    numbers = [...runner.matchAll(/(?:which === '|if \(run\()(\d+)/g)].map(m => m[1]);
  }
  numbers.sort((a,b) => a-b);
  const expected = costs[file].map((_,i) => String(i + (file === 'p1-test.js' ? 2 : 1)));
  assert.deepEqual(numbers, expected, 'Check all section selectors for ' + file);
  return numbers;
}

function distribute(steps, count, slow) {
  assert(Number.isInteger(count) && count > 0 && count <= steps.length);
  const bins = Array.from({length:count}, () => ({cost:0, steps:[]}));
  const tasks = steps.flatMap(([label,args]) => {
    const file = args[0], parts = selections(file);
    if (!parts.length) return [{ cost:slow[file] || 12, step:[label,args] }];
    assert.deepEqual(args, [file,'all']);
    return parts.map((part,i) => ({cost:costs[file][i], step:[label + ' / ' + part,[file,part]]}));
  });
  for (const task of tasks.sort((a,b) => b.cost-a.cost)) {
    const bin = bins.reduce((a,b) => a.cost <= b.cost ? a : b);
    bin.steps.push(task.step);
    bin.cost += task.cost;
  }
  return bins.map(bin => bin.steps);
}
function inventory(dir) {
  return fs.readdirSync(dir).filter(name => /^\d+\.txt$/.test(name)).sort().map(name => [name,fs.statSync(path.join(dir,name)).size]);
}
function receipt(dir, batch, sha) {
  return {sha, runs:batch.map(([,args])=>args), fields:inventory(dir)};
}
function finish(dir, batch, sha) {
  const report = receipt(dir,batch,sha);
  assert(report.fields.some(([,n]) => n > 0), 'No saved fields from this runner');
  fs.writeFileSync(path.join(dir,'passed.json'),JSON.stringify(report));
}
function gather(root, batches, sha, out) {
  assert.equal(fs.readdirSync(root).length, batches.length, 'Missing or unexpected runner');
  fs.mkdirSync(out,{recursive:true});
  assert.equal(fs.readdirSync(out).length,0,'Coverage output must start empty');
  for (const [i,batch] of batches.entries()) {
    const dir = path.join(root, 'fields-' + i);
    const report = JSON.parse(fs.readFileSync(path.join(dir,'passed.json'),'utf8'));
    assert.deepEqual(report,receipt(dir,batch,sha),'Incomplete tests or fields on runner ' + i);
    assert(report.fields.some(([,n]) => n > 0));
    // PIDs repeat on different machines. Keep the machine number as well.
    for (const [name] of report.fields)
      fs.copyFileSync(path.join(dir,name),path.join(out,i+'-'+name),fs.constants.COPYFILE_EXCL);
    console.log('Runner %d passed %d sections and supplied %d field files', i,batch.length,report.fields.length);
  }
}
module.exports = {distribute,finish,gather};
