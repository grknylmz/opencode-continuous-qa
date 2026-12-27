import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {hash,read,save} from './state.mjs'
import {createPool} from './pool.mjs'
import {chromiumRun,host,local} from './web.mjs'
import {clone,dependencies,detectTests,diagnostic,installed,outline,shareable,snapshot} from './workspace.mjs'

// Finds out how to run a project nobody configured. Every guess has to work in
// the sandbox before it is used. If none does, the work stays untested and a
// person approves it.
const file=root=>root+'/setup.json'
// Settings a person made always win over anything found here.
export const configured=p=>!!(p.serve||p.command||p.route)
export const merge=(p,found)=>({...found,...p,...(found?.notes&&p.notes?{notes:p.notes+' '+found.notes}:{})})
export const isWeb=(p,files)=>!p.untested&&!p.command&&(!!p.serve||!!p.route||!!files['index.html'])

const sh=(folder,line)=>['/bin/sh','-c',(folder?'cd '+quote(folder)+' && ':'')+'export PATH="$PWD/node_modules/.bin:'+(folder?'$OLDPWD/node_modules/.bin:':'')+'$PATH" && '+line]
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'"
const known=[
  [/\bnext dev\b/,' -H 127.0.0.1 -p {port}',['.next']],
  [/\bgatsby develop\b/,' -H 127.0.0.1 -p {port}'],
  [/\b(?:astro dev|nux[ti] dev|react-router dev|remix vite:dev|ng serve|vue-cli-service serve|webpack serve|webpack-dev-server|rsbuild dev|rspack (?:serve|dev)|parcel)\b/,' --host 127.0.0.1 --port {port}'],
  [/\bvite\b(?! (?:build|preview))/,' --host 127.0.0.1 --port {port} --strictPort'],
  [/\bhttp-server\b/,' -a 127.0.0.1 -p {port}'],
  [/(?:^|\s)serve(?:\s|$)/,' -l tcp://127.0.0.1:{port}']
]
const runners=/\b(?:vitest|jest|mocha|ava|uvu|tap|node --test|tsx --test|react-scripts test)\b/
const json=f=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch{return null}}
const text=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}}
// A page that needs a build step shows nothing when it is served as a file.
const shell=html=>/<script[^>]+src=["'][^"']+\.(?:tsx?|jsx)["']|<script[^>]+src=["']\/src\//i.test(html)

export function survey(dir,src,files,goal=''){
  const terms=goal.toLowerCase().split(/[^a-z0-9]+/).filter(x=>x.length>3)
  const match=s=>terms.filter(t=>s.toLowerCase().includes(t)).length
  const packages=Object.keys(files).filter(f=>/(^|\/)package\.json$/.test(f)&&f.split('/').length<5).slice(0,200)
    .map(f=>({at:f==='package.json'?'':path.dirname(f),pkg:json(src+'/'+f)})).filter(x=>x.pkg&&typeof x.pkg==='object')
    .sort((a,b)=>a.at&&b.at?match(b.at+b.pkg.name)-match(a.at+a.pkg.name)||a.at.length-b.at.length:a.at.length-b.at.length)
  const has=f=>fs.existsSync(dir+'/'+f)
  const missing=packages.filter(x=>!x.at&&Object.keys({...x.pkg.dependencies,...x.pkg.devDependencies}).length&&!has('node_modules')).length>0
  const modules=at=>[...new Set(['node_modules',...(at?[at+'/node_modules']:[])])].filter(has)
  const needs=at=>{const list=modules(at);return list.length?{dependencies:list}:{}}
  // An app in a subfolder never stands in for a main app that has a start script
  // of its own. Checks against the wrong app would look like results.
  const many=/\b(?:turbo|nx|lerna)\b|\s(?:-r|--recursive|--filter|--workspaces?|-w|workspaces?)\b/
  const starts=['dev','start','develop','serve'],top=packages.find(x=>!x.at)?.pkg.scripts||{}
  const main=starts.some(k=>typeof top[k]==='string'&&top[k].trim()&&!many.test(top[k]))||['manage.py','app.py','main.py','server.py'].some(f=>files[f])
  const inner=packages.filter(x=>x.at&&starts.some(k=>typeof x.pkg.scripts?.[k]==='string'))
  const rank=inner.map(x=>match(x.at+x.pkg.name)).sort((a,b)=>b-a)
  const chosen=main||inner.length>1&&rank[0]===rank[1]?null:inner[0]
  const apps=[],others=[]
  for(const {at,pkg} of packages.filter(x=>!x.at||x===chosen))for(const name of starts){
    const line=pkg.scripts?.[name]
    if(typeof line!=='string'||!line.trim())continue
    const last=line.split(/&&|\|\||[;|]/).at(-1),tool=known.find(([re])=>re.test(last))
    const common={...needs(at),complete:true,reuse:true}
    if(tool)apps.push({...common,serve:sh(at,line.replace(/\s(?:-p|--port|-H|--host|--hostname)(?:[ =](?!-)\S+)?(?=\s|$)/g,'')+tool[1]),...(tool[2]?{clean:tool[2].map(x=>at?at+'/'+x:x)}:{}),startSeconds:240})
    else if(!at&&!/\b(?:turbo|nx|lerna|docker|concurrently|expo|electron|tauri)\b/.test(line))others.push({...common,serve:sh(at,line),env:{PORT:'{port}',HOST:'127.0.0.1',BROWSER:'none'},startSeconds:75})
  }
  const venv=['.venv','venv'].find(x=>fs.existsSync(dir+'/'+x+'/bin/python')),python=venv?venv+'/bin/python':'python3',py=venv?{dependencies:[venv]}:{}
  if(files['manage.py'])apps.push({...py,complete:true,reuse:true,serve:[python,'manage.py','runserver','127.0.0.1:{port}','--noreload'],startSeconds:90})
  for(const f of ['app.py','main.py','server.py'])if(files[f]){
    const code=text(src+'/'+f),name=f.slice(0,-3),variable=/^(\w+)\s*=\s*(?:FastAPI|Flask)\(/m.exec(code)?.[1]
    if(/FastAPI\(/.test(code)&&variable)apps.push({...py,complete:true,reuse:true,serve:[python,'-m','uvicorn',name+':'+variable,'--host','127.0.0.1','--port','{port}'],startSeconds:60})
    else if(/Flask\(/.test(code))apps.push({...py,complete:true,reuse:true,serve:[python,'-m','flask','--app',name,'run','--host','127.0.0.1','--port','{port}'],startSeconds:60})
    else if(/import streamlit/.test(code))apps.push({...py,complete:true,reuse:true,serve:[python,'-m','streamlit','run',f,'--server.port','{port}','--server.address','127.0.0.1','--server.headless','true'],startSeconds:60})
  }
  // Pages that work without a server, the one closest to the top first.
  const pages=Object.keys(files).filter(f=>/\.html?$/i.test(f)&&f.split('/').length<5&&(/(^|\/)index\.html$/.test(f)||!f.includes('/'))&&!/(^|\/)(?:tests?|fixtures?|examples?|templates?)\//.test(f)&&!shell(text(src+'/'+f)))
    .sort((a,b)=>a.split('/').length-b.split('/').length||Number(/index/.test(b))-Number(/index/.test(a))||a.localeCompare(b))
  const still=pages.filter(f=>!f.includes('/')||!main&&!inner.length).slice(0,1).map(f=>f==='index.html'?{}:{route:'/'+f.replace(/index\.html$/,'').split('/').map(encodeURIComponent).join('/')})
  const suites=[]
  for(const {at,pkg} of packages.filter(x=>!x.at||x===chosen).slice(0,4)){
    const line=pkg.scripts?.test
    if(typeof line==='string'&&runners.test(line)&&!/playwright|cypress|--watch(?!All=false|=false)|docker/.test(line))suites.push({...needs(at),complete:true,test:sh(at,/^\s*vitest\s*$/.test(line)?'vitest run':line)})
  }
  if(Object.keys(files).some(f=>/(^|\/)(?:test_[^/]*|[^/]*_test)\.py$/.test(f)))suites.push({...py,complete:true,test:[python,'-m','pytest','-q','-p','no:cacheprovider']})
  if(files['go.mod'])suites.push({complete:true,test:['go','test','./...']})
  if(files['Cargo.toml'])suites.push({complete:true,test:['cargo','test','--offline','--quiet']})
  return {apps:[...(still[0]&&!still[0].route?still:[]),...apps.slice(0,3),...others.slice(0,2),...(still[0]?.route?still:[])],suites:suites.slice(0,2),missing,inner:inner.slice(0,20).map(x=>({folder:x.at,name:x.pkg.name,scripts:Object.fromEntries(starts.filter(k=>x.pkg.scripts[k]).map(k=>[k,String(x.pkg.scripts[k]).slice(0,200)]))}))}
}

const request='Return {"serve":["program","argument"],"services":[["program","argument"]],"env":{"NAME":"value"},"health":"/path","login":{"path":"/api/test-login","headers":{},"body":{}},"command":["program","argument"],"test":["program","argument"],"clean":[".cache"],"loopback":false,"startSeconds":120,"notes":"...","reason":"..."}. Find out how to run this project inside a sandbox, so that its behavior can be tested. A repository can hold several applications: start the one that the goal is about, or the main one if the goal does not say. Never propose a different application because it is easier to start. The sandbox is a copy of the project with its installed dependencies. It has no internet, no Docker, no other running services such as databases, no environment files and no home folder. Programs can only write inside the copy. Use serve for a web application. It must listen on 127.0.0.1 and on the port written as {port}, which is replaced in arguments and in env. {port2} and {port3} are further free ports for services. Prefer a script the project already has for end-to-end tests, demos or local work with an embedded database and test data. Use loopback true if the server has to reach a service or itself on localhost. Use login only for a sign-in endpoint that exists for local tests. Give env only harmless local values. Use command instead of serve only for a command-line program that takes one argument and prints its result. Add test for a fast unit test command that works offline. An argument array is not a shell. For shell syntax use ["/bin/sh","-c","..."]. Omit what is not needed. notes are facts for testers, such as what is simulated and which test users exist. If you need to read more, return {"need":["relative/path"]} with up to 8 listed paths. If it cannot run there, or if it is a library, return {"none":"one short sentence with the reason, for the owner of the project"}.'
const argv=x=>Array.isArray(x)&&x.length>0&&x.length<=40&&x.every(a=>typeof a==='string'&&a.length<=4000&&!a.includes('\0'))&&!!x[0]
export function accept(x){
  const out={}
  if(x.serve!==undefined){
    if(!argv(x.serve))throw Error('serve must be an argument array')
    if(!JSON.stringify([x.serve,x.env||{}]).includes('{port}'))throw Error('serve must use {port} in its arguments or in env')
    Object.assign(out,{serve:x.serve,reuse:true})
  }else if(x.command!==undefined){if(!argv(x.command))throw Error('command must be an argument array');out.command=x.command}
  if(x.test!==undefined&&argv(x.test))out.test=x.test
  if(Array.isArray(x.services)&&x.services.length){if(x.services.length>4||!x.services.every(argv))throw Error('services must be a list of argument arrays');out.services=x.services}
  if(x.env&&typeof x.env==='object'){
    const env=Object.entries(x.env).filter(([k,v])=>/^[A-Za-z_]\w{0,80}$/.test(k)&&!/^(?:PATH|HOME|TMPDIR|DYLD_.*|NODE_OPTIONS)$/.test(k)&&['string','number','boolean'].includes(typeof v)).slice(0,60)
    if(env.length)out.env=Object.fromEntries(env.map(([k,v])=>[k,String(v).slice(0,2000)]))
  }
  if(local(x.health))out.health=x.health
  if(local(x.login?.path))out.login={path:x.login.path,...(['GET','POST'].includes(x.login.method)?{method:x.login.method}:{}),...(x.login.headers&&typeof x.login.headers==='object'?{headers:Object.fromEntries(Object.entries(x.login.headers).map(([k,v])=>[k,String(v)]))}:{}),...(x.login.body!==undefined?{body:x.login.body}:{})}
  if(Array.isArray(x.clean))out.clean=x.clean.filter(f=>typeof f==='string'&&f&&!path.isAbsolute(f)&&!f.split('/').includes('..')).slice(0,8)
  if(x.loopback===true)out.loopback=true
  if(Number.isFinite(x.startSeconds))out.startSeconds=Math.min(420,Math.max(30,x.startSeconds))
  if(typeof x.notes==='string'&&x.notes.trim())out.notes=x.notes.trim().slice(0,1200)
  return out
}
// What decides how a project starts, including what is installed. Other edits
// do not need a new search.
function identity(dir,files,p){
  const names=Object.keys(files).filter(f=>/(^|\/)(?:package\.json|pnpm-workspace\.yaml|pyproject\.toml|requirements[^/]*\.txt|manage\.py|go\.mod|Cargo\.toml|Gemfile|composer\.json|Makefile|Procfile)$/.test(f)&&f.split('/').length<5)
  const pages=Object.keys(files).filter(f=>/\.html?$/i.test(f)&&f.split('/').length<4)
  return hash(JSON.stringify([1,names.map(f=>[f,files[f]]),pages.slice(0,300),!Object.keys(files).length,['node_modules','.venv','venv'].map(f=>fs.existsSync(dir+'/'+f)),installed(dir),p.test]))
}
export async function arrange({root,dir,origin,run,profile,epoch,browser,track,tell,note,ask,execute,current=()=>true}){
  if(configured(profile))return {}
  const source=run+'/setup',files=snapshot(origin,source,profile.exclude,true)
  const key=identity(dir,files,profile),old=read(file(root))
  // A new start by a person is also a new chance for a project that did not run.
  if(old.version===2&&old.key===key&&(!old.found.untested||old.epoch===epoch)){fs.rmSync(source,{recursive:true,force:true});return old.found}
  const problems=[],test=async spec=>{
    if(!current())throw Error('Cancelled')
    const began=Date.now()
    if(spec.command){
      const cwd=run+'/setup-suite'
      try{
        await clone(source,cwd);await dependencies(dir,cwd,spec)
        const r=await execute(cwd,[...spec.command,'test'],60000),said=r.stderr+r.stdout.slice(-1000)
        // The program may reject the argument. It must be able to start.
        if(r.code===null||[126,127].includes(r.code)||/Cannot find module|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|command not found|execvp\(\)/.test(said))throw Error('The program does not start. '+said.slice(-1200))
      }finally{fs.rmSync(cwd,{recursive:true,force:true})}
      return
    }
    if(!spec.serve){
      const h=await host(source,spec,null,()=>{})
      try{await chromiumRun(await browser(),h,null,run+'/setup.png')}finally{h.close()}
      return
    }
    const pool=createPool({root:run+'/try',dir,profile:()=>spec,track})
    try{
      const at=await pool.backend('stable',source),h=await host(source,spec,null,()=>{},at)
      try{
        // The first visit to a development server can stay blank while it builds.
        let page
        for(let n=0;n<5;n++){
          if(n)await wait(4000)
          page=await chromiumRun(await browser(),h,null,run+'/setup.png')
          if(page.body.trim()||page.controls.length||page.drawn&&!page.errors)break
          if(!current())throw Error('Cancelled')
        }
        if(!page.body.trim()&&!page.controls.length&&(page.errors||!page.drawn))throw Error('The page stays empty. '+(page.problems||[]).join(' '))
      }catch(e){const seen=pool.errors('stable',0);if(seen)e.message+='. Server: '+seen;throw e}
      finally{h.close()}
      tell('Factory','The app runs in the sandbox ('+Math.round((Date.now()-began)/1000)+' s)')
    }finally{pool.close();fs.rmSync(run+'/try',{recursive:true,force:true})}
  }
  const passes=async spec=>{
    const cwd=run+'/setup-suite',began=Date.now()
    note('Discovery','Running the tests of the project once')
    tell('Factory','Running the tests of the project once. This can take up to 10 minutes')
    try{
      await clone(source,cwd);await dependencies(dir,cwd,spec)
      const r=await execute(cwd,spec.test,600000)
      if(r.code!==0){problems.push('Tests '+JSON.stringify(spec.test)+' failed: '+diagnostic(r.stdout.slice(-1500)+'\n'+r.stderr.slice(-1500)));tell('Factory','The tests of the project do not all pass in the sandbox, so they are not used');return}
      return {test:spec.test,testSeconds:Math.max(180,Math.ceil((Date.now()-began)/250)),...(spec.dependencies?{dependencies:spec.dependencies}:{}),complete:true}
    }catch(e){if(!current())throw e;problems.push('Tests: '+e.message)}
    finally{fs.rmSync(cwd,{recursive:true,force:true})}
  }
  const attempt=async spec=>{
    try{await test(spec);return spec}
    catch(e){if(!current())throw Error('Cancelled');if(e.ours)throw e;problems.push((spec.serve?JSON.stringify(spec.serve):'Page '+(spec.route||'/'))+' failed: '+diagnostic(e.message))}
  }
  let found,reason='',suite
  try{
    const seen=survey(dir,source,files,profile.focus)
    note('Discovery','Finding out how to run the project')
    if(Object.keys(files).length)tell('Factory','Finding out how to run the project')
    const earlier=old.version===2&&old.found&&!old.found.untested&&Object.keys(old.found).length&&(old.found.serve||old.found.route||old.found.command)?[old.found]:[]
    for(const spec of [...earlier,...seen.apps])if((!seen.missing||!spec.serve)&&(found=await attempt(spec)))break
    const own={...profile};detectTests(source,files,own)
    if(!own.test)for(const spec of [...(old.version===2&&old.found?.test?[{test:old.found.test,dependencies:old.found.dependencies,complete:true}]:[]),...seen.suites])if(!(seen.missing&&/node_modules/.test(spec.test.join()))&&(suite=await passes(spec)))break
    const code=Object.keys(files).some(f=>/\.(?:m?[jt]sx?|cjs|py|rb|go|rs|java|kt|swift|php|cs|ex|dart|vue|svelte|c|cpp|sh)$/i.test(f))
    if(!found&&!code)reason=Object.keys(files).length?'There is no program here yet that could run':'The folder is still empty'
    else if(!found&&seen.missing)reason='The dependencies are not installed. Install them in the project folder and it can run'
    // A person who set only a test command has said how this project is checked.
    else if(!found&&profile.test)reason='Only the project tests can run'
    else if(!found){
      tell('Factory','No standard way to start it. An agent reads the scripts')
      const names=Object.keys(files),visible=f=>Object.hasOwn(files,f)&&fs.statSync(source+'/'+f).size<200000&&shareable(f.replace(/(^|\/)\.(?=[^/]+$)/,'$1'),text(source+'/'+f))
      const scripts=JSON.stringify(json(source+'/package.json')?.scripts||{})
      const first=names.filter(f=>!f.includes('/')&&/^(?:package\.json|README[^/]*|AGENTS\.md|CONTRIBUTING\.md|Makefile|Procfile|docker-compose[^/]*|compose\.ya?ml|pyproject\.toml|Cargo\.toml|go\.mod|Gemfile|composer\.json|[^/]*\.config\.[^/]+)$/i.test(f)||scripts.includes(f)&&f.includes('/'))
      const others=names.filter(f=>/(^|\/)(?:scripts|bin|tools|e2e|cmd)\/|(?:start|serve|server|dev|main|cli|index|app|seed)[^/]*\.[a-z]+$/i.test(f)).slice(0,500)
      const wanted=new Set(first.filter(visible).slice(0,40))
      let reads=0
      for(let i=0;i<3&&!found&&current();){
        let left=140000
        const shown={}
        for(const f of [...wanted].reverse()){const body=text(source+'/'+f).slice(0,24000);if(body.length<left){shown[f]=body;left-=body.length}}
        const reply=await ask('planner',request,{goal:profile.focus||'',otherApps:seen.inner,setup:shown,paths:others,outline:outline(files),failedAttempts:problems.slice(-6)})
        const more=(Array.isArray(reply.need)?reply.need:[]).filter(f=>typeof f==='string'&&visible(f)&&!wanted.has(f)).slice(0,8)
        if(Array.isArray(reply.need)&&!reply.serve&&!reply.command&&reads<4){reads++;for(const f of more)wanted.add(f);if(more.length)continue;problems.push('The requested files are not available');continue}
        i++
        if(typeof reply.none==='string'){reason=reply.none.slice(0,300);break}
        let spec
        try{spec={...accept(reply),...(fs.existsSync(dir+'/node_modules')?{dependencies:['node_modules']}:{}),complete:true}}
        catch(e){problems.push(e.message);continue}
        if(!suite&&!own.test&&spec.test)suite=await passes(spec)
        delete spec.test
        if(!spec.serve&&!spec.command){reason=typeof reply.reason==='string'?reply.reason.slice(0,300):'';break}
        tell('Factory','Trying: '+(spec.serve||spec.command).join(' ').slice(0,160))
        found=await attempt(spec)
      }
      if(!found&&!reason)reason='The app does not start without its usual services'
    }
  }finally{for(const f of ['setup','try','setup-suite'])fs.rmSync(run+'/'+f,{recursive:true,force:true})}
  if(!current())throw Error('Cancelled')
  const result=found?{...suite,...found,...(suite?.dependencies&&found.dependencies?{dependencies:[...new Set([...suite.dependencies,...found.dependencies])]}:{})}:{...suite,untested:reason}
  // A page without a server and without installed parts needs no full copy.
  save(file(root),{version:2,key,epoch,found:result,problems:problems.slice(-8).map(x=>x.slice(0,1500)),utc:new Date().toISOString()})
  tell('Factory',found?(result.test?'The project runs, and its own tests pass':'The project runs'):'The app cannot run here. '+reason+'. The work continues, marked as not tested, and waits for your approval')
  return result
}
