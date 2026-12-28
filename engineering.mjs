import {planWork,advance,guided} from './planning.mjs'
import {add,attempts,load,record,update} from './backlog.mjs'
import {prove} from './proof.mjs'
import {buildUntested} from './untested.mjs'
import fs from 'node:fs'
import {hash,read,save,spread,together} from './state.mjs'
import {clone,context,editable,applyEdits,outline,patch,snapshot} from './workspace.mjs'
import {local} from './web.mjs'
import {targets,guard} from './metrics.mjs'
import {caseKey,combine,laboratory,restore,signature} from './lab.mjs'

const proposal='Return {"summary":"imperative commit title under 65 characters that names the user-visible change","cause":"why, for the commit message. State only what changed and why, nothing about testing","edits":[{"file":"relative path","find":"exact unique source substring","replace":"replacement"}]}. Only listed editable files. Only address your assigned lane. The sources are current. Ignore older problems in test titles if already resolved. Keep edits minimal. Never repeat identical find and replace. JSON escape newlines. No edits to tests, configuration or requirements. Return empty edits if unsupported. If the cause is in a file you cannot see, return {"need":["relative/path"]} with up to 6 listed paths instead.'
const schema='Each test is {"title":"...","steps":[{"op":"fill","selector":"#input","value":"3"},{"op":"click","selector":"#action"},{"op":"text","selector":"#result","value":"exact result"}]}. Use unique CSS selectors that stay unique when controls are added, because other items add some at the same time. Go by id, name or label, never by element type, position or number alone. Use fill to type into an input. Never use text on input elements. Operations fill/select (string value), click/check/uncheck/enter. enter presses Enter on the element. Assertions text or contains or value (string value), visible/hidden, enabled/disabled, checked/unchecked and fits. Require a positive assertion on the outcome. At most 40 steps, and never drop a criterion to save steps. Start each in fresh state. Two more operations take only a value, goto with a local path and url to assert part of the current address. The operation back takes nothing and uses the browser Back button. The operation reload takes nothing and loads the current page again. When an address contains an id you cannot know, use remember with a short name such as "request" as value while the page is open. Later goto or url with the value "{request}" uses that address. Prefer this over several back steps. When a text or an input value is worded by the program and you cannot derive it, for example generated content, a date or a number, never guess it. Use remember with the selector of that element and a short name such as "spec" while it shows, then later text, contains, value or fill with exactly "{spec}" as value, for example to assert that it is the same after a reload. Always also assert something you do know, because comparing alone does not show that the text is right. Waiting is built in. Assert the text a person sees, not a control that only shows on hover. An optional "viewport":"phone" on the test runs it at 390x844 pixels. An optional "route":"/path" on the test sets its start page. When a control has no stable attribute, append :text("visible text or accessible label") to a CSS selector, e.g. button:text("Save"). It needs the whole name of the control. If the criteria do not fix every word of the name, use :has-text("part of it") instead, e.g. label:has-text("Gift"). Either can stand only once, at the end of the selector. Write {unique} inside values to create distinct records, and repeat {unique} where that text is expected.'
const recalling=' A value such as {spec} is the text or address that the remember step of that name stored earlier in the same run. In the result, remembered shows that text.'
const lanes={
  builder:'Repair the documented, reproduced failure. Check every later assertion too. The run stops at the first discrepancy. Supply the entire fix for this one behavior against the original source even on retry. Preserve the passing control.',
  architect:'Remove duplicate function logic, cycles or excessive branching as indicated by measurements. Preserve exports. For equivalent functions keep one implementation and let the other call it.',
  ux:'Fix measured mobile overflow, small targets under 24px, or missing accessible names. Keep all controls visible. If overflowPixels is positive, fit the main layout into the 390px viewport using responsive CSS. Check the measured element edges and account for margins outside a percentage width. Do not hide overflowing content. Prefer an aria-label on an unlabeled control when appropriate. Avoid incidental typography or color changes.',
  performance:'Reduce measured startup cost. Prefer adding defer to the existing script tag in place. If code touches the DOM inside a load or DOMContentLoaded listener, preserve the listener and minimize only the repeated work inside it. Each edit must also function independently. Do not change unrelated imports, exports or formatting. blockingScripts counts synchronous external scripts in head. replacementWrites counts node replacements up to load. Keep the final content. Address any remaining synchronous head scripts with safe defer when compatible. For benchmark reduce median cost by at least 10%. For scriptBytes save at least 5% and 1024 bytes.'
}
const building='Build this backlog item completely, so that every acceptance criterion holds for a real user. The acceptance test in primary was written first and fails because the item does not exist yet. Make it pass without weakening it. Follow the conventions, components, styling and wording of the surrounding code. Handle loading, empty and error states where they apply, keyboard use, and phone width. Build only what the criteria ask for. Return {"summary":"imperative commit title under 65 characters","cause":"what now exists and how it works, for the commit message, nothing about testing","edits":[{"file":"relative path","find":"exact unique source substring","replace":"replacement"}],"create":[{"file":"new/relative/path.tsx","content":"complete file"}]}. Edit only listed editable files. Create new files where the project would put them. No tests, configuration, migrations, credentials or sign-in code. JSON escape newlines. If you need to see other files, return {"need":["relative/path"]} with up to 6 listed paths instead. If it cannot be built within these rules, return no edits and explain in cause.'
const approving='Return {"accept":true,"reason":"...","missing":["..."]}. Review a new feature. Accept only if every acceptance criterion holds in the code and in the screenshots, not only in the test, if it follows the conventions of the project, handles errors and phone width sensibly, and changes nothing unrelated. Reject placeholders, fake data, code written only to satisfy the test, security problems and unfinished parts. Name what is missing precisely, because the builder gets your reason. The factory runs the tests and takes the screenshots, listed in evidence in the order of the images. The builder can only change product code, so missing may list code changes only, never tests or screenshots. Where evidence does not show something, judge the code. List everything that must change at once.'
const scoping='Return {"directories":["path"],"routes":["/path"],"lanes":["ux"],"reason":"..."}. This is a large project. From the outline choose the directories that implement the user focus, including shared logic it depends on, up to 14 and as specific as possible. Routes are the start pages a user would visit for this focus, up to 12, without dynamic segments. Lanes are the technical audits that serve the focus. Choose from ux, architect and performance. Include architect only if the focus asks for code structure or maintainability.'
export async function engineer(env){
  const state={}
  try{return await engineeringRound(env,state)}
  catch(e){
    // Every failed round leaves a record, so the next one does something different.
    if(!e.provider&&state.remember&&!state.recorded&&env.current()&&!/^(Cancelled|Source changed)/.test(e.message)){
      try{state.remember('blocked',{journey:state.plan.title||state.plan.journey,reason:e.message.slice(0,700)})}catch{}
    }
    throw e
  }finally{await state.explorer?.close().catch(()=>{});await state.looking?.catch(()=>{})}
}
async function engineeringRound(env,state){
  const {root,desk=root,dir,run,profile,base,files,fingerprint,browser,ask,note,tell=()=>{},existing,live,current,carry=false,pool}=env
  let area={directories:profile.scope||[]},route
  const lab=laboratory({...env,scope:()=>area.directories,building:()=>env.isBuilding?.()===true}),{verify}=lab
  const measure=(src,label)=>lab.measure(src,label,route)
  const play=(src,test,label,live,slot)=>lab.play(src,test,label,live,route,slot)
  // Requested files must fit in full, or an agent keeps asking for them.
  const sizes=(src,wanted=[])=>wanted.reduce((n,f)=>n+Math.min(120000,fs.statSync(src+'/'+f,{throwIfNoEntry:false})?.size||0),0)
  const readSources=(src,focus,wanted)=>context(src,files,focus,{scope:area.directories,files:wanted,limit:large?Math.min(400000,Math.max(110000,sizes(src,wanted)+50000)):37000})
  let visual
  const file=desk+'/team.json',last=read(file)
  const config=signature(profile)
  const team=last.config===config&&(last.baseline===fingerprint||carry)?last:{baseline:fingerprint,config,tests:[],history:[],round:0,files:[],...(carry?{round:last.round||0}:{})}
  if(team.baseline!==fingerprint)Object.assign(team,{baseline:fingerprint,run:undefined,patchHash:undefined,initial:undefined,files:[]})
  // Saved tests that other sessions added or retired since the last round.
  if(!team.run)env.share?.(team,config)
  if(team.passed?.print===fingerprint)Object.assign(team,{checked:fingerprint,suite:team.passed.suite})
  const known=carry&&team.checked===fingerprint
  const shape=outline(files),large=shape.source>80
  const candidate=run+'/candidate',trial=run+'/trial',actions=[],results=[]
  const round=++team.round
  const info={engineering:true,round,actions,results,carried:team.run,channel:live?'Desktop + Chromium':'Isolated sprint'}
  const ensureCurrent=()=>{
    if(!current())throw Error('Cancelled')
    if(hash(JSON.stringify(snapshot(dir,null,profile.exclude,profile.complete===true)))!==fingerprint)throw Error('Source changed during work. Starting over on the next cycle.')
  }
  function remember(outcome,extra={}){
    ensureCurrent()
    state.recorded=true
    if(plan.id&&['failed','rejected','blocked'].includes(outcome))record(root,plan.id,{failure:{at:new Date().toISOString(),outcome,reason:String(extra.reason||outcome).slice(0,1500),test:tests[0]?.title,criteria:plan.criteria,changes:actions.slice(-6).map(({role,status,reason})=>({role,status,reason:String(reason).slice(0,600)}))}})
    const finish=advance(root,team,plan,profile.focus,outcome,extra.reason,{run,summary:extra.summary,untested:extra.untested,files:extra.files||plan.files,result:first?{ok:first.ok,at:first.at}:undefined,test:tests[0]?.title})
    team.explored=[...(team.explored||[]),(plan.title||plan.journey).slice(0,240)].slice(-150)
    team.history=[...team.history,{round,outcome,actions:actions.map(({role,status,reason})=>({role,status,reason:String(reason).slice(0,200)})),...extra}].slice(-12)
    team.quiet=['verified','untested'].includes(outcome)?0:1+(team.quiet||0)
    if(visual?.issues?.length)team.visualIssues=visual.issues.filter(x=>typeof x==='string').slice(0,8)
    save(file,team)
    if(seenFile&&!['failed','rejected','blocked'].includes(outcome))fs.rmSync(seenFile,{force:true})
    finish()
  }
  note('Baseline',team.run?'Rebuilding the verified candidate':'Starting from a fresh project snapshot',info)
  await clone(base,candidate)
  if(team.run){
    restore(team.run,candidate,team.patchHash)
    if(team.testHash!==hash(JSON.stringify(team.tests)))throw Error('Regression bank changed')
  }
  const checkSuite=async src=>{
    const suite=await existing(src)
    if(suite.status==='failed')throw Error('Project tests failed')
    return suite
  }
  // Saved tests and project tests use separate copies, so they can run together.
  const checkAll=async(src,label,live,stale)=>{
    let [checks,suite]=await together(()=>verify(src,tests,label,live,stale),()=>existing(src))
    // A failure beside the browser tests counts only if it repeats alone.
    if(suite.status==='failed')suite=browser&&tests.length?await checkSuite(src):(()=>{throw Error('Project tests failed')})()
    return {checks,suite}
  }
  // The page on both screen sizes. A benchmark needs the machine for itself.
  const survey=()=>spread([()=>measure(candidate,'before'),()=>browser?play(candidate,null,'initial'):undefined],profile.benchmark?1:2,job=>job())
  const suiteOnly=!browser&&!profile.command
  if(suiteOnly&&!profile.test&&profile.untested===undefined)throw Error('No executable checks configured')
  const baselineSuite=known&&team.suite?team.suite:await existing(candidate)
  const suiteFailed=baselineSuite.status==='failed'
  const repeatSuite=suiteFailed||suiteOnly?await existing(candidate):undefined
  if(repeatSuite&&(baselineSuite.status!==repeatSuite.status||baselineSuite.exit!==repeatSuite.exit))throw Error('Project tests are unstable')
  // Nothing can show the program at work, so a person approves every change.
  const blind=suiteOnly&&!suiteFailed&&profile.untested!==undefined
  if(profile.test&&(suiteOnly||suiteFailed))results.push({label:'baseline suite × 2',ok:!suiteFailed})
  if(large&&!profile.scope){
    if(team.scope?.focus!==profile.focus){
      note('Planner','Finding the parts of the project behind your focus')
      const x=await ask('planner',scoping,{outline:shape,readme:context(base,files,'',{limit:12000,scope:['README.md']}).excerpt})
      const known=(Array.isArray(x.directories)?x.directories:[]).filter(d=>typeof d==='string').map(d=>d.replace(/\/$/,'')).filter(d=>d&&Object.keys(files).some(f=>f.startsWith(d+'/')))
      if(!known.length)throw Error('No source directory matches the focus')
      team.scope={focus:profile.focus,directories:known.slice(0,14),routes:(Array.isArray(x.routes)?x.routes:[]).filter(local).slice(0,12),lanes:Array.isArray(x.lanes)?x.lanes:[]}
      save(file,{...team,round:round-1})
    }
    area=team.scope
  }
  let [start,view]=await survey()
  if(team.tests.length&&!known){
    note('Regression',team.tests.length+' saved tests on the previous build',{before:start.metrics,suite:baselineSuite})
    if(!carry)await verify(candidate,team.tests,'history')
    else{
      const {kept,failed,times}=await recheck(lab,candidate,team.tests,'history')
      tell('Tester',timing(times,kept.length))
      retire(team,kept,failed)
    }
  }
  if(carry&&!known&&!suiteFailed){team.checked=fingerprint;team.suite=baselineSuite;save(file,{...team,round:round-1})}
  let sources=readSources(candidate,[profile.focus,...(large?[]:start.hints),team.history.at(-1)?.next].join(' '))
  const evidence={baselineSuite,suiteOnly,focus:profile.focus,sources,view,assessment:start,history:team.history,covered:team.tests.map(x=>x.title),explored:team.explored,visualIssues:team.visualIssues,routes:area.routes,lanes:blind?[]:area.lanes,...(blind?{untested:profile.untested}:{})}
  note(load(root).items.some(i=>['queued','active'].includes(i.status))?'Planning':'Scout','Looking for the next items',{before:start.metrics,suite:baselineSuite})
  // Behavior that stopped working after project changes is looked at first.
  for(const x of (team.recheck||[]).splice(0).reverse())add(root,{...x,kind:'check',source:'scout',criteria:[x.detail]},true)
  const plan=await planWork(root,team,evidence,ask,tell,{session:env.session,current,behind:env.behind})
  save(run+'/plan.json',plan)
  Object.assign(state,{plan,remember})
  env.onItem?.(plan)
  // An improvement is not there yet either. Its own criteria say what it must do.
  const feature=plan.kind==='feature',better=plan.kind==='improvement'&&!plan.lane
  const seenFile=plan.id?root+'/seen/'+plan.id+'.json':undefined
  // Asked for behavior needs new code, whichever of the two it is.
  const rule=role=>feature||better&&role==='builder'?'feature':role
  let tests=[],control,first,repeat,frozen,built=false
  env.isBuilding=()=>(feature||better)&&!built
  const task={title:plan.title,kind:plan.kind,criteria:plan.criteria,journey:plan.journey,lane:plan.lane,files:plan.files,instructions:plan.instructions,answers:plan.answers,unseen:plan.unseen,focus:profile.focus}
  note('Planning',plan.journey,{task,remainingTasks:plan.queue.length})
  if(browser&&plan.route&&plan.route!==(profile.route||'/')){
    route=plan.route
    try{
      ;[start,view]=await survey()
    }catch(e){
      // The journey may expect an error page there. Measure the start page instead.
      if(!/preview failed|Preview did not load/i.test(e.message))throw e
      route=undefined
    }
  }
  if(large)sources=readSources(candidate,[plan.journey,profile.focus].join(' '),plan.files)
  let roles=[...new Set([...(Array.isArray(plan.priority)?plan.priority:[]),'architect','ux','performance'])].filter(r=>['architect','ux','performance'].includes(r)&&targets(r,start.metrics).length)
  if(plan.lane)roles=roles.filter(r=>r===plan.lane)
  else if(large||feature)roles=[]
  if(!plan.lane)roles=[]
  if(plan.covered||suiteOnly&&!suiteFailed&&!blind){
    remember('covered',{next:plan.next})
    note('Covered','No open work within the goal. Watching for changes.',{next:plan.next})
    return
  }
  if(blind)return buildUntested({env,plan,task,start,candidate,trial,files,wanted:plan.files,readSources,checkSuite,measure,remember,ensureCurrent,actions,results,team,config,suite:baselineSuite})
  function lockCases(){
    frozen=JSON.stringify(tests)
    save(run+'/test.json',tests)
  }
  // A failing project suite is its own reproduction.
  if(suiteOnly||suiteFailed){
    tests=team.tests.map(t=>({...t}))
    lockCases()
    note('Reproduce','Using the unchanged project suite',{next:plan.next})
  }else{
    note('Designer',plan.title||plan.journey,{next:plan.queue[0]?.title||plan.next})
    const testRequest=(feature?'This item is a feature that does not exist yet. Primary is its acceptance test. It must cover the criteria through visible labels and results, fail today only because the feature is missing, and pass once it is built. Address new controls by their visible text or accessible label as named in the criteria, never by invented ids or classes. ':better?'This item improves something that exists. Its criteria are the requirement, also where the documentation is silent. Primary must check them, reach that place through controls that exist today, and fail today only because the improvement is missing. Address new controls by their visible text or accessible label as named in the criteria. ':'')+'Return {"primary":TEST,"adjacent":TEST}. For measured technical work return an ordinary passing smoke test of documented behavior and a control. The runner independently audits metrics. For a behavioral task test ONLY the current journey with primary. Do not assert incidental headings, spacing or styling. Assert every documented outcome of the action including each changed field. Choose a distinct known passing control for adjacent. Do not test unrelated reported defects. Derive exact expected values from requirements. The title states the journey and expected outcome. '+(browser?schema:'Each TEST is {"title":"...","input":"a single CLI argument","expected":"exact trimmed stdout","exit":0}.')
    const lessons=' rejectedTests lists every earlier test for this item with the reason it was rejected, also from earlier attempts. Read all of them and avoid every one of these mistakes, not only the last.'
    const explore=' If you cannot see the controls or states this journey needs, first return {"explore":[{"route":"/path","steps":[...]}]} with the same step operations. You then receive each resulting page with an id, and it stays open. To go on from where it stands, ask for {"from":"page1","steps":[only the further steps]}. That is much faster than starting over and keeps everything created there. Without from, a page starts in a fresh session. In observations, done lists the actions that led to a page so far, and steps the ones you asked for last. Ask for up to 4 pages or states at once, because every further request takes time. Explore until you know the exact selectors, then return the tests. A test never starts from an open page, so it needs all steps from the beginning.'
    const before=' seenEarlier shows pages from an earlier attempt at this item and the actions that led there. They are closed now and can have changed since, but they usually answer what you would look up first.'
    const tries=large?4:2,most=large?9:5,observations=[],seenEarlier=seenFile?read(seenFile,[]):[]
    const explorer=state.explorer=browser?lab.explorer(candidate,{route}):undefined
    const rejectedTests=()=>plan.id?attempts(root,plan.id).rejected:[]
    let feedback,looks=0,turns=0
    for(let i=0;i<tries;){
      let proposed
      try{
        const reuse=!i&&(plan.lane||plan.covered===true)&&team.tests.length>=2
        const pair=reuse?{primary:team.tests[0],adjacent:team.tests[1]}:await ask('designer',testRequest+(rejectedTests().length?lessons:'')+guided(plan)+(browser&&seenEarlier.length?before:'')+(browser&&looks<most?explore:''),{plan:task,startPage:route||profile.route||'/',warmServer:pool?'Records from earlier tests persist. Create your own with {unique}. Never assume empty lists or exact totals.':undefined,sources,view,observations,...(seenEarlier.length?{seenEarlier}:{}),feedback,rejectedTests:rejectedTests(),passingControls:team.tests.slice(0,2)})
        if(browser&&pair.explore&&looks<most){
          looks++
          const wanted=[pair.explore].flat().filter(x=>x&&typeof x==='object').slice(0,4)
          if(!wanted.length)wanted.push({})
          note('Designer','Looking at the page before writing the test · '+looks)
          observations.push(...await explorer.look(wanted,'explore-'+looks))
          observations.splice(0,observations.length-Math.max(3,wanted.length))
          // Kept for the next attempt, also if this one is interrupted.
          const useful=observations.filter(o=>o.page).slice(-2).map(({route,viewport,done,page})=>({route,viewport,done,page}))
          if(seenFile&&useful.length)save(seenFile,useful)
          continue
        }
        i++
        if(!reuse)proposed=pair.primary
        for(const t of [pair.primary,pair.adjacent])if(browser&&route&&t&&t.route===undefined)t.route=route
        tests=trimBank(combine(team.tests,pair.primary,pair.adjacent,!!browser),pool?16:24)
        control=await play(candidate,tests[1],'control')
        if(!control.ok||control.errors){
          const saved=team.tests.find(t=>caseKey(t)!==caseKey(pair.primary))
          if(!saved)throw Object.assign(Error('Choose a known-passing control. '+JSON.stringify({...control,page:undefined}).slice(0,350)),{page:control.page})
          tests=trimBank(combine(team.tests,pair.primary,saved,!!browser),pool?16:24)
          control=await play(candidate,tests[1],'saved-control')
          if(!control.ok||control.errors)throw Error('Saved control no longer passes')
          note('Designer','Rechecked a distinct saved control before freezing tests',{savedControl:saved.title})
        }
        note('Reproduce',tests[0].title,{testCount:tests.length})
        first=await play(candidate,tests[0],'before',live)
        tell('Tester',first.ok?'Works as expected':'Fails'+(first.at!=null?' at step '+(first.at+1)+(tests[0].steps?.[first.at]?' ('+tests[0].steps[first.at].op+' '+tests[0].steps[first.at].selector+')':''):''))
        if(first.ok===false&&browser&&!reuse){
          note('Triage',feature||better?'Checking that the acceptance test matches the criteria':'Deciding whether the failure is a product defect or a wrong test')
          // The second run of the test does not have to wait for the answer.
          const [verdict,second]=await together(()=>ask('verifier',feature||better?'Return {"defect":true,"reason":"..."}. An acceptance test was written before the '+(better?'improvement':'feature')+' exists, so it fails. The criteria in the plan are the requirement. That the documentation or the code does not mention them yet is expected and no reason to refuse. Set defect true if the test checks the criteria fairly and fails because the '+(better?'improvement':'feature')+' is missing. Set defect false if it fails earlier for another reason, tests something else, demands details the criteria do not name, or uses selectors that only one particular implementation could satisfy.'+recalling:'Return {"defect":true,"reason":"..."}. A generated test failed on the current product. Decide whether the product behaves wrongly for a user, judged by documentation, source code and the screenshot. Set defect false if the test expects undocumented behavior, exact incidental wording, uses a wrong selector or value, does not wait for an intermediate step, or depends on something the local test environment lacks. When unsure, set defect false.'+recalling,{plan:task,test:tests[0],result:first,sources},run+'/before.png'),()=>play(candidate,tests[0],'reproduce').catch(error=>({error})))
          if(verdict.defect===false){
            const page=first.page;first=undefined
            throw Object.assign(Error('The test was wrong, not the product. '+String(verdict.reason).slice(0,600)),{page})
          }
          repeat=second
        }
        lockCases()
        break
      }catch(e){
        // Kept right away, so an interrupted round does not repeat the mistake either.
        if(plan.id&&!e.provider&&current()&&proposed)record(root,plan.id,{rejected:{attempt:plan.attempt,test:JSON.stringify(proposed).length<12000?proposed:{title:proposed.title},reason:e.message.slice(0,900)}})
        if(e.provider||i>=tries||++turns>tries+3||!current())throw e
        feedback={error:e.message,rejected:proposed,page:e.page}
        note('Designer','Regenerating an invalid test before locking assertions')
      }
    }
    await explorer?.close()
    if(browser)note('Visual review','Inspecting the baseline image and locked primary case')
    // Only the ux lane works from this review. Everyone else goes on meanwhile.
    state.looking=browser?ask('inspector','Review these images of the same journey. The first shows the desktop layout after the interaction, the second a phone. Look for problems that matter for the user focus. Return {"observed":"...","issues":["..."],"imageReceived":true}. The imageReceived flag means the image was delivered, regardless of UI quality. Set false only if no image was received.',{journey:plan.journey},[run+'/before.png',run+'/before-mobile.png']):undefined
    state.looking?.catch(()=>{})
    note('Reproduce',tests[0].title,{testCount:tests.length})
    repeat??=await play(candidate,tests[0],'reproduce')
    if(repeat.error)throw repeat.error
    save(run+'/baseline-checks.json',{first,repeat,control})
    results.push({label:'primary',ok:first.ok},{label:'repeat',ok:repeat.ok},{label:'control',ok:control.ok})
    if(!control.ok||control.errors||first.ok!==repeat.ok||first.at!==repeat.at||first.exit!==repeat.exit)throw Error('Unstable reproducer or failing control')
  }
  // Only work that starts from this review depends on it. For everything else a
  // missing answer is no reason to lose a finished change.
  const reviewed=async needed=>{
    if(!state.looking||visual)return
    const seen=needed?await state.looking:await state.looking.catch(()=>{})
    if(seen?.imageReceived===true&&seen.observed)visual=seen
    else if(needed)throw Error('Visual review unavailable')
  }
  save(run+'/suite-before.json',{baselineSuite,repeatSuite})
  // One independently reviewed improvement per round. Rotate an unproductive lane.
  const tried=team.history.at(-1)?.actions||[]
  roles.sort((a,b)=>Number(tried.some(x=>x.role===a&&x.status!=='passed'))-Number(tried.some(x=>x.role===b&&x.status!=='passed')))
  roles=suiteFailed||first?.ok===false?['builder']:roles.slice(0,1)
  if(roles[0]==='builder'){
    built=true
    // The check found a defect. From here on it changes files like any other item.
    if(plan.id&&plan.kind==='check')update(root,plan.id,{fixing:true})
  }
  let wanted=[...plan.files]
  let evidenceOfChange,approved
  const accepted=[]
  let measured=start,suite=baselineSuite
  for(const role of roles){
    if(!current())throw Error('Cancelled')
    if(role!=='builder'&&!targets(role,measured.metrics).length)continue
    if(role==='ux')await reviewed(true)
    note(role[0].toUpperCase()+role.slice(1),feature?building:lanes[role],{after:measured.metrics})
    let relevant,allowed
    const gather=()=>{
      relevant=readSources(candidate,[plan.journey,...measured.hints,profile.focus].join(' '),wanted)
      const scope=role==='builder'&&!suiteFailed&&!large?wanted:[]
      allowed=Object.keys(relevant.excerpt).filter(f=>editable(f)&&(!scope.length||scope.includes(f)))
    }
    gather()
    const input={focus:profile.focus,task,assessment:measured,visual:role==='ux'?visual:undefined,history:team.history,sources:relevant,editable:allowed}
    if(role==='builder')Object.assign(input,{plan:task,...(suiteFailed?{}:{primary:tests[0],control:tests[1]}),failure:first,baselineSuite,repeatSuite})
    let previous,combined,requests=0,reviews=0
    const touched=new Set(),draft=root+'/drafts/'+plan.id+'.json'
    if(feature){
      // A second attempt continues from the best earlier build.
      const old=read(draft,null)
      if(old?.edits?.length){
        previous={rejected:old.edits,reason:'From an earlier attempt. Continue from these edits. '+old.reason}
        wanted=[...new Set([...wanted,...old.edits.map(x=>x.file).filter(f=>Object.hasOwn(files,f))])];for(const f of wanted)touched.add(f)
        gather();Object.assign(input,{sources:relevant,editable:allowed})
      }
    }
    for(let attempt=0;attempt<(feature?4+reviews:large?3:2)||combined;attempt++){
      const fix=combined||await ask(role,(feature?building:(better&&role==='builder'?'This item improves something that exists. Its criteria are the requirement, also where the documentation is silent. ':'')+lanes[role]+' Work on this task alone. Every changed region must be necessary to pass the primary test or directly improve a measured target. Separate independent concerns. '+proposal)+guided(plan),{...input,previous},role==='ux'?run+'/before-mobile.png':role==='builder'&&browser?run+'/before.png':undefined)
      combined=undefined
      if(feature&&Array.isArray(fix.create)&&fix.create.length)fix.edits=[...(Array.isArray(fix.edits)?fix.edits:[]),...fix.create.slice(0,16).map(x=>({file:x?.file,create:x?.content}))]
      if(Array.isArray(fix.need)&&!fix.edits?.length&&requests<(feature?7:5)){
        requests++;attempt--
        wanted=[...new Set([...wanted,...fix.need.filter(f=>typeof f==='string'&&Object.hasOwn(files,f))])]
        // Files it already changed stay in view. Older reading makes room first.
        const keep=new Set([...plan.files,...touched]);while(wanted.length>24){const i=wanted.findIndex(f=>!keep.has(f));if(i<0)break;wanted.splice(i,1)}
        gather();Object.assign(input,{sources:relevant,editable:allowed})
        const missing=fix.need.filter(f=>!Object.hasOwn(relevant.excerpt,f))
        input.request=(missing.length?'Not available: '+missing.join(', ')+'. ':'')+(requests<(feature?7:5)?((feature?7:5)-requests)+' more file requests possible.':'No more file requests. Return edits now.')
        note(role[0].toUpperCase()+role.slice(1),'Reading '+fix.need.slice(0,6).join(', '))
        continue
      }
      if(Array.isArray(fix.edits))fix.edits=fix.edits.filter(e=>e?.create!==undefined||e?.find!==e?.replace)
      if(!fix.edits?.length){actions.push({role,status:'skipped',reason:fix.cause||(fix.need?'Asked for more files than one attempt allows':'No supported change proposed')});break}
      try{
        if(fix.edits.some(e=>e.create===undefined&&!allowed.includes(e.file)))throw Error('Out of scope. Use only '+allowed.join(', '))
        await clone(candidate,trial)
        applyEdits(trial,files,fix.edits)
        note('Checking',role+' · '+fix.cause)
        const removed=[]
        let next,gains,checks,passed
        // A saved test that also fails without the change cannot judge the change.
        const outdated=[]
        const stale=async(t,i,e)=>{
          if(i<2||!(await recheck(lab,candidate,[t],'stale-'+i)).failed.length)return false
          outdated.push({test:t,error:e.message})
          tell('Tester','Set aside an outdated saved test. It fails without the change too: '+t.title)
          return true
        }
        const checkTrial=async()=>{
          // A long project suite would only delay the news of a failed test.
          if(suite.seconds<60)({checks,suite:passed}=await checkAll(trial,'trial-'+role,false,stale))
          else{checks=await verify(trial,tests,'trial-'+role,false,stale);passed=await checkSuite(trial)}
          if(!outdated.length)return
          const gone=new Set(outdated.map(x=>caseKey(x.test)))
          tests=tests.filter(t=>!gone.has(caseKey(t)));lockCases()
          retire(team,team.tests.filter(t=>!gone.has(caseKey(t))),outdated.splice(0))
        }
        for(;;){
          next=await measure(trial,'trial-'+role)
          if(next.controls<measured.controls)throw Error('Visible mobile control count decreased')
          gains=guard(measured.metrics,next.metrics,rule(role))
          guard(start.metrics,next.metrics,rule(role==='builder'?role:undefined))
          if(feature){
            // Parts of a new feature depend on each other. Its acceptance test and the review decide.
            const now=await play(trial,tests[0],'built')
            if(!now.ok||now.errors)throw Object.assign(Error('Regression in '+tests[0].title+' '+JSON.stringify({...now,page:undefined}).slice(0,700)),{page:now.page,step:tests[0].steps?.[now.at]})
            const proof=[{feature:true,before:{ok:first.ok,at:first.at,missing:first.missing},after:{ok:true}}]
            fs.writeFileSync(run+'/proof.json',JSON.stringify(proof,null,2),{mode:0o600})
            evidenceOfChange={proof,proofHash:hash(JSON.stringify(proof))};break
          }
          // A change that breaks something is rejected before each edit is examined.
          if(!checks)await checkTrial()
          evidenceOfChange=await prove({role,run,parent:candidate,trial,edits:fix.edits,first,suiteFailed,baselineSuite,tests,play,existing,measure,prior:measured.metrics,next:next.metrics,gains,trim:removed.length<16,lanes:pool?['work','stable']:Array(lab.parallel).fill()})
          if(!evidenceOfChange.removed)break
          removed.push(evidenceOfChange.removed)
          note('Revising','Removed an unnecessary edit. Rechecking the smaller change.')
        }
        if(role==='performance'&&browser){
          const loaded=await play(trial,null,'startup')
          if(loaded.body!==view.body||loaded.errors>view.errors)throw Error('Startup changed initial page content or introduced an error')
        }
        if(!checks||removed.length)await checkTrial()
        if(feature){
          // The verifier sends unfinished work straight back to the builder.
          note('Verifier','Reviewing the feature against its acceptance criteria')
          const shown=await lab.showcase(trial,tests[0],first?.at)
          approved=await ask('verifier',approving+guided({answers:plan.answers,unseen:plan.unseen}),{plan:task,test:tests[0],checks,evidence:shown.evidence,change:fix.edits,summary:fix.summary,explanation:fix.cause,sources:relevant},shown.images.length?shown.images:[run+'/built.png',run+'/trial-builder-mobile.png'].filter(f=>fs.existsSync(f)))
          if(approved.accept!==true)throw Error('Sent back by the Verifier. '+String(approved.reason)+(approved.missing?.length?' Missing: '+approved.missing.join('; '):''))
        }
        if(feature)fs.rmSync(draft,{force:true})
        fs.rmSync(candidate,{recursive:true});fs.renameSync(trial,candidate)
        accepted.push(...fix.edits)
        tell('Tester','The change works. '+checks.length+' checks pass'+(passed.status==='passed'?', project tests too':''))
        actions.push({role,status:'passed',summary:typeof fix.summary==='string'?fix.summary.replace(/\s+/g,' ').trim().slice(0,72):undefined,reason:fix.cause,removed,gains,suite:passed,checks:checks.length,before:measured.metrics,after:next.metrics})
        results.push({label:role+(suiteOnly?' · project tests':' · '+checks.length+' cases'),ok:true})
        measured=next;suite=passed
        break
      }catch(e){
        if(e.provider)throw e
        if(attempt>=1&&role==='builder'&&previous?.reason.startsWith('Regression in ')&&e.message.startsWith('Regression in ')){
          const edits=[...previous.rejected,...fix.edits]
          if(edits.length<=24&&new Set(edits.map(x=>JSON.stringify([x.file,x.find]))).size===edits.length){
            combined={edits,cause:'Retested complementary edits for '+tests[0].title}
            note('Revising','Testing complementary corrections together on a fresh copy')
          }
        }
        for(const x of fix.edits)if(Object.hasOwn(files,x.file)){touched.add(x.file);if(!wanted.includes(x.file))wanted.push(x.file)}
        const sentBack=e.message.startsWith('Sent back')
        // The build works, only the review is open. That deserves a few more turns.
        if(sentBack&&reviews<3)reviews++
        if(feature&&(sentBack||!read(draft,null)?.reviewed))save(draft,{edits:fix.edits,reason:e.message.slice(0,3000),reviewed:sentBack})
        previous={rejected:fix.edits,serverErrors:e.serverErrors,reason:e.message,failedStep:e.step,page:e.page}
        actions.push({role,status:'rejected',at:Date.now(),reason:e.message})
        tell('Tester','The change was rejected. '+e.message)
        note('Revising',e.message)
      }finally{fs.rmSync(trial,{force:true,recursive:true})}
    }
    if(role==='builder'&&!accepted.length){
      await reviewed()
      remember('failed',{journey:plan.title||plan.journey,next:plan.next,reason:actions.at(-1)?.reason})
      throw Error('Could not verify a repair. '+actions.at(-1).reason)
    }
  }
  await reviewed()
  const completed={journey:plan.title||plan.journey,next:plan.queue[0]?.title||plan.next}
  if(!accepted.length){
    if(first?.errors||repeat?.errors)throw Error('Page errors during replay')
    if(!plan.covered&&!plan.lane&&team.tests.length<(pool?16:24)){
      await verify(candidate,known||carry?tests.slice(0,2):tests,'retain')
      if(JSON.stringify(read(run+'/test.json'))!==frozen)throw Error('Regression cases changed')
      team.tests=tests.map(t=>({...t}));team.testHash=hash(JSON.stringify(team.tests))
    }
    const duplicate=team.history.some(h=>h.journey===(plan.title||plan.journey))
    remember('passed',completed)
    note(plan.covered||duplicate?'Covered':'Passed','No change earned promotion this round',{actions,after:measured.metrics,suite})
    return
  }
  const changed=[...new Set([...team.files,...accepted.map(e=>e.file)])].filter(f=>hash(fs.readFileSync(candidate+'/'+f))!==files[f])
  const diff=patch(run,changed.map(file=>({file})))
  // Verify the exact patch a reviewer receives, rebuilt independently of trial edits.
  await clone(base,trial)
  restore(run,trial,hash(diff),'proposal.diff')
  for(const name of changed)if(hash(fs.readFileSync(trial+'/'+name))!==hash(fs.readFileSync(candidate+'/'+name)))throw Error('Patch did not reconstruct '+name)
  fs.rmSync(candidate,{recursive:true});fs.renameSync(trial,candidate)
  note('Validation','Rerunning the complete regression bank on the combined patch',{after:measured.metrics,suite})
  // The same content passed once as a trial. This is the second pass.
  let finalChecks
  ;({checks:finalChecks,suite}=await checkAll(candidate,'after-1',live))
  const finalMetrics=await measure(candidate,'after')
  if(team.initial&&!carry)guard(team.initial,finalMetrics.metrics,'builder')
  guard(start.metrics,finalMetrics.metrics,rule(roles[0]==='builder'?'builder':undefined))
  guard(measured.metrics,finalMetrics.metrics)
  for(const a of actions.filter(x=>x.status==='passed'))guard(start.metrics,finalMetrics.metrics,rule(a.role))
  results.push({label:suiteOnly?'final project suite':'final replay · '+tests.length+' cases',ok:true})
  if(!approved)note('Verifier','Independent review of the patch, measurements and locked tests')
  const review=approved||await ask('verifier',guided({unseen:plan.unseen}).trim()+(better?' This item is an improvement. The criteria in the plan are the requirement, also where the documentation is silent.':'')+(plan.asked?' A person added this item, so it serves the focus by itself.':'')+' Return {"accept":true,"reason":"...","next":"..."}. Evaluate this round using the per-region omissions in proof, the priority and the cumulative diff. Earlier promoted changes are already verified and out of scope. Reject a functional change that fixes any independent workflow without its own failing case. Passing controls must stay intact. For technical work a single measurable gain is sufficient. Require meaningful tests, preserved behavior, no metric gaming, no defects introduced. A functional fix needs a reproduced failure and two passes. For a library with suiteOnly, the unchanged project suite supplies these checks. Architecture, UX and performance changes instead require measured gains and passing regression cases. A missing optional project test command is allowed. Reject unrelated changes and changes that do not serve the user focus. In next recommend one testable engineering task only. No release, merge, or deployment advice.',{requirements:sources.excerpt['README.md'],plan:task,proof:evidenceOfChange.proof,tests,first,repeat,control,suiteOnly,repeatSuite,actions,earlier:team.history,baselineSuite,suite,finalChecks,finalMetrics,diff},browser?[run+'/after-1.png',run+'/after-mobile.png']:undefined)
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
  const bank=tests.map((t,i)=>i===0&&roles[0]==='builder'?{...t,fix:true}:t)
  Object.assign(team,details,{tests:bank,testHash:hash(JSON.stringify(bank)),initial:carry?undefined:team.initial||start.metrics})
  const pending=['ux','architect','performance'].flatMap(role=>targets(role,finalMetrics.metrics).filter(k=>!['benchmark','scriptBytes'].includes(k)))
  const suggestion=[review.next,plan.next].find(x=>typeof x==='string'&&x.trim()&&!/\b(?:merge|release|deploy\w*|push|production)\b/i.test(x))
  const next=plan.queue[0]?.title||(pending.length?'Recheck remaining measurements · '+pending.join(', '):suggestion||'Exercise an uncovered requirement')
  const summary=actions.find(a=>a.status==='passed'&&a.summary)?.summary
  fs.copyFileSync(patchPath,run+'/change.patch')
  remember('verified',{...completed,next,summary,files:changed})
  const message=(actions.find(a=>a.status==='passed'&&a.summary)?.summary||(plan.lane||feature||better?'':'Fix ')+(plan.title||plan.journey).replace(/\s+/g,' ').slice(0,64))+'\n\n'+actions.filter(a=>a.status==='passed').map(a=>a.reason).join('\n')+'\n\nVerified by '+tests.length+' retained checks'+(suite.status==='passed'?' and the project tests':'')+'.\n'
  note('Verified',review.reason,{...details,message,initial:team.initial,after:finalMetrics.metrics,suite,next,patch:patchPath,cause:actions.filter(a=>a.status==='passed').map(a=>a.role+' · '+a.reason).join('\n')})
}

// Fix tests are kept longest. Exploratory passes make room first.
export function trimBank(tests,max){
  const out=[...tests]
  while(out.length>max){
    let i=out.length-1
    while(i>1&&out[i].fix)i--
    out.splice(i>1?i:out.length-1,1)
  }
  return out
}
export async function recheck(lab,src,tests,label){
  const errors=[],pages=[],times=tests.map(t=>({title:t.title,seconds:0,runs:0}))
  const once=async(t,i)=>{
    const began=Date.now()
    // The repetition below is the only one. Another inside would double every failure.
    try{await lab.verify(src,[t],label+'-'+i,false,undefined,false);errors[i]=undefined}
    catch(e){if(e.provider||/readiness|Cancelled/.test(e.message))throw e;errors[i]=e.message;pages[i]=e.page}
    finally{times[i].seconds+=(Date.now()-began)/1000;times[i].runs++}
  }
  const began=Date.now()
  await spread(tests,lab.parallel||1,once)
  // Only a test that also fails alone has really failed.
  for(const [i,t] of tests.entries())if(errors[i])await once(t,i)
  return {kept:tests.filter((t,i)=>!errors[i]),failed:tests.flatMap((test,i)=>errors[i]?[{test,error:errors[i],page:pages[i]}]:[]),times:{seconds:(Date.now()-began)/1000,tests:times}}
}
// Where the time went, so a slow saved test can be found.
export function timing({seconds,tests},passed){
  const slow=[...tests].sort((a,b)=>b.seconds-a.seconds)[0],again=tests.filter(t=>t.runs>1).length
  return passed+' of '+tests.length+' saved tests pass ('+Math.round(seconds)+' s'+(again?', '+again+' repeated alone':'')+(slow&&tests.length>1?', slowest '+Math.round(slow.seconds)+' s: '+slow.title.slice(0,80):'')+')'
}
// A selector that was unique can match two controls once another change is there.
// Only that selector may change, never what the test does or expects.
export function narrowed(test,steps,selector){
  if(!Array.isArray(steps)||steps.length!==test.steps.length)return
  const next=test.steps.map((s,i)=>s.selector===selector&&typeof steps[i]?.selector==='string'?{...s,selector:steps[i].selector}:s)
  return next.some((s,i)=>s.selector!==test.steps[i].selector)?{...test,steps:next}:undefined
}
export async function narrow({ask,lab,src,found}){
  const kept=[...found.kept],failed=[]
  for(let x of found.failed){
    const old=x.test
    for(let i=0;i<3&&x;i++){
      const selector=/Ambiguous selector ([\s\S]+)$/.exec(x.error)?.[1]
      if(!selector||!x.test.steps)break
      const reply=await ask('designer','Return {"steps":[...]} with every step of this test in the same order. Another change added controls to the page, so one selector now matches several elements. Replace only that selector, in each step that uses it, by one that matches exactly the element the test meant when it was written. Its title, the other steps and the files tell which one that is. Go by id, name or label. Operations and values stay as they are.',{test:x.test,ambiguous:selector,page:x.page,files:found.sources})
      const test=narrowed(x.test,reply.steps,selector)
      if(!test)break
      const again=await recheck(lab,src,[test],'narrowed')
      x=again.failed[0]
      if(!x){kept.push(test);found.changed=[...(found.changed||[]),{from:old,to:test}]}
    }
    if(x)failed.push(x)
  }
  // The order of the saved tests stays.
  const at=t=>found.order.indexOf(found.changed?.find(c=>c.to===t)?.from||t)
  return {...found,kept:kept.sort((a,b)=>at(a)-at(b)),failed}
}
// New project code can change behavior on purpose. Investigate, do not block forever.
export function retire(team,kept,failed){
  if(!failed.length)return
  team.tests=kept;team.testHash=hash(JSON.stringify(kept))
  team.recheck=[...(team.recheck||[]),...failed.map(({test,error})=>({title:'Recheck: '+test.title.slice(0,75),detail:'Recheck after project changes. '+test.title+'. Earlier check: '+error.slice(0,400),route:test.route}))]
}
