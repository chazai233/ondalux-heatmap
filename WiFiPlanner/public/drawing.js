// Map coordinates are always the original drawing pixels. The viewport,
// drawings in reports and exported plates share drawPlan().
const mapFlags = { labels:true, walls:true, aps:true, contours:true, samples:true, furniture:true, dimensions:true, grid:true }
const viewport2d = { x:0, y:0, scale:1, base:1, width:0, height:0 }
let originalOnly = false, locator = null, hoverItem = null
const fontUI = 'XinyuLatin,XinyuSC,"Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif'
function geometryPath(l) {
  const p = new Path2D()
  if (l.footprint?.length >= 3) {
    for (const [i, [x,y]] of l.footprint.entries()) i ? p.lineTo(x,y) : p.moveTo(x,y)
    p.closePath()
  } else p.rect(0, 0, l.width, l.heightPx)
  return p
}

function fit(reset = false, focus) {
  const stage = $('stage'), width = stage.clientWidth, height = stage.clientHeight
  if (!W || !H || !width || !height) return
  const v = viewport2d
  const left = mapFlags.dimensions && f.scale && width > 480 ? 40 : 10
  const top = mapFlags.dimensions && f.scale && height > 300 ? 30 : 11
  const pad = width > 720 ? 22 : 8
  v.base = Math.max(.0001, Math.min((width-left-pad*2)/W, (height-top-16)/H))
  v.width = width
  v.height = height
  v.scale = v.base * zoom
  if (zoom === 1 || reset) {
    v.x = (width + left - W*v.scale)/2
    v.y = (height + top - 6 - H*v.scale)/2
  }
  if (focus) {
    v.x = focus.cx - focus.x*v.scale
    v.y = focus.cy - focus.y*v.scale
  }
  const ratio = Math.min(Math.max(devicePixelRatio, 1.5), 8192/Math.max(width,height), Math.sqrt(18000000/(width*height)))
  const px = Math.max(1, Math.round(width*ratio)), py = Math.max(1, Math.round(height*ratio))
  if (canvas.width !== px) canvas.width = px
  if (canvas.height !== py) canvas.height = py
  $('zoom').textContent = Math.round(zoom*100)+'%'
  $('minus').disabled = zoom <= .5
  $('plus').disabled = zoom >= 16
  const meters = niceStep(74/v.scale*f.scale)
  $('mapScale').style.setProperty('--length', (f.scale ? meters/f.scale*v.scale : 0)+'px')
  $('mapScale').textContent = f.scale ? meters+' m' : ''
  $('mapScale').hidden = !f.scale
  paint()
}
function niceStep(value) {
  if (!Number.isFinite(value) || value <= 0) return 1
  const k = 10**Math.floor(Math.log10(value))
  return +([1,2,5,10].find(n => n*k >= value)*k).toPrecision(4)
}
function zoomAt(next, cx = viewport2d.width/2, cy = viewport2d.height/2) {
  const v = viewport2d, x = (cx-v.x)/v.scale, y = (cy-v.y)/v.scale
  zoom = clamp(next,.5,16)
  fit(false, {cx,cy,x,y})
}
function centerOn(item, box = false, magnify = false) {
  const [x,y,a,b] = item, v = viewport2d
  if (magnify) zoom = box
    ? clamp(Math.min(v.width/(a-x),v.height/(b-y))*.62/v.base,1,4) : Math.max(zoom,2)
  const tx = box ? (x+a)/2 : x, ty = box ? (y+b)/2 : y
  if (zoom > 1 || tx*v.scale+v.x < 0 || ty*v.scale+v.y < 0) {
    fit(false, {cx:v.width/2,cy:v.height/2,x:tx,y:ty})
  } else paint()
}
function paint(preview) {
  const v = viewport2d
  if (!W || !v.width) return
  ctx.setTransform(1,0,0,1,0,0)
  ctx.clearRect(0,0,canvas.width,canvas.height)
  ctx.scale(canvas.width/v.width,canvas.height/v.height)
  ctx.translate(v.x,v.y)
  ctx.scale(v.scale,v.scale)
  drawPlan(ctx,1/v.scale,preview,{interactive:true})
}

function line(g, [x,y,X,Y], color, width) {
  g.beginPath(); g.moveTo(x,y); g.lineTo(X,Y)
  g.strokeStyle = color; g.lineWidth = width; g.stroke()
}
function measureLines(g, l, u, dark) {
  if (!l.scale) return
  const w = l.width, h = l.heightPx, tone = dark ? '#a4b7c7' : '#657e90'
  g.save()
  g.font = '500 '+11.5*u+'px '+fontUI
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = tone
  function dimension(d) {
    const y = -18*u, label = +(d*l.scale).toFixed(2)+' m'
    const mid = d/2, half = g.measureText(label).width/2 + 8*u
    if (d < half*2+10*u) return
    line(g,[0,y,mid-half,y],tone+'b0',.8*u)
    line(g,[mid+half,y,d,y],tone+'b0',.8*u)
    for (const x of [0,d]) {
      line(g,[x,-4*u,x,y-5*u],tone+'97',.8*u)
      line(g,[x-3*u,y+3*u,x+3*u,y-3*u],tone,1*u)
    }
    g.fillText(label,mid,y)
  }
  dimension(w)
  g.translate(0,h); g.rotate(-Math.PI/2)
  dimension(h)
  g.restore()
}

// Marching squares. Join segment ends by shared edge index so that dashes
// are continuous even when a contour crosses hundreds of grid cells.
function contourPath(r, level, width, height) {
  const {values,cols,rows} = r, path = new Path2D()
  const edges = new Map(), corners = new Map(), cw = width/cols, ch = height/rows
  const cases = [[],[3,0],[0,1],[3,1],[1,2],[3,0,1,2],[0,2],[3,2],
    [3,2],[0,2],[0,1,3,2],[1,2],[3,1],[0,1],[3,0],[]]
  const join = (a,b) => {
    if (!edges.has(a)) edges.set(a,[])
    edges.get(a).push(b)
    if (!corners.has(a)) {
      const p = a>>1, vertical = a&1, q = p+(vertical ? cols : 1)
      const frac = (level-values[p])/(values[q]-values[p] || 1)
      corners.set(a,[(p%cols+.5+(vertical ? 0 : frac))*cw,(Math.floor(p/cols)+.5+(vertical ? frac : 0))*ch])
    }
  }
  for (let j=0;j<rows-1;j++) for (let i=0;i<cols-1;i++) {
    const p = j*cols+i, a = values[p], b = values[p+1], c = values[p+cols+1], d = values[p+cols]
    let code = (a>=level?1:0)|(b>=level?2:0)|(c>=level?4:0)|(d>=level?8:0)
    if (!code || code===15) continue
    if ((code===5 || code===10) && (a+b+c+d)/4 > level) code = 15-code
    const e = [2*p,2*p+3,2*(p+cols),2*p+1], pairs = cases[code]
    for (let k=0;k<pairs.length;k+=2) {
      const a = e[pairs[k]], b = e[pairs[k+1]]
      join(a,b); join(b,a)
    }
  }
  const trace = start => {
    path.moveTo(...corners.get(start))
    let prev = -1, pos = start
    while (edges.has(pos)) {
      const next = edges.get(pos).find(n => n!==prev)
      edges.delete(pos)
      if (next===undefined) return
      path.lineTo(...corners.get(next))
      prev = pos; pos = next
    }
  }
  for (const [k,row] of edges) if (row.length===1) trace(k)
  for (const k of edges.keys()) trace(k)
  return path
}
function drawContours(g, l, u, r) {
  if (!r?.cols || r.layer!==0 || r.source===2) return
  const t = l.target ?? -67
  if (!r.paths) {
    const levels = [-80,-75,-70,-65,-60,-55,-50,-45].filter(n=>Math.abs(n-t)>1.6)
    r.paths = [...levels,t].map(n => contourPath(r,n,l.width,l.heightPx))
  }
  g.save()
  g.lineJoin = 'round'
  g.lineWidth = .9*u; g.strokeStyle = '#ffffff83'
  for (const p of r.paths.slice(0,-1)) g.stroke(p)
  g.strokeStyle = '#155464cc'; g.lineWidth = 1.35*u; g.setLineDash([4*u,3*u]); g.stroke(r.paths.at(-1))
  g.restore()
}

function drawPlan(g, u, preview, {
  floor:l=f, picture=img, field=lastCompute, texture=heat, interactive=false, flags=mapFlags,
  b=band(), raw=interactive && originalOnly, transparency=+$('opacity').value/100
} = {}) {
  const w = l.width, h = l.heightPx, outline = geometryPath(raw ? {width:w,heightPx:h} : l), dark = interactive && document.documentElement.dataset.theme==='dark'
  const withHeat = !raw && field?.values?.length && field.layer!==3
  const selected = interactive ? sel : null
  g.save()
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
  if (interactive) {
    g.shadowColor = dark ? '#0007' : '#12344e37'
    g.shadowOffsetY = 8; g.shadowBlur = 18
  }
  g.fillStyle = 'white'; g.fill(outline)
  g.shadowColor = 'transparent'
  g.save()
  g.clip(outline)
  if (withHeat) {
    g.globalAlpha = 1-transparency
    g.imageSmoothingEnabled = [0,4,5].includes(field.layer)
    g.drawImage(texture,0,0,w,h)
    g.globalAlpha = 1
    if (flags.contours && !field.quick) drawContours(g,l,u,field)
  }
  if (picture && (flags.furniture || raw)) {
    g.globalCompositeOperation = withHeat ? 'multiply' : 'source-over'
    g.imageSmoothingEnabled = true
    g.drawImage(picture,0,0,w,h)
  }
  g.restore()
  if (flags.dimensions && !raw && (!interactive || viewport2d.width>480)) measureLines(g,l,u,dark)
  if (raw) { g.restore(); return }
  const showWalls = flags.walls || (interactive && mode===2)
  for (const wall of l.w) {
    const on = selected===wall || (interactive && hoverItem===wall)
    if (on) {
      line(g,wall,'#fff',5*u); line(g,wall,'#006ce0',3*u)
      for (const [x,y] of [wall,wall.slice(2,4)]) {
        g.fillStyle = '#fff'; g.strokeStyle = '#006ce0'; g.lineWidth = 1.5*u
        g.beginPath(); g.arc(x,y,4*u,0,2*Math.PI); g.fill(); g.stroke()
      }
    } else if (showWalls && (!l.fictional || !flags.furniture || (interactive && mode===2))) {
      line(g,wall,'#132e45dc',clamp(wall[5]/100/(l.scale||1)/u,1.4,5)*u)
    }
  }
  if (flags.samples) overlay(g,u,l,b,field?.source)
  const compact = w/u<640
  const markers = flags.aps ? l.a.map(([x,y],i) => {
    const radius = compact ? 11 : 14
    const label = 'R'+(i+1), side = !compact && x + 55*u > w ? -1 : 1
    const dx = (compact ? 0 : 14*side)*u
    return {x,y,i,label,side,dx,radius,box:[x+dx-(compact?11:29)*u,y-radius*u,x+dx+(compact?11:29)*u,y+radius*u]}
  }) : []
  const labels = markers.map(m=>m.box)
  const touches = ([x,y,a,b]) => labels.some(([xx,yy,aa,bb]) => x<aa && xx<a && y<bb && yy<b)
  g.textAlign = 'center'; g.textBaseline = 'middle'
  for (const r of l.rooms) {
    const [x,y,a,c,name] = r, active = r===selected || (interactive && hoverItem===r)
    if (active || (interactive && mode===3)) {
      g.save()
      g.lineWidth = (active ? 2 : 1)*u
      g.setLineDash(active ? [] : [4*u,3*u])
      g.strokeStyle = active ? '#005bc9' : '#152d4566'
      if (active) {
        g.fillStyle = '#0080e529'; g.fillRect(x,y,a-x,c-y)
        g.strokeStyle = '#ffffff'; g.lineWidth = 5*u; g.strokeRect(x,y,a-x,c-y)
        g.strokeStyle = '#0066cf'; g.lineWidth = 2.5*u
      }
      g.strokeRect(x,y,a-x,c-y)
      g.restore()
    }
    if ((!flags.labels && !active) || !name || (a-x)/u < 30 || (c-y)/u < 18) continue
    const px = clamp((a-x)/u/Math.max(1,name.length),11,compact ? 10.5 : 12.5)
    g.font = '550 '+px*u+'px '+fontUI
    let text = name
    if (g.measureText(text).width > a-x-5*u) {
      const n = Math.floor((a-x-5*u)/(px*u))
      if (n<3) continue
      text = name.slice(0,n-1)+'…'
    }
    const half = g.measureText(text).width/2+4*u, cx = (x+a)/2
    for (const pct of [.5,.27,.73,.14,.86]) {
      const cy = y+(c-y)*pct
      const box = [cx-half,cy-10*u,cx+half,cy+10*u]
      if (box[1]<y || box[3]>c || touches(box)) continue
      if (l.footprint && [box[0],cx,box[2]].some(x=>!planHit.isPointInPath(outline,x,box[1])||!planHit.isPointInPath(outline,x,box[3]))) continue
      g.save()
      g.translate(cx,cy)
      g.scale(u,u)
      const labelWidth=half/u*2
      g.fillStyle=active?'#fff':'rgba(255,255,255,.76)'
      g.beginPath();g.roundRect(-labelWidth/2,-(px+6)/2,labelWidth,px+6,3.5);g.fill()
      g.restore()
      g.fillStyle = active ? '#004da9' : '#142b3a'
      g.fillText(text,cx,cy)
      labels.push(box)
      break
    }
  }
  for (const {x,y,i,label,side,radius,dx} of markers) {
    const enabled = radio(l.a[i],b), on = l.a[i]===selected || (interactive && l.a[i]===hoverItem)
    const muted=!enabled||enabled.off, ink=muted?'#78909f':on?'#0068bf':'#102f49'
    const locked=l.a[i][4]?.locked
    g.save()
    g.translate(x,y); g.scale(u,u)
    const r=compact?10:14
    if(on){
      g.strokeStyle='#066bcc';g.lineWidth=1.5
      g.beginPath();g.arc(0,0,r+7,0,2*Math.PI);g.stroke()
      g.fillStyle='#066bcc30';g.fill()
    }
    g.shadowColor='#06203948'; g.shadowOffsetY=2;g.shadowBlur=6
    g.fillStyle=ink
    if(!compact){
      g.beginPath();g.roundRect(side===1?0:-43,-11.5,43,23,5)
      g.fill();g.shadowColor='transparent'
      g.fillStyle='white'; g.font='650 12px '+fontUI
      g.fillText(label,27.5*side,.3,23)
    }
    g.beginPath();g.arc(0,0,r+1,0,2*Math.PI)
    g.fillStyle='white';g.fill();g.shadowColor='transparent'
    g.beginPath();g.arc(0,0,r-.7,0,2*Math.PI);g.fillStyle=ink;g.fill()
    g.strokeStyle='#fff';g.lineWidth=1.75;g.fillStyle='#fff'
    if(compact){
      g.font='650 10px '+fontUI;g.fillText(i+1,0,.2,15)
    }else if(locked){
      g.beginPath();g.arc(0,-2.5,3.8,Math.PI,0);g.stroke()
      g.beginPath();g.roundRect(-6,-2.5,12,9,2);g.fill()
      g.fillStyle=ink;g.fillRect(-.8,0,1.6,4)
    }else{
      g.lineCap='round'
      for(const arc of [5.8,9.8]){
        g.beginPath();g.arc(0,4.6,arc,-2.38,-.76);g.stroke()
      }
      g.beginPath();g.arc(0,4.6,1.7,0,Math.PI*2);g.fillStyle=muted?'#fff':'#51f2d0';g.fill()
    }
    g.restore()
  }
  if (interactive) {
    viewport2d.markers = markers
    if (preview && anchor) {
      const [x,y] = anchor, [X,Y] = preview
      g.strokeStyle = '#0064cf'; g.lineWidth = 2*u
      if (mode===3) {g.fillStyle='#0e89ff22';g.fillRect(x,y,X-x,Y-y);g.strokeRect(x,y,X-x,Y-y)}
      else line(g,[x,y,X,Y],'#0064cf',2*u)
    }
    if (locator) {
      const [x,y] = locator
      g.lineWidth = 4*u; g.strokeStyle = '#fff'; g.beginPath(); g.arc(x,y,10*u,0,Math.PI*2); g.stroke()
      g.lineWidth = 2*u; g.strokeStyle = '#c52d22'; g.stroke()
      line(g,[x-15*u,y,x+15*u,y],'#c52d22',1.6*u)
      line(g,[x,y-15*u,x,y+15*u],'#c52d22',1.6*u)
    }
  }
  g.restore()
}
// The workspace, comparisons and deliverables share one renderer in plan
// pixels. Document layout uses logical pixels, independently of browser zoom.
function drawPlate(c, {floor:l=f, picture=img, field=lastCompute, texture=heat, b=band(),
  source=0, layer=0, title='', subtitle='', footer='', density=2, width=1100,
  maxHeight=880, flags=mapFlags, transparency=.23, raw=false, coverage=null}={}) {
  const g=c.getContext('2d'), w=l.width, h=l.heightPx
  const key=field && !raw && layer!==3 ? colorKey(layer,source) : null
  const pad=flags.dimensions && !raw ? 41 : 22, edge=23
  const scale=Math.min((width-pad-edge)/w,(maxHeight-pad-edge)/h)
  const head=title?91:0, imageHeight=Math.ceil(h*scale)+pad+edge
  const bottom=head+imageHeight, height=bottom+(key||footer||l.scale?64:0)
  c.width=Math.round(width*density)
  c.height=Math.round(height*density)
  g.scale(density,density)
  g.fillStyle='white';g.fillRect(0,0,width,height)
  const write=(text,x,y,px,weight,color,limit,align='left')=>{
    g.textBaseline='middle';g.textAlign=align
    g.font=`${weight} ${px}px ${fontUI}`;g.fillStyle=color
    const original=String(text)
    let out=original
    if(limit && g.measureText(out).width>limit) {
      out=out.slice(0,Math.ceil(limit/px*2))
      while(out && g.measureText(out+'…').width>limit)out=out.slice(0,-1)
      out+='…'
    }
    g.fillText(out,x,y)
  }
  if(title){
    const marked=printMark.complete && printMark.naturalWidth>0
    if(marked)g.drawImage(printMark,edge,27,40,40)
    const left=edge+(marked?54:0)
    write(title,left,34,24,650,'#112b40',width-left-215)
    write(subtitle,left,63,15,400,'#495e71',width-left-215)
    write(coverage || plannerName,width-edge,33,26,650,'#00786d',190,'right')
    write(coverage?'面积覆盖率':plannerSubtitle,width-edge,63,14,500,'#516777',190,'right')
    line(g,[edge,head,width-edge,head],'#dbe3e9',1)
  }
  g.save()
  g.translate((width-w*scale+pad-edge)/2,head+pad);g.scale(scale,scale)
  drawPlan(g,1/scale,null,{floor:l,picture,field:raw?null:field,texture,b,flags,transparency,raw})
  g.restore()
  if(key){
    const x=edge+94,y=bottom+15,n=284
    const ramp=g.createLinearGradient(x,0,x+n,0)
    for(const [t,color] of key.stops)ramp.addColorStop(t,color)
    g.fillStyle=ramp;g.fillRect(x,y,n,11)
    write(source===2?'实测偏差':['RSSI','覆盖','重叠','','SNR','SINR','可见'][layer],edge,y+6,15,600,'#163448',88)
    key.labels.forEach((v,i)=>write(v,x+n*(layer===1 && source!==2 ? .25+.5*i : i/Math.max(1,key.labels.length-1)),y+29,13,500,'#42596c',65,'center'))
    write(key.unit,x+n+15,y+6,14,500,'#42596c')
  }
  if(l.scale) {
    const step=niceStep(60*l.scale/scale),n=step*scale/l.scale
    const right=width-edge, y=bottom+39
    line(g,[edge,bottom,width-edge,bottom],'#dbe3e9',1)
    line(g,[right-n,y,right,y],'#344e63',1.7)
    for(const x of [right-n,right-n/2,right])line(g,[x,y,x,y-7],'#344e63',1.7)
    write(+step.toPrecision(4)+' m',right-n/2,y-19,14,500,'#2f465b',120,'center')
  }
  if(footer)write(footer,key?494:edge,bottom+27,13,400,'#526a7a',width-(key?674:202))
  return c
}

function exportMap(){
  if(!f)return
  const b=band(), layer=$('layer').selectedIndex, source=$('source').selectedIndex
  const label=originalOnly?'原图':$('layer').options[layer].text
  const current=window.analysisData?.current
  const hasField=!!(lastCompute && !originalOnly && layer!==3)
  const type=hasField?$('source').options[source].text:'平面图'
  const title=$('title').textContent+'  /  '+f.name
  const meta=hasField ? `${bands[b]}    ·    ${label}    ·    ${type}    ·    RSSI ≥ ${threshold()} dBm    /    SNR ≥ ${f.snr??25} dB` :
    `${label}    ·    ${labeledScale(f)}${originalOnly || layer===3?'':'    ·    无有效场强数据'}`
  const note=hasField?source===2?'偏差 = 实测插值 − 规划预测':source===0?'规划预测仅供选址，需现场复测。':source===3?'模拟样本插值，不能用于验收。':'由现场测点插值得到，测点以外仅供参考。':''
  const coverage=hasField && source!==2 && Number.isFinite(current?.all.coverage)?analysisPercent(current.all.coverage):null
  const footer=coverage ? plannerName+'  ·  '+note : note
  const c=drawPlate(make('canvas'),{b,layer,source,title,subtitle:meta,coverage,footer,
    density:2.8,raw:originalOnly,transparency:+$('opacity').value/100})
  download(c.toDataURL('image/png'),`${$('title').textContent}-${f.name}-${bands[b]}-${label}.png`)
  notifyUser(`已生成 ${c.width} × ${c.height} 像素的图纸`)
}
function labeledScale(l) {
  return l.scale?`${+(l.width*l.scale).toFixed(2)} m × ${+(l.heightPx*l.scale).toFixed(2)} m`:'比例未标定'
}
