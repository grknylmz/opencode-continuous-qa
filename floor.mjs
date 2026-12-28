import fs from 'node:fs'
import path from 'node:path'
import {home,inspect,read} from './state.mjs'
import {asking,load,stuck,waits} from './backlog.mjs'
import {seat} from './sessions.mjs'
import {entries} from './feed.mjs'
import {roster} from './activity.mjs'
import {dropped,limit,patchOf,picture,record,report,timeline} from './record.mjs'

// Text the agents are writing at this moment, collected by the server plugin.
export const live=new Map()
export const watched=new Set()
const brief=i=>({id:i.id,title:i.title,kind:i.kind,status:i.status,source:i.source,lane:i.lane,attempts:i.attempts,reason:i.reason,tried:i.tried,question:i.question,suite:i.suite,untested:i.untested,summary:i.summary,files:(i.files||[]).slice(0,12),finished:i.finished,shipped:i.shipped,target:i.target,commit:i.commit?.slice(0,8)})
// One item with everything that is known about it. A long change comes in full
// only when a person asks for it, and only the chosen attempt has its details.
function open(root,items,item,{attempt,full}={}){
  const r=record(root,item),shown=r.attempts.find(a=>a.n===Number(attempt))||r.attempts.at(-1),most=full?5000:400
  const lines=shown?.patch?patchOf(root,item.id,shown.n)?.trimEnd().split('\n'):undefined
  return {...brief(item),...r.item,commit:item.commit?.slice(0,8),test:item.test,dropped:dropped(items,item),attempts:r.attempts.map(a=>a===shown?a:{n:a.n,outcome:a.outcome,started:a.started,finished:a.finished}),attempt:shown?.n,
    patch:lines?.slice(0,most).join('\n'),more:lines&&Math.max(0,lines.length-most),full:!!full}
}
export function snapshot(dir,itemId,view){
  const all=inspect(dir),root=home(dir),b=load(root),feed=entries(root).slice(-700),team=all.mode==='team'
  const floors=new Map(all.sessions.open.map(x=>[x.n,read(seat(root,x.n)+'/floor.json')]))
  // The panel shows one session in full and the others in a line each.
  const own=all.sessions.open.find(x=>x.n===Number(view?.seat))||all.sessions.open[0],floor=floors.get(own.n)
  const s=own.n>1?{...all,live:own.live,phase:own.phase,detail:own.refused||own.detail,trouble:own.trouble,nextRun:own.nextRun,round:own.round}:all
  const log=feed.filter(e=>(e.session||1)===own.n),running=team&&!!s.live
  const busy=f=>Object.entries(f.agents||{}).filter(([,a])=>a.state==='working')
  watched.clear();for(const f of floors.values())for(const [,a] of busy(f))if(a.session)watched.add(a.session)
  const agents={}
  for(const id of roster){
    const a=floor.agents?.[id]||{state:'idle'},said=log.filter(e=>e.who.toLowerCase()===id)
    agents[id]={...a,state:!running&&a.state==='working'?'idle':a.state,live:running&&a.state==='working'&&live.get(a.session)||undefined,log:said.slice(-40).map(({at,text,kind,item})=>({at,text,kind,item}))}
  }
  agents.factory={state:'idle',log:log.filter(e=>e.who==='Factory'||e.end).slice(-40).map(({at,text,kind,item})=>({at,text,kind,item}))}
  const by=x=>b.items.filter(i=>x.includes(i.status)),recent=(x,n)=>by(x).sort((p,q)=>(q.shipped||q.finished||0)-(p.shipped||p.finished||0)).slice(0,n).map(brief)
  // Why an item does not start yet, as far as the running sessions are concerned.
  const up=all.sessions.open.filter(x=>team&&x.live&&!x.ending).map(x=>x.n),refused=all.sessions.open.find(x=>x.refused)?.refused
  const plan=i=>({...brief(i),together:i.together,waits:up.length?waits(root,b,i,up)||(i.together?refused||'Starts when a session is free':undefined):undefined})
  const chosen=itemId&&b.items.find(i=>i.id===Number(itemId))
  return {now:Date.now(),project:path.basename(dir),directory:dir,mode:s.mode,live:!!s.live,running,phase:s.phase,detail:s.detail,trouble:s.trouble,untested:s.untested,setup:s.setup,nextRun:s.nextRun,model:s.model,goal:s.focus,round:s.round,calls:s.calls,totalCalls:s.totalCalls,tests:s.bank||0,finishing:s.finishing,
    item:running||floor.item?floor.item:undefined,station:floor.station,since:floor.since,stations:floor.stations||{},rework:floor.rework||0,agents,
    seat:own.n,seats:{count:all.sessions.count,most:all.sessions.most,open:all.sessions.open.map(x=>{
      const f=floors.get(x.n),on=team&&x.live,work=on?busy(f):[]
      // The browser check runs beside the agent that asked for it, so that agent comes first.
      const [id,a]=work.find(([id])=>id!=='tester')||work[0]||[]
      return {n:x.n,live:on,phase:x.phase,detail:x.detail,refused:x.refused,ending:x.ending,trouble:!!x.trouble,item:on&&f.item?{id:f.item.id,title:f.item.title}:undefined,station:on?f.station:undefined,since:on?f.since:undefined,agents:work.map(([id])=>id),
        rework:on&&f.rework||0,kind:on?f.item?.kind:undefined,attempt:on?f.item?.attempt:undefined,held:all.mode==='paused'&&f.item?{id:f.item.id,title:f.item.title}:undefined,
        problem:on?x.trouble?.text:undefined,agent:id?{id,text:a.text,since:a.since,step:a.step,steps:a.steps,live:live.get(a.session)}:undefined,
        lines:on&&f.item?feed.filter(e=>(e.session||1)===x.n&&e.item===f.item.id&&e.kind!=='thought'&&!e.end).slice(-3).map(({at,who,text})=>({at,who,text})):[]}
    })},
    log:log.filter(e=>e.kind!=='thought').slice(-60).map(({at,who,text,end,item})=>({at,who,text,end,item})),
    backlog:by(['queued']).map(plan),ready:by(['ready','verified']).map(brief),needs:asking(b).map(brief),deciding:stuck(b).map(brief),aside:recent(['aside'],60),shipped:recent(['shipped'],60),passed:recent(['passed'],60),
    counts:{shipped:by(['shipped']).length,backlog:by(['queued']).length,needs:asking(b).length,aside:by(['aside']).length,ready:by(['ready']).length,passed:by(['passed']).length},
    delivery:s.delivery&&{branch:s.delivery.branch,target:s.delivery.target,waiting:all.sessions.open.find(x=>x.waiting)?.waiting},requireFocus:s.requireFocus,request:s.request,
    history:{limit,items:timeline(root,b.items)},
    selected:chosen?open(root,b.items,chosen,view):undefined}
}
export const shot=(dir,id,n,name)=>picture(home(dir),id,n,name)
export function exported(dir,id){
  const root=home(dir),item=load(root).items.find(i=>i.id===Number(id))
  if(!item)throw Error('No backlog item #'+id)
  return report(root,item,path.basename(dir))
}
