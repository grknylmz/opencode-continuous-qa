import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {chromium} from 'playwright'
import {engineer} from '../engineering.mjs'
import {signature} from '../lab.mjs'
import {read,hash,save} from '../state.mjs'
import {snapshot} from '../workspace.mjs'

test('two complementary proposals for one reset must satisfy both locked assertions',async t=>{
  const root=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/qa-reset-'))
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  const browser=await chromium.launch()
  t.after(()=>browser.close())
  const dir=root+'/studio',run=root+'/round',base=run+'/base'
  fs.cpSync(new URL('../examples/print-studio',import.meta.url),dir,{recursive:true})
  const files=snapshot(dir,base),fingerprint=hash(JSON.stringify(files))
  const primary={title:'Reset after invalid input',steps:[
    {op:'fill',selector:'#quantity',value:'0'},{op:'click',selector:'#quote'},
    {op:'text',selector:'#total',value:'Check quantity'},{op:'click',selector:'#reset'},
    {op:'value',selector:'#quantity',value:'1'},{op:'text',selector:'#total',value:'€12'},
    {op:'text',selector:'#shipping',value:'Pickup'}
  ]}
  const adjacent={title:'One print',steps:[{op:'click',selector:'#quote'},{op:'text',selector:'#total',value:'€12'}]}
  // The designer picks an unrelated broken feature as a control.
  // An earlier passing case must be rerun before the runner freezes the pair.
  const broken={title:'One print with delivery',steps:[{op:'click',selector:'#delivery'},{op:'text',selector:'#total',value:'€17'}]}
  save(root+'/team.json',{baseline:fingerprint,config:signature({}),round:1,files:[],history:[],tests:[adjacent]})
  let edits=0,phase
  const ask=async(role,task,input)=>{
    if(role==='scout')return {items:[{journey:primary.title,files:['reset.js'],kind:'bug'}]}
    if(role==='designer')return {primary,adjacent:broken}
    if(role==='inspector')return {imageReceived:true,observed:'Print form'}
    if(role==='builder'){
      const change=edits++===0?{find:"quantity.value = '0';",replace:"quantity.value = '1';"}:{find:"total.textContent = '€0';",replace:"total.textContent = '€12';"}
      return {cause:'Restore the initial form',edits:[{file:'reset.js',...change}]}
    }
    if(role==='verifier'){
      if(!input.finalChecks)return {defect:true}
      assert.ok(input.finalChecks.every(x=>x.ok))
      return {accept:true,reason:'Verified both fields'}
    }
    assert.fail(role)
  }
  await engineer({root,dir,run,base,files,fingerprint,profile:{},browser,ask,
    note:name=>{phase=name},existing:async()=>({status:'not configured'}),
    onCopy:(src,label,fn)=>fn(src),current:()=>true})
  assert.equal(phase,'Verified')
  assert.equal(edits,2)
  assert.ok(fs.existsSync(run+'/saved-control.png'))
  assert.deepEqual(read(run+'/test.json'),[primary,adjacent])
  assert.deepEqual(read(root+'/team.json').files,['reset.js'])
  assert.deepEqual(snapshot(dir,null),files)
})
