import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync,spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {engine,home,read,save} from '../state.mjs'
import {act} from '../backlog.mjs'
import {snapshot} from '../workspace.mjs'
import {openMirror} from '../mirror.mjs'
import {createPool} from '../pool.mjs'
import {validateCase} from '../lab.mjs'
import {accept,survey} from '../setup.mjs'

// Hooks run in the order they were added, so a worker has to stop first.
const temp=(t,stop=()=>{})=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-any-'));t.after(async()=>{await stop();fs.rmSync(d,{recursive:true,force:true,maxRetries:20,retryDelay:100})});return d}
const git=(cwd,...a)=>execFileSync('/usr/bin/git',['-c','user.name=t','-c','user.email=t@localhost','-c','commit.gpgsign=false',...a],{cwd,encoding:'utf8'}).trim()

// A private copy of the engine whose model is a script. `replies` maps a role
// to a function of the evidence it receives.
function factory(t,replies,files={},{commit=false}={}){
  let stop
  const tmp=temp(t,()=>stop?.()),app=tmp+'/app',plugin=tmp+'/plugin',data=tmp+'/.local/share/software-factory'
  fs.mkdirSync(app);fs.mkdirSync(plugin);fs.mkdirSync(data+'/actors',{recursive:true})
  for(const [f,text] of Object.entries(files)){fs.mkdirSync(path.dirname(app+'/'+f),{recursive:true});fs.writeFileSync(app+'/'+f,text)}
  if(commit){git(app,'init','-q','-b','main');git(app,'add','-A');git(app,'commit','-qm','start')}
  for(const f of fs.readdirSync(engine))if(f.endsWith('.mjs'))fs.copyFileSync(engine+'/'+f,plugin+'/'+f)
  fs.symlinkSync(engine+'/node_modules',plugin+'/node_modules')
  const cli=plugin+'/stub'
  fs.writeFileSync(cli,'#!'+process.execPath+'\nconst fs=require("fs"),a=process.argv,role=a[a.indexOf("--agent")+1].slice(8),input=JSON.parse(fs.readFileSync(a[a.lastIndexOf("-f")+1],"utf8")),message=a.at(-1)\n'+
    'const replies={'+Object.entries(replies).map(([k,f])=>k+':'+f).join(',')+'}\nfs.appendFileSync('+JSON.stringify(tmp+'/calls')+',role+"\\n")\nconsole.log(JSON.stringify({type:"text",sessionID:"stub",part:{text:JSON.stringify(replies[role](input,message))}}))\n',{mode:0o700})
  save(plugin+'/runtime.json',{cli,node:process.execPath})
  const root=data+'/projects/'+home(app).split('/').at(-1)
  save(root+'/profile.json',{runSeconds:120,keepRuns:3,model:'a/b',focus:'say hello',directory:app})
  save(root+'/control.json',{mode:'team',epoch:'e',beat:Date.now()+1e8})
  const worker=spawn(process.execPath,[plugin+'/worker.mjs',app,'e'],{env:{...process.env,HOME:tmp,PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH||path.dirname(chromium.executablePath().split('/chromium')[0]+'/x')},stdio:'ignore'})
  const gone=new Promise(r=>worker.on('close',r))
  stop=async()=>{save(root+'/control.json',{mode:'stopped',epoch:'x'});worker.kill('SIGTERM');await Promise.race([gone,wait(5000)]);worker.kill('SIGKILL')}
  const until=async(fn,what)=>{for(let i=0;i<500;i++){const x=fn();if(x)return x;await wait(100)}assert.fail(what+' · '+JSON.stringify(read(root+'/status.json')).slice(0,900)+JSON.stringify(read(root+'/setup.json')))}
  const item=()=>read(root+'/backlog.json').items?.[0]
  return {app,root,until,item,calls:()=>fs.readFileSync(tmp+'/calls','utf8')}
}
const once=item=>'(x)=>x.backlog?.length?{items:[]}:{items:['+JSON.stringify(item)+']}'

test('a project over 300 MB with a very long file list is copied without a limit',t=>{
  const d=temp(t);git(d,'init','-q')
  for(let i=0;i<20;i++){fs.writeFileSync(d+'/big'+i+'.bin','');fs.truncateSync(d+'/big'+i+'.bin',16*1024*1024)}
  const folder='x'.repeat(200);fs.mkdirSync(d+'/'+folder)
  for(let i=0;i<6000;i++)fs.writeFileSync(d+'/'+folder+'/'+i+'.js','')
  assert.equal(Object.keys(snapshot(d,null)).length,6020)
})
test('an empty folder without Git is built, waits as not tested, and changes only after Ship',{timeout:90000},async t=>{
  const f=factory(t,{
    scout:once({title:'Say hello',kind:'feature',journey:'Open the page and read Hello',criteria:['Hello is visible'],files:[]}),
    builder:'()=>({summary:"Add a hello page",cause:"A static page",edits:[],create:[{file:"index.html",content:"<!doctype html><meta name=viewport content=width=device-width><title>Hi</title><h1>Hello</h1><button style=min-width:48px;min-height:48px>Ok</button>"}]})',
    verifier:'()=>({accept:true,reason:"Traced"})'})
  await f.until(()=>f.item()?.status==='ready','ready')
  assert.match(f.item().untested,/still empty/)
  await wait(1500)
  assert.deepEqual(fs.readdirSync(f.app),[],'nothing arrives without approval')
  save(f.root+'/finish.json',{utc:'now'})
  await f.until(()=>f.item()?.status==='shipped','shipped')
  assert.match(fs.readFileSync(f.app+'/index.html','utf8'),/Hello/)
  assert.equal(fs.existsSync(f.app+'/.git'),false)
  assert.match(git(f.root+'/mirror','log','--format=%B','main'),/Not tested\. /)
  // Now there is a page, so it runs and is tested from here on.
  await f.until(()=>{const s=read(f.root+'/setup.json');return s.found&&s.found.untested===undefined},'page found')
})
test('a library in Git without tests is reviewed in the code and never merged without approval',{timeout:90000},async t=>{
  const f=factory(t,{
    planner:'()=>({none:"It is a library without a program"})',
    scout:once({title:'Say hello',kind:'feature',journey:'hello returns Hello',criteria:['hello returns Hello'],files:['lib.js']}),
    builder:'()=>({summary:"Return Hello",cause:"New text",edits:[{file:"lib.js",find:"\'\'",replace:"\'Hello\'"}]})',
    verifier:'(x)=>x.cannotRunBecause?{accept:true,reason:"Traced"}:{accept:false,reason:"no reason given"}'},{'lib.js':"export const hello=()=>''\n"},{commit:true})
  const start=git(f.app,'rev-parse','main')
  await f.until(()=>f.item()?.status==='ready','ready')
  await wait(2500)
  assert.equal(git(f.app,'rev-parse','main'),start)
  assert.match(f.item().untested,/library/)
  // Installing packages is a reason to look again.
  const before=read(f.root+'/setup.json').key;fs.mkdirSync(f.app+'/node_modules');fs.writeFileSync(f.app+'/node_modules/.package-lock.json','{}')
  save(f.root+'/retry.json',{utc:'now'})
  await f.until(()=>read(f.root+'/setup.json').key!==before,'new search')
  save(f.root+'/finish.json',{utc:'now'})
  await f.until(()=>f.item()?.status==='shipped','shipped')
  assert.match(fs.readFileSync(f.app+'/lib.js','utf8'),/Hello/)
})
test('an unusual start command is proposed by an agent and used only once it works',{timeout:90000},async t=>{
  const server='import http from "node:http";http.createServer((q,r)=>{r.setHeader("content-type","text/html");r.end("<title>App</title><h1>Up</h1><button style=min-width:48px;min-height:48px>Go</button>")}).listen(Number(process.argv[2]),"127.0.0.1")'
  const f=factory(t,{
    planner:'(x)=>{const seen=JSON.stringify(x.failedAttempts);return !seen.includes("nothere")?{serve:["node","nothere.mjs","{port}"]}:!seen.includes("stays empty")?{serve:["node","tools/blank.mjs","{port}"]}:{serve:["node","tools/up.mjs","{port}"],notes:"Data is simulated"}}',
    scout:'()=>({items:[]})'},{'package.json':'{"scripts":{"dev":"docker compose up"}}','tools/up.mjs':server,'tools/blank.mjs':server.replace(/<h1>.*<\/button>/,'')},{commit:true})
  const found=(await f.until(()=>{const s=read(f.root+'/setup.json');return s.found?.serve&&s},'setup')).found
  assert.deepEqual(found.serve,['node','tools/up.mjs','{port}'])
  await f.until(()=>read(f.root+'/status.json').phase==='Covered','round')
  assert.equal(read(f.root+'/profile.json').serve,undefined,'the settings of the person stay as they are')
})
test('files a person changes during Ship stay theirs, and an interrupted Ship completes',t=>{
  const d=temp(t),root=d+'/state',dir=d+'/app';fs.mkdirSync(dir);fs.mkdirSync(root)
  for(const f of ['a','b'])fs.writeFileSync(dir+'/'+f+'.js','old')
  const m=openMirror({root,dir,profile:{}});m.follow()
  const from=m.head();for(const f of ['a','b','c'])fs.writeFileSync(m.repo+'/'+f+'.js','new')
  git(m.repo,'add','-A');git(m.repo,'commit','-qm','work');const to=m.head()
  assert.equal(m.occupied(from,to),undefined)
  fs.writeFileSync(dir+'/c.js','mine')
  assert.match(m.occupied(from,to),/c\.js already exists/)
  fs.rmSync(dir+'/c.js');fs.writeFileSync(dir+'/b.js','mine')
  assert.match(m.blocked(),/changed/)
  m.intend(from,to);m.follow()
  assert.deepEqual(['a','b','c'].map(f=>fs.readFileSync(dir+'/'+f+'.js','utf8')),['new','mine','new'])
  assert.equal(fs.readFileSync(m.repo+'/b.js','utf8'),'mine','the repository follows the person again')
})
test('common projects are recognised, and proposals are checked',t=>{
  const d=temp(t),look=(files,goal)=>{fs.rmSync(d,{recursive:true,force:true});fs.mkdirSync(d);for(const [f,x] of Object.entries(files)){fs.mkdirSync(path.dirname(d+'/'+f),{recursive:true});fs.writeFileSync(d+'/'+f,x)};return survey(d,d,snapshot(d,null,[],true),goal)}
  assert.match(look({'package.json':'{"scripts":{"dev":"next dev -p 3000"}}'}).apps[0].serve[2],/next dev -H 127\.0\.0\.1 -p \{port\}$/)
  assert.match(look({'package.json':'{}','apps/web/package.json':'{"name":"web","scripts":{"dev":"vite"}}'}).apps[0].serve[2],/^cd 'apps\/web' && .*vite --host/)
  assert.equal(look({'package.json':'{"dependencies":{"x":"1"},"scripts":{"dev":"vite"}}'}).missing,true)
  assert.deepEqual(look({'site/index.html':'<h1>x</h1>'}).apps,[{route:'/site/'}])
  assert.deepEqual(look({'index.html':'<script type="module" src="/src/main.tsx"></script>'}).apps,[])
  // A small app in a subfolder is not the app that the root starts.
  const nested={'roster/package.json':'{"name":"roster","scripts":{"dev":"vite","test":"vitest run"}}','docs/index.html':'<h1>x</h1>'}
  const both=look({'package.json':'{"scripts":{"dev":"node scripts/start-dev.mjs"}}',...nested})
  assert.equal(both.apps.length,1);assert.match(both.apps[0].serve[2],/start-dev/);assert.deepEqual(both.suites,[]);assert.equal(both.inner[0].folder,'roster')
  assert.match(look({'package.json':'{"scripts":{"dev":"turbo dev"}}',...nested}).apps[0].serve[2],/^cd 'roster'/)
  const two={'a/package.json':'{"name":"shop","scripts":{"dev":"vite"}}','b/package.json':'{"name":"admin","scripts":{"dev":"vite"}}'}
  assert.deepEqual(look(two).apps,[]);assert.match(look(two,'polish the admin pages').apps[0].serve[2],/^cd 'b'/)
  assert.equal(look({'manage.py':''}).apps[0].serve[1],'manage.py')
  assert.throws(()=>accept({serve:['node','x']}),/\{port\}/)
  assert.throws(()=>accept({serve:'node x {port}'}),/argument array/)
  assert.deepEqual(accept({serve:['a','{port}'],env:{PATH:'x',A:1}}).env,{A:'1'})
})
test('a person can end the wait before the next attempt',{timeout:90000},async t=>{
  const f=factory(t,{scout:'()=>{throw Error("down")}'},{'index.html':'<title>x</title><h1>x</h1><button style=min-width:48px;min-height:48px>Go</button>'},{commit:true})
  const status=()=>read(f.root+'/status.json'),left=()=>new Date(status().nextRun)-Date.now()
  await f.until(()=>status().trouble?.tries>=2&&left()>7000,'a long wait')
  const tries=status().trouble.tries,due=new Date(status().nextRun).getTime()
  save(f.root+'/retry.json',{utc:'now'})
  await f.until(()=>!fs.existsSync(f.root+'/retry.json'),'the wait ends')
  assert.ok(Date.now()<due,'it did not wait')
  await f.until(()=>status().trouble?.tries>tries,'next attempt')
})
test('a sandbox is copied again after an install that leaves the lockfile alone',async t=>{
  const d=temp(t),dir=d+'/app',src=d+'/src',list=dir+'/node_modules/.package-lock.json'
  fs.mkdirSync(dir+'/node_modules/a',{recursive:true});fs.mkdirSync(src);fs.writeFileSync(dir+'/package-lock.json','{}');fs.writeFileSync(list,'1')
  const copy=async()=>{const p=createPool({root:d,dir,profile:()=>({dependencies:['node_modules'],complete:true})});try{return await p.workspace('stable',src)}finally{p.close()}}
  assert.equal(fs.existsSync(await copy()+'/node_modules/b'),false)
  fs.mkdirSync(dir+'/node_modules/b');fs.writeFileSync(dir+'/node_modules/b/x.js','');fs.writeFileSync(list,'2')
  assert.equal(fs.existsSync(await copy()+'/node_modules/b/x.js'),true)
})
test('a long test title is shortened, not refused',()=>{
  const c={title:'x'.repeat(400),steps:[{op:'visible',selector:'h1'}]};validateCase(c,true)
  assert.equal(c.title.length,240);assert.throws(()=>validateCase({title:' '},true),/title/)
})
test('a stuck item ends as a question, the factory goes on, and the answer finishes it',{timeout:90000},async t=>{
  const page='<!doctype html><meta name=viewport content=width=device-width><title>x</title><h1>Drafts</h1><button style=min-width:48px;min-height:48px>Go</button>'
  const f=factory(t,{
    scout:'(x)=>x.backlog.length?{items:[]}:{items:[{title:"Drafts",kind:"check",journey:"Open the page and see the drafts",criteria:["Drafts are kept"],files:[]}]}',
    planner:'(x)=>x.allowed?{decision:"ask",needs:"intent",reason:"The goal does not say",question:"What should the heading say?",options:["Drafts","Saved"],recommended:"Drafts"}:{title:"Heading",kind:"check",journey:"The heading says "+x.answers[0].answer,criteria:["The heading says "+x.answers[0].answer]}',
    designer:'(x)=>{const t=(title,value)=>({title,steps:[{op:"text",selector:"h1",value}]});return {primary:t("heading "+(x.plan.answers?"known":x.rejectedTests.length),x.plan.answers?x.plan.answers[0].answer:"Guess"),adjacent:{title:"button",steps:[{op:"text",selector:"button",value:"Go"}]}}}',
    inspector:'()=>({observed:"A heading",issues:[],imageReceived:true})',
    verifier:'()=>({defect:false,reason:"Nobody promised this wording"})'},{'index.html':page},{commit:true})
  await f.until(()=>f.item()?.question,'question')
  assert.equal(read(f.root+'/attempts/1.json').rejected.length,4)
  await f.until(()=>read(f.root+'/status.json').phase==='Covered','the factory goes on')
  assert.match(fs.readFileSync(f.root+'/feed.jsonl','utf8'),/#1 needs your answer\. What should the heading say/)
  act(f.root,{op:'answer',id:1,text:'Drafts'})
  await f.until(()=>f.item()?.status==='passed','answered')
  assert.equal(f.item().title,'Heading')
})
