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
  // The canvas moves, zooms and lets cards be placed.
  const card=n=>page.getByLabel('Move session '+n),place=async n=>{const b=await card(n).boundingBox();return [b.x+b.width/2,b.y+b.height/2]}
  const drag=async(from,dx,dy)=>{await page.mouse.move(...from);await page.mouse.down();await page.mouse.move(from[0]+dx/2,from[1]+dy/2);await page.mouse.move(from[0]+dx,from[1]+dy,{steps:4});await page.mouse.up()}
  const near=(a,b,by,why)=>assert.ok(Math.abs(a[0]-b[0])<=by&&Math.abs(a[1]-b[1])<=by,why+' '+a+' '+b)
  const from=[await place(1),await place(3)],board=await page.getByLabel(/^Canvas/).boundingBox()
  assert.ok(board.width===1360&&board.height>700,'the canvas fills the page')
  await drag([board.x+8,board.y+board.height/2],60,-40)
  near(await place(1),[from[0][0]+60,from[0][1]-40],1,'dragging the canvas moves card 1');near(await place(3),[from[1][0]+60,from[1][1]-40],1,'and card 3')
  await drag(await place(1),72,48);near(await place(1),[from[0][0]+132,from[0][1]+8],13,'a card follows its grip');near(await place(3),[from[1][0]+60,from[1][1]-40],1,'the others stay')
  await page.mouse.move(700,500);await page.mouse.wheel(0,50);near(await place(3),[from[1][0]+60,from[1][1]-90],1,'scrolling over a card moves the canvas');await shot('2-moved')
  await page.getByRole('button',{name:'Zoom in'}).click();assert.match(await text(),/120%/)
  await page.getByRole('button',{name:'Tidy up'}).click();await page.getByRole('button',{name:'Fit everything'}).click();near(await place(1),from[0],1,'everything goes back')
  // Selecting a stack shows its agents below, selecting its title opens the item.
  await page.getByText('03',{exact:true}).click();await until(()=>state.seat===3,'session 3 is chosen')
  const third=state.seats.open[2].item?.title
  if(third){await page.getByText(third,{exact:true}).first().click();await until(()=>state.selected?.title===third,'its item opens');await shot('3-item');await page.getByRole('button',{name:'Back'}).click()}
  await page.evaluate(()=>{document.querySelector('[aria-label^="Canvas"]').first=true})
  await until(async()=>/Sent back/.test(await text()),'work that is sent back is marked');await shot('4-sent-back')
  await page.setViewportSize({width:390,height:844});await new Promise(r=>setTimeout(r,700));await shot('5-phone')
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390,'nothing overflows on a phone')
  await page.setViewportSize({width:1360,height:1000})
  await until(()=>state.counts.shipped>=4,'all four items are shipped',240000);await shot('6-shipped')
  assert.ok(await page.evaluate(()=>document.querySelector('[aria-label^="Canvas"]').first),'news and new states never rebuild the canvas')
  for(const n of [2,1]){await page.getByRole('button',{name:'Fewer sessions'}).click();await until(()=>state.seats.count===n,n+' wanted')}await until(()=>state.seats.count===1,'one session is wanted')
  await until(()=>state.seats.open.length===1,'the others end');await until(async()=>await add.count()===1,'the place is free again');await shot('7-one-again')
  await page.getByText('Work',{exact:true}).click();await page.getByLabel('New backlog item').waitFor();await shot('8-work');await page.getByText('Work',{exact:true}).click()
  await page.getByRole('button',{name:'Stop',exact:true}).click();await until(async()=>/Type \/factory/.test(await text()),'it stops')
  assert.ok(await page.getByLabel(/^Canvas/).count()&&await card(1).count(),'the canvas stays when it is stopped');await shot('9-stopped')
  assert.deepEqual(errors,[])
})
