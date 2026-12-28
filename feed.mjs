import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {dataRoot,engine,read,save} from './state.mjs'
import {locked} from './sessions.mjs'

// A readable record of the team's work. The chat that started the team shows
// it as live shell blocks, one per round, which need no model reply.
const file=root=>root+'/feed.jsonl'
const short=(s,n=260)=>{s=String(s??'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s}
export function entries(root,after=0){
  let text
  try{text=fs.readFileSync(file(root),'utf8')}catch{return []}
  // A line still being written is read on the next pass.
  return text.split('\n').slice(0,-1).flatMap(l=>{try{return [JSON.parse(l)]}catch{return []}}).filter(e=>e.seq>after)
}
// The last number in use. Only the end of the file is read.
function latest(root){
  let fd
  try{fd=fs.openSync(file(root),'r')}catch{return 0}
  try{
    const size=fs.fstatSync(fd).size,part=Buffer.alloc(Math.min(size,16384))
    fs.readSync(fd,part,0,part.length,size-part.length)
    for(const l of part.toString().split('\n').reverse())try{const n=JSON.parse(l).seq;if(n)return n}catch{}
  }finally{fs.closeSync(fd)}
  return entries(root).at(-1)?.seq||0
}
export function createFeed(root,session=1){
  const alone=fn=>locked(root+'/feed.lock',fn,{name:'The activity log'})
  let last='',test=''
  alone(()=>{
    const all=entries(root)
    if(all.length>2000)fs.writeFileSync(file(root),all.slice(-500).map(e=>JSON.stringify(e)+'\n').join(''),{mode:0o600})
  })
  return (who,text,extra={})=>{
    text=short(text,extra.max)
    const key=who+text
    if(!text||key===last&&!extra.end)return
    // The second run only confirms the first.
    if(text.startsWith('Running: ')){if(text===test)return;test=text}
    if(extra.end)test=''
    last=key
    alone(()=>fs.appendFileSync(file(root),JSON.stringify({seq:latest(root)+1,at:Date.now(),who,text,round:extra.round,item:extra.item,kind:extra.kind,end:extra.end,session:session>1?session:undefined})+'\n',{mode:0o600}))
  }
}
// Internal steps that say nothing new to a person are left out.
export function fromNote(phase,detail){
  const quiet=['Discovery','Baseline','Planning','Running','Checking','Paused','Verified','Built','Passed','Covered','Skipped','Blocked','Merged']
  if(phase==='Checking'&&/^Merged result/.test(detail))return ['Tester',detail]
  if(phase==='Checking')return ['Tester','Testing the proposed change']
  if(quiet.includes(phase))return
  if(['Builder','Ux','Architect','Performance'].includes(phase)&&!/^Reading /.test(detail))return [phase,/^Build this/.test(detail)?'Building the item':'Working on a change']
  if(phase==='Designer'&&!/^(Looking|Regenerating|Rechecked)/.test(detail))return ['Designer','Writing a test for: '+detail]
  if(['Regression','Resolving conflict','Finishing','Retrying'].includes(phase))return [{Regression:'Tester',Retrying:'Factory'}[phase]||'Shipper',phase==='Regression'?'Checking '+detail:detail]
  if(phase==='Waiting')return ['Factory',detail]
  if(phase==='Revising')return ['Builder',detail]
  if(phase==='Waiting for focus')return ['Tester',detail]
  if(phase==='Reproduce')return ['Tester','Running: '+detail]
  if(phase==='Visual review')return ['Inspector','Checking the screenshots']
  if(phase==='Triage')return ['Verifier',detail]
  if(phase==='Validation')return ['Tester','Running all saved tests on the result']
  return [phase,detail]
}
export function fromReply(role,x){
  const who=role[0].toUpperCase()+role.slice(1),count=(n,s)=>n+' '+s+(n===1?'':'s')
  if(role==='planner'){
    if(Array.isArray(x.directories))return [who,'Work area: '+x.directories.slice(0,8).join(', ')]
    if(x.impossible)return [who,'Cannot be built here. '+short(x.impossible,220)]
    if(x.journey)return [[who,'Planned: '+short(x.title||x.journey,120)],...(x.criteria||[]).slice(0,6).map((c,i)=>[who,(i+1)+'. '+short(c,200)])]
  }
  if(role==='scout'){
    const items=Array.isArray(x.items)?x.items:[]
    if(!items.length)return [who,'Nothing new to do within the goal for now']
    return [[who,'Added '+count(items.length,'item')+' to the backlog'],...items.slice(0,12).map(i=>[who,'+ '+short(i.title||i.journey,110)+(i.kind?' ('+i.kind+')':'')])]
  }
  if(role==='designer'){
    if(x.explore)return [who,'Wants to see '+[x.explore].flat().slice(0,4).map(p=>p?.from?count(p.steps?.length||0,'more step')+' on an open page':(p?.route||'the start page')+' after '+count(p?.steps?.length||0,'step')).join(', ')]
    if(x.primary?.title)return [who,'Test ready: '+short(x.primary.title,150)+(x.primary.steps?' ('+count(x.primary.steps.length,'step')+')':'')]
  }
  if(role==='inspector'&&x.observed)return [who,(Array.isArray(x.issues)&&x.issues.length?count(x.issues.length,'visual issue')+': '+x.issues.slice(0,3).map(i=>short(i,90)).join('; '):'No visual issues')]
  if(['builder','ux','architect','performance'].includes(role)){
    const lines=t=>t?String(t).split('\n').length:0,edits=Array.isArray(x.edits)?x.edits:[],files=[...new Set(edits.map(e=>e?.file).filter(Boolean))]
    const rows=files.slice(0,10).map(f=>{const own=edits.filter(e=>e.file===f);return [who,'Editing '+f+'  +'+own.reduce((n,e)=>n+lines(e.replace),0)+' −'+own.reduce((n,e)=>n+lines(e.find),0)]})
    for(const c of (Array.isArray(x.create)?x.create:[]).slice(0,10))if(c?.file)rows.push([who,'New file '+c.file+'  +'+lines(c.content)])
    if(rows.length)return [[who,short(x.summary||x.cause,180)],...rows]
    if(!x.need?.length&&x.cause)return [who,'No change: '+short(x.cause,200)]
  }
  if(role==='verifier'){
    if(Array.isArray(x.missing)&&x.accept===false&&x.missing.length)return [[who,'Sent back. '+short(x.reason,260)],...x.missing.slice(0,5).map(m=>[who,'Missing: '+short(m,180)])]
    if(typeof x.defect==='boolean')return [who,(x.defect?'Real defect. ':'Wrong test, not a defect. ')+short(x.reason,200)]
    if(typeof x.accept==='boolean')return [who,(x.accept?'Accepted. ':'Sent back. ')+short(x.reason,200)]
  }
}
export function outcome(state,pause){
  const next=pause?' Next attempt in '+(pause<60?pause+' s':Math.round(pause/60)+' min')+'.':''
  const text={Verified:'Built and verified. ',Built:'Built, but not tested. ',Merged:'Shipped. ',Passed:'No defect found. ',Covered:'Nothing new to fix. ',Skipped:'Skipped. ',Blocked:'Not completed. '}[state.phase]||''
  return text+(['Passed','Covered'].includes(state.phase)?'':short(state.detail,320))+next
}

// The chat that receives the feed.
export function attach(root,session){
  const seen=entries(root).at(-1)?.seq||0
  save(root+'/chat.json',{session,since:Date.now()})
  save(root+'/stream.json',{cursor:seen})
}
// With the panel open, the chat only gets results.
const wanted=(list,brief)=>brief?list.filter(e=>e.end||e.who==='Shipper'&&/waits? for your Ship/.test(e.text)||/needs your answer/.test(e.text)):list
export function due(root,brief=false){
  const chat=read(root+'/chat.json'),s=read(root+'/stream.json')
  // An unfinished round continues in the next block even while an agent is busy.
  if(!chat.session||Date.now()-(s.beat||0)<5000||(brief||!s.open)&&!wanted(entries(root,s.cursor||0),brief).length)return
  return chat.session
}
const quote=s=>/^[\w@%+=:,./-]+$/.test(s)?s:"'"+s.replaceAll("'","'\\''")+"'"
export const watchCommand=(root,brief)=>quote(engine+'/factory-stream')+' '+path.basename(root).slice(0,8)+(brief?' results':'')
// A block closes regularly, so its text shows even where only finished blocks
// are rendered. `block` is the shortest time a block stays open.
export async function watch(id,out=s=>process.stdout.write(s),{block=40000,alive=20000,poll=300,brief=false}={}){
  const base=dataRoot+'/projects',name=fs.existsSync(base)&&fs.readdirSync(base).find(x=>/^[0-9a-f]{6,20}$/.test(id||'')&&x.startsWith(id))
  if(!name)throw Error('Unknown project')
  const root=base+'/'+name,chat=JSON.stringify(read(root+'/chat.json')),started=Date.now(),project=path.basename(read(root+'/profile.json').directory||'')
  const first=read(root+'/stream.json')
  let {cursor=0,round,who='Factory',since=Date.now()}=first,printed=false,shown=Date.now()
  const keep=x=>save(root+'/stream.json',{cursor,round,who,since,...x})
  const line=(at,name,text)=>{out(new Date(at).toTimeString().slice(0,8)+'  '+name.padEnd(12)+text+'\n');printed=true;shown=Date.now()}
  for(;;){
    // Another chat took over.
    if(JSON.stringify(read(root+'/chat.json'))!==chat)return
    if(brief){
      const all=entries(root,cursor)
      for(const e of wanted(all,true))line(e.at,'#'+(e.item||'-'),e.text)
      cursor=all.at(-1)?.seq||cursor;keep({open:false});return
    }
    for(const e of entries(root,cursor)){
      // Blocks follow the first session. Lines of the others carry their number.
      const other=e.session>1,tag=other?e.session+'·':''
      if(!printed&&!round||!other&&e.round&&e.round!==round)out('Software Factory · '+project+(e.round?' · round '+e.round:'')+'\n')
      round=!other&&e.round||round||0;cursor=e.seq;who=e.who;since=e.at
      line(e.at,tag+(e.end?'Result':e.kind==='thought'?e.who+' ·':e.who),e.text)
      if(e.end&&!other){round=undefined;keep({open:false});return}
    }
    keep({open:true,beat:Date.now(),pid:process.pid})
    const ctl=read(root+'/control.json')
    if(!['team','desktop'].includes(ctl.mode)){line(Date.now(),'Factory',ctl.mode==='paused'?'Paused':'Stopped');keep({open:false});return}
    if(Date.now()-ctl.beat>20000){line(Date.now(),'Factory','Waiting for OpenCode Desktop');keep({open:false});return}
    if(Date.now()-shown>=alive)line(Date.now(),who,'still working ('+Math.round((Date.now()-since)/1000)+' s)')
    if(printed&&Date.now()-started>=block){keep({open:true});return}
    await wait(poll)
  }
}
