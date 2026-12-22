// Credibility layer: how far a number can be trusted, and where it came from.
;(() => {
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n }
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

  // Status bar: live values under the cursor plus the provenance of the map.
  const bar = el('div', 'statusbar', ['x', 'y', 'rssi', 'snr', 'ap'].map(k => `<span data-k="${k}"></span>`).join('') +
    '<i></i><span data-k="grid"></span><span data-k="ms"></span><span data-k="model"></span><button type="button" data-k="cal"></button>')
  $('stage').after(bar)
  const set = (k, t) => { bar.querySelector(`[data-k="${k}"]`).textContent = t }
  function cursor(p) {
    const fn = p && f.scale && evaluator(f, band(), $('source').selectedIndex)
    const origin = f.w.length ? [Math.min(...f.w.flatMap(w => [w[0], w[2]])), Math.min(...f.w.flatMap(w => [w[1], w[3]]))] : [0, 0]
    set('x', 'x ' + (p && f.scale ? ((p[0] - origin[0]) * f.scale).toFixed(2) + ' m' : '—'))
    set('y', 'y ' + (p && f.scale ? ((p[1] - origin[1]) * f.scale).toFixed(2) + ' m' : '—'))
    if (!fn) { set('rssi', 'RSSI —'); set('snr', 'SNR —'); set('ap', '服务设备 —'); return }
    const m = fn(...p), ap = strongestAp(f, band(), ...p)
    set('rssi', 'RSSI ' + m[0].toFixed(1) + ' dBm')
    set('snr', 'SNR ' + m[4].toFixed(1) + ' dB')
    set('ap', ap ? `${ap.label} · CH ${ap.channel} / ${ap.width} MHz` : '服务设备 —')
  }
  readout = cursor // app.js calls readout() on pointer move
  canvas.addEventListener('pointerleave', () => cursor())

  // Coverage interval under the headline figure.
  const interval = el('div', 'coverage-interval')
  document.querySelector('.live-summary').after(interval)

  function refresh() {
    if (!f) return
    const c = lastCompute, u = uncertainty(f, band())
    set('grid', c && f.scale ? `网格 ${c.cols}×${c.rows} · ${(W / c.cols * f.scale).toFixed(2)} m` : '网格 —')
    set('ms', c ? `计算 ${Math.round(c.ms)} ms` : '')
    set('model', `对数距离 + 墙体衰减 · n=${f.exp ?? 2.2}`)
    set('cal', u.calibrated ? `已用实测校核 ${u.n} 点` : '未经实测校准')
    bar.querySelector('button').classList.toggle('ok', u.calibrated)
    cursor()
    interval.hidden = !c?.interval
    if (c?.interval) interval.innerHTML = `<b>可能区间 ${pct(c.interval[0])} – ${pct(c.interval[1])}</b><span>按信号误差 ±${u.margin.toFixed(0)} dB 估算（${esc(u.basis)}）</span>`
  }
  const base = render
  render = () => { base(); refresh() }

  // "计算依据" dialog, also reused by the PDF report.
  window.basisHtml = function (l, b) {
    const u = uncertainty(l, b), target = l.target ?? -67
    const table = (head, rows) => `<table class="report-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    const used = new Map()
    for (const w of l.w) {
      const q = used.get(w[4]) || { n: 0, len: 0, thick: 0 }
      q.n++; q.thick += w[5] || 0; q.len += Math.hypot(w[2] - w[0], w[3] - w[1]) * (l.scale || 0); used.set(w[4], q)
    }
    const walls = [...used].map(([m, q]) => [esc(materials[m][0]), q.n, q.len.toFixed(1) + ' m', (q.thick / q.n).toFixed(0) + ' cm',
      (materials[m][b + 1] * (materials[m][4] ? clamp(q.thick / q.n / materials[m][4], .1, 5) : 1)).toFixed(1) + ' dB' + (materials[m][4] ? `（标称 ${materials[m][b + 1]} dB / ${materials[m][4]} cm）` : '')])
    const samples = (l.samples || []).filter(r => !r.sim).length
    const check = (ok, name, state) => [ok ? '<em class="ok">✓ 已具备</em>' : '<em class="todo">! 待完善</em>', name, state]
    return `<h3>预测模型</h3>
      <p class="formula">RSSI = P<sub>发</sub> + G<sub>发</sub> + G<sub>收</sub> − [ 20·log₁₀f<sub>MHz</sub> − 27.55 + 10·n·log₁₀d<sub>m</sub> + ΣL<sub>墙</sub> + ΣL<sub>楼板</sub> ]</p>
      <p>逐点计算：对每台路由器按直线路径累加穿越墙体的衰减，取最强信号。壁挂设备另计入方向图。热力图为模拟绕射做了约 0.7 m 的平滑，覆盖率与光标读数使用未平滑的原始值。</p>
      ${table(['参数', '取值'], [
        ['路径损耗指数 n', l.exp ?? 2.2], ['接收高度 / 层高', `${l.receiver ?? 1.2} m / ${l.height ?? 3} m`],
        ['噪声系数', `${l.noise ?? 7} dB`], ['达标条件', `RSSI ≥ ${target} dBm 且 SNR ≥ ${l.snr ?? 25} dB`],
        ['同频侦听门限 (CCA)', `${l.cca ?? -82} dBm`], ['楼板衰减', `${l.slab ?? 15} dB`]])}
      <h3>本层墙体衰减（${bands[b]}）</h3>
      ${walls.length ? table(['材料', '段数', '总长', '平均厚度', '单次穿透损耗（按厚度折算）'], walls) : '<p>本层没有墙体。</p>'}
      <p class="hint">损耗值沿用开源项目 Ondalux Heatmap 的参数表，属于典型值，未针对本建筑测定。</p>
      <h3>输入完整性</h3>
      ${table(['状态', '项目', '当前情况'], [
        check(!!l.scale, '图纸比例', l.scale ? `1 m = ${(1 / l.scale).toFixed(1)} px` : '未标定'),
        check(l.w.length > 0, '墙体与材料', `${l.w.length} 段，材料需对照现场确认`),
        check(l.a.length > 0, '路由器点位', `${l.a.length} 台，功率与信道需与实机一致`),
        check(l.rooms.length > 0, '统计房间', `${l.rooms.length} 间`),
        check(u.calibrated, '现场实测', u.calibrated ? `${u.n} 点，RMSE ${u.rmse.toFixed(1)} dB，平均偏差 ${u.bias.toFixed(1)} dB` : `${samples} 个样本，可比对 ${u.n} 点（至少 10 点）`)])}
      <h3>结果的适用范围</h3>
      <ul>
        <li>当前误差范围 ±${u.margin.toFixed(0)} dB（${esc(u.basis)}）。${u.calibrated ? '' : '这是经验假设，不是本项目实测得到的统计量。'}</li>
        <li>未建模：家具、人员、金属吊顶、反射多径、邻近单位的 WiFi、终端天线差异。</li>
        <li>结果用于选点位、比方案；不能代替安装后的现场验收。</li>
      </ul>`
  }
  const dialog = el('dialog', 'basis', '<header><h2>计算依据与可信度</h2><button type="button">关闭</button></header><div></div>')
  document.body.append(dialog)
  dialog.querySelector('button').onclick = () => dialog.close()
  const open = () => { dialog.lastElementChild.innerHTML = basisHtml(f, band()); dialog.showModal() }
  bar.querySelector('button').onclick = open
  const link = el('button', 'basis-link', '计算依据')
  link.type = 'button'
  link.onclick = open
  interval.after(link)
  refresh()
})()
