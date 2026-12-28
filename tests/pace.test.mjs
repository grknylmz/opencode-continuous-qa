import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import http from 'node:http'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {engine,hash,home,read,save} from '../state.mjs'
import {add,claimable,load,take,update} from '../backlog.mjs'
import {planWork} from '../planning.mjs'
import {seat} from '../sessions.mjs'
import {createPool} from '../pool.mjs'
import {laboratory} from '../lab.mjs'
import {engineer,recheck,timing} from '../engineering.mjs'
import {snapshot} from '../workspace.mjs'
import {validate} from '../web.mjs'
import {openDelivery} from '../delivery.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/factory-pace-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true,maxRetries:20,retryDelay:100}));return d}
const up=(root,n)=>save(seat(root,n)+'/lock.json',{pid:process.pid,epoch:'e'})
const click=selector=>({op:'click',selector}),fill=(selector,value)=>({op:'fill',selector,value})

test('exploration goes on from an open page, and two ways on from one page stay apart',{timeout:60000},async t=>{
  const dir=temp(t),browser=await chromium.launch();t.after(()=>browser.close())
  // Every start of the page is counted by the server.
  let loads=0
  const server=http.createServer((q,r)=>{if(q.url==='/')loads++;r.setHeader('content-type','text/html');r.end('<!doctype html><input id=name aria-label=Name><button id=add onclick="out.textContent+=document.querySelector(\'#name\').value+\' \'">Add</button><p id=out></p>')})
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const pool={backend:async()=>origin}
  const lab=laboratory({run:dir,root:dir,browser,profile:{},files:{},pool}),explorer=lab.explorer(dir)
  t.after(()=>explorer.close())
  const seen=o=>JSON.stringify(o.page)
  const [one]=await explorer.look([{steps:[fill('#name','first'),click('#add')]}],'a')
  assert.equal(one.ok,true,one.problem);assert.match(seen(one),/first/);assert.equal(loads,1)
  const [two]=await explorer.look([{from:one.id,steps:[fill('#name','second'),click('#add')]}],'b')
  assert.equal(two.id,one.id);assert.match(seen(two),/first second/);assert.equal(loads,1,'the page was not opened again')
  assert.equal(two.done.length,4)
  // The second request repeats the steps on a page of its own.
  const both=await explorer.look([{from:one.id,steps:[fill('#name','left'),click('#add')]},{from:one.id,steps:[fill('#name','right'),click('#add')]}],'c')
  assert.notEqual(both[0].id,both[1].id);assert.equal(loads,2)
  assert.match(seen(both[0]),/first second left/);assert.match(seen(both[1]),/first second right/);assert.doesNotMatch(seen(both[1]),/left/)
  const [bad,lost]=await explorer.look([{from:one.id,steps:[click('#nothing')]},{from:'page99',steps:[]}],'d')
  assert.equal(bad.ok,false);assert.match(bad.problem,/nothing/i);assert.equal(bad.done.length,6,'a failed step is not repeated later')
  assert.match(lost.problem,/no open page/)
  await explorer.close();assert.equal(browser.contexts().length,0)
})
test('a control is found by a part of its name, and a near miss is explained',{timeout:60000},async t=>{
  const dir=temp(t),browser=await chromium.launch();t.after(()=>browser.close())
  fs.writeFileSync(dir+'/index.html','<!doctype html><meta charset=utf-8><label><input type=checkbox id=g><span>Gift wrapping</span> (€3)</label><p id=out>x</p>')
  const lab=laboratory({run:dir,root:dir,browser,profile:{},files:{'index.html':''},onCopy:(src,label,fn)=>fn(src)}),explorer=lab.explorer(dir)
  t.after(()=>explorer.close())
  const look=async(...steps)=>(await explorer.look([{steps}],'n'))[0]
  const part=await look(click('label:has-text("Gift wrapping")'),{op:'checked',selector:'#g'})
  assert.equal(part.ok,true,part.problem)
  assert.equal((await look(click('label:text("Gift wrapping (€3)")'))).ok,true)
  const box='label:has-text("Gift wrapping")',state=op=>({op,selector:box})
  const all=await look(state('unchecked'),state('check'),state('check'),state('checked'),{op:'checked',selector:'#g'},state('enabled'),state('uncheck'),state('unchecked'),{op:'unchecked',selector:'#g'},{op:'contains',selector:box,value:'€3'})
  assert.equal(all.ok,true,JSON.stringify(all.at)+all.problem)
  const miss=await look(click('label:text("Gift wrapping")'))
  assert.equal(miss.ok,false);assert.match(miss.problem,/^Missing or unavailable label.*one named "Gift wrapping \(€3\)"/)
  assert.equal((await look({op:'hidden',selector:'label:text("Gift wrapping")'})).ok,true)
  assert.doesNotMatch((await look(click('label:has-text("Bow")'))).problem,/one named/)
  // Both fail before the first step, not when the run gets there.
  const never=await look(click('#later'),{op:'visible',selector:'p:not('})
  assert.equal(never.at,1);assert.match(never.problem,/Invalid CSS selector p:not/)
  for(const s of ['main :has-text("a"):has-text("b")','p:text("a") b'])assert.throws(()=>validate({title:'x',steps:[{op:'visible',selector:s}]}),/only once, at the end/)
  validate({title:'x',steps:[{op:'visible',selector:'p:text("Say (\"hi\")")'}]})
})
test('a refused step says what is wrong with it',()=>{
  const steps=[click('#a'),{op:'text',selector:'#b',value:'x'.repeat(4001)}]
  assert.throws(()=>validate({title:'x',steps}),/step 2: a value can have up to 4000/)
  assert.throws(()=>validate({title:'x',steps:[{op:'hover',selector:'#a'},{op:'visible',selector:'#a'}]}),/step 1: unknown operation hover/)
})
test('a failing saved test runs twice, not four times, and the time is reported',async()=>{
  const runs={},probe=n=>({title:'case '+n,input:n,expected:'ok',exit:0})
  const lab=laboratory({run:'/x',root:'/x',profile:{command:['ignored'],parallel:2},files:{},onCopy:async(src,label,fn)=>fn(src),execute:async(src,args)=>{const n=args.at(-1);runs[n]=(runs[n]||0)+1;return {code:0,stdout:n==='bad'||n==='late'&&runs[n]===1?'wrong':'ok'}}})
  const {kept,failed,times}=await recheck({...lab,parallel:2},'/x',['good','bad','late'].map(probe),'x')
  assert.deepEqual([kept.map(t=>t.input),failed.map(f=>f.test.input)],[['good','late'],['bad']])
  assert.deepEqual(runs,{good:1,bad:2,late:2})
  assert.match(timing(times,kept.length),/^2 of 3 saved tests pass \(\d+ s, 2 repeated alone, slowest \d+ s: case /)
})
test('a check does not hold back work in the same file until it repairs something',t=>{
  const root=temp(t);up(root,1);up(root,2)
  const check=add(root,{detail:'Look',kind:'check',criteria:['x'],files:['a.js']}).id,bug=add(root,{detail:'Fix',kind:'bug',criteria:['x'],files:['a.js']}).id
  assert.equal(take(root,1).id,check);assert.equal(claimable(root,load(root),2),true)
  update(root,check,{fixing:true});assert.equal(claimable(root,load(root),2),false)
  update(root,check,{fixing:undefined});assert.equal(take(root,2).id,bug)
  const later=add(root,{detail:'Look at the fix',kind:'check',criteria:['x'],files:['a.js']}).id
  assert.equal(claimable(root,load(root),1),true,'work in progress does not stop a check')
  update(root,bug,{status:'ready',session:2});assert.equal(claimable(root,load(root),1),false,'finished work is missing here')
  assert.equal(take(root,2).id,later)
})
test('a session whose items all wait looks once for work in other files',async t=>{
  const root=temp(t);up(root,1);up(root,2)
  const input={focus:'g',sources:{paths:['a.js','b.js']}}
  add(root,{detail:'First',kind:'bug',criteria:['x'],files:['a.js']});add(root,{detail:'Second',kind:'bug',criteria:['x'],files:['a.js']});take(root,1)
  const asked=[]
  const plan=items=>planWork(root,{round:1,history:[]},input,async(role,task,x)=>{asked.push(x);return {items}},undefined,{session:2})
  const got=await plan([{title:'Elsewhere',kind:'bug',journey:'Elsewhere',criteria:['x'],files:['b.js']}])
  assert.equal(got.title,'Elsewhere');assert.deepEqual(asked[0].busyFiles,['a.js'])
  update(root,got.id,{status:'passed'})
  await assert.rejects(plan([]),e=>e.idle===true);assert.equal(asked.length,1,'it does not ask again right away')
  fs.rmSync(root+'/ahead.json')
  await assert.rejects(plan([]),e=>e.idle===true);assert.equal(asked.length,2)
  assert.equal(fs.existsSync(root+'/scouted.json'),false,'the goal is not covered, the rest only waits')
})
test('a server that grew too large or has nothing to do is closed and starts again on demand',{timeout:60000},async t=>{
  const d=temp(t),dir=d+'/app',src=d+'/src';fs.mkdirSync(dir);fs.mkdirSync(src)
  fs.writeFileSync(src+'/server.js',"const keep=Buffer.alloc(150e6,1);require('http').createServer((q,r)=>r.end('ok'+keep[0])).listen(process.argv[2],'127.0.0.1')")
  const said=[],pool=createPool({root:d,dir,profile:()=>({serve:[process.execPath,'server.js','{port}'],startSeconds:20}),track:c=>{c.stop=()=>{try{process.kill(-c.pid,'SIGKILL')}catch{}};return c},tell:(who,text)=>said.push(text)})
  t.after(()=>pool.close())
  const up=async()=>{const o=await pool.backend('work',src);assert.equal(await (await fetch(o)).text(),'ok1');return o}
  const down=async o=>{for(let i=0;i<50;i++){try{await fetch(o)}catch{return true}await wait(100)}}
  const first=await up()
  assert.equal(pool.trim(50),0);assert.equal(await up(),first)
  assert.equal(pool.trim(.1),1);assert.ok(await down(first));assert.match(said.at(-1),/uses 0\.\d GB/)
  const second=await up();pool.rest();assert.ok(await down(second));pool.rest()
  assert.equal(said.filter(x=>/nothing to do/.test(x)).length,1);await up()
})
test('an improvement is judged by its criteria, starts from what was seen before, and survives a missing screenshot review',{timeout:120000},async t=>{
  const root=temp(t),dir=root+'/src',browser=await chromium.launch();t.after(()=>browser.close());fs.mkdirSync(dir)
  fs.writeFileSync(dir+'/index.html','<!doctype html><html lang=en><meta name=viewport content="width=device-width"><title>x</title><button style="min-width:48px;min-height:48px" id=go onclick="save()">Save</button><p id=out></p><script src=app.js></script></html>')
  fs.writeFileSync(dir+'/app.js',"function save(){document.getElementById('out').textContent='Saved'}")
  const item=add(root,{title:'Say when it was saved',detail:'Say when it was saved',kind:'improvement',criteria:['After Save the page says Saved today'],files:['app.js']})
  const asked=[],reply={
    scout:()=>({items:[]}),
    designer:x=>x.observations.length?{primary:{title:'Says today',steps:[click('#go'),{op:'text',selector:'#out',value:'Saved today'}]},adjacent:{title:'Has Save',steps:[{op:'text',selector:'#go',value:'Save'}]}}:{explore:[{steps:[click('#go')]}]},
    inspector:()=>{throw Object.assign(Error('no answer'),{provider:true})},
    builder:()=>({cause:'The text has no day',summary:'Say today',edits:[{file:'app.js',find:"textContent='Saved'",replace:"textContent='Saved today'/*! "+'more code '.repeat(40)+'*/'}]}),
    verifier:()=>({defect:true,accept:broken?false:true,reason:'review'})}
  let broken=true,n=0
  const round=async()=>{
    const run=root+'/run'+ ++n,base=run+'/base',files=snapshot(dir,base),said=[]
    const error=await engineer({root,dir,run,base,files,browser,fingerprint:hash(JSON.stringify(files)),profile:{},ask:async(role,task,x)=>{asked.push({role,task,x});return reply[role](x)},note:(p,d)=>said.push(p+' '+d),existing:async()=>({status:'passed'}),onCopy:(src,label,fn)=>fn(src),current:()=>true}).then(()=>undefined,e=>e)
    return {error,said}
  }
  const first=await round();assert.match(first.error?.message||'',/review rejected/)
  const triage=asked.find(a=>a.role==='verifier');assert.match(triage.task,/before the improvement exists[\s\S]*no reason to refuse/)
  assert.match(asked.find(a=>a.role==='designer').task,/improves something that exists/)
  assert.match(JSON.stringify(read(root+'/seen/'+item.id+'.json')),/Saved/)
  broken=false;asked.length=0;update(root,item.id,{status:'queued'})
  const second=await round();assert.equal(second.error,undefined,second.error?.stack)
  assert.match(JSON.stringify(asked.find(a=>a.role==='designer').x.seenEarlier),/Saved/)
  assert.equal(fs.existsSync(root+'/seen/'+item.id+'.json'),false,'a finished item leaves nothing behind')
})
test('Ship works while the model account has no budget',{timeout:90000},async t=>{
  let stop;t.after(()=>stop?.())
  const tmp=temp(t),app=tmp+'/app',plugin=tmp+'/plugin',data=tmp+'/.local/share/software-factory'
  const git=(...a)=>execFileSync('git',['-C',...a],{encoding:'utf8',env:{...process.env,HOME:tmp}}).trim()
  fs.mkdirSync(app);fs.mkdirSync(plugin);fs.mkdirSync(data+'/actors',{recursive:true})
  fs.writeFileSync(app+'/index.html','<!doctype html><meta name=viewport content=width=device-width><title>x</title><h1>Old</h1>')
  git(app,'init','-qb','main');git(app,'config','user.name','T');git(app,'config','user.email','t@example.invalid');git(app,'add','.');git(app,'commit','-qm','start')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub','#!'+process.execPath+'\nconsole.log(JSON.stringify({type:"error",sessionID:"s",error:{data:{message:"monthly spend limit"}}}))\nprocess.exitCode=1\n',{mode:0o700})
  save(plugin+'/runtime.json',{cli:plugin+'/stub',node:process.execPath})
  const root=data+'/projects/'+home(app).split('/').at(-1),profile={runSeconds:60,keepRuns:3,model:'a/b',focus:'g',directory:app}
  save(root+'/profile.json',profile);save(root+'/control.json',{mode:'team',epoch:'e',beat:Date.now()+1e8})
  const delivery=openDelivery({session:1,root,dir:app,profile}),tree=delivery.prepare()
  fs.writeFileSync(tree+'/index.html',fs.readFileSync(tree+'/index.html','utf8').replace('Old','New'));git(tree,'commit','-qam','Say New')
  const done=add(root,{title:'Say New',detail:'Say New',kind:'feature',criteria:['x'],files:['index.html']}).id
  update(root,done,{status:'ready',session:1,commit:delivery.head()})
  add(root,{title:'Fix',detail:'Fix',kind:'bug',criteria:['x'],files:['other.html']})
  const worker=spawn(process.execPath,[plugin+'/worker.mjs',app,'e'],{env:{...process.env,HOME:tmp,PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH||path.dirname(chromium.executablePath().split('/chromium')[0]+'/x')},stdio:'ignore'})
  const gone=new Promise(r=>worker.on('close',r))
  stop=async()=>{save(root+'/control.json',{mode:'stopped',epoch:'x'});worker.kill('SIGTERM');await Promise.race([gone,wait(5000)]);worker.kill('SIGKILL')}
  const waits=()=>new Date(read(root+'/status.json').nextRun)-Date.now()>60000,item=()=>load(root).items.find(i=>i.id===done)
  const until=async fn=>{for(let i=0;i<300&&!fn();i++)await wait(100);assert.ok(fn(),JSON.stringify(read(root+'/status.json')).slice(0,900))}
  await until(waits);assert.equal(item().status,'ready');assert.match(git(app,'show','main:index.html'),/Old/)
  save(root+'/finish.json',{utc:'now'})
  await until(()=>item().status==='shipped');assert.match(git(app,'show','main:index.html'),/New/);assert.equal(git(app,'status','--short'),'')
  await until(waits);assert.match(JSON.stringify(read(root+'/status.json').trouble),/reached its limit/,'the outage is still told')
})
test('a spent model budget stops at once, is told once and does not count against the item',{timeout:90000},async t=>{
  let stop;t.after(()=>stop?.())
  const tmp=temp(t),app=tmp+'/app',plugin=tmp+'/plugin',data=tmp+'/.local/share/software-factory'
  fs.mkdirSync(app);fs.mkdirSync(plugin);fs.mkdirSync(data+'/actors',{recursive:true})
  fs.writeFileSync(app+'/index.html','<!doctype html><meta name=viewport content=width=device-width><title>x</title><h1>x</h1><button style=min-width:48px;min-height:48px>Go</button>')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub','#!'+process.execPath+'\nrequire("fs").appendFileSync('+JSON.stringify(tmp+'/calls')+',"x")\nconsole.log(JSON.stringify({type:"error",sessionID:"s",error:{data:{message:"You\'ve hit your org\'s monthly spend limit"}}}))\nprocess.exitCode=1\n',{mode:0o700})
  save(plugin+'/runtime.json',{cli:plugin+'/stub',node:process.execPath})
  const root=data+'/projects/'+home(app).split('/').at(-1)
  save(root+'/profile.json',{runSeconds:60,keepRuns:3,model:'a/b',focus:'g',directory:app});save(root+'/control.json',{mode:'team',epoch:'e',beat:Date.now()+1e8})
  add(root,{title:'Fix',detail:'Fix',kind:'bug',criteria:['x'],files:['index.html']})
  const worker=spawn(process.execPath,[plugin+'/worker.mjs',app,'e'],{env:{...process.env,HOME:tmp,PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH||path.dirname(chromium.executablePath().split('/chromium')[0]+'/x')},stdio:'ignore'})
  const gone=new Promise(r=>worker.on('close',r))
  stop=async()=>{save(root+'/control.json',{mode:'stopped',epoch:'x'});worker.kill('SIGTERM');await Promise.race([gone,wait(5000)]);worker.kill('SIGKILL')}
  const status=()=>read(root+'/status.json'),calls=()=>{try{return fs.readFileSync(tmp+'/calls','utf8').length}catch{return 0}}
  for(let i=0;i<600&&!(new Date(status().nextRun)-Date.now()>60000);i++)await wait(100)
  assert.ok(new Date(status().nextRun)-Date.now()>1500000,JSON.stringify(status()).slice(0,900))
  assert.equal(calls(),1,'no second call');assert.match(JSON.stringify(status().trouble),/reached its limit/)
  assert.equal(load(root).items.find(i=>i.title==='Fix').starts||0,0)
  assert.equal(fs.readFileSync(root+'/feed.jsonl','utf8').split('\n').filter(l=>/monthly spend limit/.test(l)).length,1)
})
