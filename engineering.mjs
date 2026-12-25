import {planWork,advance} from './planning.mjs'
import {prove} from './proof.mjs'
import fs from 'node:fs'
import {hash,read,save} from './state.mjs'
import {context,editable,applyEdits,patch,snapshot} from './workspace.mjs'
import {targets,guard} from './metrics.mjs'
import {caseKey,combine,laboratory,restore,signature} from './lab.mjs'

const proposal='Return {"cause":"why","edits":[{"file":"relative path","find":"exact unique source substring","replace":"replacement"}]}. Only listed editable files. Only address your assigned lane. The sources are current. Ignore older problems in test titles if already resolved. Keep edits minimal. Never repeat identical find and replace. JSON escape newlines. No edits to tests, configuration or requirements. Return empty edits if unsupported.'
const schema='Each test is {"title":"...","steps":[{"op":"fill","selector":"#input","value":"3"},{"op":"click","selector":"#action"},{"op":"text","selector":"#result","value":"exact result"}]}. Use unique CSS selectors. Use fill to type into an input. Never use text on input elements. Operations fill/select (string value), click/check/uncheck/enter. Assertions text or contains or value (string value), visible/hidden, enabled/disabled, checked/unchecked and fits. Require a positive assertion on the outcome. At most 24 steps. Start each in fresh state.'
const lanes={
  fixer:'Repair the documented, reproduced failure. Check every later assertion too. The run stops at the first discrepancy. Supply the entire fix for this one behavior against the original source even on retry. Preserve the passing control.',
  architect:'Remove duplicate function logic, cycles or excessive branching as indicated by measurements. Preserve exports. For equivalent functions keep one implementation and let the other call it.',
  ux:'Fix measured mobile overflow, small targets under 24px, or missing accessible names. Keep all controls visible. If overflowPixels is positive, fit the main layout into the 390px viewport using responsive CSS. Check the measured element edges and account for margins outside a percentage width. Do not hide overflowing content. Prefer an aria-label on an unlabeled control when appropriate. Avoid incidental typography or color changes.',
  performance:'Reduce measured startup cost. Prefer adding defer to the existing script tag in place. If code touches the DOM inside a load or DOMContentLoaded listener, preserve the listener and minimize only the repeated work inside it. Each edit must also function independently. Do not change unrelated imports, exports or formatting. blockingScripts counts synchronous external scripts in head. replacementWrites counts node replacements up to load. Keep the final content. Address any remaining synchronous head scripts with safe defer when compatible. For benchmark reduce median cost by at least 10%. For scriptBytes save at least 5% and 1024 bytes.'
}
export async function engineer(env){
  const {root,dir,run,profile,base,files,fingerprint,browser,ask,note,existing,live,current}=env
  const {measure,play,verify}=laboratory(env)
  const file=root+'/team.json',last=read(file)
  const config=signature(profile)
  const team=last.baseline===fingerprint&&last.config===config?last:{baseline:fingerprint,config,tests:[],history:[],round:0,files:[]}
  const candidate=run+'/candidate',trial=run+'/trial',actions=[],results=[]
  const round=++team.round
  const info={engineering:true,round,actions,results,carried:team.run,channel:live?'Desktop + Chromium':'Isolated sprint'}
  const ensureCurrent=()=>{
    if(!current())throw Error('Cancelled')
    if(hash(JSON.stringify(snapshot(dir,null,profile.exclude)))!==fingerprint)throw Error('Source changed during work. Starting over on the next cycle.')
  }
  function remember(outcome,extra={}){
    ensureCurrent()
    const finish=advance(root,team,plan,profile.focus,outcome)
    team.history=[...team.history,{round,outcome,actions:actions.map(({role,status,reason})=>({role,status,reason:String(reason).slice(0,200)})),...extra}].slice(-12)
    team.quiet=outcome==='verified'?0:1+(team.quiet||0)
    save(file,team)
    finish()
  }
  note('Baseline',team.run?'Rebuilding the verified candidate':'Starting from a fresh project snapshot',info)
  fs.cpSync(base,candidate,{recursive:true})
  if(team.run){
    restore(team.run,candidate,team.patchHash)
    if(team.testHash!==hash(JSON.stringify(team.tests)))throw Error('Regression bank changed')
  }
  const checkSuite=async src=>{
    const suite=await existing(src)
    if(suite.status==='failed')throw Error('Project tests failed')
    return suite
  }
  const suiteOnly=!browser&&!profile.command
  if(suiteOnly&&!profile.test)throw Error('No executable checks configured')
  const baselineSuite=await existing(candidate)
  const suiteFailed=baselineSuite.status==='failed'
  const repeatSuite=suiteFailed||suiteOnly?await existing(candidate):undefined
  if(repeatSuite&&(baselineSuite.status!==repeatSuite.status||baselineSuite.exit!==repeatSuite.exit))throw Error('Project tests are unstable')
  if(suiteOnly||suiteFailed)results.push({label:'baseline suite × 2',ok:!suiteFailed})
  const start=await measure(candidate,'before')
  const view=browser?await play(candidate,null,'initial'):undefined
  if(team.tests.length){
    note('Regression',team.tests.length+' saved tests on the previous build',{before:start.metrics,suite:baselineSuite})
    await verify(candidate,team.tests,'history')
  }
  const sources=context(candidate,files,[profile.focus,...start.hints,team.history.at(-1)?.next].join(' '))
  const evidence={baselineSuite,suiteOnly,focus:profile.focus,sources,view,assessment:start,history:team.history,covered:team.tests.map(x=>x.title)}
  note('Coordinator','Choosing the next product requirement and technical priorities',{before:start.metrics,suite:baselineSuite})
  const plan=await planWork(root,team,evidence,ask)
  save(run+'/plan.json',plan)
  const task={journey:plan.journey,lane:plan.lane,files:plan.files,reason:plan.reason,focus:profile.focus}
  note('Planning',plan.journey,{task,remainingTasks:plan.queue.length})
  let roles=[...new Set([...(Array.isArray(plan.priority)?plan.priority:[]),'architect','ux','performance'])].filter(r=>['architect','ux','performance'].includes(r)&&targets(r,start.metrics).length)
  if(plan.lane)roles=roles.filter(r=>r===plan.lane)
  if(!suiteFailed&&!roles.length&&(suiteOnly||plan.covered===true&&team.tests.length)){
    remember('covered',{next:plan.next})
    note('Covered','No remaining measured issue or new journey. Monitoring for changes.',{next:plan.next})
    return
  }
  let tests=[],control,visual,first,repeat,frozen
  function lockCases(){
    frozen=JSON.stringify(tests)
    save(run+'/test.json',tests)
  }
  if(suiteOnly){
    lockCases()
    note('Reproduce','Using the unchanged project suite',{next:plan.next})
  }else{
    note('Designer',plan.journey,{next:plan.queue[0]?.journey||plan.next})
    const testRequest='Return {"primary":TEST,"adjacent":TEST}. For measured technical work return an ordinary passing smoke test of documented behavior and a control. The runner independently audits metrics. For a behavioral task test ONLY the current journey with primary. Do not assert incidental headings, spacing or styling. Assert every documented outcome of the action including each changed field. Choose a distinct known passing control for adjacent. Do not test unrelated reported defects. Derive exact expected values from requirements. '+(browser?schema:'Each TEST is {"title":"...","input":"a single CLI argument","expected":"exact trimmed stdout","exit":0}.')
    let feedback
    for(let i=0;i<2;i++){
      try{
        const pair=!i&&(plan.lane||plan.covered===true)&&team.tests.length>=2?{primary:team.tests[0],adjacent:team.tests[1]}:await ask('designer',testRequest,{plan:task,sources,view,feedback,passingControls:team.tests.slice(0,2)})
        tests=combine(team.tests,pair.primary,pair.adjacent,!!browser)
        control=await play(candidate,tests[1],'control')
        if(!control.ok||control.errors){
          const saved=team.tests.find(t=>caseKey(t)!==caseKey(pair.primary))
          if(!saved)throw Error('Choose a known-passing control. '+JSON.stringify(control).slice(0,350))
          tests=combine(team.tests,pair.primary,saved,!!browser)
          control=await play(candidate,tests[1],'saved-control')
          if(!control.ok||control.errors)throw Error('Saved control no longer passes')
          note('Designer','Rechecked a distinct saved control before freezing tests',{savedControl:saved.title})
        }
        lockCases()
        note('Reproduce',tests[0].title,{testCount:tests.length})
        first=await play(candidate,tests[0],'before',live)
        break
      }catch(e){
        if(i||!current()||e.message.includes('Daily model call limit'))throw e
        feedback=e.message
        note('Designer','Regenerating an invalid test before locking assertions')
      }
    }
    if(browser)note('Visual review','Inspecting the baseline image and locked primary case')
    visual=browser?await ask('visual','Review this mobile image. Return {"observed":"...","issues":["..."],"imageReceived":true}. The imageReceived flag means the image was delivered, regardless of UI quality. Set false only if no image was received.',{},run+'/before-mobile.png'):undefined
    if(browser&&(visual?.imageReceived!==true||!visual.observed))throw Error('Visual review unavailable')
    note('Reproduce',tests[0].title,{visual,testCount:tests.length})
    repeat=await play(candidate,tests[0],'reproduce')
    save(run+'/baseline-checks.json',{first,repeat,control})
    results.push({label:'primary',ok:first.ok},{label:'repeat',ok:repeat.ok},{label:'control',ok:control.ok})
    if(!control.ok||control.errors||first.ok!==repeat.ok||first.at!==repeat.at||first.exit!==repeat.exit)throw Error('Unstable reproducer or failing control')
  }
  save(run+'/suite-before.json',{baselineSuite,repeatSuite})
  // One independently reviewed improvement per round. Rotate an unproductive lane.
  const tried=team.history.at(-1)?.actions||[]
  roles.sort((a,b)=>Number(tried.some(x=>x.role===a&&x.status!=='passed'))-Number(tried.some(x=>x.role===b&&x.status!=='passed')))
  roles=suiteFailed||first?.ok===false?['fixer']:roles.slice(0,1)
  let evidenceOfChange
  const accepted=[]
  let measured=start,suite=baselineSuite
  for(const role of roles){
    if(!current())throw Error('Cancelled')
    if(role!=='fixer'&&!targets(role,measured.metrics).length)continue
    note(role[0].toUpperCase()+role.slice(1),lanes[role],{after:measured.metrics})
    const relevant=context(candidate,files,[plan.journey,...measured.hints,profile.focus].join(' '))
    const scope=role==='fixer'&&!suiteFailed?plan.files:[]
    const allowed=Object.keys(relevant.excerpt).filter(f=>editable(f)&&(!scope.length||scope.includes(f)))
    const input={focus:profile.focus,task,assessment:measured,visual:role==='ux'?visual:undefined,history:team.history,sources:relevant,editable:allowed}
    if(role==='fixer')Object.assign(input,{plan:task,primary:tests[0],control:tests[1],failure:first,baselineSuite,repeatSuite})
    let previous,combined
    for(let attempt=0;attempt<2||combined;attempt++){
      const fix=combined||await ask(role,lanes[role]+' Work on this task alone. Every changed region must be necessary to pass the primary test or directly improve a measured target. Separate independent concerns. '+proposal,{...input,previous},role==='ux'?run+'/before-mobile.png':undefined)
      combined=undefined
      if(Array.isArray(fix.edits))fix.edits=fix.edits.filter(e=>e?.find!==e?.replace)
      if(!fix.edits?.length){actions.push({role,status:'skipped',reason:fix.cause});break}
      try{
        if(fix.edits.some(e=>!allowed.includes(e.file)))throw Error('Out of scope. Use only '+allowed.join(', '))
        fs.cpSync(candidate,trial,{recursive:true})
        applyEdits(trial,files,fix.edits)
        note('Checking',role+' · '+fix.cause)
        const removed=[]
        let next,gains
        for(;;){
          next=await measure(trial,'trial-'+role)
          if(next.controls<measured.controls)throw Error('Visible mobile control count decreased')
          gains=guard(measured.metrics,next.metrics,role)
          guard(start.metrics,next.metrics)
          evidenceOfChange=await prove({role,run,parent:candidate,trial,edits:fix.edits,first,suiteFailed,baselineSuite,tests,play,existing,measure,prior:measured.metrics,next:next.metrics,gains,trim:removed.length<10})
          if(!evidenceOfChange.removed)break
          removed.push(evidenceOfChange.removed)
          note('Revising','Removed an unnecessary edit. Rechecking the smaller change.')
        }
        if(role==='performance'&&browser){
          const loaded=await play(trial,null,'startup')
          if(loaded.body!==view.body||loaded.errors>view.errors)throw Error('Startup changed initial page content or introduced an error')
        }
        const checks=await verify(trial,tests,'trial-'+role)
        const passed=await checkSuite(trial)
        fs.rmSync(candidate,{recursive:true});fs.renameSync(trial,candidate)
        accepted.push(...fix.edits)
        actions.push({role,status:'passed',reason:fix.cause,removed,gains,suite:passed,checks:checks.length,before:measured.metrics,after:next.metrics})
        results.push({label:role+(suiteOnly?' · project tests':' · '+checks.length+' cases'),ok:true})
        measured=next;suite=passed
        break
      }catch(e){
        if(attempt===1&&role==='fixer'&&previous?.reason.startsWith('Regression in ')&&e.message.startsWith('Regression in ')){
          const edits=[...previous.rejected,...fix.edits]
          if(edits.length<=10&&new Set(edits.map(x=>JSON.stringify([x.file,x.find]))).size===edits.length){
            combined={edits,cause:'Retested complementary edits for '+tests[0].title}
            note('Revising','Testing complementary corrections together on a fresh copy')
          }
        }
        previous={rejected:fix.edits,reason:e.message}
        actions.push({role,status:'rejected',reason:e.message})
        if(!attempt)note('Revising',role+' · '+e.message)
      }finally{fs.rmSync(trial,{force:true,recursive:true})}
    }
    if(role==='fixer'&&!accepted.length){
      remember('failed',{journey:plan.journey,next:plan.next})
      throw Error('Could not verify a repair. '+actions.at(-1).reason)
    }
  }
  const completed={journey:plan.journey,next:plan.queue[0]?.journey||plan.next}
  if(!accepted.length){
    if(first?.errors||repeat?.errors)throw Error('Page errors during replay')
    if(!plan.covered&&!plan.lane&&team.tests.length<24){
      await verify(candidate,tests,'retain')
      if(JSON.stringify(read(run+'/test.json'))!==frozen)throw Error('Regression cases changed')
      team.tests=tests;team.testHash=hash(frozen)
    }
    const duplicate=team.history.some(h=>h.journey===plan.journey)
    remember('passed',completed)
    note(plan.covered||duplicate?'Covered':'Passed','No change earned promotion this round',{actions,after:measured.metrics,suite})
    return
  }
  const changed=[...new Set([...team.files,...accepted.map(e=>e.file)])].filter(f=>hash(fs.readFileSync(candidate+'/'+f))!==files[f])
  const diff=patch(run,changed.map(file=>({file})))
  // Verify the exact patch a reviewer receives, rebuilt independently of trial edits.
  fs.cpSync(base,trial,{recursive:true})
  restore(run,trial,hash(diff),'proposal.diff')
  for(const name of changed)if(hash(fs.readFileSync(trial+'/'+name))!==hash(fs.readFileSync(candidate+'/'+name)))throw Error('Patch did not reconstruct '+name)
  fs.rmSync(candidate,{recursive:true});fs.renameSync(trial,candidate)
  note('Validation','Rerunning the complete regression bank on the combined patch',{after:measured.metrics,suite})
  const finalChecks=await verify(candidate,tests,'after-1',live)
  await verify(candidate,tests,'after-2')
  const finalMetrics=await measure(candidate,'after')
  if(team.initial)guard(team.initial,finalMetrics.metrics)
  guard(start.metrics,finalMetrics.metrics)
  guard(measured.metrics,finalMetrics.metrics)
  for(const a of actions.filter(x=>x.status==='passed'))guard(start.metrics,finalMetrics.metrics,a.role)
  suite=await checkSuite(candidate)
  results.push({label:suiteOnly?'final project suite':'final replay · '+tests.length+' cases',ok:true})
  note('Verifier','Independent review of the patch, measurements and locked tests')
  const review=await ask('verifier','Return {"accept":true,"reason":"...","next":"..."}. Evaluate this round using the per-region omissions in proof, the priority and the cumulative diff. Earlier promoted changes are already verified and out of scope. Reject a functional change that fixes any independent workflow without its own failing case. Passing controls must stay intact. For technical work a single measurable gain is sufficient. Require meaningful tests, preserved behavior, no metric gaming, no defects introduced. A functional fix needs a reproduced failure and two passes. For a library with suiteOnly, the unchanged project suite supplies these checks. Architecture, UX and performance changes instead require measured gains and passing regression cases. A missing optional project test command is allowed. Reject unrelated changes. In next recommend one testable engineering task only. No release, merge, or deployment advice.',{requirements:sources.excerpt['README.md'],plan:task,proof:evidenceOfChange.proof,tests,first,repeat,control,suiteOnly,repeatSuite,actions,earlier:team.history,baselineSuite,suite,finalChecks,finalMetrics,diff},browser?run+'/after-mobile.png':undefined)
  if(review.accept!==true){
    remember('rejected',{...completed,reason:review.reason,next:review.next})
    throw Error('Independent review rejected the change. '+review.reason)
  }
  if(JSON.stringify(read(run+'/test.json'))!==frozen)throw Error('Regression cases changed')
  const parentHash=team.patchHash
  if(team.run)fs.copyFileSync(team.run+'/verified.patch',run+'/parent.patch')
  const details={files:changed,config,suiteOnly,suiteFailed,patchHash:hash(diff),testHash:hash(frozen),run,parentHash,proofHash:evidenceOfChange.proofHash}
  ensureCurrent()
  const patchPath=run+'/verified.patch'
  fs.renameSync(run+'/proposal.diff',patchPath)
  Object.assign(team,details,{tests,initial:team.initial||start.metrics})
  const pending=['ux','architect','performance'].flatMap(role=>targets(role,finalMetrics.metrics).filter(k=>!['benchmark','scriptBytes'].includes(k)))
  const suggestion=[review.next,plan.next].find(x=>typeof x==='string'&&x.trim()&&!/\b(?:merge|release|deploy\w*|push|production)\b/i.test(x))
  const next=plan.queue[0]?.journey||(pending.length?'Recheck remaining measurements · '+pending.join(', '):suggestion||'Exercise an uncovered requirement')
  remember('verified',{...completed,next})
  note('Verified',review.reason,{...details,initial:team.initial,after:finalMetrics.metrics,suite,next,patch:patchPath,cause:actions.filter(a=>a.status==='passed').map(a=>a.role+' · '+a.reason).join('\n')})
}
