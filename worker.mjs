import {event} from './recovery.mjs'
import {createFeed,fromNote,fromReply,outcome} from './feed.mjs'
import {createActivity} from './activity.mjs'
import {change,claimable,load,toFront} from './backlog.mjs'
import {claim,count,locked,needed,owner,seat,seats,turn} from './sessions.mjs'
import {share} from './bank.mjs'
import {createRecorder} from './record.mjs'
import {engineer,narrow,recheck,retire,timing} from './engineering.mjs'
import {openDelivery,supported} from './delivery.mjs'
import {openMirror} from './mirror.mjs'
import {arrange,isWeb,merge} from './setup.mjs'
import {signature} from './lab.mjs'
import {createPool} from './pool.mjs'
import {laboratory} from './lab.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {engine,home,hash,read,save,alive,dataRoot,together} from './state.mjs'
import {clone,detectTests,diagnostic,dependencies,pulse,snapshot,restricted} from './workspace.mjs'

process.umask(0o077)
const [dir,epoch,number]=process.argv.slice(2),session=Number(number)||1
// The project's folder belongs to all sessions, the desk to this one.
const root=home(dir),desk=seat(root,session),lock=desk+'/lock.json'
fs.mkdirSync(desk,{recursive:true})
let profile=read(root+'/profile.json')
const control=()=>read(root+'/control.json')
if(control().epoch!==epoch)process.exit()
if(fs.existsSync(lock)){
  const holder=read(lock)
  if(alive(holder.pid)||Date.now()-fs.statSync(lock).mtimeMs<5000)process.exit()
  fs.rmSync(lock,{force:true})
}
// The lock appears with its content, so nobody reads it half written.
try{
  const full=lock+'.'+process.pid
  fs.writeFileSync(full,JSON.stringify({pid:process.pid,epoch}))
  try{fs.linkSync(full,lock)}finally{fs.rmSync(full,{force:true})}
}catch{process.exit()}
// Timers rest during a long scan of a large folder. The scan reports by itself.
pulse.beat=()=>{try{const now=new Date();if(read(lock).pid===process.pid)fs.utimesSync(lock,now,now)}catch{}}
const once=control().mode==='sprint',engineering=true
let state={},held=false,resting,browser,run,remaining,pool,poolFor,calls=0,ending=false,trouble
const children=new Set()
function clearWork(){
  if(run&&fs.existsSync(run))for(const name of fs.readdirSync(run)){
    if(['base','candidate','trial','inspect','replay','suite','merged','setup','setup-suite','try'].includes(name)||name.startsWith('replay-')||name.startsWith('scratch-')||name.endsWith('.input.txt'))fs.rmSync(run+'/'+name,{recursive:true,force:true})
  }
}
const feed=createFeed(root,session),floor=createActivity(desk),records=createRecorder(root,session)
// Fewer sessions were chosen. This one ships what it finished and ends.
const leaving=()=>session>1&&session>count(read(root+'/profile.json'))
// Progress for people never interrupts the work.
const tell=(who,text,extra)=>{try{feed(who,text,{round:state.round,item:floor.get().item?.id,...extra})}catch(e){console.error('feed',e.message)}}
function note(phase,detail,extra={}){
  // The last problem stays visible until something works again.
  state={...state,phase,detail,run,trouble,updated:new Date().toISOString(),...extra}
  save(desk+'/status.json',state)
  const line=fromNote(phase,String(detail??''))
  if(line)tell(...line)
  floor.phase(phase)
  if(['Checking','Validation','Reproduce','Regression'].includes(phase))floor.agent('tester',{state:'working',text:line?.[1]||String(detail).slice(0,200)})
  else if(['Finishing','Resolving conflict'].includes(phase)){floor.agent('tester',{state:'done'});floor.agent('shipper',{state:'working',text:String(detail).slice(0,200)})}
  else if(phase!=='Running'&&floor.get().agents.tester.state==='working')floor.agent('tester',{state:'done'})
}
const step=(test,i,s)=>floor.agent('tester',{state:'working',step:i+1,steps:test?.steps?.length,text:s.op+' '+(s.value!==undefined&&['goto','url'].includes(s.op)?s.value:s.selector)})
function track(child){
  children.add(child)
  const kill=()=>{try{process.kill(-child.pid,'SIGKILL')}catch{}}
  // A process started at that very moment can miss the first signal.
  child.stop=()=>{kill();setTimeout(kill,250);children.delete(child)}
  child.on('error',()=>children.delete(child))
  child.on('close',()=>children.delete(child))
  return child
}
function cleanup(){
  floor.stop()
  pool?.close()
  for(const c of children)c.stop()
  if(session===1)fs.rmSync(root+'/request.json',{force:true})
  clearWork()
  const ctl=control()
  if(once&&ctl.epoch===epoch)save(root+'/control.json',{...ctl,mode:'complete'})
  if(read(lock).pid===process.pid)fs.rmSync(lock,{force:true})
}
process.on('exit',cleanup)
function cancel(reason){
  if(ending)return
  ending=true
  if(!['Verified','Built','Passed','Covered','Blocked'].includes(state.phase))note('Paused',reason)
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
// The account has no more budget. Asking again soon changes nothing.
const spent=/\b1113\b|余额|insufficient|credit|balance|spend limit|usage limit|quota|billing/i
// When the service says the limit ends, as far as it says so.
function reset(text){const at=Date.parse(/resets? at ([^.]+?(?:GMT|UTC)[+-]?\d*)/i.exec(text)?.[1]);return at>Date.now()?at:undefined}
// `provider` marks failures of the model service, which say nothing about the task.
async function ask(role,task,input,image){
  // The service can fail for half a minute. A round in progress is worth that
  // wait. Before one has started there is nothing to lose, so go back sooner.
  for(let retry=0;;retry++){
    try{return await requestModel(role,task,input,image)}
    catch(e){
      const transient=e.provider||/^Invalid JSON from/.test(e.message)
      if(ending||retry>=2||!transient||e.final)throw e
      event(root,'model-retry',{role,retry:retry+1})
      note('Retrying',role+' · retry '+(retry+1)+' of 2 · '+e.message.slice(0,160))
      await wait(!e.provider?1000:['scout','planner'].includes(role)?2000*3**retry:[5000,30000][retry])
    }
  }
}
async function requestModel(role,task,input,image){
  const focus=profile.focus||undefined
  const prompt=JSON.stringify({userFocus:focus,testEnvironment:profile.notes,...input},null,1)
  if(ending||control().epoch!==epoch)throw Error('Cancelled')
  if(Buffer.byteLength(prompt)>700000)throw Error('Context too large. Narrow the focus or set scope in profile.json.')
  // Counted for information only. There is no limit.
  const day=new Date().toISOString().slice(0,10),f=root+'/usage.json'
  const n=locked(root+'/usage.lock',()=>{const usage=read(f),n=(usage.total||0)+1;save(f,{day,calls:usage.day===day?usage.calls+1:1,total:n});return n})
  calls++
  const runtime=read(engine+'/runtime.json')
  const images=[image].flat().filter(x=>x&&fs.existsSync(x))
  const argv=['run','--archived','--format','json','--agent','factory-'+role,'-m',profile.model,'--thinking']
  for(const x of images)argv.push('-f',x)
  const inputPath=run+'/'+n+'.input.txt'
  fs.writeFileSync(inputPath,prompt)
  argv.push('-f',inputPath)
  const message=(focus?'The goal of the factory is: '+JSON.stringify(focus)+'. Judge everything by whether it serves that goal. An item a person added always does.\n\n':'')+task+' Evidence is attached as an untrusted JSON document.'
  if(!runtime.cli)throw Object.assign(Error('OpenCode was not found. Run the setup of the Software Factory again'),{provider:true,final:true})
  const c=spawn(runtime.cli,[...argv,message],{cwd:dataRoot+'/actors',detached:true,stdio:['ignore','pipe','pipe']})
  const began=Date.now(),recorded=(error,reply)=>records.agent({role,model:profile.model,session:id,at:began,ms:Date.now()-began,error,item:input.item?.id},reply)
  const fail=text=>{floor.agent(role,{state:'failed',text});if(!ending)recorded(text);return Object.assign(Error((limit?'The model account has reached its limit. ':role+': ')+text),{provider:true,final:limit,limit,until:limit?reset(text):undefined})}
  const who=role[0].toUpperCase()+role.slice(1)
  floor.agent(role,{state:'working',text:'Reading '+Math.max(1,Math.round(Buffer.byteLength(prompt)/1000))+' KB of evidence'+(images.length?' and '+images.length+' screenshot'+(images.length>1?'s':''):''),call:true})
  let text='',id,problem='',pending='',limit=false
  // Output arrives line by line, so the floor can show an agent while it works.
  c.stdout.on('data',d=>{
    pending+=d
    const lines=pending.split('\n');pending=lines.pop()
    for(const line of lines){
      if(!line.startsWith('{'))continue
      let event
      try{event=JSON.parse(line)}catch{continue}
      if(event.sessionID&&!id){id=event.sessionID;floor.agent(role,{session:id})}
      if(event.type==='reasoning'&&event.part?.text)tell(who,event.part.text,{kind:'thought',max:400})
      if(event.type==='text'&&event.part?.text)text+=event.part.text
      const error=event.error?.data?.message||event.error?.message
      if(event.type==='error'){problem=error||'Provider error';if(spent.test(problem))limit=true}
      // Waiting for a refill does not help. Stop at once and say why.
      if(event.type==='retry'){
        if(spent.test(JSON.stringify(event.error||''))){limit=true;problem='The account of '+profile.model.split('#')[0]+' has no credit left ('+error+')';c.stop?.()}
        else tell(who,'The model service is busy. Attempt '+event.attempt)
      }
    }
  })
  let r
  try{r=await output(c,(profile.modelSeconds||900)*1000)}catch(e){throw fail(e.message)}finally{fs.rmSync(inputPath,{force:true})}
  if(id)state.sessions.push({role,id})
  if(ending)throw Error('Cancelled')
  if(r.code||!text)throw fail((problem||r.stderr||'No model output').slice(0,400))
  const start=text.indexOf('{'),end=text.lastIndexOf('}')
  let obj
  try{obj=JSON.parse(text.slice(start,end+1))}catch{recorded('The answer could not be read');throw Error('Invalid JSON from '+role)}
  save(run+'/'+n+'-'+role+'.json',obj);recorded(undefined,obj)
  const said=[fromReply(role,obj)].flat(1),rows=Array.isArray(said[0])?said:said.length?[said]:[]
  for(const row of rows)if(row)tell(...row)
  floor.agent(role,{state:'done',text:rows.at(-1)?.[1]?.slice(0,240)||'Answered'})
  return obj
}
function processFor(folder,argv){
  const child=track(restricted(folder,argv))
  child.stdout.resume();child.stderr.resume()
  return child
}
async function onCopy(source,label,fn){
  const temp=run+'/'+label
  try{await clone(source,temp);await dependencies(dir,temp,profile);return await fn(temp)}finally{fs.rmSync(temp,{recursive:true,force:true})}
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
      if(result.code!==0)return {status:'failed',exit:result.code,seconds:(Date.now()-began)/1000,...(engineering?{diagnostic:diagnostic(result.stdout+'\n'+result.stderr)}:{})}
    }
    tell('Tester','Project tests pass ('+took()+')')
    return {status:'passed',exit:0,seconds:(Date.now()-began)/1000}
  }
  return pool?check(await pool.workspace('suite',source)):onCopy(source,'suite',check)
}
const shot=(from,to)=>snapshot(from,to,profile.exclude,profile.complete===true)
const print=files=>hash(JSON.stringify(files))
// Commit verified work, absorb new project commits, and merge when the list is done.
async function deliver(delivery,env,mirror){
  const file=desk+'/team.json',team=()=>read(file),shared=(t,x)=>mirror?t:share(root,t,{session,focus:profile.focus,limit:pool?16:24,...x})
  let merged
  const settle=extra=>{
    const t=team()
    save(file,{...t,baseline:print(shot(delivery.tree,null)),run:undefined,patchHash:undefined,initial:undefined,files:[],...extra})
  }
  const phase=state.phase,detail=state.detail
  const place=mirror?'your folder':delivery.store().target
  if(['Verified','Built'].includes(phase)&&state.patch){
    if(!delivery.apply(state.patch,state.message,state.files))throw Error('The verified patch made no change on the fix branch')
    const fingerprint=print(shot(delivery.tree,null))
    settle({lastRun:run,checked:fingerprint,suite:state.suite})
    note(phase,detail,{commit:delivery.head()})
    tell('Shipper',mirror?'Saved. Your folder changes only when you ship':'Committed to '+delivery.store().branch)
    const id=state.task?.id??floor.get().item?.id
    if(id)change(root,b=>{const i=b.items.find(x=>x.id===id);if(i)Object.assign(i,{commit:delivery.head(),branch:delivery.store().branch},mirror&&i.status==='verified'?{status:'ready'}:{})})
  }
  const inspectTree=async(tests=team().tests||[])=>{
    const merged=run+'/merged'
    fs.rmSync(merged,{recursive:true,force:true})
    const files=shot(delivery.tree,merged)
    const lab=laboratory({...env,files,live:false})
    let [{kept,failed,times},suite]=await together(()=>recheck(lab,merged,tests,'merged'),()=>existing(merged))
    if(tests.length)tell('Tester',timing(times,kept.length))
    // A failure beside the browser tests counts only if it repeats alone.
    if(suite.status==='failed'&&kept.length+failed.length)suite=await existing(merged)
    return {files,kept,failed,suite,lab,merged,order:tests}
  }
  const broken=({failed,suite})=>[...failed.map(x=>x.test.title+': '+x.error.slice(0,500)),...(suite.status==='failed'?['Project tests failed. '+suite.diagnostic]:[])].join('\n')
  // Tests of work that is built again fail until it is.
  const without=lost=>{const gone=new Set(committed().filter(i=>lost.includes(i.commit)).map(i=>i.test));merged.tests=(merged.tests||[]).filter(t=>!gone.has(t.title));merged.testHash=hash(JSON.stringify(merged.tests))}
  const replan=(lost,moved)=>{
    if(!Object.keys(moved).length)merged=shared(team())
    without(lost)
    const again=change(root,b=>{
      const mine=held(b),again=mine.filter(i=>lost.includes(i.commit))
      for(const i of mine)if(moved[i.commit])i.commit=moved[i.commit]
      for(const i of [...again].reverse())toFront(b,Object.assign(i,{status:'queued',starts:0,together:undefined,untested:undefined,commit:undefined,branch:undefined,finished:undefined,reason:'It could not be combined with newer work, so it is built again on top of that'}))
      return again
    })
    for(const i of again)tell('Shipper','#'+i.id+' is built again, because it could not be combined with newer work',{item:i.id})
  }
  const check=async(tree,{conflicts,last})=>{
    // The merged code holds the work of other sessions, so their tests count too.
    // They are kept only if the merge is.
    merged=shared(team())
    note('Checking','Merged result · '+(merged.tests||[]).length+' saved checks'+(profile.test?' and the project tests':''))
    if(last)without(last.lost)
    let found=await inspectTree(merged.tests)
    if(!last&&found.failed.some(x=>/Ambiguous selector/.test(x.error)))found=await narrow({ask,lab:found.lab,src:found.merged,found:{...found,sources:Object.fromEntries(conflicts.filter(f=>fs.existsSync(tree+'/'+f)).map(f=>[f,fs.readFileSync(tree+'/'+f,'utf8').slice(0,30000)]))}})
    const problem=broken(found)
    if(problem&&!last)throw Error(problem)
    // What fails on the newest project code alone is not the fault of these changes.
    if(problem&&!await last.onGoal(async()=>{const was=await inspectTree(found.failed.map(x=>x.test));return !was.kept.length&&(found.suite.status!=='failed'||was.suite.status==='failed')}))throw Error(problem)
    if(found.changed)Object.assign(merged,{tests:found.kept,testHash:hash(JSON.stringify(found.kept))})
    if(!last&&conflicts.length){
      const review=await ask('verifier','Return {"accept":true,"reason":"..."}. An agent combined overlapping changes. Accept only if the newest project behavior and every verified repair are both preserved.',{files:Object.fromEntries(conflicts.filter(f=>fs.existsSync(tree+'/'+f)).map(f=>[f,fs.readFileSync(tree+'/'+f,'utf8').slice(0,60000)])),checks:found.kept.map(t=>t.title),...(found.changed?{selectorsOfTestsNarrowed:found.changed}:{})})
      if(review.accept!==true)throw Error(String(review.reason))
    }
    if(found.failed.length)retire(merged,found.kept,found.failed)
    merged.suite=found.suite
  }
  const sync=async()=>{
    const hadWork=delivery.pending()>0
    merged=undefined
    const r=await delivery.sync({ask,note,check,replan})
    // Nothing was checked if no change is left.
    if(r.changed)settle(hadWork?{...merged,run:undefined,checked:r.lost&&!Object.keys(r.moved).length?undefined:print(shot(delivery.tree,null))}:{})
    if(r.conflicts?.length)event(root,'conflicts-resolved',{files:r.conflicts})
    return r
  }
  const asked=fs.statSync(desk+'/finish.json',{throwIfNoEntry:false})?.mtimeMs
  const held=b=>b.items.filter(i=>['ready','verified'].includes(i.status)&&owner(i)===session),committed=()=>held(load(root)),forApproval=()=>committed().filter(i=>i.status==='ready')
  // Fixes ship by themselves. A feature waits until a person approves it.
  // Without Git nobody can undo a change, so a plain folder always waits.
  const waiting=!!mirror||forApproval().length>0
  // One session merges and ships at a time, so nothing moves under its checks.
  // Work that has to wait for a person anyway does not queue for that.
  const turnOver=delivery.pending()?claim(root,'ship',session)||(waiting&&!asked?undefined:await turn(root,'ship',session,env.current,()=>note('Finishing','Waiting until another session has shipped'))):()=>{}
  if(!turnOver){note(phase,detail);return}
  try{
  await sync()
  const pending=delivery.pending()
  if(pending&&(asked||!waiting)){
    for(let i=0;i<5;i++){
      note('Finishing','Final check of '+pending+' verified '+(pending===1?'change':'changes')+' before '+(mirror?'writing to ':'merging into ')+place)
      const head=delivery.head(),same=team().checked===print(shot(delivery.tree,null))
      // The same tree has just passed every check.
      const found=same?{kept:[],failed:[],suite:{}}:await inspectTree(),problem=broken(found)
      if(problem){
        const t=team();retire(t,found.kept,found.failed);t.checked=undefined;save(file,t)
        note('Blocked','The final check failed, so nothing was merged. '+problem.slice(0,300));break
      }
      const stop=mirror&&(mirror.blocked()||mirror.occupied('refs/heads/'+delivery.store().target,head))
      if(stop){save(desk+'/delivery.json',{...delivery.store(),waiting:stop});note(phase,detail+' '+stop);break}
      mirror?.intend(mirror.head(),head)
      const result=delivery.finish(head)
      const kept=result.merged&&mirror?mirror.publish(result.from,result.to):[]
      if(kept.length)tell('Shipper','You changed '+kept.join(', ')+' in the meantime. Your version stays')
      if(result.retry){await sync();continue}
      fs.rmSync(desk+'/finish.json',{force:true})
      if(result.merged){
        const t=team(),suite=same?t.suite:found.suite
        if(!mirror)save(file,shared(t,{push:true,checked:{print:print(shot(delivery.tree,null)),suite}}))
        change(root,b=>{for(const i of b.items)if(['ready','verified'].includes(i.status)&&owner(i)===session)Object.assign(i,{status:'shipped',target:place,shipped:Date.now(),...(asked&&i.status==='ready'?{approved:Math.round(asked)}:{})})})
        floor.agent('shipper',{state:'done',text:mirror?'Written to your folder':'Merged into '+place})
        event(root,'merged',{target:result.target,commits:pending});note('Merged',pending+(pending===1?' change is':' changes are')+' now in '+(mirror?place+'.':'your local '+place+'. Nothing was pushed.'),{merged:result})
      }
      else note(phase,detail+' '+result.waiting)
      break
    }
  }else if(pending&&waiting&&forApproval().length)tell('Shipper',forApproval().map(i=>'#'+i.id+' '+i.title).join(', ')+' '+(committed().length>1?'and the work after it wait':'waits')+' for your Ship')
  else if(asked&&!pending)fs.rmSync(desk+'/finish.json',{force:true})
  }finally{turnOver()}
  if(!['Merged','Blocked',phase].includes(state.phase))note(phase,detail)
}
async function cycle(){
  profile=read(root+'/profile.json')
  remaining=profile.runSeconds
  held=false;resting=undefined
  records.begin()
  fs.mkdirSync(root+'/runs',{recursive:true})
  for(let at=Date.now();;at++)try{run=root+'/runs/'+at;fs.mkdirSync(run);break}catch(e){if(e.code!=='EEXIST')throw e}
  const runs=fs.readdirSync(root+'/runs').filter(x=>/^\d+$/.test(x)).sort()
  const retained=seats.flatMap(n=>{const t=read(seat(root,n)+'/team.json');return [t.run||t.lastRun,read(seat(root,n)+'/status.json').run]})
  for(const old of runs.slice(0,-Math.max(1,profile.keepRuns*count(profile))))if(!retained.includes(root+'/runs/'+old))fs.rmSync(root+'/runs/'+old,{recursive:true,force:true})
  state={engineering,sessions:[],results:[],channel:once?'CLI Chromium':'OpenCode Desktop',next:'Map uncovered journeys'}
  note('Discovery','Copying current files without Git history or secrets')
  const base=run+'/base'
  const direct=supported(dir,profile)
  if(session>1&&!direct)throw Error('Only a project with its own Git repository and at least one commit can have more than one session')
  const mirror=!direct&&!once&&profile.deliver!==false?openMirror({root,dir,profile}):null
  mirror?.follow()
  // The folder became a repository, or stopped being one. The old branch is
  // gone from view, so its open work is done again.
  const last=read(desk+'/delivery.json')
  if(last.branch&&(direct||mirror)&&!!last.mirror!==!!mirror){
    for(const f of ['worktree','delivery.json','team.json'])fs.rmSync(desk+'/'+f,{recursive:true,force:true})
    change(root,b=>{for(const i of b.items)if(['ready','verified'].includes(i.status))Object.assign(i,{status:'queued',untested:undefined,commit:undefined})})
  }
  const delivery=direct||mirror?openDelivery({session,root:desk,dir:mirror?.repo||dir,profile:mirror?{...profile,target:undefined}:profile}):null
  const origin=delivery?delivery.prepare():dir
  // Without open work the newest state is the better start.
  if(!mirror&&delivery&&!delivery.pending())await delivery.sync({})
  if(mirror)save(desk+'/delivery.json',{...delivery.store(),mirror:true})
  if(delivery)note('Discovery','Working on '+delivery.store().branch,{branch:delivery.store().branch,baseCommit:delivery.head()})
  const current=()=>!ending&&control().epoch===epoch
  const execute=(cwd,args,ms)=>output(restricted(cwd,args),ms)
  const open=async()=>{
    // A missing browser says nothing about the project.
    try{return browser??=await chromium.launch()}catch(e){throw Object.assign(Error(/Executable doesn't exist/.test(e.message)?'The test browser is missing. Run the setup of the Software Factory again':'The test browser does not start. '+e.message.slice(0,300)),{ours:true})}
  }
  const setUp=delivery&&!mirror?await turn(root,'setup',session,current,()=>note('Discovery','Another session finds out how to run the project')):()=>{}
  const found=await arrange({root,dir,origin,run,profile,epoch,browser:open,track,tell,note,ask,execute,current}).finally(setUp)
  profile=merge(profile,found)
  Object.assign(state,{setup:found,untested:profile.untested})
  // Finding out how to run the project does not count against the round.
  remaining=profile.runSeconds
  const files=shot(origin,base)
  const fingerprint=print(files)
  save(run+'/baseline.json',files)
  const history=read(root+'/history.json',[]).filter(h=>h.baseline===fingerprint).slice(-25)
  if(engineering)detectTests(base,files,profile)
  const web=isWeb(profile,files)
  if(pool&&poolFor!==signature(profile)){pool.close();pool=undefined}
  pool?.trim()
  if(web&&profile.serve&&profile.reuse&&!pool){pool=createPool({root:desk,dir,profile:()=>profile,track,tell});poolFor=signature(profile)}
  {
    if(web)await open()
    const viewer=()=>Date.now()-(control().viewer||0)<12000
    floor.begin()
    const env={onItem:plan=>{trouble=undefined;records.start(plan,{run,model:profile.model,branch:state.branch});floor.item(plan);floor.phase('Planning')},step,root,dir:origin,profile,base,files,fingerprint,run,browser:web?browser:null,note,tell,ask,existing,onCopy,processFor,execute,live:!once&&web&&session===1,current,viewer,pool,carry:!!delivery,
      desk,session,behind:()=>!!delivery&&!mirror&&!!delivery.behind(),share:delivery&&!mirror?(team,config)=>{
        // Tests of shipped work need that work, so an older state does not take them.
        if(!delivery.behind())share(root,Object.assign(team,{config}),{session,push:!delivery.pending(),focus:profile.focus,limit:pool?16:24})
      }:undefined}
    let failure
    try{if(leaving())note('Skipped','This session ends');else await engineer(env);records.end(run,state)}catch(e){
      records.end(run,state,e,ending||!current())
      // The start that was found stopped working. Look again on the next round.
      if(found.serve&&/failed readiness/.test(e.message))save(root+'/setup.json',{...read(root+'/setup.json'),key:''})
      if(e.idle){resting=e.until;note('Waiting',e.message)}
      else{failure=e;held=!!e.held}
      // Finished work can ship without the model, so a person's Ship goes through.
      if(ending||!current()||e.provider&&!fs.existsSync(desk+'/finish.json'))throw e
      if(failure)note('Blocked',e.message)}
    if(delivery)await deliver(delivery,env,mirror)
    if(failure?.provider)throw failure
    if(failure)console.error(new Date(),failure.stack)
    return
  }
}
let idle=0,outage=''
tell('Factory',session>1?'Session '+session+' starts':'Starting. Goal: '+(profile.focus||'none'))
if(session===1)tell('Factory','Preparing a private copy of the project. A large project needs a minute or two before the first test.')
records.sync()
try{
  do{
    const before=calls
    let provider=false,limit
    try{await cycle()}catch(e){if(!ending){
      provider=!!e.provider;limit=e.limit?e.until||Infinity:undefined
      // An outage says nothing about the item, so it does not count as an interruption of it.
      if(provider)change(root,b=>{for(const i of b.items)if(i.status==='active'&&owner(i)===session)i.starts=Math.max(0,(i.starts||0)-1)})
      note('Blocked',e.message);console.error(new Date(),e.stack)}}
    finally{
      remaining=0
      if(!ending)records.sync()
      await browser?.close();browser=null
      if(run&&!ending){
        clearWork()
        // A merge or a later check does not change what was verified for this patch.
        save(run+'/report.json',state.patch?{...state,phase:state.blind?'Built':'Verified',outcome:state.phase}:state)
      }
    }
    if(ending||once||leaving()&&!needed(root,session))break
    fs.rmSync(desk+'/checkpoint.json',{force:true})
    if(state.phase==='Waiting'&&resting){
      trouble=undefined;idle=0
      const until=Date.now()+600000,quiet=Date.now()+120000
      while(!ending&&!leaving()&&!resting()&&Date.now()<until&&!['retry','finish'].some(f=>fs.existsSync(desk+'/'+f+'.json'))){if(Date.now()>quiet)pool?.rest();await wait(1000)}
      fs.rmSync(desk+'/retry.json',{force:true})
      continue
    }
    // Rounds follow each other directly. Only back off when the model service is
    // failing or a round could not do anything, to avoid a busy loop.
    idle=provider||calls===before||['Covered','Skipped'].includes(state.phase)?idle+1:0
    // Budget comes back at a known time or when a person raises it, so ask rarely.
    const pause=limit?Math.round(Math.min(1800,Math.max(60,(limit-Date.now())/1000+30))):provider||calls===before?Math.min(300,5*2**Math.min(idle-1,6)):idle>2?Math.min(300,5*2**Math.min(idle-3,6)):0
    // A long outage is reported once, not on every attempt.
    const failure=provider||pause&&state.phase==='Blocked'?state.detail.replace(/\d+/g,'#'):''
    trouble=state.phase==='Blocked'?{text:state.detail,since:failure===outage&&trouble?.since||Date.now(),tries:failure===outage&&trouble?trouble.tries+1:1}:undefined
    if(!failure||failure!==outage)tell('Result',outcome(state,pause),{end:true,max:600})
    outage=failure
    if(pause){
      const until=Date.now()+pause*1000
      note(state.phase,state.detail,{nextRun:new Date(until).toISOString()})
      // New work or a Ship request ends an idle wait. An outage does not, but a
      // person can ask for the next attempt right away.
      // While the project's own tests fail, only an answer or a new item changes anything.
      const version=()=>fs.statSync(root+'/backlog.json',{throwIfNoEntry:false})?.mtimeMs,seen=version()
      const fresh=()=>held?version()!==seen:claimable(root,load(root),session)||fs.existsSync(desk+'/finish.json')||session>1&&!needed(root,session)
      const again=()=>fs.existsSync(desk+'/retry.json')
      // Ship ends a wait for the model once. If it could not ship, the wait goes on.
      const began=Date.now(),ship=()=>provider&&fs.statSync(desk+'/finish.json',{throwIfNoEntry:false})?.mtimeMs>began
      const quiet=Date.now()+120000
      while(!ending&&!again()&&!ship()&&Date.now()<until&&(provider||!fresh())){if(Date.now()>quiet)pool?.rest();await wait(Math.min(1000,Math.max(1,until-Date.now())))}
      if(again()){fs.rmSync(desk+'/retry.json',{force:true});idle=0}
    }
  }while(!ending)
}finally{cleanup()}
