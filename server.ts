import {execFile} from 'node:child_process'
import {Plugin,Rpc} from '@opencode/plugin'
import {control,pulseAll} from './state.mjs'
import {describeTeam,startTeam} from './team.mjs'
import {dashboard} from './dashboard.mjs'
const payload={type:'object',properties:{data:{type:'string'}},required:['data'],additionalProperties:false} as const
const rpc=Rpc.define({id:'continuous-qa',methods:{control:{input:payload,output:payload,errors:{}}},events:{}})
const desktopOpen=()=>new Promise<boolean>(resolve=>execFile('/usr/bin/pgrep',['-f','OpenCode[^/]*\\.app/Contents/MacOS/'],{timeout:3000},error=>resolve(!error)))
export default Plugin.define({
  id:'continuous-qa',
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
    const supervise=setInterval(async()=>{
      if(busy)return
      busy=true
      try{if(await desktopOpen())pulseAll(owner)}catch(e){console.error('Continuous QA supervisor',e)}finally{busy=false}
    },3000)
    supervise.unref?.()
    // The label shows in the chat at once. The model only repeats the result.
    const say=(sessionID:string,label:string,text:string)=>ctx.session.synthetic({sessionID,description:label,
      text:'Result of a Continuous QA command. A separate background team does the work. Tell me this result in a few short lines. Do not use tools, open anything or start working on the focus yourself.\n\n'+text})
    const sessionModel=async(sessionID:string)=>{
      const m=(await ctx.session.get({sessionID})).model
      if(!m)throw Error('Pick a model in this session, then run /qa-live again')
      const models:any=await ctx.model.list().catch(()=>undefined)
      const list=Array.isArray(models)?models:models?.data
      const info=Array.isArray(list)?list.find((x:any)=>x.providerID===m.providerID&&x.id===m.id):undefined
      if(info&&!info.capabilities.input.includes('image'))throw Error('The team reviews screenshots, but this session\'s model cannot read images. Pick another model, then run /qa-live again')
      return m.providerID+'/'+m.id+(m.variant?'#'+m.variant:'')
    }
    const command=(name:string,description:string,run:(sessionID:string,text:string)=>Promise<[string,string]>|[string,string])=>({name,description,
      execute:async({sessionID,prompt}:{sessionID:string,prompt:{text?:string}})=>{
        let reply:[string,string]
        try{reply=await run(sessionID,prompt.text?.trim()||'')}
        catch(e){const message=e instanceof Error?e.message:String(e);reply=['QA team: '+message,'The command failed. '+message]}
        await say(sessionID,...reply)
      }})
    await ctx.command.transform(editor=>{
      editor.add(command('qa-live','Start the whole QA team on a focus, e.g. /qa-live chat must work without errors',async(sessionID,focus)=>{
        const r=await startTeam(dir,{model:focus?await sessionModel(sessionID):undefined,focus,owner})
        const title={started:'QA team started',restarted:'QA team restarted with the new focus',resumed:'QA team resumed',running:'QA team is already running'}[r.result]
        return [title+' · '+r.focus,title+'.\nFocus: '+r.focus+'\nModel: '+r.model+'\nIt works in the background while OpenCode Desktop is open, with no limit on model calls. /qa-status shows progress. /qa-stop ends it.']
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
        return {data:JSON.stringify(input.action==='dashboard'?await open(input.model,input.focus):control(dir,input))}
      }catch(e){return {data:JSON.stringify({error:String(e)})}}
    }})
    return ()=>{clearInterval(supervise);panel?.close()}
  }
})
