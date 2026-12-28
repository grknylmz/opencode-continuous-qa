import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import {hash,read,save} from './state.mjs'
import {breathe,dependencies,diagnostic,installed,restricted} from './workspace.mjs'
import {freePort,ready} from './web.mjs'

// Keeps a few sandboxed copies of the project warm across rounds. Starting a
// large application for every check would take longer than the checks.
export function createPool({root,dir,profile,track=c=>c,tell=()=>{}}){
  const home=root+'/slots',pids=home+'/servers.json',slots=new Map()
  const lockfile=()=>['package-lock.json','pnpm-lock.yaml','yarn.lock','bun.lock'].map(f=>dir+'/'+f).filter(f=>fs.existsSync(f)).map(f=>hash(fs.readFileSync(f))).join()+(Array.isArray(profile().dependencies)?profile().dependencies.join()+installed(dir,profile().dependencies).join():'')
  function reap(){
    for(const {pid,cwd} of read(pids,[])){
      if(!Number.isInteger(pid)||pid<2)continue
      try{
        // Only stop a leftover that still names this private folder.
        const command=execFileSync('/bin/ps',['-ww','-p',String(pid),'-o','command='],{encoding:'utf8',timeout:3000})
        if(command.includes(cwd))process.kill(-pid,'SIGKILL')
      }catch{}
    }
    fs.rmSync(pids,{force:true})
    if(fs.existsSync(home))for(const f of fs.readdirSync(home))if(f.startsWith('scratch-'))fs.rmSync(home+'/'+f,{recursive:true,force:true})
  }
  reap()
  function walk(src,rel='',out=[]){
    for(const e of fs.readdirSync(src+'/'+rel,{withFileTypes:true})){
      const f=rel?rel+'/'+e.name:e.name
      if(e.isDirectory())walk(src,f,out)
      else if(e.isFile())out.push(f)
    }
    return out
  }
  async function slot(name){
    if(!slots.has(name)){
      const cwd=home+'/'+name,mark=home+'/'+name+'.json',lock=lockfile()
      let saved=read(mark)
      if(saved.lock!==lock||!fs.existsSync(cwd)){
        fs.rmSync(cwd,{recursive:true,force:true});fs.mkdirSync(cwd,{recursive:true})
        saved={lock,files:{}}
        tell('Team','Copying dependencies into the sandbox')
        await dependencies(dir,cwd,profile())
      }
      slots.set(name,{name,cwd,mark,lock,files:saved.files||{}})
    }
    return slots.get(name)
  }
  async function sync(name,src){
    const s=await slot(name),next={},changed=[]
    for(const f of walk(src)){
      breathe()
      const data=fs.readFileSync(src+'/'+f)
      next[f]=hash(data)
      if(s.files[f]===next[f]&&fs.existsSync(s.cwd+'/'+f))continue
      fs.mkdirSync(path.dirname(s.cwd+'/'+f),{recursive:true})
      fs.writeFileSync(s.cwd+'/'+f,data,{mode:fs.statSync(src+'/'+f).mode&0o755})
      changed.push(f)
    }
    for(const f of Object.keys(s.files))if(!next[f]){fs.rmSync(s.cwd+'/'+f,{force:true});changed.push(f)}
    s.files=next
    if(changed.length)save(s.mark,{lock:s.lock,files:next})
    return changed
  }
  function stop(s){
    for(const c of s.children||[])c.stop()
    s.children=[];s.origin=undefined
  }
  async function start(s){
    stop(s)
    const began=Date.now()
    tell('Team','Starting the app ('+(s.name==='stable'?'current version':'version with changes')+')')
    const p=profile(),ports={port:await freePort(),port2:await freePort(),port3:await freePort()}
    const fill=x=>x.replace(/\{(port[23]?)\}/g,(_,k)=>ports[k])
    const env=Object.fromEntries(Object.entries(p.env||{}).map(([k,v])=>[k,fill(String(v))]))
    // A cache from an earlier process can keep a development page reloading.
    for(const f of p.clean||[])if(typeof f==='string'&&!path.isAbsolute(f)&&!f.split('/').includes('..'))fs.rmSync(s.cwd+'/'+f,{recursive:true,force:true})
    const log=[],file=home+'/'+s.name+'.log'
    fs.writeFileSync(file,'',{mode:0o600})
    let written=0
    const launch=argv=>{
      const c=track(restricted(s.cwd,argv.map(fill),{env,loopback:p.loopback===true}))
      const tail=d=>{if(written<4e6){written+=d.length;fs.appendFileSync(file,d)}log.push(d.toString());while(log.length>60)log.shift()}
      c.stdout.on('data',tail);c.stderr.on('data',tail)
      c.tail=()=>log.join('').replace(/\x1b\[[0-9;]*m/g,'').trim().slice(-500)
      s.children.push(c)
      return c
    }
    for(const argv of p.services||[])launch(argv)
    const child=launch(p.serve)
    save(pids,[...slots.values()].flatMap(x=>(x.children||[]).map(c=>({pid:c.pid,cwd:x.cwd}))))
    const origin='http://127.0.0.1:'+ports.port
    try{await ready(origin,p,child,p.startSeconds||300)}catch(e){stop(s);throw e}
    s.origin=origin;s.child=child
    tell('Team','The app is running ('+Math.round((Date.now()-began)/1000)+' s)')
  }
  // Memory of a server and everything it started. Each runs in a group of its own.
  function memory(){
    const sum=new Map()
    try{for(const line of execFileSync('/bin/ps',['-axo','pgid=,rss='],{encoding:'utf8',timeout:5000}).split('\n')){const [g,kb]=line.trim().split(/\s+/).map(Number);if(g)sum.set(g,(sum.get(g)||0)+kb/1024**2)}}catch{}
    return s=>(s.children||[]).reduce((n,c)=>n+(sum.get(c.pid)||0),0)
  }
  // Checks that run side by side share one server. Only the first prepares it.
  const queue=new Map()
  function inTurn(name,fn){
    const job=(queue.get(name)||Promise.resolve()).then(fn)
    queue.set(name,job.catch(()=>{}))
    return job
  }
  return {
    backend:(name,src)=>inTurn(name,async()=>{
      const changed=await sync(name,src),s=slots.get(name)
      const dead=!s.origin||s.child.exitCode!==null||s.child.signalCode
      if(dead||changed.some(f=>/(^|\/)(package(-lock)?\.json|next\.config\.\w+|vite\.config\.\w+|drizzle\/)/.test(f)))await start(s)
      else if(changed.length)await wait(1500) // Let the development server notice the edit.
      return s.origin
    }),
    // Server errors logged during a check explain a failed page better than its status.
    mark:name=>fs.statSync(home+'/'+name+'.log',{throwIfNoEntry:false})?.size||0,
    errors(name,from){
      const file=home+'/'+name+'.log'
      if(!fs.existsSync(file))return
      const text=fs.readFileSync(file).subarray(from).toString().replace(/\x1b\[[0-9;]*m/g,'')
      const found=[...new Set(text.split('\n').filter(l=>/⨯|\b\w*Error: |Module not found|Parsing .* failed/.test(l)&&!/aborted|ECONNRESET/.test(l)).map(l=>l.trim().slice(0,300)))]
      return found.length?diagnostic(found.slice(0,8).join('\n')):undefined
    },
    workspace:(name,src)=>inTurn(name,async()=>{await sync(name,src);return slots.get(name).cwd}),
    // Development servers grow for hours. Between rounds is the time to start afresh.
    trim(limit=Number(profile().serverMemoryGB)||Math.max(3,os.totalmem()/1024**3/8)){
      const used=memory(),big=[...slots.values()].filter(s=>s.origin&&used(s)>limit)
      for(const s of big){tell('Team','Closing the app ('+(s.name==='stable'?'current version':'version with changes')+'), because it uses '+used(s).toFixed(1)+' GB of memory. It starts again when it is needed');stop(s)}
      return big.length
    },
    // A session without work gives its memory back. The copies stay.
    rest(){
      const open=[...slots.values()].filter(s=>s.origin)
      for(const s of open)stop(s)
      if(open.length)tell('Team','Closed the app while there is nothing to do')
    },
    close(){for(const s of slots.values())stop(s);fs.rmSync(pids,{force:true})}
  }
}
