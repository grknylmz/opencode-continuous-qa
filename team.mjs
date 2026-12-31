import {execFile} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {control,home,inspect} from './state.mjs'
import {asking,load,stuck} from './backlog.mjs'

const running=s=>s.mode==='team'||s.live
// One command starts the team, changes its focus, or resumes a paused run.
export async function startTeam(dir,{model,focus,owner}){
  focus=String(focus||'').trim()
  let s=inspect(dir)
  if(!focus){
    if(s.mode==='paused'&&s.model){control(dir,{action:'resume',owner});return {result:'resumed',model:s.model,focus:s.focus}}
    if(running(s))return {result:'running',model:s.model,focus:s.focus}
    throw Error('Add a goal, for example /factory chat and workspaces must work without errors')
  }
  // Validate before stopping a run that works.
  if(!model)throw Error('Pick a model in this session, then run /factory again')
  if(focus.length>2000)throw Error('Shorten the goal to 2000 characters')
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
  const s=inspect(dir),b=load(home(dir)),by=x=>b.items.filter(i=>i.status===x)
  if(!s.model||s.mode==='off')return 'The factory has not been started in this project. Start it with /factory and a goal.'
  const mode=s.mode==='team'?s.live?'running':'starting or waiting for Desktop':s.mode,list=(x,n=5)=>x.slice(0,n).map(i=>'#'+i.id+' '+i.title).join(' | ')
  const seats=s.sessions,name=x=>'Session '+x.n+': '+(x.live?(x.phase||'starting')+' · '+String(x.detail||'').slice(0,160):x.refused||'not running')
  return ['Factory: '+mode,'Goal: '+s.focus,'Model: '+s.model,
    by('active').length&&'In production: '+list(by('active')),
    ...(seats.open.length>1?seats.open.map(name):[s.phase&&'Now: '+s.phase+' · '+String(s.detail||'').slice(0,400)]),
    s.nextRun&&new Date(s.nextRun)>new Date()&&'Next attempt: '+new Date(s.nextRun).toLocaleTimeString(),
    'Backlog: '+by('queued').length+(by('queued').length?'. Next: '+list(by('queued'),3):''),
    'Shipped: '+by('shipped').length+(by('shipped').length?'. Latest: '+list(by('shipped').sort((x,y)=>y.shipped-x.shipped),3):''),
    by('ready').length&&'Waiting for your Ship: '+list(by('ready')),
    ...new Set(seats.open.map(x=>x.waiting)),
    ...asking(b).slice(0,5).map(i=>'Needs your answer in the Software Factory panel: #'+i.id+' '+i.title+'. '+i.question.text+' Options: '+i.question.options.map(o=>o+(o===i.question.recommended?' (recommended)':'')).join(' | ')),
    stuck(b).length&&'The Planner decides how to go on: '+list(stuck(b)),
    by('aside').length&&'Set aside: '+by('aside').slice(-5).map(i=>'#'+i.id+' '+i.title+' ('+String(i.reason).slice(0,160)+')').join(' | '),
    s.calls+' model calls today'].filter(Boolean).join('\n')
}
export const modelRef=m=>m.providerID+'/'+m.id+(m.variant?'#'+m.variant:'')
export function parseModel(text){
  const m=/^([^/#\s]+)\/([^#\s]+)(?:#([^#\s]+))?$/.exec(String(text||'').trim())
  if(!m)throw Error('Write the model as provider/model')
  return {providerID:m[1],id:m[2],...(m[3]?{variant:m[3]}:{})}
}
// OpenCode before 2.6 has forms on its server but does not give them to plugins.
export function serverForms(cli,cwd){
  const call=(...args)=>new Promise((resolve,reject)=>execFile(cli,['api',...args],{cwd,timeout:20000},(error,out,err)=>{
    if(error)return reject(Error('OpenCode could not ask in the chat. '+(String(err||out).trim().slice(0,200)||error.message)))
    try{resolve(JSON.parse(out).data)}catch{reject(Error('OpenCode gave no usable answer to a form request'))}
  }))
  return {
    create:({sessionID,...form})=>call('post','/api/session/'+sessionID+'/form','--data',JSON.stringify(form)),
    get:({sessionID,formID})=>call('get','/api/session/'+sessionID+'/form/'+formID)
  }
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
