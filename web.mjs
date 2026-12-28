import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {read,save} from './state.mjs'
const mime={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',woff2:'font/woff2'}
const actions=['fill','click','select','check','uncheck','enter','goto','back','reload','remember']
const assertions=['text','value','visible','hidden','checked','unchecked','enabled','disabled','contains','fits','url']
export function validate(t){
  if(Array.isArray(t?.steps))for(const s of t.steps){
    if(['assertion','assert'].includes(s.op))s.op=s.type
    if(s.expected!==undefined&&s.value===undefined)s.value=String(s.expected)
    if(['goto','url','back','reload','remember'].includes(s.op)&&s.selector===undefined)s.selector='html'
  }
  if(!t||!Array.isArray(t.steps)||t.steps.length>40||!t.steps.some(s=>assertions.includes(s.op))||!t.title)throw Error('Missing assertions or test name')
  if(t.route!==undefined&&!local(t.route))throw Error('Test route must be a local path')
  if(t.viewport!==undefined&&!Object.hasOwn(viewports,t.viewport))throw Error('Use viewport phone or desktop')
  const kept=new Map()
  for(const s of t.steps){
    // The reason goes back to an agent, so it names what is wrong.
    const wrong=!actions.concat(assertions).includes(s.op)?'unknown operation '+String(s.op).slice(0,40):typeof s.selector!=='string'||!s.selector?s.op+' needs a selector':s.selector.length>240?'a selector can have up to 240 characters':typeof (s.value??'')!=='string'?'the value of '+s.op+' must be a string':s.value?.length>4000?'a value can have up to 4000 characters':/:(has-)?text\(/.test(s.selector.replace(/:(has-)?text\((["'])(?:(?!:(has-)?text\()[\s\S])*\2\)$/,''))?':text("...") and :has-text("...") can stand only once, at the end of a selector':''
    if(wrong)throw Error('Invalid test step '+(t.steps.indexOf(s)+1)+': '+wrong)
    if(['fill','select','text','value','contains','url','goto','remember'].includes(s.op)&&typeof s.value!=='string')throw Error('Missing expected value')
    if(['contains','url'].includes(s.op)&&!s.value)throw Error('Empty assertion')
    if(s.op==='remember'){if(!/^[a-z]\w{0,20}$/i.test(s.value)||s.value==='unique')throw Error('Remember an address or a text under a short name');kept.set(s.value,s.selector==='html'?'address':'text')}
    const known=kept.get(place(s.value))
    if(s.op==='goto'&&!local(s.value)&&known!=='address')throw Error('Navigate to a local path or a remembered {name} only')
    if(s.op==='url'&&place(s.value)&&known!=='address')throw Error('No address was remembered as '+s.value)
    if(['fill','text','value','contains'].includes(s.op)&&known==='address')throw Error(s.value+' is an address. To compare a text, remember it with the selector of its element')
  }
  return t
}
export const viewports={desktop:{width:1100,height:760},phone:{width:390,height:844}}
// The name in a value such as {request}, an address or a text the test remembered earlier.
const place=v=>/^\{(\w+)\}$/.exec(v)?.[1]
const recalls=['goto','url','fill','text','value','contains']
export const local=p=>typeof p==='string'&&/^\/(?![\/\\])/.test(p)&&p.length<=400
// Each execution gets its own token so tests can create distinct records on a
// long-lived server. Results are masked so separate executions stay comparable.
const token=()=>randomUUID().slice(0,8)
export const expand=(test,id)=>test&&JSON.parse(JSON.stringify(test).replaceAll('{unique}',id))
const mask=(result,id)=>JSON.parse(JSON.stringify(result).replaceAll(id,'{unique}'))

// Serialized into the isolated preview and into the independent Chromium replay.
// Runs one step. The callers own ordering, so a full page navigation can resume.
export async function runStep({s,limit}){
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const norm=x=>String(x??'').replace(/\s+/g,' ').trim()
  const seen=e=>{const r=e.getBoundingClientRect(),c=getComputedStyle(e);return r.width>0&&r.height>0&&c.visibility!=='hidden'&&c.opacity!=='0'}
  const names=e=>[e.innerText,e.getAttribute('aria-label'),e.getAttribute('placeholder'),e.getAttribute('title'),...[...(e.labels||[])].map(l=>l.innerText),e.matches('input[type=submit],input[type=button]')?e.value:''].map(norm).filter(Boolean)
  const {op,selector,value}=s
  const action=['fill','click','select','check','uncheck','enter'].includes(op)
  const parts=/^([\s\S]*?):(has-)?text\((["'])([\s\S]*)\3\)$/.exec(selector),named=parts&&{css:parts[1]||'*',part:!!parts[2],name:norm(parts[4])}
  const expires=Date.now()+limit
  // Layout can differ between two places that show the same remembered text.
  const plain=s.recalled?norm:x=>x
  let el,actual='',ok=false,kept='',since=0,near=''
  do{
    if(op==='url'){
      actual=location.pathname+location.search;ok=actual.includes(value)
      if(!ok)await wait(90)
      continue
    }
    let list
    try{list=[...document.querySelectorAll(named?named.css:selector)]}catch{return {ok:false,invalid:'Invalid CSS selector '+selector}}
    if(named){
      const all=list.filter(seen),within=e=>names(e).filter(n=>n.includes(named.name)).sort((a,b)=>a.length-b.length)[0]
      list=all.filter(e=>named.part?named.name&&within(e):names(e).includes(named.name))
      // A longer name is a different control, but it explains why this one is missing.
      near=list.length||!named.name?'':all.map(within).filter(Boolean).sort((a,b)=>a.length-b.length)[0]?.slice(0,100)||''
      list=list.filter(e=>!list.some(o=>o!==e&&e.contains(o)))
    }else if(list.length>1){const shown=list.filter(seen);if(shown.length===1)list=shown}
    if(list.length>1){
      if(Date.now()<expires-limit/2){await wait(90);continue}
      return {ok:false,invalid:'Ambiguous selector '+selector}
    }
    el=list[0]
    // A label stands for its control. By itself it has no value or state.
    if(el?.localName==='label'&&el.control&&['fill','select','check','uncheck','enter','value','checked','unchecked','enabled','disabled'].includes(op))el=el.control
    const visible=!!el&&seen(el)
    if(op==='hidden'){actual=!visible;ok=actual}
    else if(el){
      if(['text','contains'].includes(op)&&el.matches('input,textarea,select'))return {ok:false,invalid:'Use fill or select for entry and value for assertions on '+selector}
      if(op==='remember'){
        if(el.matches('input[type=password],input[type=file]'))return {ok:false,invalid:'Unsupported control'}
        const now=visible?String(el.matches('input,textarea,select')?el.value:el.innerText??el.textContent).trim():''
        // A text that still changes is not the text a person would compare.
        if(now!==kept){kept=now;since=Date.now()}
        ok=kept!==''&&Date.now()-since>=400
        if(!ok)actual=kept?'The text keeps changing':'There is no text to remember'
      }else if(action){
        // Server-rendered React controls ignore input until hydration attaches props.
        const hydrating=(window.next||window.__next_f)&&!Object.keys(el).some(k=>k.startsWith('__reactProps'))
        if(!visible)actual='The control exists but is not shown, for example only on hover'
        if(!visible||el.disabled||hydrating&&Date.now()<expires-400){await wait(80);continue}
        const link=el.closest('a[href]')
        if(el.matches('input[type=file],input[type=password],a[target],a[download]')||link&&link.origin!==location.origin)return {ok:false,invalid:'Unsupported control'}
        el.scrollIntoView({block:'nearest'});el.focus()
        if(op==='click')el.click()
        if(op==='check'||op==='uncheck'){if(el.checked!==(op==='check'))el.click()}
        if(op==='fill'||op==='select'){
          if(op==='fill'&&el.isContentEditable){document.execCommand('selectAll');document.execCommand('insertText',false,value)}
          else{
            const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')?.set
            if(!set)return {ok:false,invalid:'Not a form input'}
            if(op==='select'&&![...(el.options||[])].some(o=>o.value===value))return {ok:false,invalid:'No option with value '+value+' in '+selector}
            set.call(el,value)
            el.dispatchEvent(new Event('input',{bubbles:true}))
            el.dispatchEvent(new Event('change',{bubbles:true}))
          }
        }
        if(op==='enter'&&el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',keyCode:13,bubbles:true,cancelable:true}))){
          // Browsers press a focused button or link on Enter only for real keys.
          if(el.matches('button,a[href],summary,input[type=submit],input[type=button],input[type=reset]'))el.click()
          else if(!el.matches('textarea'))el.form?.requestSubmit()
        }
        ok=true;await wait(160)
      }else if(op==='value'){actual=el.value??el.innerText?.trim();ok=plain(actual)===plain(value)}
      else if(op==='text'||op==='contains'){actual=(el.innerText??el.textContent).trim();ok=visible&&(op==='text'?plain(actual)===plain(value):plain(actual).includes(plain(value)))}
      else {
        const r=el.getBoundingClientRect()
        actual=({visible,checked:el.checked,unchecked:el.checked===false,disabled:el.disabled,enabled:!el.disabled&&visible,fits:visible&&r.left>=0&&r.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1})[op]
        ok=actual===true
        if(!visible&&['visible','enabled','fits'].includes(op))actual='The element exists but is not shown, for example only on hover'
      }
    }
    if(!ok)await wait(90)
  }while(!ok&&Date.now()<expires)
  if(ok&&op==='remember')return {ok,kept}
  if(ok)return {ok,...(!action?{actual:String(actual).slice(0,200)}:{})}
  return {ok:false,actual:String(actual).slice(0,200),...(!el&&!['hidden','url'].includes(op)||action||op==='remember'?{invalid:(actual?actual+': ':'Missing or unavailable ')+selector+(!el&&near?'. There is one named "'+near+'", but :text needs the whole name':'')}:{})}
}
const limitFor=p=>Math.max(500,(p?.stepSeconds||(p?.serve?10:2.5))*1000)
// The Desktop copy keeps its position on the host, so a page load continues the test.
async function stagedReplay({steps,from,checks,status,limit},run,endpoint){
  const post=(path,data)=>fetch(endpoint+path,{method:'POST',body:JSON.stringify(data)})
  let leaving=false
  addEventListener('pagehide',()=>{leaving=true})
  const halt=()=>new Promise(()=>{})
  const finish=async r=>{if(leaving)await halt();await post('',{...r,checks})}
  if(from>0&&['goto','reload'].includes(steps[from-1].op)&&status>=500)return finish({ok:false,at:from-1})
  await new Promise(r=>setTimeout(r,300))
  for(let index=from;index<steps.length;index++){
    let s=steps[index]
    const action=['fill','click','select','check','uncheck','enter','goto','back','reload','remember'].includes(s.op)
    if(s.op==='remember'&&s.selector==='html'){sessionStorage.setItem('factory:'+s.value,location.pathname+location.search);continue}
    if(['goto','url','fill','text','value','contains'].includes(s.op)){const known=/^\{(\w+)\}$/.exec(s.value),value=known&&sessionStorage.getItem('factory:'+known[1]);if(value)s={...s,value,recalled:true}}
    if(action)await post('/step',{from:index+1,checks})
    if(s.op==='goto'){location.assign(s.value);await halt()}
    if(s.op==='reload'){location.reload();await halt()}
    if(s.op==='back'){history.back();await new Promise(r=>setTimeout(r,900));if(leaving)await halt();continue}
    const r=await run({s,limit})
    if(leaving)await halt()
    if(s.op==='remember'&&r.ok)sessionStorage.setItem('factory:'+s.value,r.kept)
    if(!action)checks.push({index,op:s.op,selector:s.selector,ok:r.ok,actual:r.actual??'',...(s.recalled&&!r.ok?{remembered:s.value.slice(0,200)}:{})})
    if(!r.ok)return finish({ok:false,at:index,...(r.invalid?{invalid:r.invalid}:{})})
  }
  await finish({ok:true})
}
async function listen(handler,upgrade){
  const srv=http.createServer((req,res)=>{handler(req,res).catch(()=>{res.writeHead(500);res.end()})})
  await new Promise((resolve,reject)=>srv.on('error',reject).listen(0,'127.0.0.1',resolve))
  const sockets=new Set()
  srv.on('upgrade',(req,socket)=>{
    if(!upgrade)return socket.destroy()
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket))
    upgrade(req,socket)
  })
  return {origin:'http://127.0.0.1:'+srv.address().port,close(){srv.close();srv.closeAllConnections();for(const s of sockets)s.destroy()}}
}
async function signIn(backend,login,jar){
  if(!login)return
  for(let n=0;;n++){
    const r=await fetch(backend+login.path,{method:login.method||'POST',headers:{'content-type':'application/json',origin:backend,...login.headers},body:login.body===undefined?undefined:JSON.stringify(login.body),redirect:'manual',signal:AbortSignal.timeout(120000)})
    if(r.status>=500&&n<10){await wait(500*(n+1));continue}
    if(r.status>=400)throw Error('Test sign-in failed with status '+r.status)
    for(const c of r.headers.getSetCookie())remember(jar,c)
    const body=await r.json().catch(()=>null)
    for(const c of Array.isArray(body?.cookies)?body.cookies:[])if(c?.name)jar.set(String(c.name),String(c.value))
    if(!jar.size)throw Error('Test sign-in returned no cookies')
    return
  }
}
function remember(jar,line){
  const [pair,...attrs]=line.split(';'),i=pair.indexOf('=')
  if(i<1)return
  const name=pair.slice(0,i).trim()
  if(attrs.some(a=>/^\s*max-age=0\s*$/i.test(a)))jar.delete(name)
  else jar.set(name,pair.slice(i+1).trim())
}
export async function freePort(){
  const temp=await listen(async()=>{}),port=new URL(temp.origin).port
  temp.close()
  return port
}
export async function ready(backend,profile,child,seconds){
  const end=Date.now()+seconds*1000
  for(;;){
    if(child.exitCode!==null||child.signalCode||Date.now()>end)throw Error('Local server failed readiness'+(child.tail?.()?'. '+child.tail():''))
    if(await fetch(backend+(profile.health||'/'),{signal:AbortSignal.timeout(15000),redirect:'manual'}).then(r=>r.status<400,()=>false))return
    await wait(200)
  }
}
export async function host(folder,profile,stage,runProcess,running){
  folder=fs.realpathSync(folder)
  let backend=running,child
  if(profile.serve&&!backend){
    const port=await freePort()
    backend='http://127.0.0.1:'+port
    child=runProcess(folder,profile.serve.map(x=>x.replaceAll('{port}',port)))
    try{await ready(backend,profile,child,profile.startSeconds||30)}catch(e){child.stop();throw e}
  }
  const jar=new Map()
  try{if(backend)await signIn(backend,profile.login,jar)}catch(e){child?.stop();throw e}
  const key=randomUUID(), endpoint='/__qa/'+key, id=token()
  let receipt, progress={from:0,checks:[]}
  if(stage)stage=expand(stage,id)
  const csp="default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'none'; sandbox allow-same-origin allow-scripts allow-forms"
  const inject=(content,code)=>{
    const data=JSON.stringify({...progress,steps:stage.steps,status:code,limit:limitFor(profile)}).replaceAll('<','\\u003c')
    const script='window.addEventListener("load",()=>{('+stagedReplay.toString()+')('+data+','+runStep.toString()+',"'+endpoint+'").catch(e=>fetch("'+endpoint+'",{method:"POST",body:JSON.stringify({invalid:String(e)})}))})'
    return Buffer.concat([content,Buffer.from('<script>'+script+'</script>')])
  }
  const srv=await listen(async(req,res)=>{
    const u=new URL(req.url,srv.origin)
    const fail=()=>{res.writeHead(404);res.end()}
    if(u.origin!==srv.origin||req.headers.host!==u.host)return fail()
    if(u.pathname.startsWith(endpoint)&&req.method==='POST'&&req.headers.origin===srv.origin){
      let s='';for await(const chunk of req){s+=chunk;if(s.length>16000)return fail()}
      if(u.pathname===endpoint+'/step')progress=JSON.parse(s)
      else receipt=mask(JSON.parse(s),id)
      res.end('ok');return
    }
    const page=['document','iframe',undefined].includes(req.headers['sec-fetch-dest'])
    if(backend){
      const headers={...req.headers,host:new URL(backend).host,'accept-encoding':'identity'}
      if(headers.origin===srv.origin)headers.origin=backend
      if(headers.referer?.startsWith(srv.origin))headers.referer=backend+headers.referer.slice(srv.origin.length)
      const cookies=new Map((req.headers.cookie||'').split(/;\s*/).filter(c=>c.includes('=')).map(c=>[c.slice(0,c.indexOf('=')),c.slice(c.indexOf('=')+1)]))
      for(const [k,v] of jar)cookies.set(k,v)
      if(cookies.size)headers.cookie=[...cookies].map(([k,v])=>k+'='+v).join('; ')
      delete headers.connection
      await new Promise((resolve,reject)=>{
        const up=http.request(backend+u.pathname+u.search,{method:req.method,headers},async r=>{
          try{
            const out={...r.headers,'cache-control':'no-store','content-security-policy':csp}
            for(const k of ['x-frame-options','content-security-policy-report-only','strict-transport-security','connection','transfer-encoding','keep-alive'])delete out[k]
            for(const c of r.headers['set-cookie']||[])remember(jar,c)
            if(out.location){const to=new URL(out.location,backend);if(to.origin===backend||to.port===new URL(backend).port&&/^(localhost|127\.0\.0\.1)$/.test(to.hostname))out.location=to.pathname+to.search+to.hash}
            if(stage&&page&&r.statusCode!==304&&!(r.statusCode>=300&&r.statusCode<400)&&r.headers['content-type']?.includes('text/html')){
              const body=[];for await(const b of r)body.push(b)
              delete out['content-length'];delete out.etag
              res.writeHead(r.statusCode,out);res.end(inject(Buffer.concat(body),r.statusCode))
            }else{res.writeHead(r.statusCode,out);r.on('error',()=>res.destroy());r.pipe(res)}
            resolve()
          }catch(e){reject(e)}
        })
        up.on('error',reject)
        // An abandoned page must also release its upstream stream.
        res.on('close',()=>up.destroy())
        req.pipe(up)
      })
      return
    }
    const pathname=decodeURIComponent(u.pathname)
    if(pathname.split('/').some(x=>x.startsWith('.'))||pathname.includes('\\'))return fail()
    const f=path.join(folder,pathname.endsWith('/')?pathname+'index.html':pathname)
    if(!f.startsWith(folder+'/')||!fs.statSync(f,{throwIfNoEntry:false})?.isFile()||fs.realpathSync(f)!==f)return fail()
    const type=mime[f.split('.').pop()]
    if(!type)return fail()
    let content=fs.readFileSync(f)
    if(stage&&page&&type.includes('text/html'))content=inject(content,200)
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','Content-Security-Policy':csp})
    res.end(content)
  },backend&&((req,socket)=>{
    // Development servers can hold hydration until their WebSocket connects.
    if(req.headers.host!==new URL(srv.origin).host||req.headers.origin&&req.headers.origin!==srv.origin)return socket.destroy()
    const to=new URL(backend),up=net.connect(Number(to.port),to.hostname)
    const headers={...req.headers,host:to.host,...(req.headers.origin?{origin:backend}:{}),...(jar.size?{cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}:{})}
    up.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n')
    for(const [a,b] of [[socket,up],[up,socket]]){a.on('error',()=>b.destroy());a.on('close',()=>b.destroy());a.pipe(b)}
  }))
  const url=new URL(stage?.route||profile.route||'/',srv.origin)
  if(url.origin!==srv.origin)throw Error('Route must be local')
  return {url:url.href,origin:srv.origin,limit:limitFor(profile),receipt:()=>receipt,close(){srv.close();child?.stop()}}
}
// What a person can see and operate, for agents that write selectors.
export function describe(){
  const seen=e=>{const r=e.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(e).visibility!=='hidden'}
  return {url:location.pathname+location.search,title:document.title,body:document.body.innerText.slice(0,5000),drawn:[...document.querySelectorAll('canvas,svg,img,video')].some(seen),regions:[...document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[role=alert],[role=status],h1,h2,h3,main,nav')].filter(seen).slice(0,40).map(x=>x.outerHTML.slice(0,x.outerHTML.indexOf('>')+1).replace(/ (class|style)="[^"]*"/g,'').slice(0,160)+(/^H\d$/.test(x.tagName)||x.getAttribute('role')==='alert'?x.innerText.slice(0,120):'')),controls:[...document.querySelectorAll('input,button,textarea,select,a[href],[role=button],[role=tab],[role=menuitem],[contenteditable=true]')].filter(seen).slice(0,110).map(x=>{
    const c=x.cloneNode(false);for(const a of [...c.attributes])if(a.name==='class'||a.name==='style'||a.value.length>120)c.removeAttribute(a.name)
    const label=[...(x.labels||[])].map(l=>l.innerText.trim()).join(' '),text=(x.innerText||'').trim().replace(/\s+/g,' ').slice(0,80)
    return c.outerHTML.replace(/<\/\w+>$/,'').slice(0,240)+text+(label?' [label: '+label.slice(0,80)+']':'')+(getComputedStyle(x).opacity==='0'?' [not shown now, for example only on hover. Tests cannot use it]':'')+(x.tagName==='SELECT'?' [options: '+[...x.options].slice(0,12).map(o=>o.value).join(' | ')+']':'')
  })}
}
async function look(page){
  for(let n=0;;n++){
    try{return await page.evaluate(describe)}
    catch(e){
      if(n>5||!/context was destroyed|navigation|Cannot find context/i.test(e.message))throw e
      await page.waitForLoadState('load',{timeout:60000}).catch(()=>{})
      await page.waitForTimeout(500)
    }
  }
}
async function drive(page,h,test,places=Object.create(null)){
  const checks=[]
  await page.waitForTimeout(300)
  // A run stops at the first failure. A selector no browser understands has to
  // show before that, or the test is locked with a step that can never pass.
  const bad=await page.evaluate(list=>{const none=document.createDocumentFragment();return list.findIndex(s=>{try{none.querySelector(s.replace(/:(has-)?text\((["'])[\s\S]*\2\)$/,'')||'*')}catch{return true}})},test.steps.map(s=>s.selector||'html')).catch(()=>-1)
  if(bad>=0)return {ok:false,at:bad,checks,invalid:'Invalid CSS selector '+test.steps[bad].selector}
  for(const [index,step] of test.steps.entries()){
    h.onStep?.(index,step)
    const shot=h.shots?.[index]
    if(shot){
      await page.waitForTimeout(700)
      await page.screenshot({path:shot.path,timeout:15000,animations:'disabled'}).catch(()=>{})
      shot.taken=true;shot.scrollsSideways=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1).catch(()=>undefined)
    }
    const known=recalls.includes(step.op)?places[place(step.value)]:undefined
    const s=known?{...step,value:known,recalled:true}:step
    if(s.op==='remember'&&s.selector==='html'){const u=new URL(page.url());places[s.value]=u.pathname+u.search;continue}
    if(['goto','reload'].includes(s.op)){
      const r=s.op==='reload'?await page.reload({timeout:120000}):await page.goto(h.origin+s.value,{timeout:120000})
      // A not-found page can be the expected result. Server errors never are.
      if(!r||r.status()>=500)return {ok:false,at:index,checks}
      await page.waitForTimeout(300)
      continue
    }
    if(s.op==='back'){await page.goBack({timeout:120000}).catch(()=>{});await page.waitForTimeout(500);continue}
    const action=actions.includes(s.op)
    let r
    for(let n=0;!r;n++){
      try{r=await page.evaluate(runStep,{s,limit:h.limit||2500})}
      catch(e){
        if(n>4||!/context was destroyed|navigation|Cannot find context/i.test(e.message))throw e
        await page.waitForLoadState('load',{timeout:60000}).catch(()=>{})
        if(action&&s.op!=='remember')r={ok:true}
      }
    }
    if(s.op==='remember'&&r.ok)places[s.value]=r.kept
    if(!action)checks.push({index,op:s.op,selector:s.selector,ok:r.ok,actual:r.actual??'',...(s.recalled&&!r.ok?{remembered:s.value.slice(0,200)}:{})})
    if(!r.ok)return {ok:false,at:index,checks,...(r.invalid?{invalid:r.invalid}:{})}
  }
  return {ok:true,checks}
}
// Text that is still being written says little about the page. Wait until it rests.
async function settle(page,ms=5000){
  const end=Date.now()+ms
  for(let last,since=Date.now();Date.now()<end;){
    const now=await page.evaluate(()=>document.body?.innerText??'').catch(()=>undefined)
    if(now===undefined||now!==last){last=now;since=Date.now()}
    else if(Date.now()-since>=700)return
    await page.waitForTimeout(150)
  }
}
// A page that stays open, so an agent can go on from where it stands. Nothing
// here is a result. Tests always run in a session of their own.
export async function openPage(browser,h,{route,viewport='desktop'}={}){
  const context=await browser.newContext({viewport:viewports[viewport],serviceWorkers:'block',acceptDownloads:false})
  const id=token(),places=Object.create(null)
  try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===h.origin?r.continue():r.abort())
    const page=await context.newPage()
    const response=await page.goto(route?h.origin+route:h.url,{timeout:120000})
    if(!response||response.status()>=(route?500:400))throw Error('Preview did not load')
    return {
      async run(steps,image){
        const r=await drive(page,h,expand({steps},id),places)
        await settle(page)
        if(image)await page.screenshot({path:image,timeout:15000,animations:'disabled'}).catch(()=>{})
        return mask({...r,page:await look(page).catch(()=>undefined)},id)
      },
      close:()=>context.close().catch(()=>{})
    }
  }catch(e){await context.close().catch(()=>{});throw e}
}
export async function chromiumRun(browser,h,test,image,viewport=viewports[test?.viewport||'desktop'],inspect=false){
  const context=await browser.newContext({viewport,serviceWorkers:'block',acceptDownloads:false})
  const id=token()
  try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===h.origin?r.continue():r.abort())
    const page=await context.newPage()
    let errors=0;const problems=[]
    page.on('pageerror',e=>{errors++;if(problems.length<5)problems.push(String(e.message).slice(0,300))})
    const active=test&&expand(test,id)
    const response=await page.goto(active?.route?h.origin+active.route:h.url,{timeout:120000})
    if(!response||response.status()>=(active?.route?500:400))throw Error('Preview did not load')
    let result
    if(active)result=await drive(page,h,active)
    else{await page.waitForTimeout(h.limit>2500?1500:0);result=await look(page)}
    await page.screenshot({path:image,timeout:15000,animations:'disabled'})
    if(active&&(inspect||!result.ok))result.page=await look(page).catch(()=>undefined)
    return {...mask(result,id),errors,...(problems.length?{problems}:{})}
  }finally{await context.close()}
}
export async function desktopRun(root,h,image,note,{patient=true,limit=66000,viewport='desktop'}={}){
  const started=Date.now()
  const id=randomUUID()
  const request={id,url:h.url,ready:false,...viewports[viewport]}
  save(root+'/request.json',request)
  try{
    for(;;){
      await wait(300)
      const answer=read(root+'/response.json')
      if(answer.id===id){
        if(answer.error)throw Error('Desktop capture: '+answer.error)
        if(!h.receipt())throw Error('Missing Desktop replay')
        if(answer.mirror)return {...h.receipt(),mirror:true,focused:answer.focused}
        fs.renameSync(root+'/capture.png',image)
        return h.receipt()
      }
      if(h.receipt()&&!request.ready){
        request.ready=true;save(root+'/request.json',request)
        note(patient?'Waiting for focus':'Running',patient?'Select the QA browser tab for the screenshot':'Desktop replay finished. Comparing results.')
      }
      if((!request.ready||!patient)&&Date.now()-started>limit)throw Error('Desktop did not complete replay. Check the QA tab.')
    }
  }finally{fs.rmSync(root+'/request.json',{force:true})}
}
