import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {hash,read,save,spread} from '../state.mjs'
import {engineer,recheck} from '../engineering.mjs'
import {laboratory,signature} from '../lab.mjs'
import {createPool} from '../pool.mjs'
import {snapshot} from '../workspace.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-parallel-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
const probe=n=>({title:'case '+n,input:String(n),expected:'ok',exit:0})
test('work is spread over a few workers, keeps its order, and ends before a failure is reported',async()=>{
  let active=0,most=0
  const job=async n=>{most=Math.max(most,++active);await wait(5);active--;if(n===3)throw Error('three');return n*2}
  assert.deepEqual(await spread([1,2,4,5,6],2,job),[2,4,8,10,12])
  assert.equal(most,2)
  await assert.rejects(spread([3,1,2],3,job),/three/)
  assert.equal(active,0)
})
test('saved tests run side by side in separate copies, and a real failure still stops the change',async()=>{
  let active=0,most=0;const labels=[]
  const lab=laboratory({run:'/unused',profile:{command:['x'],parallel:3},files:{},onCopy:async(src,label,fn)=>{labels.push(label);most=Math.max(most,++active);await wait(10);try{return await fn(src)}finally{active--}},
    execute:async(src,args)=>({code:0,stdout:args.at(-1)==='4'?'wrong':'ok'})})
  const checks=await lab.verify('/src',[0,1,2,3].map(probe),'x')
  assert.deepEqual(checks.map(c=>c.title),[0,1,2,3].map(n=>'case '+n))
  assert.equal(most,3);assert.equal(new Set(labels).size,4)
  await assert.rejects(lab.verify('/src',[0,1,4,2].map(probe),'x'),/Regression in case 4/)
  const {kept,failed}=await recheck(lab,'/src',[4,0,1].map(probe),'x')
  assert.deepEqual([kept.map(t=>t.input),failed.map(f=>f.test.input)],[['0','1'],['4']])
})
test('checks that share a warm server start it once',{timeout:60000},async t=>{
  const d=temp(t),dir=d+'/app',src=d+'/src'
  fs.mkdirSync(dir);fs.mkdirSync(src)
  fs.writeFileSync(src+'/server.js',"require('http').createServer((q,r)=>r.end('ok')).listen(process.argv[2],'127.0.0.1')")
  let starts=0
  const pool=createPool({root:d,dir,profile:()=>({serve:[process.execPath,'server.js','{port}'],startSeconds:20}),track:c=>{c.stop=()=>{try{process.kill(-c.pid,'SIGKILL')}catch{}};return c},tell:(who,text)=>{if(/^Starting/.test(text))starts++}})
  t.after(()=>pool.close())
  const origins=await Promise.all([1,2,3,4].map(()=>pool.backend('work',src)))
  assert.equal(new Set(origins).size,1);assert.ok(origins[0]);assert.equal(starts,1)
})
// The bank holds a test that already fails today, or one that only the change breaks.
async function repair(t,saved){
  const root=temp(t),dir=root+'/src',run=root+'/run',base=run+'/base'
  fs.mkdirSync(dir);fs.writeFileSync(dir+'/math.js','export const value = 0')
  const files=snapshot(dir,base),fingerprint=hash(JSON.stringify(files)),profile={command:['ignored']},tests=[probe('always'),saved]
  save(root+'/team.json',{baseline:fingerprint,checked:fingerprint,config:signature(profile),tests,testHash:hash(JSON.stringify(tests)),suite:{status:'passed'},history:[],round:0,files:[]})
  const rule={primary:v=>v>=1,always:()=>true,outdated:()=>false,guarded:v=>v<1}
  const execute=async(src,args)=>({code:0,stdout:rule[args.at(-1)](Number(fs.readFileSync(src+'/math.js','utf8').at(-1)))?'ok':'wrong'})
  const ask=async role=>({scout:{items:[{journey:'value 1',kind:'bug'}]},designer:{primary:probe('primary'),adjacent:probe('always')},builder:{cause:'wrong value',edits:[{file:'math.js',find:'value = 0',replace:'value = 1'}]},verifier:{accept:true,reason:'review'}})[role]
  let phase
  const done=engineer({root,dir,run,base,files,fingerprint,profile,ask,carry:true,note:p=>phase=p,existing:async()=>({status:'passed'}),onCopy:(src,label,fn)=>fn(src),execute,current:()=>true})
  const error=await done.then(()=>undefined,e=>e)
  return {error,phase,team:read(root+'/team.json')}
}
test('a saved test that also fails without the change is set aside and looked at later',async t=>{
  const {error,phase,team}=await repair(t,probe('outdated'))
  assert.equal(error,undefined);assert.equal(phase,'Verified')
  assert.deepEqual(team.tests.map(t=>t.input),['primary','always'])
  assert.match(team.recheck[0].title,/case outdated/)
})
test('a saved test that only the change breaks still rejects it',async t=>{
  const {error,team}=await repair(t,probe('guarded'))
  assert.match(error.message,/Regression in case guarded/)
  assert.deepEqual(team.tests.map(t=>t.input),['always','guarded'])
  assert.equal(team.recheck,undefined)
})
