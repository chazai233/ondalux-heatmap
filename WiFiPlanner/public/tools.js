let pending=[],revision=0,activeWall=null,discardedWalls=[],wallMethod=''
const wallLength=w=>distance(w,w.slice(2))*f.scale
const keptWalls=()=>pending.filter(w=>wallLength(w)>=+$('wallMin').value)
function reviewScale(){
 const box=$('preview').parentElement.getBoundingClientRect()
 return Math.max(.001,Math.min((box.width-32)/W,(box.height-58)/H))
}
let previewFrame
function drawPreview(){
 cancelAnimationFrame(previewFrame)
 previewFrame=requestAnimationFrame(()=>{
  if(!$('review').open)return
  const c=$('preview'),g=c.getContext('2d'),scale=reviewScale()
  const ratio=Math.min(2,window.devicePixelRatio||1)
  c.style.width=W*scale+'px';c.style.height=H*scale+'px'
  c.width=Math.max(1,Math.round(W*scale*ratio));c.height=Math.max(1,Math.round(H*scale*ratio))
  g.scale(c.width/W,c.height/H)
  g.fillStyle='white';g.fillRect(0,0,W,H);g.globalAlpha=.72;g.drawImage(img,0,0);g.globalAlpha=1
  for(const w of keptWalls()){
   if(w===activeWall)continue
   const stroke=Math.max(2/scale,w[5]/100/f.scale)
   line(g,w,w[5]>=15?'#db7517d9':'#0870bfd9',stroke)
  }
  if(activeWall){
   const w=activeWall,u=1/scale,r=Math.max(4*u,w[5]/100/f.scale)
   line(g,w,'white',r+3*u)
   line(g,w,'#ed3146',r)
   for(const i of [0,2]){
    g.fillStyle='white';g.beginPath();g.arc(w[i],w[i+1],4*u,0,2*Math.PI);g.fill()
    g.strokeStyle='#ed3146';g.lineWidth=2*u;g.stroke()
   }
  }
 })
}
new ResizeObserver(()=>{if($('review').open)drawPreview()}).observe($('preview').parentElement)
function pickWall(w,scroll=false){
 if(!w)return
 activeWall=w
 const root=$('candidates')
 root.querySelector('.active')?.classList.remove('active')
 const row=root.children[keptWalls().indexOf(w)]
 if(row){
  row.classList.add('active')
  if(scroll)row.scrollIntoView({block:'nearest'})
 }
 drawPreview()
}
$('preview').onclick=e=>{
 const rect=e.currentTarget.getBoundingClientRect(),scale=rect.width/W
 const p=[(e.clientX-rect.left)/scale,(e.clientY-rect.top)/scale]
 let best,near=10/scale
 for(const w of keptWalls()){
  const d=segmentDist(p,w)
  if(d<near){best=w;near=d}
 }
 pickWall(best,true)
}
function listWalls(){
 const root=$('candidates'),rows=document.createDocumentFragment()
 const fields=['起点 X','起点 Y','终点 X','终点 Y','材质','厚度 cm']
 const scroll=root.scrollTop
 const visible=keptWalls()
 const rowsValid=()=> {
  $('accept').disabled=!visible.length||visible.some(t=>wallLength(t)===0)
  $('accept').title=$('accept').disabled?'请先检查筛选条件或长度为零的墙线':'合并保留的墙线并跳过重复段'
 }
 rowsValid()
 for(const [i,w] of visible.entries()){
  const card=make('div'),head=make('div'),pick=make('button'),remove=make('button'),form=make('div')
  card.className='candidate';card.dataset.index=i
  head.className='candidate-tools';form.className='wall-fields'
  pick.className='pick-wall'
  pick.innerHTML=`<b>墙 ${String(i+1).padStart(2,'0')}</b><span></span><span></span>`
  const sync=()=>{
   pick.children[1].textContent=materials[w[4]][0]
   pick.children[1].title=materials[w[4]][0]+' · '+w[5]+' cm'
   pick.children[2].textContent=wallLength(w).toFixed(2)+' m'
  }
  pick.onclick=()=>pickWall(w,true)
  remove.className='icon-button';remove.innerHTML=icon('trash')
  remove.title='剔除墙 '+(i+1);remove.setAttribute('aria-label',remove.title)
  remove.onclick=()=>{
   const index=pending.indexOf(w)
   discardedWalls.push({i:index,w})
   pending.splice(index,1)
   if(activeWall===w)activeWall=visible[i+1]||visible[i-1]
   listWalls()
  }
  head.append(pick,remove)
  for(const [j,label] of fields.entries()){
   const field=make('label'),el=make(j===4?'select':'input')
   field.textContent=label
   if(j===4)el.replaceChildren(...materials.map((m,n)=>new Option(m[0],n)))
   else {el.type='number';el.step=1;el.min=j===5?1:0;el.max=j===5?150:j%2?H:W}
   el.value=w[j];el.setAttribute('aria-label',label)
   el.oninput=()=>{
    if(el.value==='')return
    const value=j===4?+el.value:clamp(Math.round(+el.value),+el.min,+el.max)
    if(!Number.isFinite(value))return
    w[j]=value;activeWall=w;drawPreview();sync();rowsValid()
   }
   el.onchange=()=>{el.value=w[j];if(!keptWalls().includes(w))listWalls()}
   field.append(el);form.append(field)
  }
  card.append(head,form);rows.append(card)
  sync()
 }
 root.replaceChildren(rows)
 if(!visible.length){
  root.innerHTML='<p class="empty">没有候选墙线<br>可调整保留长度或识别灵敏度</p>'
  $('accept').disabled=true
 }
 $('mapping').disabled=!pending.length
 $('wallBack').disabled=!discardedWalls.length
 $('wallCount').textContent=`保留 ${visible.length} / ${pending.length} 条`
 $('accept').textContent=visible.length?`合并 ${visible.length} 条候选`:'合并墙体'
 root.scrollTop=scroll
 if(visible.length)pickWall(visible.includes(activeWall)?activeWall:visible[0])
 else {activeWall=null;drawPreview()}
}
$('wallMin').onchange=()=>{activeWall=null;listWalls();$('candidates').scrollTop=0}
$('wallBack').onclick=()=>{
 const item=discardedWalls.pop()
 if(item){pending.splice(item.i,0,item.w);if(!keptWalls().includes(item.w))$('wallMin').value=0;activeWall=item.w;listWalls();pickWall(item.w,true)}
}
$('sense').oninput=()=>$('senseValue').textContent=$('sense').value
async function detect(){
 if(!f.img||!f.scale)return notifyUser('请先导入底图并标定已知距离')
 const id=++revision,base=f
 if(!$('review').open){$('wallMin').value=0;$('review').showModal()}
 $('origin').textContent=f.name;pending=[];activeWall=null;discardedWalls=[]
 $('reviewBusy').hidden=false;$('again').disabled=true;listWalls()
 $('candidates').replaceChildren()
 try{
  const run=async pdf=>post('detect/'+(pdf?base.page:0)+'/'+$('sense').value,await (await fetch(pdf?base.pdf:base.img)).blob())
  let result=await run(!!base.pdf)
  if(base.pdf&&(!result.vector||!result.walls.length))result=await run(false)
  if(id!==revision||f!==base)return
  pending=result.walls.map(w=>{
   const t=clamp(Math.round(w[4]*f.scale*100),1,150)
   return [...w.slice(0,4).map((x,i)=>clamp(Math.round(x),0,i%2?H:W)),Math.min(materials.length-1,t>=15?5:1),t]
  }).filter(w=>wallLength(w)>0)
  wallMethod=result.vector?'PDF 矢量路径':'图像轮廓'
  $('origin').textContent=f.name+' · '+wallMethod+(result.threshold!=null?' · 阈值 '+result.threshold:'')
  listWalls()
 }catch{
  if(id===revision)$('candidates').innerHTML='<p class="empty">识别失败<br>请检查图纸及本机图像处理依赖</p>'
 }finally{
  if(id===revision){$('reviewBusy').hidden=true;$('again').disabled=false}
 }
}
$('review').onclose=()=>{revision++;activeWall=null;cancelAnimationFrame(previewFrame)}
$('detect').onclick=detect
$('again').onclick=async()=>{
 if(!pending.length&&!discardedWalls.length||await confirmAction('重新识别墙体？','本次调整的候选墙线将被替换，项目中的墙体保持不变。','重新识别'))await detect()
}
$('mapping').onclick=async()=>{
 const options=materials.map(m=>m[0])
 const v=await askOptions('批量设置墙体材质',[
  {name:'薄墙 · 小于 15 cm',options,value:Math.min(1,options.length-1)},
  {name:'厚墙 · 15 cm 及以上',options,value:Math.min(5,options.length-1)}
 ],{note:'将覆盖所有候选墙的材质。厚度取自识别结果，可在列表逐条调整。',accept:'应用材质'})
 if(v){pending.forEach(w=>w[4]=+v[+(w[5]>=15)]);listWalls()}
}
$('accept').onclick=()=>{
 const covered=(a,b)=>{
  const tolerance=Math.max(3,Math.min(a[5],b[5])/200/f.scale)
  return segmentDist(b,a)<=tolerance&&segmentDist(b.slice(2),a)<=tolerance
 }
 const n=f.w.length,visible=keptWalls()
 for(const w of visible.sort((a,b)=>wallLength(b)-wallLength(a))){
  if(!wallLength(w)||f.w.some(q=>covered(q,w)))continue
  if(f.w.length===n)record()
  f.w.push(w)
 }
 const count=f.w.length-n
 $('review').close();tool(0);render()
 notifyUser(`已合并 ${count} 条墙，跳过 ${visible.length-count} 条重复线段${count?'，可整批撤销':''}`)
}
function field(){
 const b=band(),rows=errors(f,b),pred=evaluator(f,b,0)
 const records=f.samples.filter(r=>r.band===b&&!r.sim&&(!f.ssid||r.ssid===f.ssid))
 const sites=new Set(records.map(r=>[r.x,r.y].join(',')))
 const simulated=f.samples.filter(r=>r.band===b&&r.sim).length
 const rmse=rows.length?Math.sqrt(rows.reduce((s,r)=>s+r[3]**2,0)/rows.length):null
 $('surveyContext').textContent=f.name+' · '+bands[b]
 $('surveyMetrics').innerHTML=[['实测记录',records.length],['独立测点',sites.size],['RMSE',rmse===null?'—':rmse.toFixed(1)+' dB'],['模拟样本',simulated]].map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')
 $('summary').textContent=(rows.length?`实测减预测的平均偏差 ${(rows.reduce((s,r)=>s+r[3],0)/rows.length).toFixed(1)} dB`:
  records.length?'尚无同频段预测，暂时无法计算偏差。':'仅显示当前频段和筛选条件下的实测记录。')+
  (records.length&&sites.size<3?' · 测点较少，插值仅供参考':'')+(f.kriging&&sites.size>64?' · 超过 64 个位置，使用反距离加权':'')
 const root=$('errors')
 root.replaceChildren()
 if(records.length){
  const t=make('table'),tr=t.createTHead().insertRow()
  for(const name of ['SSID','BSSID','信道','位置 X / Y (m)','实测 (dBm)','预测 (dBm)','偏差 (dB)','操作']){
   const th=make('th');th.textContent=name;tr.append(th)
  }
  const tbody=t.createTBody()
  let shown=0
  function more(){
   for(const r of records.slice(shown,shown+100)){
    const row=tbody.insertRow(),v=pred?.(r.x,r.y)?.[0]
    for(const text of [r.ssid||'隐藏网络',r.bssid,r.channel,`${(r.x*f.scale).toFixed(2)} / ${(r.y*f.scale).toFixed(2)}`,r.rssi,v?.toFixed(1)??'—',v!=null?(r.rssi-v).toFixed(1):'—'])row.insertCell().textContent=text
    const actions=row.insertCell()
    for(const [title,key,fn] of [
     ['定位测点','locate',()=>{
      $('field').close();switchPage('plan');tool(0);locator=[r.x,r.y]
      centerOn(locator,false,true)
      notifyUser(`${r.ssid||'隐藏网络'} · ${r.rssi} dBm · 信道 ${r.channel}`)
     }],
     ['删除实测记录','trash',()=>{
      record();f.samples.splice(f.samples.indexOf(r),1);field();render();notifyUser('已删除该条记录，可撤销')
     }]
    ]){
     const button=make('button')
     button.className='icon-button';button.title=title;button.setAttribute('aria-label',title)
     button.innerHTML=icon(key);button.onclick=fn;actions.append(button)
    }
   }
   shown+=100
   if(shown<records.length){
    const next=make('button');next.className='link wide';next.textContent=`继续加载 · 剩余 ${records.length-shown} 条`
    next.onclick=()=>{next.remove();more()};root.append(next)
   }
  }
  root.append(t);more()
 }else{
  const empty=make('div');empty.className='empty'
  empty.textContent=f.ssid?'未找到匹配的实测记录，请检查 SSID 或切换频段':'选择手工记录或导入 CSV 开始勘测'
  root.append(empty)
 }
 $('ssid').value=f.ssid||'';$('kriging').checked=!!f.kriging
 $('knownNetworks').replaceChildren(...[...new Set(f.samples.filter(r=>r.band===b&&!r.sim&&r.ssid).map(r=>r.ssid))].map(s=>new Option(s,s)))
 $('writeCSV').disabled=!f.samples.some(r=>!r.sim)
 $('showSurvey').disabled=!records.length
 if(!$('field').open)$('field').showModal()
}
$('survey').onclick=()=>f.scale?field():notifyUser('现场勘测前请先标定图纸')
for(const id of ['ssid','kriging'])$(id).onchange=()=>{
 record();f[id]=id==='ssid'?$(id).value.trim():$(id).checked;field();render()
}
$('showSurvey').onclick=()=>{
 $('field').close();switchPage('plan');tool(0)
 $('source').selectedIndex=1;$('layer').selectedIndex=0;render()
}
for(const id of ['manual','sim','scan'])$(id).onclick=()=>{
 $('field').close();switchPage('plan');tool(0);sampling=id
 $('onboard').hidden=true;mapCursor()
 setNote((id==='scan'?'本机扫描':id==='sim'?'模拟采样':'手工记录')+' · 点选勘测位置，Esc 取消')
}
let scanPending=false
async function sample([x,y]){
 const mode=sampling,l=f,time=Date.now(),b=band()
 sampling='';setNote();mapCursor()
 if(scanPending)return notifyUser('本机扫描仍在进行中')
 let rows=[]
 try{
  if(mode==='scan'){
   scanPending=true;setNote('正在读取本机网卡…')
   try{
    rows=(await post('scan','1')).filter(r=>r.rssi<0&&r.rssi>=-150&&r.bssid&&validFrequency(r.frequency_mhz))
     .map(r=>({...r,...channelOf(r.frequency_mhz)}))
   }catch{return notifyUser('扫描不可用，请检查 pywifi、网卡、系统服务和位置权限，或改用 CSV。','error')}
   finally{scanPending=false;setNote()}
  }else if(mode==='sim'){
   rows=f.a.flatMap((a,i)=>{
    const r=radio(a,b)
    return r&&!r.off?[{sim:true,ssid:'模拟',bssid:'模拟-'+i,channel:r.channel,band:b,rssi:signal(a,x,y)}]:[]
   })
  }else{
   const fields=await askOptions('记录实测信号',[
    {name:'SSID',value:l.ssid||''},{name:'BSSID（设备地址）'},
    {name:'主信道 · '+bands[b],options:channels[b],value:0},{name:'RSSI (dBm)',type:'number',min:-150,max:-.01},
    {name:'安全类型（可选）',optional:true}
   ],{note:`${l.name} · X ${(x*l.scale).toFixed(2)} m / Y ${(y*l.scale).toFixed(2)} m`,accept:'记录测点'})
   if(!fields)return
   const [ssid,bssid,i,rssi,security]=fields
   rows=[{ssid,bssid,channel:channels[b][i],band:b,rssi,security:security||'unknown'}]
  }
  if(l!==f)return notifyUser('楼层已切换，本次测量未写入')
  if(!rows.length)return notifyUser('未获得有效样本，请检查频段、设备或网卡。')
  record();f.samples.push(...rows.map(r=>({...r,x,y,time})))
  locator=[x,y];render()
  notifyUser(`已记录 ${rows.length} 条${mode==='sim'?'模拟样本':'实测数据'} · 可在勘测中查看`)
 }finally{showStartChoices(analysisData)}
}
$('loadCSV').onclick=()=>$('csvFile').click()
function validFrequency(v) {
 if(!Number.isFinite(v))return false
 const {band:b,channel:c}=channelOf(v)
 return c>0&&c<=[14,196,233][b]&&freq(b,c)===v
}
async function importSurvey(file){
 const l=f,raw=await post('csv',file)
 if(f!==l)return
 if(!raw.length)throw Error('CSV 中没有实测记录')
 const rows=raw.map((r,i)=>{
  const x=+r.x_m/f.scale,y=+r.y_m/f.scale,rssi=+r.rssi_dbm
  if(!r.bssid||!r.x_m?.toString().trim()||!r.y_m?.toString().trim()||![x,y,rssi].every(Number.isFinite)||
     !withinPlan([x,y])||rssi>=0||rssi< -150||!validFrequency(+r.frequency_mhz)){
   throw Error(`CSV 第 ${i+2} 行无效，请检查图内坐标、BSSID、信号强度及中心频率。`)
  }
  return {x,y,time:+r.timestamp_ms||0,ssid:r.ssid||'',bssid:r.bssid,rssi,security:r.security||'unknown',...channelOf(+r.frequency_mhz)}
 })
 record();f.samples.push(...rows);field();render()
 notifyUser(`本层新增 ${rows.length} 条实测记录`)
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
 const [d,blob]=await Promise.all([
  fetch('samples/demo_office.json?v=20261224.6').then(r=>r.json()),
  fetch('samples/demo_office.png?v=20261224.6').then(r=>r.blob())
 ])
 $('title').textContent=d.name
 return prepare({...blank(d.floor),scale:1/d.scale,width:d.w,heightPx:d.h,img:await dataURL(blob),
  fictional:true,fixtures:d.fixtures,footprint:d.footprint,w:d.walls,rooms:d.rooms,
  a:d.routers.map(([x,y,power,ch],n)=>[x,y,power,ch,{model:'三频路由器',height:2.6,angle:0,
   radios:bands.map((_,b)=>({channel:b===1?ch:b===2?channels[2][n*4]:[1,6,11][n%3],
    power,width:b===2?80:20,gain:2}))}])})
}
floors=[demo(0),demo(1)]
;(location.hash==='#classic'?Promise.resolve():realDemo().then(a=>{floors=[a]},()=>{})).then(()=>show(floors[0])).then(async()=>{
 if(/^#open\.(json|lux|hcraft)$/i.test(location.hash)){
  try{await openProject(new File([await post('startup','1')],location.hash.slice(1)))}
  catch{notifyUser('指定项目无法打开，请使用打开项目按钮。','error')}
 }else if(!location.hash && f?.fictional)window.previewExample?.()
})

;$('themeToggle')?.addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=t;localStorage.setItem('wp-theme',t)})
