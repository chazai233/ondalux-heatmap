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

// Sequential ramp, weak -> strong: navy, blue, cyan, green, yellow, orange, red (no purple).
const colors=[[11,42,91],[31,111,181],[39,180,214],[60,197,138],[181,222,74],[251,209,59],[245,138,47],[214,58,44]]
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
  const bx=bounds()
  ctx.save();ctx.beginPath();ctx.rect(bx[0],bx[1],bx[2]-bx[0],bx[3]-bx[1]);ctx.clip()
  ctx.fillStyle='#ffffffa6';ctx.fillRect(bx[0],bx[1],bx[2]-bx[0],bx[3]-bx[1]);ctx.imageSmoothingEnabled=false;ctx.globalAlpha=1-$('opacity').value/100;ctx.drawImage(heat,0,0,W,H);ctx.globalAlpha=1;ctx.imageSmoothingEnabled=true
  contours(ctx,u)
  ctx.restore()
 }
 axes(ctx,u)
 ctx.textAlign='center';ctx.textBaseline='middle'
 for(const r of f.rooms){
  const [x,y,a,b,name]=r
  if(r===sel||mode===3){ctx.strokeStyle=r===sel?'#0267ff':'#1236';ctx.lineWidth=(r===sel?2:1)*u;ctx.setLineDash([4*u,3*u]);ctx.strokeRect(x,y,a-x,b-y);ctx.setLineDash([])}
  let txt=name
  if((a-x)/u<60)txt=name.split(' ')[0]
  ctx.save()
  if(f.a.some(p=>Math.abs(p[0]-(x+a)/2)<55*u&&Math.abs(p[1]-(y+b)/2)<26*u))ctx.translate(0,30*u)
  ctx.translate((x+a)/2,(y+b)/2)
  const area=f.scale?(a-x)*(b-y)*f.scale*f.scale:0,sub=area?area.toFixed(1)+' m²':''
  ctx.font='600 '+13*u+'px Microsoft YaHei, sans-serif'
  ctx.lineJoin='round';ctx.lineWidth=4*u;ctx.strokeStyle='#ffffffd9'
  ctx.strokeText(txt,0,sub?-7*u:0,Math.max(1,a-x-8*u));ctx.fillStyle=r===sel?'#00756b':'#16283c';ctx.fillText(txt,0,sub?-7*u:0,Math.max(1,a-x-8*u))
  if(sub){ctx.font='500 '+10.5*u+'px Microsoft YaHei, sans-serif';ctx.strokeText(sub,0,8*u);ctx.fillStyle='#44586a';ctx.fillText(sub,0,8*u)}
  ctx.restore()
 }
 overlay(ctx,u);for(const w of f.w)line(ctx,w,w===sel?'#006cff':'#20344ae0',(w===sel?4:1.6)*u)
 if(preview&&anchor)line(ctx,[...anchor,...preview],'#0079ff',2*u)
 f.a.forEach(([x,y,,,cfg],i)=>{
  const on=sel===f.a[i],radio=cfg?.radios?.[band()]
  ctx.beginPath();ctx.arc(x,y,11*u,0,Math.PI*2);ctx.fillStyle='#ffffff';ctx.fill();ctx.lineWidth=2*u;ctx.strokeStyle=on?'#1666f5':'#0a4f66';ctx.stroke()
  ctx.beginPath();ctx.arc(x,y,4.2*u,0,Math.PI*2);ctx.fillStyle=on?'#1666f5':'#0a4f66';ctx.fill()
  for(const r of [7.5,9.5]){ctx.beginPath();ctx.arc(x,y,r*u,-2.35,-.8);ctx.lineWidth=1*u;ctx.strokeStyle=on?'#1666f5':'#0a4f66';ctx.stroke()}
  const label='R'+(i+1),sub=radio?['2.4G','5G','6G'][band()]+' · 信道 '+radio.channel:'',h=sub?34*u:20*u
  ctx.font='700 '+12*u+'px Microsoft YaHei, sans-serif'
  const w=Math.max(ctx.measureText(label).width,sub?ctx.measureText(sub).width*0.9:0)+14*u
  ctx.beginPath();ctx.roundRect(x+16*u,y-h/2,w,h,4*u);ctx.fillStyle='#ffffffee';ctx.fill();ctx.lineWidth=1*u;ctx.strokeStyle='#9fb2c0';ctx.stroke()
  ctx.textAlign='left';ctx.fillStyle='#0a3a4d';ctx.fillText(label,x+23*u,sub?y-7*u:y)
  if(sub){ctx.font='500 '+10*u+'px Microsoft YaHei, sans-serif';ctx.fillStyle='#46596a';ctx.fillText(sub,x+23*u,y+8*u)}
  ctx.textAlign='center'
 })
 mapKey(ctx,u)
}
function bounds(){
 if(f.w.length<4)return [0,0,W,H]
 const xs=f.w.flatMap(w=>[w[0],w[2]]),ys=f.w.flatMap(w=>[w[1],w[3]])
 return [Math.max(0,Math.min(...xs)),Math.max(0,Math.min(...ys)),Math.min(W,Math.max(...xs)),Math.min(H,Math.max(...ys))]
}
function axes(ctx,u){
 // Scientific-plot frame: metric ticks, light grid, title. Origin is the top-left of the wall bounds.
 if(!f.scale)return
 const bx=bounds(),px=1/f.scale,spans=[1,2,5,10,20,50],m=spans.find(v=>v*px>=70*u)||50,sp=m*px
 ctx.save()
 ctx.font='500 '+10.5*u+'px Microsoft YaHei, sans-serif';ctx.fillStyle='#33495e';ctx.strokeStyle='#33495e'
 ctx.lineWidth=1*u;ctx.strokeRect(bx[0],bx[1],bx[2]-bx[0],bx[3]-bx[1])
 ctx.textAlign='center';ctx.textBaseline='top'
 for(let x=bx[0],i=0;x<=bx[2]+.5;x+=sp,i++){
  ctx.beginPath();ctx.moveTo(x,bx[3]);ctx.lineTo(x,bx[3]+5*u);ctx.stroke()
  if(i&&x<bx[2]-8*u){ctx.save();ctx.setLineDash([2*u,4*u]);ctx.strokeStyle='#0b1f3a38';ctx.beginPath();ctx.moveTo(x,bx[1]);ctx.lineTo(x,bx[3]);ctx.stroke();ctx.restore()}
  ctx.fillText(i*m,x,bx[3]+7*u)
 }
 ctx.textAlign='right';ctx.textBaseline='middle'
 for(let y=bx[1],i=0;y<=bx[3]+.5;y+=sp,i++){
  ctx.beginPath();ctx.moveTo(bx[0]-5*u,y);ctx.lineTo(bx[0],y);ctx.stroke()
  if(i&&y<bx[3]-8*u){ctx.save();ctx.setLineDash([2*u,4*u]);ctx.strokeStyle='#0b1f3a38';ctx.beginPath();ctx.moveTo(bx[0],y);ctx.lineTo(bx[2],y);ctx.stroke();ctx.restore()}
  ctx.fillText(i*m,bx[0]-8*u,y)
 }
 ctx.textAlign='left';ctx.textBaseline='bottom';ctx.font='700 '+12.5*u+'px Microsoft YaHei, sans-serif';ctx.fillStyle='#12243d'
 ctx.fillText((f.name||'')+' · '+($('layer').selectedOptions[0]?.text||'')+' · '+($('band').selectedOptions[0]?.text||''),bx[0],bx[1]-8*u)
 ctx.textAlign='right';ctx.font='500 '+10.5*u+'px Microsoft YaHei, sans-serif';ctx.fillStyle='#33495e';ctx.fillText('x / y  (m)',bx[2],bx[1]-8*u)
 ctx.restore()
}
function contours(ctx,u){
 const r=lastCompute
 if(!r||r.layer!==0||r.source===2||!r.cols)return
 const {values:v,cols,rows}=r,cw=W/cols,ch=H/rows,t=threshold()
 const levels=[-80,-75,-70,-65,-60,-55,-50].filter(l=>Math.abs(l-t)>1.5)
 const run=(level,color,width,dash)=>{
  ctx.beginPath()
  const at=(i,j)=>v[j*cols+i],p=(i,j)=>[(i+.5)*cw,(j+.5)*ch]
  const lerp=(i1,j1,i2,j2)=>{const a=at(i1,j1),b=at(i2,j2),k=(level-a)/(b-a||1),[x1,y1]=p(i1,j1),[x2,y2]=p(i2,j2);return [x1+(x2-x1)*k,y1+(y2-y1)*k]}
  for(let j=0;j<rows-1;j++)for(let i=0;i<cols-1;i++){
   const c=(at(i,j)>=level?1:0)|(at(i+1,j)>=level?2:0)|(at(i+1,j+1)>=level?4:0)|(at(i,j+1)>=level?8:0)
   if(c===0||c===15)continue
   const T=()=>lerp(i,j,i+1,j),R=()=>lerp(i+1,j,i+1,j+1),B=()=>lerp(i,j+1,i+1,j+1),L=()=>lerp(i,j,i,j+1)
   const segs={1:[[L,T]],2:[[T,R]],3:[[L,R]],4:[[R,B]],5:[[L,T],[R,B]],6:[[T,B]],7:[[L,B]],8:[[L,B]],9:[[T,B]],10:[[T,R],[L,B]],11:[[R,B]],12:[[L,R]],13:[[T,R]],14:[[L,T]]}[c]
   for(const [m,n] of segs){const a=m(),b=n();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1])}
  }
  ctx.lineWidth=width*u;ctx.strokeStyle=color;ctx.setLineDash(dash.map(d=>d*u));ctx.lineJoin='round';ctx.stroke();ctx.setLineDash([])
 }
 for(const l of levels)run(l,'#0b1f3a66',.7,[])
 run(t,'#0b1f3a',1.6,[7,4])
}
function mapKey(ctx,u){
 if(!f.scale)return
 const bx=bounds(),meters=[1,2,5,10,20].find(m=>m/f.scale*1>90*u)||20,len=meters/f.scale,x=bx[0],y=Math.min(H-14*u,bx[3]+(f.keyPad||36)*u)
 ctx.save();ctx.strokeStyle='#26384a';ctx.fillStyle='#26384a';ctx.lineWidth=1.4*u
 ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+len,y);ctx.moveTo(x,y-5*u);ctx.lineTo(x,y+5*u);ctx.moveTo(x+len/2,y-3*u);ctx.lineTo(x+len/2,y+3*u);ctx.moveTo(x+len,y-5*u);ctx.lineTo(x+len,y+5*u);ctx.stroke()
 ctx.font='500 '+11*u+'px Microsoft YaHei, sans-serif';ctx.textAlign='left';ctx.textBaseline='bottom';ctx.fillText('0',x-2*u,y-7*u);ctx.textAlign='right';ctx.fillText(meters+' m',x+len+2*u,y-7*u)
 const nx=Math.min(W-16*u,bx[2]+(W-bx[2])/2),ny=bx[1]+34*u
 ctx.beginPath();ctx.moveTo(nx,ny-12*u);ctx.lineTo(nx+6*u,ny+8*u);ctx.lineTo(nx,ny+4*u);ctx.lineTo(nx-6*u,ny+8*u);ctx.closePath();ctx.fill()
 ctx.textAlign='center';ctx.textBaseline='bottom';ctx.fillText('N',nx,ny-14*u)
 if(lastCompute?.layer===0&&lastCompute.source!==2){ctx.textAlign='left';ctx.textBaseline='middle';ctx.setLineDash([7*u,4*u]);ctx.lineWidth=1.8*u;ctx.beginPath();ctx.moveTo(x+len+60*u,y);ctx.lineTo(x+len+90*u,y);ctx.stroke();ctx.setLineDash([]);ctx.fillText('达标线 '+threshold()+' dBm · 细线每 5 dB',x+len+98*u,y)}
 ctx.restore()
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
 out.width=Math.max(1200,W);out.height=H+130
 c.fillStyle='white';c.fillRect(0,0,out.width,out.height);c.save();c.translate((out.width-W)/2,60);drawPlan(c,Math.max(1,W/1000));c.restore()
 c.fillStyle='#12243d';c.font='bold 24px Microsoft YaHei'
 c.fillText([$('title').textContent,f.name,$('band').value,$('layer').value,$('source').value+' 面积覆盖率 '+$('coverage').textContent].join('   ·   '),24,38,out.width-48)
 const l=$('layer').selectedIndex,y0=H+84
 c.fillStyle='#e3eaf0';c.fillRect(24,H+66,out.width-48,1)
 c.fillStyle='#44586a';c.font='600 14px Microsoft YaHei';c.textAlign='left';c.fillText($('layer').value,24,y0+4)
 if(l!==3){
  const g=c.createLinearGradient(150,0,450,0);colors.forEach((rgb,i)=>g.addColorStop(i/(colors.length-1),'rgb('+rgb.join(',')+')'))
  c.fillStyle=g;c.fillRect(150,y0-6,300,12);c.strokeStyle='#8a9aa8';c.lineWidth=1;c.strokeRect(150.5,y0-5.5,299,11)
  c.fillStyle='#44586a';c.font='12px Microsoft YaHei';c.textAlign='center'
  const tb=[...$('ticks').children];tb.forEach((e,i)=>{const x=150+300*i/Math.max(1,tb.length-1);c.fillRect(x-.5,y0+6,1,4);c.fillText(e.textContent,x,y0+22)});c.textAlign='left';c.fillText($('high').textContent,460,y0+4)
 }
 c.textAlign='right';c.fillStyle='#44586a';c.font='12px Microsoft YaHei'
 c.fillText($('scope').textContent+'  ·  '+new Date().toLocaleDateString('zh-CN')+'  ·  预测结果，以现场实测为准',out.width-24,y0+4)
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
