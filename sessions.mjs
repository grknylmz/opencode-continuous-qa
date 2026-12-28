import fs from 'node:fs'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {alive,read,save} from './state.mjs'

// Several sessions can work on one goal at the same time. Each has a process,
// branch, worktree and app servers of its own. The backlog, the records and the
// settings belong to all of them. Session 1 keeps its files in the project's
// folder, as it did when there was only one.
export const most=3
export const seat=(root,n=1)=>n>1?root+'/sessions/'+n:root
export const seats=Array.from({length:most},(_,i)=>i+1)
export const count=p=>Number.isInteger(p?.sessions)?Math.min(most,Math.max(1,p.sessions)):1
export const owner=i=>i.session||1
export function working(root,n=1){
  // A lock that is being written belongs to a worker that is just starting.
  try{return alive(read(seat(root,n)+'/lock.json').pid)}catch{return true}
}
// Held for a moment only. A lock left by a crash is removed.
export function locked(lock,fn,{stale=5000,patience=6000,name='The factory'}={}){
  fs.mkdirSync(lock.slice(0,lock.lastIndexOf('/')),{recursive:true,mode:0o700})
  for(const began=Date.now();;){
    try{fs.mkdirSync(lock);break}
    catch(e){
      if(e.code!=='EEXIST')throw e
      if(Date.now()-(fs.statSync(lock,{throwIfNoEntry:false})?.mtimeMs??Date.now())>stale){fs.rmSync(lock,{recursive:true,force:true});continue}
      if(Date.now()-began>patience)throw Error(name+' is busy. Try again')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15)
    }
  }
  try{return fn()}finally{fs.rmSync(lock,{recursive:true,force:true})}
}
// Work that takes minutes and that only one session may do at a time. It ends
// with the session that does it, also after a crash. Returns how to end it.
export function claim(root,name,session=1){
  const file=root+'/turns/'+name+'.json'
  return locked(root+'/turns.lock',()=>{
    const x=read(file),mine=x.pid===process.pid&&x.session===session
    if(x.pid&&!mine&&alive(x.pid)&&read(seat(root,x.session)+'/lock.json').pid===x.pid)return
    save(file,{pid:process.pid,session})
    return ()=>{const now=read(file);if(now.pid===process.pid&&now.session===session)fs.rmSync(file,{force:true})}
  })
}
export async function turn(root,name,session,current=()=>true,waiting=()=>{}){
  for(let told=false;;told=true){
    if(!current())throw Error('Cancelled')
    const done=claim(root,name,session)
    if(done)return done
    if(!told)waiting()
    await wait(300)
  }
}
// A session beyond the chosen number still ships what it finished.
export function needed(root,n){
  if(n<=count(read(root+'/profile.json'))||fs.existsSync(seat(root,n)+'/finish.json'))return true
  const own=(read(root+'/backlog.json').items||[]).filter(i=>owner(i)===n)
  return own.some(i=>i.status==='verified')&&!own.some(i=>i.status==='ready')
}
// Why another session cannot start now, if there is a reason.
const room=dir=>{try{const s=fs.statfsSync(dir);return s.bavail*s.bsize}catch{return Infinity}}
export function refused(root,p){
  const gb=1024**3,servers=p.reuse||read(root+'/setup.json').found?.reuse
  const need=Number(p.sessionMemoryGB)>0?Number(p.sessionMemoryGB):servers?10:2
  let free=os.freemem()
  // macOS keeps files in free memory, so only its own measure tells what is left.
  if(process.platform==='darwin')try{free=os.totalmem()*Number(execFileSync('/usr/sbin/sysctl',['-n','kern.memorystatus_level'],{encoding:'utf8',timeout:1500}))/100}catch{return}
  if(free<need*gb)return 'Waits for free memory. It needs about '+need+' GB and '+Math.floor(free/gb)+' GB are free.'
  // How much is swapped out says little, because macOS leaves it there for days.
  // It matters when the system is out of memory, or when the disk has no room for more.
  if(process.platform==='darwin')try{
    if(Number(execFileSync('/usr/sbin/sysctl',['-n','kern.memorystatus_vm_pressure_level'],{encoding:'utf8',timeout:1500}))>=4)return 'Waits for free memory. The computer has none left right now.'
  }catch{}
  const disk=room(root)
  if(disk<need*gb)return 'Waits for free disk space. Memory moves there when it runs short. It needs about '+need+' GB and '+Math.floor(disk/gb)+' GB are free.'
}
