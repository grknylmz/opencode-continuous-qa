import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {hash,save} from './state.mjs'
import {host,validate,chromiumRun,desktopRun} from './web.mjs'
import {architecture,audit} from './metrics.mjs'

export function restore(source,target,expected,name='verified.patch'){
  const patch=source+'/'+name
  if(hash(fs.readFileSync(patch))!==expected)throw Error('Previous patch changed')
  execFileSync('/usr/bin/git',['apply','--',patch],{cwd:target,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
}
export function signature(profile){
  const {command,serve,route,health,test,benchmark,dependencies}=profile
  return hash(JSON.stringify({command,serve,route,health,test,benchmark,dependencies}))
}
export function validateCase(test,web){
  if(typeof test?.title!=='string'||!test.title.trim()||test.title.length>240)throw Error('Invalid test title')
  if(web){
    validate(test)
    if(!test.steps.some(s=>['text','value','contains','checked','unchecked','enabled','disabled','visible','fits'].includes(s.op)))throw Error('Use a positive assertion')
    return
  }
  if(typeof test.input!=='string'||test.input.startsWith('-')||test.input.length>300||typeof test.expected!=='string'||!Number.isInteger(test.exit))throw Error('Invalid CLI test')
}
export const caseKey=t=>JSON.stringify(t.steps?.map(s=>[s.op,s.selector,s.value])??[t.input])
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
export function laboratory({run,root,profile,files,browser,onCopy,processFor,execute,note}){
  async function serve(src,test,fn){
    return onCopy(src,'replay',async cwd=>{
      const h=await host(cwd,profile,test,processFor)
      try{return await fn(h)}finally{h.close()}
    })
  }
  async function measure(src,label){
    const out=architecture(src,files)
    if(browser){
      const mobile=await serve(src,null,h=>audit(browser,h,run+'/'+label+'-mobile.png'))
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
  async function play(src,test,label,live=false){
    if(!browser){
      const r=await onCopy(src,'replay',cwd=>execute(cwd,[...profile.command,test.input]))
      if(r.code===null)throw Error('Command crashed')
      return {ok:r.code===test.exit&&r.stdout.trim()===test.expected,exit:r.code,actual:r.stdout.trim().slice(0,500)}
    }
    const image=run+'/'+label+'.png'
    const result=await serve(src,null,h=>chromiumRun(browser,h,test,image))
    if(result.invalid)throw Error(result.invalid)
    if(live){
      const other=await serve(src,test,h=>desktopRun(root,h,run+'/'+label+'-desktop.png',note))
      save(run+'/'+label+'-desktop.json',other)
      if(other.invalid||other.ok!==result.ok||other.at!==result.at||JSON.stringify(other.checks)!==JSON.stringify(result.checks))throw Error('Desktop and independent replay disagree')
    }
    return result
  }
  async function verify(src,tests,label,live=false){
    const checks=[]
    for(const [i,t] of tests.entries()){
      validateCase(t,!!browser)
      const r=await play(src,t,i===0?label:label+'-'+i,live&&i===0)
      if(browser&&/\b(mobile|phone|narrow|small screen|390px)\b/i.test(t.title)){
        const mobile=await serve(src,null,h=>chromiumRun(browser,h,t,run+'/'+label+'-'+i+'-phone.png',{width:390,height:844}))
        if(mobile.invalid||!mobile.ok||mobile.errors)throw Error('Mobile regression in '+t.title)
        r.mobile=true
      }
      checks.push({title:t.title,...r})
      if(!r.ok||r.errors)throw Error('Regression in '+t.title+' '+JSON.stringify(r).slice(0,350))
    }
    return checks
  }
  return {measure,play,verify}
}
