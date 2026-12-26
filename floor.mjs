import fs from 'node:fs'
import path from 'node:path'
import {home,inspect,read} from './state.mjs'
import {load} from './backlog.mjs'
import {entries} from './feed.mjs'
import {roster} from './activity.mjs'

// Text the agents are writing at this moment, collected by the server plugin.
export const live=new Map()
export const watched=new Set()
const brief=i=>({id:i.id,title:i.title,kind:i.kind,status:i.status,source:i.source,lane:i.lane,attempts:i.attempts,reason:i.reason,summary:i.summary,files:(i.files||[]).slice(0,12),finished:i.finished,shipped:i.shipped,target:i.target,commit:i.commit?.slice(0,8)})
export function snapshot(dir,itemId){
  const s=inspect(dir),root=home(dir),floor=read(root+'/floor.json'),b=load(root),log=entries(root).slice(-700)
  const running=s.mode==='team'&&s.live
  watched.clear();for(const a of Object.values(floor.agents||{}))if(a.state==='working'&&a.session)watched.add(a.session)
  const agents={}
  for(const id of roster){
    const a=floor.agents?.[id]||{state:'idle'},own=log.filter(e=>e.who.toLowerCase()===id)
    agents[id]={...a,state:!running&&a.state==='working'?'idle':a.state,live:running&&a.state==='working'&&live.get(a.session)||undefined,log:own.slice(-40).map(({at,text,kind,item})=>({at,text,kind,item}))}
  }
  agents.factory={state:'idle',log:log.filter(e=>e.who==='Factory'||e.end).slice(-40).map(({at,text,kind,item})=>({at,text,kind,item}))}
  const by=x=>b.items.filter(i=>x.includes(i.status)),recent=(x,n)=>by(x).sort((p,q)=>(q.shipped||q.finished||0)-(p.shipped||p.finished||0)).slice(0,n).map(brief)
  const chosen=itemId&&b.items.find(i=>i.id===Number(itemId)),folder=chosen&&root+'/evidence/'+chosen.id
  return {now:Date.now(),project:path.basename(dir),directory:dir,mode:s.mode,live:!!s.live,running,phase:s.phase,detail:s.detail,nextRun:s.nextRun,model:s.model,goal:s.focus,round:s.round,calls:s.calls,totalCalls:s.totalCalls,tests:s.bank||0,finishing:s.finishing,
    item:running||floor.item?floor.item:undefined,station:floor.station,since:floor.since,stations:floor.stations||{},rework:floor.rework||0,agents,
    log:log.filter(e=>e.kind!=='thought').slice(-60).map(({at,who,text,end,item})=>({at,who,text,end,item})),
    backlog:by(['queued']).map(brief),ready:by(['ready','verified']).map(brief),needs:recent(['blocked'],60),shipped:recent(['shipped'],60),passed:recent(['passed'],60),
    counts:{shipped:by(['shipped']).length,backlog:by(['queued']).length,needs:by(['blocked']).length,ready:by(['ready']).length,passed:by(['passed']).length},
    delivery:s.delivery&&{branch:s.delivery.branch,target:s.delivery.target,waiting:s.delivery.waiting},requireFocus:s.requireFocus,request:s.request,
    selected:chosen?{...brief(chosen),detail:chosen.detail,criteria:chosen.criteria,test:chosen.test,shots:fs.existsSync(folder)?['before','after','before-phone','after-phone'].filter(n=>fs.existsSync(folder+'/'+n+'.png')):[],
      patch:fs.existsSync(folder+'/change.patch')?fs.readFileSync(folder+'/change.patch','utf8').slice(0,16000):undefined,log:log.filter(e=>e.item===chosen.id&&e.kind!=='thought').slice(-80).map(({at,who,text})=>({at,who,text}))}:undefined}
}
export function shot(dir,id,name){
  if(!Number.isInteger(Number(id))||!['before','after','before-phone','after-phone'].includes(name))throw Error('Unknown screenshot')
  return fs.readFileSync(home(dir)+'/evidence/'+Number(id)+'/'+name+'.png')
}
