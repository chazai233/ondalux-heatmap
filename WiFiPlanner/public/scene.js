const make = tag => document.createElement(tag)

function errors(l, b) {
  const fn = evaluator(l, b, 0), rows = [], strongest = new Map()
  if (fn) for (const r of l.samples || []) {
    if (r.sim || r.band !== b || l.ssid && r.ssid !== l.ssid) continue
    const key = [r.x, r.y].join(',')
    if (!strongest.has(key) || strongest.get(key).rssi < r.rssi) strongest.set(key, r)
  }
  for (const r of strongest.values()) {
    const pred = fn(r.x, r.y)[0]
    rows.push([r.ssid, r.rssi, pred.toFixed(1), r.rssi - pred])
  }
  return rows
}

// Lay out the same physical A4 sheets for the preview and for print. Measure
// table rows with the real document fonts to handle long names on a new page.
class ReportBook {
  constructor(out, project) {
    this.out=out
    this.pages=[]
    this.project=project
    this.date=new Date().toLocaleDateString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'})
    this.source=$('source').value
    this.name=$('title').textContent
    out.replaceChildren()
  }
  sheet(title,continuation=false) {
    this.title=title
    const page=make('section'),n=this.pages.length+1
    const label=title+(continuation?'（续）':'')
    page.className='report-sheet'
    page.innerHTML=`<header><b>${escapeText(plannerName)}</b><span>${escapeText(this.name)}</span><em>${this.date}</em></header>
      <div class="report-body"><h2>${escapeText(label)}</h2></div>
      <footer><span>无线覆盖报告　 /　 ${escapeText(this.source)}</span><span class="pageNo"></span></footer>`
    page.querySelector('header b').prepend(printMark.cloneNode())
    this.out.append(page)
    this.body=page.querySelector('.report-body')
    this.pages.push({label,n,page})
  }
  full() {
    return this.body.scrollHeight>this.body.clientHeight+1
  }
  block(html,className='') {
    const el=make('div')
    el.className=className
    el.innerHTML=html
    this.body.append(el)
    if(this.full()){
      el.remove()
      this.sheet(this.title,true)
      this.body.append(el)
    }
    return el
  }
  table(title,head,rows,widths=[],empty='暂无记录'){
    let el,t
    const open=()=>{
      el=make('div');el.className='report-group'
      el.innerHTML=`${title?'<h3>'+escapeText(title)+'</h3>':''}
        <table class="report-table"><colgroup>${widths.map(w=>`<col style="width:${w}%">`).join('')}</colgroup>
        <thead><tr>${head.map(v=>`<th>${escapeText(v)}</th>`).join('')}</tr></thead><tbody></tbody></table>`
      t=el.querySelector('tbody')
      this.body.append(el)
    }
    open()
    for(const values of rows.length?rows:[[empty]]){
      const row=make('tr')
      for(const value of values){
        const cell=make('td')
        cell.textContent=value??'—'
        if(values.length===1)cell.colSpan=head.length
        row.append(cell)
      }
      t.append(row)
      if(this.full()){
        row.remove()
        if(!t.children.length)el.remove()
        this.sheet(this.title,true);open();t.append(row)
      }
    }
  }
  figures(items) {
    this.block(items.map(([title,value])=>`<div><small>${escapeText(title)}</small><strong>${escapeText(value)}</strong></div>`).join(''),'report-figures')
  }
  paragraph(text,highlight=false){
    this.block(`<p>${escapeText(text)}</p>`,highlight?'report-callout':'report-copy')
  }
  zonePreview(project){
    if(!project.current?.points?.length)return
    const study=zoneStudyData(project),{l,palette,captions,bad,ordered,ranked}=study
    const diff=project.difference,rows=(bad.length?bad:ordered.filter(r=>r.total)).slice(0,5)
    const title=diff?'绝对偏差分布':'覆盖分布'
    const list=rows.map(r=>`<li><b>${ranked.get(r.index)||'·'}</b><span>${escapeText(r.name)}</span><strong>${
      diff?analysisMetric(r.avg,1,'dB'):analysisPercent(r.coverage)}</strong></li>`).join('')
    const area=make('div')
    area.className='report-zone'
    area.innerHTML=`<canvas aria-label="${title}"></canvas><div>
      <strong>${title}　${bands[project.band]}</strong>
      <div class="zone-key">${captions.map((t,i)=>`<span><i style="background:${palette[i]}"></i>${t}</span>`).join('')}
      ${l.rooms.length?'<span><i></i>未纳入</span>':''}</div>
      ${rows.length?`<small>${diff?'房间平均偏差':bad.length?'未达标房间':'房间覆盖率'}${bad.length>5?'（前 5 间）':''}</small><ol>${list}</ol>`:
        `<small>按楼层轮廓统计　${project.current.all.total.toLocaleString('zh-CN')} 个采样点</small>`}
      </div>`
    const c=area.firstChild,u=Math.max(l.width/350,l.heightPx/172)
    c.width=Math.max(1,Math.round(l.width/u*3))
    c.height=Math.max(1,Math.round(l.heightPx/u*3))
    const pins=drawZonePlate(c,study,u,rows.length)
    drawZoneBadges(c.getContext('2d'),pins,u)
    this.body.append(area)
    // The numeric summary and tables take priority on a crowded cover.
    if(this.full())area.remove()
  }

  introduction(used,bandSet) {
    const p=this.project,c=p.current?.all,b=p.band
    this.sheet('无线覆盖报告')
    this.body.closest('section').classList.add('report-cover')
    this.block(`<div class="cover-strip"><span>${escapeText(this.name)}</span><strong>图册　${used.length} 层　/　${bandSet.map(i=>bands[i]).join(' · ')}</strong></div>`)
    this.block(`<h3>当前方案摘要　<span>${escapeText(f.name)}　/　${bands[b]}　/　${escapeText(this.source)}</span></h3>`)
    this.figures(p.difference?
      [['平均差值',analysisMetric(c?.avg,1,'dB')],['P5 差值',analysisMetric(c?.p5,1,'dB')],['独立比对位置',p.survey?.count||0],['实测 RMSE',analysisMetric(p.survey?.rmse,1,'dB')]]:
      [['面积覆盖率',analysisPercent(c?.coverage)],['房间达标率',analysisPercent(p.roomPass.rate)],['P5 边缘信号',analysisMetric(c?.p5,1,'dBm')],['方案评分',p.applicable?`${p.score} / 100`:'—']])
    const list=(p.current?.rooms||[]).filter(r=>r.coverage!=null && r.coverage<.9).sort((a,b)=>a.coverage-b.coverage)
    const verdict=!p.hasData?'当前没有可分析的网格，请先核对图纸比例、设备或勘测数据。':
      p.difference?'差值为实测插值减去规划预测，正值代表实测较强。差值视图不判定面积覆盖率。':
      `${p.grade}。${p.roomPass.total?`${p.roomPass.passed} / ${p.roomPass.total} 个房间达到 90% 覆盖要求。`:'本层未指定有效统计房间。'}${list.length?'优先复查'+list.slice(0,3).map(r=>`${r.name}（${analysisPercent(r.coverage)}）`).join('、')+'。':''}`
    this.paragraph(verdict,true)
    if(!p.difference){
      this.table('三频段对比 · '+f.name,['频段','面积覆盖率','房间达标率','平均 RSSI','P5 信号','启用设备'],
        p.bandRows.map(r=>[r.name,analysisPercent(r.coverage),analysisPercent(r.roomPass.rate),analysisMetric(r.avg,1,'dBm'),analysisMetric(r.p5,1,'dBm'),r.apCount+' 台']))
    }
    this.table('各层结果 · '+bands[b],['楼层',p.difference?'平均偏差':'面积覆盖率',p.difference?'P5 偏差':'房间达标率','统计房间','设备总数'],
      p.floors.filter(q=>used.includes(q.floor)).map(q=>[q.name,p.difference?analysisMetric(q.avg,1,'dB'):analysisPercent(q.coverage),
        p.difference?analysisMetric(q.p5,1,'dB'):analysisPercent(q.roomPassRate),q.roomCount,q.apCount]),[32,20,20,14,14])
    this.paragraph('图册采用各层当前的房间、墙体和传播参数。已框选房间时，面积覆盖率按房间并集计算。房间内至少 90% 的采样点同时满足信号和信噪比门限才计为达标。')
    this.paragraph('规划预测与插值结果用于方案比较。设备安装后需在实际的工位、会议室和边缘区域复测，再确定验收结论。')
    if(this.pages.length===1)this.zonePreview(p)
  }

  map(l,picture,b,layer) {
    const s=this.project.source,d=s===2,unit=d?'dB':'dBm'
    const sample=analysisSampleFloor(l,b,s),c=sample?.all
    const texture=make('canvas'),field=surface(l,b,s,layer,l.width,l.heightPx,texture)
    const label=$('layer').options[layer].text
    this.sheet(`${l.name}　/　${bands[b]}　/　${label}`)
    this.body.classList.add('report-map-body')
    this.figures([[d?'平均差值':'面积覆盖率',d?analysisMetric(c?.avg,1,'dB'):analysisPercent(c?.coverage)],
      [d?'中位差值':'平均 RSSI',analysisMetric(d?c?.median:c?.avg,1,unit)],['P5',analysisMetric(c?.p5,1,unit)],
      [d?'比对位置':'平均 SNR',d?errors(l,b).length:analysisMetric(c?.snr,1,'dB')]])
    const graphic=make('div')
    graphic.className='report-map'
    const flags={aps:true,walls:true,labels:true,samples:true,contours:true,dimensions:true,furniture:true}
    const canvas=drawPlate(make('canvas'),{floor:l,picture,field,texture,b,layer,source:s,width:950,density:2.3,maxHeight:554,
      flags,transparency:+$('opacity').value/100,footer:`${this.source}   /   ${labeledScale(l)}`})
    graphic.append(canvas)
    this.body.append(graphic)
    if(!sample?.hasData)this.paragraph(l.scale?'当前来源和频段无有效样本，图中仅展示平面布置。':'楼层尚未标定，暂不计算信号。',true)
    else this.paragraph(d?'偏差 = 实测插值 − 规划预测。单位为 dB，零值表示一致。':
       `RSSI ≥ ${l.target??-67} dBm，SNR ≥ ${l.snr??25} dB。${l.rooms.length?'统计轮廓内的房间并集':'统计楼层轮廓内区域'}，共 ${c.total.toLocaleString('zh-CN')} 个采样点。`)
    if(l.rooms.length)this.table('房间明细',d?['房间','面积 m²','平均差值 dB','最小差值 dB']:['房间','面积 m²','覆盖率','平均 dBm','最低 dBm','SNR dB','结论'],
      (sample?.rooms||[]).map(r=>d?[r.name,analysisNumber(r.area),analysisNumber(r.avg),analysisNumber(r.min)]:
        [r.name,analysisNumber(r.area),analysisPercent(r.coverage),analysisNumber(r.avg),analysisNumber(r.min),analysisNumber(r.snr),
          r.coverage==null?'—':r.coverage>=.9?'达标':'复查']),d?[]:[23,12,13,14,14,12,12])
  }

  equipment(used,bandSet) {
    this.sheet('设备与信道规划')
    this.paragraph('位置以各层底图左上角为原点，X 向右、Y 向下，坐标及安装高度单位为米。频段列依次列出主信道、带宽（MHz）和发射功率（dBm）。')
    for(const l of used){
      this.table(l.name,['设备','型号','X / Y','高度',...bandSet.map(b=>bands[b])],l.a.map((a,i)=>[
        'R'+(i+1),a[4]?.model||'通用',l.scale?`${analysisNumber(a[0]*l.scale)} / ${analysisNumber(a[1]*l.scale)}`:'—',analysisNumber(a[4]?.height),
        ...bandSet.map(b=>{const r=radio(a,b);return !r||r.off?'关闭':`${r.channel} / ${r.width} / ${r.power}`})]),
        [9,18,16,9,...bandSet.map(()=>48/bandSet.length)],'本层没有设备')
    }
    const p=this.project
    this.table(`信道调整建议 · ${f.name} / ${bands[p.band]}`,['设备','当前信道','建议信道','同层冲突','跨层冲突','服务面积','容量估算'],
      p.channelPlan.active.map(q=>[q.label,q.channel,q.recommended?.changed?q.recommended.channel:'保持',
        q.conflictWith.length-q.remoteConflicts,q.remoteConflicts,analysisMetric(q.servedArea,0,'m²'),analysisMetric(q.capacity.practical,0,'Mbps')]))
    this.paragraph(`当前规划理论合计 ${analysisMetric(p.totalCapacity,0,'Mbps')}。按标称物理速率、空间流、55% 效率及同频共享估算。实际吞吐还受并发终端、回程和现场干扰影响。部署前请核对当地信道许可和硬件支持。`,true)
  }
  risks() {
    const p=this.project
    this.sheet(`风险诊断　/　${f.name}　/　${bands[p.band]}`)
    this.table('检查项目',['等级','问题','说明','建议'],
      p.issues.map(q=>[({high:'高',medium:'中',low:'低',good:'通过'})[q.severity],q.title,q.detail,q.action]),[9,21,33,37])
    if(p.blindSpots.length)this.table('未达标点 · 最多 10 处',['房间','X / Y（m）','RSSI（dBm）','SNR（dB）','服务设备'],
      p.blindSpots.map(q=>[q.room,`${analysisNumber(q.xm,2)} / ${analysisNumber(q.ym,2)}`,analysisNumber(q.rssi),analysisNumber(q.snr),q.ap]))
    if(p.channelConflicts.length)this.table('信道冲突',['类型','设备 A','设备 B','重叠宽度','到 A 信号'],p.channelConflicts.map(q=>[q.remote?'跨层':'本层',q.a,q.b,q.overlap+' MHz',analysisMetric(q.atA,1,'dBm')]))
    this.paragraph('复测时保留终端型号、位置和采样时间。优先核对门口、边角与高并发工位，分别记录信号强度、漫游表现和实际吞吐。')
  }

  comparison() {
    const p=this.project
    if(referenceReason(p)||!p.hasData)return
    const before=refStats(p),after=p.current
    if(!before?.hasData)return
    this.sheet('设备方案对比　/　'+f.name+'　/　'+bands[p.band])
    this.paragraph(`基准记录于 ${new Date(f.reference.time).toLocaleString('zh-CN')}。仅替换本层设备，两个方案均按当前墙体、房间、传播参数和相邻楼层重新计算。`)
    this.figures([['基准覆盖率',analysisPercent(before.all.coverage)],['当前覆盖率',analysisPercent(after.all.coverage)],
      ['面积变化',differenceText(before.all.coverage,after.all.coverage,100,' 个百分点')],['P5 变化',differenceText(before.all.p5,after.all.p5,1,' dB')]])
    const a=before.all.interferenceRatio,b=after.all.interferenceRatio
    const delta=differenceText(a,b)
    const chart=this.block(`<div class="pair-rows">
      <div><strong>基准布置</strong>　${f.reference.devices.length} 台设备<canvas aria-label="基准方案信号强度"></canvas></div>
      <div><strong>当前布置</strong>　${f.a.length} 台设备<canvas aria-label="当前方案信号强度"></canvas></div>
      </div>
      <div class="pair-signal"><span>预测 RSSI</span>−85 <i></i> −45 dBm
      <strong>同频干扰占比　${analysisPercent(a)} → ${analysisPercent(b)}</strong>
      <b style="color:${b>a?'#ad470c':'#007568'}">${delta}</b></div>`,'report-pair')
    const [baseMap,nowMap]=chart.querySelectorAll('canvas')
    drawCompareMap(baseMap,f.reference.devices,true)
    drawCompareMap(nowMap,f.a,true)
    chart.querySelector('i').style.background='linear-gradient(90deg,'+colors.map(c=>'rgb('+c+')').join(',')+')'
    this.table('房间变化',['房间','基准覆盖率','当前覆盖率','变化（百分点）','平均变化 dB','最低变化 dB'],
      comparisonRows(before,after).map(r=>[r.name,analysisPercent(r.ref),analysisPercent(r.now),
        differenceText(r.ref,r.now,100,''),differenceText(r.avgBefore,r.avgAfter,1,''),differenceText(r.minBefore,r.minAfter,1,'')]),[21,16,16,17,15,15])
  }
  basis(l) {
    this.sheet('计算依据与适用范围　/　'+l.name)
    this.body.classList.add('report-basis-body')
    const wrap=make('div')
    wrap.innerHTML=basisHtml(l,this.project.band)
    for(const node of [...wrap.children]){
      if(node.tagName==='TABLE'){
        const rows=[...node.rows].map(row=>[...row.cells].map(cell=>cell.textContent))
        this.table('',rows.shift(),rows)
      }else this.block(node.outerHTML,'report-details')
    }
  }
  finish(){
    const outline=$('reportOutline')
    outline.replaceChildren()
    for(const {page,n,label} of this.pages){
      page.querySelector('.pageNo').textContent=`${String(n).padStart(2,'0')}　/　${this.pages.length}`
      const button=make('button')
      button.textContent=String(n).padStart(2,'0')+'　'+label
      button.title=label
      button.onclick=()=>{
        const box=$('reportPreview')
        box.scrollTop+=page.getBoundingClientRect().top-box.getBoundingClientRect().top-18
        // Several last pages can share the same scroll limit on narrow, tall screens.
        reportJump={index:n-1,top:box.scrollTop}
        reportPosition()
      }
      outline.append(button)
    }
  }
}
let reportRevision=0,reportZoom=false,reportJump=null
function reportPosition(){
  const box=$('reportPreview'),out=$('printout')
  if(!$('reportDialog').open||!box.contains(out)||!out.childElementCount)return
  const pageHeight=out.firstElementChild.getBoundingClientRect().height
  const mid=box.getBoundingClientRect().top+Math.min(box.clientHeight*.4,pageHeight*.4)
  let current=0
  for(let i=0;i<out.children.length;i++){
    if(out.children[i].getBoundingClientRect().top>mid)break
    current=i
  }
  if(reportJump&&Math.abs(box.scrollTop-reportJump.top)<1)current=reportJump.index
  else{
    reportJump=null
    if(box.scrollTop>0&&box.scrollTop+box.clientHeight>=box.scrollHeight-2)current=out.children.length-1
  }
  const active=$('reportOutline').children[current]
  if(!active||active.hasAttribute('aria-current'))return
  $('reportOutline').querySelector('[aria-current]')?.removeAttribute('aria-current')
  active.setAttribute('aria-current','page')
  $('reportIndex').textContent=(current+1)+' / '+out.childElementCount
  $('prevPage').disabled=current===0
  $('nextPage').disabled=current===out.childElementCount-1
  const side=$('reportOutline').parentElement, y=active.getBoundingClientRect(), r=side.getBoundingClientRect()
  if(y.top<r.top||y.bottom>r.bottom)side.scrollTop+=y.top-r.top-r.height*.4
}
function pageBy(step){
  const buttons=[...$('reportOutline').children]
  const current=buttons.findIndex(b=>b.hasAttribute('aria-current'))
  if(current>=0)buttons[current+step]?.click()
}
function sizePreview(){
  const box=$('reportPreview'),frame=$('reportFrame'),out=$('printout')
  if(!$('reportDialog').open||!frame?.contains(out))return
  // Scale the finished pages visually only. CSS zoom changes text wrapping and pagination.
  const actual=Math.max(1,out.offsetWidth)
  const scale=reportZoom?1:Math.min(1,Math.max(.1,(box.clientWidth-32)/actual))
  frame.style.width=Math.ceil(out.offsetWidth*scale)+'px'
  frame.style.height=Math.ceil(out.offsetHeight*scale)+'px'
  out.style.transform='scale('+scale+')'
  $('reportScale').disabled=box.clientWidth>=actual+32
  $('reportScale').textContent=reportZoom?'适应':Math.round(scale*100)+'%'
  $('reportScale').title=reportZoom?'适应窗口':'按原始尺寸查看'
  reportPosition()
}
$('reportPreview').onscroll=reportPosition
$('prevPage').onclick=()=>pageBy(-1)
$('nextPage').onclick=()=>pageBy(1)
$('reportScale').onclick=()=>{
  const cur=$('reportOutline').querySelector('[aria-current]')
  reportZoom=!reportZoom
  sizePreview()
  cur?.click()
}
async function report(preview=false) {
  const rev=++reportRevision,dialog=$('reportDialog'),out=$('printout'),root=$('reportPreview')
  const used=preview&&$('reportFloors').selectedIndex?[f]:floors.slice()
  const bandSet=preview&&$('reportBands').selectedIndex?[band()]:[0,1,2]
  const layer=$('layer').selectedIndex===3?0:$('layer').selectedIndex
  if(preview){
    if(!dialog.open)dialog.showModal()
    reportJump=null
    root.textContent='正在编排图册…'
    $('reportIndex').textContent='—'
    for(const button of ['prevPage','nextPage','reportScale','printReport'])$(button).disabled=true
    $('reportOutline').replaceChildren()
    $('reportContext').textContent=`${$('source').value} · ${$('layer').options[layer].text}。摘要和诊断以${f.name}的 ${bands[band()]} 为准。`
  }
  document.body.append(out)
  out.style.transform=''
  out.classList.add('composing')
  try{
    await document.fonts.ready
    if(rev!==reportRevision)return
    const book=new ReportBook(out,analysisData)
    book.introduction(used,bandSet)
    let i=0
    for(const l of used){
      let picture=l===f?img:null
      if(!picture&&l.img){picture=new Image();picture.src=l.img;await picture.decode()}
      for(const b of bandSet){
        if(preview){
          root.textContent=`正在生成图册　${++i} / ${used.length*bandSet.length}　${l.name} · ${bands[b]}`
          await new Promise(resolve=>setTimeout(resolve,10))
        }
        if(rev!==reportRevision)return
        book.map(l,picture,b,layer)
      }
    }
    book.equipment(used,bandSet)
    book.risks()
    book.comparison()
    used.forEach(l=>book.basis(l))
    book.finish()
    out.classList.remove('composing')
    if(preview){
      const frame=make('div')
      frame.id='reportFrame'
      frame.append(out)
      root.replaceChildren(frame)
      $('printReport').disabled=false
      root.scrollTop=root.scrollLeft=0
      sizePreview()
    }else window.print()
  }catch(error){
    if(rev!==reportRevision)return
    out.classList.remove('composing')
    if(!preview)throw error
    root.textContent='生成失败，请确认各层底图可读取，或将范围切换为当前楼层。'
    console.error(error)
  }
}
$('printReport').onclick=()=>window.print()
$('closeReport').onclick=()=>$('reportDialog').close()
$('reportDialog').onclose=()=>{
  reportRevision++
  const out=$('printout')
  out.classList.remove('composing')
  out.style.transform='';reportZoom=false
  document.body.append(out)
  out.replaceChildren()
}
$('reportFloors').onchange=$('reportBands').onchange=()=>report(true)
new ResizeObserver(sizePreview).observe($('reportPreview'))
window.addEventListener('beforeprint',()=>{
  if($('reportDialog').open&&$('reportFrame'))document.body.append($('printout'))
})
window.addEventListener('afterprint',()=>{
  if($('reportDialog').open&&$('reportFrame')){
    $('reportFrame').append($('printout'))
    sizePreview()
  }
})
