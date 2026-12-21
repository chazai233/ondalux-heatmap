// Keep existing editor controls and their keyboard handlers intact.
;(() => {
  const q = s => document.querySelector(s)
  const icon = d => '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+d+'"/></svg>'
  const paths = [
    'M4 3l16 8-7 2-3 7z',
    'M3 15h18v6H3zM7 18h1m3 0h1M5 6q7-6 14 0M8 9q4-4 8 0M12 12h.1',
    'M2 5h20v14H2zM2 12h20M8 5v7m8 0v7',
    'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
    'M2 16L16 2l6 6L8 22zM6 12l3 3m0-6 2 2m1-5 3 3',
    'M12 2l10 5v10l-10 5-10-5V7zM2 7l10 5 10-5m-10 5v10',
    'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M2 12h20M8 8h8v8H8z',
    'M12 21S5 14 5 9a7 7 0 1114 0c0 5-7 12-7 12zM9.5 9a2.5 2.5 0 105 0 2.5 2.5 0 10-5 0',
    'M5 3h10l4 4v14H5zM9 16v-3m3 3V9m3 7v-5',
    'M5 18v-6m7 6V4m7 14V9M2 21h20',
    'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16'
  ]
  document.querySelectorAll('.tool-icon').forEach((el,i)=>el.innerHTML=icon(paths[i]))
  const header=q('.topbar'), actions=q('.top-actions'), side=q('.inspector')
  const nav=document.createElement('nav')
  nav.className='modes'
  nav.innerHTML='<button id="planMode" class="active">'+icon(paths[10])+'规划</button><button id="analysisMode">'+icon(paths[9])+'分析</button>'
  header.insertBefore(nav,actions)
  nav.append($('three'),$('survey'),$('report'))
  $('three').lastElementChild.textContent='三维'
  const menu=document.createElement('div')
  menu.id='projectMenu'
  menu.setAttribute('popover','auto')
  header.append(menu)
  menu.append($('newBtn'),$('openBtn'),$('importBtn'),$('lux'),$('csv'),$('help'))
  menu.addEventListener('click',()=>menu.hidePopover())
  actions.prepend($('save'))
  actions.insertAdjacentHTML('afterbegin','<button popovertarget="projectMenu">文件 ▾</button>')
  $('help').textContent='使用说明'
  $('save').textContent='保存'
  $('exportBtn').insertAdjacentHTML('afterbegin',icon('M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5'))
  q('.canvas-head').prepend(q('.subbar'))
  const upload=document.createElement('button')
  upload.className='quick-import'
  upload.innerHTML=icon('M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5')+'导入图纸'
  upload.onclick=()=>$('importBtn').click()
  q('.rail').prepend(upload)
  const summary=document.createElement('button')
  summary.className='live-summary'
  summary.innerHTML=`
    <span class="coverage-ring"><b></b><small>面积覆盖率</small></span>
    <span class="live-values">
      <span>平均信号 <strong></strong></span>
      <span>边缘信号 <strong></strong></span>
      <span>房间达标 <strong></strong></span>
    </span>
    <span class="summary-link">查看完整分析 <span>→</span></span>`
  summary.onclick=()=>$('analysisMode').click()
  side.prepend(summary)
  function refreshSummary(){
    const coverage=$('coverage').textContent
    summary.querySelector('b').textContent=coverage
    summary.style.setProperty('--coverage',(parseFloat(coverage)||0)+'%')
    const metrics=['avgSignal','edgeSignal','roomPassRate']
    summary.querySelectorAll('strong').forEach((el,i)=>el.textContent=$(metrics[i]).textContent)
  }
  new MutationObserver(refreshSummary).observe(q('.kpi-strip'),{childList:true,subtree:true,characterData:true})
  refreshSummary()
  q('.project-actions').remove()
  $('addFloor').textContent='＋'
  $('addFloor').title='添加楼层'
  const map=q('.canvas-card'), details=q('.analysis-center')
  map.after(q('.kpi-strip'))
  q('.canvas-head').append(q('.zoom-grid'))
  q('.legend-bar').prepend($('scope'))
  const expand=document.createElement('button')
  expand.title='展开地图或恢复参数面板'
  expand.setAttribute('aria-label',expand.title)
  expand.setAttribute('aria-pressed','false')
  expand.innerHTML=icon('M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6')
  expand.onclick=()=>expand.setAttribute('aria-pressed',String(q('.workbench').classList.toggle('expanded')))
  q('.zoom-grid').append(expand)
  const drawing=document.createElement('button')
  drawing.className='drawing-toggle'
  drawing.setAttribute('aria-pressed','false')
  drawing.textContent='查看原图'
  drawing.onclick=()=>{
    const original=drawing.getAttribute('aria-pressed')!=='true'
    drawing.setAttribute('aria-pressed',String(original))
    drawing.textContent=original?'恢复叠图':'查看原图'
    paint()
  }
  q('.zoom-grid').prepend(drawing)
  $('map').addEventListener('pointerdown',()=>{
    if(drawing.getAttribute('aria-pressed')==='true')drawing.click()
  },true)
  $('tools').append($('undo'),$('redo'))
  $('undo').innerHTML=icon('M9 4L3 10l6 6M3 10h11q7 0 7 9')+'撤销'
  $('redo').innerHTML=icon('M15 4l6 6-6 6m6-6H10q-7 0-7 9')+'重做'
  $('planMode').onclick=()=>window.scrollTo({top:0,behavior:'smooth'})
  $('analysisMode').onclick=()=>details.scrollIntoView({behavior:'smooth'})
  const update=()=>{
    const active=details.getBoundingClientRect().top < innerHeight*.48
    $('analysisMode').classList.toggle('active',active)
    $('planMode').classList.toggle('active',!active)
  }
  window.addEventListener('scroll',update,{passive:true})
  const bandsUI=document.createElement('div')
  bandsUI.className='band-picker'
  for(const opt of $('band').options){
    const btn=document.createElement('button')
    btn.textContent=opt.text
    btn.onclick=()=>{
      if(opt.selected)return
      opt.selected=true
      $('band').dispatchEvent(new Event('change'))
    }
    bandsUI.append(btn)
  }
  $('band').parentElement.after(bandsUI)
  $('band').parentElement.hidden=true
  bandsUI.setAttribute('role','group')
  bandsUI.setAttribute('aria-label','频段')
  const sync=()=>Array.from(bandsUI.children).forEach((el,i)=>el.setAttribute('aria-pressed',String(i===$('band').selectedIndex)))
  new MutationObserver(sync).observe($('canvasFloor'),{childList:true})
  sync()
  const meter=document.createElement('output')
  $('opacity').before(meter)
  $('opacity').addEventListener('input',()=>meter.value=$('opacity').value+'%')
  meter.value=$('opacity').value+'%'
  const observer=new ResizeObserver(()=>{if(W)fit()})
  observer.observe($('stage'))
})()
