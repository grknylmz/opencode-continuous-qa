import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {home,read,save,control} from '../state.mjs'
import {planWork,advance} from '../planning.mjs'
import {act,add,load} from '../backlog.mjs'
import {prove} from '../proof.mjs'
import {dashboard} from '../dashboard.mjs'

const tmp=t=>{
  const dir=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-recovery-'))
  t.after(()=>{fs.rmSync(home(dir),{force:true,recursive:true});fs.rmSync(dir,{recursive:true,force:true})})
  return dir
}
test('one multi-region replacement cannot bundle unrelated fixes',async t=>{
  const root=tmp(t),parent=root+'/parent',trial=root+'/trial'
  for(const d of [parent,trial])fs.mkdirSync(d)
  const data=(a,b)=>'function a(){return '+a+'}\n// other control\nfunction b(){return '+b+'}\n'
  fs.writeFileSync(parent+'/app.js',data(1,1))
  fs.writeFileSync(trial+'/app.js',data(2,2))
  const opts={parent,trial,role:'builder',edits:[{file:'app.js'}],tests:[{}],run:root,first:{ok:false},
    play:async dir=>({ok:fs.readFileSync(dir+'/app.js','utf8').startsWith('function a(){return 2}')})}
  await assert.rejects(prove(opts),/unrelated change/)
  fs.writeFileSync(trial+'/app.js',data(2,1))
  const {proof}=await prove(opts)
  assert.equal(proof.length,1)
  assert.equal(proof[0].failure.ok,false)
  assert.ok(!fs.existsSync(root+'/scratch-omit'))
})
test('a region whose removal breaks the page is needed, and an unneeded one is trimmed from a repair',async t=>{
  const root=tmp(t),parent=root+'/parent',trial=root+'/trial'
  for(const d of [parent,trial])fs.mkdirSync(d)
  fs.writeFileSync(parent+'/a.js','// import\n// gap\nold\n// gap\nside\n');fs.writeFileSync(trial+'/a.js','import helper\n// gap\nhelper\n// gap\nchanged\n')
  const play=async dir=>{
    const s=fs.readFileSync(dir+'/a.js','utf8')
    if(/^helper$/m.test(s)&&!s.includes('import helper'))throw Error('Preview did not load. Server: helper is not defined')
    return {ok:/^helper$/m.test(s)}
  }
  const opts={parent,trial,role:'builder',edits:[{file:'a.js'}],tests:[{}],run:root,first:{ok:false},play,trim:true}
  assert.equal((await prove(opts)).removed.line,5)
  const {proof}=await prove(opts)
  assert.equal(proof.length,2);assert.equal(proof[0].failure.coupled,true)
  assert.match(fs.readFileSync(trial+'/a.js','utf8'),/side/)
  await assert.rejects(prove({...opts,play:async()=>{throw Error('Local server failed readiness')}}),/readiness/)
})
test('unmeasured side edits are rejected, two contributing changes are isolated',async t=>{
  const root=tmp(t),parent=root+'/parent',trial=root+'/trial'
  for(const d of [parent,trial])fs.mkdirSync(d)
  for(const f of ['a','b']){
    fs.writeFileSync(parent+'/'+f,'old')
    fs.writeFileSync(trial+'/'+f,'new')
  }
  const opts={parent,trial,role:'ux',edits:[{file:'a'},{file:'b'}],run:root,prior:{smallTargets:2},next:{smallTargets:0},gains:['smallTargets']}
  const cost=(dir,file)=>Number(fs.readFileSync(dir+'/'+file,'utf8')==='old')
  await assert.rejects(prove({...opts,measure:async dir=>({metrics:{smallTargets:cost(dir,'a')}})}),/independent measured gain/)
  const {proof}=await prove({...opts,measure:async dir=>({metrics:{smallTargets:cost(dir,'a')+cost(dir,'b')}})})
  assert.deepEqual(proof.map(r=>r.without.smallTargets),[1,1])
})
test('the factory takes one item at a time, survives a crash and respects a changed goal',async t=>{
  const root=tmp(t),team={round:1,history:[]},input={focus:'fix controls',sources:{paths:['a.js','b.js']}}
  const ask=async role=>{assert.equal(role,'scout');return {items:[{journey:'first. more',files:['a.js','secret','wrong.js'],kind:'bug',criteria:['works']},{journey:'second',files:['b.js']},{journey:'first. more'}]}}
  const no=()=>assert.fail('should resume')
  const plan=await planWork(root,team,input,ask)
  assert.deepEqual(plan.files,['a.js']);assert.equal(plan.id,1);assert.equal(plan.queue.length,1)
  assert.equal(load(root).items.filter(i=>i.status==='active').length,1)
  assert.equal((await planWork(root,team,input,no)).id,1,'an interrupted item comes first')
  add(root,{detail:'mine'},true)
  advance(root,team,plan,input.focus,'verified')()
  assert.equal(load(root).items.find(i=>i.id===1).status,'verified')
  const mine=await planWork(root,team,input,async(role,task,x)=>{assert.equal(role,'planner');assert.equal(x.item.text,'mine');return {title:'Mine',kind:'feature',journey:'mine works',criteria:['a','b'],files:['b.js']}})
  assert.deepEqual([mine.kind,mine.criteria.length,mine.title],['feature',2,'Mine'])
  advance(root,team,mine,input.focus,'verified')()
  assert.equal(load(root).items.find(i=>i.id===mine.id).status,'ready','a feature waits for approval')
  add(root,{detail:'keep me',criteria:['x']})
  const next=await planWork(root,team,{...input,focus:'new goal'},no)
  assert.equal(next.journey,'keep me','items found for the old goal are gone, items a person added stay')
})
test('a person can add, edit, order, remove and retry items while the factory runs',t=>{
  const root=tmp(t)
  for(const x of ['one','two','three'])add(root,{detail:x})
  const order=()=>load(root).items.filter(i=>i.status==='queued').map(i=>i.detail)
  act(root,{op:'move',id:3,to:0});assert.deepEqual(order(),['three','one','two'])
  act(root,{op:'add',text:'urgent'});assert.equal(order()[0],'urgent')
  act(root,{op:'edit',id:1,text:'one better'});act(root,{op:'remove',id:2});assert.deepEqual(order(),['urgent','three','one better'])
  save(root+'/backlog.json',{...load(root),items:load(root).items.map(i=>i.id===3?{...i,status:'active'}:i.id===1?{...i,status:'aside',reason:'x'}:i)})
  assert.throws(()=>act(root,{op:'remove',id:3}),/in production/);assert.throws(()=>act(root,{op:'add',text:' '}),/Describe/)
  act(root,{op:'retry',id:1});assert.equal(order()[0],'one better')
  assert.throws(()=>act(root,{op:'move',id:99}),/No backlog item/)
})
test('work saved by an earlier version moves into the backlog',t=>{
  const root=tmp(t)
  save(root+'/team.json',{focus:'g',queue:[{journey:'Check A. Then B',files:['a.js'],route:'/x'}],unresolved:[{journey:'Hard one',reason:'why'}]})
  const b=load(root);assert.deepEqual(b.items.map(i=>[i.title,i.status]),[['Check A. Then B','queued'],['Hard one','blocked']]);assert.equal(b.goal,'g')
})
test('an item that cannot be built is set aside with the reason, a failing suite is repaired first',async t=>{
  const root=tmp(t),team={round:1,history:[]},input={focus:'g',sources:{paths:[]}}
  add(root,{detail:'needs a migration'})
  await planWork(root,team,input,async(role,task,x)=>role==='scout'?{items:[]}:x.allowed?{decision:'aside',reason:'It needs a database migration.'}:{impossible:'It needs a database migration.'})
  assert.deepEqual([load(root).items[0].status,load(root).items[0].reason],['aside','It needs a database migration.'])
  add(root,{detail:'other',criteria:['x']})
  const plan=await planWork(root,team,{...input,baselineSuite:{status:'failed'}},()=>assert.fail())
  assert.match(plan.title,/Repair the failing project tests/)
})
test('an open browser stream maintains supervision with no JS timer, and disconnect relinquishes it',async t=>{
  const dir=tmp(t),root=home(dir)
  const panel=await dashboard(dir,'test/model')
  const conn=new AbortController()
  t.after(()=>{conn.abort();panel.close()})
  const html=await (await fetch(panel.url)).text()
  const key=html.match(/KEY="([^"]+)"/)[1]
  assert.equal((await fetch(panel.url+'live')).status,403)
  const res=await fetch(panel.url+'live',{headers:{'X-QA':key},signal:conn.signal})
  assert.equal(res.status,200)
  save(root+'/lock.json',{pid:process.pid})
  save(root+'/control.json',{mode:'team',epoch:'test',beat:1})
  const reader=res.body.getReader()
  await reader.read()
  await reader.read()
  const now=read(root+'/control.json').beat
  assert.ok(Date.now()-now<1500)
  conn.abort()
  await wait(2450)
  assert.equal(read(root+'/control.json').beat,now)
  control(dir,{action:'stop'})
  assert.equal(control(dir,{action:'pulse',owner:'late'}).mode,'stopped')
})
test('transient empty model reply retries in a fresh call and is counted',async t=>{
  const {execFile}=await import('node:child_process')
  const {promisify}=await import('node:util')
  const {engine}=await import('../state.mjs')
  const dir=tmp(t),demo=dir+'/demo',plugin=dir+'/plugin'
  fs.mkdirSync(plugin);fs.mkdirSync(demo)
  fs.mkdirSync(dir+'/.local/share/software-factory/actors',{recursive:true})
  fs.writeFileSync(demo+'/README.md','Local library test')
  fs.writeFileSync(demo+'/lib.js','export const a=1')
  for(const name of fs.readdirSync(engine))if(name.endsWith('.mjs'))fs.copyFileSync(engine+'/'+name,plugin+'/'+name)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  const cli=plugin+'/stub'
  fs.writeFileSync(cli,`#!/bin/sh
if [ -f "$HOME/retried" ]; then
  printf '%s\\n' '{"type":"text","sessionID":"stub-retry","part":{"text":"{\\"journey\\":\\"Check suite\\",\\"covered\\":true}"}}'
else
  touch "$HOME/retried"
fi
`,{mode:0o700})
  save(plugin+'/runtime.json',{cli})
  const root=dir+'/.local/share/software-factory/projects/'+home(demo).split('/').at(-1)
  save(root+'/profile.json',{runSeconds:20,keepRuns:3,test:['/usr/bin/true']})
  save(root+'/control.json',{mode:'sprint',epoch:'test'})
  await promisify(execFile)(process.execPath,[plugin+'/worker.mjs',demo,'test'],{env:{...process.env,HOME:dir},timeout:20000})
  const status=read(root+'/status.json')
  assert.equal(status.phase,'Covered',status.detail)
  assert.equal(read(root+'/usage.json').calls,2)
  assert.equal(read(root+'/recoveries.json')[0].kind,'model-retry')
  assert.equal(read(root+'/control.json').mode,'complete')
})
test('measured improvements are separate backlog items and disappear once solved',async t=>{
  const root=tmp(t),team={round:1,history:[]}
  const evidence={focus:'',assessment:{metrics:{overflowPixels:150,unnamedControls:1,duplicateBodies:1,replacementWrites:249}},sources:{paths:['a.js']}}
  const plan=await planWork(root,team,evidence,async()=>({items:[{journey:'fix wrong quantity'}]}))
  assert.deepEqual(plan.queue.map(x=>x.lane),['ux','architect','performance'])
  advance(root,team,plan,'','verified')()
  const ux=await planWork(root,team,evidence);assert.equal(ux.lane,'ux');assert.match(ux.title,/mobile overflow and unnamed|unnamed controls/)
  advance(root,team,ux,'','verified')()
  evidence.assessment.metrics.duplicateBodies=0
  assert.equal((await planWork(root,team,evidence)).lane,'performance')
})
test('a failed item gets one retry at the end of the line, then the planner decides',t=>{
  const root=tmp(t),team={round:1,history:[]}
  add(root,{detail:'x',criteria:['x']});add(root,{detail:'y',criteria:['y']})
  const plan={id:1,title:'x'}
  advance(root,team,plan,'','failed','first')()
  assert.deepEqual(load(root).items.map(i=>i.id),[2,1]);assert.equal(load(root).items[1].status,'queued')
  advance(root,team,plan,'','blocked','second')()
  const x=load(root).items.find(i=>i.id===1);assert.deepEqual([x.status,x.reason,x.attempts],['blocked','second',2])
})
test('a superfluous style change is pruned and the smaller candidate proves its gain',async t=>{
  const root=tmp(t),parent=root+'/parent',trial=root+'/trial'
  for(const d of [parent,trial])fs.mkdirSync(d)
  const file='style.css'
  fs.writeFileSync(parent+'/'+file,'main {width:540px}\n/* break */\na {color:blue}\n')
  fs.writeFileSync(trial+'/'+file,'main {width:100%}\n/* break */\na {color:green}\n')
  const measure=async dir=>({metrics:{overflowPixels:fs.readFileSync(dir+'/'+file,'utf8').includes('540')?150:0}})
  const opts={parent,trial,role:'ux',edits:[{file}],run:root,prior:{overflowPixels:150},next:{overflowPixels:0},gains:['overflowPixels'],trim:true,measure}
  assert.equal((await prove(opts)).removed.line,3)
  assert.match(fs.readFileSync(trial+'/'+file,'utf8'),/color:blue/)
  const {proof}=await prove(opts)
  assert.deepEqual(proof[0].gains,['overflowPixels'])
  assert.equal(proof.length,1)
})
test('real helper extraction with dependent regions is measured as a module',async t=>{
  const root=tmp(t),parent=root+'/parent',trial=root+'/trial'
  for(const d of [parent,trial])fs.mkdirSync(d)
  const {architecture}=await import('../metrics.mjs')
  const file='pricing.mjs',body='  const count = Math.max(0, Math.floor(quantity));\n  return count * 12;\n}'
  fs.writeFileSync(parent+'/'+file,'export function priceForOrder(quantity) {\n'+body+'\nexport function priceForPreview(quantity) {\n'+body+'\n')
  fs.writeFileSync(trial+'/'+file,'function calculatePrice(quantity) {\n'+body+'\nexport function priceForOrder(quantity) {return calculatePrice(quantity)}\nexport function priceForPreview(quantity) {return calculatePrice(quantity)}\n')
  const measure=async dir=>{
    const {metrics}=architecture(dir,{[file]:true})
    metrics.mobileErrors=Number(!fs.readFileSync(dir+'/'+file,'utf8').includes('export function priceForOrder'))
    return {metrics}
  }
  const opts={parent,trial,role:'architect',edits:[{file}],run:root,prior:(await measure(parent)).metrics,next:(await measure(trial)).metrics,gains:['duplicateBodies'],measure}
  const {proof}=await prove(opts)
  assert.ok(proof.some(x=>x.coupled==='module'))
  assert.ok(proof.every(x=>x.without.duplicateBodies===1))
})
test('background dashboard accepts only its own completed team receipt, focused captures still pause',async()=>{
  const {canAcknowledge}=await import('../dashboard.mjs')
  const s={mode:'team',request:{id:'current',ready:false}}
  assert.equal(canAcknowledge(s,'current',false),false)
  s.request.ready=true
  assert.equal(canAcknowledge(s,'stale',false),false)
  assert.equal(canAcknowledge(s,'current',false),true)
  assert.equal(canAcknowledge({...s,requireFocus:true},'current',false),false)
  assert.equal(canAcknowledge({...s,mode:'desktop'},'current',false),false)
  assert.equal(canAcknowledge({...s,requireFocus:true},'current',true),true)
})
