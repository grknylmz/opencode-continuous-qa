import fs from 'node:fs'
import {laboratory,signature,restore,caseKey} from './lab.mjs'
import {guard} from './metrics.mjs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {chromium} from 'playwright'
import {hash,home,read} from './state.mjs'
import {host,validate,chromiumRun} from './web.mjs'
import {createPool} from './pool.mjs'
import {clone,detectTests,snapshot,restricted,dependencies} from './workspace.mjs'
import {isWeb,merge} from './setup.mjs'
import {supported} from './delivery.mjs'

export async function replayPatch(dir,folder){
  const root=home(dir), own=read(root+'/profile.json')
  const recent=read(root+'/status.json')
  const saved=read(root+'/team.json')
  const fallback=recent.phase!=='Verified'?saved.run||saved.lastRun:null
  if(!folder&&!fallback&&recent.phase!=='Verified')throw Error('No verified change yet. Supply a verified run directory to replay an older patch.')
  const source=path.resolve(folder||fallback||recent.run)
  const tests=read(source+'/test.json'), report=read(source+'/report.json')
  if(report.phase==='Built')throw Error('This work was not tested, so there is no test to replay. '+report.untested)
  // The way to run the project that the original round used.
  const p=merge(own,report.setup)
  const diff=fs.readFileSync(source+'/verified.patch')
  if(report.phase!=='Verified'||report.testHash&&report.testHash!==hash(JSON.stringify(tests))||report.patchHash&&report.patchHash!==hash(diff))throw Error('Missing verification or modified test/patch')
  fs.mkdirSync(root,{recursive:true,mode:0o700})
  const work=fs.mkdtempSync(root+'/check-'), base=work+'/base', target=work+'/target'
  const child=(cwd,argv)=>{
    const c=restricted(cwd,argv)
    c.stop=()=>{try{process.kill(-c.pid,'SIGKILL')}catch{}}
    c.stderr.resume()
    return c
  }
  async function run(cwd,argv,ms=60000){
    const c=child(cwd,argv)
    let out=''
    c.stdout.on('data',x=>{if(out.length<10000)out+=x})
    const t=setTimeout(c.stop,ms)
    try{
      const exit=await new Promise((ok,no)=>{c.on('error',no);c.on('close',ok)})
      if(exit===null)throw Error('Command crashed or timed out')
      return {out,exit}
    }finally{clearTimeout(t)}
  }
  const suite=async cwd=>{for(const argv of Array.isArray(p.test[0])?p.test:[p.test])if((await run(cwd,argv,(p.testSeconds||(p.reuse?1200:60))*1000)).exit!==0)return false;return true}
  let browser,pool
  const repo=supported(dir,own)?dir:root+'/mirror'
  try{
    let from=dir
    if(report.baseCommit){
      // Branch work is checked against the commit it was built on.
      if(!/^[0-9a-f]{40,64}$/.test(report.baseCommit))throw Error('Invalid base commit')
      from=work+'/source'
      execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','worktree','add','--quiet','--detach',from,report.baseCommit],{cwd:repo,stdio:['ignore','ignore','pipe']})
    }
    const files=snapshot(from,base,p.exclude,p.complete===true)
    if(JSON.stringify(files)!==JSON.stringify(read(source+'/baseline.json')))throw Error('Stale patch. Project contents have changed.')
    if(report.engineering)detectTests(base,files,p)
    const web=isWeb(p,files)
    if(web)browser=await chromium.launch()
    await clone(base,target)
    if(report.engineering){
      if(!report.patchHash||!report.testHash||!Array.isArray(tests)||(report.suiteOnly?!p.test||web||p.command:tests.length<2)||report.config!==signature(p))throw Error('Missing evidence or changed run profile')
      restore(source,target,report.patchHash)
      const onCopy=async(src,label,fn)=>{
        const cwd=work+'/'+label
        await clone(src,cwd)
        try{await dependencies(dir,cwd,p);return await fn(cwd)}finally{fs.rmSync(cwd,{recursive:true,force:true})}
      }
      const processFor=(folder,args)=>{const c=child(folder,args);c.stdout.resume();return c}
      const execute=async(cwd,argv)=>{const {out,exit}=await run(cwd,argv);return {stdout:out,code:exit}}
      if(p.serve&&p.reuse)pool=createPool({root:work,dir,profile:()=>p,track:c=>{c.stop=()=>{try{process.kill(-c.pid,'SIGKILL')}catch{}};return c}})
      // Before a feature exists, its missing controls are the expected failure.
      let unbuilt=false
      const lab=laboratory({run:work,root,profile:p,files,browser,onCopy,processFor,execute,pool,building:()=>unbuilt,scope:()=>p.scope||read(root+'/team.json').scope?.directories||[]})
      let parent=base
      if(report.proofHash){
        const proof=read(source+'/proof.json')
        if(!Array.isArray(proof)||!proof.length||hash(JSON.stringify(proof))!==report.proofHash)throw Error('Missing or changed proof')
        if(report.parentHash){
          parent=work+'/parent'
          await clone(base,parent)
          restore(source,parent,report.parentHash,'parent.patch')
        }
      }
      const before=await lab.measure(base,'base')
      const previous=parent===base?before:await lab.measure(parent,'parent')
      const after=await lab.measure(target,'patched')
      const feature=read(source+'/proof.json',[])[0]?.feature?'feature':undefined
      // An improvement that was asked for is new behavior too.
      const plan=read(source+'/plan.json'),added=feature||(plan.kind==='improvement'&&!plan.lane&&report.actions.some(a=>a.status==='passed'&&a.role==='builder')?'feature':undefined)
      guard(before.metrics,after.metrics,added)
      // The start page of a new server can differ from the long-running one of the original round.
      if(!pool)guard(report.after,after.metrics)
      const gains=[]
      for(const action of report.actions.filter(a=>a.status==='passed')){
        if(action.role==='builder'){
          if(report.proofHash||!report.carried){
            unbuilt=added!==undefined
            const ok=report.suiteFailed?await onCopy(parent,'suite',async cwd=>(await suite(cwd))):(await lab.play(parent,tests[0],'before')).ok
            unbuilt=false
            if(ok)throw Error('Reported failure did not reproduce')
          }
        }else gains.push(...guard(previous.metrics,after.metrics,action.role))
      }
      const team=read(root+'/team.json')
      if(!folder&&team.run===source){
        if(!Array.isArray(team.tests)||team.testHash!==hash(JSON.stringify(team.tests)))throw Error('Regression bank changed')
        for(const t of team.tests)if(!tests.some(x=>caseKey(t)===caseKey(x)))tests.push(t)
      }
      await lab.verify(target,tests,'check')
      await lab.verify(target,tests,'repeat')
      if(feature){
        const shown=await lab.showcase(target,tests[0],read(source+'/proof.json')[0].before.at)
        for(const f of shown.images)fs.copyFileSync(f,source+'/'+f.split('/').at(-1))
        console.error('Screenshots of the feature in use: '+source)
      }
      if(p.test)for(let i=0;i<2;i++)if(await onCopy(target,'suite',async cwd=>!(await suite(cwd))))throw Error('Project tests failed')
      console.log(JSON.stringify({verified:true,generatedCases:tests.length,repetitions:2,suite:p.test?'passed':'not configured',gains,before:before.metrics,after:after.metrics},null,2))
      return
    }
    execFileSync('/usr/bin/git',['apply','--',source+'/verified.patch'],{cwd:target,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1'}})
    async function check(src,test,label){
      const cwd=work+'/'+label
      await clone(src,cwd)
      await dependencies(dir,cwd,p)
      if(!web){
        const {out,exit}=await run(cwd,[...p.command,test.input])
        return exit===test.exit&&out.trim()===test.expected
      }
      const h=await host(cwd,p,null,(folder,args)=>{const c=child(folder,args);c.stdout.resume();return c})
      try{
        const r=await chromiumRun(browser,h,validate(test),work+'/'+label+'.png')
        if(r.invalid)throw Error(r.invalid)
        return r.ok
      }finally{h.close()}
    }
    const before=await check(base,tests.primary,'before')
    const after=await check(target,tests.primary,'after')
    const adjacent=await check(target,tests.adjacent,'adjacent')
    if(before||!after||!adjacent)throw Error('Patch does not reproduce and fix the failure')
    if(p.test)await dependencies(dir,target,p)
    if(p.test&&!(await suite(target)))throw Error('Project tests failed')
    console.log('Verified in a fresh copy. Baseline failed, patched case and adjacent case passed.')
  }finally{
    pool?.close();await browser?.close()
    if(fs.existsSync(work+'/source'))try{execFileSync('/usr/bin/git',['worktree','remove','--force',work+'/source'],{cwd:repo,stdio:'ignore'})}catch{}
    fs.rmSync(work,{recursive:true,force:true})}
}
