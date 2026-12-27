import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {home,save} from '../state.mjs'
import {act,change,load,update} from '../backlog.mjs'
import {createRecorder,limit,patchOf,picture,prune,record,report,timeline} from '../record.mjs'
import {exported,snapshot} from '../floor.mjs'
import {dashboard} from '../dashboard.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')
function project(t){
  const root=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-record-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  return root
}
const item=(id,status,x={})=>({id,title:'Item '+id,detail:'Do '+id,kind:'bug',status,source:'scout',criteria:['It works'],files:[],attempts:0,created:id,...x})
const put=(root,items)=>save(root+'/backlog.json',{next:1+Math.max(0,...items.map(i=>i.id)),goal:'',items})
const ids=root=>fs.readdirSync(root+'/evidence').sort((a,b)=>a-b)
const plan={id:1,title:'Item 1'}
// One attempt as the worker reports it.
function tried(root,records,name,state,error,reply={summary:'Fix it',cause:'It was wrong',edits:[{file:'a.js',find:'x',replace:'y'}]}){
  const run=root+'/runs/'+name
  fs.mkdirSync(run,{recursive:true})
  fs.writeFileSync(run+'/before.png',png);fs.writeFileSync(run+'/change.patch','--- a/a.js\n+++ b/a.js\n-x\n+'+name+'\n');save(run+'/test.json',[{title:'Checks it',steps:[1,2]}])
  records.begin()
  records.start(plan,{run,model:'acme/model',branch:'factory/main'})
  records.agent({role:'builder',model:'acme/model',session:'ses_1',at:Date.now(),ms:1200,item:undefined},reply)
  records.end(run,state,error)
}

test('every attempt keeps its agents, result and files, also when it failed',t=>{
  const root=project(t);put(root,[item(1,'active')])
  const records=createRecorder(root)
  tried(root,records,'1001',{phase:'Revising',actions:[{role:'builder',status:'rejected',reason:'Broke the total'}]},Error('Could not verify a repair. Broke the total'))
  tried(root,records,'1002',{phase:'Verified',detail:'All criteria hold',message:'Fix it\n\nBody',cause:'builder · It was wrong',files:['a.js'],results:[{label:'primary',ok:false},{label:'final replay',ok:true}],suite:{status:'passed'},before:{smallTargets:3},after:{smallTargets:0}})
  update(root,1,{status:'shipped',finished:5,shipped:6,commit:'abcdef1234567890',branch:'factory/main'});records.sync()
  const r=record(root,load(root).items[0]),[one,two]=r.attempts
  assert.deepEqual([one.outcome,two.outcome],['failed','verified'])
  assert.match(one.reason,/Broke the total/)
  assert.deepEqual([two.agents[0].role,two.agents[0].model,two.agents[0].session,two.agents[0].ms],['builder','acme/model','ses_1',1200])
  assert.deepEqual(two.checks,[{label:'New test failed before the change'},{label:'Final replay',ok:true}])
  assert.match(two.agents[0].text,/Editing a\.js/)
  assert.deepEqual([two.summary,two.review,two.files,two.commit],['Fix it','All criteria hold',['a.js'],'abcdef1234567890'])
  assert.match(patchOf(root,1,1),/1001/);assert.match(patchOf(root,1,2),/1002/)
  assert.deepEqual(two.shots,['before'])
  const [line]=timeline(root,load(root).items)
  assert.deepEqual([line.attempts,line.failed,line.agents,line.shot],[2,true,['builder'],{n:2,name:'before'}])
})
test('a change that was turned down says so beside the agent that made it',t=>{
  const root=project(t);put(root,[item(1,'active')])
  const records=createRecorder(root),run=root+'/runs/1001',at=Date.now()
  const raw='Regression in Delivery adds €5 '+JSON.stringify({ok:false,at:2,checks:[{index:1,ok:true,selector:'#a',actual:'x'},{index:2,ok:false,selector:'#total',actual:'€16'}],errors:0})
  fs.mkdirSync(run,{recursive:true});records.begin();records.start(plan,{run,model:'acme/model'})
  for(const n of [1,2,3])records.agent({role:'builder',model:'acme/model',at:at+n*100,ms:10},{summary:'Try '+n,cause:'Why '+n})
  records.end(run,{phase:'Verified',actions:[{role:'builder',status:'rejected',at:at+150,reason:raw},{role:'builder',status:'rejected',at:at+250,reason:raw.slice(0,60)},{role:'builder',status:'passed'}]})
  const r=record(root,load(root).items[0]),a=r.attempts[0].agents
  assert.deepEqual(a.map(x=>x.rejected),['“Delivery adds €5” failed at step 3. #total showed “€16”','“Delivery adds €5” failed',undefined])
  assert.match(report(root,load(root).items[0],'shop').html,/Not accepted\. “Delivery adds €5” failed at step 3/)
})
test('the 21st finished item removes the oldest, open items stay',t=>{
  const root=project(t),outside=root+'/elsewhere';fs.mkdirSync(outside);fs.writeFileSync(outside+'/keep','1')
  const open=['queued','blocked','ready','active'].map((s,n)=>item(100+n,s,{commit:'c',finished:1,run:'x'}))
  const done=Array.from({length:limit},(_,n)=>item(n+1,['shipped','passed','aside'][n%3],{finished:1000+n}))
  put(root,[...open,...done])
  for(const i of [...open,...done]){fs.mkdirSync(root+'/evidence/'+i.id,{recursive:true});fs.writeFileSync(root+'/evidence/'+i.id+'/before.png',png)}
  fs.mkdirSync(root+'/evidence/notes');fs.symlinkSync(outside,root+'/evidence/999')
  assert.deepEqual(prune(root,load(root).items),['999'])
  assert.ok(fs.existsSync(outside+'/keep'),'a link is removed, not what it points to')
  change(root,b=>{b.items.push(item(50,'shipped',{finished:2000,shipped:2001}))})
  assert.deepEqual(prune(root,load(root).items),['1'])
  assert.equal(ids(root).length,open.length+limit-1+1)
  for(const i of open)assert.ok(fs.existsSync(root+'/evidence/'+i.id+'/before.png'))
  assert.equal(load(root).items.length,open.length+limit+1,'the backlog itself is not cut')
})
test('nothing is removed while the backlog file is missing',t=>{
  const root=project(t);fs.mkdirSync(root+'/evidence/7',{recursive:true})
  createRecorder(root).sync()
  assert.deepEqual(ids(root),['7'])
})
test('items from before records existed show what is left and guess nothing',t=>{
  const root=project(t)
  put(root,[item(1,'shipped',{started:10,finished:20,shipped:30,summary:'Old work',commit:'1234567890'})])
  fs.mkdirSync(root+'/evidence/1',{recursive:true});fs.writeFileSync(root+'/evidence/1/after.png',png);fs.writeFileSync(root+'/evidence/1/change.patch','+old\n')
  const records=createRecorder(root);records.sync()
  let r=record(root,load(root).items[0])
  assert.deepEqual([r.attempts.length,r.attempts[0].partial,r.attempts[0].agents,r.attempts[0].outcome],[1,true,[],'verified'])
  assert.deepEqual(picture(root,1,1,'after'),png);assert.equal(patchOf(root,1,1),'+old\n')
  // A new attempt does not touch the files of the old one.
  update(root,1,{status:'active'});tried(root,records,'1003',{phase:'Passed'})
  r=record(root,load(root).items[0])
  assert.deepEqual(r.attempts.map(a=>a.outcome),['verified','passed'])
  assert.equal(patchOf(root,1,1),'+old\n');assert.match(patchOf(root,1,2),/1003/)
})
test('a stopped attempt is marked, and an outage does not fill the record',t=>{
  const root=project(t);put(root,[item(1,'active')])
  const records=createRecorder(root)
  records.begin();records.start(plan,{run:root+'/runs/1',model:'m'})
  records.agent({role:'builder',at:Date.now(),ms:5},{summary:'x',edits:[]})
  createRecorder(root).sync()
  assert.equal(record(root,load(root).items[0]).attempts[0].outcome,'interrupted')
  for(let i=0;i<5;i++){
    records.begin();records.start(plan,{run:root+'/runs/'+(2+i),model:'m'})
    records.agent({role:'builder',at:Date.now(),ms:5,error:'Provider error'})
    records.end(root+'/runs/'+(2+i),{},Object.assign(Error('builder: Provider error'),{provider:true}))
  }
  const {attempts}=record(root,load(root).items[0])
  assert.equal(attempts.length,2);assert.equal(attempts[1].restarts,4)
  assert.deepEqual([attempts[1].agents[0].ok,attempts[1].agents[0].text],[false,'Provider error'])
})
test('a refusal of the Planner is recorded even though nothing was built',t=>{
  const root=project(t);put(root,[item(1,'active',{started:1})])
  const records=createRecorder(root);records.begin()
  records.agent({role:'planner',item:1,at:5,ms:5},{impossible:'There is no login in this project'})
  records.agent({role:'planner',item:1,at:20,ms:5},{decision:'ask',reason:'Only the owner knows'})
  update(root,1,{status:'blocked',reason:'There is no login',finished:30,question:{text:'Which login?',options:['A','B'],recommended:'A'}});records.sync()
  const [a]=record(root,load(root).items[0]).attempts
  assert.equal(a.outcome,'failed');assert.match(a.reason,/no login/)
  assert.deepEqual(a.agents.map(x=>x.text),['Cannot be built here. There is no login in this project','Decided: ask'])
  assert.equal(timeline(root,load(root).items)[0].question,'Which login?')
  act(root,{op:'answer',id:1,text:'A'});records.begin();records.sync()
  assert.equal(record(root,load(root).items[0]).attempts.length,1)
})
test('a report holds everything in one file and escapes what agents wrote',t=>{
  const root=project(t);put(root,[item(1,'active',{title:'<script>alert(1)</script>'})])
  const records=createRecorder(root)
  tried(root,records,'1001',{phase:'Verified',detail:'<img src=x onerror=alert(1)>',message:'Fix'})
  const {name,html}=report(root,load(root).items[0],'my "shop"/../x')
  assert.match(name,/^factory-[\w-]+-1\.html$/)
  assert.doesNotMatch(html,/<script|<img src=x/);assert.match(html,/data:image\/png;base64,/);assert.match(html,/1001/)
})
test('screenshots and reports are only served for known items and with the key',async t=>{
  const dir=project(t),root=home(dir);t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  put(root,[item(1,'active')]);fs.writeFileSync(path.dirname(root)+'/before.png',png)
  const records=createRecorder(root);tried(root,records,'1001',{phase:'Verified',detail:'ok',message:'Fix'})
  for(const bad of [['../..',1,'before'],[1,'../..','before'],[1,1,'../before'],[1,2,'before'],[1,1,'record'],['1e0',1,'before'],[1,0,'before']])assert.throws(()=>picture(root,...bad),/Unknown screenshot/,bad.join())
  const s=snapshot(dir,1,{attempt:1})
  assert.equal(s.selected.attempts[0].agents.length,1);assert.equal(s.history.items.length,1);assert.equal(s.history.limit,20)
  assert.throws(()=>exported(dir,2),/No backlog item/)
  const floor=await dashboard(dir);t.after(()=>floor.close())
  const key=/window\.KEY="([^"]+)"/.exec(await (await fetch(floor.url)).text())[1],ask=p=>fetch(floor.url+p)
  assert.equal((await ask('shot/1/1/before?k='+key)).headers.get('content-type'),'image/png')
  assert.equal((await ask('shot/1/1/before')).status,403);assert.equal((await ask('export/1')).status,403)
  const file=await ask('export/1?k='+key)
  assert.match(file.headers.get('content-disposition'),/attachment; filename="factory-/)
  assert.match(await file.text(),/Who did what/)
})
