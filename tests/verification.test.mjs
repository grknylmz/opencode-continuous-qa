import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {home,save,hash} from '../state.mjs'
import {replayPatch} from '../replay.mjs'
import {dashboard} from '../dashboard.mjs'

test('replay rejects changed expectations, changed patches and stale sources',async t=>{
  const dir=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-')),root=home(dir)
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(dir,{recursive:true})})
  const pack=dir+'/case'
  const original={primary:{title:'locked'},adjacent:{title:'control'}}
  save(pack+'/test.json',original)
  const report={phase:'Verified',testHash:hash(JSON.stringify(original)),patchHash:hash('example')}
  save(pack+'/report.json',report)
  fs.writeFileSync(pack+'/verified.patch','modified')
  await assert.rejects(replayPatch(dir,pack),/modified/)
  fs.writeFileSync(pack+'/verified.patch','example')
  save(pack+'/test.json',{primary:{title:'weaker'}})
  await assert.rejects(replayPatch(dir,pack),/modified/)
  save(pack+'/test.json',original)
  save(pack+'/baseline.json',{'index.js':'stale'})
  await assert.rejects(replayPatch(dir,pack),/Stale/)
})
test('dashboard rejects unauthorized control and does not start on view',async t=>{
  const dir=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-'))
  const panel=await dashboard(dir,'test/model')
  t.after(()=>{panel.close();fs.rmSync(dir,{recursive:true})})
  assert.equal((await fetch(panel.url)).status,200)
  const response=await fetch(panel.url,{method:'POST',headers:{origin:'https://example.invalid'},body:JSON.stringify({action:'start'})})
  assert.equal(response.status,403)
  assert.ok(!fs.existsSync(home(dir)+'/control.json'))
})
