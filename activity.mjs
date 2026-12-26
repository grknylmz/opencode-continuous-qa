import {read,save} from './state.mjs'

// What each station and agent is doing right now, for the factory floor.
export const stations=['plan','test','build','inspect','approve','ship']
export const roster=['scout','planner','designer','builder','tester','inspector','verifier','shipper','ux','architect','performance']
const station={Scout:'plan',Planner:'plan',Planning:'plan',Designer:'test',Reproduce:'test',Triage:'test','Visual review':'test',Builder:'build',Ux:'build',Architect:'build',Performance:'build',Revising:'build',Checking:'inspect',Validation:'inspect',Verifier:'approve',Finishing:'ship','Resolving conflict':'ship',Merged:'ship'}
export function createActivity(root){
  const file=root+'/floor.json'
  let s={agents:{},stations:{}},timer
  const old=read(file)
  for(const r of roster){const a=old.agents?.[r];s.agents[r]={state:'idle',last:a?.last,calls:a?.calls||0}}
  const flush=()=>{clearTimeout(timer);timer=undefined;try{save(file,{...s,at:Date.now()})}catch(e){console.error('floor',e.message)}}
  // Steps can change many times a second. The panel reads about once a second.
  const later=()=>{timer??=setTimeout(flush,150);timer.unref?.()}
  const enter=name=>{
    if(!name||s.station===name)return
    const now=Date.now(),from=stations.indexOf(s.station),to=stations.indexOf(name)
    if(s.station)Object.assign(s.stations[s.station]??={},{state:'done',ms:(s.stations[s.station]?.ms||0)+now-(s.since||now)})
    // Going back means the item was sent back for rework.
    if(from>to&&s.item){s.rework=(s.rework||0)+1;for(const x of stations.slice(to+1))if(s.stations[x])s.stations[x].state='again'}
    Object.assign(s,{station:name,since:now});(s.stations[name]??={ms:0}).state='active'
  }
  return {
    item(item){
      s={...s,item:item?.id?{id:item.id,title:item.title,kind:item.kind,criteria:item.criteria,attempt:item.attempt}:undefined,rework:0}
      flush()
    },
    begin(){s={...s,item:undefined,station:undefined,since:undefined,stations:{},rework:0};for(const a of Object.values(s.agents))if(a.state!=='working')Object.assign(a,{state:'idle',text:undefined});flush()},
    phase(phase){enter(station[phase]);later()},
    agent(role,x){
      const a=s.agents[role]
      if(!a)return
      if(x.state==='working'&&a.state!=='working')Object.assign(a,{since:Date.now(),steps:undefined,step:undefined,session:undefined})
      if(x.state&&x.state!=='working'&&a.state==='working')a.ms=Date.now()-a.since
      if(x.call)a.calls=(a.calls||0)+1
      delete x.call
      Object.assign(a,x);if(x.text)a.last=x.text
      x.state?flush():later()
    },
    stop(){for(const a of Object.values(s.agents))if(a.state==='working')a.state='idle';flush()},
    get:()=>s
  }
}
