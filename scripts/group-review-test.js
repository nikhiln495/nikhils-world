// Group review uses invented entries, local Google fakes and intercepted app storage.
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const {openPage}=require('./p1-check'), {base}=require('./p1-fixtures'), G=require('./google-fake');
const now='2026-12-24T11:30:00', until=Date.parse('2027-01-02T00:00:00Z');
const header=[...G.LEDGER_HEAD,'Recurrence_Or_Dependency','Pin'];
const step=(text,more={})=>{
  const r={Done:false,Parent_Task:'TEST clay',Step_Action:text,Step_Num:1,Domain:'Home',Bucket:G.LATER,...more};
  return header.map(k=>r[k]??'');
};
const ledger=[header,step('TEST sand',{Deadline:'2026-12-16',Comments:'TEST leave this intact'}),
  step('TEST fire',{Step_Num:2,Deadline:'2026-12-17'}),step('TEST paint'),step('TEST paint',{Step_Num:3}),
  step('TEST paint',{Deadline:'2026-12-28'}),step('TEST paint',{Domain:'Work',Parent_Task:'TEST studio'}),
  step('Agent: TEST question'),step('Check row 12 of the private log'),step('TEST old',{Bucket:'8. DROPPED'}),
  step('TEST protected',{Deadline:'2026-12-10',Pin:'yes'}),step('TEST repeat',{Deadline:'2026-12-10',Recurrence_Or_Dependency:'weekly'}),
  step('TEST complete',{Deadline:'2026-12-10',Done:true}),step('TEST porch',{Parent_Task:'TEST yard',Deadline:'2026-12-01'})];
const google=G.makeGoogle({sheet:{Ledger:ledger,Rules:G.RULES_ROWS}});
const sheet=google.sheets.Ledger, bucket=header.indexOf('Bucket'), deadline=header.indexOf('Deadline');
const quotes=['TEST four pots','TEST four pots','TEST spare brush','System note: TEST retry','TEST overdue notes','TEST private: never surfaced'];
const log=quotes.map((quote,i)=>['2026-12-20 10:00:00','TEST note','','task',quote,'','low','check','','','fixture-'+i,
  JSON.stringify({u:{own:i!==2},it:i===4?{deadline_quote:'TEST date',deadline:'2026-12-12'}:{}})]);
const logRows=log.map((r,i)=>({row:i+2,id:'check:'+crypto.createHash('sha256').update(r[10]).digest('hex').slice(0,12),until}));
log[5][10]='moved';
let reads=0;
async function route(r,url){
  const u=new URL(url);
  const reply=async json=>{await r.fulfill({status:200,json,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*'}});return true;};
  if(r.request().method()==='OPTIONS') return google.handler(r,url);
  if(u.searchParams.get('q')?.includes('NW Consolidator log')) return reply({files:[{id:'log',shared:false}]});
  if(u.pathname.includes('/log/values:batchGet')){
    reads++;
    return reply({valueRanges:u.searchParams.getAll('ranges').map(s=>({values:[log[+s.match(/\d+/)[0]-2]]}))});
  }
  return google.handler(r,url);
}
const data={...base(),'brief:today':JSON.stringify({day:'2026-12-24',at:new Date(now).toISOString(),lines:[],logRows,
  asks:[{id:'cost',need:1,until,k:'Answer',t:'TEST renewal due today',taps:['yes','no']}]})};
const fakeFirestore=Object.fromEntries(Object.entries(data).map(([key,value])=>[key.replace(/[:/\\.#$\[\]]/g,'_'),{key,value}]));
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
(async()=>{
  const ctx=await openPage({now,token:true,google:route,fakeFirestore,device:{__nw_ledger_link:JSON.stringify('https://docs.google.com/spreadsheets/d/'+G.SHEET_ID+'/edit')}});
  const p=ctx.page, root=p.locator('[data-private-log]'), brief=p.locator('[data-nw-brief]'), tidy=root.locator('[data-tidy]');
  const group=s=>tidy.locator('[data-tidy-group]').filter({hasText:s});
  const rows=g=>g.locator('[data-tidy-row]');
  const countWrites=()=>google.calls.filter(c=>c.url.endsWith('values:batchUpdate')).length;
  try{
    p.setDefaultTimeout(14000);
    await brief.getByText('TEST renewal due today').waitFor();
    assert.equal(reads,0);
    assert.doesNotMatch(await brief.innerText(),/TEST sand|TEST four pots|Check row/);
    await root.locator('summary').click();
    const old=group('Ledger · More than'), dup=group('Ledger · Extra copies');
    await old.waitFor();
    assert.equal(await tidy.getByRole('button',{name:/Close group/}).count(),0);
    await old.locator('button').first().click();
    assert.equal(await rows(old).count(),2);
    assert.match(await old.innerText(),/TEST sand[\s\S]*TEST porch/);
    assert.doesNotMatch(await old.innerText(),/repeat|protected|complete|TEST fire/);
    await dup.locator('button').first().click();
    assert.match(await dup.innerText(),/row 5[\s\S]*Keeping row 4/);
    assert.equal(await rows(dup).count(),1);
    assert.equal(await group('Ledger · Another speaker').count(),1);
    assert.equal(await group('Ledger · Inbox instructions').count(),1);
    assert.equal(countWrites(),0);
    // A date edit in another tab invalidates the entire preview.
    sheet[1][deadline]='2026-12-30';
    await btn(old,'Close group · 2').click();
    await p.getByText(/The group changed/).waitFor();
    assert.equal(countWrites(),0);
    sheet[1][deadline]='2026-12-16';
    await p.evaluate(()=>nwLedgerLoad({force:true}));
    await old.locator('button').first().click();
    await btn(old,'Close group · 2').click();
    await old.waitFor({state:'detached'});
    assert.equal(countWrites(),1);
    const expected=structuredClone(ledger);
    expected[1][bucket]=expected[13][bucket]='8. DROPPED';
    assert.deepEqual(sheet,expected);
    await btn(tidy,'Undo group').click();
    await btn(tidy,'Undo group').waitFor({state:'detached'});
    assert.deepEqual(sheet,ledger);
    await btn(tidy,'Review log groups').click();
    const other=group('Log · Another speaker');
    await other.locator('button').first().click();
    assert.match(await other.innerText(),/TEST spare brush/);
    for (const s of ['Log · More than','Log · Extra copies','Log · Inbox instructions']) assert.equal(await group(s).count(),1);
    assert.equal(reads,1);
    assert.doesNotMatch(await tidy.innerText(),/never surfaced/);
    const script=group('Log · Inbox instructions');
    await script.locator('button').first().click();
    log[3][7]='filed';
    await btn(script,'Close group · 1').click();
    await script.waitFor({state:'detached'});
    await tidy.getByText(/Check the changed list/).waitFor();
    await btn(other,'Close group · 1').click();
    await other.waitFor({state:'detached'});
    const saved=()=>p.evaluate(()=>JSON.parse(window.__fakeDocs.get('brief_answers').value).entries.filter(x=>!x.deleted));
    assert.deepEqual((await saved()).map(x=>[x.item,x.answer]),[[logRows[2].id,'seen']]);
    await p.waitForTimeout(800);
    await btn(p.locator('[data-nw-savedbar]'),'Undo').click();
    await other.waitFor();
    assert.equal((await saved()).length,0);
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify([...window.__fakeDocs.values()])),/TEST spare brush|TEST four pots|TEST sand|TEST leave this/);
    assert.equal(countWrites(),2);
    assert.deepEqual(ctx.errors.filter(e=>!/Failed to load resource|net::ERR/.test(e)),[]);
    console.log('PASS full previews, changed group, exact Ledger cells, private log checks, protected rows and both Undo paths');
  }catch(e){
    console.log(ctx.errors.slice(0,3),(await brief.innerText({timeout:300}).catch(()=>'' )).slice(-950));
    throw e;
  }finally{await ctx.browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
