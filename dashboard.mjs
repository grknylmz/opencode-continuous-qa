import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {control,engine,inspect} from './state.mjs'

export function canAcknowledge(s,id,visible){
  return !!id&&s.request?.ready===true&&s.request.id===id&&
    (visible===true||(s.mode==='team'&&!s.requireFocus))
}
export async function dashboard(dir,model,focus){
  const token=randomUUID(),owner=randomUUID()
  let last=Date.now(),origin
  const streams=new Set()
  const pulse=()=>{
    if(!streams.size)return
    last=Date.now()
    try{
      control(dir,{action:'pulse',owner,viewer:true})
      for(const res of streams)if(!res.write('tick\n'))res.destroy()
    }catch{for(const res of streams)res.destroy()}
  }
  const srv=http.createServer(async(req,res)=>{
    const done=(code,body='',type='text/plain')=>{
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; frame-src http://127.0.0.1:*; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; base-uri 'none'"})
      res.end(body)
    }
    try{
      if(req.headers.host!==new URL(origin).host)return done(403)
      if(req.method==='GET'&&req.url==='/')return done(200,fs.readFileSync(engine+'/dashboard.html','utf8').replace('location.hash.slice(1)',JSON.stringify(token)),'text/html')
      if(req.headers['x-qa']!==token)return done(403)
      // A tab-scoped stream keeps supervision independent of browser timer throttling.
      if(req.method==='GET'&&req.url==='/live'){
        res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
        streams.add(res)
        res.on('close',()=>streams.delete(res))
        res.write('open\n')
        return
      }
      if(req.method==='GET'){
        const s=inspect(dir)
        const folder=s.patch?s.run:s.teamRun
        if(!folder||path.dirname(folder)!==s.root+'/runs'||!fs.existsSync(folder))return done(404)
        const f=({'/patch':'verified.patch','/before':'before.png','/mobileBefore':'before-mobile.png','/mobileAfter':'after-mobile.png','/after':fs.readdirSync(folder).filter(x=>/^after-\d.png$/.test(x)).sort().pop()})[req.url]
        if(typeof f!=='string'||!fs.existsSync(folder+'/'+f))return done(404)
        return done(200,fs.readFileSync(folder+'/'+f),f.endsWith('png')?'image/png':'text/plain')
      }
      if(req.method!=='POST'||req.headers.origin!==origin)return done(403)
      let body=''
      for await(const b of req){body+=b;if(body.length>8192)return done(413)}
      const {action,id,visible,settings}=JSON.parse(body)
      if(!['pulse','start','team','stop','pause','resume','finish'].includes(action))return done(400)
      last=Date.now()
      const s=control(dir,{action,owner,viewer:true,model,focus:settings?.focus})
      if(canAcknowledge(s,id,visible))control(dir,{action:'capture',owner,id,mirror:true,focused:visible===true})
      done(200,JSON.stringify({...s,project:path.basename(dir),model:s.live||['team','desktop','paused'].includes(s.mode)?s.model:model,suggestedFocus:focus}),'application/json')
    }catch(e){done(200,JSON.stringify({error:e.message}),'application/json')}
  })
  await new Promise((resolve,reject)=>srv.on('error',reject).listen(0,'127.0.0.1',resolve))
  origin='http://127.0.0.1:'+srv.address().port
  const close=()=>{clearInterval(timer);for(const stream of streams)stream.destroy();streams.clear();srv.close();srv.closeAllConnections?.()}
  const timer=setInterval(()=>{pulse();if(Date.now()-last>86400000)close()},2000)
  timer.unref?.()
  return {url:origin+'/',close}
}
