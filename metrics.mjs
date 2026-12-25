import fs from 'node:fs'
import path from 'node:path'
import {parse} from '@babel/parser'
import {editable} from './workspace.mjs'

const lanes={
  architect:['duplicateBodies','complexityExcess','cyclicModules'],
  ux:['unnamedControls','smallTargets','overflowPixels'],
  performance:['blockingScripts','replacementWrites','scriptBytes','benchmark']
}
export function targets(role,metrics){
  return lanes[role].filter(k=>metrics[k]>=(k==='scriptBytes'?1024:1)||k==='benchmark'&&metrics[k]>0)
}
export function guard(before,after,role){
  for(const [key,n] of Object.entries(before)){
    if(!Number.isFinite(after[key])||after[key]<0)throw Error('Missing measurement '+key)
    const tolerance=key==='benchmark'?n*.05:key==='scriptBytes'?Math.max(256,n*.01):0
    if(after[key]>n+tolerance)throw Error('Regression in '+key+' ('+n+' → '+after[key]+')')
  }
  if(!role||role==='fixer')return []
  const gains=targets(role,before).filter(k=>{
    const minimum=k==='scriptBytes'?Math.max(1024,before[k]*.05):k==='benchmark'?before[k]*.1:1
    return before[k]-after[k]>=minimum
  })
  if(!gains.length)throw Error('No measurable '+role+' improvement')
  return gains
}

// Parse product modules only. Strip comments and whitespace via token locations.
export function architecture(folder,files){
  const bodies=new Map(),edges=new Map(),hints=[],m={duplicateBodies:0,complexityExcess:0,cyclicModules:0,parseFailures:0}
  const extensions=['.js','.mjs','.cjs','.ts','.tsx','.jsx']
  for(const f of Object.keys(files)){
    if(!editable(f)||!extensions.includes(path.extname(f))||fs.statSync(folder+'/'+f).size>500000)continue
    const code=fs.readFileSync(folder+'/'+f,'utf8')
    let ast
    try{ast=parse(code,{sourceType:'unambiguous',tokens:true,plugins:[...(f.endsWith('ts')||f.endsWith('tsx')?['typescript']:[]),...(!f.endsWith('.ts')?['jsx']:[]),'decorators-legacy']})}
    catch{m.parseFailures++;continue}
    const deps=[]
    for(const node of ast.program.body){
      const spec=node.source?.value
      if(!spec?.startsWith('.')||node.importKind==='type'||node.exportKind==='type')continue
      const root=path.join(path.dirname(f),spec)
      const found=[root,...extensions.flatMap(x=>[root+x,root+'/index'+x])].find(x=>Object.hasOwn(files,x))
      if(found)deps.push(found)
    }
    edges.set(f,deps)
    const tokens=ast.tokens.filter(x=>typeof x.type!=='string')
    function walk(node,fn){
      if(!node?.type)return
      const isFn=['FunctionDeclaration','FunctionExpression','ArrowFunctionExpression','ClassMethod','ObjectMethod'].includes(node.type)
      if(isFn){
        fn={branches:0,where:f+':'+node.loc.start.line}
        const b=node.body
        let l=0,r=tokens.length
        while(l<r){const i=(l+r)>>1;if(tokens[i].start<b.start)l=i+1;else r=i}
        const text=[]
        for(;l<tokens.length&&tokens[l].end<=b.end;l++)text.push(code.slice(tokens[l].start,tokens[l].end))
        if(text.length>=12){
          const key=JSON.stringify(text)
          if(bodies.has(key)){m.duplicateBodies++;hints.push('Same function body in '+bodies.get(key)+' and '+fn.where)}
          else bodies.set(key,fn.where)
        }
      }
      if(fn&&/^(IfStatement|For.*Statement|WhileStatement|DoWhileStatement|SwitchCase|ConditionalExpression|CatchClause|LogicalExpression)$/.test(node.type))fn.branches++
      for(const v of Object.values(node)){
        if(Array.isArray(v)){for(const child of v)walk(child,fn)}
        else if(v?.type)walk(v,fn)
      }
      if(isFn&&fn.branches>8){m.complexityExcess+=fn.branches-8;hints.push(fn.branches+' branches at '+fn.where)}
    }
    walk(ast.program)
  }
  // Strongly connected components of local imports.
  const seen=new Map(),low=new Map(),stack=[],active=new Set()
  function visit(f){
    seen.set(f,seen.size);low.set(f,seen.get(f));stack.push(f);active.add(f)
    for(const to of edges.get(f)||[]){
      if(!seen.has(to)){visit(to);low.set(f,Math.min(low.get(f),low.get(to)))}
      else if(active.has(to))low.set(f,Math.min(low.get(f),seen.get(to)))
    }
    if(low.get(f)!==seen.get(f))return
    const group=[]
    do{const item=stack.pop();active.delete(item);group.push(item)}while(group.at(-1)!==f)
    if(group.length>1||edges.get(f)?.includes(f)){m.cyclicModules+=group.length;hints.push('Import cycle involving '+group.join(', '))}
  }
  for(const f of edges.keys())if(!seen.has(f))visit(f)
  return {metrics:m,hints:hints.slice(0,20)}
}

export async function audit(browser,h,image){
  const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:false})
  try{
    await c.route('**/*',r=>new URL(r.request().url()).origin===h.origin?r.continue():r.abort())
    const page=await c.newPage()
    let errors=0
    page.on('pageerror',()=>errors++)
    await page.addInitScript(()=>{
      let count=0
      const observer=new MutationObserver(records=>{for(const r of records)if(r.removedNodes.length&&r.addedNodes.length)count++})
      observer.observe(document,{subtree:true,attributes:true,childList:true,characterData:true})
      addEventListener('load',()=>{observer.disconnect();window.__qaCount=count},{once:true})
    })
    const response=await page.goto(h.url,{timeout:16000})
    if(!response?.ok())throw Error('Mobile preview failed')
    await page.waitForTimeout(300)
    const out=await page.evaluate(()=>{
      const controls=[...document.querySelectorAll('button,a[href],input,select,textarea,[role=button]')].filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility==='visible')
      const scripts=[...document.scripts].filter(s=>s.src&&!s.async&&!s.defer&&(!s.type||/javascript$/.test(s.type))&&s.closest('head'))
      const assets=performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script')
      const small=controls.filter(e=>{const b=e.getBoundingClientRect();return b.width<24||b.height<24})
      const overflow=[]
      if(document.documentElement.scrollWidth>innerWidth)for(const e of document.body.querySelectorAll('*')){
        const box=e.getBoundingClientRect()
        if(box.left>=0&&box.right<=innerWidth+0.5)continue
        const css=getComputedStyle(e)
        overflow.push({element:e.outerHTML.split('>')[0].slice(0,120),viewport:innerWidth,left:box.left,right:box.right,width:box.width,marginLeft:css.marginLeft,marginRight:css.marginRight,boxSizing:css.boxSizing})
        if(overflow.length>=6)break
      }
      return {metrics:{smallTargets:small.length,overflowPixels:Math.max(0,document.documentElement.scrollWidth-innerWidth),
        blockingScripts:scripts.length,scriptBytes:assets.reduce((n,r)=>n+r.encodedBodySize,0),replacementWrites:window.__qaCount||0},
        hints:[...scripts,...small].map(e=>e.outerHTML.slice(0,160)).slice(0,10),overflow,controls:controls.length,
        timing:{domReadyMs:performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd}}
    })
    let unnamed=0
    for(const role of ['button','textbox','spinbutton','combobox','link','checkbox','radio','slider','searchbox'])unnamed+=await page.getByRole(role,{name:'',exact:true}).count()
    out.metrics.unnamedControls=unnamed
    out.metrics.mobileErrors=errors
    await page.screenshot({path:image,animations:'disabled',timeout:6000})
    out.hints.push(...out.overflow.map(x=>JSON.stringify(x)))
    delete out.overflow
    return out
  }finally{await c.close()}
}
