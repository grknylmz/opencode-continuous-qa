import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
export default plugin.defineWindow(ctx=>{
  const sessions=ctx.GetService("Sessions"), server=ctx.GetService("Server")
  const system=ctx.GetService("System"), browser=ctx.GetService("Browser")
  const owner=system.RandomId()
  let dir="", state:any={}, issue="", busy=false, request="", tab:BrowserTab|null=null
  const model=()=>{
    const m=ctx.GetService("Composer").Model()||sessions.Routed()
    return m?.providerId&&m.modelId ? m.providerId+"/"+m.modelId+(m.variant?"#"+m.variant:"") : ""
  }
  async function send(directory:string,action:string,extra:any={}){
    const res=await server.RpcAsync("software-factory","control",{data:JSON.stringify({action,owner,...extra})},{directory,server:"local",timeout:10})
    if(!res.ok)throw Error(res.text||"QA server unavailable")
    const v=res.json?.output??res.json
    const data=JSON.parse(v.data)
    if(data.error)throw Error(data.error)
    return data
  }
  // The server learns a picked model only with the first normal prompt.
  async function reportModel(){
    try{
      const composer=ctx.GetService("Composer"),m=composer.Model(),sess=sessions.Routed()
      const directory=sess?.directory||composer.Directory()
      if(!m||!directory||sess&&sess.serverId!=="local")return
      await send(directory,"pick",{session:sess?.id,model:m.providerId+"/"+m.modelId+(m.variant?"#"+m.variant:"")})
    }catch{}
  }
  async function poll(action="pulse"){
    const sess=sessions.Routed()
    if(!sess||sess.serverId!=="local"||!sess.directory||busy&&action==="pulse")return
    const directory=sess.directory
    if(dir!==directory){dir=directory;state={};issue="";tab=null;request=""}
    busy=true
    try{
      if(action==="dashboard"){
        const {url}=await send(directory,"dashboard",{model:model()})
        await browser.OpenAsync({url,sessionId:sess.id,pane:"side"})
        action="status"
      }
      const data=await send(directory,action,{viewer:true})
      if(sessions.Routed()?.id!==sess.id)return
      state=data;issue=""
      const req=state.request
      if(req&&(state.mode==="desktop"||state.mode==="team")&&/^http:\/\/127\.0\.0\.1:\d+\//.test(req.url)){
        if(request!==req.id||!tab?.IsOpen()){
          if(tab?.IsOpen()&&tab.Url().startsWith("http://127.0.0.1:"))tab.Close()
          tab=await browser.OpenAsync({url:req.url,sessionId:sess.id,pane:"side",background:true})
          request=req.id
          // Match the independent Chromium run where the app permits it.
          try{await tab?.DevtoolsAsync("Emulation.setDeviceMetricsOverride",{width:req.width||1100,height:req.height||760,deviceScaleFactor:0,mobile:false})}catch{}
        }
        if(req.ready&&tab&&(!state.requireFocus||browser.Focused()?.Id===tab.Id)&&!tab.Loading()){
          try{
            const shot=await tab.DevtoolsAsync("Page.captureScreenshot",{format:"png",fromSurface:true})
            if(!shot?.data)throw Error("Browser returned no PNG")
            await send(directory,"capture",{id:req.id,png:shot.data})
          }catch(e){
            if(!state.requireFocus||!/focus|visible/i.test(String(e)))await send(directory,"capture",{id:req.id,error:String(e)})
          }
        }
      }
    }catch(e){issue=String(e).slice(0,240)}
    finally{busy=false;panel.Refresh()}
  }
  const muted=(t:string)=>ui.text(t,{wrap:true,size:12,color:"text-weak"})
  const line=(t:string)=>ui.text(t,{wrap:true,size:13})
  const btn=(text:string,op:string,disabled=false)=>ui.button({text,disabled,variant:op==="dashboard"?"primary":"outline",onPress:()=>poll(op)})
  const panel=ctx.AddPanel({
    id:"main",title:"Software Factory",width:410,description:"Live testing and verified patches",
    onFocus:()=>{void poll()},
    render:(_v,props)=>{
      if(sessions.Routed()?.serverId!=="local")return line("Open a local project session to use Software Factory.")
      const s=dir===props.directory?state:{}
      const on=s.mode==="desktop"||s.mode==="team", results:any[]=s.results||[]
      return ui.col({pad:18,gap:12,scrollY:true},[
        ui.text("Software Factory",{weight:"semibold",size:19}),
        muted(props.directory),
        ui.row({gap:6,wrap:true},[btn(on?"Open dashboard":"Set focus and start","dashboard"),btn("Finish and merge","finish",s.mode!=="team"||!s.delivery?.commits),btn("Pause","pause",!on),btn("Resume","resume",s.mode!=="paused"),btn("Stop","stop",!on&&s.mode!=="paused")]),
        muted(on?"Running with "+s.model:"Uses this session's model"+(model()?", "+model():"")+", for source excerpts and screenshots. No limit on model calls."),
        ui.divider(),
        ui.text((s.mode==="paused"?"Paused · ":s.mode==="stopped"?"Stopped · ":"")+(s.phase||"Ready"),{size:16,weight:"semibold"}),
        issue&&line(issue),s.other&&line("Another window owns this run."),
        s.detail&&line(s.detail),
        s.request&&tab&&ui.button({text:"Focus live test",onPress:()=>tab?.Show()}),
        s.channel&&muted(s.channel),
        s.engineering&&line("Round "+s.round+" · "+(s.testCount||s.bank||0)+" cases · "+s.calls+" calls today"),
        s.delivery&&line(s.delivery.waiting||s.delivery.commits+" verified on "+s.delivery.branch),
        ...(s.actions||[]).map((a:any)=>muted(a.role+" · "+a.status)),
        results.length?line(results.filter((r:any)=>r.ok).length+" passed  /  "+results.length+" runs"):null,
        ...results.map((r:any)=>muted((r.ok?"PASS   ":"FAIL    ")+r.label+(r.at!=null?"  ·  step "+(r.at+1):""))),
        s.cause&&line(s.cause),
        s.visual&&muted(s.visual.observed||""),
        s.next&&ui.divider(),s.next&&ui.text("Next case",{weight:"medium"}),s.next&&line(s.next),
        s.run&&ui.button({text:"Show evidence in Finder",onPress:()=>system.Reveal(s.run)}),
        !s.patch&&s.teamRun&&ui.button({text:"Last verified team patch",onPress:()=>system.Reveal(s.teamRun+"/verified.patch")}),
        s.patch&&ui.button({text:"Reveal verified patch",variant:"primary",onPress:()=>system.Reveal(s.patch)}),
        s.root&&ui.button({text:"Copy QA folder path",variant:"ghost",onPress:()=>system.CopyText(s.root)})
      ])
    }
  })
  ctx.AddCommand({id:"open",title:"Software Factory",slash:{name:"qa"},run:()=>ctx.GetService("Layout").OpenPanel("main")})
  sessions.RoutedChanged.Connect(()=>{void poll()})
  ctx.GetService("Composer").Submitted.Connect(()=>{void reportModel()})
  sessions.RoutedChanged.Connect(()=>{void reportModel()})
  setInterval(()=>{void reportModel()},2000)
  setInterval(()=>{void poll()},3000)
})
