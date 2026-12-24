// Credibility layer: how far a number can be trusted, and where it came from.
;(() => {
  const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n }
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// Reuse the evaluator across pointer events (including the kriging matrix).
  let measure,tx,tipTimer
  function cursor(p,e) {
    const tip=$('mapTip')
    clearTimeout(tipTimer)
    tip.hidden=true
    const xy = p && f.scale ? `X ${(p[0]*f.scale).toFixed(2)} m　Y ${(p[1]*f.scale).toFixed(2)} m`:'X —　Y —'
    const diff=$('source').selectedIndex===2
    const values=p&&measure&&measure(...p)
    const best=values && $('source').selectedIndex===0 ? strongestAp(f,band(),...p,tx) : null
    const unit=diff?'dB':'dBm'
    const ap=best?`${best.label} · CH ${best.channel}`:''
    $('readout').textContent=xy+(values?`　${diff?'Δ ':''}RSSI ${values[0].toFixed(1)} ${unit}　${diff?'Δ ':''}SNR ${values[4].toFixed(1)} dB　${ap}`:'　RSSI —　SNR —')
    if (!values || !e || sampling || mode || e.pointerType==='touch')return
    const stage=$('stage').getBoundingClientRect(),x=e.clientX-stage.left,y=e.clientY-stage.top
    tipTimer=setTimeout(()=>{
      const area=f.rooms.find(r=>inside(r,...p))
      tip.innerHTML=`<strong>${escapeText(area?.[4]||f.name)}</strong><b>${diff?'Δ ':''}${values[0].toFixed(1)} ${unit}</b>
        <span>${diff?'Δ ':''}SNR ${values[4].toFixed(1)} dB　${diff?'Δ ':''}SINR ${values[5].toFixed(1)} dB</span>
        ${best?`<span>${escapeText(ap)} / ${best.width} MHz</span>`:''}`
      tip.hidden=false
      tip.style.left=Math.max(4,x+tip.offsetWidth+20>stage.width?x-tip.offsetWidth-14:x+15)+'px'
      tip.style.top=Math.max(4,y+tip.offsetHeight+20>stage.height?y-tip.offsetHeight-12:y+14)+'px'
    },280)
  }
  readout=cursor
  canvas.addEventListener('pointerleave',()=>cursor())
  canvas.addEventListener('pointerdown',()=>cursor())
  canvas.addEventListener('wheel',()=>cursor(),{passive:true})
  function refresh(){
    if (!f)return
    measure=f.scale&&evaluator(f,band(),$('source').selectedIndex)
    tx=f.scale&&transmittersFor(f,band())
    const c=lastCompute
    $('scaleLabel').textContent=c && f.scale?`网格 ${c.cols} × ${c.rows}　${(W/c.cols*f.scale).toFixed(2)} m`:''
    $('modelInfo').innerHTML=icon('info')+($('source').selectedIndex===0?'预测依据':'计算依据')
    cursor()
  }
  window.addEventListener('analysis:updated',refresh)
  // "计算依据" dialog, also reused by the PDF report.
  window.basisHtml = function (l, b) {
    const u = uncertainty(l, b), target = l.target ?? -67
    const table = (head, rows) => `<table class="report-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    const used = new Map()
    for (const w of l.w) {
      const q = used.get(w[4]) || { n: 0, len: 0, thick: 0, loss: 0, overrides: 0 }
      q.n++; q.loss+=wallLoss(w,b); q.overrides+=Number(!!w[6]); q.thick += w[5] || 0; q.len += Math.hypot(w[2] - w[0], w[3] - w[1]) * (l.scale || 0); used.set(w[4], q)
    }
    const walls = [...used].map(([m, q]) => [esc(materials[m][0]), q.n, q.len.toFixed(1) + ' m', (q.thick / q.n).toFixed(0) + ' cm',
      (q.loss/q.n).toFixed(1)+' dB'+(q.overrides?'（含 '+q.overrides+' 段自定义）':'')])
    const samples = (l.samples || []).filter(r => !r.sim && r.band===b && (!l.ssid||l.ssid===r.ssid)).length
    const check = (ok, name, state) => [ok ? '<em class="ok">✓ 已具备</em>' : '<em class="todo">! 待完善</em>', name, state]
    return `<h3>预测模型</h3>
      <p class="formula">RSSI = P<sub>发</sub> + G<sub>发</sub> + G<sub>收</sub> − [ 20·log₁₀f<sub>MHz</sub> − 27.55 + 10·n·log₁₀d<sub>m</sub> + ΣL<sub>墙</sub> + ΣL<sub>楼板</sub> ]</p>
      <p>沿直线路径累加接收层的穿墙衰减，跨层信号另计楼板损耗。壁挂定向设备按朝向修正。除仅计算本层外，纳入上下各两层的已启用设备。图像平滑只用于显示，覆盖率与指针读数采用原始值。</p>
      ${table(['参数', '取值'], [
        ['路径损耗指数 n', l.exp ?? 2.2], ['接收高度 / 层高', `${l.receiver ?? 1.2} m / ${l.height ?? 3} m`],
        ['噪声系数', `${l.noise ?? 7} dB`], ['达标条件', `RSSI ≥ ${target} dBm 且 SNR ≥ ${l.snr ?? 25} dB`],
        ['同频侦听门限 (CCA)', `${l.cca ?? -82} dBm`], ['楼板衰减', `${l.slab ?? 15} dB`]])}
      <h3>本层墙体衰减（${bands[b]}）</h3>
      ${walls.length ? table(['材料', '段数', '总长', '平均厚度', '平均单次穿透损耗'], walls) : '<p>本层未标注墙体。</p>'}
      <p class="hint">默认损耗取自 Ondalux Heatmap 材料表。表中为按实际厚度折算后的平均值，已包含手动设置的三频损耗。</p>
      <h3>输入完整性</h3>
      ${table(['状态', '项目', '当前情况'], [
        check(!!l.scale, '图纸比例', l.scale ? `1 m = ${(1 / l.scale).toFixed(1)} px` : '未标定'),
        check(l.w.length > 0, '墙体与材料', `${l.w.length} 段，材料需对照现场确认`),
        check(l.a.length > 0, '路由器点位', `${l.a.length} 台，功率与信道需与实机一致`),
        check(l.rooms.length > 0, '统计房间', `${l.rooms.length} 间`),
        check(u.hasSurvey, '现场实测', u.hasSurvey ? `${u.n} 点，RMSE ${u.rmse.toFixed(1)} dB，平均偏差 ${u.bias.toFixed(1)} dB` : `${samples} 个样本，可比对 ${u.n} 点（满 10 点后采用实测 RMSE）`)])}
      <h3>结果的适用范围</h3>
      ${l===f&&lastCompute?.interval?'<p>当前频段按 ±'+u.margin.toFixed(1)+' dB 浮动测算，预测面积覆盖率范围 '+pct(lastCompute.interval[0])+' – '+pct(lastCompute.interval[1])+'。此范围仅用于敏感性分析。</p>':''}
      <ul>
        <li>敏感性分析采用 ±${u.margin.toFixed(0)} dB（${esc(u.basis)}）。${u.hasSurvey ? '' : '这是经验假设，不是本项目实测得到的统计量。'}</li>
        <li>模型未考虑家具、人员、金属吊顶、反射多径、外部 WiFi 和终端天线差异。</li>
        <li>本结果用于设备选点与方案比较，安装后仍需现场验收。</li>
      </ul>`
  }
  const dialog = el('dialog', 'basis', '<header><h2>计算依据与可信度</h2><button type="button">关闭</button></header><div></div>')
  document.body.append(dialog)
  dialog.querySelector('button').onclick = () => dialog.close()
  const open = () => { dialog.querySelector("header + div").innerHTML = basisHtml(f, band()); dialog.showModal() }
  $('basisLink').onclick = $('modelInfo').onclick = open
  refresh()
})()
