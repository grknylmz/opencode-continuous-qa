import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'

// No provider or running OpenCode service. Only signal workers launched in
// this test's private directory, after verifying the exact command and epoch.
test('a suspended worker wakes, a dead worker is replaced and Stop prevents respawn',{timeout:30000},async t=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'qa-worker-')))
  const app=tmp+'/app',plugin=tmp+'/plugin'
  const source=fileURLToPath(new URL('../',import.meta.url))
  const oldHome=process.env.HOME
  process.env.HOME=tmp
  t.after(()=>{
    if(oldHome===undefined)delete process.env.HOME
    else process.env.HOME=oldHome
    fs.rmSync(tmp,{recursive:true,force:true})
  })
  fs.mkdirSync(app)
  fs.mkdirSync(plugin)
  fs.writeFileSync(app+'/demo.js','export const demo = true')
  for(const name of fs.readdirSync(source).filter(x=>x.endsWith('.mjs')))fs.copyFileSync(path.join(source,name),plugin+'/'+name)
  fs.symlinkSync(path.join(source,'node_modules'),plugin+'/node_modules')
  const {control,save,read,home}=await import(pathToFileURL(plugin+'/state.mjs'))
  const root=home(app),lock=root+'/lock.json'
  assert.ok(root.startsWith(tmp+'/'))
  save(plugin+'/runtime.json',{node:process.execPath,cli:'/usr/bin/false'})
  save(root+'/profile.json',{runSeconds:30,dailyCalls:1,keepRuns:4})
  save(root+'/budget.json',{day:new Date().toISOString().slice(0,10),calls:1})
  const pulse=()=>control(app,{action:'pulse',owner:'local-test'})
  const until=async fn=>{
    for(let i=0;i<120;i++){
      if(fn())return
      await wait(50)
    }
    assert.fail('Timed out waiting for worker state')
  }
  control(app,{action:'team',model:'test/model',owner:'local-test'})
  const epoch=read(root+'/control.json').epoch
  const stop=async()=>{
    control(app,{action:'stop'})
    await until(()=>!fs.existsSync(lock))
  }
  try{
    await until(()=>read(root+'/status.json').phase==='Blocked')
    const pid=read(lock).pid
    const signal=name=>{
      assert.equal(read(lock).pid,pid)
      assert.equal(read(lock).epoch,epoch)
      const cmd=execFileSync('/bin/ps',['-ww','-p',String(pid),'-o','command='],{encoding:'utf8'}).trim()
      assert.ok(cmd.endsWith(' '+plugin+'/worker.mjs '+app+' '+epoch))
      process.kill(pid,name)
    }
    signal('SIGSTOP')
    await until(()=>execFileSync('/bin/ps',['-p',String(pid),'-o','stat='],{encoding:'utf8'}).includes('T'))
    // Age just the fixture clock instead of spending 16 seconds asleep.
    const age=seconds=>fs.utimesSync(lock,new Date(),new Date(Date.now()-seconds*1000))
    age(19)
    pulse()
    assert.equal(read(root+'/recoveries.json').at(-1).signal,'SIGCONT')
    await until(()=>Date.now()-fs.statSync(lock).mtimeMs<1500)
    signal('SIGKILL')
    await until(()=>!pulse().live)
    const ctl=read(root+'/control.json')
    save(root+'/control.json',{...ctl,spawned:Date.now()-16000})
    pulse()
    assert.equal(read(root+'/recoveries.json').length,1,'honor the fresh-lock grace period')
    age(8)
    pulse()
    await until(()=>read(lock).pid&&read(lock).pid!==pid)
    assert.equal(read(lock).epoch,epoch)
    assert.equal(read(root+'/recoveries.json').at(-1).pid,read(lock).pid)
    assert.equal(read(root+'/budget.json').calls,1)
  }finally{await stop()}
  assert.equal(pulse().mode,'stopped')
  assert.equal(pulse().live,false)
})
