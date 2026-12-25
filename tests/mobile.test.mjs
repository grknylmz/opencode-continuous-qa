import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {chromium} from 'playwright'
import {engineer} from '../engineering.mjs'
import {signature} from '../lab.mjs'
import {hash,read,save} from '../state.mjs'
import {snapshot} from '../workspace.mjs'

test('mobile layout uses measured overflow and saved behavior, independent of decorative heading spacing',async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-layout-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const dir=root+'/studio',run=root+'/round',base=run+'/base'
  fs.cpSync(new URL('../examples/print-studio',import.meta.url),dir,{recursive:true})
  const files=snapshot(dir,base),fingerprint=hash(JSON.stringify(files))
  // The actual demo contains nonbreaking spaces in the shop heading.
  assert.match(fs.readFileSync(dir+'/index.html','utf8'),/&nbsp;/)
  const tests=[
    {title:'One print',steps:[{op:'text',selector:'#total',value:'€12'}]},
    {title:'Edition',steps:[{op:'text',selector:'#edition',value:'250'}]}
  ]
  save(root+'/team.json',{baseline:fingerprint,config:signature({}),round:3,files:[],history:[],tests})
  const agents=[]
  const ask=async(role,task,input)=>{
    agents.push(role)
    if(role==='coordinator')return {journey:'Load page at 390px viewport width and check for horizontal scrolling'}
    if(role==='visual')return {imageReceived:true,observed:'The form extends past the right edge'}
    if(role==='ux')return {cause:'Fixed width',edits:[{file:'style.css',find:'width: 540px;',replace:'width: 540px; max-width: 100%;'}]}
    if(role==='verifier'){
      assert.equal(input.finalMetrics.metrics.overflowPixels,0)
      assert.deepEqual(input.proof[0].gains,['overflowPixels'])
      return {accept:true,reason:'Measured improvement'}
    }
    assert.fail('Unexpected agent '+role+' for a measured layout task')
  }
  let phase
  await engineer({root,dir,run,base,files,fingerprint,profile:{},browser,ask,
    note:name=>{phase=name},existing:async()=>({status:'not configured'}),
    onCopy:(src,label,fn)=>fn(src),current:()=>true})
  assert.equal(phase,'Verified')
  assert.deepEqual(agents,['coordinator','visual','ux','verifier'])
  assert.deepEqual(read(run+'/test.json'),tests)
  assert.equal(read(run+'/proof.json')[0].without.overflowPixels,150)
  assert.deepEqual(snapshot(dir,null),files)
})
