import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {read,save} from './state.mjs'
const mime={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',webp:'image/webp',woff2:'font/woff2'}
const actions=['fill','click','select','check','uncheck','enter']
const assertions=['text','value','visible','hidden','checked','unchecked','enabled','disabled','contains','fits']
export function validate(t){
  if(Array.isArray(t?.steps))for(const s of t.steps){
    if(['assertion','assert'].includes(s.op))s.op=s.type
    if(s.expected!==undefined&&s.value===undefined)s.value=String(s.expected)
  }
  if(!t||!Array.isArray(t.steps)||t.steps.length>24||!t.steps.some(s=>assertions.includes(s.op))||!t.title)throw Error('Missing assertions or test name')
  for(const s of t.steps){
    if(!actions.concat(assertions).includes(s.op)||typeof s.selector!=='string'||!s.selector||s.selector.length>240||typeof (s.value??'')!=='string'||s.value?.length>500)throw Error('Invalid test step')
    if(['fill','select','text','value','contains'].includes(s.op)&&typeof s.value!=='string')throw Error('Missing expected value')
    if(s.op==='contains'&&!s.value)throw Error('Empty assertion')
  }
  return t
}
// Serialized into the isolated preview and into the independent Chromium replay.
export async function replay(test){
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const checks=[]
  await wait(300)
  for(const [index,s] of test.steps.entries()){
    const {op,selector,value}=s
    let el,actual='',ok=false
    const action=['fill','click','select','check','uncheck','enter'].includes(op)
    const expires=Date.now()+2500
    do{
      const list=document.querySelectorAll(selector)
      if(list.length>1)return {ok:false,invalid:'Ambiguous selector '+selector,checks}
      el=list[0]
      const r=el?.getBoundingClientRect()
      const visible=!!r&&r.width>0&&r.height>0&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).opacity!=='0'
      if(op==='hidden'){actual=!visible;ok=actual}
      else if(el){
        if(['text','contains'].includes(op)&&el.matches('input,textarea,select'))return {ok:false,invalid:'Use fill or select for entry and value for assertions on '+selector,checks}
        if(action){
          if(!visible||el.disabled){await wait(80);continue}
          if(el.matches('input[type=file],input[type=password],a[target],a[download]')||el.closest('a[href]')?.origin && el.closest('a[href]').origin!==location.origin)return {ok:false,invalid:'Unsupported control',checks}
          el.scrollIntoView({block:'nearest'});el.focus()
          if(op==='click')el.click()
          if(op==='check'||op==='uncheck'){if(el.checked!==(op==='check'))el.click()}
          if(op==='fill'||op==='select'){
            const set=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value')?.set
            if(!set)return {ok:false,invalid:'Not a form input',checks}
            set.call(el,value)
            el.dispatchEvent(new Event('input',{bubbles:true}))
            el.dispatchEvent(new Event('change',{bubbles:true}))
          }
          if(op==='enter'&&el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})))el.form?.requestSubmit()
          ok=true;await wait(160)
        }else if(op==='value'){actual=el.value??el.innerText?.trim();ok=actual===value}
        else if(op==='text'||op==='contains'){actual=(el.innerText??el.textContent).trim();ok=visible&&(op==='text'?actual===value:actual.includes(value))}
        else {
          actual=({visible,checked:el.checked,unchecked:el.checked===false,disabled:el.disabled,enabled:!el.disabled&&visible,fits:visible&&r.left>=0&&r.right<=innerWidth&&el.scrollWidth<=el.clientWidth+1})[op]
          ok=actual===true
        }
      }
      if(!ok)await wait(90)
    }while(!ok&&Date.now()<expires)
    if(!action)checks.push({index,op,selector,ok,actual:String(actual).slice(0,200)})
    if(!ok)return {ok:false,at:index,checks,...(!el&&op!=='hidden'||action?{invalid:'Missing or unavailable '+selector}:{})}
  }
  return {ok:true,checks}
}
async function listen(handler){
  const srv=http.createServer((req,res)=>{handler(req,res).catch(()=>{res.writeHead(500);res.end()})})
  await new Promise((resolve,reject)=>srv.on('error',reject).listen(0,'127.0.0.1',resolve))
  return {origin:'http://127.0.0.1:'+srv.address().port,close(){srv.close();srv.closeAllConnections()}}
}
export async function host(folder,profile,stage,runProcess){
  let backend,child
  if(profile.serve){
    const temp=await listen(async()=>{})
    backend=temp.origin;temp.close()
    const argv=profile.serve.map(x=>x.replaceAll('{port}',new URL(backend).port))
    child=runProcess(folder,argv)
    try{
      for(let i=0;;i++){
        if(child.exitCode!==null||i>160)throw Error('Local server failed readiness')
        if(await fetch(backend+(profile.health||'/'),{signal:AbortSignal.timeout(600),redirect:'manual'}).then(r=>r.ok,()=>false))break
        await wait(150)
      }
    }catch(e){child.stop();throw e}
  }
  const key=randomUUID(), endpoint='/__qa/'+key
  let receipt, injected=false
  const srv=await listen(async(req,res)=>{
    const u=new URL(req.url,srv.origin)
    const fail=()=>{res.writeHead(404);res.end()}
    if(u.origin!==srv.origin||req.headers.host!==u.host)return fail()
    if(u.pathname===endpoint&&req.method==='POST'&&req.headers.origin===srv.origin){
      let s='';for await(const chunk of req){s+=chunk;if(s.length>16000)return fail()}
      receipt=JSON.parse(s);res.end('ok');return
    }
    const pathname=decodeURIComponent(u.pathname)
    if(pathname.split('/').some(x=>x.startsWith('.'))||pathname.includes('\\'))return fail()
    let content,type,code=200
    if(backend){
      const body=[]
      for await(const b of req)body.push(b)
      const r=await fetch(backend+u.pathname+u.search,{method:req.method,headers:{'content-type':req.headers['content-type']||'text/plain'},body:body.length?Buffer.concat(body):undefined,redirect:'manual',signal:AbortSignal.timeout(10000)})
      code=r.status;type=r.headers.get('content-type');content=Buffer.from(await r.arrayBuffer())
    }else{
      const f=path.join(folder,pathname.endsWith('/')?pathname+'index.html':pathname)
      if(!f.startsWith(folder+'/')||!fs.statSync(f,{throwIfNoEntry:false})?.isFile()||fs.realpathSync(f)!==f)return fail()
      type=mime[f.split('.').pop()];if(!type)return fail()
      content=fs.readFileSync(f)
    }
    if(stage&&type?.includes('text/html')&&!injected){
      injected=true
      const data=JSON.stringify(stage).replaceAll('<','\\u003c')
      const script='window.addEventListener("load",async()=>{let result;try{result=await ('+replay.toString()+')('+data+')}catch(e){result={invalid:String(e)}}await fetch("'+endpoint+'",{method:"POST",body:JSON.stringify(result)})})'
      content=Buffer.concat([content,Buffer.from('<script>'+script+'</script>')])
    }
    res.writeHead(code,{'Content-Type':type||'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'; worker-src 'none'; sandbox allow-same-origin allow-scripts allow-forms"})
    res.end(content)
  })
  const url=new URL(profile.route||'/',srv.origin)
  if(url.origin!==srv.origin)throw Error('Route must be local')
  return {url:url.href,origin:srv.origin,receipt:()=>receipt,close(){srv.close();child?.stop()}}
}
export async function chromiumRun(browser,h,test,image,viewport={width:1100,height:760}){
  const context=await browser.newContext({viewport,serviceWorkers:'block',acceptDownloads:false})
  try{
    await context.route('**/*',r=>new URL(r.request().url()).origin===h.origin?r.continue():r.abort())
    const page=await context.newPage()
    let errors=0
    page.on('pageerror',()=>errors++)
    const response=await page.goto(h.url,{timeout:16000})
    if(!response?.ok())throw Error('Preview did not load')
    const result=test?await page.evaluate(replay,test):await page.evaluate(()=>({title:document.title,body:document.body.innerText.slice(0,3000),controls:[...document.querySelectorAll('input,button,textarea,select,a,[role=button]')].slice(0,60).map(x=>x.outerHTML.slice(0,240))}))
    await page.screenshot({path:image,timeout:6000,animations:'disabled'})
    return {...result,errors}
  }finally{await context.close()}
}
export async function desktopRun(root,h,image,note){
  const id=randomUUID()
  const request={id,url:h.url,ready:false}
  save(root+'/request.json',request)
  try{
    let active=0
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
        note('Waiting for focus','Select the QA browser tab for the screenshot')
      }
      if(!request.ready&&++active>220)throw Error('Desktop did not complete replay. Check the QA tab.')
    }
  }finally{fs.rmSync(root+'/request.json',{force:true})}
}
