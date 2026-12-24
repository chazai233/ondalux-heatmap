// The explorer and coverage strip reflect the current model, including imports.
const narrowTree=matchMedia('(max-width:1000px)')
const compactTree=matchMedia('(max-width:1370px)')
let treeCollapsed=false, treeDrawer=false
function syncTreeState(close=false){
  const cls=document.body.classList
  const overlay=narrowTree.matches || (compactTree.matches&&!one('.inspector').hidden)
  if(close || !overlay || !treeDrawer)cls.remove('tree-open')
  treeDrawer=overlay
  cls.toggle('tree-hidden',!overlay && treeCollapsed)
  const visible=overlay?cls.contains('tree-open'):!treeCollapsed
  $('toggleTree').setAttribute('aria-expanded',visible && !cls.contains('focus') && activePage==='plan')
}
function dismissTree(){
  syncTreeState(true)
}
function toggleProjectTree(show){
  if(treeDrawer)document.body.classList.toggle('tree-open',show??!document.body.classList.contains('tree-open'))
  else treeCollapsed=show===undefined?!treeCollapsed:!show
  syncTreeState()
}
$('toggleTree').setAttribute('aria-controls','projectTree')
narrowTree.addEventListener('change',dismissTree)
compactTree.addEventListener('change',dismissTree)
syncTreeState()
$('toggleTree').onclick=()=>toggleProjectTree()
$('treeClose').onclick=()=>toggleProjectTree(false)
$('treeAdd').onclick=()=>{closeSpatial();$('addFloor').click();dismissTree()}
$('treeSettings').onclick=()=>$('floorSettings').click()
$('treeAddRadio').onclick=()=>{dismissTree();tool(1)}
$('treeAddArea').onclick=()=>{dismissTree();tool(3)}
$('treeImport').onclick=()=>$('importBtn').click()
$('flatView').onclick=()=>{closeSpatial();tool(0)}
$('closeInspector').onclick=()=>tool(0)
$('runOptimize').onclick=()=>$('suggestLayout').click()
$('showData').onclick=()=>{
  if(innerWidth<=706)return switchPage('analysis','rooms')
  if($('dock').hidden)one('[data-dock="rooms"]').click()
  $('dockToggle').click()
}
$('coverageCard').onclick=()=>{
  openInspector('layer',true)
  if(stackedView.matches)one('.inspector').scrollIntoView({block:'nearest'})
}
$('openStats').onclick=()=>switchPage('analysis','rooms')
document.addEventListener('pointerdown',e=>{
  if(document.body.classList.contains('tree-open')&&!e.target.closest('#toggleTree,#projectTree'))dismissTree()
})

function closeSpatial(){
  if($('view').open)$('view').close()
  syncSpatial()
}
function syncSpatial(){
  const spatial=$('view').open
  $('three').setAttribute('aria-pressed',spatial)
  $('flatView').setAttribute('aria-pressed',!spatial)
  $('board').classList.toggle('spatial',spatial)
  $('spaceSheet').hidden=true
  $('spaceControls').setAttribute('aria-expanded','false')
  if(!spatial)fit()
  renderProjectTree()
}

function previewExample(){
  const example=f
  const open=()=>{
    if(f===example && !dirty && !sel && mode===0 && activePage==='plan' && !one('dialog[open]'))window.openSpatial()
  }
  if(window.openSpatial)open()
  else window.addEventListener('spatial:ready',open,{once:true})
}
$('three').onclick=()=>window.addEventListener('spatial:ready',()=>window.openSpatial(),{once:true})

function levelIcon(l){
  const w=l.width||1600,h=l.heightPx||900,k=46/Math.max(w,h)
  const shape=l.footprint?.length?l.footprint:[[0,0],[w,0],[w,h],[0,h]]
  const poly=shape.map(p=>p[0]+','+p[1]).join(' ')
  const walls=l.w.slice(0,220).map(wall=>`M${wall[0]} ${wall[1]}L${wall[2]} ${wall[3]}`).join(' ')
  return `<svg class="blueprint" viewBox="-34 -28 68 56" aria-hidden="true">
    <g transform="matrix(.92 .37 -.75 .5 0 -5)" stroke-linejoin="round" stroke-width="${1/k}">
      <g transform="scale(${k}) translate(${-w/2} ${-h/2})">
        <polygon points="${poly}" transform="translate(${11/k} ${13/k})" fill="#0f4c60" stroke="#24848c"/>
        <polygon points="${poly}" transform="translate(${6/k} ${7/k})" fill="#186476" stroke="#44bdb6"/>
        <polygon points="${poly}" fill="#138581" stroke="#9cf6dc" stroke-width="${1.4/k}"/>
        <path d="${walls}" fill="none" stroke="#b5fff2"/>
      </g>
    </g></svg>`
}
function renderProjectTree(){
  if(!f)return
  const treetop=one('.tree-scroll'),y=treetop.scrollTop
  $('levelTree').replaceChildren(...floors.map((l,i)=>{
    const button=make('button')
    button.className='level-option'
    button.setAttribute('aria-pressed',l===f)
    const detail=l.scale?`${analysisFloorArea(l).toFixed(1)} m²`:'尚未标定'
    button.innerHTML=`${levelIcon(l)}<span><b>${escapeText(l.name||'未命名楼层')}</b><small>${i+1}F <i></i> ${detail}</small></span>${icon('right')}`
    button.title=(l.name||'未命名楼层')+(l===f?' · 楼层设置':'')
    button.onclick=async()=>{
      dismissTree()
      if(f===l)return $('floorSettings').click()
      if(!l.scale)closeSpatial()
      await show(l)
    }
    return button
  }).reverse())
  const spatial=$('view').open
  const layers=[['furniture','image','原始底图'],['walls','wall','建模墙体',f.w.length],
    ['aps','wifi','路由器',f.a.length],...(spatial?[['markers','pin','设备标注']]:[['labels','area','房间标注',f.rooms.length]]),['contours','heat','等值线']]
  $('layerTree').replaceChildren(...layers.map(([key,glyph,title,count])=>{
    const btn=make('button'),active=key==='markers'?$('labels3').checked:mapFlags[key]
    btn.className='layer-option'
    btn.setAttribute('aria-pressed',active)
    btn.title=(active?'隐藏':'显示')+title
    btn.innerHTML=`${icon(glyph)}<span>${title}</span>${count!=null?`<small>${count}</small>`:''}<span class="spacer"></span>${icon(active?'eye':'hide')}`
    btn.onclick=()=>{
      const input=key==='markers'?$('labels3'):one('[data-map="'+key+'"]')
      input.checked=!active
      input.dispatchEvent(new Event('change'))
      $('layerTree').children[layers.findIndex(x=>x[0]===key)]?.focus({preventScroll:true})
    }
    return btn
  }))
  $('nodeCount').textContent=f.a.length
  $('nodeList').replaceChildren(...f.a.map((a,i)=>{
    const btn=make('button'), r=radio(a,band()),live=r&&!r.off
    btn.className='radio-node'
    btn.classList.toggle('sleep',!live)
    btn.innerHTML=`<span class="ap-glyph">${icon('wifi')}</span><b>R${i+1}</b><span class="radio-type">${escapeText(a[4]?.model||'通用')}</span><small>${live?'CH '+r.channel:'已停用'}</small>`
    btn.title=`R${i+1} · ${a[4]?.model||'通用'} · ${live?r.power+' dBm':'此频段已停用'}`
    bindLocate(btn,a)
    return btn
  }))
  $('areaCount').textContent=f.rooms.length
  $('areaList').replaceChildren(...f.rooms.map((room,i)=>{
    const btn=make('button'),r=analysisData?.current?.rooms[i]
    btn.className='area-node'
    const tone=!analysisData?.difference&&Number.isFinite(r?.coverage)?(r.coverage<.6?'poor':r.coverage<.9?'watch':''):''
    btn.innerHTML=`${icon('area')}<span>${escapeText(room[4])}</span><small class="${tone}">${analysisData?.difference?'':analysisPercent(r?.coverage)}</small>`
    bindLocate(btn,room)
    return btn
  }))
  if(!f.a.length)$('nodeList').innerHTML='<p>暂无设备</p>'
  if(!f.rooms.length)$('areaList').innerHTML='<p>暂未标记房间</p>'
  treetop.scrollTop=y
}
function plotDistribution(p){
  const points=p.current?.points||[],diff=p.difference
  const start=diff?-20:-85, step=2, bars=Array(20).fill(0)
  for(const pt of points)bars[clamp(Math.floor((pt.rssi-start)/step),0,19)]++
  const max=Math.max(1,...bars), el=$('histPlot')
  $('histTitle').textContent=diff?'偏差分布':'信号强度分布'
  $('histMetric').innerHTML=`平均 <b>${numberUnit(p.current?.all?.avg,diff?'dB':'dBm')}</b>`
  el.innerHTML=`<div class="histogram">${bars.map((n,i)=>{
    const lo=start+step*i
    const tint=diff?mapColor(lo+1,0,2,-20,20):rgb(lo+1)
    const description=(i===0?`< ${lo+step}`:i===19?`≥ ${lo}`:`${lo} 至 ${lo+step}`)+(diff?' dB':' dBm')
    const tooltip=`${description} · ${n.toLocaleString()} 点 · ${analysisPercent(n/points.length)}`
    return `<i title="${tooltip}" style="--value:${100*n/max}%;--tint:rgb(${tint.map(Math.round)})"></i>`
  }).join('')}</div><div class="hist-axis">${[0,1,2,3,4].map(i=>`<span>${start+i*10}</span>`).join('')}</div>`
  if(!diff && threshold()>=start && threshold()<=start+40){
    const marker=make('i')
    marker.className='threshold-mark';marker.style.left=(threshold()-start)*2.5+'%'
    marker.title='信号目标 '+threshold()+' dBm';el.append(marker)
  }
}
let wasMissing=false
function refreshPlanPanel(p){
  renderProjectTree()
  const all=p.current?.all,delta=p.difference
  $('scopeMetric').innerHTML=(delta?'实测平均偏差':'面积覆盖率')+icon('right')
  $('scopeValue').innerHTML=delta?numberUnit(all?.avg,'dB'):Number.isFinite(all?.coverage)?(all.coverage*100).toFixed(1)+'<small>%</small>':'—'
  $('scopeSub').textContent=$('source').value+(delta?'':' · ≥ '+threshold()+' dBm')
  $('runOptimize').disabled=$('planActions').hidden||$('suggestLayout').disabled
  $('runOptimize').title=$('runOptimize').disabled?'预测模式下添加房间和设备后启用':'预览优化后的设备位置与覆盖变化'
  const rows=(p.current?.rooms||[]).map((r,i)=>({...r,i})).filter(r=>Number.isFinite(delta?r.avg:r.coverage))
    .sort((a,b)=>delta?Math.abs(b.avg)-Math.abs(a.avg):a.coverage-b.coverage)
  const weak=delta?rows.length:rows.filter(r=>r.coverage<.9).length
  $('weakHeading').innerHTML=(delta?'偏差最大房间':weak?'未达标房间':'房间覆盖')+`<em>${weak||rows.length}</em>`
  $('weakQueue').replaceChildren(...rows.slice(0,Math.min(3,weak||3)).map(r=>{
    const btn=make('button')
    btn.innerHTML=`<span>${escapeText(r.name)}</span><i><b style="width:${delta?Math.min(100,Math.abs(r.avg)*5):100*r.coverage}%"></b></i><strong>${delta?numberUnit(r.avg,'dB'):analysisPercent(r.coverage)}</strong>`
    btn.className=delta?'offset':r.coverage<.6?'poor':r.coverage<.9?'watch':'good'
    bindLocate(btn,f.rooms[r.i]);return btn
  }))
  if(!rows.length)$('weakQueue').innerHTML='<small>标记房间后查看分区数据</small>'
  plotDistribution(p)
  const missing=!p.hasData
  one('.pulse').hidden=missing
  $('three').disabled=!f.scale
  if(missing&&!$('view').open&&!sel&&mode!==1&&mode!==2)openInspector('layer',true)
  if(!missing&&!sel&&mode===0&&one('.inspector-tabs .active').dataset.tab==='layer'&&wasMissing)openInspector('layer',false)
  wasMissing=missing
  if($('view').open)window.scene?.()
}
document.fonts.ready.then(()=>{if(f){paint();window.scene?.()}})
