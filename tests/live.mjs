import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import fs from 'node:fs'
import {home,read} from '../state.mjs'
const cwd=fs.realpathSync(process.argv[2])
const model=process.argv[3]
if(!model||!fs.existsSync(cwd+'/index.html'))throw Error('Use a dummy web fixture and model')
const qa=(...args)=>JSON.parse(execFileSync('oc-qa',args,{cwd,encoding:'utf8'}))
const state=()=>read(home(cwd)+'/status.json')
async function until(test,label,max=90000){
  const end=Date.now()+max
  while(!test()){
    if(Date.now()>end)throw Error('Timed out: '+label+' '+state().phase+' '+state().detail)
    await wait(300)
  }
  console.log('PASS',label)
}
const url=qa('dashboard',model).url
const browser=await chromium.launch()
try{
 const page=await browser.newPage({viewport:{width:1290,height:920}})
 await page.addInitScript(()=>{document.hasFocus=()=>window.simulatedFocus===true})
 await page.goto(url)
 await page.locator('#mode').filter({hasText:/OFF|STOPPED/}).waitFor()
 const click=label=>page.getByRole('button',{name:label,exact:true}).click()
 await click('Start QA')

 await until(()=>state().phase==='Waiting for focus','simulated focus loss reaches checkpoint',50000).catch(e=>{if(state().phase!=='Verified')throw e})
 await wait(2500)
 assert.equal(state().phase,'Waiting for focus')

 await click('Pause')
 await until(()=>!qa('status').live&&qa('status').mode==='paused','pause cancels running work')
 await page.evaluate(()=>window.simulatedFocus=true)
 await click('Resume')
 await until(()=>qa('status').live,'resume starts one worker')
 await until(()=>['Verified','Blocked','Passed'].includes(state().phase),'finished verification')
 assert.equal(state().phase,'Verified',state().detail)
 await page.locator('#patch').filter({hasText:'diff --git'}).waitFor()
 await page.screenshot({path:process.argv[4],fullPage:true})
 await click('Stop')
 await until(()=>!qa('status').live&&qa('status').mode==='stopped','stop persists without losing the verified patch')
 assert.equal(state().phase,'Verified')
}finally{qa('stop');await browser.close()}
