import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {home,read,save,control} from '../state.mjs'
import {planWork,advance} from '../planning.mjs'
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
  const opts={parent,trial,role:'fixer',edits:[{file:'app.js'}],tests:[{}],run:root,first:{ok:false},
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
  const opts={parent,trial,role:'fixer',edits:[{file:'a.js'}],tests:[{}],run:root,first:{ok:false},play,trim:true}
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
test('queued tasks survive worker loss and respect a changed goal',async t=>{
  const root=tmp(t),team={baseline:'original',config:'test',round:1,history:[]}
  const input={focus:'fix controls',sources:{paths:['a.js','b.js']}}
  const ask=async()=>({journey:'first',files:['a.js','secret','wrong.js'],backlog:[{journey:'second',files:['b.js']},{journey:'first'}]})
  const no=()=>assert.fail('should resume')
  const plan=await planWork(root,team,input,ask)
  assert.deepEqual(plan.files,['a.js'])
  assert.equal((await planWork(root,team,input,no)).resumed,true)
  advance(root,team,plan,input.focus,'verified')()
  team.round++
  assert.equal((await planWork(root,team,input,no)).journey,'second')
  assert.equal((await planWork(root,team,{...input,focus:'new'},async()=>({journey:'changed'}))).journey,'changed')
})
test('an open browser stream maintains supervision with no JS timer, and disconnect relinquishes it',async t=>{
  const dir=tmp(t),root=home(dir)
  const panel=await dashboard(dir,'test/model')
  const conn=new AbortController()
  t.after(()=>{conn.abort();panel.close()})
  const html=await (await fetch(panel.url)).text()
  const key=html.match(/const key="([^"]+)"/)[1]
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
  fs.mkdirSync(dir+'/.local/share/continuous-qa/actors',{recursive:true})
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
  const root=dir+'/.local/share/continuous-qa/projects/'+home(demo).split('/').at(-1)
  save(root+'/profile.json',{runSeconds:20,keepRuns:3,test:['/usr/bin/true']})
  save(root+'/control.json',{mode:'sprint',epoch:'test'})
  await promisify(execFile)(process.execPath,[plugin+'/worker.mjs',demo,'test'],{env:{...process.env,HOME:dir},timeout:20000})
  const status=read(root+'/status.json')
  assert.equal(status.phase,'Covered',status.detail)
  assert.equal(read(root+'/usage.json').calls,2)
  assert.equal(read(root+'/recoveries.json')[0].kind,'model-retry')
  assert.equal(read(root+'/control.json').mode,'complete')
})
test('measured improvement tasks stay separate from UI assertions and disappear once repaired',async t=>{
  const root=tmp(t)
  const evidence={assessment:{metrics:{overflowPixels:150,unnamedControls:1,duplicateBodies:1,replacementWrites:249}},sources:{paths:['a.js']}}
  const team={round:1,history:[]}
  const plan=await planWork(root,team,evidence,async()=>({journey:'fix wrong quantity',backlog:[{journey:'Other price'},{journey:'check horizontal scrolling'},{journey:'accessible name'}]}))
  assert.deepEqual(plan.queue.map(x=>x.lane),[undefined,'ux','architect','performance'])
  advance(root,team,plan,'','verified')()
  team.round++
  const second=await planWork(root,team,evidence)
  assert.equal(second.journey,'Other price')
  advance(root,team,second,'','verified')()
  team.round++
  const third=await planWork(root,team,evidence)
  assert.equal(third.lane,'ux')
  assert.match(third.journey,/overflowPixels/)
  advance(root,team,third,'','verified')()
  evidence.assessment.metrics.overflowPixels=0
  evidence.assessment.metrics.unnamedControls=0
  team.round++
  const fourth=await planWork(root,team,evidence)
  assert.equal(fourth.lane,'architect')
  assert.deepEqual(fourth.queue.map(x=>x.lane),['performance'])
})
test('a technical task without progress gets one retry and is never queued twice',async t=>{
  const root=tmp(t),team={round:1,history:[],queue:[]},plan={lane:'ux',journey:'Improve smallTargets',queue:[{lane:'ux',journey:'Improve smallTargets',files:[]}]}
  advance(root,team,plan,'','passed')
  assert.equal(team.queue.length,1)
  advance(root,team,{...plan,queue:[]},'','passed')
  assert.equal(team.queue.length,0)
  team.queue=[{lane:'ux',journey:'Improve smallTargets',files:[]}]
  const next=await planWork(root,team,{assessment:{metrics:{smallTargets:2}},sources:{paths:[]}},async()=>({journey:'other'}))
  assert.equal(next.journey,'other');assert.equal(next.queue.length,0)
  const failed={journey:'x',files:[],queue:[]}
  advance(root,team,failed,'','failed','first');assert.equal(team.queue.length,1)
  advance(root,team,failed,'','blocked','second');assert.equal(team.queue.length,0)
  assert.deepEqual(team.unresolved,[{journey:'x',reason:'second'}])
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
