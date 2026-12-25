import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {hash,save} from './state.mjs'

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
  if(!chunks.length||chunks.length>16)throw Error('Propose a smaller, focused change')
  return chunks
}
export async function prove({role,run,parent,trial,edits,first,suiteFailed,baselineSuite,tests,play,existing,measure,prior,next,gains}){
  const chunks=regions(parent,trial,edits)
  const proof=[]
  for(const [i,chunk] of chunks.entries()){
    const src=chunks.length===1?parent:run+'/scratch-omit'
    try{
      if(src!==parent){fs.cpSync(trial,src,{recursive:true});chunk.restore(src)}
      const record={file:chunk.file,line:chunk.line}
      if(role==='fixer'){
        const result=suiteFailed?(src===parent?baselineSuite:await existing(src)):(src===parent?first:await play(src,tests[0],'omit-'+i))
        if(suiteFailed?result.status!=='failed':result.ok!==false||result.errors||result.invalid)
          throw Error('Remove unrelated change at '+chunk.file+':'+chunk.line+'. The reproduced failure does not require it.')
        record.failure=result
      }else{
        const without=src===parent?prior:(await measure(src,'omit-'+i)).metrics
        if(without.mobileErrors>prior.mobileErrors||without.parseFailures>prior.parseFailures)throw Error('Make each measured edit independently testable')
        const lost=gains.filter(k=>without[k]>next[k]+(k==='benchmark'?next[k]*.05:0))
        if(!lost.length)throw Error('Remove change at '+chunk.file+':'+chunk.line+' without an independent measured gain.')
        record.gains=lost
        record.without=without
      }
      proof.push(record)
    }finally{if(src!==parent)fs.rmSync(src,{recursive:true,force:true})}
  }
  save(run+'/proof.json',proof)
  return {proof,proofHash:hash(JSON.stringify(proof))}
}
