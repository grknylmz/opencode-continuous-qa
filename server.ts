import {execFile} from 'node:child_process'
import {Plugin,Rpc} from '@opencode/plugin'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {attach,due,watchCommand} from './feed.mjs'
import {control,engine,home,inspect,pulseAll,read} from './state.mjs'
import {createPicks,describeTeam,modelRef,parseModel,serverForms,startTeam} from './team.mjs'
import {dashboard} from './dashboard.mjs'
import {add,request} from './backlog.mjs'
import {exported,live,shot,snapshot,watched} from './floor.mjs'
const payload={type:'object',properties:{data:{type:'string'}},required:['data'],additionalProperties:false} as const
const rpc=Rpc.define({id:'software-factory',methods:{control:{input:payload,output:payload,errors:{}}},events:{}})
// Desktop can be the parent of this server. macOS pgrep leaves out its own
// ancestors unless -a is given.
const desktopOpen=()=>new Promise<boolean>(resolve=>execFile('/usr/bin/pgrep',['-af','OpenCode[^/]*\\.app/Contents/MacOS/'],{timeout:3000},error=>resolve(!error)))
export default Plugin.define({
  id:'software-factory',
  async setup(ctx){
    const dir=ctx.location.directory
    let panel:Awaited<ReturnType<typeof dashboard>>|undefined
    const open=async()=>{
      panel?.close()
      panel=await dashboard(dir)
      return {url:panel.url}
    }
    // What agents write appears on the floor while they are still writing.
    const listen=new AbortController(),written=new Map<string,number>()
    void (async()=>{
      try{
        for await(const event of ctx.event.subscribe({types:['session.reasoning.delta','session.text.delta'],signal:listen.signal})){
          const {sessionID,delta}=event.data
          if(!watched.has(sessionID))continue
          if(event.type==='session.reasoning.delta')live.set(sessionID,((written.has(sessionID)?'':live.get(sessionID)||'')+delta).slice(-420))
          else{const n=(written.get(sessionID)||0)+delta.length;written.set(sessionID,n);live.set(sessionID,'Writing the answer · '+n.toLocaleString('en-US')+' characters')}
          if(live.size>60)for(const id of live.keys())if(!watched.has(id)){live.delete(id);written.delete(id)}
        }
      }catch(e){if(!listen.signal.aborted)console.error('Software Factory live view',e)}
    })()
    // The panel reports in while it is open. The chat then only gets results.
    let floorSeen=0,show:{session:string,at:number,view?:string}|undefined
    // Started projects keep running while Desktop is open, even with no dashboard.
    const owner='desktop:'+process.pid
    let busy=false
    // Shared by every project instance of this plugin in the server process.
    const streams:Set<string>=(globalThis as any)[Symbol.for('software-factory.streams')]??=new Set()
    const stream=(project:string)=>{
      const root=home(project),brief=project===dir&&Date.now()-floorSeen<15000,sessionID=streams.has(root)?undefined:due(root,brief)
      if(!sessionID)return
      streams.add(root)
      // Returns when the block ends. The plugin context has no session shell call.
      execFile(read(engine+'/runtime.json').cli,['api','post','/api/session/'+sessionID+'/shell','--data',JSON.stringify({command:watchCommand(root,brief)})],{cwd:engine},async error=>{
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
      text:'Result of a Software Factory command. A separate team of agents does the work in the background. Tell me this result in a few short lines. Do not use tools, open anything or start working on it yourself.\n\n'+text})
    const picks=createPicks()
    const catalog=async():Promise<any[]>=>{
      const models:any=await ctx.model.list().catch(()=>undefined)
      return Array.isArray(models)?models:models?.data||[]
    }
    const checked=async(m:any)=>{
      const info=(await catalog()).find(x=>x.providerID===m.providerID&&x.id===m.id)
      if(info&&!info.capabilities.input.includes('image'))throw Error('The team reviews screenshots, but '+modelRef(m)+' cannot read images. Pick another model, then run /factory again')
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
      const forms:any=ctx.session.form??serverForms(read(engine+'/runtime.json').cli,engine)
      const form=await forms.create({sessionID,title:'Which model should the factory use?',fields:[{key:'model',type:'string',title:'Model',description:'Recently used models come first. You can also type provider/model#effort.',required:true,custom:true,options:refs.map(r=>({value:r,label:r}))}]})
      for(const end=Date.now()+1800000;Date.now()<end;){
        await new Promise(r=>setTimeout(r,1000))
        const {state}:any=await forms.get({sessionID,formID:form.id})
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
        catch(e){const message=e instanceof Error?e.message:String(e);reply=['Software Factory: '+message,'The command failed. '+message]}
        if(reply)await say(sessionID,...reply)
      }})
    await ctx.command.transform(editor=>{
      const status=(sessionID:string):[string,string]=>{
        show={session:sessionID,at:Date.now(),view:'status'}
        return ['Factory status',describeTeam(dir)+'\nThe Status page in the Software Factory panel shows what was done, by which agent, with screenshots.']
      }
      const stop=():[string,string]=>{
        control(dir,{action:'stop'})
        return ['Factory stopped','Stopped. The backlog and everything on the factory branch are kept.\n'+describeTeam(dir)]
      }
      editor.add(command('factory','Start the software factory on a goal, e.g. /factory add CSV export and fix chat errors',async(sessionID,focus)=>{
        // These words alone ask for the other commands. They must never replace the goal.
        if(/^status$/i.test(focus))return status(sessionID)
        if(/^stop$/i.test(focus))return stop()
        const begin=async(model?:string):Promise<[string,string]>=>{
          const r=await startTeam(dir,{model,focus,owner})
          attach(home(dir),sessionID);show={session:sessionID,at:Date.now()}
          const project=path.basename(dir)
          const title={started:'Factory started',restarted:'Factory restarted with the new goal',resumed:'Factory resumed',running:'The factory is already running'}[r.result]
          return [title+' in '+project+' · '+r.model+' · '+r.focus,title+' in the project '+project+' ('+dir+').\nGoal: '+r.focus+'\nModel: '+r.model+'\nThe agents plan a backlog and build it one item at a time while OpenCode Desktop is open. There is no limit on model calls. The Software Factory panel shows every agent live. /factory-add adds an item. /factory-sessions 2 lets two sessions build at the same time. /factory-status shows progress. /factory-stop ends it.']
        }
        if(!focus)return begin()
        const model=await known(sessionID)
        if(model)return begin(model)
        // Answering can take a while, so the command itself does not wait.
        void askModel(sessionID).then(async m=>{if(m)await say(sessionID,...await begin(m))}).catch(e=>say(sessionID,'Software Factory: '+(e?.message||e),'The command failed. '+(e?.message||e))).catch(e=>console.error('Software Factory',e))
      }))
      editor.add(command('factory-add','Add an item to the top of the backlog, e.g. /factory-add search should ignore accents',(_session,text)=>{
        if(!text)throw Error('Describe the item, for example /factory-add search should ignore accents')
        const item=add(home(dir),{detail:text,source:'you',kind:'feature'},true)
        return ['Added #'+item.id+' · '+item.title,'Added to the top of the backlog as #'+item.id+'. The Planner writes its acceptance criteria when its turn comes.\n'+describeTeam(dir)]
      }))
      editor.add(command('factory-sessions','Set how many sessions build at the same time, e.g. /factory-sessions 2',(_session,text)=>{
        if(!/^\d+$/.test(text))throw Error('Choose how many sessions build at the same time, for example /factory-sessions 2. Now it is '+inspect(dir).sessions.count)
        const {count}=control(dir,{action:'sessions',count:Number(text)}).sessions
        return [count===1?'One session':count+' parallel sessions',(count===1?'The factory works with one session. Any other session finishes and ships its current item first.':'Up to '+count+' sessions work on the same goal, each on its own item. A further session starts once the one before it has started, and only if enough memory is free. The project tests run in every session, and model use grows with the number of sessions.')+'\n'+describeTeam(dir)]
      }))
      editor.add(command('factory-status','Show what the factory is doing, and open the record of what was done',status))
      editor.add(command('factory-stop','Stop the factory in this project',stop))
    })
    await ctx.rpc.register(rpc,{control:async message=>{
      try{
        if(!message||typeof message!=='object'||!('data' in message)||typeof message.data!=='string')throw Error('Missing control data')
        const input=JSON.parse(message.data)
        if(input.action==='floor'){
          floorSeen=Date.now()
          return {data:JSON.stringify({...snapshot(dir,input.item,input),show:show&&Date.now()-show.at<20000?show:undefined})}
        }
        if(input.action==='backlog'){request(dir,input);return {data:JSON.stringify(snapshot(dir,input.item,input))}}
        if(input.action==='shot')return {data:JSON.stringify({png:shot(dir,input.id,input.attempt,input.name).toString('base64')})}
        if(input.action==='export'){
          const {name,html}=exported(dir,input.id),base=os.homedir()+'/Downloads/'+name.slice(0,-5)
          fs.mkdirSync(os.homedir()+'/Downloads',{recursive:true})
          // An earlier export is never overwritten.
          for(let i=1;;i++){
            const file=base+(i>1?' '+i:'')+'.html'
            try{fs.writeFileSync(file,html,{flag:'wx',mode:0o600});return {data:JSON.stringify({file})}}
            catch(e:any){if(e.code!=='EEXIST'||i>99)throw e}
          }
        }
        if(input.action==='pick'){parseModel(input.model);picks.set(input.session,input.model);return {data:'{}'}}
        if(input.action==='picks')return {data:JSON.stringify(picks.list())}
        return {data:JSON.stringify(input.action==='dashboard'?await open():control(dir,input))}
      }catch(e){return {data:JSON.stringify({error:String(e)})}}
    }})
    return ()=>{listen.abort();clearInterval(supervise);panel?.close()}
  }
})
