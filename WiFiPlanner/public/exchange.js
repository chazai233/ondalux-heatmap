async function post(path,body){
 const r=await fetch('/'+path,{method:'POST',headers:{'X-Plan':'1'},body})
 if(!r.ok)throw Error('本机处理失败，请检查文件、50 MB 上限和依赖。')
 return r.headers.get('Content-Type').includes('json')?r.json():r.blob()
}
function saveBlob(blob,name){
 const url=URL.createObjectURL(blob)
 download(url,name);setTimeout(()=>URL.revokeObjectURL(url),30000)
}
function csv(name,rows){
 const quote=v=>'"'+String(v??'').replace(/^[=+@-]/,m=>typeof v==='number'?m:"'"+m).replaceAll('"','""')+'"'
 saveBlob(new Blob(['\ufeff'+rows.map(row=>row.map(quote).join(',')).join('\r\n')]),name+'.csv')
}
function deviceTable(){
 const rows=[['楼层','设备','型号','房间','频段','功率 dBm','信道','带宽 MHz','增益 dBi','高度 m','X m','Y m']]
 for(const l of floors)l.a.forEach(([x,y,,,m],i)=>m.radios.forEach((r,b)=>{
  if(r&&!r.off)rows.push([l.name,'R'+(i+1),m.model,l.rooms.find(q=>inside(q,x,y))?.[4],bands[b],r.power,r.channel,r.width,r.gain,m.height,x*l.scale,y*l.scale])
 }))
 return rows
}
const channelOf=mhz=>{
 const band=mhz<3000?0:mhz<5925?1:2
 return {band,channel:mhz===2484?14:Math.round((mhz-freq(band,0))/5)}
}
function toLux(){
 let id=0
 const byBand=values=>Object.fromEntries(bands.map((b,i)=>[b,values[i]]))
 const library=[]
 return {name:$('title').textContent,active_floor:floors.indexOf(f),cross_floor:!f.local,
 settings:{model:{type:'log_distance',exponent:byBand(bands.map(()=>f.exp??2.2)),ref_distance_m:1},receiver_height_m:f.receiver??1.2,receiver_gain:f.receiverGain??0,noise_figure:f.noise??7},
 requirements:{min_rssi:threshold(),min_snr:f.snr??25,cca_threshold:f.cca??-82},grid_cell_m:.3,
 survey_settings:{interpolation:{method:f.kriging?'kriging':'idw',idw_power:2,neighbors:12,max_distance_m:6},ssids:f.ssid?[f.ssid]:[],missing_rssi:-100},
 materials:{materials:library},floors:floors.map(l=>{
  const pos=([x,y])=>({x:x*l.scale,y:y*l.scale})
  return {info:{name:l.name,height_m:l.height??3,slab_loss_db:l.slab??15,offset_m:{x:l.dx||0,y:l.dy||0}},
   plan:{width_px:l.width,height_px:l.heightPx,calibration:{a_px:{x:0,y:0},b_px:{x:l.width,y:0},distance_m:l.width*l.scale}},
   img:l.img,pdf:l.pdf,page:l.page,
   walls:l.w.map(w=>{
    const row=materials[w[4]],name=row[0],attenuation=byBand(w[6]||row.slice(1,4))
    let mat=library.find(m=>m.name===name&&JSON.stringify(m.attenuation)===JSON.stringify(attenuation))
    if(!mat){mat={id:library.length+1,name,color:[47,98,122,255],attenuation,thickness_cm:row[4]};library.push(mat)}
    return {segment:{a:pos(w),b:pos(w.slice(2))},material:mat.id,thickness_cm:w[5]}
   }),
   aps:l.a.map(a=>{
    const m=a[4]
    return {id:++id,name:m.name||'AP '+id,model:m.model,vendor:m.vendor||'',position:pos(a),height_m:m.height,orientation_deg:m.angle,mount:m.wall?'wall':'ceiling',
     pattern:{beamwidth_deg:m.beam??180,front_to_back_db:m.back??10},
     radios:m.radios.flatMap((r,b)=>r?[{channel:{band:bands[b],number:r.channel,width:String(r.width)},tx_power:r.power,antenna_gain:r.gain,enabled:!r.off}]:[])}
   }),
   surveys:[{name:'勘测',source:'CSV / WLAN',measurements:(l.samples||[]).filter(r=>!r.sim).map((r,i)=>({id:i+1,position:pos([r.x,r.y]),timestamp_ms:r.time||0,readings:[{ssid:r.ssid,bssid:r.bssid,rssi:r.rssi,frequency_mhz:freq(r.band,r.channel),security:r.security||'unknown'}]}))}]}
 })}
}
function fromLux(p){
 const map=new Map()
 for(const m of p.materials.materials){
  const row=[m.name,...bands.map(b=>m.attenuation[b]),m.thickness_cm]
  map.set(m.id,materials.push(row)-1)
 }
 return {name:p.name,active:p.active_floor,floors:p.floors.map((q,i)=>{
  const c=q.plan.calibration,scale=c?c.distance_m/Math.hypot(c.a_px.x-c.b_px.x,c.a_px.y-c.b_px.y):0
  const xy=v=>[v.x/(scale||.05),v.y/(scale||.05)],n=q.info||{}
  return {...blank(n.name||'楼层 '+(i+1)),img:q.img||'',pdf:q.pdf,page:q.page,width:q.plan.width_px,heightPx:q.plan.height_px,
   scale,dx:n.offset_m?.x,dy:n.offset_m?.y,height:n.height_m,slab:n.slab_loss_db,local:p.cross_floor===false,
   exp:p.settings.model.type==='free_space'?2:p.settings.model.exponent['5GHz'],receiverGain:p.settings.receiver_gain,noise:p.settings.noise_figure,receiver:p.settings.receiver_height_m,
   target:p.requirements.min_rssi,snr:p.requirements.min_snr,cca:p.requirements.cca_threshold,
   w:q.walls.map(w=>[...xy(w.segment.a),...xy(w.segment.b),map.get(w.material),w.thickness_cm||materials[map.get(w.material)][4]||10]),
   a:q.aps.map(a=>[...xy(a.position),20,36,{name:a.name,vendor:a.vendor,model:a.model,height:a.height_m,wall:a.mount==='wall',angle:a.orientation_deg||0,beam:a.pattern?.beamwidth_deg,back:a.pattern?.front_to_back_db,
    radios:bands.map(b=>{const r=a.radios.find(v=>v.channel.band===b);return r?{power:r.tx_power,gain:r.antenna_gain,width:+r.channel.width,channel:r.channel.number,off:!r.enabled}:null})}]),
   samples:(q.surveys||[]).flatMap(s=>s.measurements.flatMap(m=>m.readings.map(r=>{
    const [x,y]=xy(m.position)
    return {...r,x,y,time:m.timestamp_ms,...channelOf(r.frequency_mhz)}
   })))}
 })}
}
async function openProject(file){
 const old=materials.slice()
 try{
  const p=/\.(lux|hcraft)$/i.test(file.name)?fromLux(await post('unpack',file)):JSON.parse(await file.text())
  if(p.version&&p.version!==2||!p.floors.length)throw Error()
  if(p.materials&&(!Array.isArray(p.materials)||!p.materials.length||!p.materials.every(m=>Array.isArray(m)&&m.length>=4&&m.slice(1,4).every(Number.isFinite))))throw Error()
  if(p.materials)materials.splice(0,materials.length,...p.materials)
  let missing=false
  for(const l of p.floors){
   if(!Number.isFinite(l.scale)||l.scale<0||![0,1,2].includes(l.band??1))throw Error()
   for(const [rows,n] of [[l.a,4],[l.w,6],[l.rooms,4]])if(!rows.every(r=>Array.isArray(r)&&r.length>=n&&r.slice(0,n).every(Number.isFinite)))throw Error()
   if(l.w.some(w=>!materials[w[4]])||l.rooms.some(r=>typeof r[4]!=='string')||l.a.some(a=>a[4]&&!Array.isArray(a[4].radios)))throw Error()
   if(l.img&&!/^data:image\/(png|jpeg|webp);base64,/.test(l.img)){missing=true;l.img=''}
   if(l.pdf&&!l.pdf.startsWith('data:application/pdf;base64,'))throw Error()
   if(l.img){const im=new Image();im.src=l.img;await im.decode();l.width=im.width;l.heightPx=im.height}
   prepare(l)
  }
  refreshMaterials()
  floors=p.floors;historyList=[];future=[];$('title').textContent=p.name;await show(floors[p.active]||floors[0]);dirty=false
  if(missing)alert('旧工程仅记录了文件名，请点击「关联底图」重新选择原尺寸图片。')
 }catch{
  materials.splice(0,materials.length,...old)
  alert('无法读取工程，请检查格式、版本及大小。')
 }
}
async function importPlan(file,relink){
 const ext=file.name.split('.').pop().toLowerCase(),base=f
 let pages=[0],pdf
 if(ext==='pdf'){
  const n=await post('pages',file),choice=prompt('共 '+n+' 页，输入页码或 * 逐页新增楼层','1')
  if(!choice)return
  pages=choice==='*'?Array.from({length:n},(_,i)=>i+1):[Number(choice)]
  if(pages.some(i=>!Number.isInteger(i)||i<1||i>n))throw Error()
  pdf=await dataURL(file)
 }
 if(!relink&&pages.length===1&&!confirm('替换图纸将清空当前层设备、勘测与墙体，继续吗？'))return
 const list=[]
 for(const page of pages){
  const blob=['png','jpeg','jpg','webp'].includes(ext)?file:await post(page?'pdf/'+page:ext,file)
  const im=await createImageBitmap(blob),c=document.createElement('canvas'),ratio=Math.min(1,3200/Math.max(im.width,im.height))
  c.width=im.width*ratio;c.height=im.height*ratio
  const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);im.close()
  list.push(prepare({...blank('第 '+page+' 页'),scale:0,img:c.toDataURL(),pdf,page,width:c.width,heightPx:c.height}))
 }
 if(f!==base)return
 record()
 if(list.length>1){floors.push(...list);await show(list[0])}
 else{
  const l=list[0]
  if(relink)Object.assign(f,{img:l.img,pdf,page:l.page,width:l.width,heightPx:l.heightPx})
  else {l.name=f.name;floors[floors.indexOf(f)]=l}
  await show(relink?f:l)
 }
}
