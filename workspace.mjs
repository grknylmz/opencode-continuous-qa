import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync,spawn,spawnSync} from 'node:child_process'
import {hash} from './state.mjs'
const reject=/(^|\/)(\.[^/]+|node_modules|vendor|coverage|dist|build|__pycache__|target|venv|backups?|secrets?|credentials?|private[-_]keys?|opencode\.jsonc?|id_(rsa|ed25519)|.*\.(?:pem|pfx|crt|key|sqlite\d*|db|env|log|bak|dump|sql|jks))($|\/)/i
const secret=/(?:-----BEGIN [^\n]*PRIVATE KEY|\b(?:token|secret|password|api[_-]?key)\s*[:=]\s*['"]?[A-Za-z0-9_+./=-]{10,}|\b(?:sk-[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}))/i
// Files an agent may read. Everything else can only be used inside the sandbox.
export const shareable=(f,data)=>!reject.test(f)&&!secret.test(data)
const never=/(^|\/)(node_modules|\.git|\.env[^/]*|id_(rsa|ed25519)|[^/]*\.(?:pem|pfx|key|jks|sqlite\d*))($|\/)/i
// Installed or generated folders. Git ignores them, a plain folder cannot.
const generated=/(^|\/)(?:\.venv|venv|__pycache__|\.next|\.nuxt|\.cache|\.turbo|\.gradle|\.svelte-kit|\.DS_Store)$/
export function diagnostic(text){
  return text.split('\n').filter(line=>!secret.test(line)).join('\n').slice(-2600)
}
// Detect only Node's built-in tests. Other runners use an explicit local argv.
export function detectTests(base,files,p){
  if(p.test!==undefined)return
  const tests=Object.keys(files).filter(f=>/^(?:test|tests)\/[\w./-]+\.test\.[mc]?js$/.test(f))
  if(tests.length&&tests.every(f=>/['"]node:test['"]/.test(fs.readFileSync(base+'/'+f,'utf8'))))p.test=['node','--test',...tests]
}
// Long scans call this now and then, so the worker still counts as alive.
export const pulse={beat(){}}
let beaten=0
export function breathe(){const now=Date.now();if(now-beaten>400){beaten=now;pulse.beat()}}
// Content hashes by file identity. An unchanged file is read once per process.
const known=new Map()
export function digest(f,s,data){
  const key=[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(),old=known.get(f)
  if(old?.key===key)return old
  data??=fs.readFileSync(f)
  const found={key,hash:hash(data),secret:!data.includes(0)&&secret.test(data.toString())}
  if(known.size>400000)known.clear()
  // A file written a moment ago can change again without a new timestamp.
  if(Date.now()-s.ctimeMs>2000)known.set(f,found)
  return found
}
// The files Git would track, or null when Git does not know this folder.
function listed(dir){
  const git=spawnSync('/usr/bin/git',['-C',dir,'ls-files','-z','--cached','--others','--exclude-standard'],{maxBuffer:2**30})
  if(git.error&&git.error.code!=='ENOENT')throw Error('Could not list the project files: '+git.error.message)
  if(git.status!==0)return null
  const names=git.stdout.toString().split('\0').filter(Boolean)
  // A folder that a surrounding repository ignores still is a project.
  if(!names.length&&!fs.existsSync(dir+'/.git'))return null
  return names
}
// `complete` keeps every tracked file except keys and environment files, for
// applications that cannot start from a filtered copy. There is no size limit.
export function snapshot(dir,to,exclude=[],complete=false){
  const files={}
  function visit(rel,walk){
    if((complete?never:reject).test(rel)||walk&&generated.test(rel)||exclude.some(x=>rel===x||rel.startsWith(x+'/'))||rel.split('/').includes('..')||/[\x00-\x1f]/.test(rel))return
    breathe()
    const f=path.join(dir,rel)
    // A file can disappear or be unreadable. Neither stops the scan.
    try{
      const s=fs.lstatSync(f,{throwIfNoEntry:false})
      if(!s||s.isSymbolicLink()||fs.realpathSync(f)!==f)return
      if(s.isDirectory()){
        // Git names a nested repository without listing its files.
        const nested=walk?null:fs.existsSync(f+'/.git')?listed(f):[]
        for(const item of (nested||fs.readdirSync(f)).sort())visit(rel.replace(/\/$/,'')+'/'+item,!nested)
        return
      }
      if(!s.isFile()||s.size>16*1024*1024)return
      const data=to?fs.readFileSync(f):undefined,{hash,secret}=digest(f,s,data)
      if(!complete&&secret)return
      if(to){
        const dest=path.join(to,rel)
        fs.mkdirSync(path.dirname(dest),{recursive:true})
        fs.writeFileSync(dest,data,{mode:s.mode&0o755})
      }
      files[rel]=hash
    }catch(e){if(!['ENOENT','EACCES','EPERM','ENOTDIR'].includes(e.code)||e.path&&!e.path.startsWith(dir))throw e}
  }
  if(to)fs.mkdirSync(to,{recursive:true})
  const names=listed(dir)
  for(const name of (names||fs.readdirSync(dir)).sort())visit(name,!names)
  return files
}
// Copies a working folder. Clones share disk blocks, so size hardly matters.
export async function clone(src,dest){
  fs.mkdirSync(dest,{recursive:true})
  const code=await new Promise((resolve,reject)=>{
    const c=spawn('/bin/cp',['-cR',src+'/.',dest],{stdio:'ignore'})
    c.on('error',reject);c.on('close',resolve)
  })
  if(code!==0)throw Error('Could not copy the working folder. Check the free disk space')
  return dest
}
const sourceExt=/\.(?:html?|css|scss|js|ts|jsx|tsx|mjs|cjs|vue|svelte|py|rb|go|rs|java|swift|php|kt|cs|cpp|c|h|dart|ex|clj|lua)$/i
export const editable=f=>sourceExt.test(f)&&!/(^|[/.\-_])(tests?|specs?|fixtures?|config|migrations?|deploy|scripts|infra|auth|security|ci|vendor|generated|snapshots?|baselines?|min)([/.\-_]|$)/i.test(f)
// `files` come first and nearly complete, because an edit must quote them exactly.
export function context(base,files,focus='',{scope=[],files:wanted=[],limit=37000}={}){
  const terms=[...new Set(focus.toLowerCase().split(/[^a-z0-9]+/).filter(x=>x.length>3))]
  const score=s=>terms.reduce((n,t)=>n+(s.includes(t)?1:0),/^(index\.html|app\.|src\/app|README|AGENTS)/i.test(s)?5:0)
  const inScope=f=>!scope.length||scope.some(x=>f===x||f.startsWith(x.replace(/\/$/,'')+'/'))
  const all=Object.keys(files).filter(f=>sourceExt.test(f)||/(^|\/)(README.md|AGENTS.md|package.json)$/.test(f))
  const names=all.filter(f=>wanted.includes(f)||!f.includes('/')&&!sourceExt.test(f)||inScope(f))
  const rows=[...names.filter(f=>wanted.includes(f)),...names.filter(f=>!wanted.includes(f)).slice(0,2500)].map(f=>{
    const data=fs.readFileSync(path.join(base,f),'utf8')
    if(!shareable(f,data))return
    const text=data.slice(0,wanted.includes(f)?120000:60000)
    return {f,data:text,rank:(wanted.includes(f)?1000:0)+2*score(f.toLowerCase())+score(f)+score(text.toLowerCase())}
  }).filter(Boolean).sort((a,b)=>b.rank-a.rank)
  const excerpt={}
  let left=limit
  for(const {f,data} of rows){
    if(left<100)break
    excerpt[f]=data.slice(0,Math.min(left,wanted.includes(f)?120000:12000))
    left-=excerpt[f].length
  }
  return {paths:rows.map(r=>r.f).slice(0,scope.length?700:160),excerpt}
}
// A size-bounded outline from which the Scout chooses the area to work on.
export function outline(files){
  const count={}
  for(const f of Object.keys(files))if(sourceExt.test(f)){
    const parts=f.split('/').slice(0,-1)
    for(let i=1;i<=Math.min(4,parts.length);i++){const d=parts.slice(0,i).join('/');count[d]=(count[d]||0)+1}
  }
  const routes=Object.keys(files).filter(f=>/(^|\/)(page|route|index)\.(tsx|jsx|ts|js|vue|svelte|html)$/.test(f)&&!/(^|\/)(tests?|api)\//.test(f))
  return {source:Object.keys(files).filter(f=>sourceExt.test(f)).length,directories:Object.entries(count).sort((a,b)=>b[1]-a[1]).slice(0,500).map(([d,n])=>d+' ('+n+')'),routes:routes.slice(0,300)}
}
export function applyEdits(folder,files,edits){
  if(!Array.isArray(edits)||!edits.length||edits.length>60)throw Error('Require 1–60 exact replacements or new files')
  for(const {file,find,replace,create} of edits){
    if(create!==undefined){
      // New product files only, inside the project and next to existing rules.
      const f=path.join(folder,String(file))
      if(typeof file!=='string'||path.isAbsolute(file)||/(^|\/)\.\.(\/|$)|[\x00-\x1f\\]/.test(file)||Object.hasOwn(files,file)||fs.existsSync(f)||!editable(file)||typeof create!=='string'||!create.trim()||create.length>80000||!shareable(file,create))throw Error('Disallowed new file '+String(file))
      fs.mkdirSync(path.dirname(f),{recursive:true})
      if(!fs.realpathSync(path.dirname(f)).startsWith(fs.realpathSync(folder)))throw Error('Symlink rejected')
      fs.writeFileSync(f,create.endsWith('\n')?create:create+'\n')
      continue
    }
    if(typeof file!=='string'||path.isAbsolute(file)||file.split('/').includes('..')||!Object.hasOwn(files,file)||!editable(file)||typeof find!=='string'||!find.trim()||typeof replace!=='string'||replace===find||replace.length>10000||secret.test(replace))throw Error('Disallowed edit to '+String(file))
    const f=path.join(folder,file)
    if(fs.realpathSync(f)!==f)throw Error('Symlink rejected')
    const before=fs.readFileSync(f,'utf8')
    if(!shareable(file,before))throw Error('Disallowed edit to '+file)
    if(before.split(find).length!==2)throw Error('Expected exactly one occurrence in '+file)
    fs.writeFileSync(f,before.replace(find,()=>replace))
  }
}
function git(cwd,args,allowed=[0]){
  const res=spawnSync('/usr/bin/git',args,{cwd,encoding:'utf8',maxBuffer:64000000,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}})
  if(!allowed.includes(res.status))throw Error('git '+args[0]+': '+res.stderr)
  return res.stdout
}
export function patch(run,edits){
  const diffs=[]
  for(const file of new Set(edits.map(e=>e.file))){
    if(!fs.existsSync(run+'/base/'+file)){
      const d=git(run,['diff','--no-index','--no-ext-diff','--no-prefix','--','/dev/null','candidate/'+file],[1])
      const body=d.slice(d.indexOf('\n')+1).replace(/^\+\+\+ ("?)candidate\//m,'+++ $1b/')
      diffs.push('diff --git a/'+file+' b/'+file+'\n'+body);continue
    }
    const d=git(run,['diff','--no-index','--no-ext-diff','--no-prefix','--','base/'+file,'candidate/'+file],[1])
    diffs.push(d.replace(/^(diff --git |--- |\+\+\+ )("?)(base|candidate)\//gm,(_,a,b,c)=>a+b+(c==='base'?'a/':'b/')).replace(/^(diff --git .+? )("?)candidate\//gm,'$1$2b/'))
  }
  const diff=diffs.join('')
  fs.writeFileSync(run+'/proposal.diff',diff)
  git(run+'/base',['apply','--check',run+'/proposal.diff'])
  return diff
}
// Ports already in use belong to the person's other software. Keep them unreachable.
function busyPorts(){
  try{
    const out=execFileSync('/usr/sbin/lsof',['-nP','-iTCP','-sTCP:LISTEN','-Fn'],{encoding:'utf8',timeout:8000,stdio:['ignore','pipe','ignore']})
    return [...new Set([...out.matchAll(/^n.*:(\d+)$/gm)].map(m=>m[1]))]
  }catch(e){throw Error('Could not list local ports to isolate the sandbox: '+e.message)}
}
export function restricted(cwd,args,{env={},loopback=false}={}){
  if(!Array.isArray(args)||!args.length||!args.every(a=>typeof a==='string'))throw Error('Use an argv array in profile.json')
  cwd=fs.realpathSync(cwd)
  // Short on purpose. Unix socket paths are limited to 104 bytes.
  const tmp=fs.mkdtempSync(fs.realpathSync(os.tmpdir())+'/q-')
  const quote=s=>JSON.stringify(s)
  const paths=[cwd,tmp,'/usr','/System','/Library','/private/etc','/private/var/db','/dev','/opt/homebrew','/bin','/sbin',path.dirname(path.dirname(process.execPath))]
  const rules='(version 1)(allow default)(deny file-read-data)(allow file-read-data (literal "/") '+paths.map(p=>'(subpath '+quote(p)+')').join(' ')+')(deny file-write*)(allow file-write* (subpath '+quote(cwd)+')(subpath '+quote(tmp)+')(literal "/dev/null"))(deny network*)(allow network-inbound network-bind (local ip "localhost:*"))(allow network* (subpath '+quote(tmp)+'))'+
    (loopback?'(allow network-outbound (remote ip "localhost:*"))'+busyPorts().map(p=>'(deny network-outbound (remote ip "localhost:'+p+'"))').join(''):'')
  const child=spawn('/usr/bin/sandbox-exec',['-p',rules,...args],{cwd,detached:true,env:{PATH:path.dirname(process.execPath)+':/opt/homebrew/bin:/usr/bin:/bin',HOME:tmp,TMPDIR:tmp,CI:'1',HOST:'127.0.0.1',...env},stdio:['ignore','pipe','pipe']})
  const clear=()=>fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3})
  child.once('close',()=>{try{clear()}catch{}})
  child.once('error',()=>{try{clear()}catch{}})
  return child
}

// Installed parts a project needs to run. `true` means its own node_modules.
export const parts=p=>p.dependencies===true?['node_modules']:Array.isArray(p.dependencies)?p.dependencies.filter(f=>typeof f==='string'&&f&&!path.isAbsolute(f)&&!f.split('/').includes('..')):[]
// Copy-on-write clone. Asynchronous, so the worker keeps answering health checks.
export async function dependencies(dir,cwd,p){
  for(const f of parts(p)){
    if(!fs.existsSync(dir+'/'+f))throw Error('A local '+f+' folder is required')
    // A worktree often links to the installed parts of the main checkout.
    const src=fs.realpathSync(dir+'/'+f)
    fs.mkdirSync(path.dirname(cwd+'/'+f),{recursive:true})
    const code=await new Promise((resolve,reject)=>{
      const c=spawn('/bin/cp',['-cR',src,cwd+'/'+f],{stdio:'ignore'})
      c.on('error',reject);c.on('close',resolve)
    })
    if(code!==0)throw Error('Could not clone local dependencies into the test sandbox')
  }
}
// The notes a package manager leaves about what is installed. They change with
// an install even when the lockfile of the project stays the same.
export const installed=(dir,folders=['node_modules'])=>folders.filter(f=>/(^|\/)node_modules$/.test(f)).flatMap(f=>['.package-lock.json','.modules.yaml','.yarn-state.yml','.yarn-integrity'].map(x=>{try{return hash(fs.readFileSync(dir+'/'+f+'/'+x))}catch{return ''}}))
