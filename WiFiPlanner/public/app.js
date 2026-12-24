// Adapted from Ondalux Heatmap 357d838, material.rs and propagation.rs (MIT, LICENSE.txt).
const $=id=>document.getElementById(id),canvas=$('map'),ctx=canvas.getContext('2d'),heat=document.createElement('canvas'),hc=heat.getContext('2d')
const plannerName=document.querySelector('.brand .wordmark').textContent
const plannerSubtitle=document.querySelector('.brand .brand-name').textContent
const printMark=new Image(21,21)
printMark.alt=''
printMark.src=document.querySelector('link[rel="icon"]').href+'#paper'
const materials=[['普通砌块',6,10,12,20],['轻质隔墙',3,4,5,12],['木板',4,6,7,5],['玻璃',3,7,8],['砖墙',8,12,14,12],['混凝土',12,18,21,20],['金属',25,30,32],['混凝土砌块',9,12,14,15],['低辐射玻璃',18,23,26],['木门',3,4,5],['金属门',15,19,21],['电梯井',30,35,38]]
materials.forEach(m=>$('material').add(new Option(m[0])))
const channels=[Array.from({length:14},(_,i)=>i+1),
 [36,40,44,48,52,56,60,64,100,104,108,112,116,120,124,128,132,136,140,144,149,153,157,161,165,169,173,177],
 Array.from({length:59},(_,i)=>4*i+1)]
var floors=[],f,img,mode=0,sel,anchor,drag,zoom=1,historyList=[],dirty=false,job=0,grid=[],W,H
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x)),band=()=>f.band??1,threshold=()=>f.target??-67
function wallLoss(w,b){
 const row=materials[w[4]],ref=row[4]
 return (w[6]?.[b]??row[b+1])*(ref?clamp(w[5]/ref,.1,5):1)
}

// Weak to strong. The middle of the scale separates the office threshold
// from stronger service. The warmest tones are reserved for radio centres.
const colors=[[12,49,107],[15,84,163],[17,137,214],[26,190,227],[28,204,187],[99,224,169],[199,236,156],[255,222,111],[255,139,61]]
function rgb(v){
 const k=clamp((v+85)*(colors.length-1)/40,0,colors.length-1.0001),j=Math.floor(k)
 return colors[j].map((c,i)=>c+(colors[j+1][i]-c)*(k-j))
}
const inside=(r,x,y)=>x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3]
const pct=([a,b])=>b?(100*a/b).toFixed(1)+'%':'—'

function render(){
 compute()
 if(!grid.length)$('coverage').textContent='—'
 $('scope').textContent=(f.rooms.length?'轮廓内房间并集':'楼层轮廓内面积')+' · ≥ '+threshold()+' dBm'
 $('count').textContent=f.a.length+' 台路由器'
 $('canvasFloor').textContent=f.name||'未命名楼层'
 $('assetCount').textContent=f.a.length+' 台 / '+f.w.length+' 墙'
 $('roomCount').textContent=f.rooms.length+' 个统计区域'
 legend()
 paint()
 window.refreshAnalysis?.()
}
function select(item){
 sel=item;syncDevice(item);showStartChoices(window.analysisData)
 const a=f.a.includes(item),w=f.w.includes(item)||mode===2,r=f.rooms.includes(item)
 $('selection').textContent=a?'路由器 R'+(1+f.a.indexOf(item)):w?'墙体参数':r?'房间设置':'新路由器参数'
 $('device').hidden=w||r;$('wall').hidden=!w;$('room').hidden=!r;$('removeRow').hidden=!item

 if(r)$('roomName').value=item[4]
 if(w){
  if(item){$('material').selectedIndex=item[4];$('thick').value=item[5]}
  const m=$('material').selectedIndex
  $('thick').disabled=!materials[m][4]
  $('loss').textContent='单次穿墙衰减 '+wallLoss(item||[0,0,0,0,m,+$('thick').value],band()).toFixed(1)+' dB'
 }
 if(item || mode===1 || mode===2)openInspector('device')
 updateSelection()
 paint()
}
function setNote(message=''){
 $('note').hidden=!message
 $('note').textContent=message
}
function tool(n){
 if(!f)return
 if(n>0 && $('view')?.open)closeSpatial()
 if(!f.scale&&[1,2,3].includes(n)){notifyUser('请先标定两点间的距离。');n=4}
 mode=n;anchor=drag=locator=null;sampling=''
 if(originalOnly && n!==5)setOriginal(false)
 Array.from($('tools').children).slice(0,6).forEach((el,i)=>{
  el.classList.toggle('on',i===n)
  el.setAttribute('aria-pressed',i===n)
 })
 setNote(['','点击图纸放置路由器 · Esc 取消','依次点击墙体两端 · Esc 结束','点击房间的两个对角 · Esc 结束','依次点击已知距离的两端 · Esc 取消',''][n])
 if(n!==1 && n!==2)openInspector('layer')
 select(null);mapCursor()
}
function record(){
 dirty=true;future=[];historyList.push(snapshot());if(historyList.length>40)historyList.shift()
 syncSaveState()
}
function updateChannels(){
 $('channel').replaceChildren(...channels[band()].map(c=>new Option(c,c)))
}
async function show(next){
 prepare(next);const id=++job
 let pic=null
 if(next.img){pic=new Image();pic.src=next.img;await pic.decode()}
 if(id!==job)return
 img=pic;f=next;zoom=1;grid=[];lastCompute=null;resetTouch();hoverItem=null
 W=img?img.width:next.width||1600;H=img?img.height:next.heightPx||900
 $('floors').replaceChildren(...floors.map(fl=>{
  const el=document.createElement('button');el.textContent=fl.name;el.classList.toggle('on',fl===f)
  el.onclick=()=>{closeMenus();if(f!==fl)show(fl)};return el
 }))
 $('canvasFloor').textContent=f.name||'未命名楼层'
 $('floorName').value=f.name;$('band').selectedIndex=band();$('target').value=threshold()
 $('scale').textContent=f.scale?'图宽 '+(W*f.scale).toFixed(2)+' 米 · '+(1/f.scale).toFixed(1)+' 像素/米':'请先标定图纸'
 planBoundary=f.footprint?.length>=3?geometryPath(f):null
 syncFloor();updateChannels();tool(f.scale?0:4);fit(true);render()
}
const point = (event, constrain = true) => {
 const rect = canvas.getBoundingClientRect(), v = viewport2d
 const x = (event.clientX-rect.left-v.x)/v.scale, y = (event.clientY-rect.top-v.y)/v.scale
 return constrain ? [clamp(x,0,W),clamp(y,0,H)] : [x,y]
}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function segmentDist(p,[x,y,a,b]){
 const t=clamp(((p[0]-x)*(a-x)+(p[1]-y)*(b-y))/((a-x)**2+(b-y)**2||1),0,1)
 return distance(p,[x+t*(a-x),y+t*(b-y)])
}
function findItem(p) {
 const v = viewport2d, padding = 5/v.scale
 const marker = mapFlags.aps && v.markers?.find(m=>inside(m.box,...p))
 return (marker && f.a[marker.i]) ||
  (mapFlags.walls && f.w.find(w=>segmentDist(p,w)<padding)) ||
  f.rooms.find(r=>inside(r,...p))
}
const inDrawing = ([x,y])=>x>=0&&x<=W&&y>=0&&y<=H
// Hit testing is independent of scale, canvas device pixels and the view transform.
const planHit=document.createElement('canvas').getContext('2d')
let planBoundary
const withinPlan = p=>inDrawing(p)&&(!planBoundary||planHit.isPointInPath(planBoundary,...p))
let pointerAction, pinch, spaceDown=false
const pointers = new Map()
function mapCursor() {
 canvas.style.cursor = pointerAction?.pan ? 'grabbing' : spaceDown || mode===5 || originalOnly ? 'grab' : mode || sampling ? 'crosshair' : 'default'
}
function resetTouch() {
 pointers.clear();pointerAction=pinch=drag=null
}
canvas.oncontextmenu=e=>e.preventDefault()
canvas.onpointerdown=e=>{
 if(!f || e.button>2)return
 e.preventDefault()
 canvas.setPointerCapture(e.pointerId)
 pointers.set(e.pointerId,e)
 $('mapTip').hidden=true
 if(pointers.size===2){
  const [a,b]=[...pointers.values()],x=(a.clientX+b.clientX)/2,y=(a.clientY+b.clientY)/2
  pinch={zoom,distance:Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY),point:point({clientX:x,clientY:y},false)}
  pointerAction=null
  if(drag){drag=null;render()}
  return
 }
 if(pointers.size>2)return
 const p=point(e,false), item=!mode&&inDrawing(p)&&findItem(p)
 pointerAction={id:e.pointerId,x:e.clientX,y:e.clientY,vx:viewport2d.x,vy:viewport2d.y,
  pan:spaceDown || originalOnly || mode===5 || e.button!==0 || !inDrawing(p),
  ap:!mode && !sampling && f.a.includes(item)? item:null,p,item}
 mapCursor()
}
canvas.onpointermove=e=>{
 if(!f)return
 const v=viewport2d
 if(pointers.has(e.pointerId)) pointers.set(e.pointerId,e)
 if(pinch && pointers.size===2){
  const [a,b]=[...pointers.values()],r=canvas.getBoundingClientRect()
  zoom=clamp(pinch.zoom*Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)/Math.max(1,pinch.distance),.5,16)
  fit(false,{cx:(a.clientX+b.clientX)/2-r.left,cy:(a.clientY+b.clientY)/2-r.top,x:pinch.point[0],y:pinch.point[1]})
  return
 }
 const p=point(e,false),action=pointerAction
 if(action && action.id===e.pointerId){
  const dx=e.clientX-action.x,dy=e.clientY-action.y
  if(!action.moved&&Math.hypot(dx,dy)<4)return
  action.moved=true
  if(!action.pan&&action.ap){
   if(action.ap[4].locked){
    if(!action.warned){select(action.ap);notifyUser('设备位置已固定，可在对象属性中解锁');action.warned=true}
    return
   }
   const origin=action.origin||action.ap
   const next=[clamp(origin[0]+dx/v.scale,0,W),clamp(origin[1]+dy/v.scale,0,H)]
   if(!withinPlan(next)){
    if(!action.outside)notifyUser('请将设备放在楼层轮廓内。')
    action.outside=true
    return
   }
   action.outside=false
   if(!drag){select(action.ap);record();drag=action.ap;action.origin=drag.slice(0,2)}
   ;[drag[0],drag[1]]=next
   schedule()
  }else{
   action.pan=true;v.x=action.vx+dx;v.y=action.vy+dy;mapCursor();paint()
  }
  return
 }
 if(anchor)paint(snap(point(e)))
 const available=inDrawing(p)&&!originalOnly
 const hit=available&&!mode&&!sampling&&findItem(p)
 if(hit&&!spaceDown)canvas.style.cursor=f.a.includes(hit)&&!hit[4].locked?'move':'pointer';else mapCursor()
 readout(available&&withinPlan(p)?p:null,e)
}
function endPointer(e) {
 pointers.delete(e.pointerId)
 if(pointers.size<2)pinch=null
 const a=pointerAction
 if(!a || a.id!==e.pointerId)return
 pointerAction=null
 if(drag){drag=null;cancelAnimationFrame(frame);render();select(sel)}
 mapCursor()
 if(!a.pan&&!a.moved&&e.type==='pointerup')placePoint(snap(a.p),a.item)
}
canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=endPointer
canvas.onwheel=e=>{
 if(!f)return
 e.preventDefault();$('mapTip').hidden=true
 const r=canvas.getBoundingClientRect()
 zoomAt(zoom*Math.exp(-clamp(e.deltaY*(e.deltaMode?18:1),-240,240)*.002),e.clientX-r.left,e.clientY-r.top)
}
async function placePoint(p,item) {
 locator=null
 if((sampling||mode===1)&&!withinPlan(p))return notifyUser('请在楼层轮廓内选择位置。','error')
 if(sampling)return sample(p)
 if(mode===0){
  select(item||null)
  if(!item)openInspector('layer')
 }else if(mode===1){
  record();f.a.push(newAP(p));tool(0);select(f.a.at(-1));render()
 }else if(!anchor){
  anchor=p;setNote('已选起点，点击第二点完成 · Esc 取消');paint(p)
 }else{
  const d=distance(anchor,p)
  if(d<2)return
  if(mode===4){
   const m=await askText('标定图纸','实际距离（米）','',{type:'number',min:.001,note:'两点相距 '+d.toFixed(1)+' 像素',accept:'应用比例'})
   if(m){record();f.scale=m/d;await show(f);notifyUser('已更新图纸比例')}else tool(4)
   return
  }
  if(mode===2){record();f.w.push([...anchor,...p,$('material').selectedIndex,+$('thick').value]);tool(2)}
  else{
   const [a,b]=anchor,[x,y]=p
   if(Math.abs(x-a)<2||Math.abs(y-b)<2)return
   const name=await askText('新建统计房间','房间名称','房间 '+(f.rooms.length+1))
   if(name){record();f.rooms.push([Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b),name])}
   tool(3)
  }
  render()
 }
}
let frame
function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(drag)previewMove();else render()})}
Array.from($('tools').children).slice(0,6).forEach((el,i)=>el.onclick=()=>tool(i))
$('plus').onclick=()=>zoomAt(zoom*1.25)
$('minus').onclick=()=>zoomAt(zoom/1.25)
$('fitBtn').onclick=$('zoom').onclick=()=>{zoom=1;fit(true)}
$('undo').onclick=()=>restore(historyList,future)
$('removeBtn').onclick=()=>{if(sel){record();for(const list of [f.a,f.w,f.rooms])if(list.includes(sel))list.splice(list.indexOf(sel),1);tool(0);render()}}
function editingInput(e) {return e.target.matches('input,textarea,select,[contenteditable]') || document.querySelector('dialog[open]:not(#view)')}
onkeydown=e=>{
 if(editingInput(e)||!f)return
 const key=e.key.toLowerCase()
 if(e.ctrlKey||e.metaKey){
  const id={s:'save',o:'openBtn',z:e.shiftKey?'redo':'undo',y:'redo'}[key]
  if(id){e.preventDefault();$(id).click()}
  return
 }
 if(key==='escape'){
  if(closeMenus())return
  if(document.body.classList.contains('tree-open')){dismissTree();$('toggleTree').focus();return}
  if($('view').open&&!$('viewerSelection').hidden){window.scene3d.clearDetail();return}
  if($('view').open){closeSpatial();return}
  if(document.body.classList.contains('focus'))$('focusMap').click()
  else if(!document.querySelector('.workbench').hidden){tool(0);setOriginal(false)}
  else $('planMode').click()
  return
 }
 if(e.altKey||document.querySelector('.workbench').hidden)return
 if(e.code==='Space'&&!e.target.matches('button')){e.preventDefault();spaceDown=true;mapCursor();return}
 if(e.repeat)return
 if(key==='delete'&&sel)$('removeBtn').click()
 if(key==='0'&&!$('view').open)$('fitBtn').click()
 if(key==='f')$('focusMap').click()
 if(key==='b')document.querySelector('.drawing-toggle').click()
 if('vrwach'.includes(key)&&key.length===1)tool('vrwach'.indexOf(key))
}
onkeyup=e=>{if(e.code==='Space'){spaceDown=false;mapCursor()}}
window.addEventListener('blur',()=>{spaceDown=false;mapCursor()})
$('opacity').oninput=()=>{$('alpha').value=$('opacity').value+'%';paint();window.scene?.()}
$('layer').onchange=render
for(const [id,key] of [['thick',5],['material',4],['roomName',4],['target',0],['floorName',0]]){
 $(id).onchange=e=>{
  const el=e.target
  if(el.type==='number')el.value=clamp(+el.value,+el.min,+el.max)
  if(id==='material')$('thick').value=materials[el.selectedIndex][4]||10
  if(id==='target'){record();f.target=+el.value}
  else if(id==='floorName'){record();f.name=el.value.trim()||'楼层';show(f);return}
  else if(sel){record();sel[key]=id==='roomName'?(el.value.trim()||sel[4]):id==='material'?el.selectedIndex:+el.value
   if(id==='material'){sel[5]=+$('thick').value;sel.length=6}}
  select(sel);render()
 }
}

$('help').onclick=()=>$('guide').showModal()
const blank=name=>({name,img:'',scale:.025,w:[],a:[],rooms:[]})
function add(fl){if(floors.length)record();else historyList=future=[];floors.push(fl);dirty=true;show(fl)}
async function proceed(){return !dirty||await confirmAction('放弃未保存的更改？','建议先保存项目文件，继续将替换当前工作区。','放弃更改',true)}
$('newBtn').onclick=async()=>{
 if(!await proceed())return
 const name=await askText('新建规划项目','项目名称','新建项目',{accept:'创建'})
 if(name){materials.splice(0,materials.length,...defaultMaterials);refreshMaterials();resetProject(name);floors=[];add(blank('一层'))}
}
$('addFloor').onclick=async()=>{
 const name=await askText('添加楼层','楼层名称','楼层 '+(floors.length+1),{accept:'添加'})
 if(name)add(blank(name))
}
$('drop').onclick=async()=>{
 if(floors.length===1)return notifyUser('项目至少保留一层')
 if(await confirmAction('移除「'+f.name+'」？','本层图纸、墙体、设备及勘测记录将一并移除。','移除楼层',true)){
  record();floors.splice(floors.indexOf(f),1);await show(floors[0])
 }
}
function download(url,name){const a=document.createElement('a');a.href=url;a.download=name;a.click()}
$('save').onclick=()=>{
 const name=$('title').textContent,url=URL.createObjectURL(new Blob([JSON.stringify({name,floors,version:2,materials,active:floors.indexOf(f)})],{type:'application/json'}))
 download(url,name+'.json');setTimeout(()=>URL.revokeObjectURL(url),30000);fileState='已导出';dirty=false;syncSaveState();notifyUser('已生成项目文件，可在下载目录中打开')
}
$('exportBtn').onclick=()=>exportMap()
// Greedy search over indoor candidates, with existing positions as baseline.
function action(id,label,parent,run){
 const el=document.createElement('button');el.id=id;el.textContent=label;el.onclick=run
 $(parent).after(el);return el
}
action('opt','优化设备位置','auto',()=>previewOptimization()).style.marginTop='8px'

let fileState='示例项目'
function syncSaveState(){
 const el=$('saveState')
 el.textContent=dirty?'未保存':fileState
 el.classList.toggle('dirty',dirty)
 $('undo').disabled=!historyList.length
 $('redo').disabled=!future.length
}
function resetProject(name,state='未保存'){
 $('title').textContent=name||'未命名项目'
 fileState=state;placement=defaultProfile();dirty=false;historyList=[];future=[]
 $('source').selectedIndex=0;$('layer').selectedIndex=0
 window.resetComparison?.()
 switchPage('plan')
 syncSaveState()
}
$('renameBtn').onclick=async()=>{
 const name=await askText('重命名项目','项目名称',$('title').textContent)
 if(name&&name!==$('title').textContent){record();$('title').textContent=name;syncSaveState()}
}
$('loadDemo').onclick=async()=>{
 if(!await proceed())return
 const example=await realDemo()
 materials.splice(0,materials.length,...defaultMaterials);refreshMaterials()
 resetProject($('title').textContent,'示例项目')
 floors=[example];await show(example);window.previewExample?.()
}
const dataURL=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)})
$('openBtn').onclick=()=>$('project').click()
$('importBtn').onclick=()=>$('file').click()
onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}
