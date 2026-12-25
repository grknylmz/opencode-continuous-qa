import {hash,read,save} from './state.mjs'
import {editable} from './workspace.mjs'

const instruction='Return {"journey":"one specific scenario and exact expected result","files":["implementation file"],"reason":"...","next":"...","priority":["ux","architect","performance"],"covered":false,"backlog":[{"journey":"another scenario, inputs and expected results","files":["implementation file"]}]}. Read the current source, verified history and priority. Select the most important unresolved documented functional defect. Queue ALL other distinct reported functional defects in priority order, one workflow per item. Include repro steps and exact documented assertions for each. List only the product source files needed to repair that one behavior in files. Never bundle unrelated actions. Omit already repaired defects even if the original README still describes them. If none remain, choose one uncovered journey, or set covered true. Never invent requirements.'
export async function planWork(root,team,evidence,ask){
  const file=root+'/plan.json'
  const focus=evidence.focus||''
  const key=hash(JSON.stringify([team.baseline,team.config,team.round,focus,team.patchHash]))
  const old=read(file)
  if(old.key===key&&old.current&&old.starts<3){
    save(file,{...old,starts:old.starts+1})
    return {...old.current,queue:old.queue,resumed:true}
  }
  const queue=team.focus===focus&&old.key!==key?[...(team.queue||[])]:[]
  const item=queue.shift()||await ask('coordinator',instruction,evidence)
  const clean=x=>{
    if(typeof x?.journey!=='string'||!x.journey.trim())return
    const files=Array.isArray(x.files)?x.files.filter(f=>typeof f==='string'&&editable(f)&&evidence.sources.paths.includes(f)):[]
    return {journey:x.journey.slice(0,1200),files:[...new Set(files)]}
  }
  const current=clean(item)
  if(!current)throw Error('Missing testable journey')
  Object.assign(current,{priority:item.priority,reason:item.reason,next:item.next,covered:item.covered===true})
  const seen=new Set([current.journey,...queue.map(x=>x.journey)])
  if(Array.isArray(item.backlog))for(const raw of item.backlog){
    const task=clean(raw)
    if(task&&!seen.has(task.journey)&&queue.length<20){queue.push(task);seen.add(task.journey)}
  }
  save(file,{key,current,queue,starts:1})
  return {...current,queue}
}
export function advance(root,team,plan,focus,outcome){
  team.focus=focus||''
  team.queue=plan.queue
  if(['failed','rejected'].includes(outcome)&&!team.history.slice(-3).some(h=>h.journey===plan.journey&&['failed','rejected'].includes(h.outcome))){
    team.queue.push({journey:plan.journey,files:plan.files})
  }
  // The committed team state owns the next queue. A leftover checkpoint is invalid on the next round.
  return ()=>save(root+'/plan.json',{queue:team.queue})
}
