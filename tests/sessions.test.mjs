import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {engine,home,read,save} from '../state.mjs'
import {snapshot,watched} from '../floor.mjs'
import {describeTeam} from '../team.mjs'
import {floor} from '../gui/floor.ts'
import {add,change,claimable,load,take,update} from '../backlog.mjs'
import {claim,count,refused,seat} from '../sessions.mjs'
import {caseKey} from '../lab.mjs'
import {share} from '../bank.mjs'
import {createFeed,entries} from '../feed.mjs'
import {planWork} from '../planning.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/factory-sessions-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d}
const up=(root,n,pid=process.pid)=>save(seat(root,n)+'/lock.json',{pid,epoch:'e'})
const dead=999999
test('two sessions take different items, never the same file, and pick up after a crash',t=>{
  const root=temp(t);up(root,1);up(root,2)
  const put=(title,files,x={})=>{const i=add(root,{detail:title,kind:'bug',criteria:['x'],files});update(root,i.id,x);return i.id}
  const a=put('A',['a.js']),b=put('B',['a.js','b.js']),c=put('C',['c.js'])
  assert.equal(take(root,1).id,a);assert.equal(take(root,2).id,c,'B touches the file of A')
  assert.equal(take(root,1).id,a,'an interrupted item goes on in its session')
  assert.equal(claimable(root,load(root),2),false)
  // A crash of session 1 frees its item and the file.
  up(root,1,dead)
  update(root,c,{status:'shipped'})
  assert.equal(take(root,2).id,a);assert.equal(load(root).items[0].session,2)
  update(root,a,{status:'ready'});up(root,1)
  assert.equal(claimable(root,load(root),1),false,'unshipped work belongs to its session')
  assert.equal(take(root,2).id,b)
})
test('an item waits for the one it builds on',t=>{
  const root=temp(t);up(root,1);up(root,2)
  const a=add(root,{detail:'base',criteria:['x']}).id,b=add(root,{detail:'more',criteria:['x']}).id
  update(root,b,{after:a})
  assert.equal(take(root,1).id,a);assert.equal(take(root,2),undefined)
  update(root,a,{status:'ready'});assert.equal(take(root,2),undefined);assert.equal(take(root,1).id,b)
})
test('one session plans or ships at a time, and a crash gives the turn back',t=>{
  const root=temp(t);up(root,1);up(root,2)
  const end=claim(root,'ship',1);assert.ok(end);assert.equal(claim(root,'ship',2),undefined)
  assert.ok(claim(root,'plan',2),'planning is another turn')
  end();assert.ok(claim(root,'ship',2))
  save(root+'/turns/ship.json',{pid:dead,session:2});assert.ok(claim(root,'ship',1))
})
test('saved tests reach the other session once their work is shipped, retired ones leave',t=>{
  const root=temp(t),make=n=>({title:n,input:n,expected:'1',exit:0}),one=make('one'),two=make('two'),three=make('three')
  let a={config:'c',tests:[one]},b={config:'c',tests:[]}
  share(root,a,{push:true});share(root,b,{session:2});assert.deepEqual(b.tests.map(x=>x.title),['one'])
  b.tests=[two,...b.tests];share(root,b,{session:2});share(root,a);assert.equal(a.tests.length,1,'not shipped yet')
  share(root,b,{session:2,push:true,checked:{print:'p'}});share(root,a)
  assert.deepEqual(a.tests.map(caseKey),[two,one].map(caseKey));assert.equal(a.passed.print,'p')
  a.tests=[three,two];share(root,a,{push:true});share(root,b,{session:2})
  assert.deepEqual(b.tests.map(x=>x.title),['three','two'])
  const other={config:'new',tests:[]};share(root,other,{push:true});assert.deepEqual(other.tests,[],'another setup starts over')
})
test('one session repairs a failing suite, the other waits, and nobody searches twice',async t=>{
  const root=temp(t),team=()=>({round:1,history:[]}),input={focus:'g',sources:{paths:[]},baselineSuite:{status:'failed'}},none=()=>assert.fail('no model call')
  up(root,1);up(root,2)
  const plan=await planWork(root,team(),input,none,undefined,{session:1})
  let idle
  await assert.rejects(planWork(root,team(),input,none,undefined,{session:2}),e=>{idle=e;return e.idle===true})
  assert.equal(idle.until(),false);update(root,plan.id,{status:'shipped'});assert.equal(idle.until(),true)
  const calm={...input,baselineSuite:undefined}
  // Session 2 measured code that session 1 has improved and shipped since.
  const slow={...calm,assessment:{metrics:{duplicateBodies:1}}}
  assert.equal((await planWork(root,team(),slow,async()=>({items:[]}),undefined,{session:2,behind:()=>true})).covered,true)
  assert.ok(!load(root).items.some(i=>i.lane)&&!fs.existsSync(root+'/scouted.json'))
  assert.equal((await planWork(root,team(),calm,async()=>({items:[]}),undefined,{session:1})).covered,true)
  await assert.rejects(planWork(root,team(),calm,none,undefined,{session:2}),e=>e.idle&&!e.until())
})
test('lines of two sessions keep their order, and the number of sessions has limits',t=>{
  const root=temp(t),a=createFeed(root),b=createFeed(root,2)
  a('Builder','one');b('Builder','two');a('Builder','three')
  assert.deepEqual(entries(root).map(e=>[e.seq,e.text,e.session]),[[1,'one',undefined],[2,'two',2],[3,'three',undefined]])
  assert.deepEqual([undefined,0,2,9].map(sessions=>count({sessions})),[1,1,2,3])
  assert.match(refused(root,{sessionMemoryGB:1e6}),/free memory/);assert.equal(refused(root,{sessionMemoryGB:.01}),undefined)
})
test('the panel shows every session and the chosen one in full',t=>{
  const dir=temp(t);fs.mkdirSync(dir+'/.git')
  const root=home(dir);t.after(()=>fs.rmSync(root,{recursive:true,force:true}))
  save(root+'/profile.json',{sessions:3,model:'p/m',focus:'g'});save(root+'/control.json',{mode:'team'});up(root,1);up(root,2)
  const working=(id,title,role)=>({item:{id,title},station:'build',since:1,agents:{[role]:{state:'working',session:'ses_'+role}}})
  save(root+'/status.json',{phase:'Builder'});save(root+'/floor.json',working(1,'First','builder'))
  save(seat(root,2)+'/status.json',{phase:'Designer'});save(seat(root,2)+'/floor.json',working(2,'Second','designer'));save(seat(root,3)+'/spawn.json',{refused:'Waits for free memory.'})
  createFeed(root)('Builder','from one');createFeed(root,2)('Designer','from two')
  const one=snapshot(dir),two=snapshot(dir,undefined,{seat:2}),three=snapshot(dir,undefined,{seat:3})
  assert.deepEqual([one.item.title,two.item.title,three.live],['First','Second',false])
  assert.deepEqual([one.agents.designer.log.length,two.agents.designer.log.length],[0,1])
  assert.deepEqual(one.seats.open.map(x=>x.item?.title||x.refused),['First','Second','Waits for free memory.'])
  assert.ok(watched.has('ses_builder')&&watched.has('ses_designer'),'the live text of both is collected')
  assert.match(describeTeam(dir),/Session 2: Designer/)
  const words=[],pressed=[],node=(p={},kids)=>{if(/^(seat|count)-/.test(p.key))pressed.push([p.key,p.onPress]);return kids}
  const ui=new Proxy({},{get:(_,k)=>k==='text'?(x=>words.push(x)):k==='button'?(p=>words.push(p.text)):node})
  const acts=[];for(const d of [one,two,three])floor(ui,d,{width:900,page:'floor'},(...a)=>acts.push(a))
  assert.ok(words.includes('Second')&&words.includes('Waits for free memory.')&&words.includes('Session 3 has not started yet'))
  pressed.find(x=>x[0]==='seat-2')[1]();pressed.find(x=>x[0]==='count-1')[1]();assert.deepEqual(acts,[['seat',2],['sessions',{count:1}]])
})
test('a problem that holds every session is told once, above the stacks',()=>{
  const why='The model account has reached its limit.',node=(p={},kids)=>kids
  const ui=new Proxy({},{get:(_,k)=>k==='text'?(x=>({text:x})):k==='button'?(()=>{}):node})
  const seat=n=>({n,live:true,trouble:true,problem:why,agents:[],lines:[]})
  const drawn=floor(ui,{mode:'team',live:true,phase:'Blocked',agents:{},counts:{},backlog:[],ready:[],needs:[],deciding:[],aside:[],shipped:[],passed:[],trouble:{text:why,since:0,tries:1},seats:{count:2,most:3,open:[seat(1),seat(2)]}},{width:900,page:'floor'},()=>{})
  const words=[drawn].flat(Infinity).flatMap(x=>x?.text??[])
  assert.equal(words.filter(x=>x===why).length,1)
  assert.equal(words.filter(x=>x==='Waits for the problem above.').length,2)
  assert.ok(words.indexOf(why)<words.indexOf('Waits for the problem above.'))
})
test('a session without an item shows what its agent does and no empty event box',()=>{
  const node=(p={},kids)=>kids,ui=new Proxy({},{get:(_,k)=>k==='text'?(x=>({text:x})):k==='button'?(()=>{}):node})
  const open=[{n:1,live:true,agents:['tester'],agent:{id:'tester',text:'fill main textarea'},lines:[]}]
  const drawn=floor(ui,{mode:'team',live:true,running:true,phase:'Regression',agents:{},counts:{},backlog:[],ready:[],needs:[],deciding:[],aside:[],shipped:[],passed:[],seats:{count:1,most:3,open}},{width:900,page:'floor'},()=>{})
  const words=[drawn].flat(Infinity).flatMap(x=>x?.text??[])
  assert.ok(words.includes('fill main textarea'))
  assert.ok(!words.includes('No events yet'))
})
test('two sessions build at the same time, survive a crash and end one by one',{timeout:240000},async t=>{
  const d=temp(t),demo=d+'/demo',plugin=d+'/plugin',names=['a','b','c','d']
  fs.mkdirSync(plugin);fs.mkdirSync(demo);fs.mkdirSync(d+'/.local/share/software-factory/actors',{recursive:true})
  fs.writeFileSync(demo+'/calc.js',"const x=process.argv[2]\nconsole.log(['a','b','c','d'].includes(x)?require('./'+x+'.js'):0)\n")
  for(const n of names)fs.writeFileSync(demo+'/'+n+'.js','module.exports=1\n')
  fs.writeFileSync(demo+'/README.md','a, b, c and d print 2, zero prints 0')
  const git=(...a)=>execFileSync('/usr/bin/git',a,{cwd:demo,encoding:'utf8'}).trim()
  git('init','-q','-b','main');git('config','user.name','T');git('config','user.email','t@example.invalid');git('add','.');git('commit','-qm','start')
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  fs.writeFileSync(plugin+'/stub.mjs',`#!${process.execPath}
import fs from 'node:fs'
const a=process.argv,role=a[a.indexOf('--agent')+1].slice('factory-'.length),input=JSON.parse(fs.readFileSync(a[a.lastIndexOf('-f')+1]))
const n=(input.plan||input.task)?.title?.at(-1),probe=(i,e)=>({title:i+' prints '+e,input:i,expected:e,exit:0}),at=Date.now()
if(role!=='scout')await new Promise(r=>setTimeout(r,1500))
const answer={scout:()=>input.backlog?.length?{items:[],covered:true}:{items:['a','b','c','d'].map(n=>({title:'Wrong '+n,kind:'bug',journey:n+' prints 2',criteria:[n+' prints 2'],files:[n+'.js']}))},
 designer:()=>({primary:probe(n,'2'),adjacent:probe('zero','0')}),
 builder:()=>({summary:'Print 2 for '+n,cause:n,edits:[{file:n+'.js',find:'=1',replace:'=2'}]}),
 verifier:()=>({accept:true,defect:true,reason:'ok'})}[role]()
fs.appendFileSync(process.env.HOME+'/calls',JSON.stringify({role,n,at,end:Date.now(),by:process.ppid})+'\\n')
console.log(JSON.stringify({type:'text',sessionID:'ses_'+role,part:{text:JSON.stringify(answer)}}))
`,{mode:0o755})
  const old=process.env.HOME;process.env.HOME=d;t.after(()=>{process.env.HOME=old})
  const {control,home,inspect}=await import(pathToFileURL(plugin+'/state.mjs')),root=home(demo)
  save(plugin+'/runtime.json',{cli:plugin+'/stub.mjs',node:process.execPath})
  save(root+'/profile.json',{runSeconds:100,keepRuns:9,command:['node','calc.js'],sessionMemoryGB:.01})
  assert.throws(()=>control(demo,{action:'sessions',count:4}),/1 to 3/)
  assert.equal(control(demo,{action:'sessions',count:2}).sessions.count,2)
  const items=()=>read(root+'/backlog.json',{items:[]}).items,pulse=()=>control(demo,{action:'pulse',owner:'test'})
  const logs=()=>[1,2].map(n=>{try{return fs.readFileSync(seat(root,n)+'/worker.log','utf8').slice(-1500)}catch{return ''}}).join('\n')
  const until=async(fn,why,tries=700)=>{for(let i=0;i<tries;i++){const x=fn();if(x)return x;if(i%5===0)pulse();await wait(100)}assert.fail(why+'\n'+logs()+JSON.stringify(items())+JSON.stringify(inspect(demo).sessions))}
  control(demo,{action:'team',model:'p/m',focus:'numbers must be right',owner:'test'})
  try{
    // Both work at the same time, then session 2 dies in the middle of an item.
    const lost=await until(()=>items().filter(i=>i.status==='active').length===2&&items().find(i=>i.status==='active'&&i.session===2),'both sessions work')
    process.kill(read(seat(root,2)+'/lock.json').pid,'SIGKILL')
    await until(()=>items().length===4&&items().every(i=>i.status==='shipped'),'everything is shipped')
    assert.ok(items().find(i=>i.id===lost.id).commit)
    assert.deepEqual(names.map(n=>execFileSync(process.execPath,[demo+'/calc.js',n],{encoding:'utf8'}).trim()),['2','2','2','2'])
    assert.equal(git('status','--porcelain'),'')
    assert.equal(git('log','--format=%s').split('\n').filter(s=>/^Print 2 for/.test(s)).length,4,'each change is there once')
    assert.ok(items().some(i=>/-session-2/.test(i.branch)),'session 2 shipped from its own branch')
    const calls=fs.readFileSync(d+'/calls','utf8').trim().split('\n').map(x=>JSON.parse(x))
    assert.ok(calls.some(x=>calls.some(y=>x.n&&y.n&&x.n!==y.n&&x.at<y.end&&y.at<x.end)),'two items were in work at the same time')
    // One session looks deeper a few times before it rests. The other one leaves it to that.
    assert.equal(new Set(calls.filter(c=>c.role==='scout').slice(1).map(c=>c.by)).size,1,'sessions do not search twice')
    await until(()=>inspect(demo).sessions.open.every(s=>s.live),'session 2 is back')
    control(demo,{action:'sessions',count:1})
    await until(()=>!fs.existsSync(seat(root,2)+'/lock.json'),'session 2 ends')
    await wait(500);pulse();assert.equal(inspect(demo).sessions.open.length,1);assert.equal(inspect(demo).live,true)
    control(demo,{action:'sessions',count:2})
    await until(()=>inspect(demo).sessions.open.length===2&&inspect(demo).sessions.open[1].live,'and starts again')
  }finally{
    control(demo,{action:'stop'})
    for(let i=0;i<100&&inspect(demo).live;i++)await wait(100)
  }
  assert.equal(inspect(demo).live,false,'Stop ends every session')
})
