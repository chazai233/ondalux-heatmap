// Adapted from Ondalux Heatmap 357d838, material.rs and propagation.rs (MIT, LICENSE.txt).
const $=id=>document.getElementById(id),canvas=$('map'),ctx=canvas.getContext('2d'),heat=document.createElement('canvas'),hc=heat.getContext('2d')
const materials=[['普通砌块',6,10,12,20],['轻质隔墙',3,4,5,12],['木板',4,6,7,5],['玻璃',3,7,8],['砖墙',8,12,14,12],['混凝土',12,18,21,20],['金属',25,30,32],['混凝土砌块',9,12,14,15],['低辐射玻璃',18,23,26],['木门',3,4,5],['金属门',15,19,21],['电梯井',30,35,38]]
materials.forEach(m=>$('material').add(new Option(m[0])))
const channels=[Array.from({length:14},(_,i)=>i+1),
 [36,40,44,48,52,56,60,64,100,104,108,112,116,120,124,128,132,136,140,144,149,153,157,161,165,169,173,177],
 Array.from({length:59},(_,i)=>4*i+1)]
var floors=[],f,img,mode=0,sel,anchor,drag,zoom=1,historyList=[],dirty=false,job=0,grid=[],W,H
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x)),band=()=>f.band??1,threshold=()=>f.target??-67
function loss([,,,,m,t]){
 const row=materials[m],ref=row[4]
 return (sel?.[6]?.[band()]??row[band()+1])*(ref?clamp(t/ref,.1,5):1)
}

const colors=[[222,82,98],[255,173,69],[248,233,134],[129,216,146],[0,166,144]]
function rgb(v){
 const k=clamp((v+85)*(colors.length-1)/40,0,colors.length-1.0001),j=Math.floor(k)
 return colors[j].map((c,i)=>c+(colors[j+1][i]-c)*(k-j))
}
const inside=(r,x,y)=>x>=r[0]&&x<=r[2]&&y>=r[1]&&y<=r[3]
const pct=([a,b])=>b?(100*a/b).toFixed(1)+'%':'—'

function render(){
 const rooms=compute()
 if(!grid.length)$('coverage').textContent='—'
 $('scope').textContent=(f.rooms.length?'所选房间面积合计':'整张底图面积')+' · ≥ '+threshold()+' dBm'
 $('count').textContent=f.a.length+' 台路由器'
 $('range').textContent=f.rooms.length?'共 '+f.rooms.length+' 间':'使用「房间」框选统计范围'
 $('canvasFloor').textContent=f.name||'未命名楼层'
 $('assetCount').textContent=f.a.length+' 台 / '+f.w.length+' 墙'
 $('roomCount').textContent=f.rooms.length+' 个统计区域'
 const avg=grid.length?grid.reduce((s,v)=>s+v,0)/grid.length:-Infinity
 $('avgSignal').textContent=Number.isFinite(avg)?avg.toFixed(1)+' dBm':'—'
 let weak=null
 if(rooms)for(const [i,r] of f.rooms.entries())if(r[1]&&(!weak||rooms[i][0]/rooms[i][1]<weak[0]/weak[1]))weak=rooms[i]
 $('weakRoom').textContent=weak&&weak[1]?pct(weak):'—'
 $('weakRoomSub').textContent=weak&&weak[1]?(f.rooms.find((r,j)=>rooms[j]===weak)?.[4]||'当前层'):'—'
 $('stats').replaceChildren(...f.rooms.map((r,i)=>{
  const el=document.createElement('div'),v=document.createElement('strong')
  v.textContent=rooms?pct(rooms[i]):'—';if(rooms&&rooms[i][0]<rooms[i][1]*.9)v.classList.add('warn')
  el.append(r[4],v);el.onclick=()=>{tool(0);select(r)};el.style.cursor='pointer';return el
 }))
 legend()
 paint()
 window.refreshAnalysis?.()
}
function fit(){
 const s=$('stage'),z=Math.min((s.clientWidth-32)/W,(s.clientHeight-32)/H)*zoom
 // Keep model coordinates in plan pixels and rasterize at the displayed resolution.
 const width=Math.max(1,Math.round(W*z)),height=Math.max(1,Math.round(H*z))
 canvas.style.width=width+'px';canvas.style.height=height+'px'
 const ratio=Math.min(window.devicePixelRatio||1,8192/Math.max(width,height),Math.sqrt(16000000/(width*height)))
 const px=Math.max(1,Math.round(width*ratio)),py=Math.max(1,Math.round(height*ratio))
 if(canvas.width!==px)canvas.width=px
 if(canvas.height!==py)canvas.height=py
 ctx.setTransform(px/W,0,0,py/H,0,0)
 $('zoom').textContent=zoom===1?'适应':Math.round(zoom*100)+'%'
 paint()
}
function line(ctx,a,color,width){
 ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(a[2],a[3]);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke()
}
function paint(preview){
 if(!W)return
 if(document.querySelector('.drawing-toggle[aria-pressed=true]')){
  ctx.fillStyle='white';ctx.fillRect(0,0,W,H)
  if(img)ctx.drawImage(img,0,0,W,H)
  return
 }
 drawPlan(ctx,W/parseFloat(canvas.style.width)||1,preview)
}
function drawPlan(ctx,u,preview){
 ctx.imageSmoothingEnabled=true
 ctx.imageSmoothingQuality='high'
 ctx.fillStyle='white';ctx.fillRect(0,0,W,H)
 if(img)ctx.drawImage(img,0,0,W,H)
 if(grid.length&&$('layer').selectedIndex!==3){
  ctx.globalAlpha=1-$('opacity').value/100;ctx.globalCompositeOperation='multiply';ctx.drawImage(heat,0,0,W,H);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over'
 }
 ctx.textAlign='center';ctx.textBaseline='middle'
 for(const r of f.rooms){
  const [x,y,a,b,name]=r
  if(r===sel||mode===3){ctx.strokeStyle=r===sel?'#0267ff':'#1236';ctx.lineWidth=(r===sel?2:1)*u;ctx.setLineDash([4*u,3*u]);ctx.strokeRect(x,y,a-x,b-y);ctx.setLineDash([])}
  ctx.fillStyle='#122038';ctx.font='bold '+14*u+'px Microsoft YaHei, sans-serif';ctx.strokeStyle='#ffffffcf';ctx.lineWidth=3*u
  let txt=name
  if((a-x)/u<60)txt=name.split(' ')[0]
  ctx.save()
  if(f.a.some(p=>Math.abs(p[0]-(x+a)/2)<55*u&&Math.abs(p[1]-(y+b)/2)<26*u))ctx.translate(0,30*u)
  const width=Math.min(a-x,ctx.measureText(txt).width+18*u)
  ctx.translate((x+a)/2,(y+b)/2)
  ctx.beginPath();ctx.roundRect(-width/2,-12*u,width,24*u,5*u)
  ctx.fillStyle=r===sel?'#006b62':'#ffffffeb';ctx.fill()
  ctx.fillStyle=r===sel?'white':'#132e43';ctx.fillText(txt,0,0,Math.max(1,width-8*u));ctx.restore()
 }
 overlay(ctx,u);for(const w of f.w)line(ctx,w,w===sel?'#006cff':'#20344ae0',(w===sel?4:1.6)*u)
 if(preview&&anchor)line(ctx,[...anchor,...preview],'#0079ff',2*u)
 f.a.forEach(([x,y],i)=>{
  ctx.beginPath();ctx.arc(x,y,20*u,0,Math.PI*2);ctx.fillStyle='#ffffff66';ctx.fill()
  ctx.beginPath();ctx.arc(x,y,14*u,0,Math.PI*2);ctx.fillStyle=sel===f.a[i]?'#1666f5':'#12243d';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2*u;ctx.stroke()
  ctx.fillStyle='white';ctx.font='bold '+12*u+'px Arial';ctx.fillText('R'+(i+1),x,y)
 })
}
function select(item){
 sel=item;syncDevice(item)
 const a=f.a.includes(item),w=f.w.includes(item)||mode===2,r=f.rooms.includes(item)
 $('selection').textContent=a?'路由器 R'+(1+f.a.indexOf(item)):w?'墙体参数':r?'房间设置':'新路由器参数'
 $('device').hidden=w||r;$('wall').hidden=!w;$('room').hidden=!r;$('removeRow').hidden=!item

 if(r)$('roomName').value=item[4]
 if(w){
  if(item){$('material').selectedIndex=item[4];$('thick').value=item[5]}
  const m=$('material').selectedIndex
  $('thick').disabled=!materials[m][4]
  $('loss').textContent='单次穿墙衰减 '+loss([0,0,0,0,m,+$('thick').value]).toFixed(1)+' dB'
 }
 paint()
}
function tool(n){
 mode=n;anchor=drag=null;sampling=''
 Array.from($('tools').children).slice(0,5).forEach((el,i)=>el.classList.toggle('on',i===n))
 $('note').textContent=['拖动路由器调整位置，点击墙线或房间可编辑参数。','点击图纸放置一台路由器。','依次点击墙体的两个端点。','依次点击房间矩形的两个对角。','依次点击已知距离的两端，再输入实际长度。'][n]
 select(null)
}
function record(){
 dirty=true;future=[];historyList.push(snapshot());if(historyList.length>40)historyList.shift()
}
function updateChannels(){
 $('channel').replaceChildren(...channels[band()].map(c=>new Option(c,c)))
}
async function show(next){
 prepare(next);const id=++job
 let pic=null
 if(next.img){pic=new Image();pic.src=next.img;await pic.decode()}
 if(id!==job)return
 img=pic;f=next;zoom=1;grid=[]
 W=img?img.width:next.width||1600;H=img?img.height:next.heightPx||900
 $('floors').replaceChildren(...floors.map(fl=>{
  const el=document.createElement('button');el.textContent=fl.name;el.classList.toggle('on',fl===f)
  el.onclick=()=>{show(fl)};return el
 }))
 $('canvasFloor').textContent=f.name||'未命名楼层'
 $('floorName').value=f.name;$('band').selectedIndex=band();$('target').value=threshold()
 $('scale').textContent=f.scale?'图宽 '+(W*f.scale).toFixed(2)+' 米 · '+(1/f.scale).toFixed(1)+' 像素/米':'请先标定图纸'
 syncFloor();updateChannels();tool(f.scale?0:4);fit();render()
}
const point=e=>{const r=canvas.getBoundingClientRect();return [clamp((e.clientX-r.left)*W/r.width,0,W),clamp((e.clientY-r.top)*H/r.height,0,H)]}
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
function segmentDist(p,[x,y,a,b]){
 const t=clamp(((p[0]-x)*(a-x)+(p[1]-y)*(b-y))/((a-x)**2+(b-y)**2),0,1)
 return distance(p,[x+t*(a-x),y+t*(b-y)])
}
canvas.onpointerdown=e=>{
 const p=snap(point(e)),u=W/canvas.getBoundingClientRect().width
 if(sampling)return sample(p)
 if(mode===0){
  const a=f.a.find(a=>distance(a,p)<16*u)
  select(a||f.w.find(w=>segmentDist(p,w)<5*u)||f.rooms.find(r=>inside(r,...p)))
  if(a){record();drag=a;canvas.setPointerCapture(e.pointerId)}
 }else if(mode===1){
  record();f.a.push(newAP(p));tool(0);select(f.a.at(-1));render()
 }else if(!anchor){anchor=p;$('note').textContent='已选第一点，请点击第二点。按 Esc 取消。'}
 else{
  const d=distance(anchor,p)
  if(d<2)return
  if(mode===4){
   const m=Number(prompt('这段距离实际是多少米？'))
   if(m>0&&Number.isFinite(m)){record();f.scale=m/d;show(f)}else tool(4)
   return
  }
  if(mode===2){record();f.w.push([...anchor,...p,$('material').selectedIndex,+$('thick').value]);tool(2)}
  else{
   const [a,b]=anchor,[x,y]=p
   if(Math.abs(x-a)<2||Math.abs(y-b)<2)return
   const name=prompt('房间名称','房间 '+(f.rooms.length+1))
   if(name){record();f.rooms.push([Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b),name])}
   tool(3)
  }
  render()
 }
}
canvas.onpointermove=e=>{
 const p=point(e)
 if(drag){drag[0]=p[0];drag[1]=p[1];schedule()}
 if(anchor)paint(p)
 if(grid.length)readout(p)
}
let frame
function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(render)}
canvas.onlostpointercapture=()=>drag=null
canvas.onpointerup=()=>drag=null
Array.from($('tools').children).slice(0,5).forEach((el,i)=>el.onclick=()=>tool(i))
$('plus').onclick=()=>{zoom=Math.min(10,zoom*1.4);fit()}
$('minus').onclick=()=>{zoom=Math.max(.5,zoom/1.4);fit()}
$('zoom').onclick=()=>{zoom=1;fit()}
$('undo').onclick=()=>restore(historyList,future)
$('removeBtn').onclick=()=>{if(sel){record();for(const list of [f.a,f.w,f.rooms])if(list.includes(sel))list.splice(list.indexOf(sel),1);tool(0);render()}}
onkeydown=e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]'))tool(0);if(e.target.tagName==='INPUT')return
 if(document.querySelector('dialog[open]'))return
 if(e.key==='Delete')$('removeBtn').click()
 if(e.ctrlKey&&e.key==='z')$('undo').click()
 if(e.ctrlKey&&e.key==='y')$('redo').click()}
$('opacity').oninput=()=>paint()
$('layer').onchange=render
for(const [id,key] of [['power',2],['channel',3],['thick',5],['material',4],['roomName',4],['target',0],['floorName',0]]){
 $(id).onchange=e=>{
  const el=e.target
  if(el.type==='number')el.value=clamp(+el.value,+el.min,+el.max)
  if(id==='material')$('thick').value=materials[el.selectedIndex][4]||10
  if(id==='target'){record();f.target=+el.value}
  else if(id==='floorName'){record();f.name=el.value.trim()||'楼层';show(f);return}
  else if(sel){record();if(id==="power"||id==="channel")changeRadio(id,+el.value);else sel[key]=id==='roomName'?el.value:id==='material'?el.selectedIndex:+el.value
   if(id==='material'){sel[5]=+$('thick').value;sel.length=6}}
  select(sel);render()
 }
}

$('help').onclick=()=>$('guide').showModal()
const blank=name=>({name,img:'',scale:.025,w:[],a:[],rooms:[]})
function add(fl){if(floors.length)record();else historyList=future=[];floors.push(fl);dirty=true;show(fl)}
function proceed(){return !dirty||confirm('还有未保存的修改，确定继续吗？')}
$('newBtn').onclick=()=>{if(!proceed())return;const name=prompt('项目名称','新建项目');if(name){$('title').textContent=name;floors=[];add(blank('一层'))}}
$('addFloor').onclick=()=>add(blank('楼层 '+(floors.length+1)))
$('drop').onclick=()=>{if(floors.length===1)return alert('项目至少保留一层');if(confirm('移除当前楼层及其全部点位？')){record();floors.splice(floors.indexOf(f),1);show(floors[0])}}
function download(url,name){const a=document.createElement('a');a.href=url;a.download=name;a.click()}
$('save').onclick=()=>{
 const name=$('title').textContent,url=URL.createObjectURL(new Blob([JSON.stringify({name,floors,version:2,materials,active:floors.indexOf(f)})],{type:'application/json'}))
 download(url,name+'.json');setTimeout(()=>URL.revokeObjectURL(url),30000);dirty=false;syncSaveState()
}
$('exportBtn').onclick=()=>{
 if(!grid.length)return alert('请先标定并放置路由器')
 select(null);paint()
 const out=document.createElement('canvas'),c=out.getContext('2d')
 out.width=Math.max(1200,W);out.height=H+110
 c.fillStyle='white';c.fillRect(0,0,out.width,out.height);c.save();c.translate((out.width-W)/2,60);drawPlan(c,Math.max(1,W/1000));c.restore()
 c.fillStyle='#12243d';c.font='bold 24px Microsoft YaHei'
 c.fillText([$('title').textContent,f.name,$('band').value,$('layer').value,$('source').value+' 面积覆盖率 '+$('coverage').textContent].join('   ·   '),24,38,out.width-48)
 const g=c.createLinearGradient(120,0,360,0),l=$('layer').selectedIndex
 const stops=colors
 if(l!==3)stops.forEach((rgb,i)=>g.addColorStop(i/(stops.length-1),'rgb('+rgb.join(',')+')'))

 c.fillStyle=g;c.fillRect(120,H+80,240,10);c.fillStyle='#12243d';c.font='18px Microsoft YaHei'
 c.fillText($('low').textContent,24,H+92);c.fillText($('high').textContent+'     '+$('scope').textContent+'     以现场实测为准',370,H+92)
 download(out.toDataURL(),f.name+'-热力图.png')
}
// Greedy search over indoor candidates, with existing positions as baseline.
function action(id,label,parent,run){
 const el=document.createElement('button');el.id=id;el.textContent=label;el.onclick=run
 $(parent).after(el);return el
}
action('opt','优化位置','auto',()=>{
 if(!f.scale||!f.a.length||!f.rooms.length)return alert('请先标定、框选房间并放置路由器。')
 $('source').selectedIndex=0;render()
 const before=$('coverage').textContent,samples=[],candidates=[]
 for(const [x,y,a,b] of f.rooms){
  for(let i=0;i<8;i++)for(let j=0;j<6;j++)samples.push([x+(a-x)*(i+.5)/8,y+(b-y)*(j+.5)/6,(a-x)*(b-y)])
  for(const i of [.25,.5,.75])for(const j of [.25,.75])candidates.push([x+(a-x)*i,y+(b-y)*j])
 }
 record()
 for(const a of f.a){
  const targets=samples.filter(([x,y])=>!f.a.some(b=>a!==b&&signal(b,x,y)>=threshold()))
  const score=p=>targets.reduce((sum,[x,y,weight])=>sum+(signal(p,x,y)>=threshold()?weight:0),0)
  let best=score(a)
  for(const [x,y] of candidates){
   const v=score([x,y,...a.slice(2)])
   if(v>best){best=v;a[0]=x;a[1]=y}
  }
 }
 tool(0);render();$('note').textContent='面积覆盖率 '+before+' → '+$('coverage').textContent+'。已试排房间内的候选位置，请核对实际插座和安装条件。可撤销或重新分配信道。'
}).style.marginTop='8px'

function syncSaveState(){
 const el=$('saveState')
 if(!el)return
 el.textContent=dirty?'有未保存修改':'已保存';el.classList.toggle('dirty',dirty)
}
function syncProjectTitle(){
 const input=$('projectName')
 if(input){$('title').textContent=input.value.trim()||'未命名项目'}
}
function syncFloorNameFromCard(){
 $('canvasFloor').textContent=f.name||'未命名楼层'
}
$('title').onclick=()=>{
 if($('title').querySelector('input'))return
 const input=document.createElement('input'),current=$('title').textContent
 input.id='projectName';input.value=current
 input.style.cssText='min-width:240px;height:32px;color:#142033'
 $('title').textContent='';$('title').append(input);input.focus();input.select()
 input.onkeydown=e=>{if(e.key==='Enter'){syncProjectTitle();dirty=true}}
 input.onblur=()=>{syncProjectTitle();dirty=true;syncSaveState()}
}

const dataURL=blob=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)})
$('openBtn').onclick=()=>{if(proceed())$('project').click()}
$('importBtn').onclick=()=>$('file').click()
onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}
onresize=()=>{if(W)fit()}
setInterval(syncSaveState,500)
