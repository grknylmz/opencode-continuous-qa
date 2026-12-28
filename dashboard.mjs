import fs from 'node:fs'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import module from 'node:module'
import {request} from './backlog.mjs'
import {exported,shot,snapshot} from './floor.mjs'
import {control,engine,home} from './state.mjs'

export function canAcknowledge(s,id,visible){
  return !!id&&s.request?.ready===true&&s.request.id===id&&
    (visible===true||(s.mode==='team'&&!s.requireFocus))
}
// OpenCode runs plugins in Bun, the terminal command runs in Node.
const plain=text=>process.versions.bun?new Bun.Transpiler({loader:'ts'}).transformSync(text):module.stripTypeScriptTypes(text)
// The factory floor as a local page. The native panel draws the same view.
export async function dashboard(dir){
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
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'self'; frame-src http://127.0.0.1:* about:; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'"})
      res.end(body)
    }
    try{
      if(req.headers.host!==new URL(origin).host)return done(403)
      const url=new URL(req.url,origin)
      if(req.method==='GET'&&url.pathname==='/')return done(200,fs.readFileSync(engine+'/web/index.html','utf8').replace('/*KEY*/""',JSON.stringify(token)),'text/html')
      if(req.method==='GET'&&url.pathname==='/web.js')return done(200,fs.readFileSync(engine+'/web/web.js'),'text/javascript')
      if(req.method==='GET'&&url.pathname==='/floor.js')return done(200,plain(fs.readFileSync(engine+'/gui/floor.ts','utf8')),'text/javascript')
      const icon=/^\/icons\/(sf-[a-z]+)\.svg$/.exec(url.pathname)
      if(req.method==='GET'&&icon&&fs.existsSync(engine+'/gui/icons/'+icon[1]+'.svg'))return done(200,fs.readFileSync(engine+'/gui/icons/'+icon[1]+'.svg'),'image/svg+xml')
      const picture=/^\/shot\/(\d+)\/(\d+)\/([a-z-]+)$/.exec(url.pathname),saved=/^\/export\/(\d+)$/.exec(url.pathname)
      if(req.method==='GET'&&picture&&url.searchParams.get('k')===token)return done(200,shot(dir,picture[1],picture[2],picture[3]),'image/png')
      if(req.method==='GET'&&saved&&url.searchParams.get('k')===token){
        const file=exported(dir,saved[1])
        res.setHeader('Content-Disposition','attachment; filename="'+file.name+'"')
        return done(200,file.html,'text/html; charset=utf-8')
      }
      if(req.headers['x-qa']!==token)return done(403)
      // A tab-scoped stream keeps supervision independent of browser timer throttling.
      if(req.method==='GET'&&url.pathname==='/live'){
        res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
        streams.add(res)
        res.on('close',()=>streams.delete(res))
        res.write('open\n')
        return
      }
      if(req.method!=='POST'||req.headers.origin!==origin)return done(403)
      let body=''
      for await(const b of req){body+=b;if(body.length>8192)return done(413)}
      const {action,id,visible,item,attempt,full,op,to,text,kind,...x}=JSON.parse(body)
      if(!['floor','backlog','stop','pause','resume','finish','retry','sessions'].includes(action))return done(400)
      last=Date.now()
      if(action==='backlog')request(dir,{op,id:x.target??id,to,text,kind,ids:x.ids})
      else if(action!=='floor')control(dir,{action,owner,viewer:true,count:x.count})
      const s=snapshot(dir,item,{attempt,full,seat:x.seat})
      if(action==='floor'&&canAcknowledge(s,id,visible)){
        control(dir,{action:'pulse',owner,viewer:true})
        control(dir,{action:'capture',owner,id,mirror:true,focused:visible===true})
      }
      done(200,JSON.stringify(s),'application/json')
    }catch(e){done(200,JSON.stringify({error:e.message}),'application/json')}
  })
  await new Promise((resolve,reject)=>srv.on('error',reject).listen(0,'127.0.0.1',resolve))
  origin='http://127.0.0.1:'+srv.address().port
  const close=()=>{clearInterval(timer);for(const stream of streams)stream.destroy();streams.clear();srv.close();srv.closeAllConnections?.()}
  const timer=setInterval(()=>{pulse();if(Date.now()-last>86400000)close()},2000)
  timer.unref?.()
  return {url:origin+'/',close}
}
