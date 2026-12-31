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
  await assert.rejects(go({model:'a/b',focus:' '}),/Add a goal/)
  assert.match(describeTeam(app),/not been started/)
  try{
    assert.equal((await go({model:'a/b#low',focus:'chat'})).result,'started');await up()
    assert.equal((await go({model:'a/b#low',focus:'chat'})).result,'running')
    await assert.rejects(go({focus:'other'}),/Pick a model/)
    assert.equal(inspect(app).mode,'team')
    assert.equal((await go({model:'a/c',focus:'workspaces'})).result,'restarted');await up()
    assert.equal(inspect(app).focus,'workspaces');assert.equal(inspect(app).model,'a/c')
    assert.match(describeTeam(app),/Goal: workspaces/)
    control(app,{action:'pause'});for(let i=0;i<100&&inspect(app).live;i++)await wait(100)
    assert.equal((await go({})).result,'resumed');await up()
  }finally{control(app,{action:'stop'});for(let i=0;i<100&&inspect(app).live;i++)await wait(100)}
  assert.match(describeTeam(app),/Factory: stopped/)
})

test('a model picked in the window is found before the session stores it, and nothing is guessed',async()=>{
  const {createPicks,parseModel,modelRef}=await import('../team.mjs')
  const p=createPicks()
  let t=Date.now();assert.equal(await p.find('s',2000),undefined);assert.ok(Date.now()-t<200,'no wait without a window')
  p.set('','a/draft');assert.equal(await p.find('s',250),'a/draft')
  p.set('other','a/other');p.set('s','a/old')
  const found=p.find('s',2000);setTimeout(()=>p.set('s','a/new#high'),150)
  assert.equal(await found,'a/new#high')
  assert.deepEqual(parseModel('x/y/z#low'),{providerID:'x',id:'y/z',variant:'low'});assert.equal(modelRef(parseModel('x/y/z#low')),'x/y/z#low')
  assert.throws(()=>parseModel('nope'),/provider/)
})

test('the model question works on an OpenCode that gives plugins no forms',async t=>{
  const {serverForms}=await import('../team.mjs')
  const tmp=fs.mkdtempSync(os.tmpdir()+'/ocqa-form-'),cli=tmp+'/cli';t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
  fs.writeFileSync(cli,'#!'+process.execPath+'\nconsole.log(JSON.stringify({data:{id:"frm_1",args:process.argv.slice(2)}}))\n',{mode:0o755})
  const forms=serverForms(cli,tmp),made=await forms.create({sessionID:'ses_1',title:'Which?',fields:[]})
  assert.equal(made.id,'frm_1');assert.deepEqual(made.args,['api','post','/api/session/ses_1/form','--data','{"title":"Which?","fields":[]}'])
  assert.deepEqual((await forms.get({sessionID:'ses_1',formID:'frm_1'})).args,['api','get','/api/session/ses_1/form/frm_1'])
  fs.writeFileSync(cli,'#!/bin/sh\necho "HTTP 404" >&2\nexit 1\n');await assert.rejects(forms.create({sessionID:'x'}),/could not ask in the chat. HTTP 404/)
})
