import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {hash,save,spread} from './state.mjs'
import {host,validate,chromiumRun,desktopRun,local,openPage,viewports} from './web.mjs'
import {architecture,audit} from './metrics.mjs'

export function restore(source,target,expected,name='verified.patch'){
  const patch=source+'/'+name
  if(hash(fs.readFileSync(patch))!==expected)throw Error('Previous patch changed')
  execFileSync('/usr/bin/git',['apply','--',patch],{cwd:target,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
}
export function signature(profile){
  const {command,serve,route,health,test,benchmark,dependencies,env,services,login,reuse,complete}=profile
  return hash(JSON.stringify({command,serve,route,health,test,benchmark,dependencies,env,services,login,reuse,complete,untested:profile.untested!==undefined||undefined}))
}
export function validateCase(test,web){
  if(typeof test?.title!=='string'||!test.title.trim())throw Error('Invalid test title')
  // A long title is no reason to lose a finished test.
  if(test.title.length>240)test.title=test.title.slice(0,239).trimEnd()+'…'
  if(web){
    validate(test)
    if(!test.steps.some(s=>['text','value','contains','checked','unchecked','enabled','disabled','visible','fits','url'].includes(s.op)))throw Error('Use a positive assertion')
    return
  }
  if(typeof test.input!=='string'||test.input.startsWith('-')||test.input.length>300||typeof test.expected!=='string'||!Number.isInteger(test.exit))throw Error('Invalid CLI test')
}
export const caseKey=t=>JSON.stringify(t.steps?[...(t.route?[['route',t.route]]:[]),...(t.viewport==='phone'?[['viewport','phone']]:[]),...t.steps.map(s=>[s.op,s.selector,s.value])]:[t.input])
export function combine(prior,primary,adjacent,web){
  for(const test of [...prior,primary,adjacent])validateCase(test,web)
  if(caseKey(primary)===caseKey(adjacent))throw Error('Duplicate control')
  const tests=[primary,adjacent]
  for(const t of prior){
    const same=tests.find(x=>caseKey(t)===caseKey(x))
    if(!same)tests.push(t)
    else if(!web&&(t.expected!==same.expected||t.exit!==same.exit))throw Error('Conflicting case')
  }
  return tests
}
// Development servers rebuild assets on demand, so these counts are not repeatable.
const volatile=['blockingScripts','replacementWrites','scriptBytes']
// Addresses and surrounding text can contain record IDs and times on a warm server.
const outcomes=(r,warm)=>JSON.stringify((r.checks||[]).map(c=>warm&&['url','contains'].includes(c.op)?[c.index,c.ok]:c))
export function laboratory({run,root,profile,files,browser,onCopy,processFor,execute,note,pool,viewer=()=>true,scope=()=>[],building=()=>false,step=()=>{}}){
  // How many saved tests run at once. Each has its own browser session.
  const parallel=Math.min(8,Math.max(1,Number.isInteger(profile.parallel)?profile.parallel:4))
  let copies=0
  // Before a feature exists, its missing controls are the expected failure.
  const missing=r=>r?.invalid&&building()&&/^(Missing or unavailable|No option)/.test(r.invalid)?{...r,ok:false,missing:r.invalid,invalid:undefined}:r
  async function serve(src,test,fn,slot){
    if(pool){
      const name=slot||(/\/(candidate|base)$/.test(src)?'stable':'work')
      const origin=await pool.backend(name,src),from=pool.mark?.(name)
      const h=await host(src,profile,test,processFor,origin)
      try{
        const result=await fn(h)
        if(result?.ok===false){const problem=pool.errors?.(name,from);if(problem)result.serverErrors=problem}
        return result
      }catch(e){
        const problem=pool.errors?.(name,from)
        if(problem)e.message+='. Server: '+problem.slice(0,900)
        throw e
      }finally{h.close()}
    }
    return onCopy(src,'replay-'+ ++copies,async cwd=>{
      const h=await host(cwd,profile,test,processFor)
      try{return await fn(h)}finally{h.close()}
    })
  }
  async function measure(src,label,route){
    const out=architecture(src,files,scope())
    if(browser){
      // Compare versions on one server. Two servers hold different records.
      const mobile=await serve(src,null,h=>audit(browser,h,run+'/'+label+'-mobile.png',{route,distinct:!!pool}),'work')
      if(pool||profile.serve)for(const k of volatile)delete mobile.metrics[k]
      Object.assign(out.metrics,mobile.metrics)
      out.controls=mobile.controls;out.timing=mobile.timing;out.hints.push(...mobile.hints)
    }
    if(profile.benchmark){
      const times=[]
      for(let i=0;i<5;i++){
        const r=await onCopy(src,'suite',cwd=>execute(cwd,profile.benchmark))
        const n=Number(r.stdout.trim())
        if(r.code!==0||!Number.isFinite(n)||n<=0)throw Error('Benchmark must print a single positive cost')
        times.push(n)
      }
      out.metrics.benchmark=times.sort((a,b)=>a-b)[2]
      out.sample=times
    }
    return out
  }
  async function play(src,test,label,live=false,route,slot){
    if(!browser){
      const r=await onCopy(src,'replay-'+ ++copies,cwd=>execute(cwd,[...profile.command,test.input]))
      if(r.code===null)throw Error('Command crashed')
      return {ok:r.code===test.exit&&r.stdout.trim()===test.expected,exit:r.code,actual:r.stdout.trim().slice(0,500)}
    }
    const image=run+'/'+label+'.png'
    const drive=h=>chromiumRun(browser,{...h,...(route?{url:h.origin+route}:{}),onStep:(i,s)=>step(test,i,s)},test,image)
    const result=missing(await serve(src,null,drive,slot))
    if(result.invalid)throw Object.assign(Error(result.invalid),{page:result.page,step:{index:result.at,...test.steps[result.at]}})
    if(live&&viewer()){
      let other
      for(let i=0;i<2;i++){
        // A closed or hidden tab must not stop the round. Chromium already has a result.
        try{other=await serve(src,test,h=>desktopRun(root,h,run+'/'+label+'-desktop.png',note,{patient:profile.requireFocus===true,viewport:test.viewport,limit:Math.max(66000,test.steps.length*(h.limit+2000))}))}
        catch(e){
          if(!/^Desktop (did not complete|capture)|^Missing Desktop/.test(e.message))throw e
          note('Running','The Desktop tab did not answer. Continuing with the independent Chromium result.',{channel:'Chromium · Desktop tab unavailable'})
          return result
        }
        other=missing(other)
        save(run+'/'+label+'-desktop.json',other)
        if(!other.invalid&&other.ok===result.ok&&other.at===result.at&&outcomes(other,!!pool)===outcomes(result,!!pool)){result.desktop=true;break}
        if(!i&&pool)continue
        const again=pool&&missing(await serve(src,null,drive))
        if(!again||again.ok!==result.ok||again.at!==result.at)throw Error('Desktop and independent replay disagree. Make the test independent of timing and existing records.')
        // Two independent runs agree. Keep the difference as evidence and go on.
        result.desktopDifference={ok:other.ok,at:other.at,problem:other.invalid}
      }
    }
    return result
  }
  // `stale` decides whether a failing test says nothing about this version.
  // Without `again` a failure counts at once, for callers that repeat it themselves.
  async function verify(src,tests,label,live=false,stale,again=true){
    for(const t of tests)validateCase(t,!!browser)
    const attempt=async(i,live)=>{
      const t=tests[i],r=await play(src,t,i===0?label:label+'-'+i,live)
      if(browser&&/\b(mobile|phone|narrow|small screen|390px)\b/i.test(t.title)){
        const mobile=await serve(src,null,h=>chromiumRun(browser,h,t,run+'/'+label+'-'+i+'-phone.png',{width:390,height:844}))
        if(mobile.invalid||!mobile.ok||mobile.errors)throw Error('Mobile regression in '+t.title)
        r.mobile=true
      }
      if(!r.ok||r.errors)throw Object.assign(Error('Regression in '+t.title+' '+JSON.stringify({...r,page:undefined}).slice(0,700)),{page:r.page,serverErrors:r.serverErrors,step:t.steps?.[r.at]})
      return r
    }
    const done=new Map()
    let open=[...tests.keys()]
    while(open.length){
      const failed=[]
      await spread(open,parallel,async i=>{
        // One failure is enough to look closer before more tests start.
        if(failed.length)return
        try{done.set(i,await attempt(i,live&&i===0))}catch(e){if(e.provider)throw e;failed.push([i,e])}
      })
      // A busy server can miss one deadline. A real regression repeats when it runs alone.
      for(const [i,e] of failed.sort((a,b)=>a[0]-b[0])){
        let error=e
        if(again&&(pool||browser&&parallel>1&&tests.length>1))try{done.set(i,{...await attempt(i),repeated:true});continue}catch(e){error=e}
        if(error.provider||!await stale?.(tests[i],i,error))throw error
        done.set(i,undefined)
      }
      open=open.filter(i=>!done.has(i))
    }
    return tests.flatMap((t,i)=>done.get(i)?[{title:t.title,...done.get(i)}]:[])
  }
  // Shows a new feature where it is first used, and what it leads to, on both
  // screen sizes. A start page alone says nothing about a feature.
  async function showcase(src,test,at){
    if(!browser||!test.steps||!Number.isInteger(at))return {images:[],evidence:[]}
    // A test can look at the new control before it uses it.
    const acts=(s,i)=>i>=at&&!['text','value','visible','hidden','checked','unchecked','enabled','disabled','contains','fits','url','remember'].includes(s.op)
    const use=test.steps.findIndex(acts),next=use<0?-1:test.steps.findIndex((s,i)=>i>use&&acts(s,i))
    const images=[],evidence=[]
    const screens=await spread(Object.entries(viewports),2,async([screen,viewport])=>{
      const end=run+'/feature-'+screen+'-end.png',shots={[at]:{path:run+'/feature-'+screen+'-before-use.png'}}
      if(next>0)shots[next]={path:run+'/feature-'+screen+'-after-use.png'}
      let r
      try{r=await serve(src,null,h=>chromiumRun(browser,{...h,shots},test,end,viewport))}catch(e){r={ok:false,invalid:e.message.slice(0,300)}}
      return {screen,end,shots,r}
    })
    for(const {screen,end,shots,r} of screens){
      const taken=Object.values(shots).filter(s=>s.taken)
      for(const s of taken){images.push(s.path);evidence.push({image:images.length,screen,shows:s===shots[at]?'just before the feature is first used':'right after the feature was used',scrollsSideways:s.scrollsSideways})}
      if(next<0||!r.ok){images.push(end);evidence.push({image:images.length,screen,shows:r.ok?'the end of the test':'where the test stopped'})}
      evidence.push({screen,testWrittenFor:test.viewport||'desktop',wholeTestPassed:r.ok===true,...(r.ok?{}:{stoppedAt:test.steps[r.at],problem:r.invalid})})
    }
    return {images:images.filter(f=>fs.existsSync(f)),evidence}
  }
  // Exploration has no expectation. It shows an agent what a few steps lead to.
  // Pages stay open, so the next look goes on instead of starting over. One that
  // had to close is brought back by repeating the steps that led to it.
  function explorer(src,{route,most=4}={}){
    const pages=new Map();let shut=false,count=0
    const drop=async p=>{const live=p.live;p.live=undefined;if(live){await live.page?.close();live.release();await live.ended}}
    async function open(p){
      const live={};let release
      const held=new Promise(r=>{release=r});live.release=release
      const h=await new Promise((resolve,reject)=>{live.ended=serve(src,null,async h=>{resolve(h);await held}).catch(reject)})
      try{live.page=await openPage(browser,h,{route:p.route,viewport:p.viewport})}catch(e){release();await live.ended;throw e}
      if(shut){await live.page.close();release();await live.ended;throw Error('Cancelled')}
      p.live=live
      if(p.done.length){
        const r=await live.page.run(p.done)
        if(!r.ok){await drop(p);throw Error('The steps that led to '+p.id+' no longer work. Start with a fresh page')}
      }
    }
    async function visit(p,steps,label){
      const started=Date.now(),seen=x=>({id:p.id,...(p.route?{route:p.route}:{}),...(p.viewport?{viewport:p.viewport}:{}),done:[...p.done],steps,...x})
      try{
        // Assertions change nothing, so only actions count towards the length of a test.
        validate({title:'Explore',steps:[...p.done,...steps,...(p.done.length+steps.length<40?[{op:'visible',selector:'html'}]:[])],...(p.route?{route:p.route}:{})})
        if(!p.live)await open(p)
        p.used=Date.now()
        const r=await p.live.page.run(steps,run+'/'+label+'.png')
        const acted=['fill','click','select','check','uncheck','enter','goto','back','reload','remember']
        p.done.push(...steps.slice(0,r.ok?steps.length:r.at).filter(s=>acted.includes(s.op)))
        return seen({ok:r.ok,...(r.ok?{}:{at:r.at,problem:r.invalid||r.checks?.at(-1)?.actual}),page:r.page,ms:Date.now()-started})
      }catch(e){await drop(p).catch(()=>{});return seen({ok:false,problem:e.message.slice(0,300)})}
    }
    return {
      async look(requests,label){
        const used=new Set(),jobs=requests.map(x=>{
          const from=pages.get(x.from),steps=Array.isArray(x.steps)?x.steps:[]
          if(from&&!used.has(from.id)){used.add(from.id);return {p:from,steps}}
          // Two ways on from one page need two pages.
          const p={id:'page'+ ++count,route:from?from.route:local(x.route)?x.route:route,viewport:from?from.viewport:Object.hasOwn(viewports,x.viewport)?x.viewport:undefined,done:[...(from?.done||[])],used:Date.now()}
          pages.set(p.id,p);used.add(p.id)
          return {p,steps,...(x.from&&!from?{lost:true}:{})}
        })
        const rest=[...pages.values()].filter(p=>p.live&&!used.has(p.id)).sort((a,b)=>b.used-a.used)
        for(const p of rest.slice(Math.max(0,most-jobs.length)))await drop(p)
        return spread(jobs,4,({p,steps,lost},n)=>lost?{id:p.id,steps,ok:false,problem:'There is no open page with that id. Leave out from to start a fresh one'}:visit(p,steps,label+(n?'-'+n:'')))
      },
      async close(){shut=true;for(const p of pages.values())await drop(p).catch(()=>{})}
    }
  }
  return {measure,play,verify,explorer,showcase,parallel}
}
