let pending=[],revision=0,activeWall=null
function drawPreview(highlight=activeWall){
 const c=$('preview'),g=c.getContext('2d')
 c.width=W;c.height=H
  g.fillStyle='white';g.fillRect(0,0,W,H);g.globalAlpha=.72;g.drawImage(img,0,0);g.globalAlpha=1
 for(const [i,w] of pending.entries()){
  g.strokeStyle=w===highlight?'#ed2350':w[5]>=15?'#e37614':'#1665cb'
  g.lineWidth=Math.max(W/450,w[5]/100/f.scale)*(w===highlight?1.8:1)
  g.globalAlpha=w===highlight?1:.88
  g.beginPath();g.moveTo(w[0],w[1]);g.lineTo(w[2],w[3]);g.stroke()
  g.globalAlpha=1
  const mx=(w[0]+w[2])/2,my=(w[1]+w[3])/2
  g.fillStyle='#10243e';g.beginPath();g.arc(mx,my,Math.max(10,W/120),0,Math.PI*2);g.fill()
  g.fillStyle='#fff';g.font='bold '+Math.max(10,W/125)+'px sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(i+1,mx,my)
 }
}
function listWalls(){
 $('candidates').replaceChildren()
 const fields=[
  ['x1','起点 X'],['y1','起点 Y'],['x2','终点 X'],['y2','终点 Y'],
  ['material','材质'],['thick','厚度 cm']
 ]
 for(const [i,w] of pending.entries()){
  const card=make('div'),head=make('div'),tools=make('div')
  card.className='candidate';card.dataset.index=i
  head.className='candidate-tools'
  const badge=make('b');badge.textContent='墙 '+(i+1)
  const type=make('span');type.textContent=w[5]>=15?'厚墙':'薄墙';type.style.color=w[5]>=15?'#bd6b13':'#1761b4';type.style.fontSize='11px'
  const length=make('span');length.textContent=(distance(w,w.slice(2))*f.scale).toFixed(2)+' m';length.style.cssText='font-size:11px;color:#66758a'
  const edit=make('button');edit.textContent='定位';edit.onclick=()=>{activeWall=w;drawPreview(w);$('preview').scrollIntoView({block:'center'})}
  const remove=make('button');remove.textContent='剔除';remove.className='danger';remove.onclick=()=>{pending.splice(i,1);activeWall=null;listWalls()}
  const materialSummary=make('span');materialSummary.textContent=materials[w[4]]?.[0]||'';materialSummary.style.cssText='font-size:10px;color:#8190a2'
  head.append(badge,type,length,materialSummary,edit,remove)
  card.append(head)
  for(const [j,[key,label]] of fields.entries()){
   const field=make('label'),el=make(j===4?'select':'input')
   field.append(document.createTextNode(label))
   if(j===4)el.replaceChildren(...materials.map((m,n)=>new Option(m[0],n)))
   else {el.type='number';el.step=j===5?'1':j===4?'1':j>=4?'1':'1'}
   el.value=w[j]
   el.setAttribute('aria-label',label)
   el.oninput=()=>{
     const val=clamp(+el.value,j===5?1:0,j===5?150:j===4?materials.length-1:j%2?H:W)
     if(Number.isFinite(val)){w[j]=val;if(j===4){w.length=6;materialSummary.textContent=materials[val][0]}activeWall=w;drawPreview(w);length.textContent=(distance(w,w.slice(2))*f.scale).toFixed(2)+' m';type.textContent=w[5]>=15?'厚墙':'薄墙'}
   }
   field.append(el);card.append(field)
  }
  card.onmouseenter=()=>{activeWall=w;drawPreview(w)}
  $('candidates').append(card)
 }
 drawPreview(activeWall)
}
async function detect(){
 if(!f.img||!f.scale)return alert('先导入底图并标定')
 const id=++revision,base=f
 if(!$('review').open)$('review').showModal()
 $('origin').textContent='本机识别中…';pending=[];listWalls();$('accept').disabled=true
 try{
  const run=async pdf=>post('detect/'+(pdf?f.page:0)+'/'+$('sense').value,await (await fetch(pdf?f.pdf:f.img)).blob())
  let result=await run(!!f.pdf)
  if(f.pdf&&(!result.vector||!result.walls.length))result=await run(false)
  if(id!==revision||f!==base)return
  pending=result.walls.map(w=>{
   const t=clamp(Math.round(w[4]*f.scale*100),1,150)
   return [...w.slice(0,4).map(Math.round),t>=15?5:1,t]
  })
  $('origin').textContent=(result.vector?'PDF 矢量路径':'图像墨迹')+' · '+pending.length+' 条候选 · 阈值 '+(result.threshold??'—')
  listWalls();$('accept').disabled=false
 }catch{$('origin').textContent='识别失败，请检查 PDFium、OpenCV 和文件大小'}
}
$('review').onclose=()=>revision++
$('detect').onclick=$('again').onclick=detect
$('mapping').onclick=()=>{
 const v=prompt('输入薄墙和厚墙的材质序号，以逗号分隔\n'+materials.map((m,i)=>i+' '+m[0]).join(' / '),'1,5')?.split(',').map(Number)
 if(v?.length===2&&v.every(i=>materials[i])){pending.forEach(w=>w[4]=v[+(w[5]>=15)]);listWalls()}
}
$('accept').onclick=()=>{
 const covered=(a,b)=>{
  const tolerance=Math.max(3,Math.min(a[5],b[5])/200/f.scale)
  return segmentDist(b,a)<=tolerance&&segmentDist(b.slice(2),a)<=tolerance
 }
 const n=f.w.length,lengthOf=w=>distance(w,w.slice(2))
 for(const w of pending.slice().sort((a,b)=>lengthOf(b)-lengthOf(a))){
  if(!lengthOf(w)||f.w.some(q=>covered(q,w)))continue
  if(f.w.length===n)record()
  f.w.push(w)
 }
 $('review').close();tool(0);render();$('note').textContent='合并 '+(f.w.length-n)+' 条墙，可整批撤销。'
}
$('review').onclose=()=>{revision++;activeWall=null}
function field(){
 const rows=errors(f,band())
 $('summary').textContent=summary(rows)
 $('errors').replaceChildren(table([['SSID','实测','最强预测','误差 dB'],...rows.map(r=>[...r.slice(0,3),r[3].toFixed(1)])]))
 $('ssid').value=f.ssid||'';$('kriging').checked=!!f.kriging
 if(!$('field').open)$('field').showModal()
}
$('survey').onclick=()=>f.scale?field():alert('请先标定')
for(const id of ['ssid','kriging'])$(id).onchange=()=>{record();f[id]=id==='ssid'?$(id).value:$(id).checked;field();render()}
for(const id of ['manual','sim','scan'])$(id).onclick=()=>{$('field').close();tool(0);sampling=id;$('note').textContent='点选勘测位置，Esc 取消'}
addEventListener('keydown',e=>{if(e.key==='Escape')sampling=''})
async function sample([x,y]){
 const mode=sampling,l=f,time=Date.now(),b=band()
 sampling=''
 let rows=[]
 if(mode==='scan'){
  try{rows=(await post('scan','1')).filter(r=>r.rssi<0&&r.frequency_mhz>2400).map(r=>({...r,...channelOf(r.frequency_mhz)}))}
  catch{return alert('扫描不可用。请检查 pywifi、网卡、系统服务和位置权限，或导入 CSV。')}
 }else if(mode==='sim'){
  rows=f.a.flatMap((a,i)=>{
   const r=radio(a,b)
   return r&&!r.off?[{sim:true,ssid:'模拟',bssid:'模拟-'+i,channel:r.channel,band:b,rssi:signal(a,x,y)}]:[]
  })
 }else{
  const ssid=prompt('SSID'),bssid=prompt('BSSID'),channel=+prompt('主信道',channels[b][0]),rssi=+prompt('RSSI dBm'),security=prompt('安全类型','unknown')
  if(ssid&&bssid&&channel>0&&rssi<0)rows=[{ssid,bssid,channel,band:b,rssi,security}]
 }
 if(!rows.length||l!==f)return alert('未获得有效样本，请检查当前频段和网卡。')
 record();f.samples.push(...rows.map(r=>({...r,x,y,time})));render();$('note').textContent='已记录 '+rows.length+' 项'+(mode==='sim'?'模拟样本':'实测')
}
$('loadCSV').onclick=()=>$('csvFile').click()
async function importSurvey(file){
 const rows=(await post('csv',file)).map(r=>({x:+r.x_m/f.scale,y:+r.y_m/f.scale,time:+r.timestamp_ms||0,ssid:r.ssid||'',bssid:r.bssid,rssi:+r.rssi_dbm,security:r.security||'unknown',...channelOf(+r.frequency_mhz)}))
 if(!rows.length||rows.some(r=>!r.bssid||![r.x,r.y,r.rssi,r.channel].every(Number.isFinite)||r.rssi>=0||r.channel<1))throw Error()
 record();f.samples.push(...rows);field();render()
}
$('writeCSV').onclick=()=>csv('实测',[['point','x_m','y_m','timestamp_ms','ssid','bssid','rssi_dbm','frequency_mhz','security'],...f.samples.filter(r=>!r.sim).map((r,i)=>[i+1,r.x*f.scale,r.y*f.scale,r.time,r.ssid,r.bssid,r.rssi,freq(r.band,r.channel),r.security])])
function demo(i){
 const c=make('canvas'),g=c.getContext('2d')
 c.width=1200;c.height=780;g.fillStyle='white';g.fillRect(0,0,1200,780)
 const w=[[40,40,1160,40],[40,680,1160,680],[40,40,40,680],[1160,40,1160,680]]
 const rooms=[]
 function stroke(x,y,a,b){g.beginPath();g.moveTo(x,y);g.lineTo(a,b);g.stroke()}
 function box(x,y,width,height,r=2,fill='#ffffff'){g.beginPath();g.roundRect(x,y,width,height,r);g.fillStyle=fill;g.fill();g.stroke()}
 g.strokeStyle='#afbdc6';g.lineWidth=2
 function row(edges,names,top){
  const y=top?290:410, dy=top?-1:1
  let start=edges[0]
  names.forEach((name,j)=>{
   const x=edges[j],end=edges[j+1],door=j%2?x+20:end-70
   rooms.push([x+5,top?45:415,end-5,top?285:675,name])
   if(j)w.push([x,y,x,top?40:680])
   // Continuous corridor walls run between doors, across partition junctions.
   w.push([start,y,door,y])
   start=door+48
   if(j===names.length-1)w.push([start,y,end,y])
   stroke(door,y,door,y+dy*48)
   g.beginPath();g.arc(door,y,48,0,dy*Math.PI/2,top);g.stroke()
  })
 }
 row([40,365,805,1160],['会议室','设计部','经理室'],true)
 row([40,305,775,955,1160],['接待区','工程部','洽谈室','茶水间'],false)
 function furniture(){
  g.strokeStyle='#b4c0ca';g.lineWidth=1.1
  const desks=(x,y,n)=>{for(let j=0;j<n;j++){box(x+j*78,y-39,78,39,1);box(x+j*78,y,78,39,1)}}
  box(80,113,240,74,10);desks(428,143,4);desks(577,577,2);desks(360,577,2)
  box(939,126,132,48,2)
  for(let j=0;j<4;j++){box(1117,80+j*42,30,42,1);box(430+j*42,251,42,26,1)}
  box(86,602,155,51,6);box(817,527,96,74,10)
  box(1112,438,34,225,1);box(970,630,142,33,1)
 }
 furniture()
 g.strokeStyle='#344659';g.lineWidth=8;g.lineCap='square'
 for(const segment of w)stroke(...segment)
 for(const y of [40,680]){
  g.lineWidth=2
  for(let j=0;j<10;j++){const x=63+j*110;box(x,y-5,84,10,0,'white');stroke(x,y,x+84,y)}
  for(const x of [40,1160,600])box(x-9,y-9,18,18,0,'#344659')
 }
 function dimline(x1,y1,x2,y2,label,vertical){
  g.save();g.strokeStyle='#7a8996';g.fillStyle='#4a5966';g.lineWidth=1;g.font='12px Microsoft YaHei, sans-serif';g.textAlign='center';g.textBaseline='middle'
  stroke(x1,y1,x2,y2)
  const d=vertical?[0,6]:[6,0]
  for(const [x,y] of [[x1,y1],[x2,y2]])stroke(x-d[0]-(vertical?5:0),y-d[1]-(vertical?0:5),x+d[0]+(vertical?5:0),y+d[1]+(vertical?0:5))
  g.translate((x1+x2)/2,(y1+y2)/2)
  if(vertical)g.rotate(-Math.PI/2)
  g.fillStyle='white';const wd=g.measureText(label).width+8;g.fillRect(-wd/2,-8,wd,16);g.fillStyle='#4a5966';g.fillText(label,0,0)
  g.restore()
 }
 const topEdges=[40,365,805,1160]
 for(let j=1;j<topEdges.length;j++)dimline(topEdges[j-1],16,topEdges[j],16,((topEdges[j]-topEdges[j-1])/40).toFixed(1)+' m')
 dimline(40,712,1160,712,'28.0 m');dimline(16,40,16,680,'16.0 m',true)
 return prepare({...blank((i+1)+' 层'),width:1200,heightPx:780,keyPad:70,img:c.toDataURL(),w:w.map((r,i)=>[...r,i<4?5:1,i<4?20:10]),
 rooms,
 a:[[295,350],[895,350]].map(([x,y],n)=>[x,y,5,36,{model:'通用',height:2.6,angle:0,radios:bands.map((_,b)=>({channel:channels[b][n+i],power:5,width:20,gain:2}))}])})
}
async function realDemo(){
 const d=await (await fetch('samples/epc_f1.json')).json(),blob=await (await fetch('samples/epc_f1.png')).blob()
 const url=await new Promise(r=>{const x=new FileReader();x.onload=()=>r(x.result);x.readAsDataURL(blob)})
 const outer=d.walls.slice(0,4),inner=d.walls.slice(4)
 const wl=[...outer.map(r=>[...r,5,20]),...inner.map(r=>[...r,1,10])]
 return prepare({...blank('一层 · 办公楼'),scale:1/d.scale,width:d.w,heightPx:d.h,keyPad:100,img:url,w:wl,rooms:d.rooms,
  a:d.routers.map(([x,y],n)=>[x,y,5,36,{model:'通用',height:2.6,angle:0,radios:bands.map((_,b)=>({channel:channels[b][n*2],power:5,width:20,gain:2}))}])})
}
floors=[demo(0),demo(1)]
;(location.hash==='#classic'?Promise.resolve():Promise.all([realDemo(),realDemo()]).then(([a,b])=>{b.name='二层 · 办公楼';floors=[a,b]},()=>{})).then(()=>show(floors[0])).then(async()=>{
 if(/^#open\.(json|lux|hcraft)$/i.test(location.hash)){
  try{await openProject(new File([await post('startup','1')],location.hash.slice(1)))}
  catch{alert('指定项目无法打开，请使用打开项目按钮。')}
 }
})

;$('themeToggle')?.addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;localStorage.setItem('wp-theme',t)})
