// A baseline stores the device layout only. Both alternatives are evaluated
// under the current walls/rooms and propagation conditions, at the same band.
let referenceCache
function validReference(l) {
  const base=l.reference
  return base && base.version===1 && [0,1,2].includes(base.band)
    && finiteRange(base.time,0,8640000000000000) && [base.width,base.height,base.scale].every(v=>Number.isFinite(v)&&v>0) &&
    finiteRange(base.target,-150,0) && finiteRange(base.snr,0,80) && Array.isArray(base.devices) &&
    base.devices.length>0 && base.devices.every(a=>validDevice(a)&&a[4])
}
function resetComparison(){referenceCache=null}
function referenceReason(p) {
  if (!validReference(f))return '当前楼层还没有对比基准'
  if (p.source!==0)return '请切换到规划预测后比较设备布置'
  const base=f.reference
  if (base.width!==W || base.height!==H || base.scale!==f.scale)return '底图尺寸或比例已变化，请重新设置基准'
  if (base.band!==p.band) return `该基准记录的是 ${bands[base.band]}，请切回对应频段`
  if (base.target!==threshold() || base.snr!==(f.snr??25))return '信号目标或信噪比门限已改变，请恢复原门限或重设基准'
  return ''
}
async function pinCurrent(){
  if (analysisData?.source!==0 || !analysisData.hasData || !f.a.some(a=>{const r=radio(a,band());return r&&!r.off})) {
    notifyUser('请在规划预测中启用本层设备后再设基准。')
    return
  }
  if (validReference(f) && !await confirmAction('更新这层的对比基准？','将用当前设备布置替换原有基准，其他楼层不会受影响。','更新基准')) return
  record()
  f.reference=referenceSnapshot(f,band())
  refreshComparisonBadge(analysisData)
  if(activePage==='compare')renderComparison(analysisData)
  notifyUser('已设为对比基准。调整路由器后，打开「对比」查看变化。')
}
$('pinPlan').onclick=()=>validReference(f)?switchPage('compare'):pinCurrent()
function refStats(p){
  if(referenceReason(p))return null
  if(referenceCache?.project===p && referenceCache.reference===f.reference)return referenceCache.current
  const current = analysisSampleFloor(f,band(),0,f.reference.devices)
  referenceCache={project:p,reference:f.reference,current}
  return current
}
function differenceText(before,after,mult=100,unit=' 个百分点'){
  if(!Number.isFinite(before)||!Number.isFinite(after))return '—'
  const delta=+((after-before)*mult).toFixed(1)
  return (delta>0?'+':'')+delta.toFixed(1)+unit
}
function refreshComparisonBadge(p) {
  const valid=validReference(f)
  const label=valid?'查看方案对比':'设为对比基准'
  $('pinPlan').querySelector('.btn-label').textContent=label
  $('pinPlan').setAttribute('aria-label',label)
  $('pinPlan').title=label
  $('pinPlan').disabled=!valid&&(p.source!==0||!p.hasData||!f.a.some(a=>{const r=radio(a,band());return r&&!r.off}))
  const before=refStats(p)?.all.coverage, after=p.current?.all.coverage
  const el=$('coverageDelta')
  el.textContent=Number.isFinite(before)&&Number.isFinite(after)?differenceText(before,after):''
  el.classList.toggle('down',after<before)
  el.title='相比本层基准'
}

function drawCompareMap(c,devices,compact=false) {
  const g=c.getContext('2d'), tmp=make('canvas')
  const result=surface(f,band(),0,0,W,H,tmp,false,devices)
  c.width=1480;c.height=clamp(Math.round(1480*H/W),240,1550)
  const scale=Math.min((c.width-40)/W,(c.height-40)/H)
  const x=(c.width-W*scale)/2,y=(c.height-H*scale)/2
  g.save()
  g.translate(x,y);g.scale(scale,scale)
  drawPlan(g,compact?Math.max(W/460,H/430):Math.max(W/795,H/850),null,{floor:{...f,a:devices},field:result,texture:tmp,transparency:.23,
    flags:{aps:true,walls:true,labels:!compact,contours:true,samples:false,dimensions:false,furniture:true}})
  g.restore()
  return {x,y,scale}
}

function compareMap(id,devices) {
  const c=$(id),{x,y,scale}=drawCompareMap(c,devices)
  const wrap=make('div'),marker=make('i')
  wrap.className='matched-map'
  marker.hidden=true;marker.className='match-pin'
  c.replaceWith(wrap);wrap.append(c,marker)
  return {c,marker,x,y,scale,eval:evaluator(f,band(),0,devices)}
}
function compareCursor(left,right,readout){
  const shape=geometryPath(f),g=left.c.getContext('2d')
  const reset=()=>{
    left.marker.hidden=right.marker.hidden=true
    readout.innerHTML=icon('locate')+' 在任一图上移动指针或轻触，比较同一位置的信号'
  }
  const move=(side,e)=>{
    const r=side.c.getBoundingClientRect()
    const u=(e.clientX-r.left)/r.width,v=(e.clientY-r.top)/r.height
    const x=(u*side.c.width-side.x)/side.scale,y=(v*side.c.height-side.y)/side.scale
    if(!g.isPointInPath(shape,x,y))return reset()
    for(const map of [left,right]){
      map.marker.hidden=false
      map.marker.style.left=u*100+'%'
      map.marker.style.top=v*100+'%'
    }
    const a=left.eval?.(x,y)?.[0],b=right.eval?.(x,y)?.[0]
    const room=f.rooms.find(r=>inside(r,x,y))?.[4]||'公共区域'
    readout.innerHTML=`${icon('locate')}<span>${escapeText(room)} · X ${(x*f.scale).toFixed(2)} / Y ${(y*f.scale).toFixed(2)} m</span>
      <b>${a?.toFixed(1)??'—'} → ${b?.toFixed(1)??'—'} dBm</b>
      <strong class="${b>a?'pass':b<a?'warn':''}">${differenceText(a,b,1,' dB')}</strong>`
  }
  for(const side of [left,right]){
    side.c.onpointermove=e=>move(side,e)
    side.c.onpointerdown=e=>move(side,e)
    side.c.onpointerleave=e=>{if(e.pointerType==='mouse')reset()}
  }
  reset()
}
function comparisonRows(before,after) {
  const rows=after.rooms.map((room,i)=>{
    const ref=before.rooms[i]
    return {i,name:room.name,ref:ref.coverage,now:room.coverage,delta:room.coverage!=null&&ref.coverage!=null?room.coverage-ref.coverage:null,
      avgBefore:ref.avg,avgAfter:room.avg,minBefore:ref.min,minAfter:room.min}
  })
  return rows.sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta) || a.now-b.now)
}
function exportComparison(rows,before,after){
  const ref=f.reference
  csv($('title').textContent+'-'+f.name+'-方案对比',[
    ['项目',$('title').textContent],['楼层',f.name],['频段',bands[band()]],['来源','规划预测'],
    ['基准记录',new Date(ref.time).toLocaleString('zh-CN')],['信号目标 dBm',threshold()],['最低 SNR dB',f.snr??25],
    ['对比范围','同一底图、房间、墙体、传播参数及其他楼层，比较本层设备配置'],
    ['方案','设备总数','面积覆盖率','平均 RSSI dBm','边缘 P5 dBm','同频干扰区域占比'],
    ...[before,after].map((v,i)=>[i?'当前':'基准',i?f.a.length:ref.devices.length,analysisPercent(v.all.coverage),
      analysisNumber(v.all.avg),analysisNumber(v.all.p5),analysisPercent(v.all.interferenceRatio)]),[],
    ['房间','基准覆盖率','当前覆盖率','变化（百分点）','平均 RSSI 变化 dB','最弱 RSSI 变化 dB'],
    ...rows.map(r=>[r.name,analysisPercent(r.ref),analysisPercent(r.now),
      differenceText(r.ref,r.now,100,''),differenceText(r.avgBefore,r.avgAfter,1,''),differenceText(r.minBefore,r.minAfter,1,'')]),
    [],['方案','设备','X 米','Y 米','本频段状态','主信道','功率 dBm','带宽 MHz','高度 m'],
    ...[ref.devices,f.a].flatMap((list,k)=>list.map((a,i)=>{
      const r=radio(a,band())
      return [k?'当前':'基准','R'+(i+1),+(a[0]*f.scale).toFixed(2),+(a[1]*f.scale).toFixed(2),r&&!r.off?'启用':'关闭',r?.channel,r?.power,r?.width,a[4].height]
    }))
  ])
}
function startComparison(p,root){
  const data=p.current, roomPass=p.roomPass
  const canOptimize=!!roomPass?.total&&f.a.some(a=>{const r=radio(a,p.band);return r&&!r.off&&!a[4].locked})
  root.innerHTML=`<article class="baseline-start">
    <section class="baseline-now">
      <header><h2>${escapeText(f.name)}</h2><span>当前方案　/　${bands[p.band]}</span></header>
      <div class="baseline-metrics">
        <div><span>面积覆盖率</span><b>${analysisPercent(data.all.coverage)}</b></div>
        <div><span>房间达标</span><b>${roomPass.total?roomPass.passed+' / '+roomPass.total:'—'}</b></div>
        <div><span>平均信号</span><b>${numberUnit(data.all.avg)}</b></div>
        <div><span>同频干扰占比</span><b>${analysisPercent(data.all.interferenceRatio)}</b></div>
      </div>
      <div class="baseline-picture"><canvas id="startingMap" aria-label="当前方案的预测信号强度图"></canvas></div>
      <div class="compare-scale">信号强度　−85 <i></i> −45 dBm</div>
    </section>
    <aside class="baseline-next">
      <div class="baseline-title">${icon('compare')}<h2>比较设备布置</h2></div>
      <p>把这 ${f.a.length} 台设备的点位和射频参数存为基准，调整后回到这里，核对各房间覆盖变化和本层同频干扰。</p>
      <button class="primary" id="newBaseline">${icon('flag')}保存基准并调整设备</button>
      ${canOptimize?`<section>
        <h3>预览优化布点</h3>
        <p>保留现有功率和信道，试算可移动设备的位置。确认应用时，系统会自动记录原方案。</p>
        <button id="previewFromCompare">${icon('locate')}试算设备位置</button>
      </section>`:''}
      <p class="compare-footnote">${icon('info')}<span>两套方案采用相同的墙体和传播参数。当前门限为 ${threshold()} dBm，SNR ≥ ${f.snr??25} dB。</span></p>
      <button class="bare" id="compareReturn">返回规划工作台 ${icon('arrow')}</button>
    </aside>
  </article>`
  compareMap('startingMap',f.a)
  root.querySelector('.compare-scale i').style.background='linear-gradient(90deg,'+colors.map(c=>'rgb('+c+')').join(',')+')'
  $('compareReturn').onclick=resumePlanning
  $('newBaseline').onclick=async()=>{
    await pinCurrent()
    if(validReference(f)){switchPage('plan');tool(0)}
  }
  if(canOptimize)$('previewFromCompare').onclick=previewOptimization
}

function renderComparison(p) {
  const root=$('comparePage'), why=referenceReason(p),base=f.reference
  const note='仅比较本层设备布置及射频参数。两套方案均按当前墙体、房间、其他楼层和传播参数重新计算。'
  const hasSignal=p.hasData && f.scale>0 && f.a.some(a=>{const r=radio(a,p.band);return r&&!r.off})
  if(!validReference(f)&&p.source===0&&hasSignal)return startComparison(p,root)
  if(why) {
    const canReturn=validReference(f)&&(p.source!==0||base.band!==p.band)
    const gates=validReference(f)&&!canReturn&&base.width===W&&base.height===H&&base.scale===f.scale&&
      (base.target!==threshold()||base.snr!==(f.snr??25))
    const needSignal=!canReturn&&p.source===0&&!hasSignal
    root.innerHTML=`<div class="compare-empty">${icon('compare')}<h2>${escapeText(why)}</h2>
      <p>${needSignal?'请先在规划工作台标定底图，并为本层添加至少一台启用当前频段的路由器。':'保存本层设备布置，调整点位、功率或信道后，可并排查看两张信号图和每间房的覆盖变化。'}</p>
      <div><button id="compareReturn">返回规划</button>${gates?`<button id="restoreTargets">恢复门限 ${base.target} dBm / ${base.snr} dB</button>`:''}<button id="newBaseline" class="primary">${canReturn?'查看基准频段':p.source!==0?'切换规划预测':'设为对比基准'}</button></div></div>`
    if(gates)$('restoreTargets').onclick=()=>{
      record();f.target=base.target;f.snr=base.snr;$('target').value=base.target;syncFloor();render()
      notifyUser('已恢复基准使用的信号和信噪比门限，可撤销。')
    }
    $('newBaseline').hidden=needSignal
    $('newBaseline').onclick=()=>{
      if(canReturn||p.source!==0) {
        $('source').selectedIndex=0
        if(canReturn){$('band').selectedIndex=base.band;$('band').onchange()}
        else render()
      } else pinCurrent()
    }
    $('compareReturn').onclick=resumePlanning
    return
  }
  const before=refStats(p),after=p.current,rows=comparisonRows(before,after)
  const metric=(label,a,b,mult=100,unit=' 个百分点',inverse=false)=>{
    const sign=Number.isFinite(b)&&Number.isFinite(a)?Math.sign(Math.round((b-a)*mult*10))*(inverse?-1:1):0
    return `<div><span>${label}</span><strong class="${sign>0?'pass':sign<0?'warn':''}">${differenceText(a,b,mult,unit)}</strong></div>`
  }
  const plate=(id,title,data,count)=>`<article class="compare-plate"><header><h3>${title}</h3><span>${count} 台设备</span>
    <b>${analysisPercent(data.all.coverage)}</b></header><canvas id="${id}" aria-label="${title}预测信号图"></canvas></article>`
  root.innerHTML=`<div class="compare-tools"><h2>设备方案对比</h2><span>基准记录于 ${new Date(base.time).toLocaleString('zh-CN')}</span>
    <span class="spacer"></span><button id="updateRef">更新基准</button><button id="restoreRef">还原基准设备</button>
    <button id="compareExport" class="secondary">${icon('export')}导出对比 CSV</button></div>
    <p class="table-meta">${note}</p>
    <div class="compare-gains">${metric('面积覆盖率',before.all.coverage,after.all.coverage)}
      ${metric('平均 RSSI',before.all.avg,after.all.avg,1,' dB')}
      ${metric('P5 边缘信号',before.all.p5,after.all.p5,1,' dB')}
      ${metric('同频干扰占比',before.all.interferenceRatio,after.all.interferenceRatio,100,' 个百分点',true)}</div>
    <div class="compare-plates">${plate('refMap','基准方案',before,base.devices.length)}${plate('nowMap','当前方案',after,f.a.length)}</div>
    <div class="comparison-pointer" id="compareReadout"></div>
    <div class="compare-scale">信号强度　−85 <i></i> −45 dBm　·　达标条件 ≥ ${threshold()} dBm，SNR ≥ ${f.snr??25} dB</div>
    <section class="analysis-block"><h3>逐房间变化</h3><div class="table-wrap"><table class="data-table" id="compareTable">
    ${analysisTable(['房间','基准覆盖率','当前覆盖率','覆盖率变化','平均信号变化','最弱信号变化',''],
    rows.map(r=>`<tr tabindex="0" data-index="${r.i}"><td>${escapeText(r.name)}</td><td>${analysisPercent(r.ref)}</td><td>${analysisPercent(r.now)}</td>
      <td class="${r.delta>0?'pass':r.delta<0?'warn':''}">${differenceText(r.ref,r.now)}</td>
      <td>${differenceText(r.avgBefore,r.avgAfter,1,' dB')}</td><td>${differenceText(r.minBefore,r.minAfter,1,' dB')}</td><td>${icon('locate')} 定位</td></tr>`),'请先框选统计房间。')}
    </table></div></section>`
  compareCursor(compareMap('refMap',base.devices),compareMap('nowMap',f.a),$('compareReadout'))
  one('.compare-scale i').style.background='linear-gradient(90deg,'+colors.map(c=>'rgb('+c+')').join(',')+')'
  each('#compareTable [data-index]',row=>{
    row.onclick=()=>navigateTo(f.rooms[+row.dataset.index])
    row.onkeydown=e=>{if(e.key==='Enter')row.click()}
  })
  $('updateRef').onclick=pinCurrent
  $('restoreRef').disabled=JSON.stringify(f.a)===JSON.stringify(base.devices)
  $('restoreRef').onclick=async()=>{
    if(!await confirmAction('还原基准设备？','将恢复基准中的点位和全部频段配置。保留现有墙体、房间和勘测记录，可撤销。','还原设备'))return
    record();f.a=structuredClone(base.devices);tool(0);render()
    notifyUser('已还原基准设备，可按 Ctrl+Z 撤销')
  }
  $('compareExport').onclick=()=>exportComparison(rows,before,after)
}

// Shortlist deterministic indoor candidates on a subset of the existing RF
// grid. Re-evaluate the result with the full mesh before offering to apply it.
async function proposeLayout(floor,b,before,progress){
  const devices=structuredClone(floor.a)
  const tx=transmittersFor(floor,b,devices)
  const local=tx.filter(t=>t.floor===floor&&!t.a[4].locked)
  const limit=+$('optLimit').value||Infinity
  const guarded=$('optGuard').checked?before.rooms.flatMap((r,i)=>r.coverage>=.9?[i]:[]):[]
  const target=floor.target??-67
  const required=t=>Math.max(target,(floor.snr??25)+noiseFloor(floor,t.r.width))
  const goal=tx.map(required)
  const stride=Math.max(1,Math.ceil(before.points.length/960))
  const points=before.points.filter((_,i)=>i%stride===0)
  const protectedSamples=guarded.map(i=>{
    const indices=points.flatMap((p,j)=>inside(floor.rooms[i],p.x,p.y)?[j]:[])
    const min=Math.min(Math.ceil(.9*indices.length),indices.filter(j=>points[j].ok).length)
    return {indices,min}
  })
  const values=t=>Float64Array.from(points,p=>strength(floor,t,b,p.x,p.y))
  const predictions=tx.map(values)
  const candidates=[]
  const path=geometryPath(floor)
  const hit=make('canvas').getContext('2d')
  const available=p=>hit.isPointInPath(path,...p)&&floor.w.every(w=>segmentDist(p,w)*floor.scale>.16)
  const rooms=floor.rooms.map((r,i)=>({r,coverage:before.rooms[i]?.coverage??1})).sort((a,b)=>a.coverage-b.coverage)
  for(const {r:[x,y,a,c]} of rooms){
    for(const [u,v] of [[.5,.5],[.22,.25],[.78,.25],[.22,.75],[.78,.75]]){
      const p=[x+(a-x)*u,y+(c-y)*v]
      if(available(p))candidates.push(p)
    }
    if(candidates.length>=160)break
  }
  for(const [index,t] of local.entries()){
    if(!await progress(index,local.length))return null
    const pos=tx.indexOf(t),a=t.a,other=new Float64Array(points.length).fill(-Infinity)
    const pass=new Uint8Array(points.length)
    for(let k=0;k<tx.length;k++){
      if(k===pos)continue
      for(let n=0;n<other.length;n++){
        const v=predictions[k][n]
        if(v>other[n]){other[n]=v;pass[n]=+(v>=goal[k])}
      }
    }
    const score=vs=>{
      let ok=0
      for(let n=0;n<vs.length;n++)ok+=vs[n]>other[n]?+(vs[n]>=goal[pos]):pass[n]
      for(const {indices,min} of protectedSamples){
        let nPass=0
        for(const n of indices)nPass+=vs[n]>other[n]?+(vs[n]>=goal[pos]):pass[n]
        if(nPass<min)return -1
      }
      return ok
    }
    const nearby=[]
    for(const radius of new Set([Math.min(limit,.75),Math.min(limit,1.5),Math.min(limit,3.5)]))for(let j=0;j<8;j++){
      const angle=Math.PI*j/4
      const p=[a[0]+Math.cos(angle)*radius/floor.scale,a[1]+Math.sin(angle)*radius/floor.scale]
      if(available(p)&&floor.rooms.some(r=>inside(r,...p)))nearby.push(p)
    }
    let best=score(predictions[pos]),move=null
    for(const p of [...candidates,...nearby].sort((u,v)=>distance(u,a)-distance(v,a))){
      if(distance(p,a)*floor.scale>limit+1e-6||devices.some(q=>q!==a&&distance(p,q)*floor.scale<1))continue
      const vs=values({...t,x:p[0],y:p[1]}),ok=score(vs)
      if(ok>best){best=ok;move={p,vs}}
    }
    if(move){
      const [x,y]=a
      a[0]=move.p[0];a[1]=move.p[1]
      if(guarded.length){
        const verified=analysisSampleFloor(floor,b,0,devices)
        if(guarded.some(i=>verified.rooms[i].coverage<.9)){
          a[0]=x;a[1]=y
          continue
        }
      }
      predictions[pos]=move.vs
    }
  }
  if(!await progress(local.length,local.length))return null
  return devices
}

function referenceSnapshot(l,b){
  return {version:1,time:Date.now(),width:l.width,height:l.heightPx,scale:l.scale,band:b,
    target:l.target??-67,snr:l.snr??25,devices:structuredClone(l.a)}
}
function changedDevices(before,after,l){
  return after.flatMap((a,i)=>{
    const prev=before[i]
    if(!prev||distance(a,prev)<.001)return []
    const xy=p=>(p[0]*l.scale).toFixed(2)+' / '+(p[1]*l.scale).toFixed(2)
    const room=p=>l.rooms.find(r=>inside(r,p[0],p[1]))?.[4]||'公共区域'
    return [{name:'R'+(i+1),from:xy(prev),to:xy(a),fromRoom:room(prev),toRoom:room(a),distance:distance(a,prev)*l.scale}]
  })
}

async function previewOptimization(){
  const l=f,b=band(),before=analysisSampleFloor(l,b,0)
  if(!l.scale||!l.rooms.length||!before?.hasData||!l.a.some(a=>{const r=radio(a,b);return r&&!r.off}))
    return notifyUser('请先标定、框选统计房间并在当前频段启用本层设备。')
  const d=$('optimize'),root=$('optBody')
  root.innerHTML=`<div class="opt-progress"><h3>正在比较候选位置</h3><progress id="optProgress"></progress>
    <p>按当前频段的信号门限与 SNR 筛选，保留现有信道和功率。</p></div>`
  $('optDetails').textContent=l.name+' · '+bands[b]+' · 规划预测'
  $('optApply').disabled=true
  $('optCancel').textContent='取消'
  $('optMessage').textContent='仅计算建议，尚未更改项目'
  $('optCancel').onclick=()=>d.close()
  const id=Symbol()
  d.run=id
  if(!d.open)d.showModal()
  $('optFixed').textContent='位置已固定 '+l.a.filter(a=>a[4].locked).length+' / '+l.a.length+' 台'
  root.scrollTop=0
  const current=()=>d.open&&d.run===id&&f===l&&band()===b
  const progress=async(n,count)=>{
    if(!current())return false
    $('optProgress').max=count
    $('optProgress').value=n
    await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)))
    return current()
  }
  const devices=await proposeLayout(l,b,before,progress)
  if(!devices||!current())return
  const after=analysisSampleFloor(l,b,0,devices)
  const changes=changedDevices(l.a,devices,l)
  const rows=comparisonRows(before,after)
  const regressed=rows.filter(r=>r.delta<-.0005)
  const changed=rows.filter(r=>Math.abs(r.delta)>=.0005)
  const gain=after.all.coverage-before.all.coverage
  if(!changes.length||gain<.0005){
    $('optMessage').textContent='设备点位已保留'
    $('optApply').disabled=true
    $('optCancel').textContent='返回规划'
    root.innerHTML=`<div class="opt-progress">${icon('locate')}<h2>未找到明显改善覆盖率的位置</h2>
      <p>本层 ${bands[b]} 面积覆盖率为 ${analysisPercent(before.all.coverage)}。本次搜索未改变设备数量、功率或信道。可检查弱覆盖房间、固定设备或调大移动范围。</p></div>`
    return
  }
  const card=(id,title,stats)=>`<article class="compare-plate"><header><h3>${title}</h3><span>${analysisRoomPass(stats.rooms).passed} 间达标</span>
    <b>${analysisPercent(stats.all.coverage)}</b></header><canvas id="${id}" aria-label="${title}覆盖图"></canvas></article>`
  const table=(head,body)=>`<div class="table-wrap"><table class="data-table">${analysisTable(head,
    body.map(r=>'<tr>'+r.map(cell=>`<td>${escapeText(cell)}</td>`).join('')+'</tr>'),'没有发生明显变化的房间')}</table></div>`
  const saved=!!validReference(l)
  root.innerHTML=`<div class="proposal-metrics"><strong>面积覆盖率 ${differenceText(before.all.coverage,after.all.coverage)}</strong>
      <span>移动 ${changes.length} 台</span><span>同频干扰占比 ${differenceText(before.all.interferenceRatio,after.all.interferenceRatio)}</span>
      <b class="${regressed.length?'warn':'pass'}">${regressed.length} 间覆盖下降</b></div>
    <div class="compare-plates">${card('optBefore','当前布置',before)}${card('optAfter','建议布置',after)}</div>
    <div id="optReadout" class="comparison-pointer"></div>
    <h3>建议移动</h3>
    ${table(['设备','位置变化','原 X / Y (m)','建议 X / Y (m)','移动距离'],
     changes.map(a=>[a.name,a.fromRoom+' → '+a.toRoom,a.from,a.to,a.distance.toFixed(2)+' m']))}
    <h3>房间覆盖变化</h3>
    ${table(['统计房间','当前覆盖率','建议覆盖率','覆盖率变化','平均信号变化'],changed.sort((a,b)=>a.delta-b.delta).map(r=>[
      r.name,analysisPercent(r.ref),analysisPercent(r.now),differenceText(r.ref,r.now),differenceText(r.avgBefore,r.avgAfter,1,' dB')]))}
    <p class="opt-note">位置建议基于本层 ${bands[b]} 规划预测，未考虑网线、电源与安装限制。设备移动会同时改变其他频段的覆盖，应用后请逐频段复核。</p>`
  const left=compareMap('optBefore',l.a),right=compareMap('optAfter',devices)
  compareCursor(left,right,$('optReadout'))
  $('optMessage').textContent=saved?'保留现有对比基准，应用后可撤销':'原布置将存为本层对比基准，应用后可撤销'
  $('optApply').disabled=false
  $('optApply').onclick=()=>{
    if(!current())return
    record()
    if(!saved)l.reference=referenceSnapshot(l,b)
    l.a=devices
    d.close()
    $('source').selectedIndex=0;tool(0);render()
    notifyUser(`已移动 ${changes.length} 台路由器，面积覆盖率 ${analysisPercent(before.all.coverage)} → ${analysisPercent(after.all.coverage)}`)
  }
}
$('optGuard').onchange=$('optLimit').onchange=previewOptimization
