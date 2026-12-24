import * as THREE from './vendor/three.module.min.js'

const $ = id => document.getElementById(id)
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const escape3d = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]))

// Origin is the drawing's top left in metres. DX/DY and elevations follow
// the RF model. The gap and cut height only affect the viewer.
function floorShape(l,w,h){
  const raw = l.footprint?.length>=3 ? l.footprint : [[0,0],[l.width,0],[l.width,l.heightPx],[0,l.heightPx]]
  const path=raw.map(([x,y])=>new THREE.Vector2(x*l.scale-w/2,h/2-y*l.scale))
  const shape=new THREE.Shape(path)
  const face=new THREE.ShapeGeometry(shape),pos=face.attributes.position,uv=face.attributes.uv
  for(let i=0;i<pos.count;i++)uv.setXY(i,pos.getX(i)/w+.5,pos.getY(i)/h+.5)
  return {face,shape,path}
}
// A two-scale contact shadow is tied to each actual footprint. It remains
// aligned when the user orbits or pans, without an expensive shadow pass.
function baseShadow(path,w,h){
  const canvas=document.createElement('canvas')
  const pad=Math.max(w,h)*.13,s=920/(Math.max(w,h)+pad*2)
  const W=w+pad*2,H=h+pad*2
  canvas.width=Math.round(W*s)
  canvas.height=Math.round(H*s)
  const g=canvas.getContext('2d')
  g.beginPath()
  for(const p of path)g.lineTo((p.x+W/2)*s,(-p.y+H/2)*s)
  g.closePath()
  g.fillStyle='#182f47'
  for(const [blur,y,opacity] of [[49,15,.27],[13,5,.22]]){
    g.shadowOffsetY=y;g.shadowOffsetX=3;g.shadowBlur=blur
    g.shadowColor=`rgba(10,37,59,${opacity})`;g.fill()
  }
  g.globalCompositeOperation='destination-out'
  g.fill()
  const map=new THREE.CanvasTexture(canvas)
  map.colorSpace=THREE.SRGBColorSpace
  return new THREE.Mesh(new THREE.PlaneGeometry(W,H),
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}))
}

// The example's drafting script provides schematic furniture in metres.
// Fixtures never enter the propagation engine or the wall list.
function modelDetails(l,cut){
  if(!l.fictional||!mapFlags.furniture||!$('fixtures3').checked||
    !Array.isArray(l.fixtures)||l.scale!==1/80||l.width!==3200||l.heightPx!==1760)return []
  const mask=geometryPath(l)
  const boxes=[],discs=[],leaves=[],footprints=[]
  const add=(group,x,y,z,w,d,h,tint,rotation=0)=>{
    group.push({x,y,z,w,d,h,tint,rotation})
  }
  const box=(...v)=>add(boxes,...v)
  const disc=(...v)=>add(discs,...v)
  const top=0xf5f8fb,edge=0x7696aa,ink=0x436276,cushion=0x96b0bd,mid=0xbccee0
  for(const data of l.fixtures.slice(0,512)){
    if(!Array.isArray(data)||!data.slice(1).every(n=>Number.isFinite(n)&&Math.abs(n)<50))continue
    const [type,x,y,a,b]=data
    if(data.length!==({plant:4,round:4,column:3,chair:5,desk:4,table:5,sofa:5,shelf:5})[type])continue
    if(!planHit.isPointInPath(mask,x/l.scale,y/l.scale))continue
    if(type==='desk'||type==='table'){
      const desk=type==='desk',w=a,d=desk?1.54:b,cx=x+w/2,cy=desk?y:y+d/2
      if(!w||!d)continue
      box(cx,cy,.72,w-.025,d-.015,.075,top)
      for(const side of [-1,1])box(cx+(w-.23)*side/2,cy,.34,.085,d*.83,.68,mid)
      footprints.push([cx,cy,w,d])
      if(desk){
        box(cx,cy,.83,w,.035,.18,mid)
        for(const side of [-1,1]){
          box(cx,cy+.17*side,.78,.23,.16,.06,edge)
          box(cx,cy+.21*side,.95,.63,.058,.36,ink)
          box(cx,cy+.51*side,.768,.45,.145,.022,edge)
        }
      }else box(cx,cy,.767,w*.45,.075,.025,mid)
    }else if(type==='chair'){
      disc(x,y,.245,.12,.12,.48,edge)
      box(x,y,.47,.5,.5,.13,cushion)
      box(x+(b ? .23*a : 0),y+(b?0:.23*a),.67,b ? .08 : .5,b ? .5 : .08,.43,ink)
      footprints.push([x,y,.5,.5])
    }else if(type==='shelf'){
      box(x+a/2,y+b/2,.36,a-.025,b-.025,.72,mid)
      box(x+a/2,y+b/2,.72,a-.02,b-.02,.045,top)
      footprints.push([x+a/2,y+b/2,a,b])
    }else if(type==='round'){
      disc(x,y,.34,.23,.23,.66,mid)
      disc(x,y,.7,a*2,a*2,.09,top)
      footprints.push([x,y,1.7*a,1.7*a])
    }else if(type==='plant'){
      disc(x,y,.25,.43,.43,.49,top)
      for(let i=0;i<7;i++){
        const angle=i*2.4
        add(leaves,x+Math.cos(angle)*a*.42,y+Math.sin(angle)*a*.42,.65+(i%3)*.13,
          a*1.2,a*.62,a*1.12,[0x208e78,0x3f9c74,0x7ab094][i%3],-angle)
      }
      footprints.push([x,y,.6,.6])
    }else if(type==='sofa'){
      const w=.78*a+.22
      box(x+w/2,y+.435,.24,w,.87,.43,edge)
      box(x+w/2,y+.435+b*.35,.59,w,.16,.5,cushion)
      for(let i=0;i<Math.min(a,6);i++)box(x+.5+i*.78,y+.435-b*.06,.47,.74,.65,.13,mid)
      footprints.push([x+w/2,y+.435,w,.87])
    }else if(type==='column'&&cut){
      box(x,y,cut/2,.41,.41,cut+.035,mid)
    }
  }
  return {boxes,discs,leaves,footprints}
}
function putDetails(root,model,ox,oy,z){
  if(!model.boxes)return
  const stamp=new THREE.Object3D()
  const batch=(list,geometry)=>{
    if(!list.length){geometry.dispose();return}
    const mesh=new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial({roughness:.86}),list.length)
    mesh.position.set(ox,oy,z)
    list.forEach(({x,y,z,w,d,h,tint,rotation},i)=>{
      stamp.position.set(x,-y,z)
      stamp.rotation.z=rotation
      stamp.scale.set(w,d,h)
      stamp.updateMatrix()
      mesh.setMatrixAt(i,stamp.matrix)
      mesh.setColorAt(i,new THREE.Color(tint))
    })
    root.add(mesh)
  }
  batch(model.boxes,new THREE.BoxGeometry(1,1,1))
  batch(model.discs,new THREE.CylinderGeometry(.5,.44,1,20).rotateX(Math.PI/2))
  batch(model.leaves,new THREE.IcosahedronGeometry(.5,0))
}

function planTexture(l,picture,b,layer,source,showHeat,model){
  const c=document.createElement('canvas'),h=document.createElement('canvas')
  const scale=Math.min(1,2560/Math.max(l.width,l.heightPx))
  c.width=Math.max(1,Math.round(l.width*scale));c.height=Math.max(1,Math.round(l.heightPx*scale))
  const g=c.getContext('2d')
  g.scale(c.width/l.width,c.height/l.heightPx)
  const field=showHeat && layer!==3 ? surface(l,b,source,layer,l.width,l.heightPx,h) : null
  drawPlan(g,l.width/1100,null,{floor:l,picture,field,texture:h,b,
    flags:{furniture:mapFlags.furniture,contours:mapFlags.contours,walls:false,samples:mapFlags.samples,labels:false,aps:false}})
  if(model.footprints){
    g.save()
    g.clip(geometryPath(l))
    g.shadowColor='#112f4573';g.shadowBlur=.14*scale/l.scale
    g.shadowOffsetX=scale*.075/l.scale;g.shadowOffsetY=scale*.09/l.scale
    g.fillStyle='#14385455'
    for(const [cx,cy,w,h] of model.footprints)
      g.fillRect((cx-w/2)/l.scale,(cy-h/2)/l.scale,w/l.scale,h/l.scale)
    g.restore()
  }
  if($('walls3').checked){
    // Contact lines visually anchor raised walls to the plan.
    g.save()
    g.clip(geometryPath(l))
    g.shadowOffsetX=scale*.18/l.scale;g.shadowOffsetY=scale*.23/l.scale
    g.shadowBlur=2+scale*.18/l.scale;g.shadowColor='#16324a8a'
    for(const wall of l.w)line(g,wall,'#102f44bb',Math.max(.06,wall[5]/100)/l.scale)
    g.restore()
  }
  return c
}


function disposeGroup(root) {
  root.traverse(o => {
    if(o.isInstancedMesh)o.dispose()
    if (o.geometry) o.geometry.dispose()
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material]
      mats.forEach(m => {
        if (m.map) m.map.dispose()
        m.dispose()
      })
    }
  })
}

function roundedLabel(text, color, width = 320, height = 84, fontSize = 32) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const g = canvas.getContext('2d')
  g.fillStyle = color
  g.beginPath()
  if (g.roundRect) g.roundRect(4, 4, width - 8, height - 8, height * 0.24)
  else g.rect(4, 4, width - 8, height - 8)
  g.fill()
  g.strokeStyle='#ffffffeb';g.lineWidth=4;g.stroke()
  g.fillStyle = '#fff'
  g.font = `600 ${fontSize}px XinyuLatin,XinyuSC,"Microsoft YaHei", "Noto Sans SC", sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(String(text).length>8?String(text).slice(0,7)+'…':text, width / 2, height / 2 + 2, width-22)
  const texture=new THREE.CanvasTexture(canvas)
  texture.colorSpace=THREE.SRGBColorSpace
  return texture
}

function radioLabel(id,active){
  const c=document.createElement('canvas')
  c.width=232;c.height=112
  const g=c.getContext('2d')
  g.shadowColor='#062a4c44';g.shadowOffsetY=6;g.shadowBlur=10
  g.beginPath();g.roundRect(7,5,218,96,29)
  g.fillStyle=active?'#0b304a':'#536878';g.fill()
  g.shadowColor='transparent'
  g.lineWidth=4;g.strokeStyle='#fffffffa';g.stroke()
  g.lineCap='round';g.strokeStyle=active?'#59f3cf':'#dce6eb';g.lineWidth=6
  for(const r of [16,29,42]){
    g.beginPath();g.arc(58,72,r,-Math.PI*.73,-Math.PI*.27);g.stroke()
  }
  g.fillStyle=g.strokeStyle;g.beginPath();g.arc(58,72,5,0,Math.PI*2);g.fill()
  g.fillStyle='#ffffff';g.textAlign='center';g.textBaseline='middle';g.font='680 52px XinyuLatin, sans-serif'
  g.fillText(id,150,55,98)
  const map=new THREE.CanvasTexture(c)
  map.colorSpace=THREE.SRGBColorSpace
  return map
}
function orientAxes(camera){
  // Drawing Y points down, so its vector is the inverse of world Y.
  const q=camera.quaternion.clone().invert()
  const arrows=[['X',1,0,0,'#db6553'],['Y',0,-1,0,'#008b79'],['Z',0,0,1,'#3284ca']]
    .map(([name,x,y,z,tint])=>({name,v:new THREE.Vector3(x,y,z).applyQuaternion(q),tint}))
  const svg=$('orient')
  svg.innerHTML=`<circle r="43" fill="var(--paper)" opacity=".75"/><circle r="43" fill="none" stroke="var(--line2)"/>`+
    arrows.sort((a,b)=>a.v.z-b.v.z).map(({name,v,tint})=>{
      if(Math.abs(v.z)>.975)return ''
      const x=(v.x*31).toFixed(2),y=(-v.y*31).toFixed(2)
      return `<path d="M0 0L${x} ${y}" fill="none" stroke="${tint}" stroke-width="2.3"/>
        <circle cx="${x}" cy="${y}" r="9.5" fill="${tint}"/>
        <text x="${x}" y="${y}" fill="white" font-size="11.5" font-weight="650" text-anchor="middle" dy=".34em">${name}</text>`
    }).join('')+`<circle r="3" fill="var(--text)"/>`
}

const WALL_PALETTE = [
  0xccd7e0, 0xe8edf1, 0xd1baa0, 0x9fd9e8, 0xb9c8d6, 0xe0e6ec,
  0x9bb0c0, 0xa4baca, 0x7ac6ca, 0xd4b992, 0x8598ac, 0x8ba2b6
]

// Returning from analysis should preserve the camera and the resident GPU
// resources. Any recomputation invalidates them, including edits on other
// floors. Do not hold a copy of the project or the sample arrays here.
let analysisVersion=0
window.addEventListener('analysis:updated',()=>{analysisVersion++},true)
function spatialKey(){
  const controls=['opacity','cut3','gap3'].map(id=>$(id).value)
  const flags=['solo','fixtures3','walls3','heat3','labels3'].map(id=>$(id).checked)
  return JSON.stringify([analysisVersion,floors.indexOf(f),band(),$('source').selectedIndex,
    $('layer').selectedIndex,document.documentElement.dataset.theme,mapFlags,controls,flags])
}

class Viewer3D {
  constructor() {
    this.renderer = null
    this.scene = null
    this.camera = null
    this.root = null
    this.token = 0
    this.yaw = -0.56
    this.pitch = 0.78
    this.distance = 48
    this.target = new THREE.Vector3(0, 0, 0)
    this.home = { yaw: -0.56, pitch: 0.78, distance: 48, target: [0, 0, 0] }
    this.minDistance = 3
    this.maxDistance = 120
    this.moved = false
    this.downPoint = null
    this.pointers = new Map()
    this.pinch = null
    this.gestureMode = null
    this.lastTap = { time: 0, x: 0, y: 0 }
    this.viewerInfo = null
    this.ready = false
    this.apMeshes = []
    this.floorPlanes = []
    this.floorBorders = []
    this.floorLabels = []
    this.apLabels = []
    this.hoverFloor = null
    this.bounds = null

    this.fov = 24
    this.raycaster = new THREE.Raycaster()
    this.pointerNdc = new THREE.Vector2()
    this.observer = null
  }

  ensure() {
    if (this.ready) return
    const vp = $('viewport')
    if (!vp) return
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.06
    vp.replaceChildren(this.renderer.domElement)
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(24, vp.clientWidth / Math.max(1, vp.clientHeight), 0.05, 2000)
    // The architectural model uses Z as its vertical axis. Keeping the
    // camera up vector aligned with Z prevents roll while orbiting.
    this.camera.up.set(0, 0, 1)
    this.fov = 24
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x7f94a5, 2.0))
    const key = new THREE.DirectionalLight(0xffffff, 2.35)
    key.position.set(12, -16, 28)
    this.scene.add(key)
    const fill = new THREE.DirectionalLight(0x9ddbe8, 1.0)
    fill.position.set(-18, 10, 12)
    this.scene.add(fill)
    this.root = new THREE.Group()
    this.scene.add(this.root)
    this.bind()
    this.resize(false)
    if (window.ResizeObserver) {
      this.observer = new ResizeObserver(() => {
        if ($('view')?.open) this.resize()
      })
      this.observer.observe(vp)
    }
    this.ready = true
  }

  bind() {
    const vp = $('viewport')
    vp.addEventListener('contextmenu', e => e.preventDefault())
    vp.addEventListener('pointerdown', e => {
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      try { vp.setPointerCapture(e.pointerId) } catch {}
      if (this.pointers.size === 1) {
        this.moved = false
        this.downPoint = [e.clientX, e.clientY]
        this.gestureMode = e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey ? 'pan' : 'orbit'
      } else {
        this.moved = true
        this.gestureMode = 'pinch'
        this.pinch = this.pinchState()
      }
      vp.style.cursor = ''
      vp.classList.add('grabbing')
    })
    vp.addEventListener('pointermove', e => {
      const prev = this.pointers.get(e.pointerId)
      if (!prev) { if(!this.pointers.size&&e.pointerType==='mouse')this.inspectPoint(e); return }
      const dx = e.clientX - prev.x
      const dy = e.clientY - prev.y
      prev.x = e.clientX
      prev.y = e.clientY
      // Ignore hand jitter until the press becomes a real drag, so a click
      // never tilts the camera or drops the active preset.
      if (this.downPoint && !this.moved && Math.hypot(e.clientX - this.downPoint[0], e.clientY - this.downPoint[1]) > 4) {
        this.moved = true
        this.highlightFloor(null)
      }
      if (this.pointers.size === 1 && !this.moved) return
      this.preset=null
      $('pickReadout').hidden=true

      if (this.pointers.size === 2) {
        const next = this.pinchState()
        if (this.pinch) {
          const scale = this.pinch.dist / Math.max(1, next.dist)
          this.distance = clamp(this.distance * scale, this.minDistance, this.maxDistance)
          this.panBy(next.mid[0] - this.pinch.mid[0], next.mid[1] - this.pinch.mid[1])
          this.pinch = next
        }
      } else if (this.gestureMode === 'pan') {
        this.panBy(dx, dy)
      } else if (this.gestureMode === 'orbit') {
        // Dragging right orbits the camera to the left, so the building
        // follows the pointer; dragging down tilts toward the top view.
        this.yaw -= dx * 0.006
        this.pitch = clamp(this.pitch + dy * 0.006, 0, Math.PI/2)
      }
      this.updateCamera()

    })
    const end = e => {
      this.pointers.delete(e.pointerId)
      if (this.pointers.size < 2) {
        this.pinch = null
        if (this.pointers.size === 1) this.gestureMode = 'pan'
      }
      if (!this.pointers.size) {
        this.gestureMode = null
        this.downPoint = null
        vp.classList.remove('grabbing')
        if (!this.moved && e.type === 'pointerup' && e.button === 0) {
          const now = performance.now()
          const doubleTap = now - this.lastTap.time < 320 &&
            Math.hypot(e.clientX - this.lastTap.x, e.clientY - this.lastTap.y) < 18
          this.lastTap = { time: now, x: e.clientX, y: e.clientY }
          if (doubleTap) {
            this.reset()
            this.lastTap.time = 0
          } else {
            this.pick(e)
          }
        }
      }
    }
    vp.addEventListener('pointerup', end)
    vp.addEventListener('pointercancel', end)
    vp.addEventListener('lostpointercapture', end)
    vp.addEventListener('pointerleave', () => {this.highlightFloor(null);$('pickReadout').hidden=true})
    vp.addEventListener('wheel', e => {
      e.preventDefault()
      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
      const factor = Math.exp(clamp(delta, -240, 240) * 0.0012)
      this.preset=null
      this.distance = clamp(this.distance * factor, this.minDistance, this.maxDistance)
      this.updateCamera()
    }, { passive: false })
    vp.addEventListener('dblclick', e => {
      e.preventDefault()
      // A double click whose second press turned into a drag must not snap
      // the camera back while the user is still orbiting.
      if (this.moved) return
      this.reset()
    })
    window.addEventListener('keydown', e => {
      if (!$('view')?.open || document.querySelector('dialog:modal') || /INPUT|SELECT/.test(e.target.tagName)) return
      const key = e.key.toLowerCase()
      if (key==='0') this.reset()
      else if (key === 't') this.setPreset('top')
      else if (key === 'j') this.setPreset('front')
      else if (key === 'i') this.setPreset('iso')
      else return
      e.preventDefault()
    })
  }

  pinchState() {
    const values = [...this.pointers.values()]
    return {
      dist: Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y),
      mid: [(values[0].x + values[1].x) / 2, (values[0].y + values[1].y) / 2]
    }
  }

  panBy(dx, dy) {
    const vp = $('viewport')
    const height = Math.max(1, vp?.clientHeight || 600)
    const scale = this.distance * Math.tan((this.fov * Math.PI / 180) / 2) * 2 / height
    const forward = new THREE.Vector3().subVectors(this.target, this.camera.position).normalize()
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 0, 1))
    if (right.lengthSq() < 1e-8) {
      right.set(Math.cos(this.yaw), Math.sin(this.yaw), 0)
    }
    right.normalize()
    const up = new THREE.Vector3().crossVectors(right, forward).normalize()
    this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale)
  }

  // Project a linked room or radio into screen coordinates. The overlay
  // follows the same camera and storey offset as the rendered floor.
  trace(item) {
    const svg=$('locationTrace'), plane=this.floorPlanes.find(o=>o.userData.floor===f)
    const vp=$('viewport'), w=vp.clientWidth,h=vp.clientHeight
    const ap=f.a.indexOf(item),room=f.rooms.indexOf(item)
    svg.style.display='none'
    if(!this.camera||!plane||!w||!h||room<0&&ap<0)return
    const project=([x,y],z=0)=>{
      const p=plane.position.clone()
      p.x+=(x-f.width/2)*f.scale
      p.y+=(f.heightPx/2-y)*f.scale
      p.z+=z
      p.project(this.camera)
      return p.z>=1||p.z<=-1?null:[(p.x+1)*w/2,(1-p.y)*h/2]
    }
    svg.setAttribute('viewBox','0 0 '+w+' '+h)
    let outline,label,center,clip=''
    if(room>=0){
      const [x,y,u,v,title]=item
      const pts=[[x,y],[u,y],[u,v],[x,v]].map(p=>project(p))
      if(pts.includes(null))return
      if(f.footprint?.length){
        const ring=f.footprint.map(p=>project(p))
        if(!ring.includes(null))clip='<clipPath id="tracePlan"><polygon points="'+ring.join(' ')+'"/></clipPath>'
      }
      outline='<polygon points="'+pts.join(' ')+'"/>'
      const row=analysisData?.current?.rooms[room]
      const value=analysisData?.difference?row?.avg:row?.coverage
      label=title+(Number.isFinite(value)?'  '+(analysisData.difference?value.toFixed(1)+' dB':analysisPercent(value)):'')
      center=project([(x+u)/2,(y+v)/2])
    }else{
      if(!mapFlags.aps)return
      center=project(item,Math.max(.25,item[4]?.height??2.6))
      if(!center)return
      outline='<circle cx="'+center[0]+'" cy="'+center[1]+'" r="21"/>'
      label='R'+(ap+1)+'  '+(item[4]?.model||'通用路由器')
    }
    if(!center)return
    const x=clamp(center[0],76,w-76), y=clamp(center[1]+(room>=0?0:42),20,h-22)
    svg.innerHTML=clip+'<g'+(clip?' clip-path="url(#tracePlan)"':'')+'><g class="trace-edge">'+outline+'</g><g class="trace-face">'+outline+'</g></g>'
    if(!this.activeHit || item!==this.activeHit){
      const tag=document.createElementNS(svg.namespaceURI,'text')
      tag.setAttribute('x',x);tag.setAttribute('y',y+4);tag.setAttribute('text-anchor','middle')
      const chars=Array.from(label)
      tag.textContent=chars.length>15?chars.slice(0,14).join('')+'…':label
      svg.append(tag)
      svg.style.display='block'
      const width=tag.getComputedTextLength()+20
      const left=clamp(x-width/2,4,w-width-4)
      tag.setAttribute('x',left+width/2)
      tag.insertAdjacentHTML('beforebegin','<rect x="'+left+'" y="'+(y-14)+'" width="'+width+'" height="28" rx="6"/>')
    }
    svg.style.display='block'
  }

  clearDetail() {
    this.activeHit=null
    $('viewerSelection').hidden=true
    this.trace(hoverItem)
  }

  showDetail(item, floor, html) {
    const info=$('viewerSelection')
    this.activeHit=item
    info.innerHTML='<button class="icon-button" aria-label="关闭对象信息">'+icon('close')+'</button>'+html+
      '<button class="viewer-jump">在平面图中定位 '+icon('arrow')+'</button>'
    info.hidden=false
    this.trace(item)
    info.querySelector('.icon-button').onclick=()=>this.clearDetail()
    info.querySelector('.viewer-jump').onclick=async()=>{
      if(!floors.includes(floor))return
      closeSpatial()
      if(f!==floor)await show(floor)
      navigateTo(item,true)
    }
  }

  async pick(e) {
    const r=$('viewport').getBoundingClientRect()
    this.pointerNdc.set(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height)
    this.raycaster.setFromCamera(this.pointerNdc,this.camera)
    const hits=this.raycaster.intersectObjects([...this.apMeshes,...this.apLabels.filter(a=>a.visible)],true)
    let obj=hits[0]?.object
    while(obj&&!obj.userData?.apInfo)obj=obj.parent
    if(obj){
      const {floor:level,apRef,apInfo}=obj.userData
      return this.showDetail(level.a[apRef.index],level,apInfo)
    }
    this.clearDetail()
    const hit=this.raycaster.intersectObjects(this.floorPlanes,false)[0]
    if(!hit)return
    const level=hit.object.userData.floor
    if(level!==f){
      if(level?.scale)await show(level)
      return
    }
    const x=hit.uv.x*f.width,y=(1-hit.uv.y)*f.heightPx
    const i=f.rooms.findIndex(([x1,y1,x2,y2])=>x>=x1&&x<=x2&&y>=y1&&y<=y2)
    if(i<0)return
    const room=f.rooms[i],row=analysisData?.current?.rooms[i]
    const value=analysisData?.difference?'平均偏差 '+numberUnit(row?.avg,'dB'):
      '覆盖率 '+analysisPercent(row?.coverage)+' · 平均 '+numberUnit(row?.avg)
    const html='<strong>'+escape3d(room[4])+'</strong><span>'+escape3d(f.name)+' · '+bands[band()]+'</span><span>'+
      (row?.total?value:'当前来源没有采样点')+'</span>'
    this.showDetail(room,level,html)
  }

  adjustLabels(){
    const vp=$('viewport'),height=vp.clientHeight,width=vp.clientWidth
    if(!height)return
    const visible=[]
    // Labels stay readable at any zoom. Give active devices priority when
    // projecting coincident points from several storeys.
    const order=[...this.apLabels,...this.floorLabels].sort((a,b)=>
      Number(b.userData.floor===f)-Number(a.userData.floor===f))
    for(const label of order){
      const compact=width<620
      const floorTag=label.userData.apIndex==null,w=floorTag?86:compact?40:56,h=floorTag?23:compact?20:27
      if(!floorTag)label.position.copy(label.userData.anchor)
      const p=label.position.clone().project(this.camera)
      const depth=-label.position.clone().applyMatrix4(this.camera.matrixWorldInverse).z
      const u=2*depth*Math.tan(this.fov*Math.PI/360)/height
      if(!floorTag){
        const shift=(h*.6+Math.max(4,.6/u))*2/height
        p.y+=p.y+shift<.93?shift:-shift
        label.position.copy(p).unproject(this.camera)
      }
      const x=(p.x+1)*width/2,y=(1-p.y)*height/2
      label.visible=p.z<1&&p.z>-1&&x>=w/2&&x<width-w/2&&y>=h/2&&y<height-h/2&&
        !visible.some(a=>Math.abs(a.x-x)<(a.w+w)/2+2&&Math.abs(a.y-y)<(a.h+h)/2+2)
      if(!label.visible)continue
      label.scale.set(u*w,u*h,1)
      visible.push({x,y,w,h})
    }
  }

  highlightFloor(floor) {
    if (floor === this.hoverFloor) return
    this.hoverFloor = floor
    const vp = $('viewport')
    if (vp) vp.style.cursor = floor && floor !== f ? 'pointer' : ''
    for (const plane of this.floorPlanes) {
      const active = plane.userData.floor === f
      const hover = plane.userData.floor === floor && !active
      plane.material.opacity = active ? 1 : hover ? .68 : .44
      plane.material.color.setHex(hover ? 0xb8f5ec : 0xffffff)
    }
    for (const border of this.floorBorders) {
      const l = border.userData.floor
      const active = l === f
      border.material.color.setHex(active ? 0x087f73 : l === floor ? 0x0fb5a3 : 0x59758a)
      border.material.opacity = active ? .95 : l === floor ? .95 : .45
    }
    this.render()
  }

  resize(redraw=true) {
    const vp = $('viewport')
    if (!vp || !this.renderer || !vp.clientWidth || !vp.clientHeight) return
    const w=vp.clientWidth,h=vp.clientHeight
    const dpr=Math.min(2,Math.max(1.5,devicePixelRatio||1),Math.sqrt(12000000/(w*h)),8192/Math.max(w,h))
    if(this.size?.w===w && this.size.h===h && this.size.dpr===dpr)return
    this.size={w,h,dpr}
    this.renderer.setDrawingBufferSize(w,h,dpr)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.updateHome()
    if(!redraw || !this.floorPlanes.length)return
    if(this.preset)this.setPreset(this.preset)
    else this.updateCamera()
  }

  reset() {
    this.highlightFloor(null)
    this.clearDetail()
    this.setPreset('iso')
  }

  updateHome() {
    if(!this.bounds)return
    const b=this.bounds
    // Use the usable viewport, not the device type, to frame the building.
    const vp=$('viewport')
    const shape=(vp.clientHeight-(vp.clientWidth<=706?195:144))/Math.max(1,vp.clientWidth)
    const t=clamp((shape-.435)/.44,0,1)
    const presets={iso:[-.26-.44*t,.675+.21*t],top:[0,Math.PI/2],front:[0,0]}
    this.angles=presets
    const distances=Object.fromEntries(Object.entries(presets).map(([key,[yaw,pitch]])=>[
      key,this.fitDistance(yaw,pitch,key==='front'?1.09:1.065)
    ]))
    this.home={yaw:presets.iso[0],pitch:presets.iso[1],distance:distances.iso,
      target:[(b.minX+b.maxX)/2,(b.minY+b.maxY)/2,(b.minZ+b.maxZ)/2],presets:distances}
    this.maxDistance=Math.max(120,Math.max(...Object.values(distances))*5)
    this.camera.far=Math.max(2000,this.maxDistance*3)
    this.camera.updateProjectionMatrix()
  }

  setPreset(name) {
    if(!this.angles?.[name]||!this.home.presets)return
    this.preset=name
    ;[this.yaw,this.pitch]=this.angles[name]
    this.target.fromArray(this.home.target)
    this.distance=this.home.presets[name]
    this.updateCamera()
  }

  // Resolve the pointer against the actual footprint before sampling.
  inspectPoint(e) {
    if(!this.camera || !this.floorPlanes.length)return
    const r=$('viewport').getBoundingClientRect()
    this.pointerNdc.set(2*(e.clientX-r.left)/r.width-1,1-2*(e.clientY-r.top)/r.height)
    this.raycaster.setFromCamera(this.pointerNdc,this.camera)
    const ap=this.raycaster.intersectObjects([...this.apMeshes,...this.apLabels.filter(a=>a.visible)],true)[0]
    const hit=this.raycaster.intersectObjects(this.floorPlanes,false)[0]
    const l=hit?.object.userData.floor
    this.highlightFloor(l)
    $('viewport').style.cursor=ap||l&&l!==f?'pointer':''
    const readout=$('pickReadout')
    readout.hidden=!l
    if(!hit)return
    const x=hit.uv.x*l.width, y=(1-hit.uv.y)*l.heightPx
    const vals=hit.object.userData.evaluate?.(x,y)
    const delta=$('source').selectedIndex===2
    const label=vals?`${delta?'Δ':''}RSSI ${vals[0].toFixed(1)} ${delta?'dB':'dBm'} · SNR ${vals[4].toFixed(1)} dB · SINR ${vals[5].toFixed(1)} dB`:'当前频段暂无数据'
    readout.textContent=`${l.name} · X ${(x*l.scale).toFixed(2)} m · Y ${(y*l.scale).toFixed(2)} m · ${label}`
  }

  updateCamera() {
    if (!this.camera) return
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch)
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y - Math.cos(this.yaw) * cp * this.distance,
      this.target.z + sp * this.distance
    )
    // Build the up vector from the orbit basis so the top view stays stable.
    // A fixed world-up makes lookAt degenerate when the camera is overhead.
    this.camera.up.set(-Math.sin(this.yaw) * sp, Math.cos(this.yaw) * sp, cp)
    this.camera.near=Math.max(.01,this.distance*.015)
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.target)
    this.camera.updateMatrixWorld()
    this.adjustLabels()
    this.trace(hoverItem||this.activeHit)
    orientAxes(this.camera)
    document.querySelectorAll('[data-view-preset]').forEach(btn=>btn.setAttribute('aria-pressed',btn.dataset.viewPreset===this.preset))
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion)
    this.viewerInfo = {
      yaw: this.yaw, pitch: this.pitch, distance: this.distance,
      target: this.target.toArray(), position: this.camera.position.toArray(),
      up: this.camera.up.toArray(), forward: forward.toArray(), right: right.toArray()
    }
    this.updatePose()
    this.render()
  }

  updatePose() {

    const yaw = ((this.yaw * 180 / Math.PI) % 360 + 360) % 360
    const text = `方位 ${yaw.toFixed(0)}° · 俯仰 ${(this.pitch * 180 / Math.PI).toFixed(0)}° · 距离 ${this.distance.toFixed(1)} m`
    $('viewerPoseOverlay').textContent=text
  }

  render() {
    if (!this.renderer || !this.scene || !this.camera) return
    this.renderer.render(this.scene, this.camera)
  }

  fitDistance(yaw, pitch, margin = 1.06) {
    const b = this.bounds
    if (!b || !this.camera) return 40
    const cp = Math.cos(pitch), sp = Math.sin(pitch)
    const forward = new THREE.Vector3(-Math.sin(yaw) * cp, Math.cos(yaw) * cp, -sp)
    const right = new THREE.Vector3(Math.cos(yaw), Math.sin(yaw), 0)
    const up = new THREE.Vector3().crossVectors(right, forward).normalize()
    const vp = $('viewport')
    const aspect = Math.max(.3, (vp?.clientWidth || 1000) / Math.max(1, vp?.clientHeight || 700))
    const unit = Math.tan((this.fov * Math.PI / 180) / 2)
    const pad = vp.clientWidth<=706?Math.min(195,vp.clientHeight*.52):Math.min(144, vp.clientHeight*.27)
    const tanV = unit * (vp.clientHeight-pad) / Math.max(1,vp.clientHeight)
    const tanH = unit * aspect / margin
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, cz = (b.minZ + b.maxZ) / 2
    let distance = this.minDistance
    for (const x of [b.minX, b.maxX]) {
      for (const y of [b.minY, b.maxY]) {
        for (const z of [b.minZ, b.maxZ]) {
          const r = new THREE.Vector3(x - cx, y - cy, z - cz)
          const along = r.dot(forward)
          distance = Math.max(
            distance,
            Math.abs(r.dot(right)) / tanH - along,
            Math.abs(r.dot(up)) / tanV - along
          )
        }
      }
    }
    return distance
  }

  async rebuild({ keepView = true } = {}) {
    this.ensure()
    const token = ++this.token
    const key=spatialKey()
    this.renderedKey=null
    const floorList = floors || []
    const active = f
    const solo = !!$('solo')?.checked
    const showWalls = !!$('walls3')?.checked
    const showHeat = $('heat3').checked
    $('board').classList.toggle('no-heat',!showHeat)
    const showLabels = $('labels3') ? !!$('labels3').checked : true
    const layer = $('layer')?.selectedIndex ?? 0
    const source = +($('source')?.selectedIndex || 0)
    const currentBand = band()
    $('pickReadout').hidden=true
    disposeGroup(this.root)
    this.root.clear()
    this.apMeshes = []
    this.floorPlanes = []
    this.floorBorders = []
    this.floorLabels = []
    this.apLabels = []
    this.hoverFloor = null
    this.clearDetail()
    if (!floorList.length) return

    const valid = floorList.filter(l => l.scale && (!solo || l === active))
    if (!valid.length) return
    const gap=solo?0:+$('gap3').value
    const start=floorList.indexOf(valid[0])
    const offsets=valid.map(l=>{
      const w=l.width*l.scale,h=l.heightPx*l.scale,index=floorList.indexOf(l)
      return {ox:(l.dx||0)+w/2,oy:-(l.dy||0)-h/2,w,h,
        z:elevate(index,'height')-elevate(start,'height')+(index-start)*gap}
    })
    const minX=Math.min(...offsets.map(o=>o.ox-o.w/2))
    const maxX=Math.max(...offsets.map(o=>o.ox+o.w/2))
    const minY=Math.min(...offsets.map(o=>o.oy-o.h/2))
    const maxY=Math.max(...offsets.map(o=>o.oy+o.h/2))
    const span=Math.max(maxX-minX,maxY-minY,4)
    this.bounds={minX,maxX,minY,maxY,minZ:-.18,maxZ:Math.max(...valid.map((l,i)=>
      offsets[i].z+Math.max(l.height??3,...l.a.map(a=>(a[4]?.height??2.6)+.6))))}
    this.minDistance=Math.max(.3,span*.025)
    this.updateHome()
    if(!keepView||this.preset){
      this.preset=keepView&&this.preset||'iso'
      ;[this.yaw,this.pitch]=this.angles[this.preset]
      this.distance=this.home.presets[this.preset]
      this.target.fromArray(this.home.target)
    }
    const labelFloorW = clamp(span*.115,2,10)

    for(const [i,l] of valid.entries()){
      if(token!==this.token)return
      const {ox,oy,w:wMeters,h:hMeters,z}=offsets[i]
      const fullIndex=floorList.indexOf(l)
      const isActive=l===active
      let picture=null
      if(l===f && img?.complete && img.naturalWidth)picture=img
      else if(l.img){
        picture=new Image()
        picture.src=l.img
        try{await picture.decode()}catch{picture=null}
        if(token!==this.token)return
      }
      const wallHeight = Math.max(.05,(l.height??3)*+$('cut3').value/100)
      const model=isActive?modelDetails(l,showWalls?wallHeight:0):{}
      putDetails(this.root,model,ox-wMeters/2,oy+hMeters/2,z)
      const c=planTexture(l,picture,currentBand,layer,source,showHeat,model)
      const {shape,face,path}=floorShape(l,wMeters,hMeters)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
      const plane = new THREE.Mesh(
        face,
        new THREE.MeshBasicMaterial({
          map:tex, toneMapped:false, transparent:!isActive,
          opacity:isActive?1:.44, depthWrite:isActive, side:THREE.DoubleSide
        })
      )
      plane.userData.evaluate=evaluator(l,currentBand,source)
      plane.position.set(ox, oy, z)
      plane.renderOrder = 10 + i
      plane.userData.floor = l
      this.root.add(plane)
      this.floorPlanes.push(plane)

      const slabThickness=.33
      if(!i){
        const shadow=baseShadow(path,wMeters,hMeters)
        shadow.position.set(ox,oy,z-slabThickness-.025)
        this.root.add(shadow)
      }
      // The heatmap already forms the top face. Render only the rim to
      // avoid coplanar caps fighting the texture at architectural distances.
      const rim=new THREE.ExtrudeGeometry(shape,{depth:slabThickness,bevelEnabled:false})
      const sides=rim.groups.find(group=>group.materialIndex===1)
      rim.setDrawRange(sides.start,sides.count)
      const slab=new THREE.Mesh(
        rim,
        new THREE.MeshStandardMaterial({
          color:isActive?0x72899f:0x99b2c3, transparent:!isActive,
          opacity:isActive?1:.24,depthWrite:isActive,side:THREE.DoubleSide
        })
      )
      slab.position.set(ox,oy,z-slabThickness)
      slab.renderOrder = i
      this.root.add(slab)

      const border = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(path.map(p=>new THREE.Vector3(ox+p.x,oy+p.y,z+.025))),
        new THREE.LineBasicMaterial({ color: isActive ? 0x087f73 : 0x59758a, transparent: true, opacity: isActive ? .9 : .5 })
      )
      border.renderOrder = 20 + i
      border.userData.floor = l
      this.root.add(border)
      this.floorBorders.push(border)

      if (showLabels && valid.length>1) {
        const label = new THREE.Sprite(new THREE.SpriteMaterial({toneMapped:false,
          map: roundedLabel(l.name || `${i + 1} 层`, isActive ? 'rgba(7,127,115,.96)' : 'rgba(16,36,62,.86)', 320, 84, 32),
          transparent: true, opacity: isActive ? 1 : .78, depthTest: false, depthWrite: false
        }))
        label.scale.set(labelFloorW, labelFloorW * .2625, 1)
        label.position.set(ox-wMeters/2+labelFloorW*.44,oy-hMeters/2-.55,z+.22)
        label.renderOrder = 100
        label.userData.floor = l
        this.root.add(label)
        this.floorLabels.push(label)
      }

      if (showWalls) {
        for (const w of l.w || []) {
          const x1 = (w[0] * l.scale) - wMeters / 2 + ox
          const y1 = hMeters / 2 - (w[1] * l.scale) + oy
          const x2 = (w[2] * l.scale) - wMeters / 2 + ox
          const y2 = hMeters / 2 - (w[3] * l.scale) + oy
          const len = Math.hypot(x2 - x1, y2 - y1)
          if (len < .02) continue
          const thick = Math.max(.06, (w[5] || 10) / 100)
          const color = WALL_PALETTE[(w[4] || 0) % WALL_PALETTE.length]
          const wall = new THREE.Mesh(
            new THREE.BoxGeometry(len, thick, wallHeight),
            new THREE.MeshStandardMaterial({
              color, roughness: .8, metalness: 0, transparent: !isActive||w[4]===3,
              opacity: isActive ? (w[4]===3 ? .48 : 1) : .35, depthWrite: isActive&&w[4]!==3
            })
          )
          wall.position.set((x1 + x2) / 2, (y1 + y2) / 2, z + wallHeight / 2)
          wall.rotation.z = Math.atan2(y2 - y1, x2 - x1)
          wall.renderOrder = 40 + i
          this.root.add(wall)
          if(isActive){
            const edges=new THREE.LineSegments(new THREE.EdgesGeometry(wall.geometry),
              new THREE.LineBasicMaterial({color:0x37556d,opacity:.23,transparent:true}))
            wall.add(edges)
          }
        }
      }

      if (!mapFlags.aps)continue
      for (const [n, a] of (l.a || []).entries()) {
        const ax = (a[0] * l.scale) - wMeters / 2 + ox
        const ay = hMeters / 2 - (a[1] * l.scale) + oy
        const az = z + Math.max(.25, a[4]?.height ?? 2.6)
        const group = new THREE.Group()
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(.47,.52,.18,48),
          new THREE.MeshStandardMaterial({ color: isActive ? 0xfafcfe : 0x9eafbf, roughness: .45, metalness: .1 })
        )
        body.rotation.x = Math.PI / 2
        group.add(body)
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(.29,.055,10,48),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x00bda8 : 0x9cc2d4, transparent: true, opacity: .95 })
        )
        ring.position.z=.1
        group.add(ring)
        const stem=new THREE.Line(new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0,0,-(az-z)+.02),new THREE.Vector3(0,0,-.1)
        ]),new THREE.LineBasicMaterial({color:isActive?0x0e344c:0x668b9a,transparent:true,opacity:.92}))
        group.add(stem)
        const r = radio(a, currentBand)
        const info = `<strong>${escape3d(l.name || `${i + 1} 层`)} · R${n + 1}</strong>
          <span>${escape3d(a[4]?.model || '通用路由器')} · ${a[4]?.height ?? 2.6} m</span>
          <span>${r && !r.off ? `CH ${r.channel} · ${r.width} MHz · ${r.power} dBm` : '当前频段未启用'}</span>`
        group.userData.apInfo = info
        group.userData.apRef = { floorIndex: floorList.indexOf(l), index: n }
        group.userData.floor = l
        group.position.set(ax, ay, az)
        group.renderOrder = 80
        this.root.add(group)
        this.apMeshes.push(group)

        if (showLabels) {
          const apLabel = new THREE.Sprite(new THREE.SpriteMaterial({toneMapped:false,
            map: radioLabel('R'+(n+1),isActive&&r&&!r.off),
            transparent: true, opacity: isActive ? 1 : .62, depthTest: false, depthWrite: false
          }))

          apLabel.userData.anchor=group.position.clone()
          apLabel.renderOrder = 110
          Object.assign(apLabel.userData,group.userData)
          apLabel.userData.apIndex = n
          this.root.add(apLabel)
          this.apLabels.push(apLabel)
        }
        // Dim upper floors slightly in the combined view so the active floor stays legible.
        if(!r || r.off){
          body.material.color.set(0x60788c)
          ring.material.color.set(0xa9b6be)
        }
        if (!isActive) {
          group.traverse(o => {
            if (!o.material) return
            const mats = Array.isArray(o.material) ? o.material : [o.material]
            mats.forEach(m => { if (m.transparent) m.opacity *= .72 })
          })
        }
      }
    }

    const gridSize = Math.max(24,span*2.8)
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / Math.max(1, span / 28)), ...(document.documentElement.dataset.theme === 'dark' ? [0x34506a, 0x1c2c3d] : [0x95b2c2, 0xc0d2dc]))
    grid.position.set((minX+maxX)/2,(minY+maxY)/2,-.44)
    grid.rotation.x = Math.PI / 2
    grid.material.transparent = true
    grid.material.opacity = .19
    grid.material.depthWrite = false
    grid.visible=mapFlags.grid
    this.root.add(grid)

    this.updateCamera()
    this.updateStats(valid)
    this.highlightFloor(null)
    this.renderedKey=key
  }

  updateStats(floors) {
    const aps = floors.reduce((s, l) => s + (l.a?.length || 0), 0)
    const walls = floors.reduce((s, l) => s + (l.w?.length || 0), 0)
    const el = $('viewerStats')
    if (el) el.innerHTML = `
      <div class="viewer-stat"><span>显示楼层</span><b>${floors.length}</b></div>
      <div class="viewer-stat"><span>路由器</span><b>${aps}</b></div>
      <div class="viewer-stat"><span>墙体</span><b>${walls}</b></div>
 <div class="viewer-stat"><span>当前层面积覆盖率</span><b>${$('coverage')?.textContent || '—'}</b></div>`
$('viewerBand').textContent=`${f.name} · ${bands[band()]} · ${$('source').value}`
    $('band3').selectedIndex=band()
    $('layer3').selectedIndex=$('layer').selectedIndex
    $('viewerLevels').replaceChildren(...window.floors.map(l=>{
      const b=document.createElement('button')
      b.innerHTML=`<span>${escape3d(l.name)}</span><small>${l.scale?l.a.length+' 台':'未标定'}</small>`
      b.setAttribute('aria-pressed',l===f)
      b.disabled=!l.scale
      b.title=l.name
      b.onclick=async()=>{
        if(l===f)return
        await show(l)
      }
      return b
    }).reverse())
    const k=$('layer').selectedIndex,s=$('source').selectedIndex
    $('heat3').closest('label').hidden=k===3
    $('fixtures3').closest('label').hidden=!f.fictional||!f.fixtures?.length
    $('cutControl').hidden=!$('walls3').checked
    $('gapControl').hidden=$('solo').checked||floors.length<2
    $('solo').closest('label').hidden=window.floors.length<2
    const legend=$('viewerLegend')
    legend.hidden=k===3||!$('heat3').checked
    const key=colorKey(k,s)
    legend.innerHTML=`<div><b>${s===2?'偏差 · ':''}${$('layer').value}</b>${key.unit}</div>
       <i style="background:linear-gradient(90deg,${key.stops.map(([t,c])=>c+' '+100*t+'%').join(',')})"></i>
       <div>${key.labels.map(v=>`<span>${v}</span>`).join('')}</div>`
    if(!grid.length)legend.textContent='当前层没有可显示的热力数据'
    this.updatePose()
  }
}

const viewer = new Viewer3D()
window.scene3d = viewer

async function openViewer({resume=false}={}) {
  if(!f?.scale)return notifyUser('进入三维视图前请先标定图纸')
  if($('view').open)return
  closeMenus()
  if(activePage!=='plan')switchPage('plan')
  tool(0)
  $('view').show()
  $('view').querySelector(':focus')?.blur()
  syncSpatial()
  try{
    viewer.ensure()
    viewer.resize(false)
    if(viewer.renderedKey===spatialKey()){
      $('pickReadout').hidden=true
      viewer.highlightFloor(null)
      viewer.clearDetail()
      if(!resume || viewer.preset)viewer.setPreset(resume?viewer.preset:'iso')
      else viewer.updateCamera()
    }else{
      await viewer.rebuild({keepView:resume})
    }
  }catch(e){
    closeSpatial()
    notifyUser(viewer.ready?'三维视图暂时无法加载，请检查图纸数据。':'当前浏览器无法启用 WebGL 2，请在支持硬件加速的浏览器打开。','error')
  }
}

$('three').onclick=openViewer
window.openSpatial=openViewer
window.dispatchEvent(new Event('spatial:ready'))
$('reset').onclick=()=>viewer.reset()
$('toPlan').onclick=()=>{closeSpatial();tool(0)}
$('layer3').replaceChildren(...[...$('layer').options].map(o=>new Option(o.textContent)))
for(const id of ['solo','fixtures3','walls3','heat3','labels3','cut3','gap3','layer3','band3']){
  $(id).onchange=()=>{
    if(id==='band3'||id==='layer3'){
      const el=$(id.slice(0,-1))
      el.selectedIndex=$(id).selectedIndex
      el.dispatchEvent(new Event('change'))
      return
    }
    if(id==='walls3')mapFlags.walls=$('walls3').checked
    if(id==='walls3')document.querySelector('[data-map="walls"]').checked=mapFlags.walls
    renderProjectTree()
    viewer.rebuild({keepView:id!=='solo'&&id!=='gap3'})
  }
}
$('gap3').oninput=()=>$('gapValue').textContent=$('gap3').value+' m'
$('cut3').oninput=()=>$('cutValue').textContent=$('cut3').value+'%'
$('view').addEventListener('close',()=>{
  if($('view').open)return
  syncSpatial()
  viewer.token++
  viewer.pointers.clear()
  viewer.gestureMode=null
  viewer.pinch=null
  $('viewport').classList.remove('grabbing')
})
document.querySelectorAll('[data-view-preset]').forEach(button=>{
  button.onclick=()=>viewer.setPreset(button.dataset.viewPreset)
})
window.scene=()=>{if($('view').open)return viewer.rebuild({keepView:true})}
