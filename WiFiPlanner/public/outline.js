// Store one simple polygon in native drawing pixels. Its intersection with a
// rectangular room can split into parts. The paired cut edges cancel when
// measuring signed area, so even concave floors keep the correct room area.
function polygonArea(points) {
  let sum=0
  for(let i=0;i<points.length;i++){
    const [x,y]=points[i], [u,v]=points[(i+1)%points.length]
    sum+=x*v-u*y
  }
  return Math.abs(sum)/2
}
function clipToRoom(points,rect){
  for(let side=0;side<4 && points.length;side++){
    const axis=side%2,edge=rect[side]
    const inEdge=p=>side<2 ? p[axis]>=edge : p[axis]<=edge
    const output=[]
    let a=points.at(-1)
    for(const b of points){
      if(inEdge(a)!==inEdge(b)){
        const t=(edge-a[axis])/(b[axis]-a[axis])
        const corner=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]
        corner[axis]=edge
        output.push(corner)
      }
      if(inEdge(b))output.push(b)
      a=b
    }
    points=output
  }
  return points
}
function checkPolygon(points,w,h){
  if(!Array.isArray(points)||points.length<3)return '至少需要 3 个顶点'
  const n=points.length
  const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
  const overlap=(a,b,c,d)=>[0,1].every(i=>Math.max(Math.min(a[i],b[i]),Math.min(c[i],d[i]))<=Math.min(Math.max(a[i],b[i]),Math.max(c[i],d[i])))
  if(points.some(p=>!hasNumbers(p,2)||p.length!==2||p[0]<0||p[0]>w||p[1]<0||p[1]>h))return '顶点应位于图纸范围内'
  for(let i=0;i<n;i++){
    const a=points[i],b=points[(i+1)%n],c=points[(i+2)%n]
    if(distance(a,b)<.001)return '两个相邻的顶点重叠'
    if(!cross(a,b,c)&&((b[0]-a[0])*(c[0]-b[0])+(b[1]-a[1])*(c[1]-b[1])<0))return '相邻边折返重叠'
    for(let j=i+2;j<n;j++){
      if(i===0&&j===n-1)continue
      const c=points[j],d=points[(j+1)%n]
      if(overlap(a,b,c,d)&&cross(a,b,c)*cross(a,b,d)<=0&&cross(c,d,a)*cross(c,d,b)<=0)
        return `第 ${i+1} 条边与第 ${j+1} 条边相交`
    }
  }
  return polygonArea(points)<.001?'轮廓面积过小':''
}

;(()=>{
  const dialog=$('outlineDialog'), canvas=$('outlineMap'), g=canvas.getContext('2d')
  let points=[],active=-1,history=[],future=[],redraw=false,full=false,action=null,hover=null
  let v,scale,unit
  const box=()=>[[0,0],[W,0],[W,H],[0,H]]
  const snapshot=()=>({points:structuredClone(points),active,redraw,full})
  const recordStep=()=>{history.push(snapshot());if(history.length>80)history.shift();future=[]}
  function restore(from,to){
    if(!from.length)return
    to.push(snapshot())
    ;({points,active,redraw,full}=from.pop())
    hover=action=null
    renderEditor()
  }
  const convert=p=>[v.x+p[0]*v.k,v.y+p[1]*v.k]
  const toPlan=([x,y])=>[clamp((x-v.x)/v.k,0,W),clamp((y-v.y)/v.k,0,H)]
  function pointer(e){
    const r=canvas.getBoundingClientRect()
    return [e.clientX-r.left,e.clientY-r.top]
  }
  function fitCanvas(){
    if(!dialog.open)return
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=clamp(devicePixelRatio||1,1,3)
    if(!w||!h)return
    canvas.width=w*dpr;canvas.height=h*dpr
    g.setTransform(canvas.width/w,0,0,canvas.height/h,0,0)
    const k=Math.max(.0001,Math.min((w-42)/W,(h-72)/H))
    v={w,h,base:k,k,x:(w-k*W)/2,y:(h-k*H)/2+14}
    draw()
  }
  function zoomAt(factor,center=[v.w/2,v.h/2]){
    const k=clamp(v.k*factor,.6*v.base,20*v.base)
    v.x=center[0]-(center[0]-v.x)*k/v.k;v.y=center[1]-(center[1]-v.y)*k/v.k
    v.k=k
    draw()
  }
  function draw(){
    if(!v)return
    g.clearRect(0,0,v.w,v.h)
    $('outlineFit').textContent=Math.round(100*v.k/v.base)+'%'
    g.save()
    g.translate(v.x,v.y);g.scale(v.k,v.k)
    g.fillStyle='#fff';g.fillRect(0,0,W,H)
    if(img)g.drawImage(img,0,0,W,H)
    for(const wall of f.w)line(g,wall,'#142f4ca0',1.5/v.k)
    if(points.length>=3){
      const mask=geometryPath({footprint:points})
      mask.rect(0,0,W,H)
      g.fillStyle='#102c48a5';g.fill(mask,'evenodd')
    }
    g.restore()
    for(const [i,a] of f.a.entries()){
      const [x,y]=convert(a)
      g.fillStyle='#102c48';g.strokeStyle='#fff';g.lineWidth=1.5
      g.beginPath();g.arc(x,y,10,0,2*Math.PI);g.fill();g.stroke()
      g.fillStyle='white';g.font='bold 11px '+fontUI;g.textAlign='center';g.textBaseline='middle'
      g.fillText(i+1,x,y)
    }
    if(!points.length)return
    const screen=points.map(convert)
    g.lineJoin='round';g.lineCap='round'
    g.beginPath()
    screen.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y))
    if(!redraw)g.closePath()
    g.lineWidth=5;g.strokeStyle='#ffffffec';g.stroke()
    g.lineWidth=2.6;g.strokeStyle='#00877d';g.stroke()
    if(redraw){
      g.beginPath();g.moveTo(...screen.at(-1))
      if(hover)g.lineTo(...convert(hover))
      if(screen.length>1)g.lineTo(...screen[0])
      g.setLineDash([6,5]);g.lineWidth=2;g.strokeStyle='#0062ad';g.stroke();g.setLineDash([])
    }
    for(const [i,[x,y]] of screen.entries()){
      g.beginPath();g.arc(x,y,i===active?7:5,0,2*Math.PI)
      g.strokeStyle='#00695e';g.lineWidth=2;g.fillStyle='#fff';g.fill();g.stroke()
      if(i===active||i===0&&redraw){
        g.beginPath();g.arc(x,y,i===active?4.8:3,0,2*Math.PI);g.fillStyle=i===active?'#0071ca':'#00877d';g.fill()
      }
    }
  }
  function renderEditor(){
    const p=points[active], sel=$('corner')
    if(sel.options.length!==points.length){
      sel.replaceChildren(...points.map((_,i)=>new Option('顶点 '+(i+1),i)))
    }
    sel.selectedIndex=active
    $('cornerUnit').textContent=unit
    for(const [k,id] of ['cornerX','cornerY'].entries()){
      const input=$(id)
      input.value=p?+(p[k]*scale).toFixed(3):''
      input.disabled=!p
    }
    $('deleteCorner').disabled=sel.disabled=!p
    $('outlineBack').disabled=!history.length
    $('outlineForward').disabled=!future.length
    $('outlineDraw').setAttribute('aria-pressed',redraw)
    const err=checkPolygon(points,W,H)
    $('outlineApply').disabled=!!err
    const perimeter=points.reduce((sum,p,i)=>sum+distance(p,points[(i+1)%points.length]),0)
    $('outlineMetrics').textContent=points.length+' 顶点'+(err?'':`　${(polygonArea(points)*scale**2).toFixed(1)} ${unit}²　周长 ${(perimeter*scale).toFixed(1)} ${unit}`)
    const hint=$('outlineHint')
    hint.classList.toggle('warn',!!err&&points.length>=3)
    hint.textContent=err&&points.length>=3 ? err+'，调整顶点后再应用。' : redraw ?
      '依次点选转角，点击起点闭合。按住 Shift 可水平或垂直绘制。':'拖动顶点可微调，点击边线插入顶点。滚轮缩放，拖动空白处平移。'
    draw()
  }
  function change(all){
    recordStep()
    full=all;redraw=!all;hover=null;points=all?box():[];active=all?0:-1
    renderEditor()
  }
  function remove(){
    if(active<0)return
    recordStep();points.splice(active,1);full=false
    active=Math.min(points.length-1,active)
    if(points.length<3)redraw=true
    renderEditor()
  }
  $('outlineAll').onclick=()=>change(true)
  $('outlineDraw').onclick=()=>change(false)
  $('outlineBack').onclick=()=>restore(history,future)
  $('outlineForward').onclick=()=>restore(future,history)
  $('outlinePlus').onclick=()=>zoomAt(1.25)
  $('outlineMinus').onclick=()=>zoomAt(.8)
  $('outlineFit').onclick=fitCanvas
  $('deleteCorner').onclick=remove
  $('corner').onchange=e=>{active=+e.target.value;renderEditor()}
  for (const [i,id] of ['cornerX','cornerY'].entries())$(id).onchange=e=>{
    if(active<0||!e.target.value)return renderEditor()
    recordStep();points[active][i]=clamp(+e.target.value/scale,0,i?H:W);full=false
    renderEditor()
  }
  $('outlineClose').onclick=$('outlineCancel').onclick=()=>dialog.close()
  $('outlineApply').onclick=()=>{
    const err=checkPolygon(points,W,H)
    if(err)return notifyUser(err,'error')
    const same=JSON.stringify(f.footprint??box())===JSON.stringify(points)
    dialog.close()
    if(same)return
    record()
    if(full)delete f.footprint
    else f.footprint=structuredClone(points)
    planBoundary=f.footprint?geometryPath(f):null
    syncFloor();tool(f.scale?0:4);render();openInspector('building')
    notifyUser('已更新楼层轮廓和统计范围，可撤销。')
  }
  const findCorner=(p,d)=>points.findIndex(q=>distance(convert(q),p)<=d)
  const edgeAt=(p,d)=>points.findIndex((a,i)=>segmentDist(p,[...convert(a),...convert(points[(i+1)%points.length])])<=d)
  const lockAxis=(p,q,shift)=>{
    if(q&&shift){
      const axis=Math.abs(p[0]-q[0])<Math.abs(p[1]-q[1])?0:1
      p[axis]=q[axis]
    }
    return p
  }
  canvas.oncontextmenu=e=>e.preventDefault()
  canvas.onwheel=e=>{e.preventDefault();if(!action)zoomAt(Math.exp(-clamp(e.deltaY,-200,200)*.002),pointer(e))}
  canvas.onpointerdown=e=>{
    if(action)return
    e.preventDefault();canvas.setPointerCapture(e.pointerId);canvas.focus({preventScroll:true})
    const p=pointer(e),radius=e.pointerType==='touch'?16:10
    const corner=findCorner(p,radius)
    action={id:e.pointerId,p,corner,x:v.x,y:v.y,pan:e.button!==0,edge:edgeAt(p,radius*.7)}
  }
  canvas.onpointermove=e=>{
    const p=pointer(e),a=action
    if(!a){
      canvas.style.cursor=findCorner(p,10)>=0?'move':redraw||edgeAt(p,7)>=0?'crosshair':'grab'
      if(redraw){hover=lockAxis(toPlan(p),points.at(-1),e.shiftKey);draw()}
      return
    }
    if(a.id!==e.pointerId||!a.moved&&distance(p,a.p)<3)return
    if(a.corner>=0&&!a.pan){
      if(!a.moved){recordStep();active=a.corner}
      points[active]=toPlan(p);full=false;hover=null;renderEditor()
    }else{
      v.x=a.x+p[0]-a.p[0];v.y=a.y+p[1]-a.p[1];canvas.style.cursor='grabbing';draw()
    }
    a.moved=true
  }
  canvas.onpointerup=e=>{
    const a=action
    if(!a||a.id!==e.pointerId)return
    action=null
    if(a.pan||a.moved)return
    if(a.corner>=0){
      if(redraw&&a.corner===0&&points.length>=3){
        const err=checkPolygon(points,W,H)
        if(err)return notifyUser(err,'error')
        recordStep();redraw=false
      }
      active=a.corner
    }else if(redraw||a.edge>=0){
      recordStep()
      active=redraw?points.length:a.edge+1
      points.splice(active,0,lockAxis(toPlan(a.p),points[active-1],e.shiftKey));full=false
    }
    hover=null;renderEditor()
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(action?.id===e.pointerId)action=null}
  canvas.onpointerleave=()=>{hover=null;draw()}
  dialog.onkeydown=e=>{
    if(e.target.matches('select,input'))return
    const k=e.key.toLowerCase()
    if((e.ctrlKey||e.metaKey)&&['z','y'].includes(k)){
      e.preventDefault();$(k==='y'||e.shiftKey?'outlineForward':'outlineBack').click()
    }else if(k==='delete'){e.preventDefault();remove()}
    else if(e.target===canvas&&['arrowleft','arrowright','arrowup','arrowdown'].includes(k)&&active>=0){
      e.preventDefault();recordStep()
      const i=k==='arrowleft'||k==='arrowright'?0:1
      points[active][i]=clamp(points[active][i]+(e.shiftKey?10:1)*(k==='arrowleft'||k==='arrowup'?-1:1),0,i?H:W)
      full=false;renderEditor()
    }
  }
  new ResizeObserver(fitCanvas).observe(canvas)
  $('editBoundary').onclick=()=>{
    full=!f.footprint;points=structuredClone(f.footprint??box())
    active=0;redraw=false;history=[];future=[];action=hover=null
    scale=f.scale||1;unit=f.scale?'m':'px'
    $('outlineFloor').textContent=f.name
    dialog.showModal();fitCanvas();renderEditor()
  }
})()
