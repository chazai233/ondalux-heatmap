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
 c.width=1200;c.height=720;g.fillStyle='white';g.fillRect(0,0,1200,720)
 const w=[[40,40,1160,40],[40,680,1160,680],[40,40,40,680],[1160,40,1160,680],[460,40,460,290],[460,420,460,680],[800,40,800,280],[800,410,800,680],[800,410,1010,410]]
 g.strokeStyle='#445365';g.lineWidth=10
 for(const [a,b,x,y] of w){g.beginPath();g.moveTo(a,b);g.lineTo(x,y);g.stroke()}
 // Furniture is decorative and excluded from the propagation model.
 g.strokeStyle='#a3afbc';g.lineWidth=2
 function box(x,y,w,h,r=5){g.beginPath();g.roundRect(x,y,w,h,r);g.stroke()}
 function table(x,y,n){
  box(x,y,n*48,72)
  for(let j=0;j<n;j++)for(const dy of [-24,74])box(x+j*48+8,y+dy,32,22,8)
 }
 table(125,132,5);table(125,515,5)
 for(const y of [120,500])for(const x of [515,648])table(x,y,2)
 box(903,148,145,92,42)
 for(const x of [925,983])for(const y of [116,246])box(x,y,36,26,10)
 for(let j=0;j<3;j++)box(882+j*60,550,60,58)
 box(880,548,184,72);box(918,470,106,46)
 for(const x of [59,1106])for(const y of [62,611])box(x,y,35,35,17)
 return prepare({...blank((i+1)+' 层'),width:1200,heightPx:720,img:c.toDataURL(),w:w.map((r,i)=>[...r,i<4?5:1,i<4?20:10]),
 rooms:[[50,50,450,670,'研讨室'],[470,50,790,670,'共享办公'],[810,50,1150,400,'会客区']],
 a:[[260,340],[930,350]].map(([x,y],n)=>[x,y,14,36,{model:'通用',height:2.6,angle:0,radios:bands.map((_,b)=>({channel:channels[b][n+i],power:14,width:20,gain:2}))}])})
}
floors=[demo(0),demo(1)]
show(floors[0]).then(async()=>{
 if(/^#open\.(json|lux|hcraft)$/i.test(location.hash)){
  try{await openProject(new File([await post('startup','1')],location.hash.slice(1)))}
  catch{alert('指定项目无法打开，请使用打开项目按钮。')}
 }
})
