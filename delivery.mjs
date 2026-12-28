import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {hash,read,save} from './state.mjs'
import {shareable} from './workspace.mjs'

// Verified work is committed to a private branch in its own worktree. The
// person's checkout only ever moves forward, after the merged result passes.
const quiet=['-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','merge.conflictStyle=diff3','-c','rerere.enabled=false']
function git(cwd,args,{ok=[0],input}={}){
  const env={...process.env,GIT_TERMINAL_PROMPT:'0',GIT_EDITOR:'true'}
  for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE'])delete env[k]
  const r=spawnSync('/usr/bin/git',[...quiet,...args],{cwd,encoding:'utf8',maxBuffer:256e6,input,env})
  if(!ok.includes(r.status))throw Error('git '+args[0]+': '+(r.stderr||r.stdout||'').trim().slice(0,400))
  return {code:r.status,out:r.stdout}
}
const line=(cwd,...args)=>git(cwd,args).out.trim()
export function supported(dir,profile={}){
  if(profile.deliver===false)return false
  const top=spawnSync('/usr/bin/git',['-C',dir,'rev-parse','--show-toplevel','--verify','HEAD'],{encoding:'utf8'})
  // Any other folder is served through a private mirror.
  return top.status===0&&fs.realpathSync(top.stdout.split('\n')[0])===fs.realpathSync(dir)
}
const slug=s=>(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40).replace(/-$/,'')||'improvements'
export function openDelivery({root,dir,profile,session=1}){
  const file=root+'/delivery.json',tree=root+'/worktree'
  const store=()=>read(file)
  const put=x=>save(file,{...store(),...x})
  const tip=ref=>line(dir,'rev-parse','--verify',ref+'^{commit}')
  function target(){
    if(profile.target)return profile.target
    const name=git(dir,['symbolic-ref','--quiet','--short','HEAD'],{ok:[0,1]}).out.trim()
    if(name&&!name.startsWith('factory/'))return name
    for(const b of ['main','master'])if(!git(dir,['rev-parse','--verify','--quiet','refs/heads/'+b],{ok:[0,1]}).code)return b
    throw Error('Check out the branch that should receive the verified fixes')
  }
  const branchExists=b=>!git(dir,['rev-parse','--verify','--quiet','refs/heads/'+b],{ok:[0,1]}).code
  function begin(){
    const to=target()
    let n=1,branch
    do branch='factory/'+slug(profile.focus)+(session>1?'-session-'+session:'')+(n>1?'-'+n:'');while(branchExists(branch)&&n++)
    if(fs.existsSync(tree+'/.git'))git(tree,['switch','--quiet','-c',branch,to])
    else{git(dir,['worktree','prune']);git(dir,['worktree','add','--quiet','-b',branch,tree,to])}
    put({branch,target:to,focus:profile.focus,commits:0,waiting:undefined})
  }
  function prepare(){
    const s=store()
    const usable=s.branch&&branchExists(s.branch)&&fs.existsSync(tree+'/.git')
    if(!usable)begin()
    else{
      // Unfinished edits from an interrupted round are disposable. Commits are not.
      git(tree,['merge','--abort'],{ok:[0,1,128]})
      git(tree,['reset','--hard','--quiet']);git(tree,['clean','-fdq'])
      if(line(tree,'branch','--show-current')!==s.branch)git(tree,['switch','--quiet',s.branch])
      if(!pending()&&(s.focus!==profile.focus||s.target!==target()||!s.branch.startsWith('factory/')))begin()
    }
    return tree
  }
  const pending=()=>{const s=store();return s.branch?Number(line(dir,'rev-list','--count','--no-merges','--cherry-pick','--right-only','refs/heads/'+s.target+'...refs/heads/'+s.branch)):0}
  const behind=()=>{const s=store();return git(dir,['merge-base','--is-ancestor','refs/heads/'+s.target,'refs/heads/'+s.branch],{ok:[0,1]}).code===1}
  function commit(message,files){
    git(tree,['add','--',...files])
    if(!git(tree,['diff','--cached','--quiet'],{ok:[0,1]}).code)return null
    git(tree,['commit','--quiet','--no-verify','--author','Software Factory <software-factory@localhost>','-F','-'],{input:message})
    put({commits:(store().commits||0)+1})
    return tip('refs/heads/'+store().branch)
  }
  function apply(patch,message,files){
    git(tree,['apply','--index','--',patch])
    return commit(message,files)
  }
  // Conflict markers become numbered blocks, so an agent only rewrites the overlap.
  function blocks(text){
    const out=[],re=/^<<<<<<< [^\n]*\n([\s\S]*?)^\|\|\|\|\|\|\| [^\n]*\n([\s\S]*?)^=======\r?\n([\s\S]*?)^>>>>>>> [^\n]*(?:\n|$)/gm
    for(const m of text.matchAll(re)){
      const start=m.index
      out.push({id:out.length,start,end:start+m[0].length,fix:m[1],original:m[2],current:m[3],before:text.slice(Math.max(0,start-1500),start),after:text.slice(start+m[0].length,start+m[0].length+1500)})
    }
    return out
  }
  const fill=(text,list,choose)=>{
    let out='',at=0
    for(const b of list){out+=text.slice(at,b.start)+choose(b);at=b.end}
    return out+text.slice(at)
  }
  // Brings the target branch into the fix branch. `check` must pass before it is
  // kept. Without a way to combine both, `replan` hears which commits are lost.
  async function sync({ask,note,check,replan}){
    if(!behind())return {changed:false}
    const s=store(),original=tip('refs/heads/'+s.branch),goal=tip('refs/heads/'+s.target)
    if(!pending()){git(tree,['reset','--hard','--quiet',goal]);return {changed:true,conflicts:[],dropped:[]}}
    const log=line(dir,'log','--format=%s%n%b','--no-merges','refs/heads/'+s.target+'..refs/heads/'+s.branch).slice(0,8000)
    let feedback,dropped=[]
    for(let attempt=0;attempt<3;attempt++){
      git(tree,['merge','--abort'],{ok:[0,1,128]});git(tree,['reset','--hard','--quiet',original])
      const merged=git(tree,['merge','--no-commit','--no-ff',goal],{ok:[0,1]})
      const files=[...new Set(git(tree,['ls-files','-u','-z']).out.split('\0').filter(Boolean).map(x=>x.slice(x.indexOf('\t')+1)))]
      if(merged.code&&!files.length)throw Error('Could not merge '+s.target+' into '+s.branch)
      dropped=[]
      try{
        for(const f of files){
          const at=tree+'/'+f,exists=n=>!git(tree,['cat-file','-e',':'+n+':'+f],{ok:[0,1,128]}).code
          if(!exists(3)){dropped.push(f);git(tree,['rm','--quiet','--force','--',f]);continue}
          const text=exists(2)&&fs.existsSync(at)?fs.readFileSync(at,'utf8'):''
          const list=blocks(text)
          if(!list.length||text.includes('\0')||!shareable(f,text)){dropped.push(f);git(tree,['checkout','--theirs','--',f]);git(tree,['add','--',f]);continue}
          note('Resolving conflict',f+' · '+list.length+(list.length>1?' overlaps':' overlap'))
          const reply=await ask('builder','Two correct changes overlap in one file. Return {"blocks":[{"id":0,"text":"complete replacement for that block"}],"reason":"..."} with one entry per block. "current" is the newest project code and must keep its behavior. "fix" contains a verified repair described in verifiedFixes. Combine both intentions. Text replaces the block between before and after exactly, so do not repeat those lines. No conflict markers.',{file:f,verifiedFixes:log,blocks:list.map(({id,fix,original,current,before,after})=>({id,fix,original,current,before,after})),feedback})
          const by=new Map((Array.isArray(reply.blocks)?reply.blocks:[]).map(b=>[b.id,b.text]))
          if(list.some(b=>typeof by.get(b.id)!=='string'))throw Error('Return every conflict block in '+f)
          const result=fill(text,list,b=>{const x=by.get(b.id);return x&&!x.endsWith('\n')?x+'\n':x})
          if(/^(<{7}|\|{7}|>{7}) /m.test(result))throw Error('Conflict markers remain in '+f)
          fs.writeFileSync(at,result);git(tree,['add','--',f])
        }
        await check(tree,{conflicts:files,dropped})
        git(tree,['commit','--quiet','--no-verify','--author','Software Factory <software-factory@localhost>','-m','Merge '+s.target+' into '+s.branch+(files.length?'\n\nResolved overlapping changes in '+files.join(', '):'')])
        return {changed:true,conflicts:files,dropped}
      }catch(e){
        git(tree,['merge','--abort'],{ok:[0,1,128]});git(tree,['reset','--hard','--quiet',original])
        // Without a model nothing is known about the changes, so they stay as they are.
        if(e.provider||/^Cancelled|Provider unavailable/.test(e.message))throw e
        feedback=e.message.slice(0,1500)
        note('Revising','Merge check failed. Trying another resolution · '+feedback.slice(0,200))
      }
    }
    return replay(goal,original,{note,check,replan})
  }
  // The newest project code wins. Each commit goes on top of it as a whole or not
  // at all, so nothing half finished stays behind. The branch moves at the end.
  async function replay(goal,original,{note,check,replan}){
    const s=store(),all=line(dir,'rev-list','--reverse','--topo-order','--no-merges','--cherry-pick','--right-only',goal+'...'+original).split('\n').filter(Boolean)
    const to=commit=>{git(tree,['reset','--hard','--quiet']);git(tree,['switch','--quiet','--detach',commit])}
    let lost=[],moved={}
    note('Resolving conflict','The changes could not be combined. Keeping those that fit the newest code')
    try{
      to(goal)
      for(const c of all){
        if(git(tree,['cherry-pick','--no-commit',c],{ok:[0,1]}).code){lost.push(c);git(tree,['reset','--hard','--quiet']);continue}
        if(git(tree,['diff','--cached','--quiet'],{ok:[0,1]}).code)git(tree,['commit','--quiet','--no-verify','-C',c])
        moved[c]=line(tree,'rev-parse','HEAD')
      }
      const kept=line(tree,'rev-parse','HEAD'),onGoal=async fn=>{to(goal);try{return await fn()}finally{to(kept)}}
      if(kept!==goal)try{await check(tree,{conflicts:[],dropped:[],last:{lost,onGoal}})}
      catch(e){
        if(e.provider||/^Cancelled|Provider unavailable/.test(e.message))throw e
        note('Revising','The remaining changes do not work without the others. '+e.message.slice(0,200))
        lost=all;moved={};to(goal)
      }
      replan?.(lost,moved)
      git(tree,['switch','--quiet','-C',s.branch])
      return {changed:true,conflicts:[],dropped:[],lost,moved}
    }catch(e){git(tree,['reset','--hard','--quiet']);git(tree,['switch','--quiet','-C',s.branch,original]);throw e}
  }
  // Moves the target branch forward to the checked commit. Never rewrites it.
  function finish(checked){
    const s=store(),from=tip('refs/heads/'+s.target)
    if(checked!==tip('refs/heads/'+s.branch))throw Error('The fix branch changed after its final check')
    if(behind())return {merged:false,retry:true}
    const list=line(dir,'worktree','list','--porcelain').split('\n\n')
    const holder=list.find(x=>x.split('\n').includes('branch refs/heads/'+s.target))?.split('\n')[0].slice('worktree '.length)
    if(holder&&fs.existsSync(holder)){
      const r=git(holder,['merge','--ff-only','--quiet',checked],{ok:[0,1,2,128]})
      if(r.code){
        const waiting='Fixes are ready on '+s.branch+'. Uncommitted edits in '+holder+' overlap them. Commit those edits and the merge retries by itself.'
        put({waiting});return {merged:false,waiting}
      }
    }else git(dir,['update-ref','-m','Software Factory verified merge','refs/heads/'+s.target,checked,from])
    const done={utc:new Date().toISOString(),branch:s.branch,target:s.target,from,to:checked,commits:s.commits}
    put({waiting:undefined,merges:[...(s.merges||[]),done].slice(-30)})
    begin()
    return {merged:true,...done}
  }
  return {tree,store,prepare,pending,behind,commit,apply,sync,finish,head:()=>tip('refs/heads/'+store().branch),
    diff:()=>{const s=store();return git(dir,['diff','--no-ext-diff','refs/heads/'+s.target+'...refs/heads/'+s.branch]).out}}
}
export function removeWorktree(root,dir){
  const tree=root+'/worktree'
  if(fs.existsSync(tree))git(dir,['worktree','remove','--force',tree],{ok:[0,128]})
}
