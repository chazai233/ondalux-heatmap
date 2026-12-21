const make = tag => document.createElement(tag)

function sceneSummary(l, b, source) {
  const fn = evaluator(l, b, source)
  if (!fn) return null
  const values = [], rooms = []
  const step = Math.max(l.width / 100, l.heightPx / 70, .4 / Math.max(.001, l.scale))
  for (let y = step / 2; y < l.heightPx; y += step) {
    for (let x = step / 2; x < l.width; x += step) {
      const m = fn(x, y)
      values.push(m[0])
      const room = l.rooms.find(r => inside(r, x, y))
      if (room) {
        let row = rooms.find(q => q.room === room)
        if (!row) { row = { room, ok: 0, total: 0, min: Infinity }; rooms.push(row) }
        row.total++; row.ok += m[1]; row.min = Math.min(row.min, m[0])
      }
    }
  }
  return { values, rooms, ok: values.length ? values.reduce((s, v) => s + v, 0) : 0 }
}

function errors(l, b) {
  const fn = evaluator(l, b, 0), rows = [], strongest = new Map()
  if (fn) for (const r of l.samples || []) {
    if (r.sim || r.band !== b || l.ssid && r.ssid !== l.ssid) continue
    const key = [r.x, r.y, r.time].join(',')
    if (!strongest.has(key) || strongest.get(key).rssi < r.rssi) strongest.set(key, r)
  }
  for (const r of strongest.values()) {
    const pred = fn(r.x, r.y)[0]
    rows.push([r.ssid, r.rssi, pred.toFixed(1), r.rssi - pred])
  }
  return rows
}

function summary(rows) {
  return rows.length ? '样本 ' + rows.length + ' · 平均误差 ' + (rows.reduce((a, r) => a + r[3], 0) / rows.length).toFixed(2) + ' dB · RMSE ' + Math.sqrt(rows.reduce((a, r) => a + r[3] ** 2, 0) / rows.length).toFixed(2) + ' dB' : '无匹配的实测与预测'
}

function table(rows) {
  const t = make('table')
  t.className = 'report-table'
  for (const row of rows) {
    const tr = t.insertRow()
    for (const cell of row) tr.insertCell().textContent = cell ?? ''
  }
  return t
}

function reportTitle(title, subtitle, stats) {
  const cover = make('section')
  cover.className = 'report-cover'
  cover.innerHTML = `<span class="eyebrow">WIFI COVERAGE & DESIGN REPORT</span><h1>${title}</h1><p>${subtitle}</p><div class="report-cover-grid">${stats.map(s => `<div><b>${s[0]}</b><span>${s[1]}</span></div>`).join('')}</div>`
  return cover
}

async function report() {
  const out = $('printout'), source = $('source').selectedIndex, k = $('layer').selectedIndex
  out.replaceChildren()
  const allAp = floors.reduce((s, l) => s + l.a.length, 0)
  const allRoom = floors.reduce((s, l) => s + l.rooms.length, 0)
  const floorNames = floors.map(l => l.name).join(' / ')
  out.append(reportTitle(
    ($('title').textContent || '无线覆盖方案') + ' · 无线覆盖报告',
    `${floorNames} · ${$('source').value} / ${$('layer').value} · 预测结果用于方案比较，安装完成后应使用现场实测校准。`,
    [[floors.length + ' 层', '覆盖楼层'], [allAp + ' 台', '无线路由器'], [allRoom + ' 间', '统计房间']]
  ))
  out.append(Object.assign(make('div'), { className: 'report-section', innerHTML: '<h2>1. 方案摘要</h2><p>本报告汇总各楼层的覆盖预测、房间达标率、设备清单与风险点。计算采用 Ondalux 兼容的室内路径损耗模型，考虑距离、墙体材料与厚度、楼板衰减、频率、发射功率、天线增益、噪声系数及同频重叠。</p><div class="report-callout">这是规划预测，不是现场验收结果。墙体内部构造、家具、金属吊顶、周边 Wi-Fi 与终端差异都会影响实际信号。</div>' }))
  const allRows = []
  for (const l of floors) {
    for (let b = 0; b < 3; b++) {
      const fn = evaluator(l, b, source)
      if (!fn) continue
      const c = make('canvas')
      c.width = l.width || 1200; c.height = l.heightPx || 720
      const g = c.getContext('2d')
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
      if (l.img) {
        const pic = new Image(); pic.src = l.img
        try { await pic.decode(); g.drawImage(pic, 0, 0, c.width, c.height) } catch {}
      }
      const h = make('canvas')
      const result = surface(l, b, source, k, c.width, c.height, h)
      if (!result) continue
      if (k !== 3) {
        g.globalAlpha = (100 - (+$('opacity').value || 35)) / 100
        g.globalCompositeOperation = 'multiply'; g.drawImage(h, 0, 0, c.width, c.height)
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'
      }
      g.lineWidth = c.width / 520; g.strokeStyle = '#263b4e'
      for (const w of l.w) { g.beginPath(); g.moveTo(...w.slice(0, 2)); g.lineTo(...w.slice(2, 4)); g.stroke() }
      g.font = 'bold ' + c.width / 58 + 'px "Microsoft YaHei", sans-serif'
      l.a.forEach((a, i) => { g.fillStyle = '#10243e'; g.fillText('R' + (i + 1), a[0], a[1]) })
      const page = make('section')
      page.className = 'report-map-page'
      const head = make('div')
      head.innerHTML = `<div class="eyebrow">FLOOR ${floors.indexOf(l) + 1} · ${bands[b]}</div><h3>${l.name} · ${bands[b]} · ${source === 2 ? '实测减预测' : '达标率'} ${pct(result.all)}</h3>`
      page.append(head, c)
      const note = make('p')
      note.textContent = `色标 ${rangeFor(k, source).join(' ')} · 要求 ≥ ${l.target ?? -67} dBm，SNR ≥ ${l.snr ?? 25} dB。${summary(errors(l, b))}`
      page.append(note)
      if (l.rooms.length) {
        const rows = [['房间', '达标率', '最弱预测 dBm']]
        l.rooms.forEach((r, i) => rows.push([r[4], pct(result.rooms[i]), result.rooms[i][1] ? '—' : '需复核']))
        page.append(table(rows))
      }
      out.append(page)
    }
  }
  const deviceRows = deviceTable()
  const deviceSection = make('section')
  deviceSection.className = 'report-section'
  deviceSection.append(Object.assign(make('h2'), { textContent: '3. 设备与点位清单' }), table(deviceRows))
  out.append(deviceSection)
  const risk = make('section')
  risk.className = 'report-section'
  risk.innerHTML = `<h2>4. 安装与复测建议</h2><ul><li>优先复核达标率低于 90% 的房间与外墙边角。</li><li>路由器不要放在金属柜、弱电箱内或紧贴混凝土柱的位置，保持通风。</li><li>同频路由器之间保持适当距离，现场可用手机测速或勘测模式记录实际 RSSI。</li><li>所有网线两端使用同一编号标签，便于后续更换设备。</li></ul>`
  out.append(risk)
  window.print()
}

// Preserve the API used by the survey panel and older projects.
function field() {}
