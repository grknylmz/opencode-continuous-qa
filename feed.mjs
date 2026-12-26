import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {dataRoot,engine,read,save} from './state.mjs'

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
export function createFeed(root){
  let all=entries(root),seq=all.at(-1)?.seq||0,last='',test=''
  if(all.length>2000){
    all=all.slice(-500)
    fs.writeFileSync(file(root),all.map(e=>JSON.stringify(e)+'\n').join(''),{mode:0o600})
  }
  return (who,text,extra={})=>{
    text=short(text,extra.max)
    const key=who+text
    if(!text||key===last&&!extra.end)return
    // The second run only confirms the first.
    if(text.startsWith('Running: ')){if(text===test)return;test=text}
    if(extra.end)test=''
    last=key
    fs.mkdirSync(root,{recursive:true})
    fs.appendFileSync(file(root),JSON.stringify({seq:++seq,at:Date.now(),who,text,round:extra.round,end:extra.end})+'\n',{mode:0o600})
  }
}
// Internal steps that say nothing new to a person are left out.
export function fromNote(phase,detail){
  const quiet=['Discovery','Baseline','Planning','Running','Checking','Paused','Verified','Passed','Covered','Skipped','Blocked','Merged']
  if(phase==='Checking'&&/^Merged result/.test(detail))return ['Tester',detail]
  if(phase==='Checking')return ['Tester','Testing the proposed change']
  if(quiet.includes(phase))return
  if(['Fixer','Ux','Architect','Performance'].includes(phase)&&!/^Reading /.test(detail))return [phase,'Working on a change']
  if(phase==='Designer'&&!/^(Looking|Regenerating|Rechecked)/.test(detail))return ['Designer','Writing a test for: '+detail]
  if(phase==='Reproduce')return ['Tester','Running: '+detail]
  if(phase==='Visual review')return ['Visual','Checking the screenshots']
  if(phase==='Triage')return ['Verifier',detail]
  if(phase==='Validation')return ['Tester','Running all saved tests on the result']
  return [phase,detail]
}
export function fromReply(role,x){
  const who=role[0].toUpperCase()+role.slice(1),count=(n,s)=>n+' '+s+(n===1?'':'s')
  if(role==='coordinator'){
    if(Array.isArray(x.directories))return [who,'Work area: '+x.directories.slice(0,8).join(', ')]
    if(x.covered===true)return [who,'No untested journey left for now']
    if(x.journey)return [who,'Next: '+short(x.journey,220)+(x.backlog?.length?' (+'+count(x.backlog.length,'more task')+')':'')]
  }
  if(role==='visual'&&x.observed)return [who,(Array.isArray(x.issues)&&x.issues.length?count(x.issues.length,'visual issue')+': '+x.issues.slice(0,3).map(i=>short(i,90)).join('; '):'No visual issues')]
  if(['fixer','ux','architect','performance'].includes(role)){
    const files=[...new Set((Array.isArray(x.edits)?x.edits:[]).map(e=>e?.file).filter(Boolean))]
    if(files.length)return [who,'Proposes: '+short(x.summary||x.cause,180)+' ['+files.slice(0,4).join(', ')+(files.length>4?', …':'')+']']
    if(!x.need?.length&&x.cause)return [who,'No change: '+short(x.cause,200)]
  }
  if(role==='verifier'){
    if(typeof x.defect==='boolean')return [who,(x.defect?'Real defect. ':'Wrong test, not a defect. ')+short(x.reason,200)]
    if(typeof x.accept==='boolean')return [who,(x.accept?'Accepted. ':'Rejected. ')+short(x.reason,200)]
  }
}
export function outcome(state,pause){
  const next=pause?' Next attempt in '+(pause<60?pause+' s':Math.round(pause/60)+' min')+'.':''
  const text={Verified:'Fixed and verified. ',Merged:'Merged. ',Passed:'No defect found. ',Covered:'Nothing new to fix. ',Skipped:'Skipped. ',Blocked:'Not completed. '}[state.phase]||''
  return text+(['Passed','Covered'].includes(state.phase)?'':short(state.detail,320))+next
}

// The chat that receives the feed.
export function attach(root,session){
  const seen=entries(root).at(-1)?.seq||0
  save(root+'/chat.json',{session,since:Date.now()})
  save(root+'/stream.json',{cursor:seen})
}
export function due(root){
  const chat=read(root+'/chat.json'),s=read(root+'/stream.json')
  // An unfinished round continues in the next block even while an agent is busy.
  if(!chat.session||Date.now()-(s.beat||0)<5000||!s.open&&!entries(root,s.cursor||0).length)return
  return chat.session
}
const quote=s=>/^[\w@%+=:,./-]+$/.test(s)?s:"'"+s.replaceAll("'","'\\''")+"'"
export const watchCommand=root=>quote(engine+'/qa-team')+' '+path.basename(root).slice(0,8)
// A block closes regularly, so its text shows even where only finished blocks
// are rendered. `block` is the shortest time a block stays open.
export async function watch(id,out=s=>process.stdout.write(s),{block=40000,alive=20000,poll=300}={}){
  const base=dataRoot+'/projects',name=fs.existsSync(base)&&fs.readdirSync(base).find(x=>/^[0-9a-f]{6,20}$/.test(id||'')&&x.startsWith(id))
  if(!name)throw Error('Unknown project')
  const root=base+'/'+name,chat=JSON.stringify(read(root+'/chat.json')),started=Date.now(),project=path.basename(read(root+'/profile.json').directory||'')
  const first=read(root+'/stream.json')
  let {cursor=0,round,who='Team',since=Date.now()}=first,printed=false,shown=Date.now()
  const keep=x=>save(root+'/stream.json',{cursor,round,who,since,...x})
  const line=(at,name,text)=>{out(new Date(at).toTimeString().slice(0,8)+'  '+name.padEnd(12)+text+'\n');printed=true;shown=Date.now()}
  for(;;){
    // Another chat took over.
    if(JSON.stringify(read(root+'/chat.json'))!==chat)return
    for(const e of entries(root,cursor)){
      if(!printed&&!round||e.round&&e.round!==round)out('QA team · '+project+(e.round?' · round '+e.round:'')+'\n')
      round=e.round||round||0;cursor=e.seq;who=e.who;since=e.at
      line(e.at,e.end?'Result':e.who,e.text)
      if(e.end){round=undefined;keep({open:false});return}
    }
    keep({open:true,beat:Date.now(),pid:process.pid})
    const ctl=read(root+'/control.json')
    if(!['team','desktop'].includes(ctl.mode)){line(Date.now(),'Team',ctl.mode==='paused'?'Paused':'Stopped');keep({open:false});return}
    if(Date.now()-ctl.beat>20000){line(Date.now(),'Team','Waiting for OpenCode Desktop');keep({open:false});return}
    if(Date.now()-shown>=alive)line(Date.now(),who,'still working ('+Math.round((Date.now()-since)/1000)+' s)')
    if(printed&&Date.now()-started>=block){keep({open:true});return}
    await wait(poll)
  }
}
