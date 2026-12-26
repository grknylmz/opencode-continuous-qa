import fs from 'node:fs'
import {read,save} from './state.mjs'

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
export const load=root=>read(file(root),undefined)??empty(root)
export function change(root,fn){
  const lock=root+'/backlog.lock'
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  for(let i=0;;i++){
    try{fs.mkdirSync(lock);break}
    catch(e){
      if(e.code!=='EEXIST')throw e
      if(Date.now()-(fs.statSync(lock,{throwIfNoEntry:false})?.mtimeMs??Date.now())>5000){fs.rmSync(lock,{recursive:true,force:true});continue}
      if(i>400)throw Error('The backlog is busy. Try again')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15)
    }
  }
  try{
    const b=load(root),result=fn(b)
    // Finished items stay visible, but not forever.
    const done=b.items.filter(i=>!['queued','active'].includes(i.status))
    if(done.length>200){const drop=new Set(done.sort((x,y)=>(x.finished||0)-(y.finished||0)).slice(0,done.length-200));b.items=b.items.filter(i=>!drop.has(i))}
    save(file(root),b)
    return result
  }finally{fs.rmSync(lock,{recursive:true,force:true})}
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
const find=(b,id)=>{const i=b.items.find(x=>x.id===Number(id));if(!i)throw Error('No backlog item #'+id);return i}
export const update=(root,id,x)=>change(root,b=>Object.assign(find(b,id),x))
// Actions a person can take while the factory runs.
export function act(root,{op,id,to,text,kind}){
  if(op==='add')return add(root,{detail:text,kind:kind||'feature',source:'you'},true)
  return change(root,b=>{
    const item=find(b,id)
    if(op==='retry'){
      if(item.status!=='blocked')throw Error('Only items that need you can be retried')
      Object.assign(item,{status:'queued',attempts:0,reason:undefined,finished:undefined,criteria:item.source==='you'?[]:item.criteria})
      b.items=[...b.items.filter(i=>i!==item)];const at=b.items.findIndex(i=>i.status==='queued');b.items.splice(at<0?b.items.length:at,0,item)
      return item
    }
    if(item.status!=='queued')throw Error(item.status==='active'?'This item is in production':'This item is already finished')
    if(op==='remove'){b.items=b.items.filter(i=>i!==item);return item}
    if(op==='edit'){
      const detail=String(text||'').trim()
      if(!detail)throw Error('Describe the backlog item')
      return Object.assign(item,{detail:detail.slice(0,4000),title:title(detail),criteria:[],files:[],source:'you',lane:undefined,...(kinds.includes(kind)?{kind}:{})})
    }
    if(op==='move'){
      const list=queued(b).filter(i=>i!==item);list.splice(Math.max(0,Math.min(list.length,Number(to)||0)),0,item)
      let n=0;b.items=b.items.map(i=>i.status==='queued'?list[n++]:i)
      return item
    }
    throw Error('Unknown backlog action')
  })
}
// One item at a time. An interrupted item is picked up again before a new one.
export function take(root){
  return change(root,b=>{
    let item=b.items.find(i=>i.status==='active')
    if(item&&(item.starts||0)>=3){Object.assign(item,{status:'blocked',reason:'Interrupted three times before it was finished',finished:Date.now()});item=undefined}
    item??=queued(b)[0]
    if(!item)return
    return {...Object.assign(item,{status:'active',starts:(item.status==='active'?item.starts||0:0)+1,started:item.started||Date.now()})}
  })
}
export function newGoal(root,goal){
  return change(root,b=>{
    if(b.goal===goal)return
    // Items found for an earlier goal go. Items a person added stay.
    b.items=b.items.filter(i=>i.source==='you'||!['queued','active'].includes(i.status))
    b.goal=goal
  })
}
