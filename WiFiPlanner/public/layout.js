// Workspace navigation, panels and command bindings.
const one = selector => document.querySelector(selector)
const each = (selector, fn) => document.querySelectorAll(selector).forEach(fn)
let activePage = 'plan', weakOnly = true, ascending = true, dockMode = 'rooms', dockOpen = null
let dockSort = {index:2, reverse:false}

each('[data-icon]', el => {
  const name = el.dataset.icon
  if (el.tagName === 'BUTTON') {
    if (!el.getAttribute('aria-label') && el.textContent) el.setAttribute('aria-label',el.textContent.trim())
    for (const text of [...el.childNodes]) if (text.nodeType === 3 && text.textContent.trim()) {
      const span = document.createElement('span')
      span.className = 'btn-label'; span.textContent = text.textContent.trim()
      text.replaceWith(span)
    }
  }
  el.insertAdjacentHTML('afterbegin',icon(name))
})

each('.toolstrip button',b=>{b.dataset.hint=b.title||b.getAttribute('aria-label')})
function closeMenus(except) {
  let changed = false
  each('[data-popup]', button => {
    if (button !== except && !$(button.dataset.popup).hidden) {
      $(button.dataset.popup).hidden = true
      button.setAttribute('aria-expanded','false')
      changed = true
    }
  })
  return changed
}
each('[data-popup]', button => {
  const menu = $(button.dataset.popup)
  button.setAttribute('aria-controls',menu.id)
  button.setAttribute('aria-expanded','false')
  button.onclick = () => {
    closeMenus(button)
    menu.hidden = !menu.hidden
    button.setAttribute('aria-expanded',String(!menu.hidden))
  }
})
document.addEventListener('click',e=>{
  if (!e.target.closest('[data-popup]') && !e.target.closest('.control-sheet')) closeMenus()
})
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !one('dialog[open]:not(#view)')) {
    const trigger = one('[data-popup][aria-expanded="true"]')
    if (trigger && closeMenus()) {e.stopPropagation(); trigger.focus()}
  }
  const menu = e.target.closest('.menu')
  if (menu && ['ArrowDown','ArrowUp'].includes(e.key)) {
    e.preventDefault()
    const items = [...menu.querySelectorAll('button:not(:disabled)')]
    items[(items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus()
  }
})
$('stage').after($('view'))
$('readout').after(one('.viewer-hint'))
const stackedView=matchMedia('(max-width:900px), (max-width:1000px) and (max-aspect-ratio:1/1)')
function adaptViewerHint(){
  one('.viewer-hint span').textContent=stackedView.matches?'单指旋转 · 双指缩放或平移':'拖动旋转 · 右键平移 · 滚轮缩放 · 双击复位'
  resizeWorkArea()
}
stackedView.addEventListener('change',adaptViewerHint)
adaptViewerHint()
$('boardControls').append($('spaceSheet'))
let returnToModel=null
function resumePlanning(){
  const resume=!!f?.scale&&returnToModel===f
  switchPage('plan')
  if(resume)window.openSpatial?.({resume:true})
}
function switchPage(name,tab) {
  if(activePage==='plan' && name!=='plan')returnToModel=$('view').open?f:null
  if(name==='plan')returnToModel=null
  if($('view').open)closeSpatial()
  closeMenus()
  activePage = name
  document.body.dataset.page = name
  const plan = name==='plan'
  if (!plan) setFocusMode(false)
  dismissTree()
  one('.workbench').hidden = !plan
  $('analysisPage').hidden = plan
  one('.data-inner').hidden = name!=='analysis'
  $('comparePage').hidden = name!=='compare'
  $('pageName').textContent = name==='compare' ? '方案对比' : '覆盖分析'
  $('exportAnalysis').hidden = name==='compare'
  for (const key of ['plan','analysis','compare']) {
    const btn=$(key+'Mode')
    btn.classList.toggle('current',name===key)
    if(name===key)btn.setAttribute('aria-current','page')
    else btn.removeAttribute('aria-current')
  }
  if (plan) {
    $('board').prepend($('boardControls'))
    resizeWorkArea()
    fit()
  } else {
    $('pageControls').append($('boardControls'))
    if (name==='analysis') {
      analysisSwitchTab(tab || 'overview')
      one('.data-inner').scrollTop=0
    } else if (analysisData) renderComparison(analysisData)
  }
}
$('suggestLayout').onclick=()=>previewOptimization()
$('suggestChannels').onclick=()=>switchPage('analysis','devices')
$('reviewLink').onclick=()=>$('basisLink').click()
$('startReview').onclick=()=>$('survey').click()
$('planMode').onclick=()=>{if(activePage!=='plan')resumePlanning()}
$('analysisMode').onclick=$('openAnalysis').onclick=()=>switchPage('analysis')
$('compareMode').onclick=()=>switchPage('compare')
$('exportPdf').onclick=()=>$('report').click()
$('exportMetrics').onclick=()=>$('exportAnalysis').click()
$('floorSettings').onclick=()=>{switchPage('plan');openInspector('building')}
$('deselect').onclick=()=>tool(0)
$('recalibrate').onclick=()=>tool(4)
$('goalButton').onclick=e=>{e.stopPropagation();$('display').click()}
each('[data-band]',button=>{
  button.onclick=()=>{
    if(!f || +button.dataset.band===band())return
    $('band').selectedIndex=+button.dataset.band
    $('band').dispatchEvent(new Event('change'))
  }
})
function setFocusMode(on) {
  document.body.classList.toggle('focus',on)
  dismissTree()
  $('focusMap').setAttribute('aria-pressed',on)
  $('focusMap').title=on?'退出专注模式 (F)':'专注模式 (F)'
  resizeWorkArea()
}
$('focusMap').onclick=()=>setFocusMode(!document.body.classList.contains('focus'))
function syncTheme(){
  const dark = document.documentElement.dataset.theme==='dark'
  $('themeToggle').innerHTML=icon(dark?'sun':'moon')
  $('themeToggle').title=dark?'切换浅色主题':'切换深色主题'
  if (f) paint()
  if($('view').open)window.scene?.()
  if(activePage==='analysis' && analysisData)analysisRenderOverview(analysisData)
}
$('themeToggle').addEventListener('click',syncTheme)
syncTheme()
function setOriginal(next) {
  if(next)closeSpatial()
  originalOnly=next
  const btn=one('.drawing-toggle')
  btn.setAttribute('aria-pressed',next)
  btn.title=next?'返回热力图 (B)':'查看原图 (B)'
  $('board').classList.toggle('raw',next)
  if(next)setNote('原图查看 · 再按 B 返回')
  else setNote()
  showStartChoices(analysisData)
  mapCursor();paint()
}
one('.drawing-toggle').onclick=()=>{if(!originalOnly)tool(0);setOriginal(!originalOnly)}
each('[data-map]',el=>el.onchange=()=>{
  mapFlags[el.dataset.map]=el.checked
  if(el.dataset.map==='walls')$('walls3').checked=el.checked
  renderProjectTree()
  if($('view').open)window.scene?.()
  $('board').classList.toggle('no-grid',!mapFlags.grid)
  fit()
})
$('alpha').value=$('opacity').value+'%'
$('layer').addEventListener('change',()=>{if (originalOnly)setOriginal(false)})

function resizeWorkArea(){
  if(!f || activePage!=='plan')return
  const area = one('.workspace')
  const h = area.clientHeight, w = area.clientWidth
  if (!w || !h)return
  const summary=one('.pulse').offsetHeight
  area.style.setProperty('--summaryH',summary+'px')
  const plotH = Math.max(360,h-summary)
  const surplus = plotH-w*Math.max(.56,H/W)-134
  const stack = stackedView.matches
  const auto = !stack && surplus>173 && w>620
  const expanded = !document.body.classList.contains('focus') && (dockOpen ?? auto)
  const rowCount=(dockMode==='rooms'?f.rooms.length+1:f.a.length)
  const maxListH=85+Math.max(4,rowCount)*54
  const desired = auto ? Math.min(maxListH,Math.max(215,surplus)) : Math.min(maxListH,Math.max(180,h*.3))
  const height = stack ? (w>706 && one('.inspector').hidden ? 320 : 0) : Math.min(plotH-310,desired)
  const show = expanded && height>104
  $('dock').hidden=!show
  $('dockToggle').setAttribute('aria-pressed',show)
  $('dockToggle').title=show?'收起对象列表':'展开对象列表'
  $('showData').setAttribute('aria-pressed',show)
  one('#showData .btn-label').textContent=show?'收起明细':'房间明细'
  area.style.setProperty('--dock',show?Math.floor(height)+'px':'0px')
  area.style.setProperty('--row-height',clamp((height-85)/Math.max(1,rowCount),41,54)+'px')
  if(show && analysisData) renderDock(analysisData)
}
$('dockToggle').onclick=()=>{dockOpen=$('dock').hidden;resizeWorkArea()}
$('dockClose').onclick=()=>{dockOpen=false;resizeWorkArea()}
new ResizeObserver(resizeWorkArea).observe(one('.workspace'))
new ResizeObserver(()=>{if(activePage==='plan')fit()}).observe($('stage'))

function navigateTo(item, magnify=false) {
  switchPage('plan')
  tool(0)
  if (!item)return
  const room = f.rooms.includes(item)
  if (!room) {
    mapFlags.aps=true
    one('[data-map="aps"]').checked=true
  }
  select(item)
  fit()
  centerOn(item,room,magnify)
  if(getComputedStyle(document.body).overflowY==='auto') $('stage').scrollIntoView({block:'nearest'})
}
function locatePoint(p){
  navigateTo(f.rooms[p.ri])
  locator = [p.x ?? p.xm/f.scale,p.y ?? p.ym/f.scale]
  centerOn(locator,false,true)
  notifyUser(`已定位到 X ${(locator[0]*f.scale).toFixed(2)} m，Y ${(locator[1]*f.scale).toFixed(2)} m · ${p.rssi.toFixed(1)} dBm`)
}

function numberUnit(value,unit='dBm',digits=1) {
  return Number.isFinite(value)?`${value.toFixed(digits)} <small>${unit}</small>`:'—'
}
function dataPairs(pairs) {
  return pairs.map(([k,v])=>`<div><span>${k}</span><strong>${v}</strong></div>`).join('')
}
function updateSelection(){
  each('#projectTree [data-location]',node=>{
    if(sel&&node.dataset.location===locationKey(sel))node.setAttribute('aria-current','true')
    else node.removeAttribute('aria-current')
  })
  const a = f.a.indexOf(sel), r=f.rooms.indexOf(sel), wall=f.w.indexOf(sel)
  const meta = $('objectMeta')
  const cur = analysisData?.current
  $('deviceTools').hidden = mode===2 || r>=0 || wall>=0
  $('deselect').hidden = !sel&&!mode
  $('ends').hidden = wall<0
  $('store').hidden = a<0
  $('auto').disabled = !f.a.length
  $('opt').disabled = !f.a.length || !f.rooms.length
  $('layout').disabled = !f.rooms.length
  $('roomMetrics').replaceChildren()
  if(a>=0){
    meta.innerHTML=`<div class="xy-fields"><label>X 坐标（m）<input id="posX" type="number" step="0.1"></label><label>Y 坐标（m）<input id="posY" type="number" step="0.1"></label></div>
       <label title="锁定后禁止拖动和自动移位">固定设备位置<input id="positionLock" type="checkbox"></label>`
    $('positionLock').checked=!!sel[4].locked
    $('positionLock').onchange=()=>{
      record();sel[4].locked=$('positionLock').checked;render()
    }
    for(const [n,id] of ['posX','posY'].entries()){
      const el = $(id)
      el.disabled=!f.scale||!!sel[4].locked
      el.value=f.scale?(sel[n]*f.scale).toFixed(2):''
      el.onchange=()=>{
        if(!el.value || !f.a.includes(sel))return updateSelection()
        const next=sel.slice(0,2)
        next[n]=+el.value/f.scale
        if(!withinPlan(next)){
          notifyUser('位置超出楼层范围，请重新输入。','error')
          return updateSelection()
        }
        if(sel[n]!==next[n]){record();sel[n]=next[n];render()}
      }
    }
  }else if(r>=0) {
    const room=cur?.floor===f ? cur.rooms[r] : null
    const unit=cur?.difference?'dB':'dBm'
    meta.innerHTML=`<div class="object-head">${icon('area')}<strong>${escapeText(sel[4])}</strong><span>${numberUnit(analysisFloorArea(f,sel),'m²')}</span></div>`
    $('roomMetrics').innerHTML=`<div class="metric-pairs">${dataPairs([
      ...(cur?.difference ? [['平均偏差',numberUnit(room?.avg,unit)],['最小偏差',numberUnit(room?.min,unit)]] :
      [['面积覆盖率',analysisPercent(room?.coverage)],['平均信号',numberUnit(room?.avg,unit)],
      ['最弱信号',numberUnit(room?.min,unit)],['平均信噪比',numberUnit(room?.snr,'dB')]])])}</div>
      <h4>服务设备</h4><div class="contributions"></div>`
    const list=one('.contributions')
    if(cur?.difference){list.previousElementSibling.remove();list.remove()}
    else if(!room?.serving?.length)list.textContent='该来源暂无服务设备统计'
    else for(const [name, area] of room.serving){
      const btn=make('button'), id=/^R(\d+)$/.exec(name)
      btn.innerHTML=`${icon('wifi')}<span>${escapeText(name)}</span><b>${analysisPercent(area/(room.total*cur.cellArea))}</b>${id?icon('right'):''}`
      if(id)btn.onclick=()=>navigateTo(f.a[+id[1]-1])
      else btn.disabled=true
      list.append(btn)
    }
    if(room?.total && !cur.difference) {
      const weak=cur.points.filter(p=>inside(sel,p.x,p.y)).sort((a,b)=>a.rssi-b.rssi)[0]
      if(weak){
        const btn=make('button');btn.className='wide secondary'
        btn.innerHTML=icon('locate')+'定位最弱点';btn.onclick=()=>locatePoint({...weak,ri:r})
        $('roomMetrics').append(btn)
      }
    }
  }else if(wall>=0){
    meta.innerHTML=`<div class="object-head">${icon('wall')}<strong>墙段 ${wall+1}</strong><span>${numberUnit(distance(sel,sel.slice(2))*f.scale,'m',2)}</span></div>`
  }else{
    meta.textContent=mode===2?'设置材质后在图上描绘墙体。':'选择图中对象编辑，或设置新设备参数后放置。'
    if(mode!==2 && mode!==1){
      $('selection').textContent='对象属性'
      const btn=make('button')
      btn.className='wide secondary';btn.innerHTML=icon('wifi')+'放置路由器'
      btn.onclick=()=>tool(1);meta.append(btn)
    }
  }
}

function renderDial(groups,total,delta){
  const holder=$('signalDial')
  holder.classList.toggle('delta',delta)
  if(!total||delta){
    $('qualityBar').replaceChildren()
    $('qualityDial').replaceChildren()
    return
  }
  const ticks=Array.from({length:60},(_,i)=>`<path d="M64 1v${i%5?2:4}" transform="rotate(${i*6} 64 64)"/>`).join('')
  let start=0
  const arcs=groups.map(([,count,tone])=>{
    if(!count)return ''
    const segment=100*count/total, gap=count===total?0:Math.min(segment*.13,.72)
    const arc=`<circle class="${tone}" cx="64" cy="64" r="51" pathLength="100"
      stroke-dasharray="${segment-gap} ${100-segment+gap}" stroke-dashoffset="${-start-gap*.5}"/>`
    start+=segment
    return arc
  }).join('')
  $('qualityDial').innerHTML=`<svg viewBox="0 0 128 128" aria-hidden="true"><g stroke="currentColor" stroke-width="1">${ticks}</g>
    <g transform="rotate(-90 64 64)" stroke-width="10" fill="none">${arcs}</g></svg>`
  $('qualityBar').innerHTML=groups.map(([name,count,tone])=>
    `<div title="${count.toLocaleString()} 个采样点"><i class="${tone}"></i><span>${name}</span><b>${analysisPercent(count/total)}</b></div>`).join('')
}

function qualitySummary(p) {
  const cur=p.current,all=cur?.all,delta=p.difference
  const good=cur?.points.filter(pt=>pt.ok&&pt.rssi>=Math.max(-55,threshold())).length||0
  const ok=all?.ok||0, total=all?.total||0
  const coverage=all?.coverage
  $('planCoverage').innerHTML=delta ? numberUnit(all?.avg,'dB') : Number.isFinite(coverage) ? `${(coverage*100).toFixed(1)}<small>%</small>` : '—'
  one('.overview h3').textContent=delta?'平均信号偏差':'覆盖质量'
  const active=f.a.filter(a=>{const r=radio(a,p.band);return r&&!r.off})
  $('planActions').hidden=!active.length || !f.scale || p.source!==0
  $('suggestLayout').disabled=!p.hasData||!f.rooms.length
  $('suggestLayout').title=f.rooms.length?'比较优化前后的点位和房间覆盖':'请先框选统计房间'
  $('qualityReview').hidden=!total||p.source!==0
  if(!$('qualityReview').hidden){
    const interval=lastCompute?.interval, u=uncertainty(f,p.band)
    const lines=[
      [f.rooms.length?'房间并集约':'楼层范围约',numberUnit(total*cur.cellArea,'m²')],
      ['独立实测位置',(p.survey?.count||0)+' 处'],
      ['信号浮动假设','±'+u.margin.toFixed(1)+' dB'],
      ['覆盖率敏感区间',interval?interval.map(pct).join(' – '):'—']
    ]
    $('reviewStats').innerHTML=lines.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')
  }
  const groups=[['强信号',good,'good'],['达标',ok-good,'fair'],['未达标',total-ok,'bad']]
  renderDial(groups,total,delta)
  $('qualityBar').title=`强信号为达标且 RSSI ≥ ${Math.max(-55,threshold())} dBm，其余达标点单独计入达标。`
  $('statsPair').innerHTML=dataPairs(delta?
    [['最小偏差',numberUnit(all?.min,'dB')],['最大偏差',numberUnit(all?.max,'dB')]]:
    [['平均信号',numberUnit(all?.avg)],['P5 边缘信号',numberUnit(all?.p5)]])
  $('goalButton').innerHTML=`${icon('settings')}<span>${escapeText($('source').value)}</span><span>≥ ${threshold()} dBm</span><span>SNR ≥ ${f.snr??25} dB</span>`
  $('roomTally').textContent=delta ? f.rooms.length+' 间':p.roomPass.total?`${p.roomPass.passed}/${p.roomPass.total} 达标`:''
  $('filterWeak').hidden=delta || !p.hasData || !f.rooms.length
  $('filterWeak').textContent=weakOnly?'全部房间':'只看未达标'
  $('roomSort').innerHTML=icon('sort')+(delta?'信号偏差':'覆盖率')+(ascending?'升序':'降序')
  const issues=p.issues.filter(i=>['high','medium'].includes(i.severity))
  const high=issues.filter(i=>i.severity==='high')
  $('diagnose').classList.toggle('warning',!!issues.length)
  $('diagnosticStatus').textContent=issues.length?`${issues.length} 项风险待检查`+(high.length?` · ${high.length} 项高风险`:''):'查看方案诊断'
  $('bandSummary').innerHTML=`<div class="section-head"><h3>频段对比</h3><span class="spacer"></span><span>覆盖率</span></div>`+
    p.bandRows.map(row=>`<button class="band-row ${row.index===p.band?'active':''}" data-compare-band="${row.index}">${icon('wifi')} ${row.name} <span class="spacer"></span><span>${row.apCount} 台</span><b>${analysisPercent(row.coverage)}</b></button>`).join('')
  $('bandSummary').hidden=!p.bandRows.length
  each('[data-compare-band]',btn=>btn.onclick=()=>one('[data-band="'+btn.dataset.compareBand+'"]').click())
  rankRooms(p)
}
function highlightLinked(item){
  hoverItem=item
  const list=document.querySelectorAll('[data-location]')
  const key=locationKey(item)
  for(const node of list)node.classList.toggle('linked',!!item&&node.dataset.location===key)
  if($('view').open)window.scene3d?.trace(item||window.scene3d?.activeHit)
  else paint()
}
function locationKey(item){
  if(!item)return ''
  const index=f.rooms.indexOf(item)
  return index>=0?'room-'+index:'ap-'+f.a.indexOf(item)
}
function bindLocate(el,item) {
  el.dataset.location=locationKey(item)
  el.onclick=()=>{highlightLinked(null);navigateTo(item)}
  el.onpointerenter=e=>{if(e.pointerType==='mouse')highlightLinked(item)}
  el.onpointerleave=()=>highlightLinked(null)
  el.onfocus=()=>{if(el.matches(':focus-visible'))highlightLinked(item)}
  el.onblur=()=>{if(hoverItem===item)highlightLinked(null)}
}
function rankRooms(p){
  const root=$('ranked')
  const rooms=(p.current?.rooms||[]).map((r,i)=>({...r,i,value:p.difference?r.avg:r.coverage}))
    .filter(r=>p.difference||!p.hasData||!weakOnly||(Number.isFinite(r.value)&&r.value<.9))
    .sort((a,b)=>Number.isFinite(a.value)&&Number.isFinite(b.value)?(a.value-b.value)*(ascending?1:-1):Number.isFinite(b.value)-Number.isFinite(a.value))
  one('.room-label').hidden=!rooms.length
  one('.room-label span').textContent=p.difference?'实测 − 预测':'达标线 90%'
  root.replaceChildren()
  if(!rooms.length){
    root.innerHTML=`<div class="empty">${f.rooms.length?weakOnly&&p.roomPass.passed===f.rooms.length?'全部房间均已达标':'没有低于达标线的有效房间':'框选房间后，可逐间核对覆盖率。'}</div>`
    if(!f.rooms.length){
      const btn=make('button');btn.className='wide';btn.innerHTML=icon('area')+'框选房间';btn.onclick=()=>tool(3)
      root.append(btn)
    }
  }
  for (const r of rooms) {
    const btn=make('button')
    const weak=Number.isFinite(r.value)&&!p.difference&&r.value<.9
    btn.className='rank-row'+(weak?' weak':'')
    btn.title=r.name+' · 点击查看房间属性'
    btn.classList.toggle('critical',weak&&r.value<.6)
    btn.innerHTML=`<span>${escapeText(r.name)}</span>
      <i>${Number.isFinite(r.value)&&!p.difference?`<b style="width:${r.value*100}%"></b>`:''}</i>
      <strong>${p.difference?numberUnit(r.value,'dB'):analysisPercent(r.value)}</strong>`
    bindLocate(btn,f.rooms[r.i]);root.append(btn)
  }
}
$('filterWeak').onclick=()=>{weakOnly=!weakOnly;qualitySummary(analysisData)}
$('roomSort').onclick=()=>{ascending=!ascending;qualitySummary(analysisData)}
each('[data-dock]',btn=>btn.onclick=()=>{
  dockMode=btn.dataset.dock
  dockSort={index:dockMode==='rooms'?2:0,reverse:false}
  $('dockFind').value=''
  each('[data-dock]',b=>b.classList.toggle('active',b===btn))
  renderDock(analysisData)
})
$('dockFind').oninput=()=>renderDock(analysisData)
function orderValues(a,b,descending){
  if(a==null || b==null) return Number(a==null)-Number(b==null)
  const delta=typeof a==='number'&&typeof b==='number'?a-b:
    String(a).localeCompare(String(b),'zh-CN',{numeric:true})
  return descending ? -delta : delta
}
function renderDock(p) {
  const isRoom=dockMode==='rooms', delta=isRoom&&p.difference
  const head=delta?['房间','面积','平均偏差','最小偏差','采样点']:isRoom?
    ['房间','面积','覆盖率','平均信号','最弱信号','平均 SNR','主要设备']:['设备','型号','状态','主信道','带宽','功率','安装高度']
  const suffix=delta?['','m²','dB','dB','']:isRoom?['','m²','%','dBm','dBm','dB','']:['','','','','MHz','dBm','m']
  const rows=isRoom?f.rooms.map((item,i)=>{
    const r=p.current?.rooms[i]||{name:item[4],serving:[]}
    return {item,values:delta?[r.name,r.area,r.avg,r.min,r.total]:[r.name,r.area,r.coverage,r.avg,r.min,r.snr,r.serving[0]?.[0]]}
  }):f.a.map((a,i)=>{
    const r=radio(a,band())
    return {item:a,values:['R'+(i+1),a[4].model,r&&!r.off?'已启用':'已停用',r?.channel,r?.width,r?.power,a[4].height]}
  })
  const index=dockSort.index<head.length?dockSort.index:2
  const query=$('dockFind').value.toLowerCase().trim()
  const list=rows.filter(r=>r.values.join(' ').toLowerCase().includes(query))
    .sort((a,b)=>orderValues(a.values[index],b.values[index],dockSort.reverse))
  $('dockCount').textContent=(query?list.length+' / ':'')+rows.length+(isRoom?' 间':' 台')
  const el=$('dockTable')
  el.innerHTML='<thead><tr>'+head.map((h,i)=>`<th scope="col" ${index===i?`aria-sort="${dockSort.reverse?'descending':'ascending'}"`:''}><button>${h}${index===i?(dockSort.reverse?' ↓':' ↑'):''}</button></th>`).join('')+'</tr></thead><tbody></tbody>'
  el.querySelectorAll('th button').forEach((btn,i)=>btn.onclick=()=>{
    dockSort={index:i,reverse:index===i?!dockSort.reverse:false}
    renderDock(p)
    el.parentElement.scrollTop=0
    el.querySelectorAll('th button')[i].focus({preventScroll:true})
  })
  const body=el.tBodies[0]
  if(!list.length)body.innerHTML=`<tr><td colspan="${head.length}" class="empty">${query?'没有匹配的对象':isRoom?'使用「房间」工具框选区域后查看明细。':'放置路由器后查看设备清单。'}</td></tr>`
  for (const {item,values} of list){
    const row=body.insertRow()
    row.innerHTML=values.map((v,i)=>{
      const cell=v==null?'—':suffix[i]==='%'?analysisPercent(v):suffix[i]?numberUnit(v,suffix[i],isRoom?1:undefined):escapeText(v)
      if(i===0)return '<td>'+icon(isRoom?'area':'wifi')+cell+'</td>'
      if(suffix[i]==='%' && Number.isFinite(v)){
        const status=v<.6?'poor':v<.9?'watch':'pass'
        return '<td><div class="table-bar '+status+'"><span>'+cell+'</span><i><b style="width:'+clamp(v*100,0,100)+'%"></b></i></div></td>'
      }
      if(isRoom && i===6 && v!=null)return '<td><span class="table-radio">'+icon('wifi')+cell+'</span></td>'
      return '<td>'+cell+'</td>'
    }).join('')
    row.tabIndex=0
    row.onkeydown=e=>{if(e.key==='Enter')row.click()}
    bindLocate(row,item)
  }
  if(isRoom && !query && rows.length && p.hasData) {
    const {all,cellArea}=p.current
    const metrics=delta?[numberUnit(all.avg,'dB'),numberUnit(all.min,'dB'),all.total]:
      [analysisPercent(all.coverage),numberUnit(all.avg),numberUnit(all.min),numberUnit(all.snr,'dB'),'—']
    const total=el.createTFoot().insertRow()
    total.title='依据落入任一房间的网格点统计，重叠区域只计一次。'
    total.innerHTML=['房间并集','≈ '+numberUnit(all.total*cellArea,'m²'),...metrics].map(v=>'<td>'+v+'</td>').join('')
  }
}

function updateWorkspace(p){
  each('[data-band]',btn=>btn.setAttribute('aria-pressed',+btn.dataset.band===p.band))
  syncSaveState()
  $('drop').disabled=floors.length===1
  $('up').disabled=f===floors.at(-1)
  $('down').disabled=f===floors[0]
  showStartChoices(p)
  qualitySummary(p)
  renderSetup(p)
  if(window.refreshPlanPanel)window.refreshPlanPanel(p)
  updateSelection()
  resizeWorkArea()
  if (activePage==='compare')renderComparison(p)
  window.refreshComparisonBadge?.(p)
}
function showStartChoices(p){
  // Keep existing drawings available for inspection, even before RF setup.
  const empty=!img&&!f.a.length&&!f.rooms.length&&!f.w.length
  $('onboard').hidden=!(empty&&p?.source===0&&!p?.hasData&&mode===0&&!sampling&&!sel&&!originalOnly)
  if(!$('onboard').hidden&&!$('onboard').childElementCount){
    $('onboard').innerHTML=`${icon('upload')}<strong>将图纸拖到这里</strong>
      <p>PDF、CAD 或图片</p><div><button class="primary">${icon('upload')}导入图纸</button><button>空白布点</button></div>`
    $('onboard').querySelector('.primary').onclick=()=>$('importBtn').click()
    $('onboard').querySelector('button:last-child').onclick=()=>tool(1)
  }
}
function renderSetup(p){
  const root=$('setup')
  root.hidden=!!p.hasData
  root.parentElement.classList.toggle('needs-setup',!root.hidden)
  if(root.hidden)return
  const survey=p.source!==0,scaled=!!f.scale,hasPlan=!!img,hasNodes=f.a.length>0
  const configured=f.a.filter(a=>{const r=radio(a,p.band);return r&&!r.off}).length
  const correction=scaled&&(survey||hasNodes)
  const steps=[]
  const add=(action,glyph,name,description,done=false)=>steps.push({action,glyph,name,description,done})
  if(!correction){
    add('importBtn','upload',hasPlan?'已导入图纸':'导入图纸',hasPlan?`${W} × ${H} px · 可重新导入`:'支持 PDF、DXF、DWG 和图片',hasPlan)
    add('recalibrate','ruler',scaled?'核对图纸比例':'标定图纸比例',scaled?
      `${hasPlan?'图宽':'空白画布'} ${(W*f.scale).toFixed(2)} × ${(H*f.scale).toFixed(2)} m`:'依次点击已知距离的两个端点',scaled)
    add('editBoundary','outline','楼层轮廓',f.footprint?`已设 ${f.footprint.length} 个顶点`:'可选 · 排除图框与室外空白',!!f.footprint)
    if(scaled){
      if(hasPlan)add('detect','scan','自动识墙',f.w.length?`已添加 ${f.w.length} 条墙体`:'可选 · 核对候选墙线后合并',!!f.w.length)
      add('rooms','area','框选房间',f.rooms.length?`已标记 ${f.rooms.length} 间`:'可选 · 分别查看各房间覆盖',!!f.rooms.length)
      add('radio','wifi','放置路由器','在图上选择安装位置')
    }
  }else if(survey){
    add('survey','pin','打开现场勘测',p.source===3?'生成独立的模拟样本':'检查网络筛选、导入或录入实测值')
    add('prediction','plan','返回规划预测','使用路由器与墙体计算覆盖')
  }else if(!configured){
    add('selectAP','settings','检查设备配置',`本层共 ${f.a.length} 台 · 检查频段开关`)
    add('radio','wifi','添加路由器','也可以在图纸上方切换频段')
  }else{
    add('editBoundary','outline','核对统计范围','检查轮廓与房间是否相交')
    add('rooms','area','框选房间','范围内需要至少一个采样点')
  }
  const name=!correction?'楼层规划':survey?'勘测数据不足':!configured?'当前频段未启用':'统计范围内没有采样点'
  const hint=!scaled?'尚未标定，标定后即可识墙和布点。':survey?
    p.difference?'差值视图需要同频段的预测和实测值。':'请确认当前频段有可用的勘测记录。':
    !hasNodes?'添加路由器后即可预览信号覆盖。':`当前查看 ${bands[p.band]} 频段。`
  root.innerHTML=`<h3>${name}</h3><p>${hint}</p>`+steps.map(({action,glyph,name,description,done})=>
    `<button class="setup-step ${done?'done':''}" data-step="${action}">
    ${icon(done?'check':glyph)}<span><b>${name}</b><small>${description}</small></span>${icon('right')}</button>`).join('')+
    `<button class="secondary wide" id="setupSource">${icon('settings')}${escapeText($('source').value)} · 切换数据来源</button>`
  for(const el of root.querySelectorAll('button[data-step]'))el.onclick=()=>{
    const key=el.dataset.step
    if(key==='radio'||key==='rooms')tool(key==='radio'?1:3)
    else if(key==='prediction'){$('source').selectedIndex=0;render()}
    else if(key==='selectAP')navigateTo(f.a[0])
    else $(key).click()
  }
  $('setupSource').onclick=()=>$('display').click()
}
window.addEventListener('analysis:updated',e=>updateWorkspace(e.detail))
if (window.analysisData) updateWorkspace(analysisData)
