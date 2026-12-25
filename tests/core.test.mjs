import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import os from 'node:os'
import {chromium} from 'playwright'
import {home,save,read,control} from '../state.mjs'
import {applyEdits,snapshot,restricted,patch} from '../workspace.mjs'
import {validate,host,chromiumRun,desktopRun} from '../web.mjs'

const tmp=()=>fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-'))
test('snapshot includes staged, unstaged and untracked source, excludes secrets and links',t=>{
  const base=tmp(),src=base+'/src'
  t.after(()=>fs.rmSync(base,{recursive:true}))
  fs.mkdirSync(src);fs.writeFileSync(src+'/a.js','one')
  const git=(...args)=>execFileSync('git',args,{cwd:src})
  git('init','-q');git('add','a.js')
  fs.writeFileSync(src+'/a.js','two')
  fs.writeFileSync(src+'/b.js','local')
  fs.writeFileSync(src+'/.env','excluded')
  fs.writeFileSync(src+'/cred.js','const password="do-not-include-ever"')
  fs.symlinkSync(src+'/a.js',src+'/link')
  const f=snapshot(src,base+'/base')
  assert.deepEqual(Object.keys(f),['a.js','b.js'])
  assert.equal(fs.readFileSync(base+'/base/a.js','utf8'),'two')
  fs.cpSync(base+'/base',base+'/candidate',{recursive:true})
  const e=[{file:'a.js',find:'two',replace:'three'}]
  applyEdits(base+'/candidate',f,e)
  assert.match(patch(base,e),/\+three/)
  assert.equal(fs.readFileSync(src+'/a.js','utf8'),'two')
  assert.throws(()=>applyEdits(base+'/candidate',f,e))
  for(const file of ['tests/foo.js','a.test.js','../a.js','auth.js','config.js','README.md','deploy.sh']){
    assert.throws(()=>applyEdits(base+'/candidate',{[file]:1},[{file,find:'a',replace:'b'}]),/Disallowed/)
  }
})
test('invalid tests cannot be counted as passes',()=>{
  for(const steps of [[],[{op:'click',selector:'button'}],[{op:'text',selector:'span'}],[{op:'contains',value:'',selector:'span'}],[{op:'exec',selector:'*'}]])assert.throws(()=>validate({title:'bad',steps}))
})
test('sandbox restricts reads and writes to working copy and prevents external project changes',async t=>{
  const tmpdir=tmp(),d=tmpdir+'/work'
  t.after(()=>fs.rmSync(tmpdir,{recursive:true}))
  fs.mkdirSync(d);fs.writeFileSync(tmpdir+'/original','untouched')
  const c=restricted(d,[process.execPath,'-e',`const fs=require('fs');for(const op of [()=>fs.readFileSync('../original'),()=>fs.writeFileSync('../original','changed')]){let ok=false;try{op()}catch{ok=true}if(!ok)process.exit(1)}fs.writeFileSync('copy','ok')`])
  assert.equal((await once(c,'close'))[0],0)
  assert.equal(fs.readFileSync(d+'/copy','utf8'),'ok')
  assert.equal(fs.readFileSync(tmpdir+'/original','utf8'),'untouched')
})
test('one project owner, focus pause, stale capture rejection, explicit stop and resume protection',async t=>{
  const d=tmp(),root=home(d)
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(d,{recursive:true})})
  save(root+'/control.json',{mode:'desktop',owner:'first',beat:Date.now(),epoch:'abc'})
  save(root+'/lock.json',{pid:process.pid})
  const h={url:'http://127.0.0.1:10001/',receipt:()=>({ok:true})}
  const pending=desktopRun(root,h,d+'/image.png',()=>{})
  const {id}=read(root+'/request.json')
  assert.equal(control(d,{action:'pulse',owner:'second'}).other,true)
  assert.throws(()=>control(d,{action:'capture',owner:'second',id,mirror:true}))
  assert.throws(()=>control(d,{action:'capture',owner:'first',id:'stale',mirror:true}))
  await new Promise(r=>setTimeout(r,450))
  assert.equal(read(root+'/request.json').ready,true)
  control(d,{action:'capture',owner:'first',id,mirror:true})
  assert.equal((await pending).ok,true)
  control(d,{action:'pause'})
  assert.equal(control(d,{action:'pulse',owner:'first'}).mode,'paused')
  control(d,{action:'stop'})
  assert.equal(control(d,{action:'pulse',owner:'first'}).mode,'stopped')
})
test('browser reproduces defect, rejects bad change, fixes on clean state and detects adjacent regression',async t=>{
  const d=tmp(),b=await chromium.launch()
  t.after(async()=>{await b.close();fs.rmSync(d,{recursive:true})})
  const html=(n,a)=>'<button onclick="this.textContent='+n+'">Run</button><span>'+a+'</span>'
  const main={title:'count',steps:[{op:'click',selector:'button'},{op:'text',selector:'button',value:'1'}]}
  const control={title:'state',steps:[{op:'text',selector:'span',value:'safe'}]}
  for(const [n,a,check,guard] of [[0,'safe',false,true],[2,'safe',false,true],[1,'broken',true,false],[1,'safe',true,true]]){
    fs.writeFileSync(d+'/index.html',html(n,a))
    const h=await host(d,{},null)
    try{
      assert.equal((await chromiumRun(b,h,main,d+'/main.png')).ok,check)
      assert.equal((await chromiumRun(b,h,control,d+'/guard.png')).ok,guard)
    }finally{h.close()}
  }
})
