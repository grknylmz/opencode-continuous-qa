import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {read,save} from './state.mjs'
import {locked,seat} from './sessions.mjs'

export function event(root,kind,details={}){
  const file=root+'/recoveries.json'
  locked(file+'.lock',()=>save(file,[...read(file,[]),{utc:new Date().toISOString(),kind,...details}].slice(-50)))
}

// Never signal an arbitrary process from a stale PID file.
export function wake(root,dir,ctl,now=Date.now(),stop=false,session=1){
  const file=seat(root,session)+'/lock.json'
  const {pid,epoch}=read(file)
  if(!Number.isInteger(pid)||pid<2||!epoch||epoch!==ctl.epoch)return
  const age=now-(fs.statSync(file,{throwIfNoEntry:false})?.mtimeMs??now)
  if(!stop&&age<16000)return
  try{
    const command=execFileSync('/bin/ps',['-ww','-p',String(pid),'-o','command='],{encoding:'utf8',timeout:1500}).trim()
    const worker=new URL('./worker.mjs',import.meta.url)
    if(!command.endsWith(' '+decodeURIComponent(worker.pathname)+' '+dir+' '+epoch+(session>1?' '+session:'')))return
    const signal=stop?'SIGTERM':age>150000?'SIGKILL':age>90000?'SIGTERM':'SIGCONT'
    process.kill(pid,signal)
    if(signal==='SIGTERM')process.kill(pid,'SIGCONT')
    if(!stop)event(root,'stalled-worker',{pid,signal,session:session>1?session:undefined,age:Math.round(age)})
  }catch{} // The worker may have exited between the identity check and the signal.
}
