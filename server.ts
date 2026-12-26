import {execFile} from 'node:child_process'
import {Plugin,Rpc} from '@opencode/plugin'
import path from 'node:path'
import fs from 'node:fs'
import {attach,due,watchCommand} from './feed.mjs'
import {control,engine,home,pulseAll,read} from './state.mjs'
import {createPicks,describeTeam,modelRef,parseModel,startTeam} from './team.mjs'
import {dashboard} from './dashboard.mjs'
const payload={type:'object',properties:{data:{type:'string'}},required:['data'],additionalProperties:false} as const
const rpc=Rpc.define({id:'software-factory',methods:{control:{input:payload,output:payload,errors:{}}},events:{}})
const desktopOpen=()=>new Promise<boolean>(resolve=>execFile('/usr/bin/pgrep',['-f','OpenCode[^/]*\\.app/Contents/MacOS/'],{timeout:3000},error=>resolve(!error)))
export default Plugin.define({
  id:'software-factory',
  async setup(ctx){
    const dir=ctx.location.directory
    let panel:Awaited<ReturnType<typeof dashboard>>|undefined
    const open=async(model?:string,focus?:string)=>{
      panel?.close()
      panel=await dashboard(dir,model,focus)
      return {url:panel.url}
    }
    // Started projects keep running while Desktop is open, even with no dashboard.
    const owner='desktop:'+process.pid
    let busy=false
    // Shared by every project instance of this plugin in the server process.
    const streams:Set<string>=(globalThis as any)[Symbol.for('software-factory.streams')]??=new Set()
    const stream=(project:string)=>{
      const root=home(project),sessionID=streams.has(root)?undefined:due(root)
      if(!sessionID)return
      streams.add(root)
      // Returns when the block ends. The plugin context has no session shell call.
      execFile(read(engine+'/runtime.json').cli,['api','post','/api/session/'+sessionID+'/shell','--data',JSON.stringify({command:watchCommand(root)})],{cwd:engine},async error=>{
        streams.delete(root)
        // Stop streaming to a chat that was deleted.
        if(error&&!await ctx.session.get({sessionID}).catch(()=>undefined))fs.rmSync(root+'/chat.json',{force:true})
      })
    }
    const supervise=setInterval(async()=>{
      if(busy)return
      busy=true
      try{if(await desktopOpen())for(const project of pulseAll(owner))stream(project)}catch(e){console.error('Software Factory supervisor',e)}finally{busy=false}
    },3000)
    supervise.unref?.()
    // The label shows in the chat at once. The model only repeats the result.
    const say=(sessionID:string,label:string,text:string)=>ctx.session.synthetic({sessionID,description:label,
      text:'Result of a Software Factory command. A separate background team does the work. Tell me this result in a few short lines. Do not use tools, open anything or start working on the focus yourself.\n\n'+text})
    const picks=createPicks()
    const catalog=async():Promise<any[]>=>{
      const models:any=await ctx.model.list().catch(()=>undefined)
      return Array.isArray(models)?models:models?.data||[]
    }
    const checked=async(m:any)=>{
      const info=(await catalog()).find(x=>x.providerID===m.providerID&&x.id===m.id)
      if(info&&!info.capabilities.input.includes('image'))throw Error('The team reviews screenshots, but '+modelRef(m)+' cannot read images. Pick another model, then run /qa-live again')
      return modelRef(m)
    }
    const known=async(sessionID:string)=>{
      const saved=(await ctx.session.get({sessionID})).model
      if(saved)return checked(saved)
      const picked=await picks.find(sessionID)
      if(!picked)return
      const m=parseModel(picked),ref=await checked(m)
      await ctx.session.switchModel({sessionID,model:m})
      return ref
    }
    // Asks in the chat instead of guessing which model may spend money.
    const askModel=async(sessionID:string)=>{
      const usable=(await catalog()).filter(x=>x.enabled!==false&&x.capabilities?.input?.includes('image'))
      const recent:any=await ctx.session.list({limit:60}).catch(()=>undefined)
      const refs=[...new Set<string>([...(recent?.data||[]).filter((x:any)=>x.model&&!x.agent?.startsWith('factory-')).map((x:any)=>modelRef(x.model)),...usable.map(modelRef)])]
        .filter(r=>{const m=parseModel(r);return usable.some(x=>x.providerID===m.providerID&&x.id===m.id)})
      if(!refs.length)throw Error('No model that can read images is available')
      const form=await ctx.session.form.create({sessionID,title:'Which model should the QA team use?',fields:[{key:'model',type:'string',title:'Model',description:'Recently used models come first. You can also type provider/model#effort.',required:true,custom:true,options:refs.map(r=>({value:r,label:r}))}]})
      for(let i=0;i<1800;i++){
        await new Promise(r=>setTimeout(r,1000))
        const {state}:any=await ctx.session.form.get({sessionID,formID:form.id})
        if(state.status==='cancelled')return
        if(state.status!=='answered')continue
        const m=parseModel(state.answer.model),ref=await checked(m)
        await ctx.session.switchModel({sessionID,model:m})
        return ref
      }
    }
    const command=(name:string,description:string,run:(sessionID:string,text:string)=>Promise<[string,string]|undefined>|[string,string])=>({name,description,
      execute:async({sessionID,prompt}:{sessionID:string,prompt:{text?:string}})=>{
        let reply:[string,string]|undefined
        try{reply=await run(sessionID,prompt.text?.trim()||'')}
        catch(e){const message=e instanceof Error?e.message:String(e);reply=['QA team: '+message,'The command failed. '+message]}
        if(reply)await say(sessionID,...reply)
      }})
    await ctx.command.transform(editor=>{
      editor.add(command('qa-live','Start the whole QA team on a focus, e.g. /qa-live chat must work without errors',async(sessionID,focus)=>{
        const begin=async(model?:string):Promise<[string,string]>=>{
          const r=await startTeam(dir,{model,focus,owner})
          attach(home(dir),sessionID)
          const project=path.basename(dir)
          const title={started:'QA team started',restarted:'QA team restarted with the new focus',resumed:'QA team resumed',running:'QA team is already running'}[r.result]
          return [title+' in '+project+' · '+r.model+' · '+r.focus,title+' in the project '+project+' ('+dir+').\nFocus: '+r.focus+'\nModel: '+r.model+'\nIt works in the background while OpenCode Desktop is open, with no limit on model calls. Its progress appears live in this chat. /qa-status shows progress. /qa-stop ends it.']
        }
        if(!focus)return begin()
        const model=await known(sessionID)
        if(model)return begin(model)
        // Answering can take a while, so the command itself does not wait.
        void askModel(sessionID).then(async m=>{if(m)await say(sessionID,...await begin(m))}).catch(e=>say(sessionID,'QA team: '+(e?.message||e),'The command failed. '+(e?.message||e))).catch(e=>console.error('Software Factory',e))
      }))
      editor.add(command('qa-status','Show what the QA team is doing and what it fixed',()=>['QA team status',describeTeam(dir)]))
      editor.add(command('qa-stop','Stop the QA team in this project',()=>{
        control(dir,{action:'stop'})
        return ['QA team stopped','Stopped. Verified fixes stay on their branch.\n'+describeTeam(dir)]
      }))
    })
    await ctx.rpc.register(rpc,{control:async message=>{
      try{
        if(!message||typeof message!=='object'||!('data' in message)||typeof message.data!=='string')throw Error('Missing control data')
        const input=JSON.parse(message.data)
        if(input.action==='pick'){parseModel(input.model);picks.set(input.session,input.model);return {data:'{}'}}
        if(input.action==='picks')return {data:JSON.stringify(picks.list())}
        return {data:JSON.stringify(input.action==='dashboard'?await open(input.model,input.focus):control(dir,input))}
      }catch(e){return {data:JSON.stringify({error:String(e)})}}
    }})
    return ()=>{clearInterval(supervise);panel?.close()}
  }
})
