import {wake,event} from './recovery.mjs'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {createHash,randomUUID} from 'node:crypto'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
export const engine=path.dirname(fileURLToPath(import.meta.url))
export const dataRoot=path.join(os.homedir(),'.local/share/continuous-qa')
export const hash=s=>createHash('sha256').update(s).digest('hex')
export const read=(f,other={})=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){if(e.code==='ENOENT')return other;throw e}}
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
  const live=alive(read(root+'/lock.json').pid)
  const team=read(root+'/team.json'), budget=read(root+'/budget.json')
  const recoveries=read(root+'/recoveries.json',[])
  const plan=read(root+'/plan.json')
  return {...state,root,requireFocus:p.requireFocus===true,queue:plan.queue,planning:plan.current,recoveries:recoveries.slice(-5),teamRun:team.run,teamPatch:team.run&&team.run+'/verified.patch',bank:team.tests?.length,calls:budget.day===new Date().toISOString().slice(0,10)?budget.calls:0,model:p.model,dailyCalls:p.dailyCalls,intervalSeconds:p.intervalSeconds,focus:p.focus,mode:ctl.mode,live,request:live?read(root+'/request.json',null):null}
}
export function control(dir,input){
  dir=fs.realpathSync(dir)
  const {action,owner,model}=input, root=home(dir)
  if(!['status','pulse','start','once','sprint','team','stop','pause','resume','capture'].includes(action))throw Error('Unknown action')
  if(action==='status')return inspect(dir)
  const file=root+'/control.json',profile=root+'/profile.json'
  const old=read(file,{mode:'off'}), now=Date.now(), p=read(profile)
  if(action==='capture'){
    const req=read(root+'/request.json')
    if(!req.id||req.id!==input.id||owner!==old.owner||!['desktop','team'].includes(old.mode))throw Error('Expired capture')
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
  if(action==='stop'||action==='pause'){
    if(action==='pause'&&!['team','desktop','once','sprint'].includes(old.mode))return inspect(dir)
    if(action==='stop')fs.rmSync(root+'/checkpoint.json',{force:true})
    save(file,{...old,previous:old.mode==='paused'?old.previous:old.mode,mode:action==='stop'?'stopped':'paused',epoch:randomUUID()})
    if(['team','desktop'].includes(old.mode))wake(root,dir,old,now,true)
    return inspect(dir)
  }
  if(action==='pulse'&&!['desktop','team'].includes(old.mode))return {...inspect(dir),request:null}
  const lock=read(root+'/lock.json')
  const live=alive(lock.pid)
  if(action==='pulse'&&old.owner&&old.owner!==owner&&now-old.beat<15000)return {...inspect(dir),request:null,other:true}
  if(action!=='pulse'&&live)throw Error('QA is already running. Wait for the worker to stop.')
  if(action==='resume'&&old.mode!=='paused')throw Error('Only paused runs can resume')
  if(action==='resume'&&!p.model)throw Error('Select Start first')
  if(action!=='pulse'){
    if([os.homedir(),'/',dataRoot,engine].includes(dir)||dir.startsWith(dataRoot+'/'))throw Error('Choose a project folder')
    const selected=model||p.model
    if(!selected||!/^[-\w.]+\/[-\w.:/#]+$/.test(selected))throw Error('Select a model first')
    if(['start','team'].includes(action)&&input.settings){
      const {focus,dailyCalls,intervalSeconds}=input.settings
      if(typeof focus!=='string'||focus.length>400||!Number.isInteger(dailyCalls)||dailyCalls<1||dailyCalls>500||!Number.isInteger(intervalSeconds)||intervalSeconds<30||intervalSeconds>86400)throw Error('Check model budget and interval')
      Object.assign(p,{focus,dailyCalls,intervalSeconds})
    }
    save(profile,{intervalSeconds:300,dailyCalls:40,runSeconds:600,keepRuns:12,...p,model:selected,directory:dir})
  }
  if(action!=='pulse'&&['once','sprint'].includes(old.mode)&&now-old.beat<10000)throw Error('QA is starting')
  const ctl=action==='pulse'?{...old,owner,beat:now}:{mode:action==='resume'?(old.previous||'desktop'):action==='start'?'desktop':action,epoch:randomUUID(),owner,beat:now}
  save(file,ctl)
  if(live&&action==='pulse')wake(root,dir,ctl,now)
  const stale=lock.pid&&now-(fs.statSync(root+'/lock.json',{throwIfNoEntry:false})?.mtimeMs||0)<5000
  if(!live&&(!stale||action!=='pulse') && (action!=='pulse'||!old.spawned||now-old.spawned>10000)){
    save(file,{...ctl,spawned:now})
    const log=fs.openSync(root+'/worker.log','a',0o600)
    try{
      const node=read(engine+'/runtime.json').node
      const worker=spawn(node,[engine+'/worker.mjs',dir,ctl.epoch],{cwd:engine,detached:true,stdio:['ignore',log,log]})
      worker.unref()
      if(action==='pulse'&&old.spawned)event(root,'worker-restarted',{pid:worker.pid,epoch:ctl.epoch})
    }finally{fs.closeSync(log)}
  }
  return inspect(dir)
}
