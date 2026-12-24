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
 const quote=v=>'"'+String(v??'').replace(/^(?:[\t\r\n]|\s*[=+@-])/,m=>typeof v==='number'?m:"'"+m).replaceAll('"','""')+'"'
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
const defaultMaterials=structuredClone(materials)
function fromLux(p){
 const map=new Map(),library=structuredClone(defaultMaterials)
 for(const m of p.materials.materials){
  const row=[m.name,...bands.map(b=>m.attenuation[b]),m.thickness_cm]
  let index=library.findIndex(a=>a[0]===row[0]&&a.slice(1,4).every((v,i)=>v===row[i+1])&&(a[4]??0)===(row[4]??0))
  if(index===-1)index=library.push(row)-1
  map.set(m.id,index)
 }
 return {name:p.name,materials:library,active:p.active_floor,floors:p.floors.map((q,i)=>{
  const c=q.plan.calibration,scale=c?c.distance_m/Math.hypot(c.a_px.x-c.b_px.x,c.a_px.y-c.b_px.y):0
  const xy=v=>[v.x/(scale||.05),v.y/(scale||.05)],n=q.info||{}
  return {...blank(n.name||'楼层 '+(i+1)),img:q.img||'',pdf:q.pdf,page:q.page,width:q.plan.width_px,heightPx:q.plan.height_px,
   scale,dx:n.offset_m?.x,dy:n.offset_m?.y,height:n.height_m,slab:n.slab_loss_db,local:p.cross_floor===false,
   exp:p.settings.model.type==='free_space'?2:p.settings.model.exponent['5GHz'],receiverGain:p.settings.receiver_gain,noise:p.settings.noise_figure,receiver:p.settings.receiver_height_m,
   target:p.requirements.min_rssi,snr:p.requirements.min_snr,cca:p.requirements.cca_threshold,
   w:q.walls.map(w=>[...xy(w.segment.a),...xy(w.segment.b),map.get(w.material),w.thickness_cm||library[map.get(w.material)][4]||10]),
   a:q.aps.map(a=>[...xy(a.position),20,36,{name:a.name,vendor:a.vendor,model:a.model,height:a.height_m,wall:a.mount==='wall',angle:a.orientation_deg||0,beam:a.pattern?.beamwidth_deg,back:a.pattern?.front_to_back_db,
    radios:bands.map(b=>{const r=a.radios.find(v=>v.channel.band===b);return r?{power:r.tx_power,gain:r.antenna_gain,width:+r.channel.width,channel:r.channel.number,off:!r.enabled}:null})}]),
   samples:(q.surveys||[]).flatMap(s=>s.measurements.flatMap(m=>m.readings.map(r=>{
    const [x,y]=xy(m.position)
    return {...r,x,y,time:m.timestamp_ms,...channelOf(r.frequency_mhz)}
   })))}
 })}
}
// Parse into detached objects first. No project, material list, history or
// diagram changes until all floors and embedded drawings have been verified.
const finiteRange=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max
const hasNumbers=(a,n)=>Array.isArray(a)&&a.length>=n&&a.slice(0,n).every(Number.isFinite)
const optionalString=v=>v==null||typeof v==='string'
function validDevice(a){
 if(!hasNumbers(a,4))return false
 const m=a[4]
 if(!m)return finiteRange(a[2],-100,100)&&finiteRange(a[3],1,255)
 if(!Array.isArray(m.radios)||m.radios.length>3||[m.locked,m.wall].some(value=>value!=null&&typeof value!=='boolean')||![m.name,m.model,m.vendor].every(optionalString))return false
 if(!finiteRange(m.height??2.6,0,100)||!finiteRange(m.angle??0,-360,360)||
    !finiteRange(m.beam??180,0,360)||!finiteRange(m.back??10,0,200))return false
 return m.radios.every(r=>r==null||(
   (r.off==null||typeof r.off==='boolean')&&finiteRange(r.power,-100,100)&&finiteRange(r.gain??0,-100,100)&&
   Number.isInteger(r.channel)&&finiteRange(r.channel,1,255)&&
   [5,10,20,40,80,160,320].includes(r.width??20)
 ))
}
function verifyDevice(a){
 if(!validDevice(a))throw Error('路由器参数或频段配置无效')
 if(!a[4])return
 const m=a[4]
 m.height??=2.6;m.angle??=0
 for(const r of m.radios)if(r){r.gain??=0;r.width??=20}
}
function validSample(r){
 return r&&[r.x,r.y].every(Number.isFinite)&&[0,1,2].includes(r.band)&&
    finiteRange(r.rssi,-200,r.sim?150:0)&&finiteRange(r.channel,1,255)&&
    finiteRange(r.time??0,0,8640000000000000)&&[r.ssid,r.bssid,r.security].every(optionalString)
}
function verifyFloor(l,library){
 if(!l||![l.a,l.w,l.rooms].every(Array.isArray)||!optionalString(l.name)||!finiteRange(l.scale,0,100000)||![0,1,2].includes(l.band??1))
   throw Error('楼层名称、比例或频段无效')
 l.name=l.name?.trim()||'未命名楼层'
 for(const [key,,val,min,max] of settings){
  if(!finiteRange(l[key]??val,min,max))throw Error('传播参数无效')
 }
 if(!finiteRange(l.target??-67,-150,0)||!optionalString(l.ssid))throw Error('覆盖目标无效')
 for(const a of l.a)verifyDevice(a)
 for(const w of l.w){
  if(!hasNumbers(w,6)||!Number.isInteger(w[4])||w[4]<0||w[4]>=library.length||!finiteRange(w[5],0,2000)||
     (w[6]!=null&&(!hasNumbers(w[6],3)||w[6].length!==3||w[6].some(v=>v<0||v>200))))throw Error('墙线或材料参数无效')
 }
 for(const r of l.rooms)if(!hasNumbers(r,4)||typeof r[4]!=='string'||r[2]<=r[0]||r[3]<=r[1])throw Error('房间范围无效')
 if(l.footprint!=null&&(!Array.isArray(l.footprint)||l.footprint.length<3||!l.footprint.every(p=>hasNumbers(p,2))))throw Error('楼层外轮廓无效')
 if(l.samples!=null&&(!Array.isArray(l.samples)||!l.samples.every(validSample)))throw Error('勘测记录无效')
 if(l.reference){
  if(!validReference(l))throw Error('对比基准无效')
  l.reference.devices.forEach(verifyDevice)
 }
 if(!optionalString(l.img)||!optionalString(l.pdf))throw Error('嵌入的底图无效')
 if(l.pdf&&(!/^data:application\/pdf;base64,/.test(l.pdf)||!Number.isInteger(l.page)||l.page<1))throw Error('PDF 页面信息无效')
}
async function readProject(file){
 const p=/\.(lux|hcraft)$/i.test(file.name)?fromLux(await post('unpack',file)):JSON.parse(await file.text())
 if(p.version!=null&&![1,2].includes(p.version)||!Array.isArray(p.floors)||!p.floors.length||!optionalString(p.name))throw Error('项目版本或结构无效')
 if(p.active!=null&&(!Number.isInteger(p.active)||!p.floors[p.active]))throw Error('项目当前楼层无效')
 const library=p.materials??defaultMaterials
 if(!Array.isArray(library)||!library.length||!library.every(m=>Array.isArray(m)&&typeof m[0]==='string'&&m.length>=4&&
     m.slice(1,4).every(v=>finiteRange(v,0,200))&&finiteRange(m[4]??0,0,2000)))throw Error('材料库无效')
 let missing=false
 for(const l of p.floors){
  verifyFloor(l,library)
  if(l.img&&!/^data:image\/(png|jpeg|webp);base64,/.test(l.img)){
   missing=true;l.img=''
   if(!l.width||!l.heightPx)l.unknownImageSize=true
  }
  if(l.img){
   const im=new Image()
   im.src=l.img;await im.decode()
   l.width=im.naturalWidth;l.heightPx=im.naturalHeight
   delete l.unknownImageSize
  }
  if(!finiteRange(l.width??1600,1,100000)||!finiteRange(l.heightPx??900,1,100000))throw Error('图纸尺寸无效')
  prepare(l)
  if(l.footprint){const err=checkPolygon(l.footprint,l.width,l.heightPx);if(err)throw Error('楼层轮廓无效，'+err)}
 }
 return {p,library,missing}
}
async function openProject(file){
 let parsed
 try{parsed=await readProject(file)}
 catch(err){
  const reason=err.constructor===Error?err.message:'请检查文件格式和版本'
  notifyUser('无法打开工程。'+reason+'，当前项目已保留。','error');return false
 }
 if(!await proceed())return false
 const {p,library,missing}=parsed
 materials.splice(0,materials.length,...library);refreshMaterials()
 resetProject(p.name,'本地项目');floors=p.floors
 await show(Number.isInteger(p.active)&&floors[p.active]||floors[0]);syncSaveState()
 if(missing)notifyUser('旧工程仅记录了文件名。可在楼层设置中关联原尺寸底图。')
 return true
}
async function importPlan(file,relink){
 const ext=file.name.split('.').pop().toLowerCase(),base=f
 const demo=fileState==='示例项目'&&!dirty&&base.fictional&&floors.length===1
 const empty=floors.length===1&&!base.img&&!base.a.length&&!base.w.length&&!base.rooms.length&&
   !base.samples.length&&!base.footprint&&!base.reference&&Object.keys(base).every(k=>Object.hasOwn(prepare(blank('')),k))
 const replaceInitial=demo||empty
 let pages=[0],pdf
 if(ext==='pdf'){
  const n=await post('pages',file)
  if(!Number.isInteger(n)||n<1)throw Error('无法获取 PDF 页数')
  let page=1
  if(n>1){
   const answer=await askOptions('选择 PDF 页面',[
    {name:'页码 · 共 '+n+' 页',type:'number',min:1,max:n,step:1,value:1},
    ...relink?[]:[{name:'导入方式',options:['替换当前层',replaceInitial?'全部页面分别作为楼层':'全部页面逐层新增'],value:0}]
   ],{note:relink?'选择与当前层匹配的图纸。':(replaceInitial?'导入全部页面将替换初始楼层。':'')+'各页需分别标定。',accept:'继续'})
   if(!answer)return
   page=answer[0]
   if(answer[1]==='1')pages=Array.from({length:n},(_,i)=>i+1)
  }
  if(pages.length===1)pages=[page]
  pdf=await dataURL(file)
 }
 if(!relink&&pages.length===1&&(base.img||base.a.length||base.w.length||base.samples.length||base.rooms.length||base.reference)&&
    !await confirmAction('替换「'+base.name+'」的图纸？','本层原有的设备、墙体、房间、勘测与对比基准将一并清除。其他楼层不受影响，操作后可撤销。','替换图纸',true))return
 const list=[]
 for(const page of pages){
  if(page)$('fileStatus').textContent='正在转换第 '+page+' 页'+(pages.length>1?' / '+pages.length:'')
  const blob=['png','jpeg','jpg','webp'].includes(ext)?file:await post(page?'pdf/'+page:ext,file)
  const im=await createImageBitmap(blob),c=document.createElement('canvas'),ratio=Math.min(1,3200/Math.max(im.width,im.height))
  c.width=Math.max(1,Math.round(im.width*ratio));c.height=Math.max(1,Math.round(im.height*ratio))
  const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);im.close()
  list.push(prepare({...blank('第 '+page+' 页'),scale:0,img:c.toDataURL(),pdf,page,width:c.width,heightPx:c.height}))
 }
 if(f!==base)return
 const layer=list[0]
 if(relink){
  if(!base.unknownImageSize&&(layer.width!==W||layer.heightPx!==H))
    throw Error(`底图应为 ${W} × ${H} px，所选图片为 ${layer.width} × ${layer.heightPx} px。已保留原图及点位。`)
  if(!await confirmAction('关联新的底图？',`保留原有比例、墙线、设备和实测坐标。请确认所选底图与原图的方向和边界完全一致。${base.unknownImageSize?'此旧工程未记录原尺寸，需手动核对。':''}`,'关联底图'))return
 }
 record()
 if(!relink){
  $('source').selectedIndex=0
  if(demo){
   $('title').textContent=file.name.replace(/\.[^.]+$/,'').trim().slice(0,120)||'新建规划项目'
   if(pages.length===1)list[0].name='一层'
  }
 }
 if(list.length>1){
  if(replaceInitial)floors=list
  else floors.push(...list)
  await show(list[0])
  return
 }
 if(relink){
  Object.assign(f,{img:layer.img,pdf,page:layer.page,width:layer.width,heightPx:layer.heightPx})
  if(f.fictional){delete f.footprint;delete f.fictional;delete f.fixtures}
  delete f.unknownImageSize
 }else{
  if(!demo)layer.name=f.name
  floors[floors.indexOf(f)]=layer
 }
 await show(relink?f:layer)
}
