// A placement draft is independent of the selected device. Selecting an
// existing router, viewing its radios or browsing models never edits it.
function defaultRadio(b){
  return {power:20,channel:channels[b][0],gain:0,width:20}
}
const defaultProfile=()=>({model:'通用',height:2.6,wall:false,angle:0,radios:bands.map((_,i)=>defaultRadio(i))})
let placement=defaultProfile()
const manualModel={model:'通用',vendor:'手动配置',standard:'自定义射频参数'}
const libraryDevice=p=>catalog.find(m=>m.vendor===p.vendor&&m.model===p.model)
const bandSpec=(m,b)=>m?.radios?.find(r=>r.band===bands[b])
function supportsBand(model,b){
  if(!model||model===manualModel)return true
  if(model.profile)return !!model.profile.radios[b]
  return !!bandSpec(model,b)
}
const deviceMaxWidth=(m,b)=>Math.min([40,160,320][b],Number(bandSpec(m,b)?.max_width??320))
const deviceMaxPower=(m,b)=>Math.min(35,Number(bandSpec(m,b)?.max_tx_power_dbm??35))
function profileFor(model,base){
  if(model.profile)return structuredClone(model.profile)
  const next={...base,model:model.model,vendor:model===manualModel?undefined:model.vendor}
  next.radios=bands.map((_,i)=>{
    if(!supportsBand(model,i))return null
    const current=base.radios[i]??defaultRadio(i)
    return {...current,
      power:Math.min(current.power,deviceMaxPower(model,i)),
      gain:bandSpec(model,i)?.antenna_gain_dbi??current.gain,
      width:Math.min(current.width,deviceMaxWidth(model,i))}
  })
  return next
}
function newAP(p){
  const m=structuredClone(placement),r=m.radios[band()]||m.radios.find(Boolean)||defaultRadio(band())
  return [...p,r.power,r.channel,m]
}
function syncDevice(a){
  const selected=f.a.includes(a)
  const profile=selected?a[4]:placement,b=band(),r=profile.radios[b],m=libraryDevice(profile)
  const available=supportsBand(m,b)||!!r
  $('deviceModel').textContent=profile.model||'通用'
  $('deviceVendor').textContent=profile.vendor||'手动配置'
  $('radioSummary').innerHTML=bands.map((name,i)=>{
    const row=profile.radios[i],on=row&&!row.off
    const label=on?'信道 '+row.channel:(!row&&!supportsBand(m,i)?'不支持':'已停用')
    return `<button aria-pressed="${i===b}" class="${on?'':'radio-off'}"><b>${name}</b><small>${label}</small></button>`
  }).join('')
  Array.from($('radioSummary').children).forEach((btn,i)=>btn.onclick=()=>{
    if(i===band())return
    $('band').selectedIndex=i;$('band').onchange()
    $('radioSummary').children[i].focus({preventScroll:true})
  })
  $('activeBandName').textContent='启用 '+bands[b]
  $('enabled').checked=!!r&&!r.off
  $('enabled').disabled=!available
  $('mount').value=profile.height??2.6
  $('wallAP').checked=!!profile.wall
  $('angle').value=profile.angle??0
  $('angle').disabled=!profile.wall
  $('power').max=deviceMaxPower(m,b)
  $('power').value=r?.power??Math.min(20,+$('power').max)
  $('gain').value=r?.gain??0
  const width=$('width')
  if(r&&![...width.options].some(o=>+o.value===r.width))width.add(new Option(r.width,r.width))
  for(const o of width.options)o.disabled=+o.value>deviceMaxWidth(m,b)
  width.value=r?.width??20
  updateChannels()
  if(r){
    if(!channels[b].includes(r.channel))$('channel').add(new Option(r.channel,r.channel))
    $('channel').value=r.channel
  }
  for(const id of ['power','gain','channel','width'])$(id).disabled=!available||!r||!!r.off
  const hint=!available?'此型号没有 '+bands[b]+' 射频，选择支持的频段或更换型号。':
    !r||r.off?'此频段已停用，不参与当前频段的覆盖计算。':
    r.power>deviceMaxPower(m,b)||r.width>deviceMaxWidth(m,b)?'当前配置超出设备库参考上限，请核对设备规格。':''
  $('radioHint').hidden=!hint
  $('radioHint').textContent=hint
}
function changeRadio(key,value){
  const selected=f.a.includes(sel),profile=selected?sel[4]:placement
  const physical=['height','angle','wall'].includes(key),b=band()
  if(!physical&&!profile.radios[b]&&!supportsBand(libraryDevice(profile),b))return
  const target=physical?profile:profile.radios[b]??{...defaultRadio(b),off:true}
  if(target[key]===value)return
  if(selected)record()
  target[key]=value
  if(!physical){
    profile.radios[b]=target
    if(selected){sel[2]=target.power;sel[3]=target.channel}
  }
  syncDevice(sel)
  if(selected)render()
}
for(const id of ['enabled','mount','angle','wallAP','gain','width','power','channel']){
  const el=$(id)
  el.onchange=()=>{
    if(el.disabled||el.value==='')return syncDevice(sel)
    const v=id==='enabled'?!el.checked:id==='wallAP'?el.checked:
      el.type==='number'?clamp(+el.value,+el.min,+el.max):+el.value
    if(el.type==='number'&&+el.value!==v)notifyUser('已按可用范围调整为 '+v)
    el.value=el.type==='checkbox'?el.value:v
    changeRadio(({enabled:'off',mount:'height',wallAP:'wall'})[id]||id,v)
  }
}

let pendingModel=null,libraryTarget=null
const libraryBase=()=>libraryTarget?.[4]||placement
function showModel(model){
  pendingModel=model
  for(const btn of $('models').children)btn.setAttribute('aria-pressed',btn._model===model)
  $('apply').disabled=!model
  $('deletePreset').hidden=!model?.profile
  if(!model){
    $('spec').innerHTML='<div class="empty">没有匹配的设备，请更换筛选条件。</div>'
    return
  }
  const proposed=profileFor(model,libraryBase())
  const source=/^https?:\/\//.test(model.source)?`<a href="${escapeText(model.source)}" target="_blank" rel="noopener noreferrer">规格来源 ${icon('arrow')}</a>`:''
  const rows=bands.map((name,i)=>{
    const spec=bandSpec(model,i),r=proposed.radios[i]
    const limit=spec?`最大 ${spec.max_width} MHz · ${spec.max_tx_power_dbm} dBm`:''
    const detail=!r?'不支持':r.off?'停用':`信道 ${r.channel} · ${r.width} MHz · ${r.power} dBm`
    return `<div><b>${name}</b><span>${detail}<small>${limit}</small></span></div>`
  }).join('')
  $('spec').innerHTML=`<h3>${escapeText(model.model)}</h3>
    <p>${escapeText([model.vendor,model.standard].filter(Boolean).join(' · '))}</p>
    <h4>应用后配置</h4><div class="model-proposal">${rows}</div>
    <p>${model.profile?'使用本地保存的射频与安装参数。':'保留安装参数和支持频段的主信道。功率和带宽受参考规格限制，增益按设备库设置。'}</p>
    <p>设备参数仅供规划参考，安装时请核对当地频谱要求和设备固件。${source}</p>`
  $('spec').scrollTop=0
}
function modelList(){
  const term=$('modelSearch').value.trim().toLowerCase(),vendor=$('vendor').value
  const matches=[manualModel,...catalog].filter(m=>
    (!vendor||m.vendor===vendor)&&(!$('matchBand').checked||supportsBand(m,band()))&&
    [m.vendor,m.standard,m.model].join(' ').toLowerCase().includes(term))
  $('libraryCount').textContent=matches.length+' 项'
  $('models').replaceChildren(...matches.map(m=>{
    const btn=make('button')
    btn._model=m
    btn.innerHTML=`<b>${escapeText(m.model)}</b><small>${escapeText([m.vendor,m.standard].filter(Boolean).join(' · '))}</small>`
    btn.onclick=()=>showModel(m)
    return btn
  }))
  showModel(matches.includes(pendingModel)?pendingModel:matches[0])
  $('models').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
}
function vendors(){
  $('vendor').replaceChildren(new Option('全部厂商',''),...[...new Set(catalog.map(m=>m.vendor))].sort().map(s=>new Option(s,s)))
}
$('vendor').onchange=$('matchBand').onchange=$('modelSearch').oninput=modelList
$('chooseModel').onclick=()=>{
  libraryTarget=f.a.includes(sel)?sel:null
  pendingModel=libraryDevice(libraryBase())||manualModel
  $('modelSearch').value='';$('matchBand').checked=false;vendors()
  $('filterBand').textContent='支持 '+bands[band()]
  $('apply').textContent=libraryTarget?'应用到 R'+(1+f.a.indexOf(sel)):'用于新设备'
  $('modelLibrary').showModal();modelList()
  $('modelSearch').focus()
}
$('apply').onclick=()=>{
  if(!pendingModel)return
  const profile=profileFor(pendingModel,libraryBase())
  if(libraryTarget){
    if(!f.a.includes(libraryTarget))return
    record()
    const r=profile.radios[band()]||profile.radios.find(Boolean)
    if(r){libraryTarget[2]=r.power;libraryTarget[3]=r.channel}
    profile.locked=libraryTarget[4].locked
    libraryTarget[4]=profile
    select(libraryTarget);render()
  }else{
    placement=profile
    syncDevice(null)
  }
  $('modelLibrary').close()
}
function saveCustom(list){
  try{localStorage.models=JSON.stringify(list)}
  catch{notifyUser('本地存储不可用，请检查浏览器设置或可用空间。','error');return false}
  custom=list;catalog=catalog.filter(m=>!m.profile).concat(custom)
  return true
}
$('store').onclick=async()=>{
  if(!f.a.includes(sel))return
  const model=await askText('保存自定义型号','型号名称',sel[4].model||'',{note:'将当前设备的三频与安装配置存入此浏览器的设备库。',accept:'保存型号'})
  if(!model)return
  if(custom.some(m=>m.model===model))return notifyUser('设备库已有同名型号，请换个名称。')
  const m={model,vendor:'自定义',profile:{...structuredClone(sel[4]),locked:false,model,vendor:'自定义'}}
  if(saveCustom([...custom,m]))notifyUser('已添加自定义型号 '+model)
}
$('deletePreset').onclick=async()=>{
  const item=pendingModel
  if(!item?.profile||!await confirmAction('删除自定义型号？','仅删除此浏览器内的模板，图纸上的现有设备将保留。','删除模板',true))return
  if(saveCustom(custom.filter(m=>m!==item))){vendors();modelList()}
}
fetch('/models').then(r=>r.json()).then(d=>{
  catalog=d.models.concat(custom)
  if(f)syncDevice(sel)
  if($('modelLibrary').open){vendors();modelList()}
}).catch(()=>{catalog=[...custom];notifyUser('内置型号暂时不可用，仍可使用手动参数。')})
