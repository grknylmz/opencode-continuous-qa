// OpenCode loads plugins in Bun. This loads the server plugin and its page there.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
if(!process.versions.bun)throw Error('Run this with Bun')
const top=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/factory-bun-'))
try{
  process.env.HOME=top
  assert.ok((await import('../server.ts')).default,'the plugin has no default export')
  const {dashboard}=await import('../dashboard.mjs')
  fs.mkdirSync(top+'/app');fs.writeFileSync(top+'/app/index.html','<h1>Demo</h1>')
  const page=await dashboard(top+'/app')
  const get=async file=>{const r=await fetch(page.url+file);assert.equal(r.status,200,file);return r.text()}
  const key=/KEY="([^"]+)"/.exec(await get(''))[1]
  assert.match(await get('floor.js'),/export (function floor|\{)/)
  await get('web.js')
  const r=await fetch(page.url,{method:'POST',headers:{'X-QA':key,Origin:page.url.slice(0,-1)},body:'{"action":"floor"}'}),floor=await r.json()
  assert.ok(floor.agents,JSON.stringify(floor))
  page.close()
  console.log('The plugin and its page work in Bun '+process.versions.bun)
}finally{fs.rmSync(top,{recursive:true,force:true})}
process.exit(0)
