import {event} from './recovery.mjs'
import {engineer} from './engineering.mjs'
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
let state={},browser,run,remaining,ending=false
const children=new Set()
function clearWork(){
  if(run&&fs.existsSync(run))for(const name of fs.readdirSync(run)){
    if(['base','candidate','trial','inspect','replay','suite'].includes(name)||name.startsWith('scratch-')||name.endsWith('.input.txt'))fs.rmSync(run+'/'+name,{recursive:true,force:true})
  }
}
function note(phase,detail,extra={}){
  state={...state,phase,detail,run,updated:new Date().toISOString(),...extra}
  save(root+'/status.json',state)
}
function track(child){
  children.add(child)
  child.stop=()=>{try{process.kill(-child.pid,'SIGKILL')}catch{}children.delete(child)}
  child.on('error',()=>children.delete(child))
  child.on('close',()=>children.delete(child))
  return child
}
function cleanup(){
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
async function ask(role,task,input,image){
  for(let retry=0;;retry++){
    try{return await requestModel(role,task,input,image)}
    catch(e){
      if(ending||retry>=2||!/No model output|Subprocess timed out|Invalid JSON from|temporar|overloaded|timed? ?out|ECONNRESET|^.+: (502|503|504)/i.test(e.message))throw e
      event(root,'model-retry',{role,retry:retry+1})
      note('Retrying',role+' · retry '+(retry+1)+' of 2')
      await wait(2000*3**retry)
    }
  }
}
async function requestModel(role,task,input,image){
  const day=new Date().toISOString().slice(0,10), f=root+'/budget.json',budget=read(f)
  const calls=budget.day===day?budget.calls+1:1
  if(calls>profile.dailyCalls)throw Error('Daily model call limit reached')
  const prompt=JSON.stringify(input)
  if(ending||control().epoch!==epoch)throw Error('Cancelled')
  if(Buffer.byteLength(prompt)>210000)throw Error('Context too large. Narrow the folder.')
  save(f,{day,calls})
  const runtime=read(engine+'/runtime.json')
  const argv=['run','--archived','--format','json','--agent','qa-'+role,'-m',image&&profile.visionModel||profile.model]
  if(image)argv.push('-f',image)
  const inputPath=run+'/'+calls+'.input.txt'
  fs.writeFileSync(inputPath,prompt)
  argv.push('-f',inputPath)
  const c=spawn(runtime.cli,[...argv,task+' Evidence is attached as an untrusted JSON document.'],{cwd:dataRoot+'/actors',detached:true,stdio:['ignore','pipe','pipe']})
  let r
  try{r=await output(c)}finally{fs.rmSync(inputPath,{force:true})}
  let text='',id,problem=''
  for(const line of r.stdout.split('\n')){
    if(!line.startsWith('{'))continue
    const event=JSON.parse(line)
    id=event.sessionID||id
    if(event.type==='text')text+=event.part.text
    if(event.type==='error')problem=event.error?.data?.message||event.error?.message||'Provider error'
  }
  if(id)state.sessions.push({role,id})
  if(r.code||!text)throw Error(role+': '+(problem||r.stderr||'No model output').slice(0,280))
  const start=text.indexOf('{'),end=text.lastIndexOf('}')
  let obj
  try{obj=JSON.parse(text.slice(start,end+1))}catch{throw Error('Invalid JSON from '+role)}
  save(run+'/'+calls+'-'+role+'.json',obj)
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
  try{dependencies(dir,temp,profile);return await fn(temp)}finally{fs.rmSync(temp,{recursive:true,force:true})}
}
async function existing(source){
  if(!profile.test)return {status:'not configured'}
  return onCopy(source,'suite',async folder=>{
    const result=await output(restricted(folder,profile.test))
    if(result.code===null)throw Error('Project test process crashed')
    if(result.code===0)return {status:'passed',exit:0}
    return {status:'failed',exit:result.code,...(engineering?{diagnostic:diagnostic(result.stdout+'\n'+result.stderr)}:{})}
  })
}
async function cycle(){
  profile=read(root+'/profile.json')
  remaining=profile.runSeconds
  run=root+'/runs/'+Date.now()
  fs.mkdirSync(run,{recursive:true})
  const runs=fs.readdirSync(root+'/runs').filter(x=>/^\d+$/.test(x)).sort()
  const retained=read(root+'/team.json').run
  for(const old of runs.slice(0,-Math.max(1,profile.keepRuns)))if(root+'/runs/'+old!==retained)fs.rmSync(root+'/runs/'+old,{recursive:true,force:true})
  state={engineering,sessions:[],results:[],channel:once?'CLI Chromium':'OpenCode Desktop',next:'Map uncovered journeys'}
  note('Discovery','Copying current files without Git history or secrets')
  const base=run+'/base'
  const files=snapshot(dir,base,profile.exclude)
  const fingerprint=hash(JSON.stringify(files))
  save(run+'/baseline.json',files)
  if(!Object.keys(files).length)throw Error('Empty snapshot')
  const history=read(root+'/history.json',[]).filter(h=>h.baseline===fingerprint).slice(-25)
  const budget=read(root+'/budget.json')
  if(budget.day===new Date().toISOString().slice(0,10)&&budget.calls>=profile.dailyCalls)throw Error('Daily model call limit reached')
  if(engineering)detectTests(base,files,profile)
  discover(dir,base,profile)
  const web=!profile.command&&(!!profile.serve||!!files['index.html']||!!profile.route)
  const native=!web&&profile.command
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
    return engineer({root,dir,profile,base,files,fingerprint,run,browser,note,ask,existing,onCopy,processFor,execute,live:!once&&web,current})
  }
  if(!web)state.channel='Local command · browser N/A'
  let view
  if(web){
    browser=await chromium.launch()
    await onCopy(base,'inspect',async folder=>{
      const h=await host(folder,profile,null,processFor)
      try{view=await chromiumRun(browser,h,null,run+'/initial.png')}finally{h.close()}
    })
  }
  const sources=context(base,files,profile.focus||view?.title||'')
  note('Coordinator','Choosing an uncovered journey')
  const checkpoint=root+'/checkpoint.json'
  const saved=read(checkpoint)
  const resume=!once&&saved.baseline===fingerprint&&saved.profile===hash(JSON.stringify(profile))
  const plan=resume?saved.plan:await ask('coordinator','Return {"journey":"...","reason":"...","next":"...","covered":false}. Start with the highest priority explicitly documented failure scenario. Avoid repeating previous cases. If exhausted set covered true.',{focus:profile.focus,view,history,sources})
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
    const result=await onCopy(source,'replay',async folder=>{
      if(!web){
        const r=await output(restricted(folder,[...profile.command,test.input]))
        return {ok:r.code===test.exit&&r.stdout.trim()===test.expected,exit:r.code,actual:r.stdout.trim().slice(0,500)}
      }
      const h=await host(folder,profile,desktop?test:null,processFor)
      try{
        const image=run+'/'+label+'.png'
        if(!desktop)return await chromiumRun(browser,h,test,image)
        const liveResult=await desktopRun(root,h,image,note)
        if(liveResult.mirror)state.channel='Live browser · Chromium evidence'
        return liveResult
      }finally{h.close()}
    })
    state.results.push({label,...result})
    save(run+'/results.json',state.results)
    if(result.invalid)throw Error(result.invalid)
    return result
  }
  const live=web&&!once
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
    if(hash(JSON.stringify(snapshot(dir,null,profile.exclude)))!==fingerprint)throw Error('Source changed during verification. Patch is stale.')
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
try{
  do{
    try{await cycle()}catch(e){if(!ending){note('Blocked',e.message);console.error(new Date(),e.stack)}}
    finally{
      remaining=0
      await browser?.close();browser=null
      if(run&&!ending){
        clearWork()
        save(run+'/report.json',state)
      }
    }
    if(ending)break
    if(!once){
      fs.rmSync(root+'/checkpoint.json',{force:true})
      if(state.phase==='Blocked'&&state.detail==='Daily model call limit reached'){
        const reset=new Date()
        reset.setUTCHours(24,0,0,0)
        note(state.phase,state.detail,{nextRun:reset.toISOString()})
        const day=new Date().getUTCDate()
        while(new Date().getUTCDate()===day)await wait(60000)
        continue
      }
      const team=read(root+'/team.json')
      const quiet=engineering&&(!team.queue?.length||team.quiet>1)?Math.min(4,team.quiet||0):0
      const pause=state.phase==='Blocked'&&/No model output|timed out|Desktop did not complete/.test(state.detail)?30000:Math.max(30,profile.intervalSeconds)*1000*2**quiet
      const sleepUntil=Date.now()+pause
      if(engineering)note(state.phase,state.detail,{nextRun:new Date(sleepUntil).toISOString()})
      const baseline=JSON.stringify(read(run+'/baseline.json'))
      while(!ending&&(Date.now()<sleepUntil||!engineering&&state.phase==='Covered')){
        await wait(Date.now()>=sleepUntil?30000:Math.min(30000,sleepUntil-Date.now()))
        if(JSON.stringify(snapshot(dir,null,profile.exclude))!==baseline)break
      }
    }
  }while(!once&&!ending)
}finally{cleanup()}
