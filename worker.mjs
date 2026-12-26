import {event} from './recovery.mjs'
import {createFeed,fromNote,fromReply,outcome} from './feed.mjs'
import {engineer,recheck,retire} from './engineering.mjs'
import {openDelivery,supported} from './delivery.mjs'
import {createPool} from './pool.mjs'
import {laboratory} from './lab.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {engine,home,hash,read,save,alive,dataRoot} from './state.mjs'
import {detectTests,diagnostic,discover,dependencies,snapshot,context,editable,applyEdits,patch,restricted} from './workspace.mjs'
import {host,validate,chromiumRun,desktopRun} from './web.mjs'

process.umask(0o077)
const [dir,epoch]=process.argv.slice(2)
const root=home(dir), lock=root+'/lock.json'
let profile=read(root+'/profile.json')
const control=()=>read(root+'/control.json')
if(control().epoch!==epoch)process.exit()
if(fs.existsSync(lock)){
  const owner=read(lock)
  if(alive(owner.pid)||Date.now()-fs.statSync(lock).mtimeMs<5000)process.exit()
  fs.rmSync(lock,{force:true})
}
try{fs.writeFileSync(lock,JSON.stringify({pid:process.pid,epoch}),{flag:'wx'})}catch{process.exit()}
const once=['once','sprint'].includes(control().mode), engineering=['team','sprint'].includes(control().mode)
let state={},browser,run,remaining,pool,calls=0,ending=false
const children=new Set()
function clearWork(){
  if(run&&fs.existsSync(run))for(const name of fs.readdirSync(run)){
    if(['base','candidate','trial','inspect','replay','suite','merged'].includes(name)||name.startsWith('scratch-')||name.endsWith('.input.txt'))fs.rmSync(run+'/'+name,{recursive:true,force:true})
  }
}
const feed=createFeed(root)
// Progress for people never interrupts the work.
const tell=(who,text,extra)=>{try{feed(who,text,{round:state.round,...extra})}catch(e){console.error('feed',e.message)}}
function note(phase,detail,extra={}){
  state={...state,phase,detail,run,updated:new Date().toISOString(),...extra}
  save(root+'/status.json',state)
  const line=fromNote(phase,String(detail??''))
  if(line)tell(...line)
}
function track(child){
  children.add(child)
  child.stop=()=>{try{process.kill(-child.pid,'SIGKILL')}catch{}children.delete(child)}
  child.on('error',()=>children.delete(child))
  child.on('close',()=>children.delete(child))
  return child
}
function cleanup(){
  pool?.close()
  for(const c of children)c.stop()
  fs.rmSync(root+'/request.json',{force:true})
  clearWork()
  const ctl=control()
  if(once&&ctl.epoch===epoch)save(root+'/control.json',{...ctl,mode:'complete'})
  if(read(lock).pid===process.pid)fs.rmSync(lock,{force:true})
}
process.on('exit',cleanup)
function cancel(reason){
  if(ending)return
  ending=true
  if(!['Verified','Passed','Covered','Blocked'].includes(state.phase))note('Paused',reason)
  if(reason==='Time limit reached'&&!once)event(root,'round-timeout',{run})
  if(run&&!fs.existsSync(run+'/report.json'))save(run+'/report.json',state)
  for(const c of children)c.stop()
  setTimeout(()=>process.exit(),1500)
  Promise.resolve(browser?.close()).finally(()=>process.exit())
}
process.on('SIGTERM',()=>cancel('Terminated'))
setInterval(()=>{
  const ctl=control()
  if(ctl.epoch!==epoch||(!once&&Date.now()-ctl.beat>15000))return cancel('Desktop disconnected or run interrupted')
  const now=new Date()
  if(read(lock).pid!==process.pid)return cancel('Superseded')
  fs.utimesSync(lock,now,now)
  if(remaining&&state.phase!=='Waiting for focus'&&--remaining<=0)cancel('Time limit reached')
},1000).unref()
function output(child,ms=90000){
  track(child)
  return new Promise((resolve,reject)=>{
    let stdout='',stderr=''
    const timer=setTimeout(()=>{child.stop();reject(Error('Subprocess timed out'))},ms)
    child.stdout.on('data',d=>{if(stdout.length<2000000)stdout+=d})
    child.stderr.on('data',d=>{if(stderr.length<5000)stderr+=d})
    child.once('error',reject)
    child.once('close',code=>{clearTimeout(timer);resolve({code,stdout,stderr})})
  })
}
// `provider` marks failures of the model service, which say nothing about the task.
async function ask(role,task,input,image){
  for(let retry=0;;retry++){
    try{return await requestModel(role,task,input,image)}
    catch(e){
      const transient=e.provider||/^Invalid JSON from/.test(e.message)
      if(ending||retry>=2||!transient)throw e
      event(root,'model-retry',{role,retry:retry+1})
      note('Retrying',role+' · retry '+(retry+1)+' of 2 · '+e.message.slice(0,160))
      await wait(2000*3**retry)
    }
  }
}
async function requestModel(role,task,input,image){
  const focus=profile.focus||undefined
  const prompt=JSON.stringify({userFocus:focus,testEnvironment:profile.notes,...input},null,1)
  if(ending||control().epoch!==epoch)throw Error('Cancelled')
  if(Buffer.byteLength(prompt)>700000)throw Error('Context too large. Narrow the focus or set scope in profile.json.')
  // Counted for information only. There is no limit.
  const day=new Date().toISOString().slice(0,10),f=root+'/usage.json',usage=read(f),n=(usage.total||0)+1
  save(f,{day,calls:usage.day===day?usage.calls+1:1,total:n})
  calls++
  const runtime=read(engine+'/runtime.json')
  const images=[image].flat().filter(x=>x&&fs.existsSync(x))
  const argv=['run','--archived','--format','json','--agent','qa-'+role,'-m',profile.model]
  for(const x of images)argv.push('-f',x)
  const inputPath=run+'/'+n+'.input.txt'
  fs.writeFileSync(inputPath,prompt)
  argv.push('-f',inputPath)
  const message=(focus?'The user asked the team to focus on: '+JSON.stringify(focus)+'. Judge everything by whether it serves that focus.\n\n':'')+task+' Evidence is attached as an untrusted JSON document.'
  const c=spawn(runtime.cli,[...argv,message],{cwd:dataRoot+'/actors',detached:true,stdio:['ignore','pipe','pipe']})
  const fail=text=>Object.assign(Error(role+': '+text),{provider:true})
  let r
  try{r=await output(c,(profile.modelSeconds||900)*1000)}catch(e){throw fail(e.message)}finally{fs.rmSync(inputPath,{force:true})}
  let text='',id,problem=''
  for(const line of r.stdout.split('\n')){
    if(!line.startsWith('{'))continue
    const event=JSON.parse(line)
    id=event.sessionID||id
    if(event.type==='text')text+=event.part.text
    if(event.type==='error')problem=event.error?.data?.message||event.error?.message||'Provider error'
  }
  if(id)state.sessions.push({role,id})
  if(ending)throw Error('Cancelled')
  if(r.code||!text)throw fail((problem||r.stderr||'No model output').slice(0,280))
  const start=text.indexOf('{'),end=text.lastIndexOf('}')
  let obj
  try{obj=JSON.parse(text.slice(start,end+1))}catch{throw Error('Invalid JSON from '+role)}
  save(run+'/'+n+'-'+role+'.json',obj)
  const line=fromReply(role,obj)
  if(line)tell(...line)
  return obj
}
function processFor(folder,argv){
  const child=track(restricted(folder,argv))
  child.stdout.resume();child.stderr.resume()
  return child
}
function copy(src,label){
  const dest=run+'/'+label
  fs.cpSync(src,dest,{recursive:true})
  return dest
}
async function onCopy(source,label,fn){
  const temp=copy(source,label)
  try{await dependencies(dir,temp,profile);return await fn(temp)}finally{fs.rmSync(temp,{recursive:true,force:true})}
}
// `test` is one argument array, or a list of them.
async function existing(source){
  if(!profile.test)return {status:'not configured'}
  const suites=Array.isArray(profile.test[0])?profile.test:[profile.test]
  tell('Tester','Running the project\'s own tests')
  const began=Date.now(),took=()=>Math.round((Date.now()-began)/1000)+' s'
  const check=async folder=>{
    for(const argv of suites){
      const result=await output(restricted(folder,argv),(profile.testSeconds||(pool?1200:90))*1000)
      if(result.code===null)throw Error('Project test process crashed')
      if(result.code!==0)tell('Tester','Project tests fail after '+took()+' ('+argv.filter(a=>!a.startsWith('-')).slice(-2).join(' ')+')')
      if(result.code!==0)return {status:'failed',exit:result.code,...(engineering?{diagnostic:diagnostic(result.stdout+'\n'+result.stderr)}:{})}
    }
    tell('Tester','Project tests pass ('+took()+')')
    return {status:'passed',exit:0}
  }
  return pool?check(await pool.workspace('suite',source)):onCopy(source,'suite',check)
}
const shot=(from,to)=>snapshot(from,to,profile.exclude,profile.complete===true)
const print=files=>hash(JSON.stringify(files))
// Commit verified work, absorb new project commits, and merge when the list is done.
async function deliver(delivery,env){
  const file=root+'/team.json',team=()=>read(file)
  const settle=extra=>{
    const t=team()
    save(file,{...t,baseline:print(shot(delivery.tree,null)),run:undefined,patchHash:undefined,initial:undefined,files:[],...extra})
  }
  const phase=state.phase,detail=state.detail
  if(phase==='Verified'&&state.patch){
    if(!delivery.apply(state.patch,state.message,state.files))throw Error('The verified patch made no change on the fix branch')
    const fingerprint=print(shot(delivery.tree,null))
    settle({lastRun:run,checked:fingerprint,suite:state.suite})
    note(phase,detail,{commit:delivery.head()})
    tell('Team','Committed the fix to '+delivery.store().branch)
  }
  const inspectTree=async()=>{
    const merged=run+'/merged'
    fs.rmSync(merged,{recursive:true,force:true})
    const files=shot(delivery.tree,merged)
    const lab=laboratory({...env,files,live:false})
    const {kept,failed}=await recheck(lab,merged,team().tests||[],'merged')
    const suite=await existing(merged)
    return {files,kept,failed,suite}
  }
  const broken=({failed,suite})=>[...failed.map(x=>x.test.title+': '+x.error.slice(0,500)),...(suite.status==='failed'?['Project tests failed. '+suite.diagnostic]:[])].join('\n')
  const check=async(tree,{conflicts,last})=>{
    note('Checking','Merged result · '+(team().tests||[]).length+' saved checks'+(profile.test?' and the project tests':''))
    const found=await inspectTree(),problem=broken(found)
    if(problem&&!last)throw Error(problem)
    if(!last&&conflicts.length){
      const review=await ask('verifier','Return {"accept":true,"reason":"..."}. An agent combined overlapping changes. Accept only if the newest project behavior and every verified repair are both preserved.',{files:Object.fromEntries(conflicts.filter(f=>fs.existsSync(tree+'/'+f)).map(f=>[f,fs.readFileSync(tree+'/'+f,'utf8').slice(0,60000)])),checks:found.kept.map(t=>t.title)})
      if(review.accept!==true)throw Error(String(review.reason))
    }
    if(found.failed.length){const t=team();retire(t,found.kept,found.failed);save(file,t)}
    return found.failed.map(x=>x.test.title)
  }
  const sync=async()=>{
    const hadWork=delivery.pending()>0
    const r=await delivery.sync({ask,note,check})
    if(r.changed)settle(hadWork?{checked:print(shot(delivery.tree,null))}:{})
    if(r.conflicts?.length)event(root,'conflicts-resolved',{files:r.conflicts})
    return r
  }
  await sync()
  const asked=fs.existsSync(root+'/finish.json'),pending=delivery.pending()
  // The list is done when nothing is queued and two rounds in a row fixed nothing.
  const done=phase!=='Blocked'&&!team().queue?.length&&(team().quiet||0)>=2
  if(pending&&(asked||done||delivery.store().waiting)){
    for(let i=0;i<5;i++){
      note('Finishing','Final check of '+pending+' verified '+(pending===1?'change':'changes')+' before merging into '+delivery.store().target)
      const found=await inspectTree(),problem=broken(found),head=delivery.head()
      if(problem){
        const t=team();retire(t,found.kept,found.failed);t.checked=undefined;save(file,t)
        note('Blocked','The final check failed, so nothing was merged. '+problem.slice(0,300));break
      }
      const result=delivery.finish(head)
      if(result.retry){await sync();continue}
      fs.rmSync(root+'/finish.json',{force:true})
      if(result.merged){event(root,'merged',{target:result.target,commits:pending});note('Merged',pending+' verified '+(pending===1?'change is':'changes are')+' now in your local '+result.target+'. Nothing was pushed.',{merged:result})}
      else note(phase,detail+' '+result.waiting)
      break
    }
  }else if(asked&&!pending)fs.rmSync(root+'/finish.json',{force:true})
  if(!['Merged','Blocked',phase].includes(state.phase))note(phase,detail)
}
async function cycle(){
  profile=read(root+'/profile.json')
  remaining=profile.runSeconds
  run=root+'/runs/'+Date.now()
  fs.mkdirSync(run,{recursive:true})
  const runs=fs.readdirSync(root+'/runs').filter(x=>/^\d+$/.test(x)).sort()
  const retained=read(root+'/team.json').run||read(root+'/team.json').lastRun
  for(const old of runs.slice(0,-Math.max(1,profile.keepRuns)))if(root+'/runs/'+old!==retained)fs.rmSync(root+'/runs/'+old,{recursive:true,force:true})
  state={engineering,sessions:[],results:[],channel:once?'CLI Chromium':'OpenCode Desktop',next:'Map uncovered journeys'}
  note('Discovery','Copying current files without Git history or secrets')
  const base=run+'/base'
  const delivery=engineering&&supported(dir,profile)?openDelivery({root,dir,profile}):null
  const origin=delivery?delivery.prepare():dir
  if(delivery)note('Discovery','Working on '+delivery.store().branch,{branch:delivery.store().branch,baseCommit:delivery.head()})
  const files=shot(origin,base)
  const fingerprint=print(files)
  save(run+'/baseline.json',files)
  if(!Object.keys(files).length)throw Error('Empty snapshot')
  const history=read(root+'/history.json',[]).filter(h=>h.baseline===fingerprint).slice(-25)
  if(engineering)detectTests(base,files,profile)
  discover(dir,base,profile)
  const web=!profile.command&&(!!profile.serve||!!files['index.html']||!!profile.route)
  const native=!web&&profile.command
  if(web&&profile.serve&&profile.reuse&&!pool)pool=createPool({root,dir,profile:()=>profile,track,tell})
  if(!web&&!native&&!(engineering&&profile.test)){
    if(profile.test){
      const res=await existing(base)
      state.suite=res
      if(res.status!=='passed')throw Error('Project tests failed. Set command to generate a targeted reproducer.')
    }
    throw Error('Set route for static HTML, serve for a web server, or command for a CLI in '+root+'/profile.json')
  }
  if(engineering){
    if(web)browser=await chromium.launch()
    const execute=(cwd,args)=>output(restricted(cwd,args))
    const current=()=>!ending&&control().epoch===epoch
    const viewer=()=>Date.now()-(control().viewer||0)<12000
    const env={root,dir:origin,profile,base,files,fingerprint,run,browser,note,tell,ask,existing,onCopy,processFor,execute,live:!once&&web,current,viewer,pool,carry:!!delivery}
    let failure
    try{await engineer(env)}catch(e){failure=e;if(ending||e.provider||!current())throw e;note('Blocked',e.message)}
    if(delivery)await deliver(delivery,env)
    if(failure)console.error(new Date(),failure.stack)
    return
  }
  if(!web)state.channel='Local command · browser N/A'
  let view
  // Large applications stay warm in the pool. Small ones start fresh each time.
  const visit=async(source,stage,fn)=>{
    if(pool){
      const h=await host(source,profile,stage,processFor,await pool.backend(source===base?'stable':'work',source))
      try{return await fn(h)}finally{h.close()}
    }
    return onCopy(source,'replay',async folder=>{
      const h=await host(folder,profile,stage,processFor)
      try{return await fn(h)}finally{h.close()}
    })
  }
  if(web){
    browser=await chromium.launch()
    view=await visit(base,null,h=>chromiumRun(browser,h,null,run+'/initial.png'))
  }
  const sources=context(base,files,profile.focus||view?.title||'')
  note('Coordinator','Choosing an uncovered journey')
  const checkpoint=root+'/checkpoint.json'
  const saved=read(checkpoint)
  const resume=!once&&saved.baseline===fingerprint&&saved.profile===hash(JSON.stringify(profile))
  const plan=resume?saved.plan:await ask('coordinator','Return {"journey":"...","reason":"...","next":"...","covered":false}. Start with the highest priority explicitly documented failure scenario. Avoid repeating previous cases. Every journey must serve the user focus. When documented scenarios are done, look deeper at error recovery, unusual input, keyboard use and reloads. Set covered true only if nothing meaningful remains.',{focus:profile.focus,view,history,sources})
  note('Designer',plan.journey,{next:plan.next,reason:plan.reason})
  if(plan.covered&&history.length){note('Covered','Waiting for source changes');return}
  const schema=web?'Each test is {"title":"...","steps":[{"op":"fill","selector":"#name","value":"sample"}]}. Assertions use the same schema, e.g. {"op":"value","selector":"#name","value":"sample"} or {"op":"text","selector":"#msg","value":"OK"}. Use unique CSS selectors. Operations: fill/select (string value), click/check/uncheck/enter, assertions text (exact), contains, value (exact, including empty), visible/hidden, enabled/disabled, checked/unchecked and fits. At most 24 steps. Include at least one assertion on the outcome after interaction. Each test starts with fresh state. Do not navigate or submit externally.':'Each test is {"title":"...","input":"a single CLI argument","expected":"exact trimmed stdout","exit":0}. Use the documented interface.'
  const [tests,visual]=resume?[saved.tests,saved.visual]:await Promise.all([
    ask('designer','Return {"primary":TEST,"adjacent":TEST}. '+schema+' Primary reproduces the journey. Adjacent is a different negative/control test expected to pass even before the fix.',{plan,sources,view}),
    web?ask('visual','Describe the visible heading and controls. Return {"observed":"...","issues":["..."],"usable":true} based on this image. If no image received set usable false.',{},run+'/initial.png'):null
  ])
  if(web&&(visual?.usable!==true||typeof visual.observed!=='string'||!visual.observed))throw Error('Image review unavailable')
  state.visual=visual
  if(web){validate(tests.primary);validate(tests.adjacent)
    if(JSON.stringify(tests.primary.steps)===JSON.stringify(tests.adjacent.steps))throw Error('Duplicate control case')
  }
  else for(const t of [tests.primary,tests.adjacent]){
    if(typeof t.input!=='string'||t.input.startsWith('-')||t.input.length>300||typeof t.expected!=='string'||!Number.isInteger(t.exit))throw Error('Invalid CLI test')
  }
  const key=hash(JSON.stringify(web?tests.primary.steps.map(s=>[s.op,s.selector]):tests.primary.input))
  if(history.some(h=>h.key===key)){
    const repeated=history.slice(-2).filter(h=>h.outcome==='duplicate').length
    record('duplicate')
    note(repeated>=1?'Covered':'Skipped','Duplicate test suppressed')
    return
  }
  if(!once&&!ending&&control().epoch===epoch)save(checkpoint,{baseline:fingerprint,tests,plan,visual,profile:hash(JSON.stringify(profile))})
  const frozen=JSON.stringify(tests)
  state.testHash=hash(frozen)
  save(run+'/test.json',tests)
  function record(outcome){
    fs.rmSync(checkpoint,{force:true})
    const h=read(root+'/history.json',[])
    h.push({baseline:fingerprint,key,title:tests.primary.title,outcome,next:state.next,visualIssues:visual?.issues,files:state.files,run})
    save(root+'/history.json',h.slice(-120))
  }
  const play=async(source,label,test,desktop=false)=>{
    note('Running',label+' · '+test.title)
    const image=run+'/'+label+'.png'
    const result=!web?await onCopy(source,'replay',async folder=>{
      const r=await output(restricted(folder,[...profile.command,test.input]))
      return {ok:r.code===test.exit&&r.stdout.trim()===test.expected,exit:r.code,actual:r.stdout.trim().slice(0,500)}
    }):await visit(source,desktop?test:null,async h=>{
      if(!desktop)return chromiumRun(browser,h,test,image)
      try{
        const liveResult=await desktopRun(root,h,image,note,{patient:profile.requireFocus===true})
        if(liveResult.mirror)state.channel='Live browser · Chromium evidence'
        return liveResult
      }catch(e){
        if(!/^Desktop|^Missing Desktop/.test(e.message))throw e
        state.channel='Chromium · Desktop tab unavailable'
        return {...await chromiumRun(browser,h,test,image),mirror:true}
      }
    })
    state.results.push({label,...result})
    save(run+'/results.json',state.results)
    if(result.invalid)throw Error(result.invalid)
    return result
  }
  const live=web&&!once&&Date.now()-(control().viewer||0)<12000
  const red=await play(base,'before',tests.primary,live)
  const repeat=await play(base,'reproduce',tests.primary)
  if(red.mirror)fs.copyFileSync(run+'/reproduce.png',run+'/before.png')
  if(red.ok!==repeat.ok||red.at!==repeat.at)throw Error('Non-reproducible failure or browser mismatch')
  const controlResult=await play(base,'control',tests.adjacent)
  if(!controlResult.ok)throw Error('Adjacent test also fails on baseline')
  state.suite=await existing(base)
  if(state.suite.status==='failed')throw Error('Existing suite fails on baseline')
  if(red.ok){record('passed');note('Passed',tests.primary.title);return}
  if(!web&&red.exit===null)throw Error('Command crashed')
  let previous=''
  for(let n=1;n<=2;n++){
    note('Fixer','Attempt '+n+' of 2 · '+tests.primary.title)
    const relevant=context(base,files,plan.journey+' '+tests.primary.title)
    const fix=await ask('fixer','Return {"cause":"...","edits":[{"file":"relative path","find":"exact unique old source substring","replace":"replacement"}]}. Only edit listed product source. Preserve existing behavior beyond the defect. Escape JSON newlines. If no supported fix, return empty edits.',{tests,red,previous,sources:relevant,editable:Object.keys(relevant.excerpt).filter(editable)})
    const candidate=run+'/candidate'
    fs.rmSync(candidate,{force:true,recursive:true})
    copy(base,'candidate')
    let diff
    try{applyEdits(candidate,files,fix.edits);diff=patch(run,fix.edits)}catch(e){previous=e.message;continue}
    const a=await play(candidate,'after-'+n,tests.primary,live)
    const b=await play(candidate,'repeat-'+n,tests.primary)
    if(a.mirror)fs.copyFileSync(run+'/repeat-'+n+'.png',run+'/after-'+n+'.png')
    const other=await play(candidate,'adjacent-'+n,tests.adjacent)
    const suite=await existing(candidate)
    if(!a.ok||!b.ok||!other.ok||a.errors>repeat.errors||b.errors>repeat.errors||other.errors>controlResult.errors||suite.status==='failed'){
      previous=JSON.stringify({a,b,other,suite});continue
    }
    note('Verifier','Checking frozen assertions and patch scope',{suite})
    const review=await ask('verifier','Return {"accept":true,"reason":"...","next":"..."}. Require that unchanged primary fails before and passes twice after, adjacent passes, and the diff addresses a genuine requirement. Check the post-fix image if provided. A missing optional project suite is not itself a defect.',{plan,tests,red,repeat,controlResult,a,b,other,diff,suite,visual,requirements:sources.excerpt['README.md']},web?run+'/after-'+n+'.png':null)
    if(review.accept!==true){previous=review.reason;continue}
    if(JSON.stringify(read(run+'/test.json'))!==frozen)throw Error('Regression test changed')
    if(print(shot(dir,null))!==fingerprint)throw Error('Source changed during verification. Patch is stale.')
    if(control().epoch!==epoch)throw Error('Cancelled')
    state.patchHash=hash(diff)
    state.files=[...new Set(fix.edits.map(e=>e.file))]
    state.overlaps=history.filter(h=>h.files?.some(f=>state.files.includes(f))).map(h=>h.run)
    fs.renameSync(run+'/proposal.diff',run+'/verified.patch')
    state.next=review.next||plan.next;state.patch=run+'/verified.patch';state.cause=fix.cause
    record('verified')
    note('Verified',review.reason)
    return
  }
  record('blocked')
  throw Error('No verified change after two attempts. '+String(previous).slice(0,300))
}
let idle=0,outage=''
tell('Team','Starting. Focus: '+(profile.focus||'none'))
tell('Team','Preparing a private copy of the project. A large project needs a minute or two before the first test.')
try{
  do{
    const before=calls
    let provider=false
    try{await cycle()}catch(e){if(!ending){provider=!!e.provider;note('Blocked',e.message);console.error(new Date(),e.stack)}}
    finally{
      remaining=0
      await browser?.close();browser=null
      if(run&&!ending){
        clearWork()
        // A merge or a later check does not change what was verified for this patch.
        save(run+'/report.json',state.patch?{...state,phase:'Verified',outcome:state.phase}:state)
      }
    }
    if(ending||once)break
    fs.rmSync(root+'/checkpoint.json',{force:true})
    // Rounds follow each other directly. Only back off when the model service is
    // failing or a round could not do anything, to avoid a busy loop.
    idle=provider||calls===before||['Covered','Skipped'].includes(state.phase)?idle+1:0
    const pause=provider||calls===before?Math.min(300,5*2**Math.min(idle-1,6)):idle>2?Math.min(300,5*2**Math.min(idle-3,6)):0
    // A long outage is reported once, not on every attempt.
    const failure=provider?state.detail.replace(/\d+/g,'#'):''
    if(!failure||failure!==outage)tell('Result',outcome(state,pause),{end:true,max:600})
    outage=failure
    if(pause){
      const until=Date.now()+pause*1000
      note(state.phase,state.detail,{nextRun:new Date(until).toISOString()})
      while(!ending&&Date.now()<until)await wait(Math.min(1000,Math.max(1,until-Date.now())))
    }
  }while(!ending)
}finally{cleanup()}
