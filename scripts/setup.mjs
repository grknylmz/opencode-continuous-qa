// Installs only the managed runtime. Project state lives outside this tree.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

process.umask(0o077)
const home=os.homedir(), base=path.join(home,'.local/share/software-factory')
const plugin=base+'/plugin', agents=base+'/actors/.opencode/agents'
// Installations before version 4 used another name.
const old=path.join(home,'.local/share/continuous-qa'),oldPlugin=old+'/plugin',oldLink=home+'/.local/bin/oc-qa'
const link=home+'/.local/bin/oc-factory', command=plugin+'/factory.mjs'
const config=home+'/.config/opencode/opencode.json'
const uninstall=process.argv[2]==='--uninstall'
const stat=file=>fs.lstatSync(file,{throwIfNoEntry:false})
const check=(condition,message)=>{if(!condition)throw Error(message)}
const mkdir=dir=>fs.mkdirSync(dir,{recursive:true})
const read=file=>fs.readFileSync(file,'utf8')
function parse(text){
  try{return JSON.parse(text)}
  catch{throw Error('Expected valid JSON in '+config+'. The installer cannot edit JSON with comments.')}
}
function replace(file,text){
  const tmp=file+'.'+randomUUID()
  fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600})
  fs.renameSync(tmp,file)
}
function run(){
  check(!stat(config)?.isSymbolicLink(),'Refusing to replace a symlinked opencode.json.')
  if(!uninstall)check(!stat(config.replace(/json$/,'jsonc')),'Found opencode.jsonc. This installer supports opencode.json only and will not shadow JSONC settings.')
  const original=stat(config)?read(config):null
  const obj=parse(original??'{}')
  check(obj&&typeof obj==='object'&&!Array.isArray(obj)&&(!('plugins' in obj)||Array.isArray(obj.plugins)),'Expected a JSON object with an optional plugins array.')
  const current=obj.plugins??[]
  const before=current.includes(oldPlugin)
  const registered=current.includes(plugin)
  const ours=stat(link)?.isSymbolicLink()&&fs.readlinkSync(link)===command
  if(!uninstall){
    check(!stat(link)||ours,'An unrelated command already exists at '+link)
    check(!stat(plugin)||stat(plugin).isDirectory()&&stat(plugin+'/package.json')&&JSON.parse(read(plugin+'/package.json')).name==='opencode-software-factory','Unrecognized installation at '+plugin)
  }
  mkdir(base)
  const works=folder=>{
    if(!stat(folder)?.isDirectory()||!stat(folder+'/lock.json'))return false
    const {pid}=JSON.parse(read(folder+'/lock.json'))
    if(!Number.isInteger(pid)||pid<2)return false
    try{process.kill(pid,0);return true}catch{return false}
  }
  // A project can have several sessions, each with its own worker.
  const active=[base,old].some(top=>stat(top+'/projects')&&fs.readdirSync(top+'/projects').some(id=>{
    const root=top+'/projects/'+id
    if(!stat(root)?.isDirectory())return false
    return works(root)||stat(root+'/sessions')?.isDirectory()&&fs.readdirSync(root+'/sessions').some(n=>works(root+'/sessions/'+n))
  }))
  check(!active,'Stop running Software Factory workers before changing the installation.')
  function register(){
    if(uninstall!==registered&&!before)return
    mkdir(path.dirname(config))
    check((stat(config)?read(config):null)===original,'OpenCode settings changed. Run the installer again.')
    const backup=base+'/opencode.before-factory.json'
    if(original!==null&&!stat(backup))fs.writeFileSync(backup,original,{flag:'wx',mode:0o600})
    obj.plugins=uninstall?current.filter(x=>x!==plugin):[...current.filter(x=>x!==oldPlugin&&x!==plugin),plugin]
    replace(config,JSON.stringify(obj,null,2)+'\n')
  }
  if(uninstall){
    register()
    if(ours)fs.unlinkSync(link)
    console.log('Unregistered Software Factory. Local files, settings and patches remain in '+base)
    return
  }
  // Moves saved projects to the new home. Screenshots, tests and tasks stay usable.
  function migrate(){
    if(stat(oldLink)?.isSymbolicLink()&&fs.readlinkSync(oldLink)===oldPlugin+'/qa.mjs')fs.unlinkSync(oldLink)
    if(stat(old+'/projects')){
      mkdir(base+'/projects')
      for(const id of fs.readdirSync(old+'/projects')){
        const to=base+'/projects/'+id
        if(stat(to))continue
        fs.renameSync(old+'/projects/'+id,to)
        for(const f of fs.readdirSync(to).filter(f=>f.endsWith('.json'))){
          const text=read(to+'/'+f),next=text.replaceAll(old+'/projects/',base+'/projects/')
          if(next!==text)replace(to+'/'+f,next)
        }
        if(stat(to+'/worktree/.git'))try{execFileSync('/usr/bin/git',['-C',JSON.parse(read(to+'/profile.json')).directory,'worktree','repair',to+'/worktree'],{stdio:'ignore'})}catch{console.log('Could not reconnect the worktree of '+id+'. The factory creates a new one.')}
      }
      if(!fs.readdirSync(old+'/projects').length)fs.rmdirSync(old+'/projects')
    }
    // A running OpenCode still has the old actors folder open, so it stays, like the backups.
    if(stat(oldPlugin)?.isDirectory())fs.rmSync(oldPlugin,{recursive:true,force:true})
  }
  const stage=fs.mkdtempSync(base+'/install-'), next=stage+'/plugin'
  try{
    mkdir(next)
    const runtime=['activity','backlog','bank','dashboard','delivery','engineering','factory','feed','floor','lab','metrics','mirror','planning','pool','proof','record','recovery','replay','sessions','setup','state','team','untested','web','worker','workspace']
    for(const f of [...runtime.map(f=>f+'.mjs'),'gui','web','README.md','LICENSE','server.ts','package.json','package-lock.json']){
      fs.cpSync(f,next+'/'+f,{recursive:true})
    }
    const run=(cmd,args)=>execFileSync(cmd,args,{cwd:next,stdio:'inherit'})
    run('npm',['ci','--ignore-scripts','--no-fund','--no-audit'])
    run(next+'/node_modules/.bin/playwright',['install','chromium','--only-shell'])
    replace(next+'/runtime.json',JSON.stringify({cli:path.resolve(process.argv[2]),node:process.execPath}))
    fs.chmodSync(next+'/factory.mjs',0o700)
    // Started from chats, where PATH may not contain Node.
    const sh=s=>"'"+s.replaceAll("'","'\\''")+"'"
    replace(next+'/factory-stream','#!/bin/sh\nexec '+sh(process.execPath)+' '+sh(command)+' watch "$@"\n')
    fs.chmodSync(next+'/factory-stream',0o700)
    mkdir(path.dirname(link))
    mkdir(agents)
    for(const name of fs.readdirSync('agents').filter(n=>/^factory-[a-z]+\.md$/.test(n)))replace(agents+'/'+name,read('agents/'+name))
    if(stat(plugin))fs.renameSync(plugin,stage+'/old')
    try{
      fs.renameSync(next,plugin)
      if(!ours)fs.symlinkSync(command,link)
      register()
      migrate()
    }catch(error){
      if(!ours&&stat(link)?.isSymbolicLink()&&fs.readlinkSync(link)===command)fs.unlinkSync(link)
      if(stat(plugin))fs.renameSync(plugin,next)
      if(stat(stage+'/old'))fs.renameSync(stage+'/old',plugin)
      throw error
    }
    console.log('Installed Software Factory for this user. Run /factory followed by a goal in an OpenCode Desktop project.')
    if(!process.env.PATH.split(':').includes(path.dirname(link)))console.log('For the CLI, add ~/.local/bin to PATH.')
  }finally{if(!stat(stage+'/old')||stat(plugin))fs.rmSync(stage,{recursive:true,force:true})}
}
try{run()}catch(error){console.error(error.message);process.exitCode=1}
