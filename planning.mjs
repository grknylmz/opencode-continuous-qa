import fs from 'node:fs'
import {editable} from './workspace.mjs'
import {targets} from './metrics.mjs'
import {local} from './web.mjs'
import {read,save} from './state.mjs'
import {owner,turn,working} from './sessions.mjs'
import {asking,attempts,change,claimable,clash,load,newGoal,queued,stuck,take,title,toFront,update} from './backlog.mjs'
import {entries} from './feed.mjs'

const shape='{"title":"short name under 80 characters","kind":"bug","journey":"one specific scenario with inputs and exact expected result","criteria":["observable acceptance criterion"],"files":["implementation file"],"route":"/start-page"}'
const scouting='Return {"items":['+shape+'],"covered":false,"next":"..."}. You fill the backlog of a software factory. One item is built and verified at a time, in the order you give. Read the goal, the current source and the history. Kinds are feature, bug, improvement and check. If the goal asks for something new, split it into small features that each work on their own, in build order. Use feature only for what the goal asks for. Never invent features. A bug is documented or visible wrong behavior. A check exercises a user journey that may reveal a defect. Return up to 12 distinct items, most valuable first, one workflow each. Give 1 to 6 criteria per item that a browser or command-line test can observe. Cover main functions first, then error recovery, editing, deletion, navigation and unusual input. Consider visualIssues from earlier screenshots. Do not repeat items from explored, backlog, needsPerson or setAside, also not in other words, or defects that are already repaired. List only product source files needed for that item. Omit route if it is the start page. If an item only works once an earlier item of this list exists, add "after":"exact title of that item". Never include technical audits. The factory schedules measured usability, architecture and performance work itself. Set covered true with no items only when nothing meaningful within the goal is left.'
const deeper=' You reported full coverage before. Look deeper within the same goal. Consider recovery after errors, empty and very long input, special characters, double submission, keyboard use, reload and back navigation, state after leaving and returning, narrow screens and boundary values.'
const specifying='Return {"title":"short name under 80 characters","kind":"feature","journey":"the main scenario with inputs and exact expected result","criteria":["observable acceptance criterion"],"files":["implementation file"],"route":"/start-page"}. A person added this item to the backlog of a software factory. Turn it into 1 to 6 acceptance criteria that a browser or command-line test can observe. Keep its meaning. Add nothing that was not asked for. Name the visible labels of new controls exactly, because the test is written before the code. Kind is feature for something new, bug for wrong behavior, improvement for a better version of something that exists, or check if the person wants something verified. List the source files that will most likely change or show how similar parts are built. Omit route if it is the start page. If it cannot be built or tested here, for example because it needs a database migration, credentials or an external system, return {"impossible":"reason in one sentence"}. If answers is given, a person answered questions about this item. Their answers decide. Where they contradict the item, the answers win. If an answer says not to do it, return {"aside":"reason in one sentence"}. If attempts is given, earlier attempts failed. Write criteria that avoid the same failure.'
const deciding='An item of a software factory is stuck. Nobody looks at it unless you ask, so decide how to go on. Study attempts, rejectedTests, log and earlierDecisions first and find the real reason it failed. Then return exactly one decision whose name is listed in allowed. '
  +'{"decision":"retry","reason":"why it failed","instructions":"what to do differently"} if the item is right and can succeed another way. Instructions are concrete, for the Test Designer and the Builder, and name what earlier attempts got wrong. Never just ask to try again. A test can remember a text or an address and compare it later, so nothing has to be guessed that the program words by itself. '
  +'{"decision":"rewrite","reason":"why it failed","items":['+shape+']} if the criteria are unclear, wrong, too large or cannot be observed by a test. One item replaces it, two to four split it into parts that work on their own, in build order. Keep the meaning. Add nothing new. '
  +'{"decision":"aside","reason":"one or two plain sentences for a person"} if it is already solved, not worth more work, outside the goal or cannot be done here. Say honestly that it was not done or not verified. '
  +'{"decision":"ask","needs":"intent","reason":"why only a person can know this","question":"one short question","options":["first answer","second answer"],"recommended":"the option you would choose, word for word"} only if the answer cannot be found in the evidence and different answers lead to different work. Needs is intent for a choice about what the product should do, access for missing credentials or access, or irreversible for something that is hard to undo. Give 2 to 4 complete answers in plain words. Never ask about tests, selectors, code, retries or how the factory should work. Those are your decisions. An unclear detail with a sensible default is not a question. Choose the default and rewrite the item.'
const ahead=' Other sessions are changing the files in busyFiles right now, and everything in the backlog builds on those. Return only items that need none of these files. If there are none, return no items.'
const reading=' The program cannot run here, so nobody can test it. Every result is reviewed in the code and then approved by a person. Do not return items of kind check. Return only what the goal asks for and defects you can prove by reading the source. Criteria state what a user will observe.'
const unrunnable=' The program cannot run here. A person approves the result instead of a test, so never call an item impossible because it cannot be tested.'
// Without this the Planner writes criteria that every test then fails on.
const able=' Browser tests start with empty storage and act only through visible controls. They cannot set stored data, dates or the clock, choose or download files, hover, or reach external services. Write only criteria such a test can observe. If an important part of an item lies beyond that, still keep the item, describe the part in the journey, leave it out of the criteria, and add "unseen":"one plain sentence naming the part that no test covers" to the item. That part is reviewed in the code and the person is told. Never return an item of kind check whose main point no test can observe. Never call an item impossible or set it aside only because a part of it cannot be tested.'
const bare=' The project has no source files yet. Unless the goal says otherwise, choose what runs without a build step and without packages, for example an index.html with its own style and script files. Name the files to create in the journey. Leave files empty.'
const kinds=['feature','bug','improvement','check']
const failures=['failed','rejected','blocked']
const specialists=['ux','architect','performance']
export function technicalTasks(metrics,priority){
  const order=[...new Set([...(Array.isArray(priority)?priority:[]),...specialists])]
  return order.filter(r=>specialists.includes(r)).flatMap(lane=>{
    const keys=targets(lane,metrics).filter(k=>!['scriptBytes','benchmark'].includes(k))
    return keys.length?[{lane,keys,journey:'Improve '+keys.join(', ')+' and preserve tested behavior'}]:[]
  })
}
const names={smallTargets:'small touch targets',overflowPixels:'mobile overflow',unnamedControls:'unnamed controls',duplicateBodies:'duplicate code',complexityExcess:'complex functions',cyclicModules:'import cycles',blockingScripts:'blocking scripts',replacementWrites:'repeated page updates'}
const laneTitle=a=>'Reduce '+a.keys.map(k=>names[k]||k).join(' and ')

// Added to the prompt of every agent that works on an item after a decision.
export const guided=plan=>(plan.instructions?' Earlier attempts failed. Follow the instructions in the plan.':'')+(plan.answers?' A person answered the questions listed in answers. That decides.':'')+(plan.unseen?' No test can observe the part described in unseen. It must still be complete and correct in the code. Never write a test for it.':'')
const suiteTitle='Repair the failing project tests'
const isSuite=i=>i.suite||i.title===suiteTitle
const requeues=2,questions=2
const text=(x,n)=>typeof x==='string'?x.replace(/\s+/g,' ').trim().slice(0,n):''
// A question reaches a person only if it is one, with answers to choose from.
export function question(x){
  const options=[...new Set((Array.isArray(x.options)?x.options:[]).map(o=>text(o,200)).filter(Boolean))]
  const q={text:text(x.question,500),needs:x.needs,why:text(x.reason,500),options,recommended:text(x.recommended,200),at:Date.now()}
  if(['intent','access','irreversible'].includes(q.needs)&&q.text&&options.length>=2&&options.length<=4&&options.includes(q.recommended))return q
}
const spent=i=>(i.decisions||0)>=requeues
const allowed=i=>[...(spent(i)?[]:i.lane?['retry']:['retry','rewrite']),'aside',...(i.lane||(i.answers?.length||0)>=questions?[]:['ask'])]
// The Planner reads everything that happened to a stuck item and decides.
async function decide(root,item,{evidence,ask,tell,clean}){
  const {failures,rejected}=attempts(root,item.id),options=allowed(item)
  const log=entries(root).filter(e=>e.item===item.id&&e.kind!=='thought').slice(-60).map(e=>e.who+': '+e.text)
  let x
  try{
    x=await ask('planner',deciding+(evidence.untested?unrunnable:able),{goal:evidence.focus||'',...evidence,allowed:options,
      item:{id:item.id,title:item.title,text:item.detail,scenario:item.journey,criteria:item.criteria,kind:item.kind,addedBy:item.source==='you'?'the person':'the factory',lane:item.lane},
      stuckBecause:item.reason,attempts:failures,rejectedTests:rejected,log,earlierDecisions:item.notes,answers:item.answers,backlog:load(root).items.filter(i=>i.id!==item.id).slice(-60).map(i=>i.title+' · '+i.status)})
  }catch(e){if(!/^Invalid JSON/.test(e.message))throw e;x={}}
  const reason=text(x.reason,500),parts=(Array.isArray(x.items)?x.items:[]).filter(p=>text(p?.journey,10)).slice(0,4).map(clean)
  const q=x.decision==='ask'?question(x):undefined,instructions=text(x.instructions,2000)
  const valid=options.includes(x.decision)&&{retry:instructions,rewrite:parts.length,aside:reason,ask:q}[x.decision]
  const said=change(root,b=>{
    const i=b.items.find(k=>k.id===item.id)
    // A person can act on the item while the Planner thinks. That wins.
    if(!i||i.status!=='blocked'||i.question)return
    const note=(decision,more={})=>[...(i.notes||[]),{at:Date.now(),decision,reason:reason||i.reason,...more}].slice(-6)
    const again={status:'queued',tried:i.tried??i.attempts??0,attempts:1,starts:0,decisions:(i.decisions||0)+1,reason:undefined,finished:undefined}
    if(valid&&x.decision==='ask'){Object.assign(i,{question:q,notes:note('ask'),finished:Date.now()});return '#'+i.id+' needs your answer. '+q.text}
    if(valid&&x.decision==='retry'){
      Object.assign(i,again,{instructions,notes:note('retry',{instructions})})
      b.items=[...b.items.filter(k=>k!==i),i]
      return '#'+i.id+' gets another try, done differently. '+instructions
    }
    if(valid&&x.decision==='rewrite'){
      const {title:name,detail:journey,criteria,files,route,unseen}=parts[0],kind=kinds.includes(parts[0].kind)?parts[0].kind:i.kind
      const notes=note(parts.length>1?'split':'rewrite',{before:{title:i.title,criteria:i.criteria}})
      // The original words stay visible. Parts share the limit, so splitting cannot go on forever.
      Object.assign(i,again,{fixing:undefined,title:name,journey,criteria,files,route,unseen,kind,instructions:undefined,notes})
      const more=parts.slice(1).map(p=>({id:b.next++,...p,kind:kinds.includes(p.kind)?p.kind:i.kind,status:'queued',source:i.source,attempts:0,decisions:i.decisions,answers:i.answers,from:i.id,created:Date.now()}))
      b.items=[...b.items.filter(k=>k!==i),i,...more]
      fs.rmSync(root+'/drafts/'+i.id+'.json',{force:true})
      return '#'+i.id+(more.length?' was split into '+parts.length+' items: '+parts.map(p=>p.title).join(', '):' was rewritten as '+name)+(reason?'. '+reason:'')
    }
    const why=valid?reason:[reason,i.reason].filter(Boolean).join(' ')||'It could not be finished'
    Object.assign(i,{status:'aside',reason:why.slice(0,600),notes:note('aside'),finished:Date.now()})
    return '#'+i.id+' was set aside. '+why
  })
  if(said)tell('Planner',said,{item:item.id,max:400})
}
const suiteQuestion=i=>({text:'The tests of your project fail and the factory could not repair them. How should it go on?',needs:'access',why:text(i.reason,500),options:['I fixed the tests. Check again','Try the repair once more'],recommended:'I fixed the tests. Check again',at:Date.now()})

// Nothing this session could do now. Another one has to get further first.
const rest=(message,until)=>Object.assign(Error(message),{idle:true,until})
export async function planWork(root,team,evidence,ask,tell=()=>{},{session=1,current=()=>true,behind=()=>false}={}){
  const elsewhere=i=>i.status==='active'&&owner(i)!==session&&working(root,owner(i))
  const goal=evidence.focus||''
  newGoal(root,goal)
  const metrics=evidence.assessment?.metrics||{},paths=evidence.sources?.paths||[]
  const wanted=team.lanesOff?[]:evidence.lanes
  const measured=technicalTasks(metrics).filter(a=>!wanted||wanted.includes(a.lane)),evidenceAudits=measured.filter(a=>(team.attempts?.[a.lane]||0)<2)
  // Measured work that another item already solved leaves the backlog.
  change(root,b=>{b.items=b.items.filter(i=>!(i.lane&&i.status==='queued'&&!measured.some(a=>a.lane===i.lane)))})
  const clean=x=>({title:typeof x.title==='string'&&x.title.trim()?x.title.slice(0,90):title(x.journey),kind:x.kind,detail:String(x.journey).slice(0,4000),
    criteria:Array.isArray(x.criteria)&&x.criteria.length?x.criteria.filter(c=>typeof c==='string'):[String(x.journey).slice(0,1200)],
    files:[...new Set((Array.isArray(x.files)?x.files:[]).filter(f=>typeof f==='string'&&editable(f)&&paths.includes(f)))],...(local(x.route)?{route:x.route}:{}),...(text(x.unseen,400)?{unseen:text(x.unseen,400)}:{}),...(text(x.after,90)?{after:text(x.after,90)}:{})})
  if(evidence.baselineSuite?.status==='failed'){
    // Nothing can be verified on top of a failing suite, so it goes first.
    // One session repairs it and the others wait.
    const repaired=()=>!load(root).items.some(i=>isSuite(i)&&elsewhere(i))
    if(!repaired())throw rest('Another session repairs the failing project tests',repaired)
    const open=change(root,b=>{
      let i=b.items.find(k=>isSuite(k)&&['active','queued','blocked'].includes(k.status))
      if(i?.status==='blocked'){
        // How the project's own tests should behave is for its owner to say.
        if(i.question)return
        Object.assign(i,{suite:true,question:suiteQuestion(i)});return i.id
      }
      if(!i)b.items.unshift(i={id:b.next++,title:suiteTitle,detail:'The project tests must pass',kind:'bug',status:'queued',source:'scout',suite:true,criteria:['All project tests pass'],files:[],attempts:0,created:Date.now()})
      if(i.status==='queued'){for(const k of b.items)if(k.status==='active'&&!elsewhere(k))k.status='queued';toFront(b,i)}
    })
    if(open)tell('Planner','#'+open+' needs your answer. The tests of your project fail and the factory could not repair them.',{item:open})
    if(load(root).items.some(i=>isSuite(i)&&i.status==='blocked'))throw Object.assign(Error('The project tests fail and the factory could not repair them. Nothing can be verified until they pass. Please answer the question under Needs you'),{held:true})
  }else if(evidence.baselineSuite?.status==='passed')change(root,b=>{
    for(const i of b.items)if(isSuite(i)&&['queued','active','blocked'].includes(i.status)&&!elsewhere(i))Object.assign(i,{status:'passed',question:undefined,reason:undefined,finished:Date.now()})
  })
  let item,found,done
  // One session plans at a time, so two never decide or search for the same thing.
  const own=async()=>{done??=await turn(root,'plan',session,current)}
  const suite=evidence.baselineSuite?.status==='failed'
  try{for(;;){
    // With a failing suite only its repair makes sense.
    if(!suite&&stuck(load(root)).length){
      await own()
      for(const i of stuck(load(root)).slice(0,5))await decide(root,i,{evidence,ask,tell,clean})
    }
    item=take(root,session,suite?isSuite:undefined)
    // The repair itself was interrupted too often. That is a question now.
    if(suite&&!item)return await planWork(root,team,evidence,ask,tell,{session,current,behind})
    if(!item&&stuck(load(root)).length)continue
    const theirs=i=>elsewhere(i)||['ready','verified'].includes(i.status)&&owner(i)!==session&&working(root,owner(i))
    const stopped=!item&&queued(load(root)).length>0&&!claimable(root,load(root),session)&&load(root).items.some(theirs)
    if(stopped){
      // Rather than wait, look once for work in files nobody holds.
      const last=read(root+'/ahead.json'),looked=last.goal===goal&&Date.now()-last.at<1800000
      if(found||suite||looked||queued(load(root)).length>=12)throw rest('The open items build on work of another session',()=>claimable(root,load(root),session)||!queued(load(root)).length)
      if(!done){await own();continue}
    }
    if(!item){
      if(!found){
        // Another session looked a moment ago. Searching twice finds nothing more.
        // That can also happen while this one waits for its turn.
        const dry=()=>{const x=read(root+'/scouted.json');return x.goal===goal&&x.session!==session&&Date.now()-x.at<900000&&working(root,x.session)}
        if(dry())throw rest('Another session found no more open work for now',()=>claimable(root,load(root),session)||!dry())
        if(!done){await own();continue}
      }
      const b=load(root),none=stale=>{if(!stale)save(root+'/scouted.json',{at:Date.now(),session,goal});return {covered:true,journey:'No open work within the goal',criteria:[],files:[],queue:[],next:found?.next}}
      if(found)return none()
      const busyFiles=stopped?[...new Set(b.items.filter(theirs).flatMap(i=>i.files||[]))]:undefined
      found=await ask('scout',scouting+(stopped?ahead:'')+(evidence.untested?reading:able)+(paths.length?'':bare)+(team.quiet>0&&team.history?.at(-1)?.outcome==='covered'?deeper:''),{goal,...evidence,...(stopped?{busyFiles}:{}),backlog:b.items.slice(-60).map(i=>i.title+' · '+i.status),needsPerson:asking(b).map(i=>i.title),setAside:b.items.filter(i=>i.status==='aside').slice(-40).map(i=>i.title+' · '+text(i.reason,160))})
      if(stopped)save(root+'/ahead.json',{at:Date.now(),session,goal})
      const list=(Array.isArray(found.items)?found.items:[]).filter(x=>typeof x?.journey==='string'&&x.journey.trim()&&!(evidence.untested&&x.kind==='check')).slice(0,12).map(clean)
      // Measured work that another session is doing or has not shipped is not new.
      // Neither are measurements of code that another session has changed since.
      const stale=evidenceAudits.length>0&&behind(),audits=stale?[]:evidenceAudits.filter(a=>!load(root).items.some(i=>i.lane===a.lane&&(['queued','active'].includes(i.status)||['ready','verified'].includes(i.status)&&owner(i)!==session)))
      if(!list.length&&!audits.length){if(stopped)continue;return none(stale)}
      fs.rmSync(root+'/scouted.json',{force:true})
      change(root,b=>{
        const seen=new Set(b.items.map(i=>i.detail)),ids=new Map()
        const put=x=>{if(x.title&&!ids.has(x.title))ids.set(x.title,b.next);b.items.push({id:b.next++,status:'queued',source:'scout',attempts:0,created:Date.now(),criteria:[],files:[],...x})}
        for(const x of list)if(!seen.has(x.detail)){seen.add(x.detail);put({...x,after:ids.get(x.after),kind:kinds.includes(x.kind)?x.kind:'check'})}
        for(const a of audits)if(!queued(b).some(i=>i.lane===a.lane))put({title:laneTitle(a),detail:a.journey,kind:'improvement',lane:a.lane})
      })
      continue
    }
    if(item.lane||item.criteria.length)break
    const {failures}=attempts(root,item.id)
    const spec=await ask('planner',specifying+(evidence.untested?unrunnable:able)+(paths.length?'':bare),{goal,...evidence,item:{id:item.id,text:item.detail,kind:item.kind},...(item.answers?.length?{answers:item.answers}:{}),...(failures.length?{attempts:failures}:{}),...(item.instructions?{instructions:item.instructions}:{}),backlog:undefined})
    if(text(spec.aside,500)&&item.answers?.length){
      update(root,item.id,{status:'aside',reason:text(spec.aside,500),finished:Date.now()})
      tell('Planner','#'+item.id+' was set aside. '+text(spec.aside,300),{item:item.id})
      continue
    }
    if(spec.impossible||typeof spec.journey!=='string'){
      // The next pass decides what to do about it.
      update(root,item.id,{status:'blocked',reason:String(spec.impossible||'No testable criteria found').slice(0,300),finished:Date.now()})
      continue
    }
    const x=clean(spec)
    // The person's own words stay visible next to the plan.
    item=update(root,item.id,{title:x.title,criteria:x.criteria,files:x.files,route:x.route,unseen:x.unseen,journey:x.detail,kind:kinds.includes(spec.kind)?spec.kind:item.kind})
    // Only now is it known which files it touches.
    if(change(root,b=>{const i=b.items.find(k=>k.id===item.id);if(!i||!clash(root,b,i,session))return;Object.assign(i,{status:'queued',starts:0});return true}))continue
    break
  }}finally{done?.()}
  return {id:item.id,title:item.title,kind:item.kind,journey:item.journey||item.detail,criteria:item.criteria,files:item.files||[],route:item.route,lane:item.lane,...(item.source==='you'?{asked:true}:{}),attempt:(item.tried??item.attempts??0)+1,...(item.instructions?{instructions:item.instructions}:{}),...(item.answers?.length?{answers:item.answers}:{}),...(item.unseen?{unseen:item.unseen}:{}),queue:queued(load(root))}
}
export function advance(root,team,plan,focus,outcome,reason,extra={}){
  team.focus=focus||''
  delete team.queue
  if(plan.lane){
    team.attempts={...team.attempts}
    if(outcome==='verified')delete team.attempts[plan.lane];else team.attempts[plan.lane]=(team.attempts[plan.lane]||0)+1
  }
  return ()=>{
    if(!plan.id)return
    change(root,b=>{
      const item=b.items.find(i=>i.id===plan.id)
      if(!item)return
      Object.assign(item,{starts:0,...extra})
      if(failures.includes(outcome)){
        // One retry with fresh context. After that the Planner decides how to go on.
        item.tried=(item.tried??item.attempts??0)+1
        item.attempts=(item.attempts||0)+1
        item.reason=String(reason||outcome).slice(0,500)
        if(item.attempts<2){item.status='queued';b.items=[...b.items.filter(i=>i!==item),item]}
        else Object.assign(item,{status:'blocked',finished:Date.now()})
      }else Object.assign(item,{status:outcome==='untested'?'ready':outcome==='verified'?item.kind==='feature'||item.unseen?'ready':'verified':'passed',untested:outcome==='untested'?extra.untested:undefined,reason:undefined,finished:Date.now()})
    })
  }
}
