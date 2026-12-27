import {hash,read,save} from './state.mjs'
import {locked,seat} from './sessions.mjs'
import {caseKey} from './lab.mjs'
import {trimBank} from './engineering.mjs'

// The saved tests of all sessions. A session takes over what others added or
// retired since its last look. Its own tests go to the others only once the
// work they check is shipped, because they fail everywhere else.
const keys=list=>list.map(caseKey)
export function share(root,team,{session=1,push=false,focus,limit=24,checked}={}){
  locked(root+'/bank.lock',()=>{
    const file=root+'/bank.json'
    let bank=read(file,null)
    if(bank?.config!==team.config){
      bank={config:team.config,tests:[]};team.shared=[]
      const first=read(root+'/team.json')
      // Before the first exchange the tests are still with session 1.
      if(session>1&&first.config===team.config&&!read(seat(root)+'/delivery.json').commits)Object.assign(bank,{tests:first.tests||[],scope:first.scope})
    }
    const before=new Set(team.shared||[]),own=new Map((team.tests||[]).map(t=>[caseKey(t),t])),known=new Set(keys(bank.tests))
    const added=[...own].filter(([k])=>!before.has(k)&&!known.has(k)).map(x=>x[1])
    const rest=bank.tests.filter(t=>!before.has(caseKey(t))||own.has(caseKey(t))).map(t=>own.get(caseKey(t))||t)
    if(push)bank.tests=trimBank([...added,...rest],limit)
    team.tests=push?bank.tests:[...added,...rest]
    team.testHash=hash(JSON.stringify(team.tests))
    team.shared=keys(bank.tests)
    if(team.scope?.focus===focus)bank.scope=team.scope
    else if(bank.scope?.focus===focus)team.scope=bank.scope
    if(checked)bank.checked=checked
    save(file,bank)
    // The state another session shipped has just passed every check.
    team.passed=bank.checked
  })
  return team
}
