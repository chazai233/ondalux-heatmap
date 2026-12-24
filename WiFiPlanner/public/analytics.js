// Project analysis shared by the 2D workspace, inspector and report.
// All values are planning estimates derived from the same propagation model
// used by the heatmap. Capacity figures are illustrative, not throughput SLAs.
var analysisData = null
var analysisTimer = null
var analysisResizeTimer = null
var analysisRoomSort = { key: 'coverage', dir: 1 }
var analysisTab = 'overview'

const analysisNumber = (v, digits = 1, suffix = '') =>
  Number.isFinite(v) ? v.toFixed(digits) + suffix : '—'

const analysisPercent = v => Number.isFinite(v) ? (v * 100).toFixed(1) + '%' : '—'

const analysisMetric = (v, digits = 1, unit = '') =>
  Number.isFinite(v) ? v.toFixed(digits) + (unit ? ' ' + unit : '') : '—'

const analysisEscape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]))

function analysisTable(headers, rows, empty, colspan = headers.length) {
  const head = '<thead><tr>' + headers.map(h => `<th>${analysisEscape(h)}</th>`).join('') + '</tr></thead>'
  const body = rows.length
    ? '<tbody>' + rows.join('') + '</tbody>'
    : `<tbody><tr><td colspan="${colspan}" class="empty-cell">${analysisEscape(empty)}</td></tr></tbody>`
  return head + body
}

function analysisRoomOfPoint(l, x, y) {
  return l.rooms.find(r => inside(r, x, y))
}

function analysisFloorArea(l, room) {
  if(l.footprint?.length)return polygonArea(room?clipToRoom(l.footprint,room):l.footprint)*l.scale**2
  const w = room ? Math.abs(room[2] - room[0]) : l.width || 0
  const h = room ? Math.abs(room[3] - room[1]) : l.heightPx || 0
  return w * h * (l.scale || 0) ** 2
}

function analysisRoomPass(rooms) {
  const valid = (rooms || []).filter(r => r.coverage !== null && r.coverage !== undefined)
  const passed = valid.filter(r => r.coverage >= .9).length
  return { total: valid.length, passed, rate: valid.length ? passed / valid.length : null }
}

function analysisPercentile(values, p) {
  if (!values.length) return NaN
  const sorted = values.slice().sort((a, b) => a - b)
  const pos = (sorted.length - 1) * p
  const lo = Math.floor(pos), hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function analysisModelMeta(a, b) {
  const name = a[4]?.model || ''
  const match = catalog.find(m => m.model === name) ||
    catalog.find(m => m.profile?.model === name)
  const radioSpec = match?.radios?.find(r => r.band === bands[b]) ||
    match?.profile?.radios?.[b]
  const standard = match?.standard || '通用'
  const streams = radioSpec?.spatial_streams || 2
  return { model: name || '通用', standard, streams }
}

// Nominal per-stream PHY rates (Mbps) at each channel width. Values are
// rounded planning figures for comparison, not vendor-specific guarantees.
function analysisPhyRate(standard, width) {
  const table = {
    'Wi-Fi 4': { 20: 72, 40: 150, 80: 0, 160: 0, 320: 0 },
    'Wi-Fi 5': { 20: 87, 40: 200, 80: 433, 160: 867, 320: 0 },
    'Wi-Fi 6': { 20: 143, 40: 287, 80: 600, 160: 1201, 320: 0 },
    'Wi-Fi 6E': { 20: 143, 40: 287, 80: 600, 160: 1201, 320: 0 },
    'Wi-Fi 7': { 20: 144, 40: 344, 80: 688, 160: 1441, 320: 2882 },
    '通用': { 20: 87, 40: 200, 80: 433, 160: 867, 320: 0 }
  }
  const row = table[standard] || table['通用']
  return row[width] ?? row[80] ?? 433
}

function analysisApCapacity(a, b, width, channelsSharing = 1) {
  const meta = analysisModelMeta(a, b)
  const phy = analysisPhyRate(meta.standard, width) * meta.streams
  // 0.55 is a conservative MAC/TCP efficiency allowance. Dividing by the
  // number of APs sharing the channel avoids presenting airtime as additive.
  const practical = phy * 0.55 / Math.max(1, channelsSharing)
  return { ...meta, width, phy, practical }
}

function analysisSampleFloor(l, b, source, devices = l.a) {
  if (!l.scale) return null
  const mesh = radioGrid(l, b, source, devices)
  const difference = source === 2
  if (!mesh) {
    return {
      floor: l, hasData: false, source, difference, points: [], rooms: l.rooms.map(r => ({
        name: r[4], area: analysisFloorArea(l, r), coverage: null, avg: null,
        min: null, snr: null, serving: [], total: 0
      })),
      all: { ok: 0, total: 0, avg: null, min: null, max: null, p5: null, p10: null,
        median: null, snr: null, sinr: null, coverage: null, interference: 0,
        interferenceRatio: null, serving: new Map(), channels: new Map(),
        snrBad: 0, snrBadRatio: null, difference }
    }
  }
  const { samples, cols, rows, dx, dy, mask, tx, serving } = mesh
  const step = Math.max(dx, dy)
  const useRooms = l.rooms.length > 0
  const rooms = l.rooms.map(r => ({
    name: r[4], area: analysisFloorArea(l, r), ok: 0, total: 0, sum: 0,
    min: Infinity, snrSum: 0, snrMin: Infinity, serving: new Map()
  }))
  const all = {
    ok: 0, total: 0, sum: 0, min: Infinity, max: -Infinity, snrSum: 0,
    snrCount: 0, sinrSum: 0, sinrCount: 0, interference: 0, snrBad: 0,
    serving: new Map(), channels: new Map()
  }
  const points = []
  const floorIndex = floors.indexOf(l)
  const cellArea = dx * dy * l.scale ** 2
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const n = j * cols + i
      if (mask && !mask[n]) continue
      const x = (i + .5) * dx, y = (j + .5) * dy
      const ri = l.rooms.findIndex(r => inside(r, x, y))
      if (useRooms && ri < 0) continue
      const m = samples.map(layer => layer[n])
      const t = tx[serving[n]], best = t?.r
      const remote = t && t.floorIndex !== floorIndex
      let ap = difference ? '实测减预测' : source === 1 ? '实测插值' : source === 3 ? '模拟插值' : '—'
      if (best && !difference && source !== 1) {
        ap = 'R' + (t.apIndex + 1) +
          (remote ? ' · ' + (t.floor.name || (t.floorIndex + 1) + ' 层') : '') +
          (source === 3 ? '（参考）' : '')
      }
      const channel = best && !difference && source !== 1 ? best.channel : null
      const point = {
        x, y, rssi: m[0], ok: difference ? null : m[1],
        interference: difference ? null : m[2],
        snr: difference ? null : m4(m), sinr: difference ? null : m[5],
        ap, channel, ri, remote
      }
      points.push(point)
      all.total++
      if (!difference) all.ok += m[1]
      all.sum += m[0]
      all.min = Math.min(all.min, m[0])
      all.max = Math.max(all.max, m[0])
      if (!difference) {
        all.snrSum += point.snr
        all.snrCount++
        all.sinrSum += point.sinr
        all.sinrCount++
        all.interference += m[2] > 0 ? 1 : 0
        all.snrBad += point.snr < (l.snr ?? 25) ? 1 : 0
      }
      if (best && (source === 0 || source === 3)) {
        all.serving.set(ap, (all.serving.get(ap) || 0) + cellArea)
        all.channels.set(channel, (all.channels.get(channel) || 0) + cellArea)
      }
      // A point contributes once to the union, and to each containing room.
      for (let index = ri; index >= 0 && index < rooms.length; index++) {
        if (index !== ri && !inside(l.rooms[index], x, y)) continue
        const room = rooms[index]
        room.total++
        if (!difference) room.ok += m[1]
        room.sum += m[0]
        room.min = Math.min(room.min, m[0])
        if (!difference) {
          room.snrSum += point.snr
          room.snrMin = Math.min(room.snrMin, point.snr)
        }
        if (best && (source === 0 || source === 3)) {
          room.serving.set(ap, (room.serving.get(ap) || 0) + cellArea)
        }
      }
    }
  }
  const rssiValues = points.map(p => p.rssi)
  const summary = {
    ...all,
    min: all.total ? all.min : null, max: all.total ? all.max : null,
    avg: all.total ? all.sum / all.total : null,
    p5: analysisPercentile(rssiValues, .05),
    p10: analysisPercentile(rssiValues, .10),
    median: analysisPercentile(rssiValues, .50),
    snr: all.snrCount ? all.snrSum / all.snrCount : null,
    sinr: all.sinrCount ? all.sinrSum / all.sinrCount : null,
    coverage: !difference && all.total ? all.ok / all.total : null,
    interferenceRatio: !difference && all.total ? all.interference / all.total : null,
    snrBadRatio: !difference && all.total ? all.snrBad / all.total : null,
    difference
  }
  const roomSummaries = rooms.map(room => ({
    ...room,
    coverage: !difference && room.total ? room.ok / room.total : null,
    avg: room.total ? room.sum / room.total : null,
    snr: !difference && room.total ? room.snrSum / room.total : null,
    min: room.total ? room.min : null,
    snrMin: !difference && room.total ? room.snrMin : null,
    serving: [...room.serving.entries()].sort((a, b) => b[1] - a[1])
  }))
  return { floor: l, hasData: all.total > 0, source, difference, points, rooms: roomSummaries, all: summary, step, cellArea, cols, rows, dx, dy }
}

function m4(m) { return m[4] }

// Primary channels that fit the requested width. 5 GHz / 6 GHz channel
// numbers step by 5 MHz, so an aligned block starts every width/5 channels.
function analysisChannelChoices(b, width) {
  if (b === 0) return width > 20 ? [1, 5, 9, 13] : [1, 6, 11]
  const all = channels[b] || []
  const step = Math.max(4, Math.round(width/5))
  return all.filter(c=>{
    const base=b===2?1:c>=149?149:36
    if((c-base)%step) return false
    for(let n=0;n<step;n+=4)if(!all.includes(c+n))return false
    return true
  })
}

function analysisChannelCost(l, b, item, channel, others, remote, selfIndex = -1) {
  const probe = { ...item.radio, channel }
  let cost = 0
  for (let i = 0; i < others.length; i++) {
    if (i === selfIndex) continue
    const other = others[i]
    const overlap = overlapMHz(b, probe, other.radio)
    if (!overlap) continue
    const atItem = analysisSignalAt(l, b, other.ap, item.ap[0], item.ap[1])
    cost += (overlap / Math.max(1, other.width)) * 10 ** (clamp(atItem, -100, -20) / 10)
  }
  for (const other of remote) {
    const overlap = overlapMHz(b, probe, other.radio)
    if (!overlap) continue
    const atItem = strength(l, other.tx, b, item.ap[0], item.ap[1])
    cost += (overlap / Math.max(1, other.radio.width)) * 10 ** (clamp(atItem, -100, -20) / 10)
  }
  return cost
}

// Greedy recommendation: pick the primary channel with the lowest weighted
// overlap against same-floor and adjacent-floor radios, committing each
// choice before moving on so two APs do not pick the same channel.
function analysisRecommendChannels(l, b, active, remote) {
  const planned = active.map(item => ({ ...item, radio: { ...item.radio } }))
  const result = new Map()
  for (let i = 0; i < planned.length; i++) {
    const item = planned[i]
    const choices = analysisChannelChoices(b, item.width)
    const currentCost = analysisChannelCost(l, b, item, item.channel, planned, remote, i)
    let best = item.channel, bestCost = currentCost
    for (const channel of choices) {
      const cost = analysisChannelCost(l, b, item, channel, planned, remote, i)
      if (cost < bestCost - 1e-9) { bestCost = cost; best = channel }
    }
    result.set(active[i], {
      channel: best, cost: bestCost, currentCost, changed: best !== item.channel,
      choices: choices.length, overlapCost: currentCost - bestCost
    })
    item.radio.channel = best
  }
  return result
}

function analysisChannelPlan(l, b, floorData) {
  const apCount = l.a.length
  const active = []
  for (const [i, a] of l.a.entries()) {
    const r = radio(a, b)
    if (!r || r.off) continue
    const meta = analysisModelMeta(a, b)
    const capacity = analysisApCapacity(a, b, r.width, 1)
    const label = 'R' + (i + 1)
    const servedArea = floorData?.all?.serving?.get(label) || 0
    const room = analysisRoomOfPoint(l, a[0], a[1])
    active.push({
      index: i, label, ap: a, radio: r, meta, capacity, servedArea,
      room: room?.[4] || '未分配房间', channel: r.channel, width: r.width,
      power: r.power, enabled: true
    })
  }
  // Adjacent floors can reuse the same channel when the slab loss is high
  // enough, so collect every radio within two levels for cross-floor checks.
  const remote = []
  const currentIndex = floors.indexOf(l)
  for (const q of floors) {
    if (q === l || !q.scale || l.local || !l.scale) continue
    const distance = Math.abs(floors.indexOf(q) - currentIndex)
    if (distance > 2) continue
    for (const [i, a] of q.a.entries()) {
      const r = radio(a, b)
      if (!r || r.off) continue
      const tx = transmitter(l, q, a, b)
      if (!tx) continue
      remote.push({
        floor: q, floorIndex: floors.indexOf(q), index: i, label: 'R' + (i + 1),
        ap: a, radio: r, tx, name: q.name || `${floors.indexOf(q) + 1} 层`,
        width: r.width, channel: r.channel
      })
    }
  }
  for (const item of active) {
    let sharing = 0, conflictWith = []
    for (const other of active) {
      if (other === item) continue
      const overlap = overlapMHz(b, item.radio, other.radio)
      if (!overlap) continue
      sharing++
      const atItem = analysisSignalAt(l, b, other.ap, item.ap[0], item.ap[1])
      const atOther = analysisSignalAt(l, b, item.ap, other.ap[0], other.ap[1])
      if (atOther >= (l.cca ?? -82) || atItem >= (l.cca ?? -82)) {
        conflictWith.push({ label: other.label, overlap, atOther, atItem, remote: false })
      }
    }
    let remoteSharing = 0
    for (const other of remote) {
      const overlap = overlapMHz(b, item.radio, other.radio)
      if (!overlap) continue
      remoteSharing++
      const atItem = strength(l, other.tx, b, item.ap[0], item.ap[1])
      if (atItem >= (l.cca ?? -82)) {
        conflictWith.push({
          label: `${other.label} · ${other.name}`, overlap,
          atOther: atItem, atItem, remote: true, floor: other.name
        })
      }
    }
    item.sharing = sharing
    item.remoteSharing = remoteSharing
    item.conflictWith = conflictWith
    item.remoteConflicts = conflictWith.filter(c => c.remote).length
    item.capacity = analysisApCapacity(item.ap, b, item.width, sharing + 1 + item.remoteConflicts)
    item.servedPercent = floorData?.all?.total
      ? (item.servedArea / (floorData.all.total * floorData.cellArea)) * 100
      : null
  }
  const recommended = analysisRecommendChannels(l, b, active, remote)
  for (const item of active) item.recommended = recommended.get(item)
  return { active, count: apCount, remote }
}

function analysisSignalAt(l, b, ap, x, y) {
  const tx = transmitter(l, l, ap, b)
  return tx ? strength(l, tx, b, x, y) : -Infinity
}

function analysisSurveyStats(l, b) {
  const rows = typeof errors === 'function' ? errors(l, b) : []
  if (!rows.length) return null
  const diffs = rows.map(r => +r[3]).filter(Number.isFinite)
  if (!diffs.length) return null
  return {
    count: diffs.length,
    bias: diffs.reduce((s, v) => s + v, 0) / diffs.length,
    mae: diffs.reduce((s, v) => s + Math.abs(v), 0) / diffs.length,
    rmse: Math.sqrt(diffs.reduce((s, v) => s + v * v, 0) / diffs.length)
  }
}

function analysisDiagnose(project) {
  const issues = []
  const push = (severity, title, detail, action) => issues.push({ severity, title, detail, action })
  if (!project.current?.hasData) {
    push('low', '没有可分析的数据', '当前楼层尚未标定，或当前来源没有可用路由器 / 实测样本。', '先完成图纸标定，再放置路由器或导入勘测数据。')
    return issues
  }
  const cur = project.current
  const target = project.current.floor.target ?? -67
  if (project.difference) {
    push('low', '当前为实测减预测差值层',
      '差值用于检查模型校准，不计算覆盖达标率与方案健康分。',
      '切换到「实测插值」查看现场覆盖，或切换到「规划预测」检查设计余量。')
    if (project.survey) {
      const survey = project.survey
      if (survey.rmse > 8) {
        push('high', '实测与预测偏差较大',
          `共 ${survey.count} 个比对位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}，平均偏差 ${analysisMetric(survey.bias, 1, 'dB')}。`,
          '核对比例标定、墙体材质与厚度、楼板损耗及设备实际发射功率，再重新采样。')
      } else if (survey.rmse > 5) {
        push('medium', '实测与预测存在中等偏差',
          `共 ${survey.count} 个比对位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
          '优先复查误差最大的区域和穿墙路径，必要时补充勘测点。')
      }
    }
    return issues
  }
  const weak = cur.rooms.filter(r => r.coverage !== null && r.coverage < .9)
  const critical = cur.rooms.filter(r => r.coverage !== null && r.coverage < .75)
  if (critical.length) {
    push('high', `${critical.length} 个房间覆盖明显不足`,
      critical.map(r => `${r.name} ${analysisPercent(r.coverage)}`).join('、') + '，低于 75%。',
      '优先在这些房间内或门口附近增设 / 移动路由器，并检查墙体厚度与材质。')
  } else if (weak.length) {
    push('medium', `${weak.length} 个房间低于 90% 目标`,
      weak.map(r => `${r.name} ${analysisPercent(r.coverage)}`).join('、') + '。',
      '微调最近路由器位置，或把目标从「覆盖面积」改为重点工位抽样验证。')
  }
  if (Number.isFinite(cur.all.p5) && cur.all.p5 < target) {
    push(cur.all.p5 < target - 6 ? 'high' : 'medium', '边缘信号低于达标线',
      `P5 边缘信号 ${analysisNumber(cur.all.p5)} dBm，低于目标 ${target} dBm。`,
      '检查外墙边角、楼梯间、卫生间及金属隔断附近的覆盖。')
  }
  if (Number.isFinite(cur.all.snrBadRatio) && cur.all.snrBadRatio > .05) {
    push(cur.all.snrBadRatio > .2 ? 'high' : 'medium', '部分区域 SNR 余量不足',
      `${analysisPercent(cur.all.snrBadRatio)} 的采样点低于 SNR ${project.current.floor.snr ?? 25} dB。`,
      '减少同频重叠，优先使用 5 GHz 的 20/40 MHz 信道或调整 AP 功率。')
  }
  const remoteConflicts = project.channelConflicts.filter(c => c.remote)
  const localConflicts = project.channelConflicts.filter(c => !c.remote)
  if (Number.isFinite(cur.all.interferenceRatio) && cur.all.interferenceRatio > .08) {
    push(cur.all.interferenceRatio > .25 ? 'high' : 'medium', '同频重叠区域偏大',
      `${analysisPercent(cur.all.interferenceRatio)} 的采样点可见同频干扰设备${remoteConflicts.length ? '（含跨层干扰）' : ''}。`,
      '运行自动分配信道，优先避开跨层同频；并降低相邻路由器的发射功率，避免覆盖叠加。')
  }
  if (remoteConflicts.length) {
    push(remoteConflicts.length > 2 ? 'high' : 'medium', `${remoteConflicts.length} 组跨层信道重叠`,
      remoteConflicts.slice(0, 4).map(c => `${c.a} ↔ ${c.b}，重叠 ${c.overlap} MHz，到本层约 ${analysisNumber(c.atA, 0)} dBm`).join('；') + '。',
      '优先把上下层同信道设备错开；在「信道与容量」页查看推荐信道后，逐台改到建议值。')
  }
  if (localConflicts.length) {
    push(localConflicts.length > 2 ? 'high' : 'medium', `${localConflicts.length} 组同层信道重叠`,
      localConflicts.slice(0, 4).map(c => `${c.a} / ${c.b} 重叠 ${c.overlap} MHz`).join('，') + '。',
      '把同频设备分散到不同信道；宽信道优先留给高密度区域。')
  }
  if (!project.current.floor.rooms.length) {
    push('low', '尚未框选统计房间', '当前只能按整张底图计算覆盖率，无法给出逐房间结论。',
      '用「房间」工具框选办公室、会议室和公共区域。')
  }
  if (cur.all.avg !== null && cur.all.avg > -42 && cur.all.interferenceRatio > .12) {
    push('medium', '整体信号偏强，可能造成过度覆盖', `平均 RSSI ${analysisNumber(cur.all.avg)} dBm，同时存在较多重叠。`,
      '适当降低发射功率，保留 SNR 余量并减少跨区域串扰。')
  }
  if (project.survey) {
    const survey = project.survey
    if (survey.rmse > 8) {
      push('high', '模型与现场样本偏差较大',
        `共 ${survey.count} 个比对位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
        '先校准比例、墙体材质与厚度，再复核设备功率和安装高度。')
    } else if (survey.rmse > 5) {
      push('medium', '模型与现场样本存在偏差',
        `共 ${survey.count} 个比对位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
        '检查误差集中的穿墙路径，并补充代表性工位的实测点。')
    }
  }
  if (!issues.length) {
    push('good', '当前方案未发现明显风险', '覆盖、边缘信号、SNR 与同频干扰均在规划阈值内。',
      '安装完成后仍需用现场勘测或手机实测校准。')
  }
  return issues
}

function analysisProject() {
  const b = band(), source = $('source')?.selectedIndex || 0
  const current = analysisSampleFloor(f, b, source)
  const predicted = source === 0 ? current : analysisSampleFloor(f, b, 0)
  const floorRows = []
  for (const l of floors) {
    if (!l.scale) {
      floorRows.push({
        floor: l, name: l.name, hasData: false, coverage: null, avg: null, p5: null,
        apCount: l.a.length, roomCount: l.rooms.length, roomPassed: 0, roomPassRate: null, weakRooms: 0
      })
      continue
    }
    const data = l === f ? current : analysisSampleFloor(l, b, source)
    const roomPass = analysisRoomPass(data?.rooms)
    floorRows.push({
      floor: l, name: l.name, hasData: !!data?.hasData, coverage: data?.all.coverage ?? null,
      avg: data?.all.avg ?? null, p5: data?.all.p5 ?? null, min: data?.all.min ?? null,
      snr: data?.all.snr ?? null, interferenceRatio: data?.all.interferenceRatio ?? null,
      apCount: l.a.length, roomCount: l.rooms.length,
      weakRooms: roomPass.total - roomPass.passed,
      roomPassed: roomPass.passed, roomPassRate: roomPass.rate
    })
  }
  const channelPlan = analysisChannelPlan(f, b, predicted)
  const conflictMap = new Map()
  for (const item of channelPlan.active) {
    for (const conflict of item.conflictWith) {
      const key = [item.label, conflict.label, conflict.remote ? 'remote' : 'local'].sort().join('|')
      if (!conflictMap.has(key)) conflictMap.set(key, {
        a: item.label, b: conflict.label, overlap: conflict.overlap,
        atA: conflict.atItem, atB: conflict.atOther, remote: !!conflict.remote,
        floor: conflict.floor || ''
      })
    }
  }
  const channelConflicts = [...conflictMap.values()]
  const remoteConflictCount = channelConflicts.filter(c => c.remote).length
  const localConflictCount = channelConflicts.length - remoteConflictCount
  const recommended = !f.scale ? [] : channelPlan.active.filter(item => item.recommended?.changed)
  const totalCapacity = channelPlan.active.reduce((s, item) => s + item.capacity.practical, 0)
  const survey = analysisSurveyStats(f, b)
  const difference = source === 2
  const roomPass = analysisRoomPass(current?.rooms)
  const bandRows = difference ? [] : bands.map((name, index) => {
    const data = index === b ? current : analysisSampleFloor(f, index, source)
    const apCount = f.a.filter(a => { const r = radio(a, index); return r && !r.off }).length
    const totalApCount = floors.reduce((sum, l) => sum +
      l.a.filter(a => { const r = radio(a, index); return r && !r.off }).length, 0)
    return {
      index, name, hasData: !!data?.hasData, coverage: data?.all?.coverage ?? null,
      avg: data?.all?.avg ?? null, p5: data?.all?.p5 ?? null, apCount, totalApCount,
      roomPass: analysisRoomPass(data?.rooms)
    }
  })
  const blind = !difference && current?.points
    ? current.points.filter(p => !p.ok).sort((a,b2) => a.rssi - b2.rssi)
    : []
  // Show the weakest location per room first, then distinct weak areas.
  const blindSpots = [], seen = new Set()
  function includeSpot(p) {
    if (blindSpots.length >= 10 || blindSpots.some(q => Math.hypot(p.x-q.x,p.y-q.y)*f.scale < 1.5)) return
    seen.add(p.ri)
    blindSpots.push({ ...p, xm:p.x*f.scale, ym:p.y*f.scale,
      room:f.rooms[p.ri]?.[4] || '未分配房间' })
  }
  for(const point of blind) {
    if(blindSpots.length===10)break
    if(!seen.has(point.ri))includeSpot(point)
  }
  for(const point of blind) {
    if(blindSpots.length===10)break
    includeSpot(point)
  }
  blindSpots.sort((a,b2) => a.rssi-b2.rssi)
  const project = {
    band: b, source, difference, hasData: !!current?.hasData, current, floors: floorRows,
    bandRows, blindSpots, blindSpotCount: blind.length,
    channelPlan, channelConflicts, remoteConflictCount, localConflictCount, recommended,
    totalCapacity, survey, issues: [], roomPass,
    score: null, grade: '无数据', gradeKey: 'muted', applicable: false
  }
  let score = null
  if (current?.hasData && !difference) {
    score = 100
    const cur = current
    score -= Math.min(28, Math.max(0, (.92 - (cur.all.coverage || 0)) * 100 * 1.2))
    const weak = cur.rooms.filter(r => r.coverage !== null && r.coverage < .9).length
    score -= Math.min(18, weak * 5)
    const target = f.target ?? -67
    if (Number.isFinite(cur.all.p5)) score -= Math.min(14, Math.max(0, target - cur.all.p5) * .9)
    score -= Math.min(18, (cur.all.interferenceRatio || 0) * 55)
    score -= Math.min(10, (cur.all.snrBadRatio || 0) * 35)
    score -= Math.min(12, localConflictCount * 4 + remoteConflictCount * 3)
    if (survey) score -= Math.min(10, Math.max(0, survey.rmse - 3) * 1.5)
    if (!f.rooms.length) score -= 8
    if (!f.a.length) score -= 20
    score = Math.round(clamp(score, 0, 100))
    project.applicable = true
  }
  project.score = score
  if (!project.hasData) {
    project.grade = '无数据'
    project.gradeKey = 'muted'
  } else if (difference) {
    project.grade = '差值视图'
    project.gradeKey = 'muted'
  } else {
    project.grade = score >= 85 ? '优秀' : score >= 70 ? '良好' : score >= 55 ? '需优化' : '高风险'
    project.gradeKey = score >= 85 ? 'good' : score >= 70 ? 'ok' : score >= 55 ? 'warn' : 'bad'
  }
  project.issues = analysisDiagnose(project)
  // Keep the headline grade consistent with the issue list: a high-severity
  // finding cannot sit next to an "优秀" badge.
  const highIssues = project.issues.filter(i => i.severity === 'high').length
  if (project.applicable && highIssues && score >= 70) {
    project.grade = '需优化'
    project.gradeKey = 'warn'
  }
  return project
}

function analysisBar(value, max = 100, tone = '') {
  const width = clamp((value / max) * 100, 0, 100)
  return `<span class="metric-bar ${tone}"><i style="width:${width}%"></i></span>`
}

// One texel per evaluated grid cell. Leave everything outside the statistics mask blank.
// Shared by the interactive analysis and the report's floor overview.
function zoneStudyData(project) {
  const cur=project.current, diff=project.difference, l=cur.floor
  const {cols,rows,dx,dy}=cur
  const ordered=cur.rooms.map((row,index)=>({...row,index})).sort((a,b)=>
    diff?Math.abs(b.avg??0)-Math.abs(a.avg??0):(a.coverage??2)-(b.coverage??2))
  const bad=ordered.filter(row=>row.total && (diff?Math.abs(row.avg)>5:row.coverage<.9))
  const ranked=new Map(bad.map((r,i)=>[r.index,i+1]))
  const palette=diff?['#a5e1d4','#ffcd83','#ff8970']:['#a5e1d4','#ff9276']
  const captions=diff?['≤ 5 dB','5–10 dB','> 10 dB']:['达标','未达标']
  const texture=document.createElement('canvas')
  texture.width=cols;texture.height=rows
  const t=texture.getContext('2d')
  const pixels=t.createImageData(cols,rows)
  const data=new Uint32Array(pixels.data.buffer)
  // Pack RGBA in the native byte order of the ImageData view. Reading from
  // a canvas here would have to wait for all pending GPU work to finish.
  const rgba=palette.map(color=>{
    const n=parseInt(color.slice(1),16)
    const bytes=new Uint8Array([n>>>16,n>>>8,n,255])
    return new Uint32Array(bytes.buffer)[0]
  })
  for(const p of cur.points){
    const index=Math.floor(p.y/dy)*cols+Math.floor(p.x/dx)
    data[index]=rgba[diff?(Math.abs(p.rssi)<=5?0:Math.abs(p.rssi)<=10?1:2):p.ok?0:1]
  }
  t.putImageData(pixels,0,0)
  return {l,palette,captions,texture,data,ranked,ordered,bad}
}

function drawZonePlate(tile,{l,texture,data,bad,ranked},u,limit=Infinity){
  const bg=tile.getContext('2d')
  bg.scale(tile.width/l.width,tile.height/l.heightPx)
  drawPlan(bg,u,null,{floor:l,field:{layer:1,values:data},texture,transparency:0,
    flags:{furniture:true,walls:true,contours:false,aps:false,samples:false,labels:false}})
  const path=geometryPath(l),badges=[],w=l.width/u
  const occupied=[]
  for(const row of bad.slice(0,limit)){
    const [x1,y1,x2,y2]=l.rooms[row.index],r=w<430?9:12
    const x=(x1+x2)/2,y=(y1+y2)/2
    if(!planHit.isPointInPath(path,x,y)||occupied.some(p=>Math.hypot(p.x-x,p.y-y)<(r*2+2)*u))continue
    const pin={x,y,r,i:row.index,num:ranked.get(row.index)}
    occupied.push(pin);badges.push(pin)
  }
  return badges
}

function drawZoneBadges(g,badges,u,i=-1){
  for(const p of badges){
    const r=(p.r+(i===p.i?2:0))*u
    g.beginPath();g.arc(p.x,p.y,r,0,Math.PI*2)
    g.fillStyle=i===p.i?'#00796c':'#142f42';g.fill()
    g.strokeStyle='#fff';g.lineWidth=1.6*u;g.stroke()
    g.textAlign='center';g.textBaseline='middle'
    g.font=`680 ${r*(p.num<10?1.07:.86)}px ${fontUI}`
    g.fillStyle='#fff';g.fillText(p.num,p.x,p.y+.35*u,1.65*r)
  }
}

function analysisZoneMap(project) {
  const cur=project.current, diff=project.difference, l=cur?.floor
  const zone=$('zoneStudy'), c=$('zoneMap')
  zone.hidden=!cur?.points?.length
  if(zone.hidden||!zone.offsetWidth)return
  const study=zoneStudyData(project), {ordered,ranked,palette,captions}=study
  $('zoneTitle').textContent=diff?'绝对偏差分布':'覆盖分布'
  $('zoneLabel').textContent=diff?'房间平均偏差':'房间覆盖率'
  $('zoneLegend').innerHTML=captions.map((v,i)=>`<span><i style="background:${palette[i]}"></i>${v}</span>`).join('')+
    (l.rooms.length?'<span><i></i>未纳入</span>':'')
  $('zoneAll').innerHTML='房间明细'+icon('right')
  $('zoneAll').onclick=()=>analysisSwitchTab('rooms')
  $('zoneUnits').textContent=`网格 ${(cur.step*l.scale).toFixed(2)} m`
  $('range').textContent=diff?'按平均偏差的绝对值排序':`共 ${ordered.length} 间 · 达标线 90%`
  const list=$('stats'), stage=$('zoneScene'), readout=$('zoneReadout')
  const help=ordered.length?'点击房间或列表，可在平面图中定位':'框选房间后可查看分区数据'
  const pad=stage.clientWidth>550?17:9
  const k=Math.min((stage.clientWidth-2*pad)/l.width,(stage.clientHeight-2*pad)/l.heightPx)
  if(!Number.isFinite(k)||k<=0)return
  const w=l.width*k,h=l.heightPx*k,u=1/k,ratio=Math.min(3,Math.max(2,devicePixelRatio||1))
  c.style.width=w+'px';c.style.height=h+'px'
  c.width=Math.max(1,Math.round(w*ratio));c.height=Math.max(1,Math.round(h*ratio))
  const g=c.getContext('2d')
  const tile=document.createElement('canvas')
  tile.width=c.width;tile.height=c.height
  const badges=drawZonePlate(tile,study,u)
  const path=geometryPath(l)
  const buttons=new Map()
  const summary=row=>diff?analysisMetric(row.avg,1,'dB'):analysisPercent(row.coverage)
  list.replaceChildren(...ordered.map(row=>{
    const btn=document.createElement('button'),i=row.index,rank=ranked.get(i)
    btn.dataset.quickRoom=i
    btn.className=!row.total?'absent':!rank?'ok':(diff?Math.abs(row.avg)>10:row.coverage<.6)?'poor':'watch'
    btn.innerHTML=`<i>${rank||icon(row.total?'check':'area')}</i><span>${analysisEscape(row.name)}</span>
      <b><em style="width:${diff?clamp(Math.abs(row.avg||0)*5,0,100):100*(row.coverage||0)}%"></em></b>
      <strong>${summary(row)}</strong>${icon('right')}`
    btn.title=row.name+' · 点击在平面图中定位'
    btn.onclick=()=>navigateTo(l.rooms[i],true)
    btn.onpointerenter=btn.onfocus=()=>focus(i)
    btn.onpointerleave=btn.onblur=()=>focus(-1)
    buttons.set(i,btn)
    return btn
  }))
  if(!ordered.length)list.innerHTML='<p class="empty-cell">尚未标记房间</p>'
  let selected=-2
  function focus(i){
    if(selected===i)return
    buttons.get(selected)?.classList.remove('linked')
    buttons.get(i)?.classList.add('linked')
    selected=i
    g.resetTransform();g.clearRect(0,0,c.width,c.height);g.drawImage(tile,0,0)
    g.scale(c.width/l.width,c.height/l.heightPx)
    readout.textContent=help
    if(i>=0){
      const room=cur.rooms[i]
      readout.textContent=room.name+' · '+(diff?'平均偏差 ':'覆盖率 ')+summary(room)
        +(diff||!room.total?'':' · 平均信号 '+analysisMetric(room.avg,1,'dBm'))
      const [x,y,X,Y]=l.rooms[i]
      g.save();g.clip(path)
      g.fillStyle='rgba(255,255,255,.48)'
      g.beginPath();g.rect(0,0,l.width,l.heightPx);g.rect(x,y,X-x,Y-y);g.fill('evenodd')
      g.strokeStyle='#ffffff';g.lineWidth=5*u;g.strokeRect(x,y,X-x,Y-y)
      g.strokeStyle='#00736e';g.lineWidth=2.5*u;g.strokeRect(x,y,X-x,Y-y)
      g.restore()
    }
    drawZoneBadges(g,badges,u,i)
  }
  const hit=e=>{
    const rect=c.getBoundingClientRect()
    const x=(e.clientX-rect.left)*l.width/rect.width, y=(e.clientY-rect.top)*l.heightPx/rect.height
    if(!planHit.isPointInPath(path,x,y))return -1
    const pin=badges.find(p=>Math.hypot(x-p.x,y-p.y)<=p.r*u)
    return pin?.i??l.rooms.findIndex(r=>inside(r,x,y))
  }
  c.onpointermove=e=>{
    const i=hit(e)
    if(i!==selected && buttons.has(i)){
      const btn=buttons.get(i), box=btn.getBoundingClientRect(),area=list.getBoundingClientRect()
      if(box.top<area.top||box.bottom>area.bottom)list.scrollTop+=box.top-area.top-(area.height-box.height)/2
    }
    c.style.cursor=i<0?'default':'pointer'
    focus(i)
  }
  c.onpointerleave=()=>focus(-1)
  c.onclick=e=>{const i=hit(e);if(i>=0)navigateTo(l.rooms[i],true)}
  focus(-1)
}

function analysisHistogram(project) {
  const histogram=$('rssiHistogram')
  if(!histogram?.clientWidth)return
  const {current:cur,difference:diff}=project,target=diff?0:threshold()
  const style=getComputedStyle(document.body), color=key=>style.getPropertyValue(key).trim()
  $('histogramLabel').textContent=diff?'实测减预测  /  dB':'RSSI  /  dBm'
  const width=histogram.clientWidth, height=histogram.clientHeight
  const dpr=Math.min(3,Math.max(2,devicePixelRatio||1))
  histogram.width=Math.round(width*dpr)
  histogram.height=Math.round(height*dpr)
  const g=histogram.getContext('2d')
  g.scale(dpr,dpr)
  // Keep the interval width and colours consistent with the workspace spectrum.
  const start=diff?-20:Math.min(-85,Math.floor((target-5)/10)*10+5)
  const end=diff?20:Math.max(-45,Math.ceil((target+5)/10)*10-5)
  const bins=(end-start)/2, counts=Array(bins).fill(0)
  for(const pt of cur?.points||[])counts[clamp(Math.floor((pt.rssi-start)/2),0,bins-1)]++
  const max=Math.max(1,...counts), divisor=10**Math.floor(Math.log10(max/4))
  const tick=Math.max(1,Math.ceil(max/4/divisor)*divisor), peak=tick*4
  g.font='500 11px '+fontUI
  const left=g.measureText(peak.toLocaleString()).width+11, bottom=height-25, top=26
  const plotW=width-left-16, step=plotW/bins, h=bottom-top
  g.strokeStyle=color('--line');g.fillStyle=color('--muted');g.lineWidth=1;g.textAlign='right'
  for(let k=0;k<=4;k++){
    const y=bottom-h*k/4
    g.beginPath();g.moveTo(left,y);g.lineTo(width-16,y);g.stroke()
    g.fillText((tick*k).toLocaleString(),left-8,y+4)
  }
  for(const [i,count] of counts.entries()){
    if(!count)continue
    const v=start+2*i+1, tint=diff?mapColor(v,0,2,-20,20):rgb(v)
    const barH=Math.max(1,h*count/peak)
    g.fillStyle='rgb('+tint.map(Math.round)+')'
    g.beginPath()
    g.roundRect(left+step*i+1,bottom-barH,Math.max(1,step-2),barH,[2,2,0,0]);g.fill()
  }
  g.fillStyle=color('--muted');g.textAlign='center'
  for(let i=start;i<=end;i+=plotW<240&&bins>20?20:10){
    g.fillText(String(i),left+(i-start)/2*step,bottom+18)
  }
  const x=left+(target-start)/2*step
  g.strokeStyle=color('--ink');g.setLineDash([3,3]);g.beginPath();g.moveTo(x,21);g.lineTo(x,bottom);g.stroke()
  g.font='620 11px '+fontUI;g.fillStyle=color('--ink')
  g.fillText(diff?'零偏差':'目标 '+target,clamp(x,36,width-36),13)
  const desc=histogram.nextElementSibling,total=cur?.all.total||0
  const explanation=total?'纵轴为采样点数，两端包含超出刻度的采样点。':'当前来源没有可用数据。'
  desc.textContent=explanation
  histogram.onpointerleave=()=>desc.textContent=explanation
  histogram.onpointermove=e=>{
    if(!total)return
    const n=Math.floor((e.offsetX-left)/step),v=start+2*n
    const span=n===0?'低于 '+(v+2):n===bins-1?'≥ '+v:v+' 至 '+(v+2)
    desc.textContent=n<0||n>=bins?explanation:`${span} ${diff?'dB':'dBm'} · ${counts[n].toLocaleString()} 个采样点 · ${analysisPercent(counts[n]/total)}`
  }
}

function analysisRenderOverview(project) {
  const cur = project.current
  const summary = $('analysisSummary')
  if (summary) {
    const stats = project.difference ? [
      ['平均差值', analysisMetric(cur?.all.avg, 1, 'dB'), '实测减预测'],
      ['P5 差值', analysisMetric(cur?.all.p5, 1, 'dB'), '5% 最弱偏差'],
      ['中位差值', analysisMetric(cur?.all.median, 1, 'dB'), '50% 分位'],
      ['预测偏差', project.survey ? analysisMetric(project.survey.bias, 1, 'dB') : '—', '实测减预测均值'],
      ['平均绝对误差', project.survey ? analysisMetric(project.survey.mae, 1, 'dB') : '—', 'MAE'],
      ['均方根误差', project.survey ? analysisMetric(project.survey.rmse, 1, 'dB') : '—', 'RMSE']
    ] : [
      ['平均 SNR', analysisMetric(cur?.all.snr, 1, 'dB'), '要求 ≥ ' + (f.snr ?? 25) + ' dB'],
      ['平均 SINR', analysisMetric(cur?.all.sinr, 1, 'dB'), '含同频干扰'],
      ['干扰区域占比', analysisPercent(cur?.all.interferenceRatio), '含跨层同频设备'],
      ['SNR 不足占比', analysisPercent(cur?.all.snrBadRatio), '低于门限的采样点']
    ]
    summary.innerHTML = stats.map(([label, value, note]) =>
      `<div class="analysis-stat"><span>${label}</span><b>${value}</b><small>${note}</small></div>`).join('')
  }
  analysisHistogram(project)
  analysisZoneMap(project)
  const comparison = $('floorComparison')
  if (comparison) {
    const compareBands=project.floors.length===1 && !project.difference
    $('floorTitle').textContent=compareBands?'各频段面积覆盖率':'楼层对比'
    comparison.innerHTML = (compareBands?project.bandRows:project.floors).map((row,i) => {
      const cov = row.coverage === null ? 0 : row.coverage * 100
      const tone = row.coverage === null ? 'muted' : row.coverage >= .9 ? 'good' : row.coverage >= .75 ? 'warn' : 'bad'
      const value = project.difference ? analysisMetric(row.avg, 1, 'dB') : analysisPercent(row.coverage)
      return `<button class="floor-compare ${(compareBands?i===project.band:row.floor===f)?'active':''}" data-floor-index="${i}">
        <span class="floor-name">${analysisEscape(row.name)}</span>
        <span class="floor-value">${value}</span>
        ${project.difference ? '' : analysisBar(cov, 100, tone)}
        <small>${row.apCount} 台 · 平均 ${analysisMetric(row.avg, 1, project.difference?'dB':'dBm')}</small>
      </button>`
    }).join('')
    comparison.querySelectorAll('button').forEach(btn => {
      btn.onclick=()=>{
        const i=+btn.dataset.floorIndex
        if(compareBands)document.querySelector('[data-band="'+i+'"]').click()
        else if(floors[i]!==f){ floors[i].band=project.band;show(floors[i]) }
      }
    })
  }
  const metrics = $('overviewMetrics')
  if (metrics) {
    const okPoints = cur?.points?.filter(p => p.ok).length || 0
    const total = cur?.all?.total || 0
    const target = f.target ?? -67
    const below = cur?.points?.filter(p => p.rssi < target).length || 0
    metrics.innerHTML = `
      <div class="metric-row"><span>采样点</span><b>${total}</b><small>网格 ${analysisNumber(cur?.step ? cur.step * f.scale : 0, 2)} m</small></div>
      ${project.difference ? `
      <div class="metric-row"><span>偏差 ≤ 5 dB</span><b>${cur?.points?.filter(p => Math.abs(p.rssi) <= 5).length || 0}</b><small>${analysisPercent(total ? (cur?.points?.filter(p => Math.abs(p.rssi) <= 5).length || 0) / total : null)}</small></div>
      <div class="metric-row"><span>偏差 > 10 dB</span><b>${cur?.points?.filter(p => Math.abs(p.rssi) > 10).length || 0}</b><small>${analysisPercent(total ? (cur?.points?.filter(p => Math.abs(p.rssi) > 10).length || 0) / total : null)}</small></div>
      <div class="metric-row"><span>比对位置</span><b>${project.survey?.count || 0}</b><small>${project.survey ? 'RMSE ' + analysisMetric(project.survey.rmse, 1, 'dB') : '无匹配样本'}</small></div>` : `
      <div class="metric-row"><span>达标点</span><b>${okPoints}</b><small>${analysisPercent(total ? okPoints / total : null)}</small></div>
      <div class="metric-row"><span>RSSI 低于目标</span><b>${below}</b><small>${analysisPercent(total ? below / total : null)}</small></div>
      <div class="metric-row"><span>SNR 不足</span><b>${cur?.all?.snrBad || 0}</b><small>${analysisPercent(cur?.all?.snrBadRatio)}</small></div>`}`
  }
  const verdict = $('analysisVerdict')
  if (verdict) {
    const high = project.issues.filter(i => i.severity === 'high').length
    const weakRooms = (cur?.rooms || []).filter(r => r.coverage !== null && r.coverage < .9)
    const recommended = project.recommended || []
const worst=weakRooms.slice().sort((a,b)=>a.coverage-b.coverage)[0]
    const headline = !project.hasData?'当前楼层尚无可分析数据':project.difference?
      `实测减预测 · ${project.survey?.count||0} 个独立比对位置`:
      worst?`优先检查${worst.name}，面积覆盖率 ${analysisPercent(worst.coverage)}`:
      project.roomPass.total?'已统计房间均达到 90% 覆盖要求':'还没有可评价的统计房间'
    const action=(tab,title)=>`<button data-next="${tab}">${title} ${icon('right')}</button>`
    const actions=project.difference||!project.hasData?[action('risks','查看诊断')]:[
      weakRooms.length?action('rooms',`${weakRooms.length} 间未达标`):'',
      recommended.length?action('devices',`${recommended.length} 台可优化信道`):'',
      action('risks',high?`${high} 项高风险`:'查看诊断')
    ]
    verdict.innerHTML=`<div class="verdict-main"><span class="verdict-badge grade-${project.gradeKey}">${analysisEscape(project.grade)}</span><strong>${analysisEscape(headline)}</strong></div>
      <div class="verdict-points">${actions.join('')}</div>`
    verdict.querySelectorAll('[data-next]').forEach(btn=>btn.onclick=()=>analysisSwitchTab(btn.dataset.next))
  }
}

function activateRow(tr,fn){
  tr.tabIndex=0
  tr.onclick=fn
  tr.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();tr.click()}}
}

function analysisRenderRooms(project) {
  const cur = project.current
  const body = $('roomTable')
  if (!body) return
  let rows = (cur?.rooms || []).map((r,i) => ({ ...r, i }))
  const headers = project.difference ? ['房间','面积','平均差值','最小差值','判断'] : ['房间','面积','覆盖率','平均 RSSI','最弱 RSSI','平均 SNR','服务面积分配','建议']
  $('roomTableMeta').textContent = ''
  document.querySelector('[data-room-sort="coverage"]').hidden=project.difference
  document.querySelector('[data-room-sort="avg"]').textContent=project.difference?'平均差值':'平均信号'
  document.querySelector('[data-room-sort="min"]').textContent=project.difference?'最小差值':'最弱信号'
  if (project.difference && analysisRoomSort.key==='coverage')analysisRoomSort.key='avg'
  if (!rows.length) {
    body.innerHTML = analysisTable(
      headers,
      [], '尚未框选房间。使用规划页的「房间」工具框选后，这里会给出逐房间分析。')
    return
  }
  const key = analysisRoomSort.key, dir = analysisRoomSort.dir
  rows.sort((a, b) => {
    const av = a[key] ?? -Infinity, bv = b[key] ?? -Infinity
    return (av > bv ? 1 : av < bv ? -1 : 0) * dir
  })
  const target = f.target ?? -67
  const htmlRows = rows.map(r => {
    const cov = r.coverage === null ? null : r.coverage * 100
    const tone = cov === null ? 'muted' : cov >= 90 ? 'good' : cov >= 75 ? 'warn' : 'bad'
    const serving = r.serving?.length ? r.serving.map(([name, area]) => `${analysisEscape(name)} ${analysisNumber(area, 0)}㎡`).join(' / ') : '—'
    const advice = project.difference ? (Math.abs(r.avg) <= 5 ? '偏差可接受' : r.avg > 0 ? '模型偏低' : '模型偏高')
      : cov === null ? '—' : cov >= 90 ? '达标' : r.min < target - 8 ? '建议增设/移位' : '微调位置或功率'
    if(project.difference)return `<tr tabindex="0" data-room-index="${r.i}">
      <td><strong>${analysisEscape(r.name)}</strong></td><td>${analysisNumber(r.area,1)} ㎡</td>
      <td>${analysisMetric(r.avg,1,'dB')}</td><td>${analysisMetric(r.min,1,'dB')}</td>
      <td>${r.avg==null?'—':advice}</td></tr>`
    return `<tr tabindex="0" data-room-index="${r.i}">
      <td><strong>${analysisEscape(r.name)}</strong></td>
      <td>${analysisNumber(r.area, 1)} ㎡</td>
      <td>${project.difference ? analysisMetric(r.avg, 1, 'dB') : `<span class="cell-badge ${tone}">${analysisPercent(r.coverage)}</span>`}</td>
      <td>${analysisMetric(r.avg, 1, 'dBm')}</td>
      <td>${analysisMetric(r.min, 1, 'dBm')}</td>
      <td>${project.difference ? '—' : analysisMetric(r.snr, 1, 'dB')}</td>
      <td class="serving-cell">${serving}</td>
      <td>${advice}</td>
    </tr>`
  })
  body.innerHTML = analysisTable(
    headers,
    htmlRows, '尚未框选房间。')
  body.querySelectorAll('[data-room-index]').forEach(tr=>activateRow(tr,()=>navigateTo(f.rooms[+tr.dataset.roomIndex])))
  const meta = $('roomTableMeta')
  if (meta) meta.textContent = `共 ${rows.length} 间 · 点击行可定位房间`
  document.querySelectorAll('[data-room-sort]').forEach(btn => {
    const on = btn.dataset.roomSort === analysisRoomSort.key
    btn.classList.toggle('active', on)
    btn.setAttribute('aria-pressed',on)
    btn.dataset.direction = on ? (analysisRoomSort.dir===1?'↑':'↓') : ''
    btn.onclick = () => {
      const k = btn.dataset.roomSort
      analysisRoomSort.dir = analysisRoomSort.key === k ? -analysisRoomSort.dir : 1
      analysisRoomSort.key = k
      analysisRenderRooms(project)
    }
  })
}

async function applyRecommendation(project){
  const changes=project.recommended
  if(!f.scale)return notifyUser('请先标定图纸。')
  if(!changes.length)return notifyUser('在当前方案中未找到更低重叠的信道配置。')
  const note=changes.map(q=>`${q.label}   CH ${q.channel} → ${q.recommended.channel}`).join('　')+
    '\n\n仅更改本层规划参数，可撤销。部署前请核对当地频段许可、动态频率选择和设备能力。'
  if(!await confirmAction('应用 '+bands[project.band]+' 信道建议？',note,'应用到方案'))return
  if(project!==analysisData)return notifyUser('方案已更新，请重新检查信道。')
  record()
  for(const q of changes) q.ap[3]=q.radio.channel=q.recommended.channel
  select(sel);render()
  notifyUser(`已调整 ${changes.length} 台设备的规划信道 · Ctrl+Z 撤销`)
}

function analysisRenderDevices(project) {
  const b = project.band
  const plan = project.channelPlan
  const advice = $('channelAdvice')
  if (advice) {
    const changed = project.recommended || []
    const remote = project.remoteConflictCount || 0
    const local = project.localConflictCount || 0
    advice.innerHTML = `
      <div class="advice-card ${changed.length || remote || local ? 'warn' : 'good'}">
        <div><span>信道优化建议</span><b>${changed.length ? changed.length + ' 台建议调整' : plan.active.length?'暂未发现更优配置':'暂无设备'}</b></div>
        <p>${remote || local
          ? `检测到 ${local} 组同层重叠、${remote} 组跨层重叠。${changed.length ? '建议调整：' + changed.slice(0, 4).map(item => `${item.label} CH ${item.channel} → CH ${item.recommended.channel}`).join('、') + '。' : ''}`
          : '按当前楼层范围计算，未发现达到 CCA 门限的信道重叠。'}</p>
        ${changed.length?'<button class="secondary" id="useChannels">应用信道建议</button>':''}
      </div>`
    if($('useChannels'))$('useChannels').onclick=()=>applyRecommendation(project)
  }
  const table = $('apTable')
  if (table) {
    const headers = ['设备', '房间', '当前信道', '建议信道', '带宽', '功率', '服务面积', '重叠']
    if (!plan.active.length) {
      table.innerHTML = analysisTable(headers, [], '当前频段没有启用的路由器。')
    } else {
      const htmlRows = plan.active.map(item => {
        const localConflicts = item.conflictWith.filter(c => !c.remote).length
        const remoteConflicts = item.conflictWith.filter(c => c.remote).length
        const conflict = localConflicts + remoteConflicts
        const rec = item.recommended
        return `<tr data-ap-index="${item.index}">
          <td><strong>${item.label}</strong><small>${analysisEscape(item.meta.model)}</small></td>
          <td>${analysisEscape(item.room)}</td>
          <td>CH ${item.channel}</td>
          <td>${rec?.changed ? `<span class="cell-badge warn">CH ${rec.channel}</span>` : '<span class="cell-badge good">保持</span>'}</td>
          <td>${item.width} MHz</td>
          <td>${item.power} dBm</td>
          <td>${analysisNumber(item.servedArea, 0)} ㎡</td>
          <td><span class="cell-badge ${conflict ? 'warn' : 'good'}">${conflict ? `${localConflicts} 同层 / ${remoteConflicts} 跨层` : '无重叠'}</span></td>
        </tr>`
      })
      table.innerHTML = analysisTable(headers, htmlRows, '当前频段没有启用的路由器。')
      table.querySelectorAll('tr[data-ap-index]').forEach(tr=>activateRow(tr,()=>navigateTo(f.a[+tr.dataset.apIndex])))
    }
  }
  const matrix = $('channelMatrix')
  if (matrix) {
    const rows = plan.active
    if (rows.length < 2) {
      matrix.innerHTML = '<p class="empty-cell">至少需要两台启用设备才能比较同层信道重叠。</p>'
    } else {
      let html = '<table class="analysis-table compact"><thead><tr><th>设备</th>' +
        rows.map(r => `<th>${r.label}</th>`).join('') + '</tr></thead><tbody>'
      for (const a of rows) {
        html += `<tr><th>${a.label} · CH ${a.channel}</th>`
        for (const b2 of rows) {
          if (a === b2) html += '<td class="matrix-self">—</td>'
          else {
            const overlap = overlapMHz(b, a.radio, b2.radio)
            html += `<td class="${overlap ? 'matrix-warn' : 'matrix-ok'}">${overlap ? overlap + ' MHz' : '无'}</td>`
          }
        }
        html += '</tr>'
      }
      html += '</tbody></table>'
      matrix.innerHTML = html
    }
  }
  const remoteMatrix = $('remoteMatrix')
  if (remoteMatrix) {
    const rows = plan.active
    const remote = plan.remote || []
    if (!rows.length || !remote.length) {
      remoteMatrix.innerHTML = '<p class="empty-cell">相邻楼层没有可比较的启用设备。</p>'
    } else {
      const cca = f.cca ?? -82
      let html = '<table class="analysis-table compact"><thead><tr><th>本层设备</th>' +
        remote.map(r => `<th>${analysisEscape(r.label)}<small>${analysisEscape(r.name)}</small></th>`).join('') + '</tr></thead><tbody>'
      for (const a of rows) {
        html += `<tr><th>${a.label} · CH ${a.channel}</th>`
        for (const r of remote) {
          const overlap = overlapMHz(b, a.radio, r.radio)
          const at = strength(f, r.tx, b, a.ap[0], a.ap[1])
          if (!overlap) html += '<td class="matrix-ok">无</td>'
          else if (at >= cca) html += `<td class="matrix-warn">${overlap} MHz<small>${analysisNumber(at, 0)} dBm</small></td>`
          else html += `<td class="matrix-muted">${overlap} MHz<small>${analysisNumber(at, 0)} dBm</small></td>`
        }
        html += '</tr>'
      }
      html += '</tbody></table>'
      remoteMatrix.innerHTML = html
    }
  }
  const capacity = $('capacitySummary')
  if (capacity) {
    const active = plan.active
    const byChannel = new Map()
    for (const item of active) {
      const key = item.channel + '/' + item.width
      if (!byChannel.has(key)) byChannel.set(key, [])
      byChannel.get(key).push(item.label)
    }
    const total = project.totalCapacity
    const busiest = [...byChannel.entries()].sort((a, b) => b[1].length - a[1].length)[0]
    const shared = active.filter(item => item.sharing + item.remoteConflicts > 0).length
    capacity.innerHTML = `
      <div class="capacity-head"><span>当前频段理论容量估算</span><b>${analysisNumber(total, 0)} Mbps</b></div>
      <p>按 PHY 标称速率 × 空间流 × 0.55 效率折算，同层与跨层同频共享按设备数分摊。该值只比较射频配置，未计入用户数、业务并发、回程带宽和实测干扰，不代表终端吞吐承诺。</p>
      <div class="capacity-grid">
        <div><span>启用设备</span><b>${active.length}</b></div>
        <div><span>占用信道</span><b>${byChannel.size}</b></div>
        <div><span>最拥挤信道</span><b>${busiest ? busiest[0] + ' · ' + busiest[1].length + ' 台' : '—'}</b></div>
        <div><span>共享信道设备</span><b>${shared} 台</b></div>
      </div>`
  }
}

function analysisRenderRisks(project) {
  const list = $('riskList')
  if (!list) return
  const icon = { high: '高', medium: '中', low: '低', good: '✓' }
  list.innerHTML = project.issues.map(issue => `
    <article class="risk-item ${issue.severity}">
      <span class="risk-severity">${icon[issue.severity] || '·'}</span>
      <div><strong>${analysisEscape(issue.title)}</strong><p>${analysisEscape(issue.detail)}</p><small>${analysisEscape(issue.action)}</small></div>
    </article>`).join('')
  const summary = $('riskSummary')
  if (summary) {
    const high = project.issues.filter(i => i.severity === 'high').length
    const medium = project.issues.filter(i => i.severity === 'medium').length
    summary.innerHTML = `<span class="health-score grade-${project.gradeKey}">${project.score ?? '—'}${project.applicable ? '<small>/100</small>' : ''}</span>
      <div><strong>${project.grade}</strong><p>${project.difference ? '差值层用于检查模型校准，不计算方案评分' : (high ? high + ' 项高风险' : '无高风险') + ' · ' + medium + ' 项中风险 · 共 ' + project.issues.length + ' 项建议'}</p></div>`
  }
}

function analysisRenderDeep(project) {
  const bandTable = $('bandCompareTable')
  if (bandTable) {
    const headers = ['频段', '面积覆盖率', '房间达标率', '平均 RSSI', 'P5', '本层设备', '全楼设备']
    if (project.difference) {
      bandTable.innerHTML = analysisTable(headers, [], '差值视图不提供三频段对比。')
    } else {
      const htmlRows = (project.bandRows || []).map(row => {
        const cov = row.coverage === null ? null : row.coverage * 100
        const tone = cov === null ? 'muted' : cov >= 90 ? 'good' : cov >= 75 ? 'warn' : 'bad'
        return `<tr data-band-index="${row.index}" class="${row.index === project.band ? 'row-active' : ''}">
          <td><strong>${analysisEscape(row.name)}</strong>${row.index === project.band ? '<small>当前查看</small>' : ''}</td>
          <td>${row.hasData ? `<span class="cell-badge ${tone}">${analysisPercent(row.coverage)}</span>` : '—'}</td>
          <td>${row.hasData ? analysisPercent(row.roomPass?.rate) : '—'}</td>
          <td>${analysisMetric(row.avg, 1, 'dBm')}</td>
          <td>${analysisMetric(row.p5, 1, 'dBm')}</td>
          <td>${row.apCount} 台</td>
          <td>${row.totalApCount} 台</td>
        </tr>`
      })
      bandTable.innerHTML = analysisTable(headers, htmlRows, '暂无频段数据。')
      bandTable.querySelectorAll('[data-band-index]').forEach(tr=>activateRow(tr,()=>{
        const index=+tr.dataset.bandIndex
        if(index!==project.band)document.querySelector('[data-band="'+index+'"]').click()
      }))
    }
  }
  const deep = $('deepSummary')
  if (deep) {
    const cur = project.current
    const target = f.target ?? -67
    const total = cur?.all?.total || 0
    deep.innerHTML = project.difference ? `
      <div class="metric-row"><span>采样点</span><b>${total}</b><small>差值视图</small></div>
      <div class="metric-row"><span>平均偏差</span><b>${project.survey ? analysisMetric(project.survey.bias, 1, 'dB') : '—'}</b><small>实测减预测</small></div>
      <div class="metric-row"><span>均方根误差</span><b>${project.survey ? analysisMetric(project.survey.rmse, 1, 'dB') : '—'}</b><small>RMSE</small></div>
      <div class="metric-row"><span>比对位置</span><b>${project.survey?.count || 0}</b><small>每个位置的最强实测值</small></div>` : `
      <div class="metric-row"><span>覆盖达标点</span><b>${cur?.all?.ok || 0}</b><small>${analysisPercent(cur?.all?.coverage)}</small></div>
      <div class="metric-row"><span>未达标点</span><b>${project.blindSpotCount || 0}</b><small>RSSI 或 SNR 低于门限</small></div>
      <div class="metric-row"><span>信道冲突</span><b>${project.localConflictCount || 0} 同层 / ${project.remoteConflictCount || 0} 跨层</b><small>达到 CCA 阈值</small></div>
      <div class="metric-row"><span>统计口径</span><b>RSSI ≥ ${target} dBm</b><small>且 SNR ≥ ${f.snr ?? 25} dB · ${f.rooms.length ? '轮廓内的房间并集' : '楼层轮廓内'}</small></div>`
  }
  const blind = $('blindSpotTable')
  if (blind) {
const headers = ['#', '房间', '位置 X / Y (m)', 'RSSI', 'SNR', '未达标项', '服务设备']
    const rows = project.blindSpots.map((p,i) => `<tr data-spot="${i}">
      <td>${i+1}</td><td>${analysisEscape(p.room)}</td>
      <td>${analysisNumber(p.xm,2)} / ${analysisNumber(p.ym,2)}</td>
      <td><span class="cell-badge ${p.rssi < threshold()-7?'bad':'warn'}">${analysisMetric(p.rssi,1,'dBm')}</span></td>
      <td>${analysisMetric(p.snr,1,'dB')}</td><td>${[p.rssi<threshold()?'RSSI':'',p.snr<(f.snr??25)?'SNR':''].filter(Boolean).join(' + ')}</td>
      <td>${analysisEscape(p.ap)}</td></tr>`)
    blind.innerHTML=analysisTable(headers,rows,project.difference?'差值视图不统计盲点。':project.hasData?'未发现低于门限的采样点。':'当前无可用采样点。')
    blind.querySelectorAll('[data-spot]').forEach(tr=>activateRow(tr,()=>locatePoint(project.blindSpots[+tr.dataset.spot])))
    $('blindSpotMeta').textContent=rows.length
      ? `共 ${project.blindSpotCount} 个未达标点，选出 ${rows.length} 处，间距至少 1.5 m。坐标从底图左上角起算。`
      : ''
  }
  const conflictTable = $('conflictTable')
  if (conflictTable) {
    const headers = ['类型', '设备 A', '设备 B', '重叠宽度', '到本层信号']
    const rows = (project.channelConflicts || []).map(c => `<tr>
      <td><span class="cell-badge ${c.remote ? 'warn' : 'bad'}">${c.remote ? '跨层' : '同层'}</span></td>
      <td>${analysisEscape(c.a)}</td>
      <td>${analysisEscape(c.b)}</td>
      <td>${c.overlap} MHz</td>
      <td>${analysisMetric(c.atA, 0, 'dBm')}</td>
    </tr>`)
    conflictTable.innerHTML = analysisTable(headers, rows, '未检测到达到 CCA 阈值的信道重叠。')
  }
}

function renderAnalysis() {
  if (typeof f === 'undefined' || !f) return
  const project = analysisProject()
  analysisData = project
  const cur = project.current
  const sourceLabels = ['规划预测', '实测插值', '实测减预测', '模拟样本']
  if ($('analysisSourceBadge')) {
    $('analysisSourceBadge').textContent = sourceLabels[project.source] || '规划预测'
    $('analysisSourceBadge').className = 'analysis-badge ' + (project.source === 0 ? 'predict' : project.source === 3 ? 'simulated' : project.source === 2 ? 'difference' : 'measured')
  }
  if ($('avgSignal')) $('avgSignal').textContent = analysisMetric(cur?.all.avg, 1, project.difference ? 'dB' : 'dBm')
  if ($('edgeSignal')) $('edgeSignal').textContent = analysisMetric(cur?.all.p5, 1, project.difference ? 'dB' : 'dBm')
  if ($('healthScore')) $('healthScore').textContent = project.score ?? '—'
  if ($('healthGrade')) {
    $('healthGrade').textContent = project.difference ? '差值视图不评分' : project.grade
    $('healthGrade').className = 'grade-' + project.gradeKey
  }
  // Display the same sample set in the inspector, KPIs and report.
  $('scope').textContent=project.difference?'实测信号减预测值':`≥ ${threshold()} dBm · SNR ≥ ${f.snr??25} dB`
  $('avgSignal').previousElementSibling.textContent=project.difference?'平均偏差':'平均信号'
  $('edgeSignal').previousElementSibling.textContent=project.difference?'P5 偏差':'P5 边缘信号'
  $('coverage').textContent = project.difference ? '—' : analysisPercent(cur?.all.coverage)
  const weakest = (cur?.rooms || []).filter(r => Number.isFinite(r.coverage)).sort((a,b) => a.coverage-b.coverage)[0]
  $('weakRoom').textContent = project.difference || !weakest ? '—' : analysisPercent(weakest.coverage)
  $('weakRoomSub').textContent = project.difference ? '差值视图不统计' : weakest?.name || '暂无房间数据'
  if ($('roomPassRate')) $('roomPassRate').textContent = project.difference ? '—' : analysisPercent(project.roomPass?.rate)
  if ($('roomPassSub')) $('roomPassSub').textContent = project.difference ? '差值视图不统计' : `${project.roomPass?.passed || 0} / ${project.roomPass?.total || 0} 间 ≥ 90%`
  if ($('riskTabCount')) {
    const count = project.issues.filter(i => i.severity === 'high' || i.severity === 'medium').length
    $('riskTabCount').textContent = count || ''
    $('riskTabCount').hidden = !count
  }
  if ($('assetCount')) $('assetCount').textContent = f.a.length + ' 台 / ' + f.w.length + ' 墙'
  if ($('diagnosticsText')) {
    const high = project.issues.filter(i => i.severity === 'high').length
    const weak = cur?.rooms?.filter(r => r.coverage !== null && r.coverage < .9).length || 0
    $('diagnosticsText').textContent = !project.hasData
      ? '当前来源没有可用数据。请先标定图纸、放置路由器或导入勘测样本。'
      : project.difference
        ? `实测减预测差值视图：${cur.all.total} 个采样点${project.survey ? '，RMSE ' + analysisMetric(project.survey.rmse, 1, 'dB') : '，暂无匹配实测点'}。`
        : `综合评分 ${project.score}/100（${project.grade}）。${weak ? weak + ' 个房间低于 90%' : '房间达标率满足 90%'}${high ? '，' + high + ' 项高风险待处理。' : '，未发现高风险。'}`
  }
  analysisRenderOverview(project)
  analysisRenderRooms(project)
  analysisRenderDevices(project)
  analysisRenderDeep(project)
  analysisRenderRisks(project)
  if ($('viewerBand')) $('viewerBand').textContent = `${bands[project.band]} · ${$('layer')?.value || '信号强度'} · ${$('source')?.value || '规划预测'}`
  window.dispatchEvent(new CustomEvent('analysis:updated', { detail: project }))
}

function refreshAnalysis() {
  if (typeof drag !== 'undefined' && drag) {
    clearTimeout(analysisTimer)
    analysisTimer = setTimeout(renderAnalysis, 140)
    return
  }
  renderAnalysis()
}

function analysisSwitchTab(name) {
  analysisTab = name
  document.querySelectorAll('[data-analysis-tab]').forEach(btn => {
    const active = btn.dataset.analysisTab===name
    btn.classList.toggle('active',active)
    btn.setAttribute('role','tab')
    btn.setAttribute('aria-selected',active)
    if(active)btn.scrollIntoView({block:'nearest',inline:'nearest'})
  })
  document.querySelectorAll('[data-analysis-panel]').forEach(panel => {
    panel.hidden = panel.dataset.analysisPanel !== name
  })
  clearTimeout(analysisResizeTimer)
  if (name === 'overview' && analysisData) requestAnimationFrame(() => {
    if (activePage === 'analysis' && analysisTab === 'overview') analysisRenderOverview(analysisData)
  })
}

function analysisExportCsv() {
  if (!analysisData) renderAnalysis()
  const p = analysisData, b = p.band
  const rows = [
    ['方案分析导出'], ['项目', $('title').textContent], ['楼层', f.name], ['频段', bands[b]],
    ['数据来源', $('source')?.value || '规划预测'], ['导出时间', new Date().toLocaleString('zh-CN')],
    ['口径','按楼层轮廓内的房间并集统计，未框选房间时统计整个轮廓。容量为理论估算。'],
    ['RSSI 目标 dBm',threshold()],['SNR 目标 dB',f.snr??25],['房间目标','90%'],
    ['面积覆盖率',analysisPercent(p.current?.all.coverage)],['房间达标率',analysisPercent(p.roomPass.rate)],
    ['综合评分',p.score??'—'],['判定',p.grade],['采样点',p.current?.all.total??0],[],
    p.difference?['楼层','房间','面积㎡','平均差值dB','最小差值dB']:['楼层','房间','面积㎡','覆盖率','平均RSSI dBm','最弱RSSI dBm','平均SNR dB','服务设备']
  ]
  const numeric=v=>Number.isFinite(v)?+v.toFixed(2):'—'
  for (const r of p.current?.rooms || []) {
    rows.push([f.name,r.name,numeric(r.area),...(p.difference?[numeric(r.avg),numeric(r.min)]:
      [analysisPercent(r.coverage),numeric(r.avg),numeric(r.min),numeric(r.snr),r.serving.map(([name])=>name).join(' / ')])])
  }
  rows.push([])
  if(!p.difference){
    rows.push(['频段','面积覆盖率','房间达标率','平均RSSI dBm','P5 dBm','本层启用设备','全楼启用设备'])
    for(const r of p.bandRows)rows.push([r.name,analysisPercent(r.coverage),analysisPercent(r.roomPass.rate),numeric(r.avg),numeric(r.p5),r.apCount,r.totalApCount])
    rows.push([],['未达标位置（米，左上为原点）','X','Y','RSSI dBm','SNR dB','服务设备'])
    for(const q of p.blindSpots)rows.push([q.room,numeric(q.xm),numeric(q.ym),numeric(q.rssi),numeric(q.snr),q.ap])
    rows.push([])
  }else if(p.survey){
    rows.push(['独立实测点','平均偏差 dB','MAE dB','RMSE dB'],[p.survey.count,numeric(p.survey.bias),numeric(p.survey.mae),numeric(p.survey.rmse)],[])
  }
  rows.push(['楼层', '设备', '型号', '房间', '当前信道', '建议信道', '带宽MHz', '功率dBm', '覆盖面积㎡', '同层冲突', '跨层冲突', '理论容量Mbps'])
  for (const item of p.channelPlan.active) {
    rows.push([f.name, item.label, item.meta.model, item.room, item.channel,
      item.recommended?.changed ? item.recommended.channel : '保持', item.width,
      item.power, item.servedArea.toFixed(0),
      item.conflictWith.filter(c => !c.remote).length, item.remoteConflicts,
      item.capacity.practical.toFixed(0)])
  }
  rows.push([])
  rows.push(['楼层', '面积覆盖率', '房间达标率', '达标房间', p.difference?'平均差值dB':'平均RSSI dBm', p.difference?'P5差值dB':'P5 dBm', '平均SNR', '干扰占比', '设备数'])
  for (const row of p.floors) {
    rows.push([row.name, p.difference ? '—' : analysisPercent(row.coverage),
      p.difference ? '—' : analysisPercent(row.roomPassRate),
      p.difference ? '—' : `${row.roomPassed}/${row.roomCount}`, numeric(row.avg),
      numeric(row.p5), numeric(row.snr), analysisPercent(row.interferenceRatio), row.apCount])
  }
  rows.push([])
  rows.push(['信道冲突类型', '设备 A', '设备 B', '重叠MHz', '到 A 信号dBm'])
  for (const c of p.channelConflicts) {
    rows.push([c.remote ? '跨层' : '同层', c.a, c.b, c.overlap, numeric(c.atA)])
  }
  rows.push([])
  rows.push(['风险等级', '问题', '说明', '建议'])
  for (const issue of p.issues) rows.push([issue.severity, issue.title, issue.detail, issue.action])
  csv($('title').textContent + '-' + f.name + '-' + bands[b] + '-分析', rows)
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-analysis-tab]').forEach(btn => {
    btn.onclick = () => analysisSwitchTab(btn.dataset.analysisTab)
  })
  document.querySelectorAll('[data-room-sort]').forEach(btn => {
    btn.onclick = () => {
      const k = btn.dataset.roomSort
      analysisRoomSort.dir = analysisRoomSort.key === k ? -analysisRoomSort.dir : 1
      analysisRoomSort.key = k
      if (analysisData) analysisRenderRooms(analysisData)
    }
  })
  if ($('exportAnalysis')) $('exportAnalysis').onclick = analysisExportCsv
  $('diagnose').onclick=()=>switchPage('analysis','risks')
  if (analysisData) {
    analysisRenderOverview(analysisData)
    analysisRenderRooms(analysisData)
    analysisRenderDevices(analysisData)
    analysisRenderDeep(analysisData)
    analysisRenderRisks(analysisData)
  }
})

window.addEventListener('resize', () => {
  clearTimeout(analysisResizeTimer)
  analysisResizeTimer = setTimeout(() => {
    if (activePage === 'analysis' && analysisData && analysisTab === 'overview') analysisRenderOverview(analysisData)
  }, 120)
})
