import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {hash,read,save} from './state.mjs'
import {snapshot} from './workspace.mjs'

// A folder without commits, or inside a larger repository, gets a private repository that follows it. The work
// is delivered there, and the folder itself changes only after Ship.
export function openMirror({root,dir,profile}){
  const repo=root+'/mirror',file=root+'/mirror.json'
  const git=(...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','core.autocrlf=false',...args],{cwd:repo,maxBuffer:2**30,stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin:/bin',HOME:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}}).toString()
  const now=()=>snapshot(dir,null,profile.exclude,true)
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  function follow(){
    if(!fs.existsSync(repo+'/.git')){
      fs.rmSync(repo,{recursive:true,force:true});fs.mkdirSync(repo,{recursive:true});fs.rmSync(file,{force:true})
      git('init','--quiet','-b','main');git('config','user.name','Software Factory');git('config','user.email','software-factory@localhost')
      git('commit','--quiet','--allow-empty','-m','Start')
    }
    // An interrupted Ship is completed first, if its merge went through.
    const open=read(file).publishing
    if(open&&head()===open.to)publish(open.from,open.to)
    const old=read(file).files||{},files=now()
    if(same(old,files))return
    for(const f of Object.keys(old))if(!Object.hasOwn(files,f))fs.rmSync(repo+'/'+f,{force:true})
    for(const f of Object.keys(files))if(files[f]!==old[f]||!fs.existsSync(repo+'/'+f)){
      const dest=repo+'/'+f
      // A folder can have become a file.
      if(fs.statSync(dest,{throwIfNoEntry:false})?.isDirectory())fs.rmSync(dest,{recursive:true})
      fs.mkdirSync(path.dirname(dest),{recursive:true});fs.copyFileSync(dir+'/'+f,dest,fs.constants.COPYFILE_FICLONE)
    }
    git('add','--all','--force')
    if(git('status','--porcelain').trim())git('commit','--quiet','-m','Project files')
    save(file,{files})
  }
  // The reason why shipping has to wait, if there is one.
  function blocked(){
    if(!same(read(file).files||{},now()))return 'The folder changed a moment ago. The work ships after the next check.'
  }
  function changes(from,to){
    const out=git('diff','--name-status','--no-renames','-z',from,to).split('\0').filter(Boolean),list=[]
    for(let i=0;i<out.length;i+=2)list.push({how:out[i],file:out[i+1]})
    return list
  }
  function occupied(from,to){
    const files=read(file).files||{},hit=changes(from,to).find(c=>!Object.hasOwn(files,c.file)&&fs.existsSync(dir+'/'+c.file))
    return hit&&'The new file '+hit.file+' already exists in your folder. Move it away and the work ships by itself.'
  }
  // Written down before the merge, so a crash in between loses nothing.
  const intend=(from,to)=>save(file,{...read(file),publishing:{from,to}})
  function publish(from,to){
    const known={...read(file).files},skipped=[]
    for(const {how,file:f} of changes(from,to)){
      const dest=dir+'/'+f,there=fs.statSync(dest,{throwIfNoEntry:false})?.isFile()?hash(fs.readFileSync(dest)):undefined
      const next=how==='D'?undefined:hash(fs.readFileSync(repo+'/'+f))
      // A file that a person changed in the meantime stays theirs.
      if(there!==known[f]&&there!==next){delete known[f];skipped.push(f);continue}
      let parent=path.dirname(dest)
      while(!fs.existsSync(parent))parent=path.dirname(parent)
      if(fs.realpathSync(parent)!==parent)throw Error('Symlink rejected')
      if(how==='D'){fs.rmSync(dest,{force:true});delete known[f];continue}
      fs.mkdirSync(path.dirname(dest),{recursive:true})
      fs.writeFileSync(dest,fs.readFileSync(repo+'/'+f))
      known[f]=next
    }
    save(file,{files:known})
    return skipped
  }
  const head=()=>git('rev-parse','refs/heads/main').trim()
  return {repo,head,follow,blocked,occupied,intend,publish}
}
