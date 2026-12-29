import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {engine,home,read,save} from '../state.mjs'
import {snapshot} from '../floor.mjs'
import {floor} from '../gui/floor.ts'
import {act,add,claimable,load,parallel,request,take,update,waits} from '../backlog.mjs'
import {seat} from '../sessions.mjs'
import {narrow,narrowed} from '../engineering.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/factory-together-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
const up=(root,n,pid=process.pid)=>save(seat(root,n)+'/lock.json',{pid,epoch:'e'})
function project(t,sessions=1){
  const dir=temp(t);fs.mkdirSync(dir+'/.git')
  const root=home(dir);t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  save(root+'/profile.json',{sessions,model:'p/m',focus:'g'});save(root+'/control.json',{mode:'team'})
  const put=(title,files=[],x={})=>{const i=add(root,{detail:title,kind:'bug',criteria:['x'],files});update(root,i.id,x);return i.id}
  return {dir,root,put,order:()=>load(root).items.filter(i=>i.status==='queued').map(i=>i.id)}
}
test('chosen items go first in their order and raise the number of sessions, never lower it',t=>{
  const {dir,root,put,order}=project(t),[a,b,c,d,e]=['A','B','C','D','E'].map(x=>put(x))
  parallel(dir,[d,b]);assert.deepEqual(order(),[b,d,a,c,e]);assert.equal(read(root+'/profile.json').sessions,2)
  request(dir,{op:'parallel',ids:[a,c,d,e]});assert.equal(read(root+'/profile.json').sessions,3,'three is the most')
  assert.deepEqual(order(),[d,a,c,e,b])
  parallel(dir,[a,b]);assert.equal(read(root+'/profile.json').sessions,3)
  assert.throws(()=>parallel(dir,[a,a]),/at least two/);assert.throws(()=>parallel(dir,undefined),/at least two/)
  update(root,a,{status:'shipped'});assert.throws(()=>parallel(dir,[a,b]),/no longer waiting/)
  act(root,{op:'edit',id:b,text:'Something else entirely'});assert.equal(load(root).items.find(i=>i.id===b).together,undefined)
})
test('a refused choice changes nothing',t=>{
  const {dir,root,put,order}=project(t),a=put('A'),b=put('B'),c=put('C')
  fs.rmSync(dir+'/.git',{recursive:true})
  assert.throws(()=>parallel(dir,[b,c]),/Git repository/);assert.deepEqual(order(),[a,b,c])
  assert.ok(!load(root).items.some(i=>i.together));assert.equal(read(root+'/profile.json').sessions,1)
})
test('chosen items share files, but still wait for what they build on and for technical work',t=>{
  const {dir,root,put}=project(t,2);up(root,1);up(root,2)
  const a=put('A',['x.js']),b=put('B',['x.js']),c=put('C',['x.js'])
  assert.equal(take(root,1).id,a);assert.equal(claimable(root,load(root),2),false)
  parallel(dir,[a,b]);assert.equal(take(root,2).id,b,'A had started when both were chosen')
  const item=id=>load(root).items.find(i=>i.id===id)
  update(root,a,{status:'ready'})
  assert.equal(waits(root,load(root),item(c),[2]),'Waits until you ship #'+a+', same files')
  assert.equal(waits(root,load(root),item(c),[]),undefined)
  update(root,a,{status:'active'});assert.equal(waits(root,load(root),item(c),[1,2]),'Waits for #'+b+', same files')
  update(root,b,{status:'queued',after:a});assert.equal(waits(root,load(root),item(b),[2]),'Waits for #'+a+', which it builds on')
  update(root,b,{after:undefined,lane:'architecture'});update(root,a,{lane:'performance'})
  assert.equal(take(root,2),undefined)
})
test('the panel selects items, starts them together and says why one waits',t=>{
  const {dir,root,put}=project(t);up(root,1)
  const a=put('A',['x.js'],{status:'active',session:1}),b=put('B',['x.js']),c=put('C'),d=put('D'),e=put('E')
  save(root+'/status.json',{phase:'Builder'});save(root+'/floor.json',{item:{id:a,title:'A'},station:'build',since:1,agents:{}})
  const draw=(data,picked)=>{
    const words=[],boxes=[],buttons=[],acts=[]
    const ui=new Proxy({},{get:(_,k)=>k==='text'?x=>words.push(x):k==='checkbox'?p=>boxes.push(p):k==='button'?p=>buttons.push(p):(p,kids)=>kids})
    floor(ui,data,{width:900,page:'floor',drawer:'work',tab:'backlog',picked},(...x)=>acts.push(x))
    return {words:words.join('\n'),boxes,buttons,acts,button:x=>buttons.find(p=>x.test(p.text))}
  }
  const s=snapshot(dir),none=draw(s,[])
  assert.equal(none.boxes.length,4);assert.ok(!none.button(/in parallel/))
  none.boxes[1].onChange();assert.deepEqual(none.acts,[['picked',[c]]])
  assert.equal(draw(s,[c]).button(/in parallel/).disabled,true)
  const four=draw(s,[b,c,d,e,777]);assert.match(four.words,/4 selected[\s\S]*Raises parallel sessions to 3\. 3 at a time/)
  four.button(/Build 4 in parallel/).onPress();assert.deepEqual(four.acts[0].slice(0,2),['backlog',{op:'parallel',ids:[b,c,d,e]}])
  parallel(dir,[c,d]);save(seat(root,2)+'/spawn.json',{refused:'Waits for free memory.'})
  const plan=()=>Object.fromEntries(snapshot(dir).backlog.map(i=>[i.id,i.waits]))
  assert.deepEqual(plan(),{[b]:undefined,[c]:'Waits for free memory.',[d]:'Waits for free memory.',[e]:undefined},'the only session does B after A')
  fs.rmSync(seat(root,2)+'/spawn.json');up(root,2);update(root,c,{status:'active',session:2});update(root,b,{files:['x.js','y.js']});update(root,c,{files:['y.js']})
  assert.deepEqual(plan(),{[b]:'Waits for #'+c+', same files',[d]:'Starts when a session is free',[e]:undefined})
  assert.match(draw(snapshot(dir),[]).words,/same files/)
})
test('a test whose selector became ambiguous is narrowed, and nothing else in it can change',async()=>{
  const s='input[type="checkbox"]',test={title:'Express',steps:[{op:'check',selector:s},{op:'text',selector:'#total',value:'€20'}]},other={title:'Other',steps:[]}
  const to=(selector,x={})=>[{op:'uncheck',selector,value:'x'},{op:'text',selector:'#other',value:'€1',...x}]
  assert.deepEqual(narrowed(test,to('#express'),s).steps,[{op:'check',selector:'#express'},test.steps[1]])
  assert.equal(narrowed(test,to(s),s),undefined);assert.equal(narrowed(test,[],s),undefined)
  const found={kept:[other],failed:[{test,error:'Ambiguous selector '+s}],order:[test,other]},asked=[]
  const run=ok=>narrow({found,ask:async role=>{asked.push(role);return {steps:to('#express')}},src:'',lab:{verify:async()=>{if(!ok)throw Error('Regression')}}})
  const good=await run(true);assert.deepEqual(good.kept.map(t=>t.title),['Express','Other']);assert.equal(good.failed.length,0);assert.equal(good.changed[0].from,test)
  delete found.changed;const bad=await run(false);assert.deepEqual([bad.kept,bad.failed.length,bad.changed],[[other],1,undefined]);assert.deepEqual(asked,['designer','designer'])
})
// Every item changes neighbouring lines of one file, so each merge has a conflict.
for(const [name,bad] of [['are combined',false],['are built again if they cannot be combined',true]])
test('chosen items that change the same lines '+name,{timeout:240000},async t=>{
  const d=temp(t),demo=d+'/demo',plugin=d+'/plugin',names=['a','b','c']
  fs.mkdirSync(plugin);fs.mkdirSync(demo);fs.mkdirSync(d+'/.local/share/software-factory/actors',{recursive:true})
  fs.writeFileSync(demo+'/calc.js',"console.log(require('./values.js')[process.argv[2]]??0)\n")
  fs.writeFileSync(demo+'/values.js','module.exports={\na:1,\nb:1,\nc:1,\n}\n');fs.writeFileSync(demo+'/README.md','a, b and c print 2, zero prints 0')
  const git=(...a)=>execFileSync('/usr/bin/git',a,{cwd:demo,encoding:'utf8'}).trim()
  git('init','-q','-b','main');git('config','user.name','T');git('config','user.email','t@example.invalid');git('add','.');git('commit','-qm','start')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub.mjs',`#!${process.execPath}
import fs from 'node:fs'
const a=process.argv,role=a[a.indexOf('--agent')+1].slice('factory-'.length),input=JSON.parse(fs.readFileSync(a[a.lastIndexOf('-f')+1]))
const n=(input.plan||input.task)?.title?.at(-1),probe=(i,e)=>({title:i+' prints '+e,input:i,expected:e,exit:0}),at=Date.now()
if(role!=='scout')await new Promise(r=>setTimeout(r,1500))
const lines=s=>s.split('\\n'),merge=b=>{const o=lines(b.original),f=lines(b.fix);return lines(b.current).map((x,i)=>f[i]!==o[i]?f[i]:x).join('\\n')}
const answer={scout:()=>({items:[],covered:true}),
 designer:()=>({primary:probe(n,'2'),adjacent:probe('zero','0')}),
 builder:()=>input.blocks?{blocks:input.blocks.map(b=>({id:b.id,text:${bad}?b.current:merge(b)})),reason:'both'}:{summary:'Print 2 for '+n,cause:n,edits:[{file:'values.js',find:n+':1',replace:n+':2'}]},
 verifier:()=>({accept:true,defect:true,reason:'ok'})}[role]()
fs.appendFileSync(process.env.HOME+'/calls',JSON.stringify({role,n,at,end:Date.now(),conflict:!!input.blocks})+'\\n')
console.log(JSON.stringify({type:'text',sessionID:'ses_'+role,part:{text:JSON.stringify(answer)}}))
`,{mode:0o755})
  const old=process.env.HOME;process.env.HOME=d;t.after(()=>{process.env.HOME=old})
  const {control,home,inspect}=await import(pathToFileURL(plugin+'/state.mjs')),root=home(demo)
  save(plugin+'/runtime.json',{cli:plugin+'/stub.mjs',node:process.execPath})
  save(root+'/profile.json',{runSeconds:100,keepRuns:9,command:['node','calc.js'],sessionMemoryGB:.01})
  for(const n of names)add(root,{detail:'Wrong '+n,title:'Wrong '+n,kind:'bug',criteria:[n+' prints 2'],files:['values.js']})
  const items=()=>load(root).items,pulse=()=>control(demo,{action:'pulse',owner:'test'}),seen=new Set()
  const feed=()=>{try{return fs.readFileSync(root+'/feed.jsonl','utf8').slice(-5000)}catch{return ''}}
  const until=async(fn,why,tries=1200)=>{for(let i=0;i<tries;i++){const x=fn();if(x)return x;if(i%5===0)pulse();await wait(100)}assert.fail(why+'\n'+feed()+JSON.stringify(items(),null,1))}
  control(demo,{action:'team',model:'p/m',focus:'numbers must be right',owner:'test'})
  try{
    // Chosen while the first one is already in work, as in the panel.
    await until(()=>items().some(i=>i.status==='active'),'the first starts')
    const {parallel}=await import(pathToFileURL(plugin+'/backlog.mjs'))
    parallel(demo,items().slice(0,2).map(i=>i.id))
    assert.equal(inspect(demo).sessions.count,2)
    await until(()=>{for(const i of items())if(/built again/.test(i.reason||''))seen.add(i.id);return items().every(i=>i.status==='shipped')},'everything is shipped')
    assert.deepEqual(names.map(n=>execFileSync(process.execPath,[demo+'/calc.js',n],{encoding:'utf8'}).trim()),['2','2','2'])
    assert.equal(git('status','--porcelain'),'')
    const calls=fs.readFileSync(d+'/calls','utf8').trim().split('\n').map(x=>JSON.parse(x))
    assert.ok(calls.some(x=>calls.some(y=>x.n==='a'&&y.n==='b'&&x.at<y.end&&y.at<x.end)),'both were in work at the same time')
    assert.ok(!calls.some(x=>calls.some(y=>x.n==='c'&&['a','b'].includes(y.n)&&x.at<y.end&&y.at<x.end)),'the one that was not chosen waited')
    assert.ok(calls.some(x=>x.conflict),'the overlap was merged by an agent')
    assert.equal(seen.size>0,bad);assert.equal(calls.some(x=>x.conflict),true)
    assert.equal(git('log','--format=%s').split('\n').filter(s=>/^Print 2 for/.test(s)).length,3,'nothing half finished was shipped')
  }finally{
    control(demo,{action:'stop'})
    for(let i=0;i<100&&inspect(demo).live;i++)await wait(100)
  }
})
