import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'

test('one command starts the team, repeats safely, changes focus and never stops a run for invalid input',{timeout:60000},async t=>{
  const tmp=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-command-')),app=tmp+'/app',plugin=tmp+'/plugin'
  const source=fileURLToPath(new URL('../',import.meta.url)),oldHome=process.env.HOME
  process.env.HOME=tmp
  t.after(()=>{process.env.HOME=oldHome;fs.rmSync(tmp,{recursive:true,force:true})})
  fs.mkdirSync(app);fs.mkdirSync(plugin);fs.writeFileSync(app+'/demo.txt','nothing to run')
  for(const f of fs.readdirSync(source).filter(x=>x.endsWith('.mjs')))fs.copyFileSync(path.join(source,f),plugin+'/'+f)
  fs.symlinkSync(source+'node_modules',plugin+'/node_modules')
  const {startTeam,describeTeam}=await import(pathToFileURL(plugin+'/team.mjs'))
  const {control,inspect,save}=await import(pathToFileURL(plugin+'/state.mjs'))
  save(plugin+'/runtime.json',{node:process.execPath,cli:'/usr/bin/false'})
  const up=async()=>{for(let i=0;i<100&&!inspect(app).live;i++)await wait(50);assert.ok(inspect(app).live)}
  const go=x=>startTeam(app,{owner:'desktop:1',...x})
  await assert.rejects(go({model:'a/b',focus:' '}),/focus on/)
  assert.match(describeTeam(app),/No team/)
  try{
    assert.equal((await go({model:'a/b#low',focus:'chat'})).result,'started');await up()
    assert.equal((await go({model:'a/b#low',focus:'chat'})).result,'running')
    await assert.rejects(go({focus:'other'}),/Pick a model/)
    assert.equal(inspect(app).mode,'team')
    assert.equal((await go({model:'a/c',focus:'workspaces'})).result,'restarted');await up()
    assert.equal(inspect(app).focus,'workspaces');assert.equal(inspect(app).model,'a/c')
    assert.match(describeTeam(app),/Focus: workspaces/)
    control(app,{action:'pause'});for(let i=0;i<100&&inspect(app).live;i++)await wait(100)
    assert.equal((await go({})).result,'resumed');await up()
  }finally{control(app,{action:'stop'});for(let i=0;i<100&&inspect(app).live;i++)await wait(100)}
  assert.match(describeTeam(app),/Team: stopped/)
})
