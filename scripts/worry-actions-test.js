// Optional responses in Dump. Invented entries and intercepted requests only.
const assert = require('node:assert/strict');
const { openPage } = require('./p1-check');
const F = require('./p1-fixtures');
const G = require('./google-fake');
const now = '2026-11-30T10:00:00';
const docs = obj => Object.fromEntries(Object.entries({...F.base(),...obj}).map(([key,v]) =>
  [key.replace(/[:/.#$[\]]/g,'_'),{key,value:typeof v === 'string' ? v : JSON.stringify(v),updatedAt:new Date(1000)}]));
const btn = (p,name) => p.getByRole('button',{name,exact:true});
const dump = p => p.locator('[data-nw-dump]');
const action = p => dump(p).locator('[data-nw-action]').first();
const capture = (p,t) => dump(p).locator('[data-nw-capture]').filter({hasText:t}).first();
const text = p => dump(p).getByLabel('Brain Dump text');
const response = p => dump(p).getByLabel('What did you do about your worries?');
const cloud = (p,key) => p.evaluate(k => JSON.parse(window.__fakeDocs.get(k)?.value || '{}'),key);
const current = p => p.evaluate(() => window.nwBrainDump.captures());
const match = (action,worry,confidence='certain') => ({action,worry,confidence});
const reply = matches => ({status:200,json:{usage:{input_tokens:130,output_tokens:40},
  content:[{type:'text',text:JSON.stringify({matches})}],stop_reason:'end_turn'}});
const undo = async p => {
  const bar = p.locator('[data-nw-savedbar]').last();
  await p.waitForTimeout(800);
  await btn(bar,'Undo').click();
  await btn(bar,'OK').waitFor();
  assert.doesNotMatch(await bar.innerText(),/Could not/);
};
async function test(label,opts,run) {
  console.log(label);
  const ctx = await openPage({now,fakeFirestore:docs({}),...opts}), p = ctx.page;
  p.setDefaultTimeout(12000);
  try {
    await p.evaluate(() => { Object.defineProperty(window,'LanguageModel',{value:undefined,configurable:true}); });
    await btn(p,'Dump').last().click();
    await dump(p).locator('[data-nw-wide]').click();
    await response(p).waitFor();
    await run(p,ctx);
    assert.deepEqual(ctx.errors.filter(e => !/Failed to load resource|net::ERR/.test(e)),[]);
    console.log('  ✓',label);
  } catch(e) {
    console.log(ctx.errors.slice(0,3), (await dump(p).innerText().catch(() => '')).slice(0,1200));
    throw e;
  } finally { await ctx.browser.close(); }
}
async function across() {
  const sent = ['worry: TEST wind through skylight','worry: TEST dripping skylight','worry: TEST kettle - DONE'];
  const old = {id:'test-roof',at:'2026-06-04T09:00:00Z',tag:'worry:',status:'sent',
    sentParas:sent,text:sent.map(x => x.slice(7)).join('\n'),sentDoc:{id:'FAKE_DOC_ID_0123456789',title:'Brain Dump Nov 2026'}};
  const google = G.makeGoogle({doc:{title:'Brain Dump Nov 2026',paras:[{text:'Sunday, Nov 29, 2026',style:'HEADING_1'},...sent.map(text => ({text}))]}});
  const paras = () => google.doc.paras.map(p => p.text);
  const block = '  TEST sealed  both skylights!  \n\nTEST put it away.  ';
  await test('One request, earlier and new lines, exact text, past addressed line, guess correction, Doc edits and Undo',{
    token:true,google:google.handler,fakeFirestore:docs({'dump:captures:2026_06':{month:'2026_06',entries:[old]}}),
    proxy:async body => {
      const {worries} = JSON.parse(body.messages[0].content);
      const find = s => worries.findIndex(w => w.text.includes(s));
      return reply([match(0,find('wind')),match(0,find('dripping')),match(0,find('rain')),match(0,find('rain')),
        match(1,find('porch'),'guess'),match(17,find('mittens')),match(1,888)]);
    }
  },async (p,ctx) => {
    await text(p).fill('TEST rain through skylight\nTEST missing mittens\nTEST cold porch - ADDRESSED');
    await btn(dump(p),'worry:').click();
    await response(p).fill(block);
    await btn(dump(p),'Send').click();
    await action(p).getByText('4 worries addressed',{exact:true}).waitFor();
    const call = ctx.proxyCalls[0];
    assert.equal(ctx.proxyCalls.length,1);
    assert.match(call.model,/^claude-haiku-4-5/);
    assert.equal(call.output_config.format.type,'json_schema');
    assert.ok(!call.output_config.effort && !call.tool_choice);
    const payload = JSON.parse(call.messages[0].content);
    assert.equal(payload.worries.length,6);
    assert.deepEqual(payload.worries.filter(w => w.closed).map(w => w.text),['TEST kettle - DONE','TEST cold porch - ADDRESSED']);
    assert.equal(await action(p).locator('[data-nw-action-original]').textContent(),block);
    const log = (await cloud(p,'practice_asks_2026_11_30')).entries.find(x => x.kind === 'worry-actions');
    assert.equal(log.prompt + log.text + log.words,'');
    assert.equal(log.usage.input_tokens,130);
    assert.equal(await p.evaluate(r => window.nwClaudeCost([r]).total.usd,log),0.00033);
    const older = capture(p,'TEST wind');
    const newer = capture(p,'TEST rain');
    assert.equal(await older.locator('[data-nw-worry-reply]').count(),2);
    const words = 'TEST sealed  both skylights!';
    const touched = () => paras().filter(t => t.includes(words) && t.endsWith(' - ADDRESSED'));
    assert.equal(touched().length,3,JSON.stringify(paras()));
    assert.ok(paras().includes(sent[2]));
    const guessed = newer.locator('[data-nw-worry-reply]').filter({hasText:'put it away'});
    await guessed.getByText('guess',{exact:true}).waitFor();
    assert.ok(paras().some(t => t.includes('porch — TEST put it away.') && t.endsWith(' - ADDRESSED') && t.split('ADDRESSED').length === 2));
    await btn(guessed,'Change worry').click();
    await guessed.locator('[data-nw-worry-options] button').filter({hasText:'mittens'}).click();
    await guessed.getByText('guess',{exact:true}).waitFor({state:'hidden'});
    await newer.locator('[data-nw-doc-edit]').filter({hasText:'Doc changed too'}).waitFor();
    assert.ok(paras().some(t => t.includes('porch (') && t.endsWith(' - ADDRESSED')));
    assert.ok(paras().some(t => t.includes('mittens — TEST put it away.') && t.endsWith(' - ADDRESSED')));
    await undo(p);
    await guessed.getByText('guess',{exact:true}).waitFor();
    await btn(guessed,'Undo match').click();
    await guessed.waitFor({state:'detached'});
    await newer.locator('[data-nw-doc-edit]').filter({hasText:'Doc changed too'}).waitFor();
    assert.ok((await current(p)).at(-1).text.endsWith('TEST cold porch - ADDRESSED'));
    await undo(p);
    await btn(newer,'Mark as addressed: TEST missing mittens').waitFor();
    const line = newer.locator('[data-nw-worry-reply]').filter({hasText:'TEST rain'});
    await btn(line,'Edit response').click();
    await line.getByLabel('Edit response').fill('TEST replaced the latch.');
    await btn(line,'Save response').click();
    await btn(line,'Save response').waitFor({state:'detached'});
    await line.getByText('TEST replaced the latch.').waitFor();
    await newer.locator('[data-nw-doc-edit]').filter({hasText:'Doc changed too'}).waitFor();
    assert.equal(touched().length,2);
    await undo(p);
    assert.equal(touched().length,3);
    await btn(line,'Undo match').click();
    await line.waitFor({state:'detached'});
    await newer.locator('[data-nw-doc-edit]').filter({hasText:'Doc changed too'}).waitFor();
    await btn(newer,'Mark as addressed: TEST rain through skylight').waitFor();
    await undo(p);
    assert.equal(touched().length,3);
    assert.equal(ctx.proxyCalls.length,1);
    await p.evaluate(() => Object.defineProperty(window,'LanguageModel',{value:{
      availability:async () => 'available',
      create:async () => ({prompt:async value => {
        const worries = JSON.parse(value).worries;
        window.testBrowserCalls = (window.testBrowserCalls || 0) + 1;
        return JSON.stringify({matches:[{action:0,worry:worries.find(w => w.text.includes('porch')).worry,confidence:'certain'}]});
      },destroy(){} })
    }}));
    const before = paras();
    await response(p).fill('TEST insulated the entrance.');
    await btn(dump(p),'Send').click();
    await action(p).getByText('1 worry addressed',{exact:true}).waitFor();
    assert.equal(await p.evaluate(() => window.testBrowserCalls),1);
    assert.equal(ctx.proxyCalls.length,1);
    assert.ok(paras().some(t => t.includes('porch — TEST put it away. — TEST insulated the entrance.') && t.endsWith(' - ADDRESSED')));
    await undo(p);
    assert.deepEqual(paras(),before);
  });
}
const online = p => p.evaluate(() => {window.__offline = false; window.dispatchEvent(new Event('online'));});
async function retry() {
  let tries = 0;
  await test('Offline across reload, temporary error, retry, action-only and cancelled queue',{
    offline:true,proxy:async () => ++tries === 1 ? {status:503,json:{error:{message:'TEST unavailable'}}} : reply([match(0,tries === 2 ? 0 : 1),match(1,0)])
  },async (p,ctx) => {
    const raw = 'TEST braced the trellis.\n  TEST tied the vines.';
    await text(p).fill('TEST vines falling down\nTEST grass too high');
    await btn(dump(p),'worry:').click();
    await response(p).fill(raw);
    await btn(dump(p),'Send').click();
    await action(p).getByText(/Waiting to match/).waitFor();
    assert.equal(ctx.proxyCalls.length,0);
    assert.match(await p.locator('[data-nw-savedbar]').last().innerText(),/on this device/i);
    await p.evaluate(() => window.storage.dev.flushed());
    await p.reload();
    await p.locator("nav button:visible").first().waitFor({timeout:60000});
    await btn(p,"Dump").last().waitFor({timeout:60000});
    await p.evaluate(() => { Object.defineProperty(window,'LanguageModel',{value:undefined,configurable:true}); });
    await btn(p,'Dump').last().click();
    await dump(p).locator('[data-nw-wide]').click();
    await action(p).getByText(/Waiting to match/).waitFor();
    assert.equal(await action(p).locator('[data-nw-action-original]').textContent(),raw);
    await online(p);
    await action(p).getByText(/TEST unavailable/).waitFor();
    assert.equal(ctx.proxyCalls.length,1);
    assert.equal((await current(p))[0].text,'TEST vines falling down\nTEST grass too high');
    await online(p);
    await action(p).getByText('1 worry addressed',{exact:true}).waitFor();
    assert.equal((await current(p))[0].worryReplies[0].text,raw);
    await online(p);
    await btn(action(p),'Edit block').click();
    await action(p).getByLabel('Response note').fill('TEST check hedge');
    await btn(action(p),'Save changes').click();
    await btn(action(p),'Save changes').waitFor({state:'detached'});
    await action(p).getByText(/TEST check hedge/).waitFor();
    await undo(p);
    await action(p).getByText(/TEST check hedge/).waitFor({state:'hidden'});
    assert.equal(ctx.proxyCalls.length,2);
    await p.evaluate(() => {window.__offline = true; window.dispatchEvent(new Event('offline'));});
    await response(p).fill('TEST trimmed the grass.');
    await btn(dump(p),'Send').click();
    await action(p).getByText(/Waiting to match/).waitFor();
    await undo(p);
    await action(p).getByText('1 worry addressed',{exact:true}).waitFor();
    await online(p);
    await p.waitForTimeout(500);
    assert.equal(ctx.proxyCalls.length,2);
    await response(p).fill('TEST trimmed the grass.');
    await btn(dump(p),'Send').click();
    await action(p).locator('[data-nw-action-original]').filter({hasText:/^TEST trimmed the grass[.]$/}).waitFor();
    await action(p).getByText('1 worry addressed',{exact:true}).waitFor();
    assert.equal(ctx.proxyCalls.length,3);
    assert.equal((await current(p))[0].worryReplies.length,2);
    await undo(p);
    const [back] = await current(p);
    assert.equal(back.worryReplies.length,1);
    assert.ok(back.text.endsWith('TEST grass too high'));
  });
}
async function controls() {
  const lines = Array.from({length:26},(_,i) => 'TEST lantern '+(i+1));
  const active = {id:'test-lamps',at:'2026-11-10T10:00:00Z',tag:'worry:',text:lines.join('\n'),status:'sent'};
  const privateEntry = {...active,id:'test-cove',text:'TEST confidential cove',tag:'confidential: worry:'};
  const fixture = docs({'dump:captures:2026_11':{month:'2026_11',entries:[
    active,{...active,id:'test-copy',text:lines[0]},{...active,id:'test-removed',text:'TEST deleted',deleted:true},
    {...active,id:'test-group',text:'TEST north light\nand south light',taskSplit:'one'},
    {...active,id:'test-item',text:'TEST rewire',tag:'task: worry:'},
  ]}});
  const secret = 'TEST quiet cove.';
  await test('Many buttons, ambiguity, invalid index, budget, privacy and save failure',{
    fakeFirestore:fixture,device:{__nw_dump_queue:JSON.stringify([privateEntry])},
    proxy:async () => reply([match(0,0),match(1,1,'guess'),match(1,2,'guess'),match(2,9999)])
  },async (p,ctx) => {
    const row = capture(p,'TEST lantern 26');
    const expand = btn(row,'Mark as addressed (26 open)');
    await expand.click();
    assert.equal(await row.getByRole('button',{name:/^Mark as addressed:/}).count(),26);
    await btn(row,'Mark as addressed: TEST lantern 26').click();
    await row.getByText('Addressed: TEST lantern 26',{exact:true}).waitFor();
    await undo(p);
    await response(p).fill('TEST adjusted bulb. TEST plugged it in. TEST replaced bulb.');
    await btn(dump(p),'Send').click();
    await action(p).getByText('3 worries addressed',{exact:true}).waitFor();
    const sent = JSON.parse(ctx.proxyCalls[0].messages[0].content);
    assert.equal(sent.worries.length,28);
    assert.equal(sent.worries.at(-1).text,'TEST north light\nand south light');
    assert.doesNotMatch(JSON.stringify(sent),/cove|deleted|rewire/);
    assert.deepEqual((await current(p)).find(c => c.id === 'test-lamps').worryReplies.map(r => [r.i,r.guess]),[[0,true],[1,true]]);
    assert.equal(await action(p).locator('summary').filter({hasText:'guess'}).count(),3);
    await undo(p);
    assert.equal((await current(p)).find(c => c.id === 'test-lamps').text,active.text);
    await btn(dump(p),'confidential:').click();
    await response(p).fill(secret);
    await btn(dump(p),'Send').click();
    await action(p).getByText('1 worry addressed',{exact:true}).waitFor();
    assert.equal(ctx.proxyCalls.length,1);
    assert.equal((await current(p)).find(c => c.id === 'test-cove').worryReplies[0].text,secret);
    assert.ok(!await p.evaluate(t => JSON.stringify([...window.__fakeDocs.values()]).includes(t),secret));
    await p.evaluate(async () => {
      await window.storage.set('practice:asks:2026_11_30',JSON.stringify({entries:[{id:'test-limit',usage:{output_tokens:500000}}]}));
    });
    await response(p).fill('TEST moved the lamps.');
    await btn(dump(p),'Send').click();
    await action(p).getByText(/monthly AI budget/).waitFor();
    assert.equal(ctx.proxyCalls.length,1);
    await p.evaluate(() => {
      const set = window.storage.set;
      window.storage.set = (k,v) => k.startsWith('practice:worry-actions:') ? Promise.resolve(false) : set(k,v);
    });
    await response(p).fill('TEST switched off the timer.');
    await btn(dump(p),'Send').click();
    await dump(p).getByText(/Could not store the response/).waitFor();
    assert.equal(await response(p).inputValue(),'TEST switched off the timer.');
    assert.equal(ctx.proxyCalls.length,1);
  });
}
async function scoped() {
  const entries = ['TEST canvas leak - ADDRESSED\nTEST broken zipper','TEST spare tire'].map((text,i) =>
    ({text,tag:'worry:',id:'scope-'+i,at:'2026-11-28T11:00:00Z',status:'sent'}));
  const draft = {text:'TEST earlier draft',confidential:false};
  await test('Responses under a batch keep guesses here, allow certain matches elsewhere and preserve a separate draft',{
    fakeFirestore:docs({'dump:captures:2026_11':{month:'2026_11',entries}}),
    device:{'__nw_dev_draft:dump-response':JSON.stringify(draft)},
    proxy:async body => {
      const {worries} = JSON.parse(body.messages[0].content);
      assert.deepEqual(worries.map(w=>w.preferred),[true,true,false]);
      return reply([match(0,2,'guess'),match(1,2)]);
    }
  },async (p,ctx)=>{
    assert.equal(await response(p).inputValue(),draft.text);
    await dump(p).locator('[data-nw-wide]').click();
    assert.equal(await response(p).count(),0);
    assert.equal(await dump(p).locator('[data-nw-entry-response]').count(),2);
    const row = capture(p,'canvas leak');
    await btn(row,'What did you do about this?').click();
    const box = row.getByLabel('Response to this worry entry');
    await box.fill('TEST patched canvas.');
    await p.evaluate(()=>{ window.SpeechRecognition=class {
      start(){ this.onresult({resultIndex:0,results:[{0:{transcript:'TEST replaced the tire.'},isFinal:true}]}); }
      stop(){ this.onend(); }
    }; });
    await btn(row,'Record').click(); await btn(row,'Stop recording').click();
    assert.equal(await box.inputValue(),'TEST patched canvas. TEST replaced the tire.');
    await btn(row,'Save response').click();
    await action(p).getByText('2 worries addressed',{exact:true}).waitFor();
    const all=await current(p);
    const first=all.find(c=>c.id==='scope-0').worryReplies[0];
    assert.equal(first.guess,true); assert.equal(first.i,0); assert.equal(first.text,'TEST patched canvas.');
    assert.equal(all.find(c=>c.id==='scope-1').worryReplies[0].text,'TEST replaced the tire.');
    assert.equal(ctx.proxyCalls.length,1);
    await undo(p);
    assert.equal((await current(p)).find(c=>c.id==='scope-0').text,entries[0].text);
    await dump(p).locator('[data-nw-wide]').click();
    assert.equal(await response(p).inputValue(),draft.text);
  });
}
(async () => {
  for (const fn of [across,retry,controls,scoped]) if (!process.argv[2] || process.argv[2] === fn.name) await fn();
})().catch(e => { console.error(e); process.exitCode = 1; });
