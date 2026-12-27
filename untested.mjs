import fs from 'node:fs'
import {hash,read,save} from './state.mjs'
import {applyEdits,clone,editable,patch} from './workspace.mjs'
import {guard} from './metrics.mjs'
import {restore} from './lab.mjs'
import {guided} from './planning.mjs'

// Work on a project that cannot run here. The builder and the verifier read the
// code, the project's own tests run if there are any, and a person approves.
const building='Build this backlog item completely, so that every acceptance criterion holds for a real user. The program cannot run here, so nothing will be executed before a person looks at your work. Read the surrounding code with care, use only functions, components and packages that you can see exist, and check every import, name and argument twice. Follow the conventions, styling and wording of the project. Handle loading, empty and error states where they apply. Build only what the criteria ask for. For a bug, repair the cause that the source proves. Return {"summary":"imperative commit title under 65 characters","cause":"what changed and how it works, for the commit message, nothing about testing","edits":[{"file":"relative path","find":"exact unique source substring","replace":"replacement"}],"create":[{"file":"new/relative/path.js","content":"complete file"}]}. Edit only listed editable files. Create new source files where the project would put them. No tests, configuration, migrations, credentials or sign-in code. JSON escape newlines. If you need to see other files, return {"need":["relative/path"]} with up to 6 listed paths instead. If it cannot be built within these rules, or the source shows no defect, return no edits and explain in cause.'
const approving='Return {"accept":true,"reason":"...","missing":["..."]}. Review a change that nobody could run. You are the only check before a person approves it, so trace the code by hand. Follow each acceptance criterion from the input to the visible result. Check that every import, function, property and path exists, that types and arguments fit, that errors are handled, and that nothing unrelated changed. Reject placeholders, fake data, security problems, guesses about code you cannot see and unfinished parts. The builder gets your reason and can only change product code, so missing lists code changes only. List everything that must change at once. Never claim that something was tested.'
const most=7
export async function buildUntested({env,plan,task,start,candidate,trial,files,wanted,readSources,checkSuite,measure,remember,ensureCurrent,actions,results,team,config,suite}){
  const {root,run,profile,ask,note,tell,current,base}=env,why=profile.untested
  let seen=[...wanted],sources,allowed,previous,requests=0,reviews=0,done
  const draft=root+'/drafts/'+plan.id+'.json',old=read(draft,null)
  const gather=()=>{sources=readSources(candidate,[plan.journey,profile.focus].join(' '),seen);allowed=Object.keys(sources.excerpt).filter(editable)}
  if(old?.edits?.length){
    previous={rejected:old.edits,reason:'From an earlier attempt. Continue from these edits. '+old.reason}
    seen=[...new Set([...seen,...old.edits.map(x=>x.file).filter(f=>Object.hasOwn(files,f))])]
  }
  gather()
  let request
  for(let attempt=0;attempt<3+reviews&&!done;attempt++){
    if(!current())throw Error('Cancelled')
    note('Builder',building)
    const fix=await ask('builder',building+guided(plan),{plan:task,sources,editable:allowed,history:team.history,previous,request})
    const edits=[...(Array.isArray(fix.edits)?fix.edits:[]).filter(e=>e?.find!==e?.replace),...(Array.isArray(fix.create)?fix.create:[]).slice(0,16).map(x=>({file:x?.file,create:x?.content}))]
    if(!edits.length&&Array.isArray(fix.need)&&requests<most){
      requests++;attempt--
      seen=[...new Set([...seen,...fix.need.filter(f=>typeof f==='string'&&Object.hasOwn(files,f))])].slice(-24)
      gather()
      const missing=fix.need.filter(f=>!Object.hasOwn(sources.excerpt,f))
      request=(missing.length?'Not available: '+missing.join(', ')+'. ':'')+(requests<most?(most-requests)+' more file requests possible.':'No more file requests. Return edits now.')
      note('Builder','Reading '+fix.need.slice(0,6).join(', '))
      continue
    }
    if(!edits.length){actions.push({role:'builder',status:'skipped',reason:fix.cause||'No change proposed'});break}
    try{
      if(edits.some(e=>e.create===undefined&&!allowed.includes(e.file)))throw Error('Out of scope. Use only '+allowed.join(', '))
      await clone(candidate,trial)
      applyEdits(trial,files,edits)
      note('Checking','builder · '+fix.cause)
      const next=await measure(trial,'trial')
      guard(start.metrics,next.metrics,'feature')
      const passed=await checkSuite(trial)
      note('Verifier','Reading the change against its acceptance criteria')
      const review=await ask('verifier',approving+guided({answers:plan.answers,unseen:plan.unseen}),{plan:task,change:edits,summary:fix.summary,explanation:fix.cause,sources,projectTests:passed.status,cannotRunBecause:why})
      if(review.accept!==true){
        reviews=Math.min(3,reviews+1)
        throw Error('Sent back by the Verifier. '+String(review.reason)+(review.missing?.length?' Missing: '+review.missing.join('; '):''))
      }
      fs.rmSync(draft,{force:true})
      fs.rmSync(candidate,{recursive:true});fs.renameSync(trial,candidate)
      const title=typeof fix.summary==='string'&&fix.summary.trim()?fix.summary.replace(/\s+/g,' ').trim().slice(0,72):plan.title
      actions.push({role:'builder',status:'passed',summary:title,reason:fix.cause,suite:passed})
      done={edits,title,cause:String(fix.cause||''),suite:passed,after:next.metrics,reason:String(review.reason||'')}
    }catch(e){
      if(e.provider||!current())throw e
      for(const x of edits)if(Object.hasOwn(files,x.file)&&!seen.includes(x.file))seen.push(x.file)
      const sentBack=e.message.startsWith('Sent back')
      if(sentBack||!read(draft,null)?.reviewed)save(draft,{edits,reason:e.message.slice(0,3000),reviewed:sentBack})
      previous={rejected:edits,reason:e.message}
      actions.push({role:'builder',status:'rejected',at:Date.now(),reason:e.message})
      note('Revising',e.message)
    }finally{fs.rmSync(trial,{force:true,recursive:true})}
  }
  if(!done){
    remember('failed',{journey:plan.title,next:plan.next,reason:actions.at(-1)?.reason})
    throw Error('Could not build it. '+actions.at(-1)?.reason)
  }
  // The delivered patch is rebuilt on a fresh copy, independently of the trial.
  const changed=[...new Set([...team.files,...done.edits.map(e=>e.file)])].filter(f=>hash(fs.readFileSync(candidate+'/'+f))!==files[f])
  const diff=patch(run,changed.map(file=>({file})))
  await clone(base,trial)
  restore(run,trial,hash(diff),'proposal.diff')
  for(const f of changed)if(hash(fs.readFileSync(trial+'/'+f))!==hash(fs.readFileSync(candidate+'/'+f)))throw Error('Patch did not reconstruct '+f)
  fs.rmSync(trial,{recursive:true,force:true})
  ensureCurrent()
  const file=run+'/verified.patch',passed=done.suite.status==='passed',next=plan.queue[0]?.title||plan.next
  fs.renameSync(run+'/proposal.diff',file);fs.copyFileSync(file,run+'/change.patch');save(run+'/test.json',team.tests)
  results.push({label:passed?'project tests':'read only, not run',ok:passed||undefined})
  Object.assign(team,{files:changed,patchHash:hash(diff),testHash:hash(JSON.stringify(team.tests)),run})
  remember('untested',{journey:plan.title,next,summary:done.title,files:changed,untested:why})
  tell('Factory','Not tested. '+why+'. It waits for your approval')
  note('Built',done.reason,{files:changed,config,untested:why,blind:true,suiteOnly:true,patchHash:hash(diff),patch:file,suite:done.suite,after:done.after,next,cause:done.cause,
    message:done.title+'\n\n'+done.cause+'\n\nNot tested. '+why+'.'+(passed?' The project tests pass.':'')+' Reviewed in the code only.\n'})
}
