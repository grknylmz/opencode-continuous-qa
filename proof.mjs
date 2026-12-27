import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {hash,save,spread} from './state.mjs'
import {clone} from './workspace.mjs'

// Diff the verified parent against the proposed step. Split even a single broad
// replacement into independent changed regions before testing necessity.
export function regions(parent,trial,edits){
  const chunks=[]
  for(const file of new Set(edits.map(e=>e.file))){
    const a=parent+'/'+file,b=trial+'/'+file
    let diff
    try{execFileSync('/usr/bin/git',['diff','--no-index','--no-ext-diff','-U0','--',a,b],{stdio:'pipe'});continue}
    catch(e){if(e.status!==1)throw e;diff=e.stdout.toString()}
    const lines=f=>fs.readFileSync(f,'utf8').match(/[^\n]*\n|[^\n]+$/g)||[]
    const before=lines(a),after=lines(b)
    for(const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)){
      const n=Number(m[2]??1),k=Number(m[4]??1)
      const start=Number(m[1])-(n?1:0),end=Number(m[3])-(k?1:0)
      chunks.push({file,line:start+1,restore:dest=>{
        const partial=after.slice()
        partial.splice(end,k,...before.slice(start,start+n))
        fs.writeFileSync(dest+'/'+file,partial.join(''))
      }})
    }
  }
  if(!chunks.length||chunks.length>30)throw Error('Propose a smaller, focused change')
  return chunks
}
export async function prove({role,run,parent,trial,edits,first,suiteFailed,baselineSuite,tests,play,existing,measure,prior,next,gains,trim=false,lanes=[undefined]}){
  const chunks=regions(parent,trial,edits)
  // Only replays can run side by side. Measurements and the project tests share one place.
  const replays=role==='builder'&&!suiteFailed
  let spare
  const proof=await spread(chunks,replays?lanes.length:1,async(chunk,i,lane)=>{
    if(spare!==undefined)return
    const src=chunks.length===1?parent:run+'/scratch-omit-'+i
    try{
      if(src!==parent){await clone(trial,src);chunk.restore(src)}
      const record={file:chunk.file,line:chunk.line}
      if(role==='builder'){
        let result
        // Leaving out an import or a helper can stop the whole page. That also
        // shows the region is needed, unless the environment itself failed.
        try{result=suiteFailed?(src===parent?baselineSuite:await existing(src)):(src===parent?first:await play(src,tests[0],'omit-'+i,false,lanes[lane]))}
        catch(e){
          if(e.provider||/readiness|Cancelled/.test(e.message))throw e
          result={ok:false,coupled:true,problem:e.message.slice(0,300)}
        }
        const needed=suiteFailed?result.status==='failed'||result.coupled:result.ok===false||result.errors>(first?.errors||0)
        if(!needed&&trim&&src!==parent){
          if(spare===undefined||i<spare)spare=i
          return record
        }
        if(!needed)
          throw Error('Remove unrelated change at '+chunk.file+':'+chunk.line+'. The reproduced failure does not require it.')
        record.failure={...result,page:undefined}
      }else{
        let without=src===parent?prior:(await measure(src,'omit-'+i)).metrics
        // A helper extraction may span non-adjacent lines. A broken half of the
        // extraction cannot serve as its own baseline. Omit the full module instead.
        // Removing a deferred load can also run the optimized script before
        // its target exists. Require an actual lost blocking-script gain.
        if(role==='performance'&&without.parseFailures===prior.parseFailures&&without.mobileErrors>prior.mobileErrors&&gains.includes('blockingScripts')&&without.blockingScripts>next.blockingScripts){
          record.coupled='script timing'
        }else if(without.mobileErrors>prior.mobileErrors||without.parseFailures>prior.parseFailures){
          if(role!=='architect'||chunks.filter(c=>c.file===chunk.file).length===1)throw Error('Make each measured edit independently testable')
          fs.copyFileSync(parent+'/'+chunk.file,src+'/'+chunk.file)
          record.coupled='module'
          without=(await measure(src,'omit-module-'+i)).metrics
          if(without.mobileErrors>prior.mobileErrors||without.parseFailures>prior.parseFailures)throw Error('Could not isolate refactor')
        }
        const lost=gains.filter(k=>without[k]>next[k]+(k==='benchmark'?next[k]*.05:0))
        if(!lost.length&&trim&&!record.coupled&&src!==parent){
          if(spare===undefined||i<spare)spare=i
          return record
        }
        if(!lost.length)throw Error('Remove change at '+chunk.file+':'+chunk.line+' without an independent measured gain.')
        record.gains=lost
        record.without=without
      }
      return record
    }finally{if(src!==parent)fs.rmSync(src,{recursive:true,force:true})}
  })
  if(spare!==undefined){
    chunks[spare].restore(trial)
    return {removed:proof[spare]}
  }
  save(run+'/proof.json',proof)
  return {proof,proofHash:hash(JSON.stringify(proof))}
}
