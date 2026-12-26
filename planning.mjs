import {editable} from './workspace.mjs'
import {targets} from './metrics.mjs'
import {local} from './web.mjs'
import {change,load,newGoal,queued,take,title,update} from './backlog.mjs'

const shape='{"title":"short name under 80 characters","kind":"bug","journey":"one specific scenario with inputs and exact expected result","criteria":["observable acceptance criterion"],"files":["implementation file"],"route":"/start-page"}'
const scouting='Return {"items":['+shape+'],"covered":false,"next":"..."}. You fill the backlog of a software factory. One item is built and verified at a time, in the order you give. Read the goal, the current source and the history. Kinds are feature, bug, improvement and check. If the goal asks for something new, split it into small features that each work on their own, in build order. Use feature only for what the goal asks for. Never invent features. A bug is documented or visible wrong behavior. A check exercises a user journey that may reveal a defect. Return up to 12 distinct items, most valuable first, one workflow each. Give 1 to 6 criteria per item that a browser or command-line test can observe. Cover main functions first, then error recovery, editing, deletion, navigation and unusual input. Consider visualIssues from earlier screenshots. Do not repeat items from explored, backlog or needsPerson, or defects that are already repaired. List only product source files needed for that item. Omit route if it is the start page. Never include technical audits. The factory schedules measured usability, architecture and performance work itself. Set covered true with no items only when nothing meaningful within the goal is left.'
const deeper=' You reported full coverage before. Look deeper within the same goal. Consider recovery after errors, empty and very long input, special characters, double submission, keyboard use, reload and back navigation, state after leaving and returning, narrow screens and boundary values.'
const specifying='Return {"title":"short name under 80 characters","kind":"feature","journey":"the main scenario with inputs and exact expected result","criteria":["observable acceptance criterion"],"files":["implementation file"],"route":"/start-page"}. A person added this item to the backlog of a software factory. Turn it into 1 to 6 acceptance criteria that a browser or command-line test can observe. Keep its meaning. Add nothing that was not asked for. Name the visible labels of new controls exactly, because the test is written before the code. Kind is feature for something new, bug for wrong behavior, improvement for a better version of something that exists, or check if the person wants something verified. List the source files that will most likely change or show how similar parts are built. Omit route if it is the start page. If it cannot be built or tested here, for example because it needs a database migration, credentials or an external system, return {"impossible":"reason in one sentence"}.'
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

export async function planWork(root,team,evidence,ask){
  const goal=evidence.focus||''
  newGoal(root,goal)
  const metrics=evidence.assessment?.metrics||{},paths=evidence.sources?.paths||[]
  const wanted=team.lanesOff?[]:evidence.lanes
  const audits=technicalTasks(metrics).filter(a=>(!wanted||wanted.includes(a.lane))&&(team.attempts?.[a.lane]||0)<2)
  // Measured work that another item already solved leaves the backlog.
  change(root,b=>{b.items=b.items.filter(i=>!(i.lane&&i.status==='queued'&&!audits.some(a=>a.lane===i.lane)))})
  const clean=x=>({title:typeof x.title==='string'&&x.title.trim()?x.title.slice(0,90):title(x.journey),kind:x.kind,detail:String(x.journey).slice(0,4000),
    criteria:Array.isArray(x.criteria)&&x.criteria.length?x.criteria.filter(c=>typeof c==='string'):[String(x.journey).slice(0,1200)],
    files:[...new Set((Array.isArray(x.files)?x.files:[]).filter(f=>typeof f==='string'&&editable(f)&&paths.includes(f)))],...(local(x.route)?{route:x.route}:{})})
  if(evidence.baselineSuite?.status==='failed'){
    const name='Repair the failing project tests',b=load(root)
    if(b.items.some(i=>i.title===name&&i.status==='blocked'))throw Error('The project tests fail and the factory could not repair them. Fix them, then retry the item')
    // Nothing can be verified on top of a failing suite, so it goes first.
    if(!b.items.some(i=>i.title===name&&['active','queued'].includes(i.status)))change(root,b=>{
      for(const i of b.items)if(i.status==='active')i.status='queued'
      b.items.unshift({id:b.next++,title:name,detail:'The project tests must pass',kind:'bug',status:'queued',source:'scout',criteria:['All project tests pass'],files:[],attempts:0,created:Date.now()})
    })
  }
  let item=take(root)
  if(!item){
    const b=load(root)
    const found=await ask('scout',scouting+(team.quiet>0&&team.history?.at(-1)?.outcome==='covered'?deeper:''),{goal,...evidence,backlog:b.items.slice(-60).map(i=>i.title+' · '+i.status),needsPerson:b.items.filter(i=>i.status==='blocked').map(i=>i.title)})
    const list=(Array.isArray(found.items)?found.items:[]).filter(x=>typeof x?.journey==='string'&&x.journey.trim()).slice(0,12).map(clean)
    if(!list.length&&!audits.length)return {covered:true,journey:'No open work within the goal',criteria:[],files:[],queue:[],next:found.next}
    change(root,b=>{
      const seen=new Set(b.items.filter(i=>i.status!=='blocked').map(i=>i.detail))
      const put=x=>{b.items.push({id:b.next++,status:'queued',source:'scout',attempts:0,created:Date.now(),criteria:[],files:[],...x})}
      for(const x of list)if(!seen.has(x.detail)){seen.add(x.detail);put({...x,kind:['feature','bug','improvement','check'].includes(x.kind)?x.kind:'check'})}
      for(const a of audits)if(!queued(b).some(i=>i.lane===a.lane))put({title:laneTitle(a),detail:a.journey,kind:'improvement',lane:a.lane})
    })
    item=take(root)
    if(!item)return {covered:true,journey:'No open work within the goal',criteria:[],files:[],queue:[],next:found.next}
  }
  if(!item.lane&&!item.criteria.length){
    const spec=await ask('planner',specifying,{goal,...evidence,item:{id:item.id,text:item.detail,kind:item.kind},backlog:undefined})
    if(spec.impossible||typeof spec.journey!=='string'){
      const reason=String(spec.impossible||'No testable criteria found').slice(0,300)
      update(root,item.id,{status:'blocked',reason,finished:Date.now()})
      throw Error('#'+item.id+' needs you. '+reason)
    }
    const x=clean(spec)
    // The person's own words stay visible next to the plan.
    item=update(root,item.id,{title:x.title,criteria:x.criteria,files:x.files,route:x.route,journey:x.detail,kind:['feature','bug','improvement','check'].includes(spec.kind)?spec.kind:item.kind})
  }
  return {id:item.id,title:item.title,kind:item.kind,journey:item.journey||item.detail,criteria:item.criteria,files:item.files||[],route:item.route,lane:item.lane,attempt:(item.attempts||0)+1,queue:queued(load(root))}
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
        // One retry with fresh context. After that a person decides.
        item.attempts=(item.attempts||0)+1
        item.reason=String(reason||outcome).slice(0,500)
        if(item.attempts<2){item.status='queued';b.items=[...b.items.filter(i=>i!==item),item]}
        else Object.assign(item,{status:'blocked',finished:Date.now()})
      }else Object.assign(item,{status:outcome==='verified'?item.kind==='feature'?'ready':'verified':'passed',reason:undefined,finished:Date.now()})
    })
  }
}
