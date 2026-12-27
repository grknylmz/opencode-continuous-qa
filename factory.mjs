#!/usr/bin/env node
import {execFileSync} from 'node:child_process'
import {read,engine} from './state.mjs'
const [action='status',model,...words]=process.argv.slice(2),focus=words.join(' ')||undefined
if(action==='watch'){await (await import('./feed.mjs')).watch(model,undefined,{brief:focus==='results'});process.exit(0)}
if(action==='add'){
  const {add}=await import('./backlog.mjs'),{home}=await import('./state.mjs'),item=add(home(process.cwd()),{detail:[model,...words].join(' '),source:'you',kind:'feature'},true)
  console.log('Added #'+item.id+' · '+item.title);process.exit(0)
}
if(action==="replay"){await (await import("./replay.mjs")).replayPatch(process.cwd(),model);process.exit(0)}
if(action==='sessions'){
  const {control}=await import('./state.mjs')
  console.log('Parallel sessions: '+control(process.cwd(),{action,count:model}).sessions.count);process.exit(0)
}
if(!['sprint','status','pause','stop','resume','team','finish','dashboard'].includes(action))throw Error('Use team or sprint with provider/model and a goal, add with a backlog item, sessions with a number, or dashboard, finish, pause, resume, stop, replay, status')
const run=(action)=>{
  let raw
  for(let retry=0;retry<12;retry++){
    try{raw=execFileSync(read(engine+'/runtime.json').cli,['api','POST','/api/rpc/software-factory/control','-H','x-opencode-directory:'+process.cwd(),'-d',JSON.stringify({input:{data:JSON.stringify({action,model,focus})}})],{encoding:'utf8',stdio:['ignore','pipe','pipe']});break}
    catch(e){if(!String(e.stdout).includes('rpc.unavailable')||retry===11)throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,500)}
  }
  const data=JSON.parse(JSON.parse(raw).output.data)
  if(data.error)throw Error(data.error)
  return data
}
let state=run(action)
if(['sprint'].includes(action)){
  const started=Date.now()
  let prev=''
  for(;;){
    await new Promise(r=>setTimeout(r,1500))
    state=run('status')
    const message=[state.phase,state.detail].filter(Boolean).join(' · ')
    if(message!==prev){console.error(message);prev=message}
    if(!state.live && state.mode!==action)break
    if(!state.live && Date.now()-started>10000)throw Error('Worker ended early. See '+state.root+'/worker.log')
  }
  if(!['Verified','Built','Passed','Covered','Merged'].includes(state.phase))process.exitCode=1
}
console.log(JSON.stringify(state,null,2))
