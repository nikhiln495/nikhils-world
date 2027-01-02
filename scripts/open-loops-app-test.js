// Invented loop thread, no network or live identifiers.
const assert = require('node:assert/strict');
const {openPage} = require('./p1-check');
const G = require('./google-fake'), F = require('./p1-fixtures');
const title = ['AI: open loops (rolling thread)','AI: open loops to work on'];
const data = ['UPDATES START BELOW THIS LINE\nUPDATE 2026-11-30 09:00 IST · Gemini\n'+
  ['TEST paper','TEST ink','TEST clay'].map((s,i) => 'LOOP: "'+s+'" | https://example.org/\nSTATUS: '+(i===2?'DONE':'READY FOR ME')+
    '\nRESULT: TEST private '+i+'\n\nSecond paragraph\nLEFT FOR ME: TEST check '+i+' · '+(i+1)+' min\n'+(i===1?'TIME: 2026-11-30 18:00 IST\n':'')+'NEXT AI: none\n').join('')+'END OF UPDATE','Nothing urgent'];
const names = ['thread','queue'], revision = [1,1];
const fake = G.makeGoogle({doc:{title:'Brain Dump Nov 2026',paras:[]}});
let shared = false, issue = '', workReads = 0;
async function google(route,url) {
  const r = route.request(), u = new URL(url);
  const ok = json => route.fulfill({status:200,json,headers:{'access-control-allow-origin':'*'}});
  if (r.method()==='OPTIONS') return fake.handler(route,url);
  if (u.searchParams.get('q')?.includes('NW Consolidator log')) {
    assert.ok(u.searchParams.get('q').includes("'me' in owners"));
    await ok({files:[{id:'status',shared:false}]}); return true;
  }
  if (u.pathname.includes('/spreadsheets/status/')) {
    const range=u.searchParams.get('ranges'), key='work:status';
    const status={count:2,doc:issue?'':'restricted',issue,held:[55]};
    const values=range==='State!A2:A' ? [['other'],[key]] : range==='State!A3:E3' ? [[key,'','','',JSON.stringify(status)]] : [];
    await ok({valueRanges:[{values}]}); return true;
  }
  if (u.pathname.includes('/documents/restricted')) workReads++;
  const file = title.findIndex(n => u.searchParams.get('q')?.includes(n));
  if (file >= 0) {
    await ok({files:[{name:title[file],id:names[file],ownedByMe:true,shared,mimeType:'application/vnd.google-apps.document'}]}); return true;
  }
  const i = names.findIndex(n => u.pathname.startsWith('/v1/documents/'+n));
  if (i<0) return fake.handler(route,url);
  if (r.method()==='GET') {
    await ok({revisionId:String(revision[i]),body:{content:[{startIndex:1,endIndex:data[i].length+2,paragraph:{elements:[{textRun:{content:data[i]+'\n'}}]}}]}});
  } else {
    const body = r.postDataJSON();
    assert.equal(body.writeControl.requiredRevisionId,String(revision[i]++));
    for (const {insertText:t,deleteContentRange:d} of body.requests) {
      const pos = (t ? t.location.index : d.range.startIndex)-1;
      data[i]=data[i].slice(0,pos)+(t ? t.text : '')+data[i].slice(t ? pos : d.range.endIndex-1);
    }
    await ok({});
  }
  return true;
}
const docs = Object.fromEntries(Object.entries({...F.base(),'brief:today':{day:'2026-11-30',lines:[],workCount:2,loops:[{id:'thread',status:'STALE',at:0}]}}).map(([key,v]) =>
  [key.replace(/[:/.#$[\]]/g,'_'),{key,value:typeof v==='string'?v:JSON.stringify(v),updatedAt:new Date(1000)}]));
const button = (p,name) => p.getByRole('button',{name,exact:true});
(async () => {
  const ctx=await openPage({now:'2026-11-30T10:00:00',token:true,google,fakeFirestore:docs,proxy:async () => ({status:200,json:{
    usage:{input_tokens:100,output_tokens:10},content:[{type:'text',text:'TEST quick answer'}],stop_reason:'end_turn'}})});
  const p=ctx.page, loops=p.locator('[data-open-loops]'), original=data[0];
  try {
    p.setDefaultTimeout(12000);
    await loops.getByText(/TEST check 1/).waitFor();
    assert.doesNotMatch(await loops.innerText(),/TEST check 0/);
    await loops.locator('button').first().click();
    const link=loops.getByRole('link',{name:'Work: 2 in your UAF list'});
    await link.waitFor();
    assert.ok((await link.getAttribute('href')).endsWith('/restricted/edit'));
    await loops.getByText(/Work items kept here/).click();
    await loops.getByText('Work item kept here: Ledger row 55').waitFor();
    issue='sharing';
    await button(loops,'Refresh').click();
    await loops.getByText(/Check the owner and sharing/).waitFor();
    await link.waitFor({state:'detached'});
    issue='';
    await button(loops,'Refresh').click();
    await link.waitFor();
    assert.equal(workReads,0);
    for(const fields of [{work:true},{tag:'work:'},{tags:['work:']},{text:'task: work: TEST need this asap'}])
      assert.equal(await p.evaluate(f=>window.nwopNow({text:'TEST need this asap',at:new Date().toISOString(),...f}),fields),false);
    const item=loops.locator('article').first();
    await button(item,'Reply').click();
    await item.getByLabel('Reply to update').fill('TEST reply');
    await button(item,'Send reply').click();
    await item.getByText(/Reply TEST reply/).waitFor();
    assert.match(data[0],/TEST reply .+\nLOOP: "TEST ink"/);
    await button(item,'Undo').click();
    await item.getByText(/Reply TEST reply/).waitFor({state:'detached'});
    assert.equal(data[0],original);
    for (const name of ["That's it",'Keep going','Drop it']) {
      await button(item,name).click();
      await button(item,'Undo').click();
      await button(item,'Undo').waitFor({state:'detached'});
      assert.equal(data[0],original);
    }
    shared=true;
    await button(item,'Keep going').click();
    await loops.getByText(/changes waiting/).waitFor();
    assert.equal(data[0],original);
    shared=false;
    await button(loops,'Refresh').click();
    await item.getByText('Keep going',{exact:true}).first().waitFor();
    await button(item,'Undo').waitFor();
    assert.match(data[0],/Keep going/);
    await p.evaluate(() => Object.defineProperty(window,'LanguageModel',{value:undefined,configurable:true}));
    await button(p,'Dump').last().click();
    const panel = p.locator('[data-nw-dump]');
    await panel.getByLabel('Brain Dump text').fill('TEST compare the paper weights asap');
    await button(panel,'Send').click();
    await panel.getByText(/TEST quick answer/).waitFor();
    await panel.getByText(/Sent to the urgent queue/).waitFor();
    assert.match(data[1],/^URGENT \| .+ \|  \| TEST compare the paper weights asap \| /);
    assert.doesNotMatch(await p.evaluate(() => JSON.stringify([...window.__fakeDocs.values()])),/TEST private|TEST reply|TEST quick answer|restricted|Ledger row 55|work:status/);
    await p.context().setOffline(true);
    await p.evaluate(() => window.dispatchEvent(new Event('online')));
    assert.ok(await p.evaluate(() => window.storage.dev.getItem('__nw_cache:loops').includes('TEST private')));
    assert.deepEqual(ctx.errors.filter(e=>!/Failed to load resource|net::ERR/.test(e)),[]);
    console.log('PASS private results, deadlines, replies, Undo, safe retries, instant answer, queue and local cache');
  } catch(e) {
    console.log(ctx.errors.slice(-3),await loops.innerText({timeout:500}).catch(()=>''),await p.locator('[data-nw-dump]').innerText({timeout:500}).then(t=>t.slice(-360)).catch(()=>''));
    throw e;
  } finally { await ctx.browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
