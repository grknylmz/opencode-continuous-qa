import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {chromium} from 'playwright'
import {hash,read,save} from '../state.mjs'
import {architecture,audit,guard} from '../metrics.mjs'
import {host} from '../web.mjs'
import {combine} from '../lab.mjs'
import {engineer} from '../engineering.mjs'
import {snapshot} from '../workspace.mjs'

function temp(t){
  const dir=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-engine-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('syntax analysis finds TS cycles, identical bodies despite formatting, and decision complexity',t=>{
  const dir=temp(t)
  fs.writeFileSync(dir+'/a.ts',"import {b} from './b'; export function a(n:number){return Math.max(0, Math.floor(n)) * 12;}")
  fs.writeFileSync(dir+'/b.ts',"import {a} from './a'; export function b(n:number){ /* comment */ return Math.max( 0,Math.floor(n))*12; }")
  fs.writeFileSync(dir+'/c.js',"function c(n){"+'if(n>5)n--;'.repeat(10)+'}')
  const {metrics}=architecture(dir,snapshot(dir,null))
  assert.deepEqual(metrics,{duplicateBodies:1,cyclicModules:2,complexityExcess:2,parseFailures:0})
})
test('unmeasured wins, regressions and missing metrics fail closed',()=>{
  const base={duplicateBodies:2,unnamedControls:1,benchmark:100,blockingScripts:0}
  const run=(change,role)=>guard(base,{...base,...change},role)
  assert.deepEqual(run({duplicateBodies:1},'architect'),['duplicateBodies'])
  assert.throws(()=>run({duplicateBodies:1,unnamedControls:2},'architect'),/Regression/)
  assert.throws(()=>run({benchmark:94},'performance'),/No measurable/)
  assert.deepEqual(run({benchmark:89},'performance'),['benchmark'])
  assert.throws(()=>run({unnamedControls:undefined},'ux'),/Missing/)
  assert.throws(()=>run({duplicateBodies:1},'ux'),/No measurable/)
  assert.deepEqual(run({duplicateBodies:3},'builder'),[],'a repair may add structure')
  assert.throws(()=>run({unnamedControls:2},'builder'),/Regression/)
})
test('frozen tests remain active across rounds, reject vacuous probes',()=>{
  const test=n=>({title:'name'+n,steps:[{op:'text',selector:'output',value:String(n)}]})
  assert.equal(combine([test(1),test(2)],test(2),test(3),true).length,3)
  assert.throws(()=>combine([],test(1),test(1),true),/Duplicate/)
  assert.throws(()=>combine([],test(1),{title:'no',steps:[{op:'hidden',selector:'nothing'}]},true),/positive/)
})
test('mobile measurements reflect accessible names, overflow, parser blockers and actual replacement writes',async t=>{
  const dir=temp(t),b=await chromium.launch()
  t.after(()=>b.close())
  fs.writeFileSync(dir+'/app.js',"document.addEventListener('DOMContentLoaded',()=>{for(let i=0;i<20;i++)document.querySelector('output').textContent=String(i)})")
  const h=await host(dir,{},null)
  t.after(()=>h.close())
  for(const fixed of [false,true]){
    fs.writeFileSync(dir+'/index.html','<!doctype html><meta name="viewport" content="width=device-width"><script '+(fixed?'defer':'')+' src="app.js"></script><main style="width:'+(fixed?'90%':'640px')+'"><input '+(fixed?'aria-label="Name"':'')+'><output></output></main>')
    const {metrics}=await audit(b,h,dir+'/capture.png')
    assert.equal(metrics.unnamedControls,fixed?0:1)
    assert.equal(metrics.overflowPixels>0,!fixed)
    assert.equal(metrics.blockingScripts,fixed?0:1)
    assert.equal(metrics.replacementWrites,19)
  }
})
test('verified candidate survives restart, rejected review, tampering and source drift',async t=>{
  const root=temp(t),dir=root+'/src'
  fs.mkdirSync(dir)
  fs.writeFileSync(dir+'/math.js','export const value = 0')
  let count=0,state
  const probe=n=>({title:'case '+n,input:String(n),expected:'ok',exit:0})
  async function cycle({accept=true,drift=false}={}){
    const run=root+'/run'+(++count),base=run+'/base'
    const files=snapshot(dir,base),fingerprint=hash(JSON.stringify(files))
    const primary=count===1?1:2
    const ask=async(role)=>{
      if(role==='scout')return {items:[{journey:'value '+primary+(accept?'':' again'),kind:'bug'}]}
      if(role==='designer')return {primary:probe(primary),adjacent:probe(0)}
      if(role==='builder')return {cause:'wrong value',edits:[{file:'math.js',find:'value = '+(primary-1),replace:'value = '+primary}]}
      if(role==='verifier'){if(drift)fs.writeFileSync(dir+'/other.js','// external change');return {accept,reason:'review'}}
      throw Error('unexpected role')
    }
    const execute=async(src,args)=>({code:0,stdout:Number(fs.readFileSync(src+'/math.js','utf8').at(-1))>=Number(args.at(-1))?'ok':'wrong'})
    await engineer({root,dir,run,base,files,fingerprint,profile:{command:['ignored']},ask,note:(phase,detail,fields)=>state={phase,...fields},existing:async()=>({status:'passed'}),onCopy:(src,label,fn)=>fn(src),execute,current:()=>true})
    return read(root+'/team.json')
  }
  const first=await cycle()
  assert.equal(state.phase,'Verified')
  await assert.rejects(cycle({accept:false}),/review rejected/)
  assert.equal(read(root+'/team.json').run,first.run)
  await assert.rejects(cycle({drift:true}),/Source changed/)
  fs.rmSync(dir+'/other.js')
  const second=await cycle()
  assert.equal(second.tests.length,3)
  assert.match(fs.readFileSync(second.run+'/verified.patch','utf8'),/\+export const value = 2/)
  assert.equal(fs.readFileSync(dir+'/math.js','utf8'),'export const value = 0')
  fs.appendFileSync(second.run+'/verified.patch','tampered')
  await assert.rejects(cycle(),/patch changed/)
})
test('a later CLI case cannot silently replace a saved expected value or exit code',()=>{
  const ok={title:'example',input:'2',expected:'4',exit:0}
  const control={title:'zero',input:'0',expected:'0',exit:0}
  assert.throws(()=>combine([ok],{...ok,expected:'0'},control,false),/Conflicting/)
  assert.throws(()=>combine([ok],{...ok,exit:1},control,false),/Conflicting/)
})
test('cost benchmark uses the median, and a failed sample cannot count as a speedup',async t=>{
  const dir=temp(t)
  const {laboratory}=await import('../lab.mjs')
  const measure=values=>laboratory({profile:{benchmark:['test']},files:{},onCopy:(src,label,fn)=>fn(src),
    execute:async()=>({code:0,stdout:String(values.shift())})}).measure(dir,'base')
  const data=await measure([1,1000,3,7,9])
  assert.equal(data.metrics.benchmark,7)
  await assert.rejects(measure([1,2,0,3,2]),/positive/)
})
test('an old daily cap no longer blocks a round',async t=>{
  const {execFileSync}=await import('node:child_process')
  const {home,engine}=await import('../state.mjs')
  const dir=temp(t),root=home(dir)
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  fs.writeFileSync(dir+'/readme.txt','No runnable project')
  save(root+'/profile.json',{runSeconds:15,dailyCalls:1,intervalSeconds:300,keepRuns:1})
  save(root+'/control.json',{mode:'sprint',epoch:'test'})
  save(root+'/budget.json',{day:new Date().toISOString().slice(0,10),calls:500})
  execFileSync(process.execPath,[engine+'/worker.mjs',dir,'test'],{timeout:10000,stdio:'pipe'})
  assert.equal(read(root+'/control.json').mode,'complete')
  assert.match(read(root+'/status.json').detail,/Set route for static HTML/)
  assert.equal(fs.existsSync(root+'/lock.json'),false)
})
test('a mobile-titled regression also runs against the phone viewport',async t=>{
  const dir=temp(t),browser=await chromium.launch()
  t.after(()=>browser.close())
  const {laboratory}=await import('../lab.mjs')
  const lab=laboratory({run:dir,browser,profile:{},onCopy:(src,label,fn)=>fn(src)})
  const test={title:'Mobile layout',steps:[{op:'text',selector:'button',value:'Pay'}]}
  fs.writeFileSync(dir+'/index.html','<meta name="viewport" content="width=device-width"><button>Pay</button>')
  const [check]=await lab.verify(dir,[test],'test')
  assert.equal(check.mobile,true)
  fs.writeFileSync(dir+'/index.html','<meta name="viewport" content="width=device-width"><style>@media(max-width:500px){button{display:none}}</style><button>Pay</button>')
  await assert.rejects(lab.verify(dir,[test],'test'),/Mobile regression/)
})
