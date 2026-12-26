import {setTimeout as wait} from 'node:timers/promises'
import {control,inspect} from './state.mjs'

const running=s=>['team','desktop'].includes(s.mode)||s.live
// One command starts the team, changes its focus, or resumes a paused run.
export async function startTeam(dir,{model,focus,owner}){
  focus=String(focus||'').trim()
  let s=inspect(dir)
  if(!focus){
    if(s.mode==='paused'&&s.model){control(dir,{action:'resume',owner});return {result:'resumed',model:s.model,focus:s.focus}}
    if(running(s))return {result:'running',model:s.model,focus:s.focus}
    throw Error('Add what the team should focus on, for example /qa-live chat and workspaces must work without errors')
  }
  // Validate before stopping a run that works.
  if(!model)throw Error('Pick a model in this session, then run /qa-live again')
  if(focus.length>2000)throw Error('Shorten the focus to 2000 characters')
  if(running(s)&&s.mode==='team'&&s.focus===focus&&s.model===model)return {result:'running',model,focus}
  const replaced=running(s)
  if(replaced){
    control(dir,{action:'stop'})
    for(let i=0;i<100&&(s=inspect(dir)).live;i++)await wait(200)
    if(s.live)throw Error('The previous run is still stopping. Run the command again in a moment')
  }
  control(dir,{action:'team',model,focus,owner})
  return {result:replaced?'restarted':'started',model,focus}
}
export function describeTeam(dir){
  const s=inspect(dir)
  if(!s.model||s.mode==='off')return 'No team has been started in this project. Start one with /qa-live and a focus.'
  const d=s.delivery,mode=s.mode==='team'?s.live?'running':'starting or waiting for Desktop':s.mode
  return ['Team: '+mode,'Focus: '+s.focus,'Model: '+s.model,
    s.phase&&'Now: '+s.phase+' · '+String(s.detail||'').slice(0,400),
    s.nextRun&&new Date(s.nextRun)>new Date()&&'Next attempt: '+new Date(s.nextRun).toLocaleTimeString(),
    s.round&&'Round: '+s.round+', '+(s.bank||0)+' saved tests, '+(s.queue?.length||0)+' tasks queued, '+s.calls+' model calls today',
    d&&'Fixes: '+d.commits+' on '+d.branch+', not merged yet'+(d.waiting?'. '+d.waiting:''),
    d?.merges.length&&'Merged into local '+d.target+': '+d.merges.reduce((n,m)=>n+(m.commits||0),0),
    s.unresolved?.length&&'Unresolved: '+s.unresolved.slice(-5).map(u=>u.journey.slice(0,120)).join(' | ')].filter(Boolean).join('\n')
}

export const modelRef=m=>m.providerID+'/'+m.id+(m.variant?'#'+m.variant:'')
export function parseModel(text){
  const m=/^([^/#\s]+)\/([^#\s]+)(?:#([^#\s]+))?$/.exec(String(text||'').trim())
  if(!m)throw Error('Write the model as provider/model')
  return {providerID:m[1],id:m[2],...(m[3]?{variant:m[3]}:{})}
}
// Desktop stores a picked model on the session only with its first normal
// prompt. Until then only the window knows it, so each window reports it here.
export function createPicks(){
  const picks=new Map()
  return {
    set(session,model){picks.delete(session||'');picks.set(session||'',{model,at:Date.now()});while(picks.size>50)picks.delete(picks.keys().next().value)},
    list:()=>Object.fromEntries(picks),
    async find(session,ms=4000){
      const since=Date.now(),fresh=(k,after)=>{const p=picks.get(k);return p&&p.at>=after?p.model:undefined}
      // A new session was a draft a moment ago. Skip the wait if no window reports.
      if(![...picks.values()].some(p=>p.at>since-15000))return
      while(Date.now()-since<ms){const m=fresh(session,since+1);if(m)return m;await wait(100)}
      return fresh(session,since-15000)||fresh('',since-15000)
    }
  }
}
