import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {hash,home,read,save} from '../state.mjs'
import {advance,planWork,question} from '../planning.mjs'
import {act,add,asking,attempts,change,load,record,stuck,take} from '../backlog.mjs'
import {engineer} from '../engineering.mjs'
import {snapshot} from '../workspace.mjs'
import {chromiumRun,host,validate} from '../web.mjs'
import {snapshot as view} from '../floor.mjs'
import {describeTeam} from '../team.mjs'
import {dashboard} from '../dashboard.mjs'

const temp=t=>{const d=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/ocqa-decide-'));t.after(()=>{fs.rmSync(home(d),{recursive:true,force:true});fs.rmSync(d,{recursive:true,force:true})});return d}
const input={focus:'g',sources:{paths:['a.js']}}
const item=(root,id=1)=>load(root).items.find(i=>i.id===id)
const block=(root,x={},id=1)=>change(root,b=>Object.assign(b.items.find(i=>i.id===id),{status:'blocked',reason:'The test was wrong',attempts:2,...x}))
const choice={decision:'ask',needs:'intent',reason:'Both are plausible',question:'Keep drafts or drop them?',options:['Keep them','Drop them'],recommended:'Keep them'}
// Answers the decision, finds nothing new and records what each role received.
const agents=(decision,seen=[])=>async(role,task,x)=>{
  seen.push({role,task,x})
  if(role==='scout')return {items:[]}
  return typeof decision==='function'?decision(x,task):decision
}

test('a test can remember a text it cannot know and compare it later, in both runners',{timeout:60000},async t=>{
  const d=temp(t),browser=await chromium.launch();t.after(()=>browser.close())
  // The specification is different on every first visit.
  const app=keep=>`<!doctype html><title>x</title><button>Generate</button><p id="spec"></p><input id="name"><p id="late"></p><script>
const p=document.querySelector('#spec'),show=x=>{p.innerHTML=x+'<br>second   line'};${keep?"if(localStorage.spec)show(localStorage.spec);":''}
document.querySelector('button').onclick=()=>{p.textContent='Writing';setTimeout(()=>show(localStorage.spec='Spec '+Math.random()),250)}
document.querySelector('#name').value='N'+Date.now()</script>`
  const steps=[{op:'click',selector:'button'},{op:'contains',selector:'#spec',value:'Spec '},{op:'remember',selector:'#spec',value:'spec'},{op:'remember',selector:'#name',value:'name'},{op:'fill',selector:'#name',value:'{name}'},{op:'value',selector:'#name',value:'{name}'},{op:'reload'},{op:'text',selector:'#spec',value:'{spec}'},{op:'contains',selector:'#spec',value:'{spec}'}]
  const same=validate({title:'same after reload',steps})
  const chromiumPlay=async test=>{const h=await host(d,{});try{return await chromiumRun(browser,h,test,d+'/x.png')}finally{h.close()}}
  const desktopPlay=async test=>{
    const h=await host(d,{},test),c=await browser.newContext(),p=await c.newPage()
    try{await p.goto(h.url);for(let i=0;i<150&&!h.receipt();i++)await wait(100);return h.receipt()}finally{await c.close();h.close()}
  }
  for(const play of [chromiumPlay,desktopPlay]){
    fs.writeFileSync(d+'/index.html',app(true))
    const good=await play(same);assert.equal(good.ok,true,JSON.stringify(good))
    fs.writeFileSync(d+'/index.html',app(false))
    const bad=await play(same)
    assert.deepEqual([bad.ok,bad.at],[false,7]);assert.match(bad.checks.at(-1).remembered,/^Spec 0\./,'the failure shows the expected text')
    const none=await play(validate({title:'nothing there',steps:[{op:'remember',selector:'#late',value:'late'},{op:'text',selector:'#late',value:'{late}'}]}))
    assert.equal(none.ok,false);assert.match(none.invalid,/no text to remember/)
  }
  assert.throws(()=>validate({title:'x',steps:[{op:'remember',value:'page'},{op:'text',selector:'p',value:'{page}'}]}),/is an address/)
  assert.throws(()=>validate({title:'x',steps:[{op:'remember',selector:'p',value:'spec'},{op:'goto',value:'{spec}'},{op:'visible',selector:'p'}]}),/remembered/)
})

test('the test designer sees every rejected test of an item, also from earlier attempts',async t=>{
  const root=temp(t),dir=root+'/src',designer=[],decisions=[];fs.mkdirSync(dir);fs.writeFileSync(dir+'/math.js','export const value = 0')
  let count=0
  add(root,{detail:'value',kind:'bug',criteria:['value works'],source:'scout'})
  const cycle=async()=>{
    const run=root+'/run'+(++count),files=snapshot(dir,run+'/base')
    const ask=async(role,task,x)=>{
      if(role==='designer'){designer.push({task,x:structuredClone(x)});return {primary:{title:'guess '+designer.length,input:'1',expected:'guess '+designer.length,exit:0},adjacent:{title:'broken control',input:'0',expected:'nope',exit:0}}}
      if(role==='planner'){decisions.push(x);return {decision:'retry',reason:'It guessed a text',instructions:'Compare with the remembered text'}}
      throw Error('unexpected '+role)
    }
    await assert.rejects(engineer({root,dir,run,base:run+'/base',files,fingerprint:hash(JSON.stringify(files)),profile:{command:['x']},ask,note(){},existing:async()=>({status:'passed'}),onCopy:(s,l,fn)=>fn(s),execute:async()=>({code:0,stdout:'ok'}),current:()=>true}),/control/)
  }
  await cycle();await cycle()
  assert.equal(item(root).status,'blocked')
  assert.deepEqual(designer.map(d=>d.x.rejectedTests.map(r=>r.test.title)),[[],['guess 1'],['guess 1','guess 2'],['guess 1','guess 2','guess 3']])
  assert.match(designer[2].task,/rejectedTests lists every earlier test/);assert.equal(designer[2].x.feedback,undefined)
  assert.equal(attempts(root,1).failures.length,2);assert.match(attempts(root,1).failures[0].reason,/control/)
  await cycle()
  assert.equal(decisions[0].rejectedTests.length,4);assert.equal(decisions[0].attempts.length,2)
  assert.equal(designer[4].x.plan.instructions,'Compare with the remembered text');assert.match(designer[4].task,/Follow the instructions/)
  // One attempt per decision. The next failure is decided again at once.
  assert.equal(item(root).status,'blocked');assert.equal(item(root).tried,3)
})

test('the planner tries differently, rewrites, splits or sets aside without asking anyone',async t=>{
  const root=temp(t),team={history:[]},said=[],seen=[],tell=(who,text,x)=>said.push([x.item,text])
  for(const x of ['one','two','three','four'])add(root,{detail:x,criteria:[x]})
  for(const id of [1,2,3,4])block(root,{},id)
  record(root,1,{failure:{reason:'early'},rejected:{reason:'guessed'}})
  const plan=await planWork(root,team,input,agents(x=>({
    1:{decision:'retry',reason:'Guessed',instructions:'Do not guess'},
    2:{decision:'rewrite',reason:'Unclear',items:[{title:'Two, clearer',journey:'two done well',criteria:['two is visible'],files:['a.js','.env'],kind:'bug'}]},
    3:{decision:'rewrite',reason:'Too large',items:[{journey:'part a',criteria:['a']},{journey:'part b',criteria:['b']}]},
    4:{decision:'aside',reason:'It works already. It was not verified.'}}[x.item.id]),seen),tell)
  assert.deepEqual([plan.id,plan.instructions,plan.attempt],[1,'Do not guess',3])
  assert.deepEqual([seen[0].x.attempts[0].reason,seen[0].x.rejectedTests[0].reason,seen[0].x.stuckBecause],['early','guessed','The test was wrong'])
  assert.deepEqual([item(root,2).title,item(root,2).criteria,item(root,2).files,item(root,2).detail,item(root,2).kind],['Two, clearer',['two is visible'],['a.js'],'two','bug'],'the words of the person stay')
  assert.equal(item(root,2).notes[0].before.title,'two')
  assert.deepEqual([item(root,3).criteria,item(root,5).criteria,item(root,5).from,item(root,5).decisions],[['a'],['b'],3,1])
  assert.deepEqual([item(root,4).status,item(root,4).reason],['aside','It works already. It was not verified.'])
  assert.deepEqual(load(root).items.filter(i=>i.status==='queued').map(i=>i.id),[2,3,5])
  assert.equal(asking(load(root)).length,0);assert.deepEqual(said.map(x=>x[0]),[1,2,3,4])
  act(root,{op:'retry',id:4});assert.deepEqual([item(root,4).status,item(root,4).decisions],['queued',0])
  assert.throws(()=>act(root,{op:'retry',id:2}),/set aside/)
})

test('an item gets two decisions to go on, then it is set aside or becomes a question',async t=>{
  const root=temp(t),team={history:[]},again={decision:'retry',reason:'Still wrong',instructions:'Other way'},seen=[]
  add(root,{detail:'x',criteria:['x'],source:'scout'});change(root,b=>{b.goal='g'});block(root)
  for(const n of [1,2]){
    const plan=await planWork(root,team,input,agents(again,seen))
    assert.equal(item(root).decisions,n);advance(root,team,plan,'g','failed','failed '+n)()
    assert.equal(item(root).status,'blocked','one attempt per decision')
  }
  assert.equal((await planWork(root,team,input,agents(again,seen))).covered,true)
  assert.deepEqual(seen.filter(s=>s.role==='planner').map(s=>s.x.allowed),[['retry','rewrite','aside','ask'],['retry','rewrite','aside','ask'],['aside','ask']])
  assert.equal(item(root).status,'aside');assert.match(item(root).reason,/failed 2/)
  assert.match(seen.at(-1).x.setAside[0],/failed 2/,'the Scout does not bring it back')
})

test('interrupted and impossible items are decided too, and measured work is never a question',async t=>{
  const root=temp(t),team={history:[],attempts:{ux:2}},seen=[]
  add(root,{detail:'slow',criteria:['x']})
  for(let i=0;i<3;i++)take(root)
  assert.equal(await planWork(root,team,input,agents({decision:'aside',reason:'Too slow here'},seen)).then(p=>p.covered),true)
  assert.equal(seen[0].x.stuckBecause,'Interrupted three times before it was finished')
  add(root,{detail:'needs a migration'})
  const p=await planWork(root,team,input,agents((x,task)=>x.allowed?{decision:'rewrite',reason:'No migration needed',items:[{journey:'use a file',criteria:['saved']}]}:{impossible:'It needs a migration'},seen))
  assert.deepEqual([p.id,p.criteria],[2,['saved']])
  change(root,b=>b.items.push({id:9,title:'Reduce overflow',detail:'x',kind:'improvement',lane:'ux',status:'blocked',criteria:[],files:[],reason:'r'}))
  advance(root,team,p,'g','verified')()
  const lane=await planWork(root,team,{...input,assessment:{metrics:{overflowPixels:90}}},agents(x=>{assert.deepEqual(x.allowed,['retry','aside']);return {decision:'retry',reason:'r',instructions:'Use a grid'}}))
  assert.deepEqual([lane.id,lane.lane,lane.instructions],[9,'ux','Use a grid'])
})

test('only a real question with answers and a recommendation reaches the person',async t=>{
  assert.ok(question(choice))
  for(const bad of [{options:['only one']},{options:['a','b','c','d','e'],recommended:'a'},{recommended:'Something else'},{recommended:undefined},{needs:'tests'},{question:''}])assert.equal(question({...choice,...bad}),undefined,JSON.stringify(bad))
  const root=temp(t),team={history:[]},said=[]
  add(root,{detail:'x',criteria:['x']});block(root);add(root,{detail:'y',criteria:['y']})
  const plan=await planWork(root,team,input,agents({...choice,options:[]}),(w,text)=>said.push(text))
  assert.equal(item(root).status,'aside');assert.match(item(root).reason,/The test was wrong/);assert.equal(plan.id,2,'the work goes on');assert.match(said[0],/set aside/)
  // A reply that is no JSON does not stop the factory, an outage changes nothing.
  add(root,{detail:'z',criteria:['z']});block(root,{},3);advance(root,team,plan,'g','verified')()
  await assert.rejects(planWork(root,team,input,async()=>{throw Object.assign(Error('down'),{provider:true})}),/down/)
  assert.equal(stuck(load(root)).length,1)
  await planWork(root,team,input,async role=>{if(role==='scout')return {items:[]};throw Error('Invalid JSON from planner')})
  assert.equal(item(root,3).status,'aside')
})

test('other work continues while a question waits, and the answer goes to the planner first',async t=>{
  const root=temp(t),team={history:[]}
  add(root,{detail:'drafts',criteria:['guess']});block(root);add(root,{detail:'other',criteria:['o']});add(root,{detail:'third',criteria:['t']})
  const other=await planWork(root,team,input,agents(choice))
  assert.equal(other.id,2);assert.equal(asking(load(root))[0].question.recommended,'Keep them')
  advance(root,team,other,'g','verified')()
  assert.throws(()=>act(root,{op:'answer',id:1,text:' '}),/answer/);assert.throws(()=>act(root,{op:'answer',id:3,text:'x'}),/no open question/)
  act(root,{op:'answer',id:1,text:'Keep them for a week'})
  const plan=await planWork(root,team,input,agents(x=>{assert.deepEqual(x.answers,[{question:choice.question,answer:'Keep them for a week'}]);return {title:'Drafts',journey:'kept',criteria:['kept for a week'],kind:'feature'}}))
  assert.deepEqual([plan.id,plan.criteria,plan.answers[0].answer],[1,['kept for a week'],'Keep them for a week'])
  // An answer can also end the item, and nobody is asked a third time.
  block(root,{question:question(choice)});act(root,{op:'answer',id:1,text:'Forget it'})
  await planWork(root,team,input,agents(()=>({aside:'You decided against it'})))
  assert.deepEqual([item(root).status,item(root).reason],['aside','You decided against it'])
  block(root);await planWork(root,team,input,agents(x=>{assert.ok(!x.allowed.includes('ask'));return choice}))
  assert.equal(item(root).status,'aside')
})

test('project tests that stay broken are always a question, and it closes once they pass',async t=>{
  const root=temp(t),team={history:[]},failed={...input,baselineSuite:{status:'failed'}},no=()=>assert.fail('no agent decides this')
  add(root,{detail:'mine',criteria:['m']})
  for(let n=0;n<2;n++){const p=await planWork(root,team,failed,no);assert.match(p.title,/Repair the failing/);advance(root,team,p,'g','failed','still red')()}
  const stop=await planWork(root,team,failed,no).catch(e=>e)
  assert.equal(stop.held,true);const [q]=asking(load(root));assert.equal(q.question.options.length,2);assert.match(q.question.why,/still red/)
  act(root,{op:'answer',id:q.id,text:'Try the repair once more'})
  assert.equal((await planWork(root,team,failed,no)).id,q.id)
  // Interrupted too often, it is a question again and not an endless loop.
  await planWork(root,team,failed,no);await planWork(root,team,failed,no)
  assert.equal((await planWork(root,team,failed,no).catch(e=>e)).held,true)
  assert.equal((await planWork(root,team,{...input,baselineSuite:{status:'passed'}},no)).id,1);assert.equal(item(root,q.id).status,'passed')
})

test('the panel and /factory-status show questions with answers, and what was set aside',{timeout:60000},async t=>{
  const dir=temp(t),root=home(dir),browser=await chromium.launch();t.after(()=>browser.close())
  save(root+'/control.json',{mode:'paused',epoch:'x',model:'a/b',focus:'g'});save(root+'/profile.json',{directory:dir,focus:'g',model:'a/b'})
  for(const x of ['Drafts','Exports','Old idea','Being decided'])add(root,{detail:x,criteria:[x]})
  block(root,{question:question(choice),notes:[{at:1,decision:'ask',reason:'Both are plausible'}]});block(root,{question:question({...choice,question:'Which format?',options:['CSV','PDF'],recommended:'PDF'})},2)
  block(root,{status:'aside',reason:'It needs a paid account'},3);block(root,{},4)
  const v=view(dir);assert.deepEqual([v.needs.length,v.aside.length,v.deciding.length,v.counts.needs],[2,1,1,2])
  const status=describeTeam(dir);assert.match(status,/Keep drafts or drop them\? Options: Keep them \(recommended\) \| Drop them/);assert.match(status,/Set aside: #3 Old idea \(It needs a paid account\)/)
  const panel=await dashboard(dir);t.after(()=>panel.close())
  const page=await browser.newPage({viewport:{width:1000,height:1100}});await page.goto(panel.url)
  const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png'})}
  await page.getByText('2 questions for you').waitFor();await shot('floor')
  await page.getByText('Work',{exact:true}).click()
  await page.getByText('Set aside',{exact:true}).click();await page.getByText('It needs a paid account').waitFor();await page.getByRole('button',{name:'Retry'}).waitFor();await shot('aside')
  await page.getByText('Needs you',{exact:true}).click();assert.equal(await page.getByRole('button',{name:'Retry'}).count(),0)
  await page.getByText('Drafts',{exact:true}).click();await page.getByText('Recommended').waitFor();await shot('question')
  await page.getByText('Drop them',{exact:true}).click()
  await page.getByText('Your answers').waitFor();assert.equal(item(root).answers[0].answer,'Drop them');assert.equal(item(root).status,'queued')
  await page.getByRole('button',{name:'Back'}).click();await page.getByText('One question for you').waitFor();await page.getByRole('button',{name:'Answer'}).first().click()
  await page.getByLabel('Your answer').fill('Both, please');await wait(1500);await page.setViewportSize({width:390,height:844});await wait(600);await shot('phone')
  assert.equal(await page.getByLabel('Your answer').inputValue(),'Both, please','the text survives redraws')
  await page.getByRole('button',{name:'Send'}).click();await page.getByText('Your answers').waitFor()
  assert.equal(item(root,2).answers[0].answer,'Both, please');assert.equal(load(root).items.find(i=>i.status==='queued').id,2)
})

test('a part no test can observe is still built, named to the person, and never merged without approval',async t=>{
  const root=temp(t),team={history:[]},tasks=[]
  add(root,{detail:'archive old notes',kind:'bug'})
  const plan=await planWork(root,team,input,async(role,task)=>{tasks.push(task);return {title:'Archive',journey:'old notes move',criteria:['An archive heading shows'],kind:'bug',unseen:'Moving a note after 30 days'}})
  assert.match(tasks[0],/cannot set stored data, dates or the clock/);assert.equal(plan.unseen,'Moving a note after 30 days')
  advance(root,team,plan,'g','verified')();assert.equal(item(root).status,'ready','a fix with an untested part waits for Ship')
  act(root,{op:'add',text:'plain fix',kind:'bug'})
  const other=await planWork(root,team,input,async()=>({title:'Fix',journey:'x',criteria:['x'],kind:'bug'}))
  advance(root,team,other,'g','verified')();assert.equal(item(root,2).status,'verified')
})
