// Draws the native panel's nodes in a browser page. Only what the floor uses.
import {floor} from '/floor.js'
const icons=new Map(),color=c=>!c?undefined:c[0]==='#'?c:'var(--'+c+')',px=n=>typeof n==='number'?n+'px':n==='full'?'100%':n
const kids=list=>(list||[]).flat().filter(x=>x!==null&&x!==undefined&&x!==false&&x!=='')
function style(p={}){
  const s={flexShrink:p.shrink===false?0:undefined,flexGrow:p.grow,flexBasis:p.grow&&p.w===undefined?0:undefined,width:px(p.w),height:px(p.h),minWidth:px(p.minW),minHeight:px(p.minH),maxWidth:px(p.maxW),maxHeight:px(p.maxH),opacity:p.opacity}
  for(const [k,css] of [['pad','padding'],['px','paddingInline'],['py','paddingBlock'],['pt','paddingTop'],['pr','paddingRight'],['pb','paddingBottom'],['pl','paddingLeft'],['mt','marginTop'],['mb','marginBottom'],['ml','marginLeft'],['mr','marginRight']])if(p[k]!==undefined)s[css]=px(p[k])
  // Children paint in order, as they do natively.
  if(!p.pin)s.position='relative'
  if(p.pin){s.position='absolute';s.pointerEvents='none';for(const k in p.pin)s[k]=px(p.pin[k])}
  if(p.cursor)s.cursor=p.cursor
  if(p.color)s.color=color(p.color)
  if(p.enter)s.animation='enter .35s ease-out'
  const [kind,sec,a]=(p.loop||'').split(':')
  if(kind){s.animation=kind+' '+sec+'s '+(kind==='blink'?'ease-in-out':'linear')+' infinite';if(kind==='blink')s['--low']=a;if(kind==='slide')s['--dx']=a+'px'}
  return s
}
const el=(tag,p,s,children=[])=>{
  // Only decoration lets the pointer through.
  if(p?.pin&&(children.length||p.onPress||p.onPointerDown))s.pointerEvents='auto'
  const n=document.createElement(tag);n.key=p?.key
  for(const k in s)if(s[k]!==undefined)k[0]==='-'?n.style.setProperty(k,s[k]):n.style[k]=s[k]
  if(p?.help)n.title=p.help
  if(p?.role)n.setAttribute('role',p.role)
  if(p?.label&&tag==='div')n.setAttribute('aria-label',p.label)
  if(p?.onPress&&tag!=='button'){n.dataset.press='';n.press=p.onPress}
  if(p?.hover){n.dataset.hover='';n.style.setProperty('--hover',color(p.hover))}
  if(p?.stickBottom)n.stick=true
  for(const c of children)n.append(typeof c==='object'?c:document.createTextNode(String(c)))
  return n
}
const flex={start:'flex-start',end:'flex-end',center:'center',stretch:'stretch',between:'space-between'}
const box=dir=>(p={},c)=>el('div',p,{display:'flex',flexDirection:dir==='row'?'row':'column',gap:px(p.gap),alignItems:p.center?'center':flex[p.align],justifyContent:p.center?'center':flex[p.justify],flexWrap:p.wrap?'wrap':undefined,background:p.gradient?'linear-gradient('+(p.angle??90)+'deg,'+p.gradient.map(color).join(',')+')':color(p.fill),border:p.border?(p.borderWidth||1)+'px solid '+color(p.border):undefined,borderRadius:px(p.radius),overflow:p.clip?'hidden':undefined,overflowY:p.scrollY?'auto':undefined,overflowX:p.scrollX?'auto':undefined,...(p.scale?{scale:String(p.scale)}:{}),...style(p)},kids(c))
const ui={row:box('row'),col:box('col'),box:box('col'),spacer:p=>el('div',p,style(p)),
  text:(t,p={})=>{const n=el('div',p,{fontSize:px(p.size||13),fontWeight:{medium:500,semibold:600,bold:700}[p.weight]||400,letterSpacing:px(p.tracking),lineHeight:p.lineHeight?px(p.lineHeight):'1.35',fontVariantNumeric:p.tabular?'tabular-nums':undefined,...style(p),...(p.noWrap||p.truncate?{whiteSpace:'pre',overflow:p.truncate?'hidden':undefined,textOverflow:p.truncate?'ellipsis':undefined}:{}),...(p.maxLines?{display:'-webkit-box',webkitBoxOrient:'vertical',webkitLineClamp:String(p.maxLines),overflow:'hidden'}:{})},[t]);n.className='t'+(p.mono?' mono':'');return n},
  // Lines and boxes only, with dashes.
  canvas:(p={})=>{const n=el('div',p,{...style(p),lineHeight:0}),of=o=>'style="fill:none;stroke:'+color(o.color||o.stroke)+'" stroke-width="'+(o.width||o.strokeWidth||1)+'" stroke-linecap="'+(o.cap||'butt')+'" stroke-dasharray="'+(o.dash||[]).join(' ')+'"';n.innerHTML='<svg width="'+p.w+'" height="'+p.h+'" aria-hidden="true">'+p.shapes.map(o=>o.kind==='line'?'<path d="M'+o.from+'L'+o.to+'" '+of(o)+'/>':'<rect x="'+o.rect[0]+'" y="'+o.rect[1]+'" width="'+o.rect[2]+'" height="'+o.rect[3]+'" rx="'+o.radius+'" '+of(o)+'/>').join('')+'</svg>';return n},
  // Pointer positions are measured from the surface, as they are natively.
  surface:p=>{const n=el('div',p,{...style(p),touchAction:'none'});n.surface=p;return n},
  icon:(name,p={})=>{const n=el('div',p,{...style(p),width:px(p.size||16),height:px(p.size||16),lineHeight:0,flexShrink:0});n.innerHTML=icons.get(name)||'';if(!icons.has(name)){icons.set(name,'');fetch('/icons/'+name+'.svg').then(r=>r.text()).then(t=>{icons.set(name,t);draw()})}return n},
  button:p=>{const n=el('button',p,style(p),[p.text]);n.className='b '+(p.variant||'');n.disabled=!!p.disabled;n.press=p.onPress;return n},
  checkbox:p=>{const n=el('button',p,style(p),p.checked?[ui.icon('sf-check',{size:13})]:[]);n.className='c';n.setAttribute('role','checkbox');n.setAttribute('aria-checked',String(p.checked));n.setAttribute('aria-label',p.label);n.disabled=!!p.disabled;n.press=()=>p.onChange({checked:!p.checked});return n},
  iconButton:p=>{const n=el('button',p,style(p),[ui.icon(p.icon,{size:15})]);n.className='i';n.setAttribute('aria-label',p.label);n.press=p.onPress;return n}}
// Keep scroll position, focus and running animations between draws.
function morph(a,b){
  if(a.nodeType!==b.nodeType||a.nodeName!==b.nodeName||a.key!==b.key){a.replaceWith(b);return}
  if(a.nodeType===3){if(a.data!==b.data)a.data=b.data;return}
  if(a.keep&&b.keep)return
  const low=!a.stick||a.scrollHeight-a.scrollTop-a.clientHeight<30
  if(a.style.cssText!==b.style.cssText)a.style.cssText=b.style.cssText
  for(const x of [...a.attributes])if(x.name!=='style'&&!b.hasAttribute(x.name))a.removeAttribute(x.name)
  for(const x of b.attributes)if(x.name!=='style'&&a.getAttribute(x.name)!==x.value)a.setAttribute(x.name,x.value)
  a.press=b.press;a.surface=b.surface;a.stick=b.stick
  if(a.firstElementChild?.tagName==='svg'||b.firstElementChild?.tagName==='svg'){if(a.innerHTML!==b.innerHTML)a.innerHTML=b.innerHTML;return}
  const next=[...b.childNodes],old=[...a.childNodes]
  next.forEach((n,i)=>old[i]?morph(old[i],n):a.append(n));old.slice(next.length).forEach(n=>n.remove())
  if(b.stick&&low)a.scrollTop=a.scrollHeight
}
const app=document.getElementById('app'),q=new URLSearchParams(location.search)
let data,state={page:q.get('page')||'floor',tab:'backlog',agent:q.get('agent')||null,seat:Number(q.get('session'))||1,item:Number(q.get('item'))||null,picked:[],drawer:q.get('drawer')||null,view:null,spots:{},grab:null},current,busy
const input=document.createElement('input');input.className='f';input.placeholder='Describe a feature, a bug or something to check';input.setAttribute('aria-label','New backlog item');input.onkeydown=e=>{if(e.key==='Enter')act('add')}
const reply=document.createElement('input');reply.className='f';reply.placeholder='Or write your own answer';reply.setAttribute('aria-label','Your answer');reply.onkeydown=e=>{if(e.key==='Enter'&&state.item)act('answer',state.item)}
const search=document.createElement('input');search.className='f';search.type='search';search.placeholder='Search what was done';search.setAttribute('aria-label','Search what was done');search.oninput=()=>{state.query=search.value;draw()}
const field=name=>{const n=el('div',{key:name},{width:'100%'});n.keep=true;n.dataset[name]='';return n}
const post=async(action,x={})=>{const r=await fetch('/',{method:'POST',signal:AbortSignal.timeout(15000),headers:{'X-QA':window.KEY},body:JSON.stringify({action,item:state.item||undefined,attempt:state.attempt,full:state.full,seat:state.seat,visible:document.visibilityState==='visible'&&document.hasFocus(),id:current,...x})});if(!r.ok)throw Error('This page has expired. Open it again.');const v=await r.json();if(v.error)throw Error(v.error);return v}
function draw(){
  if(!data)return
  const last=Object.entries(data.agents).filter(([,a])=>a.log.length).sort((a,b)=>b[1].log.at(-1).at-a[1].log.at(-1).at)[0]?.[0]
  const tree=floor(ui,{...data,now:Date.now()-data.skew},{...state,last,width:innerWidth,field:()=>field('field'),reply:()=>field('reply'),search:()=>field('search'),image:(id,n,name,version)=>{const x=el('img',{key:name},{width:'100%',borderRadius:'9px',border:'1px solid var(--border-weak)',display:'block'});x.alt='';x.src='/shot/'+id+'/'+n+'/'+name+'?k='+window.KEY+'&v='+version;return x}},act)
  app.firstChild?morph(app.firstChild,tree):app.append(tree)
  // The real inputs survive every redraw, with their text and focus.
  for(const [name,node] of [['field',input],['reply',reply],['search',search]]){const place=app.querySelector('[data-'+name+']');if(place&&node.parentNode!==place)place.append(node)}
}
async function act(name,x){
  try{
    if(['tab','agent','seat','item','page','result','who','attempt','full','picked','drawer','view','spots','grab'].includes(name)){
      if(name==='item'&&x!==state.item)reply.value=''
      state[name]=x??(name==='spots'?{}:null)
      if(name==='tab')state.drawer='work'
      if(name==='agent'&&x)state.drawer='agents'
      if(['item','page'].includes(name)){if(name==='page')state.item=null;state.attempt=state.full=undefined}
      if(name==='attempt')state.full=undefined
      if(name==='seat'){state.agent=null;await fetched()}
      if(['item','page','attempt','full'].includes(name)){
        // An item closes where it was opened.
        const top=app.firstChild?.scrollTop||0
        if(name==='item'&&x&&!state.back)state.back=top
        if(state.item)await fetched()
        draw()
        if(name==='item'||name==='page')app.firstChild?.scrollTo(0,name==='item'&&!x?state.back||0:0)
        if(name!=='attempt'&&name!=='full'&&!state.item)state.back=0
      }
      return draw()
    }
    if(name==='export'){const a=document.createElement('a');a.href='/export/'+x+'?k='+window.KEY;a.download='';a.click();return}
    if(name==='session')return
    if(name==='add'){const text=input.value.trim();if(!text)return input.focus();await post('backlog',{op:'add',text,id:undefined});input.value='';state.tab='backlog'}
    else if(name==='answer'){const text=reply.value.trim();if(!text)return reply.focus();await post('backlog',{op:'answer',text,id:undefined,target:x});reply.value=''}
    else await post(name,x?.id!==undefined?{...x,id:undefined,target:x.id}:x)
    if(x?.op==='parallel')state.picked=[]
    state.issue='';await refresh()
  }catch(e){state.issue=e.message;draw()}
}
const frame=document.querySelector('iframe')
// The next answer may still be about the item that was open before.
async function fetched(){while(busy)await new Promise(r=>setTimeout(r,30));await refresh()}
async function refresh(){
  if(busy)return;busy=true
  try{
    data=await post('floor');data.skew=Date.now()-data.now
    const r=data.request,test=document.getElementById('test')
    test.style.display=r?'block':'none'
    if(r&&r.id!==current){current=r.id;const w=r.width||1100,h=r.height||760,room=innerWidth<560?Math.round(innerWidth*.46):396,k=Math.min(room/w,.6);test.style.width=(innerWidth<560?room:396)+'px';frame.style.cssText='width:'+w+'px;height:'+h+'px;transform:scale('+k+')';document.getElementById('stage').style.height=h*k+'px';frame.src=r.url}
    if(!r&&current){current='';frame.src='about:blank'}
    if(state.issue?.includes('expired'))state.issue=''
  }catch(e){state.issue=e.message}finally{busy=false}
  draw()
}
export function start(){
  document.addEventListener('click',e=>{let n=e.target;while(n&&n!==document){if(n.press&&!n.disabled){e.stopPropagation();n.press({});return}n=n.parentNode}})
  const at=(n,e)=>{const r=n.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top,width:r.width,height:r.height,button:['left','middle','right'][e.button]||'none',buttons:e.buttons,shift:e.shiftKey,ctrl:e.ctrlKey,alt:e.altKey,meta:e.metaKey,mod:e.metaKey||e.ctrlKey}}
  let held
  document.addEventListener('pointerdown',e=>{if(e.target.surface){held=e.target;held.setPointerCapture(e.pointerId);held.surface.onPointerDown?.(at(held,e))}})
  document.addEventListener('pointermove',e=>{if(held)held.surface.onPointerMove?.(at(held,e))})
  for(const end of ['pointerup','pointercancel'])document.addEventListener(end,e=>{if(held){held.surface.onPointerUp?.(at(held,e));held=null}})
  // Scrolling works over the cards too, but not in a list that scrolls itself.
  document.addEventListener('wheel',e=>{for(let n=e.target;n&&n!==app;n=n.parentNode){const s=[n,...n.children].find(x=>x.surface?.onScroll);if(s){e.preventDefault();s.surface.onScroll({...at(s,e),dx:e.deltaX,dy:e.deltaY});return}}},{passive:false})
  addEventListener('resize',draw);refresh();setInterval(refresh,1000);setInterval(draw,500)
  ;(async function live(){try{const r=(await fetch('/live',{headers:{'X-QA':window.KEY}})).body.getReader();while(!(await r.read()).done);}catch{}setTimeout(live,2500)})()
}
