import {wake,event} from './recovery.mjs'
import {count,most,needed,owner as holder,refused,seat,seats,working} from './sessions.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
export const engine=path.dirname(fileURLToPath(import.meta.url))
export const dataRoot=path.join(os.homedir(),'.local/share/software-factory')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export function read(f,other){
  if(arguments.length<2)other={}
  try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){if(e.code==='ENOENT')return other;throw e}
}
export function save(f,obj){
  fs.mkdirSync(path.dirname(f),{recursive:true,mode:0o700})
  const tmp=f+'.'+randomUUID()
  fs.writeFileSync(tmp,JSON.stringify(obj,null,2),{mode:0o600})
  fs.renameSync(tmp,f)
}
export function home(dir){return path.join(dataRoot,'projects',hash(fs.realpathSync(dir)).slice(0,20))}
export function alive(pid){try{if(!Number.isInteger(pid)||pid<2)return false;process.kill(pid,0);return true}catch{return false}}
export function inspect(dir){
  const root=home(dir), p=read(root+'/profile.json'), state=read(root+'/status.json')
  const ctl=read(root+'/control.json',{mode:'off'})
  const first=alive(read(root+'/lock.json').pid),busy=seats.filter(n=>n>1&&working(root,n))
  // After a stop every session has to end before the next start.
  const live=first||ctl.mode!=='team'&&busy.length>0
  const team=read(root+'/team.json'),usage=read(root+'/usage.json'),d=read(root+'/delivery.json')
  const recoveries=read(root+'/recoveries.json',[])
  const last=team.run||team.lastRun
  const today=usage.day===new Date().toISOString().slice(0,10)
  return {...state,root,requireFocus:p.requireFocus===true,recoveries:recoveries.slice(-5),teamRun:last,teamPatch:last&&last+'/verified.patch',bank:team.tests?.length,calls:today?usage.calls:0,totalCalls:usage.total||0,model:p.model,focus:p.focus,mode:ctl.mode,live,finishing:seats.some(n=>fs.existsSync(seat(root,n)+'/finish.json')),
    sessions:{count:count(p),most,open:seats.filter(n=>n<=count(p)||busy.includes(n)).map(n=>{
      const own=n>1?read(seat(root,n)+'/status.json'):state,mark=n>1?read(seat(root,n)+'/spawn.json'):{},on=n>1?busy.includes(n):first
      return {n,live:on,phase:on?own.phase:undefined,detail:on?own.detail:undefined,trouble:on?own.trouble:undefined,nextRun:on?own.nextRun:undefined,round:on?own.round:undefined,refused:on?undefined:mark.refused,ending:on&&n>count(p)||undefined,waiting:(n>1?read(seat(root,n)+'/delivery.json'):d).waiting}
    })},
    delivery:d.branch?{branch:d.branch,target:d.target,commits:d.commits||0,waiting:d.waiting,merges:(d.merges||[]).slice(-5),worktree:root+'/worktree'}:undefined,request:live?read(root+'/request.json',null):null}
}
const background=owner=>String(owner||'').startsWith('desktop:')
// Keeps every started project alive while Desktop is open, whichever one is shown.
export function pulseAll(owner){
  const base=path.join(dataRoot,'projects')
  if(!fs.existsSync(base))return []
  const active=[]
  for(const id of fs.readdirSync(base)){
    try{
      const root=path.join(base,id),ctl=read(root+'/control.json')
      if(!['team'].includes(ctl.mode))continue
      const dir=read(root+'/profile.json').directory
      if(!dir||!fs.existsSync(dir)||home(dir)!==root)continue
      active.push(dir)
      // An open dashboard renews its own claim every two seconds.
      if(ctl.owner!==owner&&Date.now()-ctl.beat<6000)continue
      control(dir,{action:'pulse',owner})
    }catch(e){console.error('Software Factory could not supervise '+id,e.message)}
  }
  return active
}
function launch(root,dir,epoch,n=1){
  const own=seat(root,n)
  fs.mkdirSync(own,{recursive:true,mode:0o700})
  const log=fs.openSync(own+'/worker.log','a',0o600)
  try{
    const node=read(engine+'/runtime.json').node
    const worker=spawn(node,[engine+'/worker.mjs',dir,epoch,...(n>1?[String(n)]:[])],{cwd:engine,detached:true,stdio:['ignore',log,log]})
    worker.unref()
    return worker.pid
  }finally{fs.closeSync(log)}
}
// The sessions beside the first. Each starts when it is wanted and the computer has room for it.
// One after another, so that each sees the memory the others already use.
function others(root,dir,ctl,now){
  const settled=n=>{const s=read(seat(root,n)+'/status.json');return read(seat(root,n)+'/lock.json').epoch===ctl.epoch&&Date.parse(s.updated)>=(n>1?read(seat(root,n)+'/spawn.json').at||0:ctl.spawned||0)&&!['Discovery','Baseline','Regression'].includes(s.phase)}
  for(const n of seats.slice(1)){
    if(working(root,n)){wake(root,dir,ctl,now,false,n);continue}
    if(!needed(root,n)||!working(root)||seats.some(k=>k<n&&working(root,k)&&!settled(k)))continue
    const mark=seat(root,n)+'/spawn.json',last=read(mark)
    if(now-(last.at||0)<(last.refused?30000:10000))continue
    const reason=refused(root,read(root+'/profile.json'))
    if(reason){save(mark,{at:now,refused:reason});continue}
    save(mark,{at:now,epoch:ctl.epoch})
    const pid=launch(root,dir,ctl.epoch,n)
    if(last.epoch===ctl.epoch)event(root,'worker-restarted',{pid,epoch:ctl.epoch,session:n})
  }
}
export function control(dir,input){
  dir=fs.realpathSync(dir)
  const {action,owner,model}=input, root=home(dir)
  if(!['status','pulse','sprint','team','stop','pause','resume','capture','finish','retry','sessions'].includes(action))throw Error('Unknown action')
  if(action==='status')return inspect(dir)
  const file=root+'/control.json',profile=root+'/profile.json'
  const old=read(file,{mode:'off'}), now=Date.now(), p=read(profile)
  if(action==='capture'){
    const req=read(root+'/request.json')
    if(!req.id||req.id!==input.id||owner!==old.owner||!['team'].includes(old.mode))throw Error('Expired capture')
    if(input.mirror)save(root+'/response.json',{id:req.id,mirror:true,focused:input.focused===true})
    else if(input.error)save(root+'/response.json',{id:req.id,error:String(input.error).slice(0,200)})
    else {
      const buf=Buffer.from(input.png||'','base64')
      if(buf.length>5242880||buf.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid PNG')
      fs.writeFileSync(root+'/capture.png',buf,{mode:0o600})
      save(root+'/response.json',{id:req.id})
    }
    return {ok:true}
  }
  if(action==='sessions'){
    const n=Number(input.count)
    if(!Number.isInteger(n)||n<1||n>most)throw Error('Choose 1 to '+most+' sessions')
    if(n>1&&!fs.existsSync(dir+'/.git'))throw Error('More than one session needs a project that is its own Git repository')
    if(n>1&&p.deliver===false)throw Error('More than one session needs delivery, which is switched off in profile.json')
    save(profile,{...p,sessions:n})
    // A new choice is also a new chance for a session that could not start.
    for(const k of seats)if(k>1)fs.rmSync(seat(root,k)+'/spawn.json',{force:true})
    return inspect(dir)
  }
  if(action==='retry'){
    if(old.mode!=='team')throw Error('Start the team first')
    for(const n of seats)if(n===1||working(root,n))save(seat(root,n)+'/retry.json',{utc:new Date().toISOString()})
    return inspect(dir)
  }
  if(action==='finish'){
    if(old.mode!=='team')throw Error('Start or resume the team before finishing')
    // Every session ships its own branch.
    const done=(read(root+'/backlog.json').items||[]).filter(i=>['ready','verified'].includes(i.status)).map(holder)
    for(const n of done.length?new Set(done):[1])save(seat(root,n)+'/finish.json',{utc:new Date().toISOString()})
    return inspect(dir)
  }
  if(action==='stop'||action==='pause'){
    if(action==='pause'&&!['team','sprint'].includes(old.mode))return inspect(dir)
    if(action==='stop')for(const n of seats)for(const f of ['checkpoint','finish'])fs.rmSync(seat(root,n)+'/'+f+'.json',{force:true})
    save(file,{...old,previous:old.mode==='paused'?old.previous:old.mode,mode:action==='stop'?'stopped':'paused',epoch:randomUUID()})
    if(['team'].includes(old.mode))for(const n of seats)wake(root,dir,old,now,true,n)
    return inspect(dir)
  }
  if(action==='pulse'&&!['team'].includes(old.mode))return {...inspect(dir),request:null}
  const lock=read(root+'/lock.json')
  const live=alive(lock.pid),rest=seats.some(n=>n>1&&working(root,n))
  if(action==='pulse'&&old.owner&&old.owner!==owner&&now-old.beat<(background(owner)?6000:15000)&&!background(old.owner))return {...inspect(dir),request:null,other:true}
  if(action!=='pulse'&&(live||rest))throw Error('The factory is already running. Wait for it to stop.')
  if(action==='resume'&&old.mode!=='paused')throw Error('Only paused runs can resume')
  if(action==='resume'&&!p.model)throw Error('Start a run first')
  if(action!=='pulse'){
    if([os.homedir(),'/',dataRoot,engine].includes(dir)||dir.startsWith(dataRoot+'/'))throw Error('Choose a project folder')
    // A new run never reuses the model or focus of an earlier one.
    const resumed=action==='resume'
    const selected=resumed?p.model:model
    if(!selected||!/^[-\w.]+\/[-\w.:/#]+$/.test(selected))throw Error('Pick a model in your OpenCode session, then run /factory again')
    const focus=resumed?p.focus:String(input.focus??'').trim()
    if(!resumed&&(!focus||focus.length>2000))throw Error('Describe the goal, in up to 2000 characters')
    // Earlier versions stored a daily cap, a wait between rounds and a short round limit.
    const {dailyCalls,intervalSeconds,visionModel,...kept}=p
    if(dailyCalls!==undefined&&kept.runSeconds===600)delete kept.runSeconds
    if(!resumed&&focus!==p.focus)fs.rmSync(root+'/plan.json',{force:true})
    save(profile,{runSeconds:7200,keepRuns:12,...kept,model:selected,focus,directory:dir})
  }
  if(action!=='pulse'&&['sprint'].includes(old.mode)&&now-old.beat<10000)throw Error('The factory is starting')
  const ctl=action==='pulse'?{...old,owner,beat:now,...(input.viewer?{viewer:now}:{})}:{...(input.viewer?{viewer:now}:{}),mode:action==='resume'?'team':action,epoch:randomUUID(),owner,beat:now}
  save(file,ctl)
  if(live&&action==='pulse')wake(root,dir,ctl,now)
  const stale=lock.pid&&now-(fs.statSync(root+'/lock.json',{throwIfNoEntry:false})?.mtimeMs||0)<5000
  if(!live&&(!stale||action!=='pulse') && (action!=='pulse'||!old.spawned||now-old.spawned>10000)){
    save(file,{...ctl,spawned:now})
    const pid=launch(root,dir,ctl.epoch)
    if(action==='pulse'&&old.spawned)event(root,'worker-restarted',{pid,epoch:ctl.epoch})
  }
  if(action==='pulse')others(root,dir,ctl,now)
  return inspect(dir)
}

// Runs `fn` over a list with a few workers. Every started call ends before this
// returns, so nothing keeps using a folder or a server after a failure.
export async function spread(list,limit,fn){
  const out=[];let next=0,failure
  await Promise.all(Array.from({length:Math.min(Math.max(1,limit),list.length)},async(_,lane)=>{
    while(next<list.length&&!failure){
      const i=next++
      try{out[i]=await fn(list[i],i,lane)}catch(e){failure??={error:e}}
    }
  }))
  if(failure)throw failure.error
  return out
}
export const together=(...jobs)=>spread(jobs,jobs.length,job=>job())
