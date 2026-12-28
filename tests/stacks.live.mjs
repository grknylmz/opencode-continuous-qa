import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {spawn} from 'node:child_process'
import {chromium} from 'playwright'
import {engine} from '../state.mjs'

// The real factory on the demo project, seen and used through its page. Only the
// model is scripted. STACKS_SHOTS=<folder> keeps screenshots of every stage.
test('stacks multiply on the page, show live work and ship it',{timeout:420000},async t=>{
  const run=spawn('/bin/bash',[engine+'/tests/rehearse.sh'],{cwd:engine,detached:true,env:{...process.env,REHEARSAL_SPEED:'2',REHEARSAL_SESSIONS:'1',REHEARSAL_MEMORY:'0.01'},stdio:['ignore','pipe','pipe']})
  let out='';for(const s of [run.stdout,run.stderr])s.on('data',d=>{out+=d})
  const browser=await chromium.launch()
  t.after(async()=>{await browser.close();try{process.kill(-run.pid,'SIGTERM')}catch{};await new Promise(r=>run.exitCode!==null||run.signalCode?r():run.once('exit',r))})
  const until=async(fn,why,ms=120000)=>{for(const end=Date.now()+ms;Date.now()<end;){const x=await fn();if(x)return x;await new Promise(r=>setTimeout(r,150))}assert.fail(why+'\n'+out.slice(-1500))}
  const url=await until(()=>/Floor: (\S+)/.exec(out)?.[1],'the page starts')
  const page=await browser.newPage({viewport:{width:1360,height:1000}}),errors=[];let state
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',async r=>{if(r.request().method()==='POST')try{const x=await r.json();if(x.seats)state=x}catch{}})
  const shots=process.env.STACKS_SHOTS,shot=async n=>{if(shots){fs.mkdirSync(shots,{recursive:true});await page.screenshot({path:shots+'/'+n+'.png'})}}
  await page.goto(url)
  const add=page.getByRole('button',{name:'Add session'}),text=()=>page.locator('#app').innerText()
  const working=()=>state?.seats.open.filter(x=>x.live&&x.item).length
  await until(async()=>working()===1&&/Stage \d of 6/.test(await text()),'one session works')
  assert.equal(await add.count(),1);await shot('1-one')
  await add.click();await until(()=>state.seats.count===2,'a second session is wanted')
  await add.click();await until(()=>state.seats.count===3,'a third session is wanted')
  await until(async()=>await add.count()===0,'no free place is left')
  await until(()=>working()===3,'three sessions work at the same time')
  await until(async()=>(await text()).match(/Stage \d of 6/g)?.length===3,'three stacks show their stage')
  const titles=state.seats.open.map(x=>x.item.title);assert.equal(new Set(titles).size,3,'each has an item of its own')
  for(const x of titles)assert.ok((await text()).includes(x),x)
  await shot('2-three')
  // Selecting a stack shows its agents below, selecting its title opens the item.
  await page.getByText('03',{exact:true}).click();await until(()=>state.seat===3,'session 3 is chosen')
  const third=state.seats.open[2].item?.title
  if(third){await page.getByText(third,{exact:true}).first().click();await until(()=>state.selected?.title===third,'its item opens');await shot('3-item');await page.getByRole('button',{name:'Back'}).click()}
  await until(async()=>/Sent back/.test(await text()),'work that is sent back is marked');await shot('4-sent-back')
  await page.setViewportSize({width:390,height:844});await new Promise(r=>setTimeout(r,700));await shot('5-phone')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,'nothing overflows on a phone')
  await page.setViewportSize({width:1360,height:1000})
  await until(()=>state.counts.shipped>=4,'all four items are shipped',240000);await shot('6-shipped')
  await page.getByText('1',{exact:true}).first().click();await until(()=>state.seats.count===1,'one session is wanted')
  await until(()=>state.seats.open.length===1,'the others end');await until(async()=>await add.count()===1,'the place is free again');await shot('7-one-again')
  assert.deepEqual(errors,[])
})
