// Opt-in integration test against the installed plugin and synthetic project only.
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {setTimeout as wait} from 'node:timers/promises'
import fs from 'node:fs'
import {home,read} from '../state.mjs'
const cwd=fs.realpathSync(process.argv[2]),out=process.argv[3]
if(!fs.readFileSync(cwd+'/README.md','utf8').startsWith('# Studio · Print estimate'))throw Error('Use the print estimate fixture')
const qa=(...args)=>JSON.parse(execFileSync('oc-factory',args,{cwd,encoding:'utf8'}))
const state=()=>read(home(cwd)+'/status.json')
const prior=qa('status')
assert.equal(prior.live,false)
const {url}=qa('dashboard',process.argv[4]||'github-copilot/claude-haiku-4.5','Repair the reported defects one at a time')
const browser=await chromium.launch()
const page=await browser.newPage({viewport:{width:1360,height:940}})
let prev
const until=async(test,label,timeout=150000)=>{
  const end=Date.now()+timeout
  while(!test()){
    const s=state()
    if(s.phase!==prev){console.log(s.phase,s.detail?.slice(0,100));prev=s.phase}
    if(Date.now()>end||s.run!==prior.run&&s.phase==='Blocked')throw Error('While '+label+' · '+s.phase+' · '+s.detail)
    await wait(400)
  }
  console.log('PASS',label)
}
const click=label=>page.getByRole('button',{name:label,exact:true}).click()
try{
  page.on('pageerror',e=>console.error('Page error',e.message))
  await page.addInitScript(()=>{document.hasFocus=()=>window.simulatedFocus===true})
  await page.goto(url)
  await page.locator('#mode').filter({hasText:/OFF|COMPLETE|STOPPED|PAUSED/}).waitFor()
  await click('Start team')
  await until(()=>state().run!==prior.run&&['Verified','Passed','Covered'].includes(state().phase),'round completes without focus',600000)
  const s=state()
  if(prior.teamRun)assert.equal(s.carried,prior.teamRun)
  if(s.patch)await page.locator('#patch').filter({hasText:'diff --git'}).waitFor()
  await wait(2300)
  await page.screenshot({path:out+'/dashboard.png',fullPage:true})
  fs.writeFileSync(out+'/live.json',JSON.stringify(qa('status'),null,2))
  if(process.argv.includes('--continuous')){
    await until(()=>state().run!==s.run,'loop advances without another click',180000)
    await click('Pause')
    await until(()=>!qa('status').live&&qa('status').mode==='paused','pause persists')
    await click('Resume')
    await until(()=>qa('status').live&&qa('status').mode==='team','resume returns to the engineering team')
  }
  await click('Stop')
  await until(()=>!qa('status').live&&qa('status').mode==='stopped','stop persists')
}finally{qa('stop');await browser.close()}
