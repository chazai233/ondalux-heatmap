const make=tag=>document.createElement(tag)
async function texture(l,b,s,k){
 const c=make('canvas'),h=make('canvas'),g=c.getContext('2d')
 c.width=l.width;c.height=l.heightPx
 g.fillStyle='white';g.fillRect(0,0,c.width,c.height)
 if(l.img){const pic=new Image();pic.src=l.img;await pic.decode();g.drawImage(pic,0,0)}
 const result=surface(l,b,s,k,c.width,c.height,h)
 if(result&&k!==3){
  g.globalAlpha=1-$('opacity').value/100;g.globalCompositeOperation='multiply'
  g.drawImage(h,0,0,c.width,c.height);g.globalAlpha=1;g.globalCompositeOperation='source-over'
 }
 return {c,result}
}
let yaw,pitch,panX,panY,magnify,sceneJob=0
function camera(){
 $('world').style.transform='translate('+panX+'px,'+panY+'px) rotateX('+pitch+'deg) rotateZ('+yaw+'deg) scale3d('+[magnify,magnify,magnify]+')'
}
function resetCamera(){yaw=-25;pitch=54;panX=panY=0;magnify=1;camera()}
function bindCamera(){
 const v=$('viewport'),touches=new Map()
 v.oncontextmenu=e=>e.preventDefault()
 v.onpointerdown=e=>{v.setPointerCapture(e.pointerId);touches.set(e.pointerId,[e.clientX,e.clientY])}
 v.onlostpointercapture=e=>touches.delete(e.pointerId)
 v.onpointermove=e=>{
  const prev=touches.get(e.pointerId)
  if(!prev)return
  const p=[e.clientX,e.clientY],dx=p[0]-prev[0],dy=p[1]-prev[1]
  if(touches.size===2){
   const other=[...touches.values()].find(t=>t!==prev)
   magnify=clamp(magnify*distance(other,p)/Math.max(1,distance(other,prev)),.2,5)
  }else if(e.buttons!==1){panX+=dx;panY+=dy}
  else{yaw+=dx*.4;pitch=clamp(pitch-dy*.4,0,88)}
  touches.set(e.pointerId,p);camera()
 }
 v.onwheel=e=>{e.preventDefault();magnify=clamp(magnify*Math.exp(-e.deltaY*.001),.2,5);camera()}
 resetCamera()
}
async function scene(){
 const token=++sceneJob,world=$('world'),v=$('viewport')
 world.replaceChildren()
 const size=Math.max(...floors.map(l=>Math.max(l.width,l.heightPx)*l.scale),elevate(floors.length,'height'),1)
 const unit=Math.min(v.clientWidth*.64,v.clientHeight*.9)/size
 const move=(x,y,z)=>'translate3d('+x+'px,'+y+'px,'+z+'px)'
 function face(el,w,h,tr,color){
  Object.assign(el.style,{position:'absolute',width:w+'px',height:h+'px',transformOrigin:'0 0',transform:tr,backgroundColor:color})
  world.append(el);return el
 }
 for(const [i,l] of floors.entries()){
  if(!l.scale||l!==f&&$('solo').checked)continue
  const {c}=await texture(l,band(),$('source').selectedIndex,$('layer').selectedIndex)
  if(token!==sceneJob)return
  const s=l.scale*unit,w=l.width*s,h=l.heightPx*s,z=(elevate(i,'height')-elevate(floors.length,'height')/2)*unit
  const x=(l.dx||0)*unit-f.width*f.scale*unit/2,y=(l.dy||0)*unit-f.heightPx*f.scale*unit/2
  face(c,w,h,move(x,y,z),'white').style.opacity=l===f?.92:.34
  const label=face(make('span'),120,24,move(x-110,y,z)+' rotateX(-80deg)','#163248')
  label.textContent=l.name
  if($('walls3').checked)for(const [a,b,d,e,m,t] of l.w){
   const len=Math.hypot(d-a,e-b)*s,th=t*unit/100,height=(l.height??3)*unit*.94
   const tr=move(x+a*s,y+b*s,z)+' rotateZ('+Math.atan2(e-b,d-a)+'rad)'
   const color='hsla('+(190+m*24)+',55%,36%,'+(l===f?.58:.22)+')'
   for(const side of [-th/2,th/2])face(make('div'),len,height,tr+move(0,side,0)+' rotateX(90deg)',color)
   for(const end of [0,len])face(make('div'),th,height,tr+move(end,-th/2,0)+' rotateZ(90deg) rotateX(90deg)',color)
   face(make('div'),len,th,tr+move(0,-th/2,height),color)
  }
  l.a.forEach(([a,b,,,m],n)=>{
   const dot=face(make('span'),24,24,move(x+a*s-12,y+b*s-12,z+m.height*unit)+' rotateZ('+(-yaw)+'deg)','#063e50')
   dot.textContent='R'+(n+1);dot.style.borderRadius='50%'
  })
 }
}
function errors(l,b){
 const fn=evaluator(l,b,0),rows=[],strongest=new Map()
 if(fn)for(const r of l.samples||[]){
  if(r.sim||r.band!==b||l.ssid&&r.ssid!==l.ssid)continue
  const key=[r.x,r.y,r.time].join(',')
  if(!strongest.has(key)||strongest.get(key).rssi<r.rssi)strongest.set(key,r)
 }
 for(const r of strongest.values()){
  const pred=fn(r.x,r.y)[0]
  rows.push([r.ssid,r.rssi,pred.toFixed(1),r.rssi-pred])
 }
 return rows
}
function summary(rows){
 return rows.length?'样本 '+rows.length+' · 平均误差 '+(rows.reduce((a,r)=>a+r[3],0)/rows.length).toFixed(2)+' dB · RMSE '+Math.sqrt(rows.reduce((a,r)=>a+r[3]**2,0)/rows.length).toFixed(2)+' dB':'无匹配的实测与预测'
}
function table(rows){
 const t=make('table')
 for(const row of rows){const tr=t.insertRow();for(const cell of row)tr.insertCell().textContent=cell??''}
 return t
}
async function report(){
 const out=$('printout'),source=$('source').selectedIndex,k=$('layer').selectedIndex
 out.replaceChildren()
 const title=make('h1');title.textContent=$('title').textContent+' · 无线覆盖报告'
 out.append(title,$('source').value+' / '+$('layer').value+' · 预测仅用于规划，现场须复测。')
 for(const l of floors)for(let b=0;b<3;b++){
  const {c,result}=await texture(l,b,source,k)
  if(!result)continue
  const g=c.getContext('2d'),page=make('article'),h=make('h2')
  h.textContent=l.name+' · '+bands[b]+' · '+(source===2?'达标率差 ':'达标率 ')+pct(result.all)
  g.lineWidth=c.width/550;g.strokeStyle='#334657'
  for(const w of l.w){g.beginPath();g.moveTo(...w.slice(0,2));g.lineTo(...w.slice(2,4));g.stroke()}
  g.font='bold '+c.width/55+'px sans-serif'
  l.a.forEach((a,i)=>g.fillText('R'+(i+1),a[0],a[1]))
  const fn=evaluator(l,b,source),gaps=[]
  if(source!==2)for(let j=0;j<10;j++)for(let i=0;i<16;i++){
   const x=(i+.5)*c.width/16,y=(j+.5)*c.height/10
   if(!fn(x,y)[1]&&gaps.length<10&&gaps.every(p=>distance([x,y],p)>c.width*.12)){
    gaps.push([x,y]);g.fillStyle='#912134';g.fillText('盲'+gaps.length,x,y)
   }
  }
  page.append(h,c,'色标 '+rangeFor(k,source).join(' ')+' · 要求 ≥ '+(l.target??-67)+' dBm，SNR ≥ '+(l.snr??25)+' dB。'+(gaps.length?'优先在编号盲点复测并试调 AP 位置，检查墙损和同频干扰。':'请核对边缘及漫游区域。'),make('br'),summary(errors(l,b)))
  out.append(page)
 }
 out.append(table(deviceTable()));window.print()
}
