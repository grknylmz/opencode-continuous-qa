import {hash,read,save} from './state.mjs'
import {editable} from './workspace.mjs'
import {targets} from './metrics.mjs'
import {local} from './web.mjs'

const instruction='Return {"journey":"one specific scenario and exact expected result","files":["implementation file"],"reason":"...","next":"...","priority":["ux","architect","performance"],"covered":false,"backlog":[{"journey":"another scenario, inputs and expected results","files":["implementation file"]}]}. Read the current source, verified history and priority. Select the most important unresolved documented functional defect. Queue ALL other distinct reported functional defects in priority order, one workflow per item. Include repro steps and exact documented assertions for each. List only the product source files needed to repair that one behavior in files. Never bundle unrelated actions. Omit already repaired defects even if the original README still describes them. The runner separately schedules measured usability, architecture and performance work. Exclude technical audits from journeys and backlog. Every journey must serve the user focus in the input. If no documented defect remains, choose the most valuable uncovered user journey within that focus and fill the backlog with up to 12 further distinct ones. Cover the main functions first, then error recovery, editing, deletion, navigation and unusual input, or set covered true when every meaningful journey in it is already in explored. Consider visualIssues from earlier screenshots. Skip unresolved tasks. If the page to test differs from the start page, add "route":"/path" to the journey and to each backlog item. Never invent requirements.'
const deeper=' You reported full coverage before. Look deeper within the same focus and return a new journey with covered false. Consider recovery after errors, empty and very long input, special characters, repeated or double submission, keyboard use, reload and back navigation, state after leaving and returning, narrow screens and boundary values.'
const failures=['failed','rejected','blocked']

const specialists=['ux','architect','performance']
export function technicalTasks(metrics,priority){
  const order=[...new Set([...(Array.isArray(priority)?priority:[]),...specialists])]
  return order.filter(r=>specialists.includes(r)).flatMap(lane=>{
    const keys=targets(lane,metrics).filter(k=>!['scriptBytes','benchmark'].includes(k))
    return keys.length?[{lane,files:[],journey:'Improve '+keys.join(', ')+' and preserve tested behavior'}]:[]
  })
}
function auditLane(item){
  if(specialists.includes(item.lane))return item.lane
  const s=item.journey
  if(/horizontal (scroll|overflow)|accessible name|aria-label|viewport (width|overflow)|mobile (width|overflow|layout)/i.test(s))return 'ux'
  if(/(?:repeated|redundant) dom|dom (replacements?|writes)|blocking scripts?|startup (time|work)|parser.block/i.test(s))return 'performance'
  if(/duplicate (logic|function|bod)|import cycle|cyclomatic|exported functions?|export signatures?|public api compatibility/i.test(s))return 'architect'
}
export async function planWork(root,team,evidence,ask){
  const file=root+'/plan.json'
  const focus=evidence.focus||''
  const key=hash(JSON.stringify([team.baseline,team.config,team.round,focus,team.patchHash]))
  const old=read(file)
  if(old.key===key&&old.current&&old.starts<3){
    save(file,{...old,starts:old.starts+1})
    return {...old.current,queue:old.queue,resumed:true}
  }
  const metrics=evidence.assessment?.metrics||{}
  const pending=team.focus===focus&&old.key!==key?[...(team.queue||[])]:[]
  // Resume unresolved measurements directly. A prior audit may have solved
  // more than one problem, so reconcile pending lanes against the new baseline.
  const remaining=technicalTasks(metrics).filter(a=>(!evidence.lanes||evidence.lanes.includes(a.lane))&&(team.attempts?.['lane:'+a.lane]||0)<2)
  const next=pending.find(x=>!x.lane||remaining.some(a=>a.lane===x.lane))
  if(next)pending.splice(pending.indexOf(next),1)
  const item=next||await ask('coordinator',instruction+(team.quiet>0&&team.history.at(-1)?.outcome==='covered'?deeper:''),evidence)
  const clean=x=>{
    if(typeof x?.journey!=='string'||!x.journey.trim())return
    const files=Array.isArray(x.files)?x.files.filter(f=>typeof f==='string'&&editable(f)&&evidence.sources.paths.includes(f)):[]
    return {journey:x.journey.slice(0,1200),files:[...new Set(files)],...(local(x.route)?{route:x.route}:{})}
  }
  let current=clean(item)
  if(!current)throw Error('Missing testable journey')
  Object.assign(current,{priority:item.priority,reason:item.reason,next:item.next,covered:item.covered===true})
  const audits=technicalTasks(metrics,item.priority).filter(a=>(!evidence.lanes||evidence.lanes.includes(a.lane))&&(team.attempts?.['lane:'+a.lane]||0)<2)
  const selected=audits.find(x=>x.lane===auditLane(item))||((item.covered||auditLane(item))&&audits[0])
  if(selected)current=selected
  const seen=new Set([current.journey])
  const queue=[]
  for(const raw of [...pending,...(Array.isArray(item.backlog)?item.backlog:[])]){
    const task=clean(raw)
    if(!task||raw.lane||auditLane(raw)||seen.has(task.journey)||queue.length>=20)continue
    queue.push(task);seen.add(task.journey)
  }
  for(const task of audits)if(task.lane!==current.lane)queue.push(task)
  save(file,{key,current,queue,starts:1})
  return {...current,queue}
}
export function advance(root,team,plan,focus,outcome,reason){
  team.focus=focus||''
  team.queue=[...plan.queue]
  const attempts=team.attempts={...team.attempts},key=plan.lane?'lane:'+plan.lane:plan.journey
  const task={journey:plan.journey,files:plan.lane?[]:plan.files,lane:plan.lane,route:plan.route}
  if(outcome==='verified')delete attempts[key]
  else if(failures.includes(outcome)||plan.lane&&outcome==='passed'){
    // One later retry with fresh context. After that, report it and move on.
    attempts[key]=(attempts[key]||0)+1
    const queued=team.queue.some(x=>plan.lane?x.lane===plan.lane:x.journey===plan.journey)
    if(attempts[key]<2){if(!queued)team.queue.push(task)}
    else if(failures.includes(outcome))team.unresolved=[...(team.unresolved||[]),{journey:plan.journey.slice(0,300),reason:String(reason||outcome).slice(0,300)}].slice(-40)
  }
  return ()=>save(root+'/plan.json',{queue:team.queue})
}
