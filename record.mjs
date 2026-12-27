import fs from 'node:fs'
import path from 'node:path'
import {read,save} from './state.mjs'
import {load} from './backlog.mjs'
import {entries,fromReply} from './feed.mjs'
import {owner,working} from './sessions.mjs'

// What was done, who did it and what it looked like, for review later. Every
// item has evidence/<id>/record.json and one folder of files per attempt. Run
// folders, the feed and the backlog are all trimmed, so nothing is read from
// them once an attempt is recorded.
export const limit=20
const most=20
export const pictures=['before','after','before-phone','after-phone']
const files=[['before.png','before.png'],['built.png','after.png'],['after-1.png','after.png'],['before-mobile.png','before-phone.png'],['after-mobile.png','after-phone.png'],['feature-desktop-after-use.png','after.png'],['feature-phone-before-use.png','after-phone.png'],['test.json','test.json'],['proposal.diff','change.patch'],['change.patch','change.patch']]
const kept=['title','kind','status','source','lane','detail','criteria','files','created','started','finished','shipped','target','approved','commit','branch','reason','untested','summary','question','answers','notes','instructions','unseen']
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>x[k]!==undefined).map(k=>[k,x[k]]))
const clip=(s,n=4000)=>s===undefined||s===null||s===''?undefined:plain(String(s)).trim().slice(0,n)
// A failed browser test comes with its raw result. People get the step and what it showed.
const plain=s=>typeof s!=='string'?s:s.replace(/Regression in ([^\n]*?) (\{"ok":[^]*)$/,(_,title,json)=>{
  let r;title='“'+title+'” failed'
  try{r=JSON.parse(json)}catch{return title}
  const c=r.checks?.findLast(x=>x.ok===false),step=(r.at??c?.index)+1
  return title+(step?' at step '+step:'')+(c?.selector&&c.actual!==undefined?'. '+c.selector+' showed “'+c.actual+'”':'')
})
const valid=n=>/^[1-9]\d{0,8}$/.test(String(n))
const home=(root,id)=>root+'/evidence/'+id
const present=f=>fs.lstatSync(f,{throwIfNoEntry:false})
// Items recorded by earlier versions keep their files beside the attempts.
const folder=(root,id,n)=>present(home(root,id)+'/'+n)?home(root,id)+'/'+n:Number(n)===1?home(root,id):undefined
const shots=(root,id,n)=>{const d=folder(root,id,n);return d?pictures.filter(p=>present(d+'/'+p+'.png')?.isFile()):[]}

export const endedAt=i=>i.shipped||i.finished||0
// Without delivery nothing is ever shipped, so verified work is finished.
export const ended=i=>['shipped','passed','aside'].includes(i.status)||['ready','verified'].includes(i.status)&&!i.commit
// Open items stay until they are resolved. Of the finished ones only the last few.
export function retained(items){
  const done=items.filter(ended).sort((x,y)=>endedAt(y)-endedAt(x)||y.id-x.id).slice(0,limit)
  return [...items.filter(i=>!ended(i)),...done]
}
export const dropped=(items,item)=>ended(item)&&!retained(items).includes(item)
export function prune(root,items){
  const base=root+'/evidence'
  if(!fs.existsSync(root+'/backlog.json')||!present(base)?.isDirectory())return []
  const keep=new Set(retained(items).map(i=>String(i.id))),gone=fs.readdirSync(base).filter(n=>valid(n)&&!keep.has(n))
  for(const n of gone)fs.rmSync(base+'/'+n,{recursive:true,force:true})
  return gone
}

const activity=(root,id,from=0,to=Infinity)=>entries(root).filter(e=>e.item===id&&e.kind!=='thought'&&e.at>=from&&e.at<=to).slice(-200).map(({at,who,text})=>({at,who,text:plain(text)}))
// The first three run on the original program, where a failure is what the work is about.
const original={primary:'New test',repeat:'Same test again',control:'Neighbouring test'}
const checksOf=results=>(results||[]).map(({label,ok})=>original[label]?{label:original[label]+(ok?' passed':' failed')+' before the change',ok:ok||undefined}:{label:label[0].toUpperCase()+label.slice(1),ok})
const actionsOf=actions=>(actions||[]).map(a=>({role:a.role,status:a.status,summary:clip(a.summary,200),reason:clip(a.reason)}))
// A change that was turned down belongs to the answer that proposed it.
const judged=(agents,actions)=>{
  for(const x of actions||[])if(x.status==='rejected'&&x.at){
    const made=agents.findLast(y=>y.role===x.role&&y.ok&&y.at<=x.at)
    if(made&&!made.rejected)made.rejected=clip(x.reason)
  }
  return agents
}
const testsOf=f=>{let t;try{t=read(f,[])}catch{t=[]};return (Array.isArray(t)?t:[]).map(x=>({title:x.title,steps:x.steps?.length}))}
const results=state=>({checks:checksOf(state.results),actions:actionsOf(state.actions),suite:state.suite&&pick(state.suite,['status','seconds']),metrics:state.before&&{before:state.before,after:state.after}})
// The best record of an item from before records existed. What is gone is
// marked as unknown, never guessed.
function rebuild(root,item){
  const dir=home(root,item.id),tried=item.run||present(dir)||item.started&&item.finished
  if(!tried||present(dir+'/1'))return {version:1,id:item.id,attempts:[]}
  let report={}
  if(item.run&&path.dirname(item.run)===root+'/runs')try{report=read(item.run+'/report.json')}catch{}
  return {version:1,id:item.id,attempts:[{n:1,partial:true,started:item.started,finished:item.finished,outcome:item.status==='passed'?'passed':!['shipped','ready','verified'].includes(item.status)?'failed':item.untested?'built':'verified',
    reason:clip(item.reason),summary:item.summary,cause:clip(report.cause),untested:item.untested,files:item.files,commit:item.commit,branch:item.branch,
    agents:(report.sessions||[]).map(s=>({role:s.role,session:s.id})),...results(report),tests:testsOf(dir+'/test.json'),shots:shots(root,item.id,1),patch:!!present(dir+'/change.patch'),log:activity(root,item.id)}]}
}
const stored=(root,id)=>{try{return read(home(root,id)+'/record.json',undefined)}catch{}}
// The backlog knows the newest status, for example after a person asked for a retry.
export function record(root,item){
  const r=stored(root,item.id)||rebuild(root,item)
  const attempts=r.attempts.map(a=>a.outcome?a:{...a,log:activity(root,item.id,a.started)})
  return {...r,attempts,item:{...pick(item,kept),reason:plain(item.reason)}}
}
const seen=new Map()
function brief(root,item){
  const dir=home(root,item.id),stamp=[present(dir+'/record.json')?.mtimeMs,present(dir)?.mtimeMs,item.status,item.finished,item.shipped,item.commit,item.title].join(),key=dir,old=seen.get(key)
  if(old?.stamp===stamp)return old.value
  const r=stored(root,item.id)||rebuild(root,item),list=r.attempts,last=list.at(-1)
  if(!last&&!item.finished)return
  const pictured=list.findLast(a=>a.shots?.length),name=pictured&&(['after','before'].find(n=>pictured.shots.includes(n))||pictured.shots[0])
  const value={id:item.id,title:item.title,kind:item.kind,status:item.status,source:item.source,reason:plain(item.reason),question:item.question?.text,summary:item.summary,untested:item.untested,at:Math.max(endedAt(item),last?.finished||last?.started||0),
    ms:list.reduce((n,a)=>n+(a.finished&&a.started?a.finished-a.started:0),0)||undefined,attempts:list.length,failed:list.some(a=>['failed','rejected'].includes(a.outcome)),
    agents:[...new Set(list.flatMap(a=>(a.agents||[]).map(x=>x.role)))],shot:name&&{n:pictured.n,name},commit:item.commit?.slice(0,8)}
  if(seen.size>2000)seen.clear()
  seen.set(key,{stamp,value})
  return value
}
export const timeline=(root,items)=>retained(items).map(i=>brief(root,i)).filter(Boolean).sort((x,y)=>y.at-x.at||y.id-x.id)

export function picture(root,id,n,name){
  if(!valid(id)||!valid(n)||!pictures.includes(name))throw Error('Unknown screenshot')
  const dir=folder(root,id,n),f=dir+'/'+name+'.png'
  if(!dir||!present(f)?.isFile())throw Error('Unknown screenshot')
  return fs.readFileSync(f)
}
export function patchOf(root,id,n){
  const dir=valid(id)&&valid(n)&&folder(root,id,n)
  return dir&&present(dir+'/change.patch')?.isFile()?fs.readFileSync(dir+'/change.patch','utf8'):undefined
}

// Kept by the worker. A record that cannot be written never stops the work.
const blank=r=>({n:(r.attempts.at(-1)?.n||0)+1,agents:[],checks:[],actions:[],tests:[],shots:[]})
export function createRecorder(root,session=1){
  let r,a,early=[]
  const safe=fn=>(...x)=>{try{return fn(...x)}catch(e){console.error('record',e.message)}}
  const write=x=>save(home(root,x.id)+'/record.json',x)
  const interrupt=(id,x)=>{
    x.log=activity(root,id,x.started)
    Object.assign(x,{outcome:'interrupted',reason:'Stopped before it was finished',finished:Math.max(x.started,x.log.at(-1)?.at||0,...x.agents.map(y=>y.at+(y.ms||0)))})
  }
  const sync=()=>{
    const {items}=load(root)
    prune(root,items)
    for(const item of retained(items)){
      // Its session writes this record right now.
      if(item.status==='active'&&owner(item)!==session&&working(root,owner(item)))continue
      const old=stored(root,item.id),calls=early.filter(x=>x.item===item.id),refused=calls.findLast(x=>x.refused)
      early=early.filter(x=>x.item!==item.id)
      const now=old?structuredClone(old):refused?{version:1,id:item.id,attempts:[]}:rebuild(root,item)
      // The Planner can find that an item cannot be built, before any attempt.
      if(refused)now.attempts.push({...blank(now),started:calls[0].at,finished:refused.at+(refused.entry.ms||0),outcome:'failed',reason:refused.refused,agents:calls.map(x=>x.entry),log:[]})
      else if(now.attempts.length)now.attempts.at(-1).agents.push(...calls.map(x=>x.entry))
      const last=now.attempts.at(-1),mine=last?.run&&last.run===a?.run
      if(!last)continue
      if(!last.outcome&&!mine)interrupt(item.id,last)
      if(['verified','built'].includes(last.outcome)&&item.commit)Object.assign(last,{commit:item.commit,branch:item.branch})
      if(mine&&last.outcome)last.log=activity(root,item.id,last.started)
      now.item=pick(item,kept)
      if(JSON.stringify(now)!==JSON.stringify(old))write(now)
    }
  }
  return {
    begin:()=>{r=a=undefined;early=[]},
    // One answer of a model, or its failure. `item` is the backlog item it was about.
    agent:safe((x,reply)=>{
      const said=reply?[fromReply(x.role,reply)].flat(1):[],lines=(Array.isArray(said[0])?said:said.length?[said]:[]).filter(Boolean).map(l=>l[1])
      const entry={role:x.role,model:x.model,session:x.session,at:x.at,ms:x.ms,ok:!!reply,text:clip(!reply?x.error:reply.decision?'Decided: '+reply.decision:lines.join('\n')||'Answered',3000)}
      if(reply){
        const why=clip(reply.reason||reply.cause||reply.observed||reply.impossible)
        Object.assign(entry,{accept:typeof reply.accept==='boolean'?reply.accept:undefined,reason:entry.text.includes(why)?undefined:why,missing:Array.isArray(reply.missing)&&reply.missing.length?reply.missing.map(m=>clip(m,1000)):undefined})
      }
      if(a){a.agents.push(entry);write(r)}
      else early.push({at:x.at,item:x.item,entry,titles:x.role==='scout'?(reply?.items||[]).map(i=>String(i?.title||'').slice(0,90)):[],refused:x.role==='planner'&&reply&&!reply.decision?clip(reply.impossible||reply.aside,600):undefined})
    }),
    start:safe((plan,{run,model,branch})=>{
      if(!plan.id)return
      const item=load(root).items.find(i=>i.id===plan.id)
      if(!item)return
      r=stored(root,plan.id)||rebuild(root,item)
      for(const x of r.attempts)if(!x.outcome)interrupt(plan.id,x)
      // An outage can start the same attempt over many times. That is one line.
      const last=r.attempts.at(-1),again=last?.outcome==='interrupted'&&!last.agents.some(x=>x.ok)&&r.attempts.pop()
      // The calls that found or planned this very item belong to it.
      const own=early.filter(x=>x.item===plan.id||x.titles.includes(plan.title))
      early=early.filter(x=>x.item!==plan.id)
      a={...blank(r),run:path.basename(run),model,branch,started:Math.min(Date.now(),...own.map(x=>x.at)),agents:own.map(x=>x.entry)}
      if(again)Object.assign(a,{n:again.n,restarts:(again.restarts||0)+1})
      r.attempts.push(a);r.item=pick(item,kept)
      for(const x of r.attempts.splice(0,Math.max(0,r.attempts.length-most)))fs.rmSync(home(root,r.id)+'/'+x.n,{recursive:true,force:true})
      write(r)
    }),
    end:safe((run,state,error,stopped)=>{
      if(!a||a.outcome)return
      const to=home(root,r.id)+'/'+a.n
      for(const [from,name] of files)if(fs.existsSync(run+'/'+from)){fs.mkdirSync(to,{recursive:true,mode:0o700});fs.copyFileSync(run+'/'+from,to+'/'+name)}
      const done=['Verified','Built'].includes(state.phase),message=String(error?.message||'')
      Object.assign(a,{finished:Date.now(),outcome:error?stopped||error.provider||/^(Cancelled|Source changed)/.test(message)?'interrupted':/^Independent review rejected|Sent back by the Verifier/.test(message)?'rejected':'failed':state.phase==='Verified'?'verified':state.phase==='Built'?'built':'passed',
        reason:clip(message),review:!error&&done?clip(state.detail):undefined,untested:state.blind?state.untested:undefined,
        summary:!error&&done?clip(String(state.message||'').split('\n')[0],200):undefined,cause:!error&&done?clip(state.cause):undefined,files:!error&&done?state.files:undefined,
        ...results(state),agents:judged(a.agents,state.actions),tests:testsOf(to+'/test.json'),shots:shots(root,r.id,a.n),patch:!!present(to+'/change.patch'),log:activity(root,r.id,a.started)})
      write(r)
    }),
    sync:safe(sync)
  }
}

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const outcomes={verified:'Verified',built:'Built, not tested',passed:'No change needed',failed:'Failed',rejected:'Sent back',interrupted:'Interrupted'}
// One item as a single file that needs no factory to read.
export function report(root,item,project){
  const r=record(root,item),i=r.item,when=t=>t?new Date(t).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'}):'',mins=ms=>ms>=60000?Math.round(ms/60000)+' min':Math.max(0,Math.round(ms/1000))+' s'
  const part=(name,html)=>html?'<h3>'+esc(name)+'</h3>'+html:'',list=(rows,tag='ul')=>rows?.length?'<'+tag+'>'+rows.map(x=>'<li>'+x+'</li>').join('')+'</'+tag+'>':''
  const label=n=>({before:'Before',after:'After','before-phone':'Phone, before','after-phone':'Phone, after'}[n])
  const status={shipped:'Shipped',ready:'Waiting for approval',verified:'Verified',passed:'No change needed',blocked:i.question?'Needs you':'The Planner decides how to go on',aside:'Set aside',queued:'Waiting',active:'In production'}[i.status]
  const facts=[['Result',status+(i.target?' to '+i.target:'')],['Requested by',i.source==='you'?'You':'Scout'],['Started',when(i.started)],['Finished',when(i.finished)],['Approved by you',when(i.approved)],['Shipped',when(i.shipped)],['Commit',i.commit&&i.commit+(i.branch?' on '+i.branch:'')],['Reason',i.reason],['Not tested',i.untested]].filter(x=>x[1])
  const attempt=a=>{
    const changed=Object.keys(a.metrics?.before||{}).filter(k=>a.metrics.after&&a.metrics.after[k]!==a.metrics.before[k]&&typeof a.metrics.before[k]==='number'),patch=a.patch&&patchOf(root,r.id,a.n)
    return '<section><h2>Attempt '+a.n+' · '+esc(outcomes[a.outcome]||'In progress')+'</h2><p class="q">'+esc([when(a.started),a.finished&&a.started?mins(a.finished-a.started):''].filter(Boolean).join(' · '))+'</p>'+
      (a.reason?'<p class="bad">'+esc(a.reason)+'</p>':'')+part('What changed',a.summary||a.cause?'<p><b>'+esc(a.summary)+'</b></p><p>'+esc(a.cause)+'</p>'+list(a.files?.map(f=>'<code>'+esc(f)+'</code>')):'')+
      part('Who did what',a.agents?.length?list(a.agents.map(x=>'<b>'+esc(x.role[0].toUpperCase()+x.role.slice(1))+'</b> <span class="q">'+esc([x.model,when(x.at),x.ms!==undefined?mins(x.ms):'',x.session].filter(Boolean).join(' · '))+'</span><p>'+esc(x.text)+'</p>'+(x.reason?'<p>'+esc(x.reason)+'</p>':'')+(x.rejected?'<p class="bad">Not accepted. '+esc(x.rejected)+'</p>':'')+list(x.missing?.map(esc))),'ol'):a.partial?'<p>Agent history not recorded.</p>':'')+
      part('Checks',list([...(a.checks||[]).map(c=>(c.ok===false?'Failed: ':c.ok?'Passed: ':'')+esc(c.label)),...(a.suite?['Project tests: '+esc(a.suite.status)]:[]),...(a.tests||[]).map(t=>'Test: '+esc(t.title))]))+
      part('Measurements',list(changed.map(k=>esc(k)+': '+esc(a.metrics.before[k])+' → '+esc(a.metrics.after[k]))))+part('Verifier',a.review?'<p>'+esc(a.review)+'</p>':'')+
      part('Screenshots',a.shots?.length?'<div class="shots">'+a.shots.map(n=>'<figure'+(n.endsWith('phone')?' class="phone"':'')+'><img alt="'+label(n)+'" src="data:image/png;base64,'+picture(root,r.id,a.n,n).toString('base64')+'"><figcaption>'+label(n)+'</figcaption></figure>').join('')+'</div>':'')+
      part('Changed code',patch?'<pre>'+patch.split('\n').map(l=>l.startsWith('+')&&!l.startsWith('+++')?'<ins>'+esc(l)+'</ins>':l.startsWith('-')&&!l.startsWith('---')?'<del>'+esc(l)+'</del>':esc(l)).join('\n')+'</pre>':'')+
      part('Activity',list(a.log?.map(e=>'<span class="q">'+esc(when(e.at))+'</span> <b>'+esc(e.who)+'</b> '+esc(e.text))))+'</section>'
  }
  const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>#'+r.id+' '+esc(i.title)+'</title><style>:root{color-scheme:light dark}body{font:15px/1.5 system-ui,sans-serif;max-width:920px;margin:0 auto;padding:24px 18px}h1{line-height:1.2}section{border-top:1px solid #8886;margin-top:32px}.q{opacity:.7}.bad{color:#d43c3b}li{overflow-wrap:anywhere}li p{margin:4px 0;white-space:pre-line}dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px}dt{opacity:.7}dd{margin:0;overflow-wrap:anywhere}pre{overflow:auto;font-size:12px;border:1px solid #8886;border-radius:8px;padding:12px}ins{color:#1b9a62;text-decoration:none}del{color:#d43c3b;text-decoration:none}.shots{display:flex;flex-wrap:wrap;gap:14px;align-items:start}figure{margin:0;width:min(100%,430px)}figure.phone{width:150px}img{width:100%;border:1px solid #8886;border-radius:8px}</style>'+
    '<p class="q">'+esc([project,i.kind,'#'+r.id].join(' · '))+'</p><h1>'+esc(i.title)+'</h1><dl>'+facts.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd>').join('')+'</dl>'+(i.criteria?.length?'<h3>What it must do</h3>'+list(i.criteria.map(esc)):'<p>'+esc(i.detail)+'</p>')+(i.answers?.length?'<h3>Your answers</h3>'+list(i.answers.map(x=>esc(x.question)+'<p><b>'+esc(x.answer)+'</b></p>')):'')+(i.notes?.length?'<h3>Decisions of the Planner</h3>'+list(i.notes.map(x=>esc(when(x.at)+' · '+x.decision+(x.reason?' · '+x.reason:'')))):'')+r.attempts.map(attempt).reverse().join('')+'</html>'
  return {name:'factory-'+(String(project).replace(/[^\w-]+/g,'-').slice(0,40)||'project')+'-'+r.id+'.html',html}
}
