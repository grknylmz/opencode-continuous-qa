import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {home,save,read} from '../state.mjs'
import {attach,createFeed,due,fromNote,fromReply,outcome,watch} from '../feed.mjs'

test('a chat shows one block per round, never repeats lines and follows the newest chat',async t=>{
  const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-feed-')),root=home(d),id=root.split('/').at(-1).slice(0,8)
  t.after(()=>{fs.rmSync(root,{recursive:true,force:true});fs.rmSync(d,{recursive:true})})
  const say=createFeed(root)
  save(root+'/profile.json',{directory:d});save(root+'/control.json',{mode:'team',beat:Date.now()})
  say('Old','before the chat',{round:1})
  assert.equal(due(root),undefined,'no chat attached')
  attach(root,'ses_a');assert.equal(due(root),undefined,'old lines are not replayed')
  say('Tester','Running: x',{round:2});say('Builder','Working',{round:2});say('Tester','Running: x',{round:2});say('Builder','Working',{round:2});say('Result','Fixed',{round:2,end:true});say('Planner','Next',{round:3})
  assert.equal(due(root),'ses_a')
  let out='';await watch(id,s=>out+=s)
  assert.match(out,/round 2/);assert.equal(out.match(/Running: x/g).length,1);assert.equal(out.match(/Working/g).length,1);assert.match(out,/Result +Fixed/);assert.doesNotMatch(out,/before|Next/)
  assert.equal(due(root),'ses_a','the next round is waiting')
  out='';const live=watch(id,s=>out+=s,{poll:20})
  setTimeout(()=>say('Tester','later line',{round:3}),60);setTimeout(()=>save(root+'/control.json',{mode:'stopped',beat:Date.now()}),200)
  await live;assert.match(out,/round 3[\s\S]*Next[\s\S]*later line[\s\S]*Stopped/)
  save(root+'/control.json',{mode:'team',beat:Date.now()})
  say('Builder','Working on a change',{round:4})
  out='';await watch(id,s=>out+=s,{poll:20,alive:60,block:200})
  assert.match(out,/round 4[\s\S]*Builder +still working/);assert.equal(due(root),'ses_a','a busy round goes on in the next block')
  out='';await watch(id,s=>out+=s,{poll:20,alive:60,block:100});assert.match(out,/Builder +still working/);assert.doesNotMatch(out,/round/)
  out='';const old=watch(id,s=>out+=s,{poll:20});setTimeout(()=>attach(root,'ses_b'),60);await old
  assert.equal(read(root+'/chat.json').session,'ses_b')
  await assert.rejects(watch('../../x'),/Unknown project/)
})
test('feed lines are short and written for people',()=>{
  assert.equal(fromNote('Baseline','x'),undefined)
  assert.deepEqual(fromNote('Reproduce','Reset works'),['Tester','Running: Reset works'])
  const rows=fromReply('builder',{summary:'Restore total',edits:[{file:'a.js',find:'a',replace:'b\nc'}],create:[{file:'n.js',content:'x\ny'}]})
  assert.deepEqual(rows.map(r=>r[1]),['Restore total','Editing a.js  +2 −1','New file n.js  +2'])
  assert.match(fromReply('verifier',{defect:false,reason:'bad selector'})[1],/Wrong test/)
  assert.match(fromReply('designer',{explore:{route:'/a',steps:[1]}})[1],/\/a after 1 step/)
  assert.match(outcome({phase:'Blocked',detail:'limit reached'},300),/limit reached Next attempt in 5 min/)
})
