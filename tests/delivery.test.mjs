import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {openDelivery,supported} from '../delivery.mjs'

const body=(price,label)=>'export const price = n => n * '+price+'\n// one\n// two\n// three\n// four\nexport const label = "'+label+'"\n'
function repo(t){
  const top=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-delivery-')),dir=top+'/app',root=top+'/state'
  t.after(()=>fs.rmSync(top,{recursive:true,force:true}))
  fs.mkdirSync(dir);fs.mkdirSync(root)
  const git=(...a)=>execFileSync('/usr/bin/git',['-c','user.name=Test','-c','user.email=test@example.invalid',...a],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  git('init','-q','-b','main');git('config','user.name','Test');git('config','user.email','test@example.invalid')
  fs.writeFileSync(dir+'/app.js',body(1,'old'));fs.writeFileSync(dir+'/other.js','1\n')
  git('add','.');git('commit','-qm','start')
  const profile={focus:'Prices must be right!'}
  assert.equal(supported(dir,profile),true)
  const d=openDelivery({root,dir,profile}),notes=[]
  const fix=(file,text)=>{fs.writeFileSync(d.tree+'/'+file,text);return d.commit('Fix '+file,[file])}
  const change=(file,text)=>{fs.writeFileSync(dir+'/'+file,text);git('commit','-qam','Project change to '+file)}
  return {dir,root,git,d,fix,change,notes,note:(...x)=>notes.push(x)}
}
const fail=()=>assert.fail('no agent needed')
test('fixes stay on their own branch until a checked fast-forward',t=>{
  const {dir,git,d,fix}=repo(t)
  d.prepare();fix('app.js',body(2,'old'))
  assert.equal(git('rev-parse','--abbrev-ref','HEAD'),'main')
  assert.equal(fs.readFileSync(dir+'/app.js','utf8'),body(1,'old'))
  assert.equal(d.pending(),1);assert.equal(d.store().branch,'factory/prices-must-be-right')
  d.prepare();assert.equal(d.pending(),1,'a restart keeps commits')
  assert.throws(()=>d.finish(git('rev-parse','main')),/changed after its final check/)
  const r=d.finish(d.head())
  assert.equal(r.merged,true);assert.equal(fs.readFileSync(dir+'/app.js','utf8'),body(2,'old'))
  assert.equal(git('status','--porcelain'),'');assert.equal(d.pending(),0)
  assert.equal(d.store().branch,'factory/prices-must-be-right-2')
})
test('an agent combines a real conflict, and a failed check asks again with the reason',async t=>{
  const {dir,git,d,fix,change,note}=repo(t)
  d.prepare();fix('app.js',body(2,'old'))
  change('app.js',body('1 + tax','new'))
  const asked=[]
  const ask=async(role,task,input)=>{
    asked.push(input);assert.equal(input.blocks.length,1)
    assert.match(input.blocks[0].fix,/n \* 2/);assert.match(input.blocks[0].current,/tax/)
    return {blocks:[{id:0,text:asked.length===1?'export const price = n => n * 1 + tax':'export const price = n => n * 2 + tax'}]}
  }
  const check=async tree=>{if(!fs.readFileSync(tree+'/app.js','utf8').includes('* 2'))throw Error('price of two is wrong')}
  const r=await d.sync({ask,note,check})
  assert.deepEqual(r.conflicts,['app.js']);assert.equal(asked.length,2);assert.match(asked[1].feedback,/price of two/)
  assert.equal(fs.readFileSync(d.tree+'/app.js','utf8'),body('2 + tax','new'))
  assert.equal(d.finish(d.head()).merged,true)
  assert.equal(fs.readFileSync(dir+'/app.js','utf8'),body('2 + tax','new'));assert.equal(git('status','--porcelain'),'')
})
test('without a way to combine them, each commit goes on top of the newest code or is lost as a whole',async t=>{
  const {d,fix,change,note}=repo(t)
  d.prepare();const price=fix('app.js',body(2,'old')),other=fix('other.js','2\n');change('app.js',body(9,'old'))
  const told=[],before=d.head()
  // A model that is away says nothing about the changes, so all of them stay.
  await assert.rejects(d.sync({ask:async()=>{throw Object.assign(Error('no credit'),{provider:true})},note,check:fail}),/no credit/);assert.equal(d.head(),before)
  const r=await d.sync({ask:async()=>({blocks:[]}),note,check:async(tree,{last})=>{assert.deepEqual(last.lost,[price]);assert.equal(await last.onGoal(async()=>fs.readFileSync(tree+'/other.js','utf8')),'1\n')},replan:(...x)=>told.push(...x)})
  assert.deepEqual(told,[[price],{[other]:d.head()}]);assert.deepEqual(r.lost,[price]);assert.equal(d.pending(),1)
  assert.equal(fs.readFileSync(d.tree+'/app.js','utf8'),body(9,'old'));assert.equal(fs.readFileSync(d.tree+'/other.js','utf8'),'2\n')
})
test('changes that do not work without a lost one are lost too',async t=>{
  const {git,d,fix,change,note}=repo(t)
  d.prepare();const one=fix('app.js',body(2,'old')),two=fix('other.js','2\n');change('app.js',body(9,'old'))
  const r=await d.sync({ask:async()=>({blocks:[]}),note,check:async()=>{throw Error('broken')}})
  assert.deepEqual(r.lost,[one,two]);assert.equal(d.pending(),0);assert.equal(d.head(),git('rev-parse','main'))
  assert.equal(d.prepare()&&fs.readFileSync(d.tree+'/other.js','utf8'),'1\n')
})
test('a file deleted by the project stays deleted, and a clean merge needs no agent',async t=>{
  const {git,d,fix,change,note}=repo(t)
  d.prepare();fix('other.js','2\n');git('rm','-q','other.js');git('commit','-qm','remove')
  assert.deepEqual((await d.sync({ask:fail,note,check:async()=>{}})).dropped,['other.js'])
  assert.equal(fs.existsSync(d.tree+'/other.js'),false)
  fix('app.js',body(2,'old'));change('app.js',body(1,'new'))
  assert.deepEqual((await d.sync({ask:fail,note,check:async()=>{}})).conflicts,[])
  assert.equal(fs.readFileSync(d.tree+'/app.js','utf8'),body(2,'new'))
})
test('uncommitted edits are never touched, and the merge succeeds once they are committed',async t=>{
  const {dir,git,d,fix,note}=repo(t)
  d.prepare();fix('app.js',body(2,'old'))
  fs.writeFileSync(dir+'/app.js',body(1,'mine'))
  const r=d.finish(d.head())
  assert.equal(r.merged,false);assert.match(r.waiting,/Commit those edits/)
  assert.equal(fs.readFileSync(dir+'/app.js','utf8'),body(1,'mine'));assert.equal(d.pending(),1)
  git('commit','-qam','mine')
  await d.sync({ask:fail,note,check:async()=>{}})
  assert.equal(d.finish(d.head()).merged,true);assert.equal(fs.readFileSync(dir+'/app.js','utf8'),body(2,'mine'))
})
test('fixes the person already rebased into the project are not delivered twice',t=>{
  const {git,d,fix,change}=repo(t)
  d.prepare();fix('app.js',body(2,'old'));change('other.js','3\n')
  git('cherry-pick',d.head())
  assert.equal(d.pending(),0)
})
