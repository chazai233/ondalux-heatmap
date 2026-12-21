let future = [], sampling = '', catalog = [], custom = JSON.parse(localStorage.models || '[]')
const html = (el, str, at = 'beforeend') => el.insertAdjacentHTML(at, str)

html($('tools'), `<div class="rail-divider"></div>
  <button id="three" title="打开三维覆盖视图"><span class="tool-icon">◈</span><span>立体 3D</span></button>
  <button id="detect" title="从 PDF 或图片中识别墙体"><span class="tool-icon">⌗</span><span>自动识墙</span></button>
  <button id="survey" title="导入或记录现场勘测"><span class="tool-icon">◎</span><span>勘测</span></button>
  <button id="report" title="生成并打印报告"><span class="tool-icon">▤</span><span>报告</span></button>
  <button id="redo" title="重做 (Ctrl+Y)"><span class="tool-icon">↷</span><span>重做</span></button>`)

html($('selection').parentNode, `<div class="catalog-block">
  <details open><summary>设备库与射频</summary>
    <div class="catalog-toolbar"><select id="vendor" aria-label="厂商"></select><select id="models" aria-label="型号"></select></div>
    <div id="spec" class="model-summary"></div>
    <button id="apply" class="secondary wide">应用到选中设备</button>
    <button id="store" class="wide" style="margin-top:6px">保存为自定义型号</button>
    <label>启用本频段<input type="checkbox" id="enabled"></label>
    <label>带宽 MHz<select id="width"><option>20</option><option>40</option><option>80</option><option>160</option><option>320</option></select></label>
    <label>增益 dBi<input id="gain" type="number" min="-10" max="40" value="0"></label>
    <label>安装高度 m<input id="mount" type="number" min="0" max="100" value="2.6"></label>
    <label>壁挂定向<input id="wallAP" type="checkbox"></label>
    <label>朝向 °<input type="number" id="angle" min="0" max="360" value="0"></label>
  </details>
</div>`, 'afterbegin')

html($('wall'), '<button id="ends" class="secondary wide">编辑端点及三频损耗</button>')
const settings = [
  ['height', '层高 m', 3, .1, 100], ['slab', '下方楼板 dB', 15, 0, 100],
  ['dx', '横移 m', 0, -5000, 5000], ['dy', '纵移 m', 0, -5000, 5000],
  ['receiver', '接收高度 m', 1.2, 0, 100], ['receiverGain', '接收增益 dBi', 0, -20, 40],
  ['noise', '噪声系数 dB', 7, 0, 40], ['exp', '路径指数', 2.2, 1, 6],
  ['snr', '最低 SNR dB', 25, 0, 80], ['cca', 'CCA dBm', -82, -120, 0]
]
html($('scale'), '<details><summary>对齐与传播设置</summary>' + settings.map(([key, name]) => `<label>${name}<input type="number" step="0.1" id="${key}"></label>`).join('') + '<label>只计算本层<input type="checkbox" id="local"></label><button id="up" class="wide">上移一层</button><button id="down" class="wide" style="margin-top:6px">下移一层</button></details><button id="link" class="secondary wide" style="margin-top:8px">关联底图</button><input type="file" hidden id="linkFile">', 'afterend')

html(document.body, `<dialog id="view">
  <div class="viewer-shell">
    <aside class="viewer-side">
      <span class="eyebrow">3D VIEWER</span><h2>立体覆盖视图</h2>
      <p class="viewer-copy">从建筑体量中检查楼板、墙体、路由器与覆盖分布。左键旋转，右键或 Shift 平移，滚轮缩放，双击复位。</p>
      <div id="viewerBand" class="viewer-band"></div>
      <h3>显示选项</h3>
      <label><input id="solo" type="checkbox">仅显示当前楼层</label>
      <label><input id="walls3" type="checkbox" checked>显示墙体</label>
      <label><input id="heat3" type="checkbox" checked>显示热力贴图</label>
      <label><input id="labels3" type="checkbox" checked>显示楼层与设备标签</label>
      <p id="viewerPose" class="viewer-pose">方位 — · 俯仰 — · 距离 —</p>
      <h3>场景统计</h3>
      <div id="viewerStats"></div>
      <h3>操作</h3>
      <div class="viewer-presets">
        <button data-view-preset="iso">轴测</button>
        <button data-view-preset="top">俯视</button>
        <button data-view-preset="front">正视</button>
      </div>
      <button id="reset">复位视角</button>
      <button class="primary" onclick="this.closest('dialog').close()">返回平面编辑</button>
    </aside>
    <div class="viewer-main">
      <button class="viewer-close" onclick="this.closest('dialog').close()" aria-label="关闭三维视图">关闭</button>
      <div class="viewer-toolbar"><button data-view-preset="iso">轴测</button><button data-view-preset="top">俯视</button><button data-view-preset="front">正视</button><button onclick="scene3d.reset()">复位</button><button onclick="scene3d.rebuild({keepView:true})">刷新</button></div>
      <div id="viewport" aria-label="三维覆盖视图"></div>
      <div id="viewerSelection" class="viewer-selection" hidden></div>
      <div class="viewer-hint">左键旋转 · 右键/Shift 平移 · 滚轮缩放 · 双指缩放/平移 · 双击复位 · 点击楼层切换</div>
      <div id="viewerPoseOverlay" class="viewer-pose-overlay">方位 — · 俯仰 — · 距离 —</div>
    </div>
  </div>
</dialog>

<dialog id="review">
  <div class="review-shell">
    <div class="review-head">
      <strong id="origin">自动识墙</strong>
      <label style="margin:0">灵敏度 <input id="sense" type="range" min="15" max="95" value="55"></label>
      <button id="again" class="secondary">重新识别</button>
      <button id="mapping" class="secondary">厚薄材质映射</button>
      <button id="accept" class="primary push">确认合并</button>
      <button onclick="this.closest('dialog').close()">取消</button>
    </div>
    <div class="review-body">
      <div class="review-canvas"><canvas id="preview"></canvas></div>
      <aside class="review-list">
        <div class="review-list-head"><strong>候选墙体</strong><span>蓝色为薄墙，橙色为厚墙 ≥ 15 cm</span></div>
        <div id="candidates"></div>
      </aside>
    </div>
  </div>
</dialog>

<dialog id="field">
  <div class="field-shell">
    <h2>现场勘测</h2>
    <p style="color:#66758a;font-size:12px">在平面图上点选位置后记录实测 RSSI，或导入原版 Ondalux 的勘测 CSV。</p>
    <div class="field-actions">
      <button id="scan">本机扫描</button><button id="manual">手工记录</button><button id="sim">模拟采样</button>
      <button id="loadCSV">导入 CSV</button><input hidden type="file" id="csvFile"><button id="writeCSV">导出实测 CSV</button>
    </div>
    <div class="row"><label style="flex:1">筛选 SSID<input id="ssid"></label><label style="flex:1">普通克里金<input type="checkbox" id="kriging"></label></div>
    <p id="summary" class="field-summary"></p>
    <div id="errors"></div>
    <button style="margin-top:12px" onclick="this.closest('dialog').close()">返回</button>
  </div>
</dialog>
<div id="printout"></div>`)

// Tabs in the inspector.
for (const tab of document.querySelectorAll('.inspector-tabs button')) {
  tab.onclick = () => {
    document.querySelectorAll('.inspector-tabs button').forEach(b => b.classList.toggle('active', b === tab))
    document.querySelectorAll('.inspector-content > section').forEach(p => p.hidden = p.dataset.panel !== tab.dataset.tab)
  }
}
function openInspector(tab = 'layer') {
  const button = document.querySelector(`.inspector-tabs button[data-tab="${tab}"]`)
  if (button && !button.classList.contains('active')) button.click()
}

function snapshot() { return [structuredClone(floors), floors.indexOf(f)] }
function restore(from, to) {
  if (!from.length) return
  to.push(snapshot())
  const [list, i] = from.pop()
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

function selectedModel() { return catalog[$('models').value] }
function modelList() {
  $('models').replaceChildren(new Option('通用 / 手动配置', ''))
  catalog.forEach((m, i) => { if (!$('vendor').value || m.vendor === $('vendor').value) $('models').add(new Option(m.model, i)) })
  $('spec').textContent = '未选择预设型号，可手动填写发射功率、增益、带宽和信道。'
}
function vendors() {
  $('vendor').replaceChildren(new Option('全部厂商', ''), ...[...new Set(catalog.map(m => m.vendor))].sort().map(s => new Option(s, s)))
  modelList()
}
$('vendor').onchange = modelList
$('models').onchange = () => {
  const m = selectedModel()
  $('spec').innerHTML = m ? `<strong>${m.vendor} · ${m.model}</strong>${[m.standard, ...(m.radios || []).map(r => `${r.band} · ${r.spatial_streams} 流 · ${r.max_width} MHz · ${r.max_tx_power_dbm} dBm`)].join('<br>')}${m.source ? `<br><small>${m.source}</small>` : ''}` : '未选择预设型号，可手动填写发射功率、增益、带宽和信道。'
}
function newAP(p) {
  const m = selectedModel(), b = band()
  const meta = m?.profile ? structuredClone(m.profile) : {
    model: m?.model || '通用', vendor: m?.vendor, height: +$('mount').value, angle: +$('angle').value, wall: $('wallAP').checked,
    radios: bands.map((name, i) => {
      const r = m?.radios.find(q => q.band === name)
      if (m && !r) return null
      return { power: Math.min(+$('power').value, r?.max_tx_power_dbm ?? 35), channel: i === b ? +$('channel').value : channels[i][0], width: Math.min(+$('width').value, +(r?.max_width || 320), [40, 160, 320][i]), gain: r?.antenna_gain_dbi ?? +$('gain').value }
    })
  }
  return [...p, +$('power').value, +$('channel').value, meta]
}
function syncDevice(a) {
  for (const option of $('width').options) option.disabled = +option.value > [40, 160, 320][band()]
  if (+$('width').value > [40, 160, 320][band()]) $('width').value = 20
  if (!f.a.includes(a)) { $('enabled').checked = true; return }
  const m = a[4], r = radio(a, band())
  $('spec').innerHTML = `<strong>${m.vendor || '通用'} · ${m.model || '手动配置'}</strong>当前安装高度 ${m.height ?? 2.6} m · 朝向 ${m.angle ?? 0}°`
  $('enabled').checked = !!r && !r.off
  $('mount').value = m.height; $('wallAP').checked = !!m.wall; $('angle').value = m.angle
  $('power').value = r?.power ?? 20; $('gain').value = r?.gain ?? 0; $('width').value = r?.width ?? 20
  updateChannels()
  if (r) {
    if (!channels[band()].includes(r.channel)) $('channel').add(new Option(r.channel, r.channel))
    $('channel').value = r.channel
  }
}
function changeRadio(key, v) {
  const m = sel[4], r = m.radios[band()] ??= { power: 20, gain: 0, width: 20, channel: channels[band()][0] }
  if (['height', 'angle', 'wall'].includes(key)) m[key] = v
  else r[key] = v
  sel[2] = r.power; sel[3] = r.channel
}
for (const id of ['enabled', 'mount', 'angle', 'wallAP', 'gain', 'width']) $(id).onchange = () => {
  if (!f.a.includes(sel)) return
  const el = $(id); record()
  changeRadio(({ enabled: 'off', mount: 'height', wallAP: 'wall' })[id] || id, id === 'enabled' ? !el.checked : id === 'wallAP' ? el.checked : el.type === 'number' ? clamp(+el.value, +el.min, +el.max) : +el.value)
  select(sel); render()
}
$('apply').onclick = () => { if (f.a.includes(sel)) { record(); sel[4] = newAP(sel.slice(0, 2))[4]; select(sel); render() } else alert('先选中设备，或选择型号后在平面图放置。') }
$('store').onclick = () => {
  if (!f.a.includes(sel)) return alert('请选中设备')
  const model = prompt('自定义名称')
  if (model) { const m = { model, vendor: '自定义', profile: { ...structuredClone(sel[4]), model } }; custom.push(m); catalog.push(m); localStorage.models = JSON.stringify(custom); vendors() }
}
$('band').onchange = () => { record(); f.band = $('band').selectedIndex; updateChannels(); select(sel); render() }
$('source').onchange = render
$('auto').onclick = () => {
  if (!f.scale) return alert('请标定')
  record()
  const b = band(), used = []
  for (const a of f.a) {
    const r = radio(a, b)
    if (!r || r.off) continue
    const choices = b ? channels[b] : [1, 6, 11]
    const costs = choices.map(channel => used.reduce((v, q) => v + overlapMHz(b, { channel, width: r.width }, radio(q, b)) / radio(q, b).width * 10 ** (signal(q, ...a) / 10), 0))
    a[3] = r.channel = choices[costs.indexOf(Math.min(...costs))]; used.push(a)
  }
  select(sel); render(); $('note').textContent = '已分配 ' + used.length + ' 台同层设备的信道，请核对当地许可。'
}
$('redo').onclick = () => restore(future, historyList)
$('three').onclick = async () => {
  if (!f.scale) return alert('请先标定')
  if (!$('view').open) $('view').showModal()
  if (window.scene3d) { window.scene3d.ensure(); await window.scene3d.rebuild({ keepView: false }); window.scene3d.reset() }
}
$('report').onclick = report
$('csv').onclick = () => csv('全楼设备', deviceTable())
$('lux').onclick = async () => {
  if (floors.some(l => !l.scale)) return alert('请先标定全部楼层')
  if (confirm('房间、自定义设备库和模拟样本仅在网页保留，传播设置采用当前层参数。建议同时保存 JSON。')) try { saveBlob(await post('pack', JSON.stringify(toLux())), '规划.lux') } catch (e) { alert(e.message) }
}
$('link').onclick = () => $('linkFile').click()
for (const id of ['file', 'linkFile', 'project', 'csvFile']) $(id).onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''
  if (file) try {
    if (id === 'project') await openProject(file)
    else if (id === 'csvFile') await importSurvey(file)
    else await importPlan(file, id === 'linkFile')
  } catch { alert('读取失败，请核对格式、页码、50 MB 限制与本机依赖。DWG 需配置 DWG2DXF。') }
}
action('layout', '按面积试排', 'auto', () => {
  if (!f.scale || !f.rooms.length) return alert('请先标定并框选房间')
  const area = +prompt('每台目标覆盖面积（平方米），保留已有设备', '100')
  if (!(area > 0)) return
  const plan = f.rooms.map(([x, y, a, b]) => {
    const n = Math.max(1, Math.ceil((a - x) * (b - y) * f.scale ** 2 / area))
    return { x, y, a, b, n, cols: clamp(Math.round(Math.sqrt(n * (a - x) / (b - y))), 1, n) }
  })
  if (plan.reduce((sum, r) => sum + r.n, 0) > 100) return alert('单次超过 100 台，请调整面积。')
  record()
  for (const { x, y, a, b, n, cols } of plan) for (let i = 0; i < n; i++) {
    f.a.push(newAP([x + (a - x) * (i % cols + .5) / cols, y + (b - y) * (Math.floor(i / cols) + .5) / Math.ceil(n / cols)]))
  }
  tool(0); render(); $('note').textContent = '已按面积试排，请分配信道并核对安装条件。'
})
function snap(p) {
  if (mode === 2) for (const w of f.w) for (const a of [w.slice(0, 2), w.slice(2, 4)]) if (distance(a, p) < 8 * W / canvas.clientWidth) return a
  return p
}
$('ends').onclick = () => {
  if (!f.w.includes(sel)) return
  const v = prompt('起止像素 x1,y1,x2,y2 和 2.4/5/6 GHz 损耗 dB', [...sel.slice(0, 4), ...(sel[6] || materials[sel[4]].slice(1, 4))].join(','))?.split(',').map(Number)
  if (v?.length === 7 && v.every(Number.isFinite)) { record(); sel.splice(0, 4, ...v.slice(0, 4)); sel[6] = v.slice(4); select(sel); render() }
}
function overlay(ctx,u) {
  for (const r of f.samples) { ctx.fillStyle = r.sim ? '#f49028' : '#005b82'; ctx.beginPath(); ctx.arc(r.x, r.y, 4 * u, 0, 7); ctx.fill() }
}
fetch('/models').then(r => r.json()).then(d => { catalog = d.models.concat(custom); vendors() }).catch(() => { $('spec').textContent = '设备库不可用，使用手动参数' })
