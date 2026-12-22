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

function analysisSampleFloor(l, b, source, dense = true) {
  if (!l.scale) return null
  const fn = evaluator(l, b, source)
  const tx = transmittersFor(l, b)
  const difference = source === 2
  if (!fn) {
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
  const step = dense
    ? Math.max(l.width / 125, l.heightPx / 90, .34 / l.scale)
    : Math.max(l.width / 72, l.heightPx / 54, .55 / l.scale)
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
  const cellArea = step * step * l.scale * l.scale
  for (let y = step / 2; y < l.heightPx; y += step) {
    for (let x = step / 2; x < l.width; x += step) {
      const ri = l.rooms.findIndex(r => inside(r, x, y))
      if (useRooms && ri < 0) continue
      let m, best = null
      if (source === 0) {
        const rows = tx.map(t => ({ ...t.r, v: strength(l, t, b, x, y), _t: t }))
        m = metrics(l, b, rows)
        for (const row of rows) if (!best || row.v > best.v) best = row
      } else {
        m = fn(x, y)
        if (source === 3) {
          for (const t of tx) {
            const v = strength(l, t, b, x, y)
            if (!best || v > best.v) best = { ...t.r, v, _t: t }
          }
        }
      }
      if (!m) continue
      const t = best?._t
      const remote = t && t.floorIndex !== floorIndex
      let ap = difference ? '实测减预测' : source === 1 ? '实测插值' : '—'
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
      if (ri >= 0) {
        const room = rooms[ri]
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
  return { floor: l, hasData: true, source, difference, points, rooms: roomSummaries, all: summary, step, cellArea }
}

function m4(m) { return m[4] }

// Primary channels that fit the requested width. 5 GHz / 6 GHz channel
// numbers step by 5 MHz, so an aligned block starts every width/5 channels.
function analysisChannelChoices(b, width) {
  if (b === 0) return width > 20 ? [1, 5, 9, 13] : [1, 6, 11]
  const all = channels[b] || []
  const base = b === 2 ? 1 : 36
  const step = Math.max(4, Math.round(width / 5))
  const aligned = all.filter(c => (c - base) % step === 0)
  return aligned.length ? aligned : all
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
    let best = item.channel, bestCost = Infinity
    for (const channel of choices) {
      const cost = analysisChannelCost(l, b, item, channel, planned, remote, i)
      if (cost < bestCost - 1e-9) { bestCost = cost; best = channel }
    }
    const currentCost = analysisChannelCost(l, b, item, item.channel, planned, remote, i)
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
    if (q === l || !q.scale) continue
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
      const atOther = analysisSignalAt(l, b, other.ap, item.ap[0], item.ap[1])
      const atItem = analysisSignalAt(l, b, item.ap, other.ap[0], other.ap[1])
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
    push('high', '没有可分析的数据', '当前楼层尚未标定，或当前来源没有可用路由器 / 实测样本。', '先完成图纸标定，再放置路由器或导入勘测数据。')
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
          `共 ${survey.count} 个校准位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}，平均偏差 ${analysisMetric(survey.bias, 1, 'dB')}。`,
          '核对比例标定、墙体材质与厚度、楼板损耗及设备实际发射功率，再重新采样。')
      } else if (survey.rmse > 5) {
        push('medium', '实测与预测存在中等偏差',
          `共 ${survey.count} 个校准位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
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
        `共 ${survey.count} 个校准位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
        '先校准比例、墙体材质与厚度，再复核设备功率和安装高度。')
    } else if (survey.rmse > 5) {
      push('medium', '模型与现场样本存在偏差',
        `共 ${survey.count} 个校准位置，RMSE ${analysisMetric(survey.rmse, 1, 'dB')}。`,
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
  const current = analysisSampleFloor(f, b, source, true)
  const predicted = source === 0 || source === 3 ? current : analysisSampleFloor(f, b, 0, false)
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
  const recommended = channelPlan.active.filter(item => item.recommended?.changed)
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
  const targetValue = f.target ?? -67
  const blind = !difference && current?.points
    ? current.points.filter(p => p.rssi < targetValue).sort((a, b2) => a.rssi - b2.rssi)
    : []
  const blindSpots = blind.slice(0, 10).map(p => ({
    xm: p.x * f.scale, ym: p.y * f.scale, rssi: p.rssi, ap: p.ap,
    room: f.rooms[p.ri]?.[4] || '未分配房间'
  }))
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
  if (project.applicable && highIssues && project.grade === '优秀') {
    project.grade = '良好'
    project.gradeKey = 'ok'
  }
  return project
}

function analysisBar(value, max = 100, tone = '') {
  const width = clamp((value / max) * 100, 0, 100)
  return `<span class="metric-bar ${tone}"><i style="width:${width}%"></i></span>`
}

function analysisRenderOverview(project) {
  const cur = project.current
  const target = f.target ?? -67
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
      ['面积覆盖率', analysisPercent(cur?.all.coverage), f.rooms.length ? f.rooms.length + ' 个统计房间' : '整张底图'],
      ['房间达标率', analysisPercent(project.roomPass?.rate), `${project.roomPass?.passed || 0} / ${project.roomPass?.total || 0} 间 ≥ 90%`],
      ['平均 RSSI', analysisMetric(cur?.all.avg, 1, 'dBm'), '目标 ≥ ' + target + ' dBm'],
      ['P5 边缘信号', analysisMetric(cur?.all.p5, 1, 'dBm'), '5% 最弱采样点'],
      ['平均 SNR', analysisMetric(cur?.all.snr, 1, 'dB'), '要求 ≥ ' + (f.snr ?? 25) + ' dB'],
      ['平均 SINR', analysisMetric(cur?.all.sinr, 1, 'dB'), '含同频干扰'],
      ['干扰区域占比', analysisPercent(cur?.all.interferenceRatio), '含跨层同频设备'],
      ['信道优化', project.recommended?.length ? project.recommended.length + ' 台' : '无需调整', project.recommended?.length ? '有更优信道可选' : '当前信道分配较优']
    ]
    summary.innerHTML = stats.map(([label, value, note]) =>
      `<div class="analysis-stat"><span>${label}</span><b>${value}</b><small>${note}</small></div>`).join('')
  }
  const histogram = $('rssiHistogram')
  if (histogram) {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const width = Math.max(320, histogram.clientWidth || 420), height = 270
    histogram.style.height = height + 'px'
    histogram.width = width * dpr
    histogram.height = height * dpr
    const g = histogram.getContext('2d')
    g.scale(dpr, dpr)
    g.clearRect(0, 0, width, height)
    const bins = 18, min = project.difference ? -20 : -90, max = project.difference ? 20 : -36
    const counts = new Array(bins).fill(0)
    for (const p of cur?.points || []) {
      const i = clamp(Math.floor((p.rssi - min) / (max - min) * bins), 0, bins - 1)
      counts[i]++
    }
    const peak = Math.max(1, ...counts)
    const left = 40, bottom = 22, plotW = width - left - 10, plotH = height - bottom - 8
    g.strokeStyle = '#e6edf3'; g.lineWidth = 1; g.fillStyle = '#708296'; g.font = '10px "Microsoft YaHei", sans-serif'; g.textAlign = 'right'
    for (let k = 1; k <= 4; k++) {
      const gy = height - bottom - plotH * k / 4
      g.beginPath(); g.moveTo(left, gy); g.lineTo(width - 10, gy); g.stroke()
      g.fillText(String(Math.round(peak * k / 4)), left - 4, gy + 3)
    }
    g.strokeStyle = '#b9c7d3'
    g.beginPath(); g.moveTo(left, 8); g.lineTo(left, height - bottom); g.lineTo(width - 10, height - bottom); g.stroke()
    g.fillStyle = '#708296'; g.font = '10px "Microsoft YaHei", sans-serif'; g.textAlign = 'right'
    for (let i = 0; i < bins; i++) {
      const x = left + plotW * i / bins
      const h = plotH * counts[i] / peak
      const v = min + (i + .5) * (max - min) / bins
      g.fillStyle = project.difference
        ? (Math.abs(v) <= 5 ? '#0b9687' : Math.abs(v) <= 10 ? '#e0a23d' : '#d85b67')
        : (v >= target ? '#0b9687' : v >= target - 7 ? '#e0a23d' : '#d85b67')
      g.globalAlpha = .86
      g.fillRect(x + 1, height - bottom - h, plotW / bins - 2, h)
      g.globalAlpha = 1
    }
    g.fillStyle = '#63768b'; g.textAlign = 'center'
    for (const v of project.difference ? [-20, -10, 0, 10, 20] : [-90, -75, -60, -45, -36]) {
      const x = left + plotW * (v - min) / (max - min)
      g.fillText(v + '', x, height - 6)
    }
    if (!project.difference) {
      const targetX = left + plotW * (target - min) / (max - min)
      g.strokeStyle = '#0e6f64'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(targetX, 8); g.lineTo(targetX, height - bottom); g.stroke(); g.setLineDash([])
      g.fillStyle = '#0e6f64'; g.textAlign = 'left'; g.fillText('目标 ' + target, targetX + 4, 15)
    } else {
      const zeroX = left + plotW * (0 - min) / (max - min)
      g.strokeStyle = '#0e6f64'; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(zeroX, 8); g.lineTo(zeroX, height - bottom); g.stroke(); g.setLineDash([])
    }
  }
  const comparison = $('floorComparison')
  if (comparison) {
    comparison.innerHTML = project.floors.map((row, i) => {
      const cov = row.coverage === null ? 0 : row.coverage * 100
      const tone = row.coverage === null ? 'muted' : row.coverage >= .9 ? 'good' : row.coverage >= .75 ? 'warn' : 'bad'
      const value = project.difference ? analysisMetric(row.avg, 1, 'dB') : analysisPercent(row.coverage)
      return `<button class="floor-compare ${row.floor === f ? 'active' : ''}" data-floor-index="${i}">
        <span class="floor-name">${analysisEscape(row.name)}</span>
        <span class="floor-value">${value}</span>
        ${project.difference ? '' : analysisBar(cov, 100, tone)}
        <small>${row.apCount} 台 · 平均 ${analysisMetric(row.avg, 1, 'dBm')}</small>
      </button>`
    }).join('')
    comparison.querySelectorAll('button').forEach(btn => {
      btn.onclick = () => { const row = project.floors[+btn.dataset.floorIndex]; if (row.floor !== f) show(row.floor) }
    })
  }
  const metrics = $('overviewMetrics')
  if (metrics) {
    const okPoints = cur?.points?.filter(p => p.ok).length || 0
    const total = cur?.all?.total || 0
    const below = cur?.points?.filter(p => p.rssi < target).length || 0
    metrics.innerHTML = `
      <div class="metric-row"><span>采样点</span><b>${total}</b><small>网格 ${analysisNumber(cur?.step ? cur.step * f.scale : 0, 2)} m</small></div>
      ${project.difference ? `
      <div class="metric-row"><span>偏差 ≤ 5 dB</span><b>${cur?.points?.filter(p => Math.abs(p.rssi) <= 5).length || 0}</b><small>${analysisPercent(total ? (cur?.points?.filter(p => Math.abs(p.rssi) <= 5).length || 0) / total : null)}</small></div>
      <div class="metric-row"><span>偏差 > 10 dB</span><b>${cur?.points?.filter(p => Math.abs(p.rssi) > 10).length || 0}</b><small>${analysisPercent(total ? (cur?.points?.filter(p => Math.abs(p.rssi) > 10).length || 0) / total : null)}</small></div>
      <div class="metric-row"><span>校准位置</span><b>${project.survey?.count || 0}</b><small>${project.survey ? 'RMSE ' + analysisMetric(project.survey.rmse, 1, 'dB') : '无匹配样本'}</small></div>` : `
      <div class="metric-row"><span>达标点</span><b>${okPoints}</b><small>${analysisPercent(total ? okPoints / total : null)}</small></div>
      <div class="metric-row"><span>低于目标</span><b>${below}</b><small>${analysisPercent(total ? below / total : null)}</small></div>
      <div class="metric-row"><span>SNR 不足</span><b>${cur?.all?.snrBad || 0}</b><small>${analysisPercent(cur?.all?.snrBadRatio)}</small></div>`}`
  }
  const verdict = $('analysisVerdict')
  if (verdict) {
    const high = project.issues.filter(i => i.severity === 'high').length
    const weakRooms = (cur?.rooms || []).filter(r => r.coverage !== null && r.coverage < .9)
    const recommended = project.recommended || []
    const headline = project.difference
      ? `模型校准视图：${cur?.all?.total || 0} 个采样点${project.survey ? `，RMSE ${analysisMetric(project.survey.rmse, 1, 'dB')}` : ''}`
      : !project.hasData ? '当前来源暂无可用数据'
      : `${project.grade} · 综合评分 ${project.score} 分 · 面积覆盖率 ${analysisPercent(cur?.all?.coverage)} · 房间达标率 ${analysisPercent(project.roomPass?.rate)}`
    const points = project.difference ? [
      project.survey ? `平均偏差 ${analysisMetric(project.survey.bias, 1, 'dB')}，MAE ${analysisMetric(project.survey.mae, 1, 'dB')}` : '暂无匹配的实测校准样本',
      '差值层用于核对模型，不参与方案评分'
    ] : [
      weakRooms.length ? `${weakRooms.length} 个房间低于 90% 目标` : '所有统计房间均达到 90% 目标',
      recommended.length ? `${recommended.length} 台设备有更优信道建议` : '当前信道分配无需调整',
      high ? `${high} 项高风险需优先处理` : '未发现高风险项'
    ]
    verdict.innerHTML = `<div class="verdict-main"><span class="verdict-badge grade-${project.gradeKey}">${analysisEscape(project.grade)}</span><strong>${analysisEscape(headline)}</strong></div>
      <div class="verdict-points">${points.map(p => `<span>${analysisEscape(p)}</span>`).join('')}</div>`
  }
}

function analysisRenderRooms(project) {
  const cur = project.current
  const body = $('roomTable')
  if (!body) return
  let rows = (cur?.rooms || []).map(r => ({ ...r }))
  const headers = ['房间', '面积', project.difference ? '平均差值' : '覆盖率', '平均 RSSI', '最弱 RSSI', '平均 SNR', '服务设备', '建议']
  if (!rows.length) {
    body.innerHTML = analysisTable(
      headers,
      [], '尚未框选房间。使用左侧「房间」工具框选后，这里会给出逐房间分析。')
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
    return `<tr data-room-name="${analysisEscape(r.name)}">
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
  body.querySelectorAll('tr[data-room-name]').forEach(tr => {
    tr.onclick = () => {
      const room = f.rooms.find(r => r[4] === tr.dataset.roomName)
      if (room) { tool(0); select(room) }
    }
  })
  const meta = $('roomTableMeta')
  if (meta) meta.textContent = `共 ${rows.length} 间 · 点击行可定位房间`
  document.querySelectorAll('[data-room-sort]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.roomSort === analysisRoomSort.key)
    btn.onclick = () => {
      const k = btn.dataset.roomSort
      analysisRoomSort.dir = analysisRoomSort.key === k ? -analysisRoomSort.dir : 1
      analysisRoomSort.key = k
      analysisRenderRooms(project)
    }
  })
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
        <div><span>信道优化建议</span><b>${changed.length ? changed.length + ' 台建议调整' : '当前分配较优'}</b></div>
        <p>${remote || local
          ? `检测到 ${local} 组同层重叠、${remote} 组跨层重叠。${changed.length ? '建议调整：' + changed.slice(0, 4).map(item => `${item.label} CH ${item.channel} → CH ${item.recommended.channel}`).join('、') + '。' : ''}`
          : '同层与相邻楼层未发现达到 CCA 阈值的同频重叠。'}</p>
      </div>`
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
      table.querySelectorAll('tr[data-ap-index]').forEach(tr => {
        tr.onclick = () => {
          const ap = f.a[+tr.dataset.apIndex]
          if (ap) { tool(0); select(ap) }
        }
      })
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
      <div><strong>${analysisEscape(issue.title)}</strong><p>${analysisEscape(issue.detail)}</p><small>建议：${analysisEscape(issue.action)}</small></div>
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
      bandTable.querySelectorAll('tr[data-band-index]').forEach(tr => {
        tr.onclick = () => {
          const index = +tr.dataset.bandIndex
          if (index === project.band) return
          $('band').selectedIndex = index
          $('band').onchange()
        }
      })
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
      <div class="metric-row"><span>校准位置</span><b>${project.survey?.count || 0}</b><small>同位置同时间最强实测</small></div>` : `
      <div class="metric-row"><span>覆盖达标点</span><b>${cur?.all?.ok || 0}</b><small>${analysisPercent(cur?.all?.coverage)}</small></div>
      <div class="metric-row"><span>弱覆盖盲点</span><b>${project.blindSpotCount || 0}</b><small>低于 ${target} dBm</small></div>
      <div class="metric-row"><span>信道冲突</span><b>${project.localConflictCount || 0} 同层 / ${project.remoteConflictCount || 0} 跨层</b><small>达到 CCA 阈值</small></div>
      <div class="metric-row"><span>统计口径</span><b>RSSI ≥ ${target} dBm</b><small>且 SNR ≥ ${f.snr ?? 25} dB · ${f.rooms.length ? '仅统计已框选房间' : '整张底图'}</small></div>`
  }
  const blind = $('blindSpotTable')
  if (blind) {
    const headers = ['#', '房间', '位置 X / Y (m)', '预测 RSSI', '服务设备']
    const rows = (project.blindSpots || []).map((p, i) => `<tr>
      <td>${i + 1}</td>
      <td>${analysisEscape(p.room)}</td>
      <td>${analysisNumber(p.xm, 1)} / ${analysisNumber(p.ym, 1)}</td>
      <td><span class="cell-badge ${p.rssi < (f.target ?? -67) - 7 ? 'bad' : 'warn'}">${analysisMetric(p.rssi, 1, 'dBm')}</span></td>
      <td>${analysisEscape(p.ap)}</td>
    </tr>`)
    blind.innerHTML = analysisTable(headers, rows, project.difference ? '差值视图不统计弱覆盖盲点。' : '当前没有低于目标值的采样点。')
    const meta = $('blindSpotMeta')
    if (meta) meta.textContent = project.blindSpotCount
      ? `共 ${project.blindSpotCount} 个采样点低于目标，已按信号从弱到强列出前 ${rows.length} 处。`
      : '所有采样点均达到 RSSI 目标。'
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

function analysisRenderInspector(project) {
  const el = $('inspectorAnalysis')
  if (!el) return
  const cur = project.current
  const rows = project.floors.slice(0, 6).map(row => `
    <div class="mini-floor-row"><span>${analysisEscape(row.name)}</span><b>${project.difference ? analysisMetric(row.avg, 1, 'dB') : analysisPercent(row.coverage)}</b>${project.difference ? '' : analysisBar((row.coverage || 0) * 100, 100, row.coverage >= .9 ? 'good' : row.coverage >= .75 ? 'warn' : 'bad')}</div>`).join('')
  const top = project.issues.slice(0, 3).map(i => `<li class="${i.severity}"><span>${i.severity === 'high' ? '高' : i.severity === 'medium' ? '中' : i.severity === 'good' ? '✓' : '低'}</span>${analysisEscape(i.title)}</li>`).join('')
  el.innerHTML = `
    <div class="inspector-score">
      <div class="score-ring grade-${project.gradeKey}"><b>${project.score ?? '—'}</b><span>${project.grade}</span></div>
      <div><strong>方案健康度</strong><p>${project.difference ? '差值层不参与方案评分' : '覆盖、边缘信号、SNR、干扰、信道与校准综合评分'}</p></div>
    </div>
    <div class="inspector-block"><h4>楼层对比</h4>${rows || '<p class="empty-cell">暂无已标定楼层</p>'}</div>
    <div class="inspector-block"><h4>当前层摘要</h4>
      <div class="mini-grid">
        <div><span>${project.difference ? '平均差值' : '平均 RSSI'}</span><b>${analysisNumber(cur?.all.avg)}${project.difference ? ' dB' : ''}</b></div>
        <div><span>${project.difference ? 'P5 差值' : 'P5 边缘'}</span><b>${analysisNumber(cur?.all.p5)}${project.difference ? ' dB' : ''}</b></div>
        <div><span>${project.difference ? '校准 RMSE' : '房间达标率'}</span><b>${project.difference ? analysisNumber(project.survey?.rmse) : analysisPercent(project.roomPass?.rate)}${project.difference ? ' dB' : ''}</b></div>
        <div><span>理论容量</span><b>${analysisNumber(project.totalCapacity, 0)}</b></div>
      </div>
    </div>
    <div class="inspector-block"><h4>优先处理</h4><ul class="mini-risks">${top || '<li class="good"><span>✓</span>暂无风险</li>'}</ul></div>`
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
  $('coverage').textContent = project.difference ? '—' : analysisPercent(cur?.all.coverage)
  $('stats').querySelectorAll('strong').forEach((el,i)=>{
    const coverage = cur?.rooms[i]?.coverage
    el.textContent = project.difference ? '—' : analysisPercent(coverage)
    el.classList.toggle('warn', !project.difference && Number.isFinite(coverage) && coverage < .9)
  })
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
        ? `实测减预测差值视图：${cur.all.total} 个采样点${project.survey ? '，RMSE ' + analysisMetric(project.survey.rmse, 1, 'dB') : '，暂无匹配校准点'}。`
        : `综合评分 ${project.score}/100（${project.grade}）。${weak ? weak + ' 个房间低于 90%' : '房间达标率满足 90%'}${high ? '，' + high + ' 项高风险待处理。' : '，未发现高风险。'}`
  }
  analysisRenderOverview(project)
  analysisRenderRooms(project)
  analysisRenderDevices(project)
  analysisRenderDeep(project)
  analysisRenderRisks(project)
  analysisRenderInspector(project)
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
    btn.classList.toggle('active', btn.dataset.analysisTab === name)
  })
  document.querySelectorAll('[data-analysis-panel]').forEach(panel => {
    panel.hidden = panel.dataset.analysisPanel !== name
  })
  if (name === 'overview' && analysisData) requestAnimationFrame(() => analysisRenderOverview(analysisData))
}

function analysisExportCsv() {
  if (!analysisData) renderAnalysis()
  const p = analysisData, b = p.band
  const rows = [
    ['方案分析导出'], ['项目', $('title').textContent], ['楼层', f.name], ['频段', bands[b]],
    ['数据来源', $('source')?.value || '规划预测'], ['导出时间', new Date().toLocaleString('zh-CN')],
    ['口径', '规划估算；容量为理论对比，不代表吞吐承诺'], [],
    ['楼层', '房间', '面积㎡', p.difference ? '平均差值dB' : '覆盖率', '平均RSSI', '最弱RSSI',
      p.difference ? 'P5差值dB' : '平均SNR', '服务设备']
  ]
  for (const r of p.current?.rooms || []) {
    rows.push([f.name, r.name, r.area.toFixed(1), p.difference ? analysisNumber(r.avg) : analysisPercent(r.coverage),
      analysisNumber(r.avg), analysisNumber(r.min), p.difference ? '—' : analysisNumber(r.snr),
      r.serving.map(([name]) => name).join(' / ')])
  }
  rows.push([])
  rows.push(['楼层', '设备', '型号', '房间', '当前信道', '建议信道', '带宽MHz', '功率dBm', '覆盖面积㎡', '同层冲突', '跨层冲突', '理论容量Mbps'])
  for (const item of p.channelPlan.active) {
    rows.push([f.name, item.label, item.meta.model, item.room, item.channel,
      item.recommended?.changed ? item.recommended.channel : '保持', item.width,
      item.power, item.servedArea.toFixed(0),
      item.conflictWith.filter(c => !c.remote).length, item.remoteConflicts,
      item.capacity.practical.toFixed(0)])
  }
  rows.push([])
  rows.push(['楼层', '面积覆盖率', '房间达标率', '达标房间', '平均RSSI', 'P5', '平均SNR', '干扰占比', '设备数'])
  for (const row of p.floors) {
    rows.push([row.name, p.difference ? '—' : analysisPercent(row.coverage),
      p.difference ? '—' : analysisPercent(row.roomPassRate),
      p.difference ? '—' : `${row.roomPassed}/${row.roomCount}`, analysisNumber(row.avg),
      analysisNumber(row.p5), analysisNumber(row.snr), analysisPercent(row.interferenceRatio), row.apCount])
  }
  rows.push([])
  rows.push(['信道冲突', '类型', '设备 A', '设备 B', '重叠MHz', '到本层信号dBm'])
  for (const c of p.channelConflicts) {
    rows.push([c.remote ? '跨层' : '同层', c.a, c.b, c.overlap, analysisNumber(c.atA, 0)])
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
  if ($('diagnose')) $('diagnose').onclick = () => {
    renderAnalysis()
    analysisSwitchTab('risks')
    if (typeof openInspector === 'function') openInspector('analysis')
    const panel = document.querySelector('.bottom-card')
    panel?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    $('note').textContent = '已更新方案诊断，详见下方「风险诊断」。'
  }
  if ($('analysisJump')) $('analysisJump').onclick = () => {
    analysisSwitchTab('risks')
    document.querySelector('.bottom-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  if (analysisData) {
    analysisRenderOverview(analysisData)
    analysisRenderRooms(analysisData)
    analysisRenderDevices(analysisData)
    analysisRenderDeep(analysisData)
    analysisRenderRisks(analysisData)
    analysisRenderInspector(analysisData)
  }
})

window.addEventListener('resize', () => {
  clearTimeout(analysisResizeTimer)
  analysisResizeTimer = setTimeout(() => {
    if (analysisData && analysisTab === 'overview') analysisRenderOverview(analysisData)
  }, 120)
})
