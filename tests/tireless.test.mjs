import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {control,engine,home,pulseAll,read,save} from '../state.mjs'
import {describe,chromiumRun,host,validate} from '../web.mjs'
import {context,snapshot} from '../workspace.mjs'
import {trimBank} from '../engineering.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-tireless-'));t.after(()=>{fs.rmSync(home(d),{recursive:true,force:true});fs.rmSync(d,{recursive:true,force:true})});return d}
test('every start needs the session model and a focus, and never reuses the last ones',t=>{
  const d=temp(t),root=home(d)
  save(root+'/profile.json',{model:'old/model',focus:'old focus',dailyCalls:40,intervalSeconds:300,runSeconds:600})
  assert.throws(()=>control(d,{action:'team',focus:'chat'}),/Pick a model/)
  assert.throws(()=>control(d,{action:'team',model:'a/b#medium',focus:'  '}),/Describe the goal/)
  assert.equal(read(root+'/profile.json').model,'old/model')
  assert.throws(()=>control(d,{action:'finish'}),/Start or resume/)
})
test('supervision reaches every started project and yields to an open dashboard',t=>{
  const d=temp(t),root=home(d)
  save(root+'/profile.json',{directory:d,model:'a/b',focus:'x'});save(root+'/lock.json',{pid:process.pid})
  const old={mode:'team',owner:'dash',epoch:'e',beat:Date.now()-2000}
  save(root+'/control.json',old)
  assert.ok(pulseAll('desktop:1').includes(d));assert.equal(read(root+'/control.json').owner,'dash')
  save(root+'/control.json',{...old,beat:Date.now()-7000})
  pulseAll('desktop:1');assert.equal(read(root+'/control.json').owner,'desktop:1')
  assert.equal(control(d,{action:'pulse',owner:'dash',viewer:true}).other,undefined)
  assert.equal(read(root+'/control.json').owner,'dash');assert.ok(read(root+'/control.json').viewer)
  save(root+'/control.json',{...old,mode:'stopped',beat:1})
  assert.ok(!pulseAll('desktop:1').includes(d));assert.equal(read(root+'/control.json').beat,1)
})
test('a signed-in test follows links, reloads and unique records, in Chromium and in a staged tab',async t=>{
  const d=temp(t),browser=await chromium.launch(),items=[]
  const app=http.createServer(async(req,res)=>{
    const page=x=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>t</title>'+x)}
    if(req.url==='/login'){res.setHeader('set-cookie','sid=ok; Path=/; HttpOnly');return res.end('{}')}
    if(req.headers.cookie?.includes('sid=ok')!==true){res.statusCode=401;return page('no')}
    if(req.method==='POST'){let b='';for await(const c of req)b+=c;if(req.headers.origin!=='http://'+req.headers.host){res.statusCode=403;return res.end()}items.push(new URLSearchParams(b).get('n'));res.writeHead(303,{location:'http://'+req.headers.host+'/list'});return res.end()}
    if(req.url==='/list')return page('<ul>'+items.map(x=>'<li>'+x+'</li>').join('')+'</ul><a href="/">Back home</a>')
    if(req.url==='/missing'){res.statusCode=404;return page('<h1>Not found</h1>')}
    if(req.url==='/broken'){res.statusCode=500;return page('broken')}
    page('<form method="post"><label>Name <input name="n"></label><button>Save</button></form>')
  })
  await new Promise(r=>app.listen(0,'127.0.0.1',r))
  t.after(async()=>{app.close();app.closeAllConnections();await browser.close()})
  const origin='http://127.0.0.1:'+app.address().port,profile={serve:['x'],login:{path:'/login'},stepSeconds:2}
  const good=validate({title:'save',steps:[{op:'fill',selector:'input:text("Name")',value:'QA {unique}'},{op:'click',selector:'button:text("Save")'},{op:'url',value:'/list'},{op:'text',selector:'li:text("QA {unique}")',value:'QA {unique}'},{op:'click',selector:'a:text("Back home")'},{op:'visible',selector:'form'}]})
  const bad={title:'broken',steps:[{op:'goto',selector:'html',value:'/broken'},{op:'visible',selector:'body'}]}
  const staged=async test=>{
    const h=await host(d,profile,test,null,origin),c=await browser.newContext(),p=await c.newPage()
    try{await p.goto(h.url);for(let i=0;i<80&&!h.receipt();i++)await wait(100);return h.receipt()}finally{await c.close();h.close()}
  }
  const h=await host(d,profile,null,null,origin)
  t.after(()=>h.close())
  const run=x=>chromiumRun(browser,h,x,d+'/x.png')
  const a=await run(good),b=await staged(good)
  assert.equal(a.ok,true,JSON.stringify(a));assert.deepEqual(b.checks,a.checks);assert.equal(new Set(items).size,2)
  assert.equal(a.checks[1].actual,'QA {unique}')
  const missing={title:'missing',steps:[{op:'goto',selector:'html',value:'/missing'},{op:'text',selector:'h1',value:'Not found'}]}
  assert.equal((await run(missing)).ok,true);assert.equal((await staged(missing)).ok,true)
  const back=validate({title:'back',viewport:'phone',steps:[{op:'goto',value:'/list'},{op:'url',value:'/list'},{op:'back'},{op:'visible',selector:'form'},{op:'fits',selector:'form'}]})
  assert.equal((await run(back)).ok,true);assert.equal((await staged(back)).ok,true)
  assert.throws(()=>validate({...back,viewport:'tv'}),/viewport/)
  // Enter presses links, and a test can return to an address it could not know.
  const page=await browser.newPage();await page.setContent('<button>Save</button><button style="opacity:0">Copy</button>')
  const {controls}=await page.evaluate(describe);await page.close()
  assert.match(controls[1],/not shown now/);assert.doesNotMatch(controls[0],/not shown/)
  const again=validate({title:'again',steps:[{op:'goto',value:'/list'},{op:'remember',value:'record'},{op:'enter',selector:'a:text("Back home")'},{op:'visible',selector:'form'},{op:'goto',value:'{record}'},{op:'url',value:'{record}'},{op:'url',value:'/list'},{op:'reload'},{op:'visible',selector:'a:text("Back home")'}]})
  const e=await run(again),g=await staged(again)
  assert.equal(e.ok,true,JSON.stringify(e));assert.equal(g.ok,true,JSON.stringify(g));assert.deepEqual(g.checks,e.checks)
  assert.throws(()=>validate({title:'x',steps:[{op:'goto',value:'{nowhere}'},{op:'visible',selector:'body'}]}),/remembered/)
  const x=await run(bad),y=await staged(bad)
  assert.deepEqual([x.ok,x.at,y.ok,y.at],[false,0,false,0])
  assert.throws(()=>validate({title:'x',steps:[{op:'goto',value:'//evil.example'},{op:'visible',selector:'body'}]}),/local path/)
})
test('files with credentials can run in the sandbox but never reach an agent',t=>{
  const d=temp(t)
  fs.writeFileSync(d+'/app.js','export const chat=1');fs.mkdirSync(d+'/[...path]');fs.writeFileSync(d+'/[...path]/route.js','export const chat=2');fs.writeFileSync(d+'/fixture.js','const password="local-fixture-only"');fs.writeFileSync(d+'/.env.local','A=1')
  const files=snapshot(d,d+'/../'+d.split('/').at(-1)+'-copy',[],true)
  t.after(()=>fs.rmSync(d+'-copy',{recursive:true,force:true}))
  assert.deepEqual(Object.keys(files),['[...path]/route.js','app.js','fixture.js'],'catch-all routes are kept')
  const seen=context(d,files,'chat',{files:['fixture.js']})
  assert.deepEqual(Object.keys(seen.excerpt).sort(),['[...path]/route.js','app.js']);assert.ok(!seen.paths.includes('fixture.js'))
})
test('versions are measured on one warm server, by kind of control and not by row',async t=>{
  const d=temp(t),browser=await chromium.launch(),rows={stable:5,work:1},asked=[]
  const servers={}
  for(const name of ['stable','work']){
    const s=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<!doctype html><meta name="viewport" content="width=device-width"><button class="new">New</button>'+'<a class="row" href="/x">Item</a>'.repeat(rows[name]++))})
    await new Promise(r=>s.listen(0,'127.0.0.1',r));servers[name]=s
  }
  t.after(async()=>{for(const s of Object.values(servers)){s.close();s.closeAllConnections()}await browser.close()})
  const {laboratory}=await import('../lab.mjs')
  for(const x of ['candidate','trial'])fs.mkdirSync(d+'/'+x)
  const pool={backend:async name=>{asked.push(name);return 'http://127.0.0.1:'+servers[name].address().port}}
  const lab=laboratory({run:d,root:d,profile:{serve:['x']},files:{},browser,pool,note(){}})
  const before=await lab.measure(d+'/candidate','before'),after=await lab.measure(d+'/trial','after')
  assert.deepEqual(asked,['work','work']);assert.equal(before.controls,2);assert.equal(after.controls,2)
})
test('the saved bank keeps fix tests longest',()=>{
  const bank=[{n:0},{n:1},{n:2,fix:true},{n:3},{n:4,fix:true}]
  assert.deepEqual(trimBank(bank,4).map(x=>x.n),[0,1,2,4]);assert.deepEqual(trimBank(bank,3).map(x=>x.n),[0,1,2])
})
test('the factory ships fixes by itself, builds a feature with a new file and waits for Ship',{timeout:180000},async t=>{
  const d=temp(t),demo=d+'/demo',plugin=d+'/plugin'
  fs.mkdirSync(plugin);fs.mkdirSync(demo);fs.mkdirSync(d+'/.local/share/software-factory/actors',{recursive:true})
  fs.writeFileSync(demo+'/calc.js',"const [a]=process.argv.slice(2)\nconsole.log(a==='two'?1:0)\n")
  fs.writeFileSync(demo+'/README.md','two prints 2, zero prints 0')
  const git=(...a)=>execFileSync('/usr/bin/git',a,{cwd:demo,encoding:'utf8'}).trim()
  git('init','-q','-b','main');git('config','user.name','T');git('config','user.email','t@example.invalid');git('add','.');git('commit','-qm','start')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub.mjs',`#!${process.execPath}
import fs from 'node:fs'
const a=process.argv,role=a[a.indexOf('--agent')+1].slice('factory-'.length),model=a[a.indexOf('-m')+1],input=JSON.parse(fs.readFileSync(a[a.lastIndexOf('-f')+1])),text=a.at(-1)
fs.appendFileSync(process.env.HOME+'/calls',JSON.stringify({role,model,focus:input.userFocus,told:text.includes('numbers must be right'),at:Date.now()})+'\\n')
const probe=(i,e)=>({title:i,input:i,expected:e,exit:0}),feature=input.plan?.kind==='feature'
const answer={scout:()=>input.explored?.length?{items:[],covered:true}:{items:[{title:'Two is wrong',kind:'bug',journey:'two prints 2',criteria:['two prints 2'],files:['calc.js']},{title:'Support triple',kind:'feature',journey:'triple prints 3',criteria:['triple prints 3'],files:['calc.js']}]},
 designer:()=>({primary:feature?probe('triple','3'):probe('two','2'),adjacent:probe('zero','0')}),
 builder:()=>feature?{summary:'Support triple',cause:'triple',edits:[{file:'calc.js',find:"const [a]",replace:"const {triple}=require('./triple.js')\\nconst [a]"},{file:'calc.js',find:"'two'?2:0",replace:"'two'?2:a==='triple'?triple():0"}],create:[{file:'triple.js',content:'exports.triple=()=>3'}]}:{summary:'Print 2 for two',cause:'two',edits:[{file:'calc.js',find:"'two'?1",replace:"'two'?2"}]},
 verifier:()=>({accept:true,defect:true,reason:'ok'})}[role]()
const out=x=>console.log(JSON.stringify({sessionID:'ses_'+role,...x}))
out({type:'step_start'});out({type:'reasoning',part:{text:'Thinking as '+role}});out({type:'text',part:{text:JSON.stringify(answer)}})
`,{mode:0o755})
  save(plugin+'/runtime.json',{cli:plugin+'/stub.mjs',node:process.execPath})
  const root=d+'/.local/share/software-factory/projects/'+home(demo).split('/').at(-1),epoch='go'
  save(root+'/profile.json',{runSeconds:100,keepRuns:9,model:'p/m#high',focus:'numbers must be right',command:['node','calc.js'],dailyCalls:1,intervalSeconds:300})
  const beat=()=>save(root+'/control.json',{mode:'team',epoch,beat:Date.now()}),run=x=>execFileSync(process.execPath,[demo+'/calc.js',x],{encoding:'utf8'}).trim()
  const until=async(fn,why)=>{for(let i=0;i<160&&!fn();i++){beat();await wait(400)}assert.ok(fn(),why+'\n'+log+JSON.stringify(read(root+'/backlog.json').items)+JSON.stringify(read(root+'/status.json')).slice(0,900))}
  beat()
  const worker=spawn(process.execPath,[plugin+'/worker.mjs',demo,epoch],{env:{...process.env,HOME:d},stdio:['ignore','pipe','pipe']})
  let log='';worker.stderr.on('data',x=>log+=x)
  const items=()=>read(root+'/backlog.json',{items:[]}).items
  try{
    await until(()=>items()[0]?.status==='shipped','a fix ships without a click')
    assert.equal(run('two'),'2')
    await until(()=>items()[1]?.status==='ready','a feature is built')
    await wait(1500);assert.equal(fs.existsSync(demo+'/triple.js'),false,'and waits for approval')
    fs.writeFileSync(root+'/finish.json','{}')
    await until(()=>items()[1]?.status==='shipped','Ship merges it')
    assert.equal(run('triple'),'3');assert.equal(git('status','--porcelain'),'');assert.equal(git('log','--format=%an · %s','-1'),'Software Factory · Support triple')
    assert.match(read(root+'/delivery.json').branch,/^factory\//)
    assert.match(fs.readFileSync(root+'/evidence/2/1/change.patch','utf8'),/new file mode[\s\S]*\+exports\.triple/)
    const calls=fs.readFileSync(d+'/calls','utf8').trim().split('\n').map(x=>JSON.parse(x))
    assert.ok(calls.every(c=>c.focus==='numbers must be right'&&c.told&&c.model==='p/m#high'))
    const feed=fs.readFileSync(root+'/feed.jsonl','utf8').trim().split('\n').map(x=>JSON.parse(x))
    assert.ok(['Scout','Designer','Tester','Builder','Verifier','Shipper'].every(w=>feed.some(e=>e.who===w)),'every agent reports')
    assert.ok(feed.some(e=>e.kind==='thought'&&e.item===2));assert.ok(feed.some(e=>/^New file triple\.js/.test(e.text)))
    assert.ok(feed.some(e=>e.end&&/^Shipped/.test(e.text)))
    const floor=read(root+'/floor.json');assert.equal(floor.agents.builder.session,'ses_builder');assert.ok(floor.agents.builder.ms>=0)
    // Nothing renews the claim once Desktop is closed.
    const closed=Date.now()
    await Promise.race([new Promise(r=>worker.on('close',r)),wait(25000)])
    assert.ok(worker.exitCode!==null||worker.signalCode,'stops when Desktop closes');assert.ok(Date.now()-closed<22000)
    assert.equal(fs.existsSync(root+'/lock.json'),false)
  }finally{if(worker.exitCode===null&&!worker.signalCode){worker.kill('SIGTERM');await new Promise(r=>worker.on('close',r))}}
})
test('a model account without credit stops at once with a clear reason',{timeout:60000},async t=>{
  const d=temp(t),demo=d+'/demo',plugin=d+'/plugin'
  fs.mkdirSync(plugin);fs.mkdirSync(demo);fs.mkdirSync(d+'/.local/share/software-factory/actors',{recursive:true});fs.writeFileSync(demo+'/calc.js','console.log(1)')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub',`#!/bin/sh\nprintf '%s\\n' '{"type":"retry","sessionID":"s","attempt":2,"error":{"message":"no balance","response":{"body":"{\\"code\\":\\"1113\\"}"}}}'\nsleep 60\n`,{mode:0o755})
  save(plugin+'/runtime.json',{cli:plugin+'/stub',node:process.execPath})
  const root=d+'/.local/share/software-factory/projects/'+home(demo).split('/').at(-1)
  save(root+'/profile.json',{runSeconds:100,keepRuns:9,model:'glm/x',focus:'g',command:['node','calc.js']});save(root+'/control.json',{mode:'sprint',epoch:'e'})
  const began=Date.now()
  execFileSync(process.execPath,[plugin+'/worker.mjs',demo,'e'],{env:{...process.env,HOME:d},timeout:50000,stdio:'pipe'})
  assert.ok(Date.now()-began<30000);assert.match(read(root+'/status.json').detail,/glm\/x has no credit left/)
})
