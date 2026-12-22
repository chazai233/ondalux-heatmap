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
  const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  cover.innerHTML = `<span class="eyebrow">WIFI COVERAGE &amp; DESIGN REPORT</span><h1>${esc(title)}</h1><p>${esc(subtitle)}</p><div class="report-cover-grid">${stats.map(s => `<div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div>`).join('')}</div>`
  return cover
}

function reportHtmlTable(headers, rows, className = '') {
  const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  return `<table class="report-table ${className}"><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
    rows.length ? rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('') :
      `<tr><td colspan="${headers.length}" class="report-empty">暂无数据</td></tr>`}</tbody></table>`
}

async function report() {
  const out = $('printout'), source = $('source').selectedIndex, k = $('layer').selectedIndex
  out.replaceChildren()
  if (typeof renderAnalysis === 'function') renderAnalysis()
  const analysis = typeof analysisData !== 'undefined' ? analysisData : null
  const allAp = floors.reduce((s, l) => s + l.a.length, 0)
  const allRoom = floors.reduce((s, l) => s + l.rooms.length, 0)
  const floorNames = floors.map(l => l.name).join(' / ')
  const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  const fmtPct = value => Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : '—'
  const num = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : '—'
  const grade = analysis?.difference ? '差值视图' : (analysis?.grade || '无数据')
  const scoreText = analysis?.applicable ? `${analysis.score} 分` : '—'
  out.append(reportTitle(
    ($('title').textContent || '无线覆盖方案') + ' · 无线覆盖报告',
    `${floorNames} · ${$('source').value} · ${bands[band()]} · ${$('layer').value} · 生成时间 ${new Date().toLocaleString('zh-CN')}。预测结果用于方案比较，安装完成后应使用现场实测校准。`,
    [
      [grade, '方案结论'], [scoreText, '综合评分'],
      [analysis && !analysis.difference ? fmtPct(analysis.current?.all?.coverage) : '—', '面积覆盖率'],
      [analysis && !analysis.difference ? fmtPct(analysis.roomPass?.rate) : '—', '房间达标率'],
      [allAp + ' 台', '无线路由器'], [floors.length + ' 层 / ' + allRoom + ' 间', '楼层 / 统计房间']
    ]
  ))

  // 1. 方案摘要：直接使用分析中心的统一结果，避免报告与界面口径不一致。
  const summarySection = make('section')
  summarySection.className = 'report-section'
  const cur = analysis?.current
  const verdict = !analysis ? '尚未生成分析结果。' : analysis.difference
    ? `当前为实测减预测差值视图，共 ${cur?.all?.total || 0} 个采样点${analysis.survey ? `，RMSE ${num(analysis.survey.rmse)} dB，平均偏差 ${num(analysis.survey.bias)} dB` : '，暂无匹配的现场样本'}。`
    : `方案结论：${analysis.grade}，综合评分 ${analysis.score ?? '—'}/100。面积覆盖率 ${fmtPct(cur?.all?.coverage)}，房间达标率 ${fmtPct(analysis.roomPass?.rate)}（${analysis.roomPass?.passed || 0} / ${analysis.roomPass?.total || 0} 间达到 90% 目标），平均 RSSI ${num(cur?.all?.avg)} dBm，P5 边缘信号 ${num(cur?.all?.p5)} dBm。`
  const metricRows = analysis && !analysis.difference ? [
    ['面积覆盖率', fmtPct(cur?.all?.coverage), '统计范围内满足 RSSI 与 SNR 要求的采样点占比'],
    ['房间达标率', fmtPct(analysis.roomPass?.rate), '覆盖率 ≥ 90% 的房间占已框选房间的比例'],
    ['平均 RSSI', num(cur?.all?.avg) + ' dBm', '统计范围内采样点均值'],
    ['P5 边缘信号', num(cur?.all?.p5) + ' dBm', '最弱 5% 采样点的信号水平'],
    ['平均 SNR', num(cur?.all?.snr) + ' dB', `要求 ≥ ${f.snr ?? 25} dB`],
    ['平均 SINR', num(cur?.all?.sinr) + ' dB', '计入同频干扰后的信干噪比'],
    ['干扰区域占比', fmtPct(cur?.all?.interferenceRatio), '可见达到 CCA 阈值的同频设备（含跨层）'],
    ['信道优化', (analysis.recommended?.length || 0) + ' 台', analysis.recommended?.length ? '存在更优信道可选' : '当前信道分配较优'],
    ['同层 / 跨层冲突', `${analysis.localConflictCount || 0} / ${analysis.remoteConflictCount || 0} 组`, '达到 CCA 阈值的信道重叠'],
    ['理论容量估算', num(analysis.totalCapacity, 0) + ' Mbps', 'PHY 标称速率 × 空间流 × 0.55，按共享设备分摊']
  ] : []
  const bandTable = analysis && !analysis.difference
    ? `<h3>三频段对比</h3>${reportHtmlTable(['频段', '面积覆盖率', '房间达标率', '平均 RSSI', 'P5', '本层设备', '全楼设备'],
      (analysis.bandRows || []).map(row => [
        esc(row.name), row.hasData ? fmtPct(row.coverage) : '—', row.hasData ? fmtPct(row.roomPass?.rate) : '—',
        num(row.avg) + ' dBm', num(row.p5) + ' dBm', row.apCount + ' 台', row.totalApCount + ' 台'
      ]))}`
    : ''
  const calibrated = floors.every(l => uncertainty(l, band()).calibrated)
  summarySection.innerHTML = `<h2>1. 方案摘要</h2>
    <p>${esc(verdict)}</p>
    <p><strong>可信度：${calibrated ? '已用现场实测校核。' : '未经现场实测校准，数值为模型预测，误差范围见第 5 节。'}</strong></p>
    <p>本报告汇总各楼层的覆盖预测、房间覆盖质量、设备清单、信道规划与风险点。计算采用 Ondalux 兼容的室内路径损耗模型，考虑距离、墙体材料与厚度、楼板衰减、频率、发射功率、天线增益、噪声系数及同频重叠。面积覆盖率与房间达标率分开统计，前者看采样面积，后者看每个房间是否达到 90% 覆盖。</p>
    ${metricRows.length ? `<h3>关键指标</h3>${reportHtmlTable(['指标', '数值', '说明'], metricRows)}` : ''}
    ${bandTable}
    <div class="report-callout">这是规划预测，不是现场验收结果。墙体内部构造、家具、金属吊顶、周边 Wi-Fi 与终端差异都会影响实际信号。理论容量仅用于比较射频配置，不代表终端吞吐承诺。</div>`
  out.append(summarySection)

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
      const sample = analysisSampleFloor(l, b, source)
      const page = make('section')
      page.className = 'report-map-page'
      const head = make('div')
      head.innerHTML = `<div class="eyebrow">FLOOR ${floors.indexOf(l) + 1} · ${bands[b]}</div><h3>${esc(l.name)} · ${bands[b]} · ${source === 2 ? '实测减预测' : '面积覆盖率'} ${source === 2 ? num(sample?.all.avg) + ' dB' : fmtPct(sample?.all.coverage)}</h3>`
      page.append(head, c)
      const note = make('p')
      note.textContent = `色标 ${rangeFor(k, source).join(' ')} · 要求 ≥ ${l.target ?? -67} dBm，SNR ≥ ${l.snr ?? 25} dB。${summary(errors(l, b))}`
      page.append(note)
      if (l.rooms.length) {
        const rows = [['房间', source === 2 ? '平均差值 dB' : '覆盖率', source === 2 ? '最小差值 dB' : '最低信号 dBm']]
        l.rooms.forEach((r, i) => {
          const room = sample?.rooms[i]
          rows.push([r[4], source === 2 ? num(room?.avg) : fmtPct(room?.coverage), Number.isFinite(room?.min) ? num(room.min) : '需复核'])
        })
        page.append(table(rows))
      }
      out.append(page)
    }
  }

  // 3. 设备清单 + 信道规划。
  const deviceSection = make('section')
  deviceSection.className = 'report-section'
  deviceSection.append(Object.assign(make('h2'), { textContent: '3. 设备与点位清单' }), table(deviceTable()))
  if (analysis?.channelPlan?.active?.length) {
    const channelHtml = reportHtmlTable(
      ['设备', '型号', '房间', '当前信道', '建议信道', '带宽', '服务面积', '同层 / 跨层冲突', '理论容量'],
      analysis.channelPlan.active.map(item => [
        item.label, esc(item.meta.model), esc(item.room), 'CH ' + item.channel,
        item.recommended?.changed ? `CH ${item.recommended.channel}` : '保持',
        item.width + ' MHz', num(item.servedArea, 0) + ' ㎡',
        `${item.conflictWith.filter(c => !c.remote).length} / ${item.remoteConflicts}`,
        num(item.capacity.practical, 0) + ' Mbps'
      ]))
    const advice = analysis.recommended?.length
      ? `<div class="report-good"><strong>信道调整建议：</strong>${esc(analysis.recommended.map(item => `${item.label} CH ${item.channel} → CH ${item.recommended.channel}`).join('、'))}。修改后请重新运行分析确认干扰区域占比下降。</div>`
      : `<div class="report-good">当前信道分配未发现需要调整的项。</div>`
    deviceSection.insertAdjacentHTML('beforeend', `<h3>信道规划与理论容量</h3>${channelHtml}${advice}`)
  }
  out.append(deviceSection)

  // 4. 风险与整改建议。
  const risk = make('section')
  risk.className = 'report-section'
  const issueRows = (analysis?.issues || []).map(issue => [
    `<span class="report-tag ${issue.severity}">${{ high: '高', medium: '中', low: '低', good: '通过' }[issue.severity] || '·'}</span>`,
    esc(issue.title), esc(issue.detail), esc(issue.action)
  ])
  const blindRows = (analysis?.blindSpots || []).slice(0, 5).map((p, i) => [
    String(i + 1), esc(p.room), `${num(p.xm)} / ${num(p.ym)}`, num(p.rssi) + ' dBm', esc(p.ap)
  ])
  risk.innerHTML = `<h2>4. 风险诊断与整改建议</h2>
    ${issueRows.length ? reportHtmlTable(['等级', '问题', '说明', '建议'], issueRows) : '<p>未发现需要处理的风险项。</p>'}
    ${blindRows.length ? `<h3>弱覆盖盲点（前 ${blindRows.length} 处）</h3>${reportHtmlTable(['#', '房间', '位置 X / Y (m)', '预测 RSSI', '服务设备'], blindRows)}` : ''}
    <h3>安装与复测</h3>
    <ul>
      <li>优先复核覆盖率低于 90% 的房间、外墙边角、楼梯间与金属隔断附近。</li>
      <li>路由器不要放在金属柜、弱电箱内或紧贴混凝土柱的位置，保持通风散热。</li>
      <li>同频路由器之间保持适当距离；修改信道后重新运行分析，确认跨层与同层重叠下降。</li>
      <li>安装完成后在典型工位用手机或勘测模式记录实际 RSSI，与预测结果对照后再验收。</li>
      <li>所有网线两端使用同一编号标签，便于后续更换设备。</li>
    </ul>`
  out.append(risk)
  floors.forEach(l => {
    const section = make('section')
    section.className = 'report-section'
    section.innerHTML = `<h2>5. 计算依据与可信度 · ${esc(l.name)}</h2>${basisHtml(l, band())}`
    out.append(section)
  })
  window.print()
}

// Preserve the API used by the survey panel and older projects.
function field() {}
