// Fake hourly model, conditional sheet reads and a real page over fake storage.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {cEnv} = require('./consolidate-test');
const {openPage} = require('./p1-check');
const F = require('./p1-fixtures');
const fields = ['likelihood','severity','after','consequenceBad'];
const at = '2026-11-28T20:00:00Z', key = 'practice:log:2026_11_28', doc = 'practice_log_2026_11_28';
const row = (id,more={}) => ({id,at,practiceId:'prediction-log',prediction:'The balloon may drift over the orchard',likelihood:null,...more});
function review() {
  const env = cEnv().setup(), c = env.ctx;
  env.fsPut('practice_log_2026_11_24',{entries:[]});
  const closed = row('garden',{outcome:'It landed by the gate',result:'partly',consequence:'A short walk'});
  env.fsPut(doc,{entries:[closed, row('zero',{likelihood:0}),row('kept',{severity:10}),
    row('clear',{likelihood:null,severity:null,edits:[{field:'likelihood',from:7,to:null}]}),
    row('sample',{likelihood:9,severity:2}),row('bad',{likelihood:1,severity:7,est:{likelihood:true,severity:true}}),
    row('gone',{deleted:true}),row('other',{suggested:true}),row('hidden',{private:true}),row('office',{work:true})]});
  vm.runInContext('NWC=nwcFresh_(); nwcLoadLog_();',c);
  let calls=0, items;
  c.nwcAsk_ = parts => {
    calls++;
    items=JSON.parse(parts[0].text);
    return {ok:true,value:{scores:[{item:1,likelihood:9,severity:2,after:3,consequenceBad:0},{item:2,likelihood:6,severity:-1},{item:3,likelihood:15}]}};
  };
  c.nwcFillPredictions_();
  assert.equal(calls,1);
  assert.equal(items.length,4);
  assert.deepEqual(items[0].missing,fields);
  assert(!items[0].examples.some(x=>x.confirmed.likelihood===1));
  assert(items[0].examples.some(x=>x.confirmed.likelihood===9));
  assert.deepEqual(items[3].missing,['severity']);

  const [filled,zero,kept,clear,,, ...skip]=env.fsVal(doc).entries;
  fields.forEach(f=>{ assert.equal(filled.est[f],true); assert(Number.isInteger(filled[f]) && filled[f]>=0 && filled[f]<=10); });
  assert.equal(filled.consequenceBad,0);
  assert.equal(filled.after,3);
  assert.equal(zero.likelihood,0); assert(!zero.est.likelihood && zero.est.severity && !('after' in zero));
  assert.equal(kept.severity,10); assert(kept.est.likelihood && kept.likelihood<=10);
  assert.equal(clear.likelihood,null); assert(!clear.est.likelihood && clear.est.severity);
  assert(skip.every(e=>!e.est));
  c.nwcFillPredictions_();
  assert.equal(calls,1);
  const low = row('unrated'), high = row('unrated');
  c.nwcRateMissing_(low,[row('a',{likelihood:0})],at,{});
  c.nwcRateMissing_(high,[row('a',{likelihood:10}),row('b',{likelihood:0,est:{likelihood:true}})],at,{});
  assert(high.likelihood>low.likelihood);
  const direct = row('explicit',{prediction:'Likelihood 0/10. Severity 9/10.'});
  c.nwcRateMissing_(direct,[],at,{likelihood:9,severity:1});
  assert.equal(direct.likelihood,0); assert.equal(direct.severity,9); assert(!direct.est);
  const resultOnly = row('short',{result:"didn't"});
  c.nwcRateMissing_(resultOnly,[],at,{});
  assert(resultOnly.est.after && resultOnly.est.consequenceBad);
  const held = row('intentional',{outcome:'Quiet',after:null,edits:[{field:'after',to:null},{field:'consequenceBad',to:null}]});
  c.nwcRateMissing_(held,[],at,{after:8,consequenceBad:10});
  assert(!held.est.after && !held.est.consequenceBad);
  console.log('All blanks, ownership, confirmed history, direct ratings, clears and invalid model output passed');
}
async function phone() {
  const entry=row('garden',{likelihood:3,severity:7,outcome:'It landed by the gate',result:'partly',after:2,consequenceBad:0,
    est:{result:true,likelihood:true,severity:true,after:true,consequenceBad:true},u:10});
  const docs=Object.fromEntries(Object.entries({...F.base(),[key]:JSON.stringify({date:'2026-11-28',entries:[entry]})})
    .map(([key,value])=>[key.replace(/[:/.#$[\]]/g,'_'),{key,value,updatedAt:new Date(1000)}]));
  const {page,browser,errors}=await openPage({now:'2026-11-28T13:00:00',fakeFirestore:docs});
  try {
    const button=(s,name)=>s.getByRole('button',{name,exact:true});
    await button(page,'Practice').click();
    await page.getByRole('tab',{name:'Predictions',exact:true}).click();
    const card=page.locator('[data-pr-pred]').filter({hasText:'orchard'}), totals=page.locator('[data-pr-pred-record]');
    await card.waitFor();
    assert.match(await totals.innerText(),/All time \(1 logged\).*0 partly/);
    assert.match(await totals.locator('[data-pr-guessed-results]').innerText(),/1 partly/);
    for (const f of fields) assert.equal(await card.locator('[data-pr-guess="'+f+'"]').getByRole('button').count(),2);
    await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}); window.dispatchEvent(new Event('offline'));});
    const badge=card.locator('[data-pr-guess="likelihood"]');
    await button(card,'Confirm how sure').click();
    await badge.waitFor({state:'hidden'});
    const undo=async()=>{await page.waitForTimeout(650);await button(page.locator('[data-nw-savedbar]'),'Undo').click();};
    await undo(); await badge.waitFor();
    await button(card,'Edit guessed how bad').click();
    const impact=card.getByRole('radiogroup',{name:'How bad was it'});
    await impact.getByRole('radio',{name:'6',exact:true}).click();
    await button(card,'Save what happened').click();
    await card.locator('[data-pr-guess="consequenceBad"]').waitFor({state:'hidden'});
    await undo(); await card.locator('[data-pr-guess="consequenceBad"]').waitFor();
    assert.match(await card.innerText(),/how bad 0\/10/);
    assert.deepEqual(errors,[]);
    console.log('Separate totals and offline confirmation, edit and Undo passed');
  } finally { await browser.close(); }
}
review();
phone().catch(e=>{console.error(e);process.exitCode=1;});
