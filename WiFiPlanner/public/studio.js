let future = [], sampling = '', catalog = [], custom = []
try {
  const models=JSON.parse(localStorage.models || '[]')
  if(Array.isArray(models))custom=models.filter(m=>m?.profile && validDevice([0,0,20,36,m.profile]))
} catch { /* An invalid local preset should not block access to the project. */ }
const html = (el, str, at = 'beforeend') => el.insertAdjacentHTML(at, str)

html($('wall'), '<button id="ends" class="secondary wide">编辑端点及三频损耗</button>')
const settings = [
  ['height', '层高 m', 3, .1, 100], ['slab', '下方楼板 dB', 15, 0, 100],
  ['dx', '横移 m', 0, -5000, 5000], ['dy', '纵移 m', 0, -5000, 5000],
  ['receiver', '接收高度 m', 1.2, 0, 100], ['receiverGain', '接收增益 dBi', 0, -20, 40],
  ['noise', '噪声系数 dB', 7, 0, 40], ['exp', '路径指数', 2.2, 1, 6],
  ['snr', '最低 SNR dB', 25, 0, 80], ['cca', 'CCA dBm', -82, -120, 0]
]
html($('scale'), '<details><summary>对齐与传播设置</summary>' + settings.map(([key, name]) => `<label>${name}<input type="number" step="0.1" id="${key}"></label>`).join('') + '<label>只计算本层<input type="checkbox" id="local"></label><button id="up" class="wide">上移一层</button><button id="down" class="wide" style="margin-top:6px">下移一层</button></details><button id="link" class="secondary wide" style="margin-top:8px">关联底图</button><input type="file" hidden id="linkFile">', 'afterend')

html(document.body, `<dialog id="view" aria-labelledby="viewerTitle">
  <div class="viewer-shell">
    <header class="dialog-head">
      <h2 id="viewerTitle">${icon('cube')}三维视图</h2>
      <span id="viewerBand"></span>
      <button class="viewer-close bare push" data-close>${icon('close')}关闭</button>
    </header>
    <main class="viewer-main">
      <div id="viewport" aria-label="三维覆盖视图"></div>
      <svg id="locationTrace" aria-hidden="true"></svg>
      <div class="viewer-toolbar">
        <button data-view-preset="iso">轴测</button><button data-view-preset="top">俯视</button><button data-view-preset="front">正视</button>
        <span class="divider"></span><button id="reset" title="复位视角 (0)">${icon('fit')}复位</button>
      </div>
      <svg id="orient" viewBox="-46 -46 92 92" aria-label="图纸坐标方向"></svg><div id="viewerPoseOverlay"></div>
      <div id="viewerSelection" class="viewer-selection" hidden></div>
      <div id="viewerLegend"></div>
    </main>
    <aside class="viewer-side popover control-sheet align-right" id="spaceSheet" hidden>
      <section>
        <h3>楼层</h3><div id="viewerLevels"></div>
        <label>仅显示当前层<input id="solo" type="checkbox"></label>
        <label id="gapControl">分层间距 <output id="gapValue">0 m</output><input id="gap3" aria-label="增加楼层间距" type="range" min="0" max="10" step=".5" value="0"></label>
      </section>
      <section><h3>显示设置</h3>
        <label>频段<select id="band3"><option>2.4 GHz</option><option>5 GHz</option><option>6 GHz</option></select></label>
        <label>图层<select id="layer3"></select></label>
        <label>立体家具（示例）<input id="fixtures3" type="checkbox" checked></label>
        <label>显示墙体<input id="walls3" type="checkbox" checked></label>
        <label id="cutControl">墙高显示 <output id="cutValue">45%</output><input id="cut3" aria-label="显示墙高比例" type="range" min="10" max="100" step="5" value="45"></label>
        <label>叠加热力图<input id="heat3" type="checkbox" checked></label>
        <label>设备与楼层标注<input id="labels3" type="checkbox" checked></label>
      </section>
      <section><h3>可见范围</h3><div id="viewerStats"></div></section>
      <button class="wide secondary" id="toPlan">编辑当前楼层 ${icon('arrow')}</button>
    </aside>
    <footer class="viewer-hint"><b id="pickReadout" hidden></b><span>拖动旋转 · 右键平移 · 滚轮缩放 · 双击复位</span></footer>
  </div>
</dialog>
<dialog id="review" aria-labelledby="reviewTitle">
  <div class="review-shell">
    <header class="dialog-head">
      <h2 id="reviewTitle">${icon('scan')}自动识墙</h2>
      <span id="origin" role="status"></span>
      <button class="icon-button push" aria-label="关闭" data-close>${icon('close')}</button>
    </header>
    <div class="review-actions">
      <label>灵敏度<input id="sense" type="range" min="15" max="95" value="55"><output id="senseValue">55</output></label>
      <button id="again">重新识别</button>
      <label class="length-filter">保留长度<select id="wallMin"><option value="0">全部</option><option value="1">≥ 1 m</option><option value="1.5">≥ 1.5 m</option><option value="2">≥ 2 m</option><option value="3">≥ 3 m</option></select></label>
      <span class="spacer"></span><button class="bare" id="wallBack">${icon('undo')}撤回剔除</button>
      <button id="mapping">${icon('settings')}批量设材质</button>
    </div>
    <div class="review-body">
      <div class="review-canvas">
        <canvas id="preview" aria-label="点击图中标记的墙线可编辑对应参数"></canvas>
        <div id="reviewKey"><i></i>薄墙<i></i>厚墙 ≥ 15 cm<i></i>已选</div>
        <div id="reviewBusy" role="status" hidden>正在本机识别墙线…</div>
      </div>
      <aside class="review-list">
        <div class="review-list-head"><strong id="wallCount">候选墙体</strong><small>端点坐标单位为像素</small></div>
        <div id="candidates"></div>
      </aside>
    </div>
    <footer class="dialog-foot"><span>点选图中墙线修改参数。合并时跳过重复墙线，可整批撤销。</span>
      <button data-close>取消</button><button id="accept" class="primary">合并墙体</button>
    </footer>
  </div>
</dialog>
<dialog id="field" aria-labelledby="fieldTitle">
  <header class="dialog-head"><h2 id="fieldTitle">${icon('pin')}现场勘测</h2><span id="surveyContext"></span>
    <button class="icon-button push" aria-label="关闭" data-close>${icon('close')}</button></header>
  <div class="field-body">
    <div class="field-actions">
      <button class="primary" id="manual">${icon('plus')}手工记录</button><button id="scan">${icon('wifi')}本机扫描</button>
      <button id="loadCSV">${icon('upload')}导入 CSV</button><input hidden type="file" id="csvFile" accept=".csv">
      <button id="writeCSV">${icon('export')}导出实测</button><span class="spacer"></span><button class="bare" id="sim">模拟采样</button>
    </div>
    <p class="field-desc">选择记录方式后，在图上点击测量位置。扫描使用本机网卡，模拟样本单独保存。</p>
    <div id="surveyMetrics"></div>
    <div class="field-filter">
      <label>网络名称<input id="ssid" placeholder="全部 SSID" list="knownNetworks"><datalist id="knownNetworks"></datalist></label>
      <label>普通克里金插值<input type="checkbox" id="kriging"></label>
    </div>
    <h3>实测记录</h3><p id="summary"></p>
    <div id="errors"></div>
    <details><summary>导入格式与计算口径</summary>
      <p>CSV 使用 UTF-8 编码。X、Y 以图纸左上角为原点，向右和向下为正，单位为米。按下列列名提供数据。</p>
      <code>point,x_m,y_m,timestamp_ms,ssid,bssid,rssi_dbm,frequency_mhz,security</code>
      <p>偏差等于实测最强 RSSI 减去预测最强 RSSI。同一坐标保留最强读数计算偏差与均方根误差（RMSE）。普通克里金适用于不超过 64 个独立位置，其他情况采用反距离加权。</p>
    </details>
  </div>
  <footer class="dialog-foot"><span>导出包含本层所有频段的实测记录。</span><button data-close>关闭</button>
    <button id="showSurvey" class="secondary">查看实测分布 ${icon('arrow')}</button></footer>
</dialog>
<div id="printout"></div>`)
document.querySelectorAll('[data-close]').forEach(el => el.onclick = () => el.closest('dialog').close())

// Tabs in the inspector.
for (const tab of document.querySelectorAll('.inspector-tabs button')) {
  tab.onclick = () => {
    document.querySelectorAll('.inspector-tabs button').forEach(b => {
      b.classList.toggle('active', b === tab)
      b.setAttribute('aria-selected', b === tab)
    })
    document.querySelector('.inspector-content').scrollTop = 0
    document.querySelectorAll('.inspector-content > section').forEach(p => p.hidden = p.dataset.panel !== tab.dataset.tab)
  }
}
function openInspector(tab = 'layer', reveal = tab !== 'layer') {
  document.querySelector('.inspector').hidden = !reveal
  window.dismissTree?.()
  const button = document.querySelector(`.inspector-tabs button[data-tab="${tab}"]`)
  if (button && !button.classList.contains('active')) button.click()
}

function snapshot() { return [structuredClone(floors), floors.indexOf(f), $('title').textContent] }
function restore(from, to) {
  if (!from.length) return
  to.push(snapshot())
  const [list, i, name] = from.pop()
  $('title').textContent = name
  floors = list; dirty = true; show(list[i])
}
function prepare(l) {
  l.width ||= 1600; l.heightPx ||= 900; l.samples ||= []
  for (const a of l.a) if (!a[4]) {
    const b = l.band ?? 1
    a[4] = { model: '通用', angle: 0, height: 2.6, radios: bands.map((_, i) => i === b ? { power: a[2], channel: a[3], gain: 0, width: 20 } : null) }
  }
  return l
}
function syncFloor() {
  sampling = ''; f.width = W; f.heightPx = H
  for (const [key, , v] of settings) $(key).value = f[key] ?? v
  $('local').checked = !!f.local
  $('boundaryInfo').textContent=(f.footprint?.length?f.footprint.length+' 个顶点':'整张图纸')+(f.scale?' · '+analysisFloorArea(f).toFixed(1)+' m²':' · 尚未标定')
  $('canvasFloor').textContent = f.name || '未命名楼层'
  $('scaleLabel').textContent = f.scale ? `比例 ${(1 / f.scale).toFixed(1)} px/m · 层高 ${f.height ?? 3} m` : '尚未标定'
}
function refreshMaterials() { $('material').replaceChildren(...materials.map(m => new Option(m[0]))) }
for (const [key, , , lo, hi] of settings) $(key).onchange = () => { record(); f[key] = clamp(+$(key).value, lo, hi); syncFloor(); render() }
$('local').onchange = () => { record(); f.local = $('local').checked; render() }
for (const id of ['up', 'down']) $(id).onclick = () => {
  const i = floors.indexOf(f), j = i + (id === 'up' ? 1 : -1)
  if (floors[j]) { record(); [floors[i], floors[j]] = [floors[j], f]; show(f) }
}

$('band').onchange = () => { f.band = $('band').selectedIndex; updateChannels(); select(sel); render() }
$('source').onchange = render
$('auto').onclick = () => applyRecommendation(analysisData)
$('redo').onclick = () => restore(future, historyList)
$('three').onclick = () => notifyUser('三维模块尚未就绪，请检查浏览器是否支持 WebGL 2。')
$('report').onclick = () => report(true)
$('csv').onclick = () => csv('全楼设备', deviceTable())
$('lux').onclick = async () => {
  if(floors.some(l=>!l.scale))return notifyUser('请先标定全部楼层')
  if(!await confirmAction('导出 Ondalux 工程？','此格式使用当前层的传播参数，不包含统计房间、方案基准、自定义设备库或模拟样本。建议同时保存 JSON 项目。','导出 .lux'))return
  try {saveBlob(await post('pack',JSON.stringify(toLux())),$('title').textContent+'.lux')}
  catch(e){notifyUser(e.message,'error')}
}
$('link').onclick = () => $('linkFile').click()
// Use one path for file choosers and local drag/drop. The modal prevents
// edits while a plan is being decoded and never replaces a failed import.
$('fileProgress').oncancel=e=>e.preventDefault()
async function loadLocalFile(file,id){
  if(!file||!f||$('fileProgress').open)return
  if(id==='csvFile'&&!f.scale)return notifyUser('导入实测数据前请先标定楼层。','error')
  closeMenus()
  const modal=$('fileProgress')
  $('fileName').textContent=file.name
  $('fileStatus').textContent=id==='project'?'检查规划工程':id==='csvFile'?'检查实测数据':'正在读取图纸'
  modal.showModal()
  try{
    if(id==='project')await openProject(file)
    else if(id==='csvFile')await importSurvey(file)
    else await importPlan(file,id==='linkFile')
  }catch(err){notifyUser(err.message||'读取失败，请检查格式和页码。DWG 需配置 DWG2DXF。','error')}
  finally{modal.close()}
}
for(const id of ['file','linkFile','project','csvFile'])$(id).onchange=e=>{
  const file=e.target.files[0];e.target.value=''
  return loadLocalFile(file,id)
}
const fileDrag=e=>e.dataTransfer?.types.includes('Files')
document.addEventListener('dragover',e=>{
  if(!fileDrag(e))return
  e.preventDefault()
  if(!f||document.querySelector('dialog[open]:not(#view)')){e.dataTransfer.dropEffect='none';return}
  e.dataTransfer.dropEffect='copy'
  $('dropZone').hidden=false
})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('dropZone').hidden=true})
window.addEventListener('blur',()=>$('dropZone').hidden=true)
document.addEventListener('drop',e=>{
  if(!fileDrag(e))return
  e.preventDefault()
  $('dropZone').hidden=true
  if(document.querySelector('dialog[open]:not(#view)'))return
  const files=e.dataTransfer.files
  if(files.length!==1)return notifyUser('每次请拖入一个文件。多层图纸可使用多页 PDF。','error')
  const file=files[0],ext=file.name.toLowerCase().split('.').pop()
  const id=['json','lux','hcraft'].includes(ext)?'project':ext==='csv'?'csvFile':
    ['png','jpg','jpeg','webp','pdf','dxf','dwg'].includes(ext)?'file':null
  if(!id)return notifyUser('不支持此文件。请选择工程文件、PDF、CAD 图纸、图片或实测 CSV。','error')
  if(id!=='project')switchPage('plan')
  loadLocalFile(file,id)
})
action('layout', '按面积试排', 'auto', async () => {
  if (!f.scale || !f.rooms.length) return notifyUser('请先标定并框选房间')
  const area = await askText('按房间面积试排','每台目标面积（m²）',100,{type:'number',min:1,note:'每个统计房间至少放置一台，保留原有设备。请检查可用的安装位置与供电条件。',accept:'计算数量'})
  if (!(area > 0)) return
  const plan = f.rooms.map(([x, y, a, b]) => {
    const n = Math.max(1, Math.ceil((a - x) * (b - y) * f.scale ** 2 / area))
    return { x, y, a, b, n, cols: clamp(Math.round(Math.sqrt(n * (a - x) / (b - y))), 1, n) }
  })
  const total=plan.reduce((sum, r) => sum + r.n, 0)
  if(total>100)return notifyUser('试排超过 100 台，请调大每台目标面积。')
  const positions=[]
  for(const {x,y,a,b,n,cols} of plan)for(let i=0;i<n;i++){
    const p=[x+(a-x)*(i%cols+.5)/cols,y+(b-y)*(Math.floor(i/cols)+.5)/Math.ceil(n/cols)]
    if(withinPlan(p))positions.push(p)
  }
  if(!positions.length)return notifyUser('没有位于楼层轮廓内的候选位置，请检查房间范围。')
  const skipped=total-positions.length
  if(!await confirmAction('新增 '+positions.length+' 台路由器？',(skipped?'已跳过轮廓外的 '+skipped+' 处位置。':'')+'原有 '+f.a.length+' 台保留在原位，新增后可整批撤销。','放置设备'))return
  record()
  for(const p of positions)f.a.push(newAP(p))
  $('source').selectedIndex=0; tool(0); render(); notifyUser('已按面积试排，请分配信道并核对安装条件。')
})
function snap(p) {
  if (mode === 2) for (const w of f.w) for (const a of [w.slice(0, 2), w.slice(2, 4)]) if (distance(a, p) < 8 / viewport2d.scale) return a
  return p
}
$('ends').onclick = async () => {
  if(!f.w.includes(sel))return
  const base=sel[6] || materials[sel[4]].slice(1,4)
  const coords=['起点 X','起点 Y','终点 X','终点 Y'].map((name,i)=>({name:name+' (px)',type:'number',value:+sel[i].toFixed(3),min:0,max:i%2?H:W}))
  const losses=base.map((value,i)=>({name:bands[i]+' 损耗 (dB)',type:'number',min:0,max:200,value}))
  const v=await askOptions('墙体端点与损耗',[...coords,...losses],{note:'坐标以图纸左上角为原点。按标称厚度填写损耗，计算时会折算到实际墙厚。',accept:'应用修改'})
  if(!v)return
  if(!distance(v,v.slice(2)))return notifyUser('起点和终点不能重合。')
  record();sel.splice(0,4,...v.slice(0,4))
  const values=v.slice(4)
  if(values.every((loss,i)=>loss===materials[sel[4]][i+1]))sel.length=6
  else sel[6]=values
  select(sel);render()
}
function overlay(ctx,u,l=f,b=band(),source=0) {
  for (const r of l.samples || []) {
    if(r.band!==b || !r.sim && l.ssid && l.ssid!==r.ssid || !!r.sim !== (source===3))continue
    ctx.fillStyle = r.sim ? '#f49028' : '#005b82'; ctx.beginPath(); ctx.arc(r.x, r.y, 4 * u, 0, 7); ctx.fill() }
}
