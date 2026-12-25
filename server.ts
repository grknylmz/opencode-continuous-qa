import {Plugin,Rpc} from '@opencode/plugin'
import {control} from './state.mjs'
import {dashboard} from './dashboard.mjs'
const payload={type:'object',properties:{data:{type:'string'}},required:['data'],additionalProperties:false} as const
const rpc=Rpc.define({id:'continuous-qa',methods:{control:{input:payload,output:payload,errors:{}}},events:{}})
export default Plugin.define({
  id:'continuous-qa',
  async setup(ctx){
    const dir=ctx.location.directory
    let panel:Awaited<ReturnType<typeof dashboard>>|undefined
    const open=async(model?:string)=>{
      panel?.close()
      panel=await dashboard(dir,model)
      return {url:panel.url}
    }
    await ctx.command.transform(editor=>editor.add({
      name:'qa-live',description:'Open the engineering team and QA dashboard in the Desktop browser',
      execute:async({sessionID})=>{
        const session=await ctx.session.get({sessionID})
        const m=session.model
        const {url}=await open(m?m.providerID+'/'+m.id:undefined)
        await ctx.session.prompt({sessionID,text:'Open the local Continuous QA dashboard in a new visible tab of the built-in OpenCode Desktop browser using only tools.browser.tabs.open with focus true. URL '+url+' . Leave both Start buttons to me. Do not read project files, run shell commands, or use an external browser. If the browser tool is unavailable, give me the URL.'})
      }
    }))
    await ctx.rpc.register(rpc,{control:async message=>{
      try{
        if(!message||typeof message!=='object'||!('data' in message)||typeof message.data!=='string')throw Error('Missing control data')
        const input=JSON.parse(message.data)
        return {data:JSON.stringify(input.action==='dashboard'?await open(input.model):control(dir,input))}
      }catch(e){return {data:JSON.stringify({error:String(e)})}}
    }})
    return ()=>panel?.close()
  }
})
