import {execFile} from 'node:child_process'
import {Plugin,Rpc} from '@opencode/plugin'
import {control,pulseAll} from './state.mjs'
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
    await ctx.command.transform(editor=>editor.add({
      name:'qa-live',description:'Start the engineering team with this session\'s model. Add what it should focus on.',
      execute:async({sessionID,prompt})=>{
        const session=await ctx.session.get({sessionID})
        const m=session.model
        const models=m?await ctx.model.list().catch(()=>undefined):undefined
        const list=Array.isArray(models)?models:(models as any)?.data
        const info=m&&Array.isArray(list)?list.find((x:any)=>x.providerID===m.providerID&&x.id===m.id):undefined
        const blind=info&&!info.capabilities.input.includes('image')
        const id=m&&!blind?m.providerID+'/'+m.id+(m.variant?'#'+m.variant:''):undefined
        const {url}=await open(id,prompt.text?.trim())
        const reason=!m?' This session has no model selected. Tell me to pick one and run /qa-live again.':blind?' The model selected in this session cannot read images, which the team needs. Tell me to pick another one and run /qa-live again.':''
        await ctx.session.prompt({sessionID,text:'Open the local Continuous QA dashboard in a new visible tab of the built-in OpenCode Desktop browser using only tools.browser.tabs.open with focus true. URL '+url+' . Leave the Start buttons to me. Do not read project files, run shell commands, or use an external browser. If the browser tool is unavailable, give me the URL.'+reason})
      }
    }))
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
