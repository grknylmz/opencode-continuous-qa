import fs from 'node:fs'
import {control,home,read,save} from './state.mjs'
import {count,locked,most,owner,working} from './sessions.mjs'

// The backlog is shared by the running factory, the commands and the panel.
// Every change goes through a short lock, so none of them overwrites another.
const kinds=['feature','bug','improvement','check']
const file=root=>root+'/backlog.json'
const clip=(s,n)=>String(s??'').replace(/\s+/g,' ').trim().slice(0,n)
export function title(text){
  const s=clip(text,400),end=s.search(/[.!?](\s|$)/),t=end>12?s.slice(0,end):s
  return t.length>90?t.slice(0,89).replace(/\s+\S*$/,'')+'…':t
}
function empty(root){
  // Work queued by earlier versions moves into the backlog once.
  const team=read(root+'/team.json'),b={next:1,goal:team.focus||'',items:[]}
  for(const q of team.queue||[])push(b,{detail:q.journey,files:q.files,route:q.route,lane:q.lane,kind:q.lane?'improvement':'check',source:'scout',criteria:q.lane?[]:[clip(q.journey,1200)]})
  for(const u of team.unresolved||[])Object.assign(push(b,{detail:u.journey,kind:'check',source:'scout'}),{status:'blocked',reason:u.reason,finished:Date.now()})
  return b
}
// What went wrong with an item so far. Every later attempt and decision sees it.
const past=(root,id)=>root+'/attempts/'+Number(id)+'.json'
export const attempts=(root,id)=>({failures:[],rejected:[],...read(past(root,id))})
export function record(root,id,{failure,rejected}){
  const x=attempts(root,id)
  if(failure)x.failures=[...x.failures,failure].slice(-8)
  if(rejected)x.rejected=[...x.rejected,rejected].slice(-12)
  save(past(root,id),x)
}
export const load=root=>read(file(root),undefined)??empty(root)
export function change(root,fn){
  return locked(root+'/backlog.lock',()=>{
    const b=load(root),result=fn(b)
    // Finished items stay visible, but not forever. Open ones wait for a person.
    const done=b.items.filter(i=>!['queued','active','blocked','ready'].includes(i.status))
    if(done.length>200){const drop=new Set(done.sort((x,y)=>(x.finished||0)-(y.finished||0)).slice(0,done.length-200));b.items=b.items.filter(i=>!drop.has(i))}
    save(file(root),b)
    return result
  },{name:'The backlog'})
}
function push(b,x,top=false){
  const detail=String(x.detail||x.title||'').trim().slice(0,4000)
  if(!detail)throw Error('Describe the backlog item')
  const item={id:b.next++,title:clip(x.title,90)||title(detail),detail,kind:kinds.includes(x.kind)?x.kind:'check',status:'queued',source:x.source||'you',
    criteria:(Array.isArray(x.criteria)?x.criteria:[]).map(c=>clip(c,1200)).filter(Boolean).slice(0,10),files:Array.isArray(x.files)?x.files:[],
    ...(x.route?{route:x.route}:{}),...(x.lane?{lane:x.lane}:{}),attempts:0,created:Date.now()}
  const first=b.items.findIndex(i=>i.status==='queued')
  if(top&&first>=0)b.items.splice(first,0,item);else b.items.push(item)
  return item
}
export const add=(root,x,top)=>change(root,b=>push(b,x,top))
export const queued=b=>b.items.filter(i=>i.status==='queued')
// A blocked item either waits for the Planner's decision or for a person's answer.
export const stuck=b=>b.items.filter(i=>i.status==='blocked'&&!i.question)
export const asking=b=>b.items.filter(i=>i.status==='blocked'&&i.question)
export function toFront(b,item){
  b.items=b.items.filter(i=>i!==item)
  const at=b.items.findIndex(i=>i.status==='queued')
  b.items.splice(at<0?b.items.length:at,0,item)
  return item
}
const find=(b,id)=>{const i=b.items.find(x=>x.id===Number(id));if(!i)throw Error('No backlog item #'+id);return i}
export const update=(root,id,x)=>change(root,b=>Object.assign(find(b,id),x))
// Actions a person can take while the factory runs.
export function act(root,{op,id,to,text,kind}){
  if(op==='add')return add(root,{detail:text,kind:kind||'feature',source:'you'},true)
  return change(root,b=>{
    const item=find(b,id)
    if(op==='retry'){
      if(!['blocked','aside'].includes(item.status))throw Error('Only items that were set aside can be retried')
      Object.assign(item,{status:'queued',tried:item.tried??item.attempts??0,attempts:0,starts:0,decisions:0,question:undefined,reason:undefined,finished:undefined,criteria:item.source==='you'&&!item.suite?[]:item.criteria})
      return toFront(b,item)
    }
    if(op==='answer'){
      if(item.status!=='blocked'||!item.question)throw Error('This item has no open question')
      const answer=String(text||'').trim().slice(0,2000)
      if(!answer)throw Error('Write or choose an answer')
      // The Planner writes the criteria again, now with the answer.
      Object.assign(item,{status:'queued',tried:item.tried??item.attempts??0,attempts:0,starts:0,answers:[...(item.answers||[]),{question:item.question.text,answer}],question:undefined,instructions:undefined,reason:undefined,finished:undefined,criteria:item.suite||item.lane?item.criteria:[]})
      return toFront(b,item)
    }
    if(item.status!=='queued')throw Error(item.status==='active'?'This item is in production':'This item is already finished')
    if(op==='remove'){b.items=b.items.filter(i=>i!==item);return item}
    if(op==='edit'){
      const detail=String(text||'').trim()
      if(!detail)throw Error('Describe the backlog item')
      fs.rmSync(past(root,item.id),{force:true})
      return Object.assign(item,{journey:undefined,unseen:undefined,instructions:undefined,answers:undefined,notes:undefined,decisions:0,tried:0,attempts:0,detail:detail.slice(0,4000),title:title(detail),criteria:[],files:[],source:'you',lane:undefined,together:undefined,fixing:undefined,...(kinds.includes(kind)?{kind}:{})})
    }
    if(op==='move'){
      const list=queued(b).filter(i=>i!==item);list.splice(Math.max(0,Math.min(list.length,Number(to)||0)),0,item)
      let n=0;b.items=b.items.map(i=>i.status==='queued'?list[n++]:i)
      return item
    }
    throw Error('Unknown backlog action')
  })
}
// A person chose these items to be built at the same time. They go first, and
// the number of sessions rises to match. It never falls here.
export function parallel(dir,ids){
  const root=home(dir),chosen=[...new Set((Array.isArray(ids)?ids:[]).map(Number))]
  if(chosen.length<2)throw Error('Select at least two items')
  // One of them can have started a moment ago. It belongs to the choice too.
  const pick=b=>chosen.map(id=>{const i=find(b,id);if(!['queued','active'].includes(i.status))throw Error('#'+id+' is no longer waiting. Select the items again');return i})
  pick(load(root))
  control(dir,{action:'sessions',count:Math.max(count(read(root+'/profile.json')),Math.min(most,chosen.length))})
  return change(root,b=>{
    const items=pick(b)
    for(const i of items)i.together=true
    const first=b.items.filter(i=>items.includes(i)&&i.status==='queued')
    for(const i of first.reverse())toFront(b,i)
    return items
  })
}
// The backlog actions of the panel and the page.
export const request=(dir,x)=>x.op==='parallel'?parallel(dir,x.ids):act(home(dir),x)
// The item that keeps a session from starting this one now. Two sessions do not
// change the same file at the same time, unless a person chose both items to be
// built together. Measured technical work reaches across files. What another
// session built but did not ship is missing here, so work on top of it is left
// to that session.
// A check only looks, so nothing waits for it until it found a defect to repair.
// It does not wait for work in progress either, but for finished work that is
// still missing here, because it may be there to test exactly that.
const looks=i=>i.kind==='check'&&!i.fixing
function blocker(root,b,item,session=1){
  const why=o=>item.after===o.id?'after':item.lane&&o.lane?'lane':!(item.together&&o.together)&&!looks(o)&&!(looks(item)&&o.status==='active')&&(o.files||[]).some(f=>(item.files||[]).includes(f))?'files':undefined
  const near=b.items.filter(o=>o!==item&&why(o)),held=near.filter(o=>['ready','verified'].includes(o.status))
  const elsewhere=o=>owner(o)!==session&&working(root,owner(o)),mine=held.some(o=>owner(o)===session)
  const o=near.find(o=>o.id===item.after&&o.status==='queued')||near.find(o=>o.status==='active'&&elsewhere(o))||held.find(o=>elsewhere(o)&&(!mine||owner(o)<session))
  return o&&{id:o.id,status:o.status,why:why(o)}
}
export const clash=(root,b,item,session=1)=>!!blocker(root,b,item,session)
// What a person reads next to an item that none of the running sessions can start.
export function waits(root,b,item,sessions){
  const found=sessions.map(n=>blocker(root,b,item,n))
  if(!found.length||found.includes(undefined))return
  const {id,status,why}=found[0]
  return (status==='ready'?'Waits until you ship #'+id:status==='verified'?'Waits until #'+id+' is shipped':'Waits for #'+id)+', '+{after:'which it builds on',lane:'also technical work',files:'same files'}[why]
}
export const claimable=(root,b,session=1)=>queued(b).some(i=>!clash(root,b,i,session))
// One item at a time for each session. An interrupted item is picked up again
// before a new one, also if the session that worked on it is gone.
export function take(root,session=1,only=()=>true){
  return change(root,b=>{
    const open=b.items.filter(i=>i.status==='active'&&only(i))
    let item=open.find(i=>owner(i)===session)||open.find(i=>!working(root,owner(i)))
    if(item&&(item.starts||0)>=3){Object.assign(item,{status:'blocked',reason:'Interrupted three times before it was finished',finished:Date.now()});item=undefined}
    item??=queued(b).find(i=>only(i)&&!clash(root,b,i,session))
    if(!item)return
    return {...Object.assign(item,{status:'active',session,starts:(item.status==='active'?item.starts||0:0)+1,started:item.started||Date.now()})}
  })
}
export function newGoal(root,goal){
  return change(root,b=>{
    if(b.goal===goal)return
    // Items found for an earlier goal go. Items a person added stay.
    b.items=b.items.filter(i=>i.source==='you'||!['queued','active','blocked'].includes(i.status))
    b.goal=goal
  })
}
