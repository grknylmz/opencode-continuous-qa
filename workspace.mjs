import fs from 'node:fs'
import path from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {hash} from './state.mjs'
const reject=/(^|\/)(\.[^/]+|node_modules|vendor|coverage|dist|build|__pycache__|target|venv|backups?|secrets?|credentials?|private[-_]keys?|opencode\.jsonc?|id_(rsa|ed25519)|.*\.(?:pem|pfx|crt|key|sqlite\d*|db|env|log|bak|dump|sql|jks))($|\/)/i
const secret=/(?:-----BEGIN [^\n]*PRIVATE KEY|\b(?:token|secret|password|api[_-]?key)\s*[:=]\s*['"]?[A-Za-z0-9_+./=-]{10,}|\b(?:sk-[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{20,}))/i
export function diagnostic(text){
  return text.split('\n').filter(line=>!secret.test(line)).join('\n').slice(-2600)
}
// Detect only Node's built-in tests. Other runners use an explicit local argv.
export function detectTests(base,files,p){
  if(p.test!==undefined)return
  const tests=Object.keys(files).filter(f=>/^(?:test|tests)\/[\w./-]+\.test\.[mc]?js$/.test(f))
  if(tests.length&&tests.every(f=>/['"]node:test['"]/.test(fs.readFileSync(base+'/'+f,'utf8'))))p.test=['node','--test',...tests]
}
export function snapshot(dir,to,exclude=[]){
  const files={},git=spawnSync('/usr/bin/git',['-C',dir,'ls-files','-z','--cached','--others','--exclude-standard'],{maxBuffer:16777216})
  let bytes=0
  function visit(rel){
    if(reject.test(rel)||exclude.some(x=>rel===x||rel.startsWith(x+'/'))||rel.includes('..')||/[\x00-\x1f]/.test(rel))return
    const f=path.join(dir,rel), s=fs.lstatSync(f,{throwIfNoEntry:false})
    if(!s||s.isSymbolicLink()||fs.realpathSync(f)!==f)return
    if(s.isDirectory()){if(git.status!==0)for(const item of fs.readdirSync(f))visit(rel+'/'+item);return}
    if(!s.isFile()||s.size>16*1024*1024)return
    if((bytes+=s.size)>300*1024*1024)throw Error('Project exceeds 300 MiB. Select a smaller folder or set profile exclusions.')
    const data=fs.readFileSync(f)
    if(!data.includes(0)&&secret.test(data.toString()))return
    files[rel]=hash(data)
    if(to){
      fs.mkdirSync(path.dirname(path.join(to,rel)),{recursive:true})
      fs.writeFileSync(path.join(to,rel),data,{mode:s.mode&0o755})
    }
  }
  for(const name of (git.status===0?git.stdout.toString().split('\0').filter(Boolean):fs.readdirSync(dir)).sort())visit(name)
  return files
}
const sourceExt=/\.(?:html?|css|scss|js|ts|jsx|tsx|mjs|cjs|vue|svelte|py|rb|go|rs|java|swift|php|kt|cs|cpp|c|h|dart|ex|clj|lua)$/i
export const editable=f=>sourceExt.test(f)&&!/(^|[/.\-_])(tests?|specs?|fixtures?|config|migrations?|deploy|scripts|infra|auth|security|ci|vendor|generated|snapshots?|baselines?|min)([/.\-_]|$)/i.test(f)
export function context(base,files,focus=''){
  const terms=focus.toLowerCase().split(/[^a-z0-9]+/).filter(x=>x.length>3)
  const score=s=>terms.reduce((n,t)=>n+(s.includes(t)?1:0),/^(index\.html|app\.|src\/app|README|AGENTS)/i.test(s)?5:0)
  const names=Object.keys(files).filter(f=>sourceExt.test(f)||/(^|\/)(README.md|AGENTS.md|package.json)$/.test(f))
  const rows=names.slice(0,2500).map(f=>{
    const data=fs.readFileSync(path.join(base,f),'utf8').slice(0,60000)
    return {f,data,rank:score(f)+score(data.toLowerCase())}
  }).sort((a,b)=>b.rank-a.rank)
  const excerpt={}
  let left=37000
  for(const {f,data} of rows){
    if(left<100)break
    excerpt[f]=data.slice(0,Math.min(left,12000))
    left-=excerpt[f].length
  }
  return {paths:names.slice(0,160),excerpt}
}
export function applyEdits(folder,files,edits){
  if(!Array.isArray(edits)||!edits.length||edits.length>10)throw Error('Require 1–10 exact replacements')
  for(const {file,find,replace} of edits){
    if(typeof file!=='string'||path.isAbsolute(file)||file.split('/').includes('..')||!Object.hasOwn(files,file)||!editable(file)||typeof find!=='string'||!find.trim()||typeof replace!=='string'||replace===find||replace.length>10000||secret.test(replace))throw Error('Disallowed edit to '+String(file))
    const f=path.join(folder,file)
    if(fs.realpathSync(f)!==f)throw Error('Symlink rejected')
    const before=fs.readFileSync(f,'utf8')
    if(before.split(find).length!==2)throw Error('Expected exactly one occurrence in '+file)
    fs.writeFileSync(f,before.replace(find,()=>replace))
  }
}
function git(cwd,args,allowed=[0]){
  const res=spawnSync('/usr/bin/git',args,{cwd,encoding:'utf8',maxBuffer:4000000,env:{PATH:'/usr/bin:/bin',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}})
  if(!allowed.includes(res.status))throw Error('git '+args[0]+': '+res.stderr)
  return res.stdout
}
export function patch(run,edits){
  const diffs=[]
  for(const file of new Set(edits.map(e=>e.file))){
    const d=git(run,['diff','--no-index','--no-ext-diff','--no-prefix','--','base/'+file,'candidate/'+file],[1])
    diffs.push(d.replace(/^(diff --git |--- |\+\+\+ )("?)(base|candidate)\//gm,(_,a,b,c)=>a+b+(c==='base'?'a/':'b/')).replace(/^(diff --git .+? )("?)candidate\//gm,'$1$2b/'))
  }
  const diff=diffs.join('')
  fs.writeFileSync(run+'/proposal.diff',diff)
  git(run+'/base',['apply','--check',run+'/proposal.diff'])
  return diff
}
export function restricted(cwd,args){
  if(!Array.isArray(args)||!args.length||!args.every(a=>typeof a==='string'))throw Error('Use an argv array in profile.json')
  const tmp=fs.mkdtempSync(path.dirname(cwd)+'/scratch-')
  const quote=s=>JSON.stringify(s)
  const paths=[cwd,tmp,'/usr','/System','/Library','/private/etc','/private/var/db','/dev','/opt/homebrew','/bin','/sbin',path.dirname(path.dirname(process.execPath))]
  const rules='(version 1)(allow default)(deny file-read-data)(allow file-read-data (literal "/") '+paths.map(p=>'(subpath '+quote(p)+')').join(' ')+')(deny file-write*)(allow file-write* (subpath '+quote(cwd)+')(subpath '+quote(tmp)+')(literal "/dev/null"))(deny network*)(allow network-inbound network-bind (local ip "localhost:*"))'
  return spawn('/usr/bin/sandbox-exec',['-p',rules,...args],{cwd,detached:true,env:{PATH:path.dirname(process.execPath)+':/opt/homebrew/bin:/usr/bin:/bin',HOME:tmp,TMPDIR:tmp,CI:'1',HOST:'127.0.0.1'},stdio:['ignore','pipe','pipe']})
}

// Recognize standard local dev servers. No dependency installation or package lifecycle hooks.
export function discover(dir,base,p){
  const filename=base+'/package.json'
  if(p.serve||p.command||p.route||!fs.existsSync(filename))return
  const pkg=JSON.parse(fs.readFileSync(filename))
  const dev=pkg.scripts?.dev||''
  if(/^vite(?: |$)/.test(dev)){
    p.serve=['node','node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','{port}','--strictPort']
    p.dependencies=true
  }else if(/^next dev(?: |$)/.test(dev)){
    p.serve=['node','node_modules/next/dist/bin/next','dev','-H','127.0.0.1','-p','{port}']
    p.dependencies=true
  }
  if(p.dependencies&&!fs.existsSync(dir+'/node_modules'))throw Error('Missing local node_modules for the detected dev server')
}
export function dependencies(dir,cwd,p){
  if(!p.dependencies)return
  const src=dir+'/node_modules'
  if(!fs.existsSync(src)||fs.realpathSync(src)!==src)throw Error('A local node_modules folder is required')
  const result=spawnSync('/bin/cp',['-cR',src,cwd+'/node_modules'],{timeout:60000})
  if(result.status!==0)throw Error('Could not clone local dependencies into the test sandbox')
}
