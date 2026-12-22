import * as THREE from './vendor/three.module.min.js'

const $ = id => document.getElementById(id)
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const escape3d = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]))

function floorElevation(index, floors, key) {
  return floors.slice(0, index).reduce((sum, l, j) => {
    if (key === 'height') return sum + (l.height ?? 3)
    return sum + (floors[j + 1]?.slab ?? 15) / 100
  }, 0)
}

function disposeGroup(root) {
  root.traverse(o => {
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
  g.fillStyle = '#fff'
  g.font = `600 ${fontSize}px "Microsoft YaHei", "Noto Sans SC", sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, width / 2, height / 2 + 2)
  return new THREE.CanvasTexture(canvas)
}

const WALL_PALETTE = [
  0x5d7587, 0x6f879a, 0x8a7a66, 0x5f8a86, 0x8d6468, 0x667b91,
  0x7a8590, 0x6d8d87, 0x72808f, 0x8a7a66, 0x6b7681, 0x4f6173
]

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
    this.labelApOffset = 1.2
    this.fov = 36
    this.raycaster = new THREE.Raycaster()
    this.pointerNdc = new THREE.Vector2()
    this.observer = null
  }

  ensure() {
    if (this.ready) return
    const vp = $('viewport')
    if (!vp) return
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.renderer.setSize(vp.clientWidth, vp.clientHeight, false)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.06
    vp.replaceChildren(this.renderer.domElement)
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(36, vp.clientWidth / Math.max(1, vp.clientHeight), 0.05, 2000)
    // The architectural model uses Z as its vertical axis. Keeping the
    // camera up vector aligned with Z prevents roll while orbiting.
    this.camera.up.set(0, 0, 1)
    this.fov = 36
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
    this.resize()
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
      vp.classList.add('grabbing')
    })
    vp.addEventListener('pointermove', e => {
      const prev = this.pointers.get(e.pointerId)
      if (!prev) return
      const dx = e.clientX - prev.x
      const dy = e.clientY - prev.y
      if (this.downPoint && Math.hypot(e.clientX - this.downPoint[0], e.clientY - this.downPoint[1]) > 3) this.moved = true
      prev.x = e.clientX
      prev.y = e.clientY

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
        this.pitch = clamp(this.pitch + dy * 0.006, 0.12, 1.48)
      }
      this.updateCamera()
      if (this.pointers.size === 1) this.highlightFloor(this.rayFloor(e))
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
    vp.addEventListener('pointerleave', () => this.highlightFloor(null))
    vp.addEventListener('wheel', e => {
      e.preventDefault()
      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY
      const factor = Math.exp(clamp(delta, -240, 240) * 0.0012)
      this.distance = clamp(this.distance * factor, this.minDistance, this.maxDistance)
      this.updateCamera()
    }, { passive: false })
    vp.addEventListener('dblclick', e => {
      e.preventDefault()
      this.reset()
    })
    window.addEventListener('keydown', e => {
      if (!$('view')?.open) return
      const key = e.key.toLowerCase()
      if (key === 'r') this.reset()
      else if (key === 't') this.setPreset('top')
      else if (key === 'f') this.setPreset('front')
      else if (key === 'i') this.setPreset('iso')
      else if (key === 'escape') $('view').close()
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

  async pick(e) {
    if (!this.camera) return
    const vp = $('viewport'), r = vp.getBoundingClientRect()
    this.pointerNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const apHits = this.apMeshes.length ? this.raycaster.intersectObjects(this.apMeshes, true) : []
    const info = $('viewerSelection')
    let obj = apHits[0]?.object
    while (obj && !obj.userData?.apInfo) obj = obj.parent
    if (obj?.userData?.apInfo) {
      if (info) {
        const ref = obj.userData.apRef
        info.innerHTML = obj.userData.apInfo +
          (ref ? `<button class="viewer-jump" data-floor-index="${ref.floorIndex}" data-ap-index="${ref.index}">在平面图中定位</button>` : '')
        info.hidden = false
        const jump = info.querySelector('.viewer-jump')
        if (jump) jump.onclick = async () => {
          const target = floors[+jump.dataset.floorIndex]
          if (!target) return
          $('view').close()
          if (target !== f) await show(target)
          const ap = target.a[+jump.dataset.apIndex]
          if (ap) { tool(0); select(ap) }
        }
      }
      return
    }
    if (info) info.hidden = true
    const planeHits = this.floorPlanes.length ? this.raycaster.intersectObjects(this.floorPlanes, false) : []
    if (planeHits.length) {
      const l = planeHits[0].object.userData.floor
      if (l && l.scale && l !== f) {
        await show(l)
        if ($('view')?.open) this.rebuild({ keepView: true })
      }
    }
  }

  rayFloor(e) {
    if (!this.floorPlanes.length || !this.camera) return null
    const vp = $('viewport'), r = vp.getBoundingClientRect()
    this.pointerNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    this.raycaster.setFromCamera(this.pointerNdc, this.camera)
    const hits = this.raycaster.intersectObjects(this.floorPlanes, false)
    return hits.length ? hits[0].object.userData.floor : null
  }

  highlightFloor(floor) {
    if (floor === this.hoverFloor) return
    this.hoverFloor = floor
    const vp = $('viewport')
    if (vp) vp.style.cursor = floor && floor !== f ? 'pointer' : ''
    for (const plane of this.floorPlanes) {
      const active = plane.userData.floor === f
      const hover = plane.userData.floor === floor && !active
      plane.material.opacity = active ? 1 : hover ? .88 : .7
      plane.material.color.setHex(hover ? 0xb8f5ec : 0xffffff)
    }
    for (const border of this.floorBorders) {
      const l = border.userData.floor
      const active = l === f
      border.material.color.setHex(active ? 0x087f73 : l === floor ? 0x0fb5a3 : 0x59758a)
      border.material.opacity = active ? .95 : l === floor ? .95 : .45
    }
  }

  resize() {
    const vp = $('viewport')
    if (!vp || !this.renderer) return
    const w = Math.max(1, vp.clientWidth), h = Math.max(1, vp.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.render()
  }

  reset() {
    this.yaw = this.home.yaw
    this.pitch = this.home.pitch
    this.distance = this.home.distance
    this.target.fromArray(this.home.target)
    this.highlightFloor(null)
    this.updateCamera()
  }

  setPreset(name) {
    const target = new THREE.Vector3().fromArray(this.home.target)
    if (name === 'top') {
      this.yaw = 0
      this.pitch = 1.47
    } else if (name === 'front') {
      this.yaw = 0
      this.pitch = 0.32
    } else if (name === 'iso') {
      this.yaw = -0.62
      this.pitch = 0.74
    }
    this.target.copy(target)
    this.distance = this.home.presets?.[name] ?? this.home.distance
    this.updateCamera()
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
    this.camera.lookAt(this.target)
    this.camera.updateMatrixWorld()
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
    for (const id of ['viewerPose', 'viewerPoseOverlay']) {
      const el = $(id)
      if (el) el.textContent = text
    }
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
    const tanV = Math.tan((this.fov * Math.PI / 180) / 2) / margin
    const tanH = tanV * aspect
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
    const floorList = floors || []
    const active = f
    const solo = !!$('solo')?.checked
    const showWalls = !!$('walls3')?.checked
    const showHeat = $('heat3') ? !!$('heat3').checked : true
    const showLabels = $('labels3') ? !!$('labels3').checked : true
    const layer = $('layer')?.selectedIndex ?? 0
    const source = +($('source')?.selectedIndex || 0)
    const currentBand = band()
    const opacity = (100 - (+$('opacity')?.value || 35)) / 100
    disposeGroup(this.root)
    this.root.clear()
    this.apMeshes = []
    this.floorPlanes = []
    this.floorBorders = []
    this.floorLabels = []
    this.apLabels = []
    this.hoverFloor = null
    if ($('viewerSelection')) $('viewerSelection').hidden = true
    if (!floorList.length) return

    const valid = floorList.filter(l => l.scale && (!solo || l === active))
    if (!valid.length) return
    const offsets = valid.map(l => ({
      l,
      ox: (l.dx || 0) - (active?.dx || 0),
      oy: (active?.dy || 0) - (l.dy || 0),
      w: (l.width || 1200) * l.scale,
      h: (l.heightPx || 720) * l.scale
    }))
    const minX = Math.min(...offsets.map(o => o.ox - o.w / 2))
    const maxX = Math.max(...offsets.map(o => o.ox + o.w / 2))
    const minY = Math.min(...offsets.map(o => o.oy - o.h / 2))
    const maxY = Math.max(...offsets.map(o => o.oy + o.h / 2))
    const span = Math.max(maxX - minX, maxY - minY, 4)
    const totalH = valid.reduce((s, l, i) => s + (l.height ?? 3) + (i ? (l.slab ?? 15) / 100 : 0), 0)
    const baseZ = -totalH / 2
    const centerZ = baseZ + totalH / 2
    this.bounds = {
      minX, maxX, minY, maxY,
      minZ: baseZ - .4,
      maxZ: baseZ + totalH + .8
    }
    this.minDistance = Math.max(3, span * 0.1)
    this.maxDistance = Math.max(120, span * 6)
    const homeYaw = -0.62, homePitch = 0.74
    this.home = {
      yaw: homeYaw, pitch: homePitch,
      distance: this.fitDistance(homeYaw, homePitch, 1.04),
      target: [(minX + maxX) / 2, (minY + maxY) / 2, centerZ],
      presets: {
        iso: this.fitDistance(homeYaw, homePitch, 1.04),
        top: this.fitDistance(0, 1.47, 1.04),
        front: this.fitDistance(0, 0.32, 1.06)
      }
    }
    if (!keepView) {
      this.yaw = this.home.yaw
      this.pitch = this.home.pitch
      this.distance = this.home.distance
      this.target.fromArray(this.home.target)
    }

    const labelFloorW = clamp(span * 0.1, 2.6, 8)
    const labelApW = clamp(span * 0.034, 1.15, 2.6)
    const apOffset = clamp(span * 0.026, .6, 2.2)
    this.labelApOffset = apOffset

    for (const [i, l] of valid.entries()) {
      if (token !== this.token) return
      const wMeters = (l.width || 1200) * l.scale
      const hMeters = (l.heightPx || 720) * l.scale
      const fullIndex = floorList.indexOf(l)
      const z = (fullIndex > 0 ? floorElevation(fullIndex, floorList, 'height') : 0) + baseZ
      const ox = (l.dx || 0) - (active?.dx || 0)
      const oy = (active?.dy || 0) - (l.dy || 0)
      const isActive = l === active

      const c = document.createElement('canvas')
      c.width = Math.min(2200, l.width || 1200)
      c.height = Math.round(c.width * (l.heightPx || 720) / (l.width || 1200))
      const g = c.getContext('2d')
      g.fillStyle = isActive ? '#f9fdfc' : '#f2f6f8'
      g.fillRect(0, 0, c.width, c.height)
      if (l.img) {
        const im = new Image()
        im.src = l.img
        try { await im.decode() } catch {}
        if (token !== this.token) return
        g.drawImage(im, 0, 0, c.width, c.height)
      }
      if (showHeat && layer !== 3 && typeof surface === 'function') {
        const h = document.createElement('canvas')
        const result = surface(l, currentBand, source, layer, c.width, c.height, h)
        if (result) {
          g.globalAlpha = opacity
          g.globalCompositeOperation = 'multiply'
          g.drawImage(h, 0, 0, c.width, c.height)
          g.globalAlpha = 1
          g.globalCompositeOperation = 'source-over'
        }
      }
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(wMeters, hMeters),
        new THREE.MeshStandardMaterial({
          map: tex, roughness: .88, metalness: 0,
          transparent: true, opacity: isActive ? 1 : .7,
          depthWrite: false, side: THREE.DoubleSide
        })
      )
      plane.position.set(ox, oy, z)
      plane.renderOrder = 10 + i
      plane.userData.floor = l
      this.root.add(plane)
      this.floorPlanes.push(plane)

      const slabThickness = Math.max(.08, (l.slab ?? 15) / 100)
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(wMeters, hMeters, slabThickness),
        new THREE.MeshPhysicalMaterial({
          color: isActive ? 0x7fbfc5 : 0x9db4c2,
          transparent: true, opacity: isActive ? .5 : .3,
          roughness: .6, metalness: 0, depthWrite: false
        })
      )
      slab.position.set(ox, oy, z - slabThickness / 2)
      slab.renderOrder = i
      this.root.add(slab)

      const border = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(ox - wMeters / 2, oy - hMeters / 2, z + .025),
          new THREE.Vector3(ox + wMeters / 2, oy - hMeters / 2, z + .025),
          new THREE.Vector3(ox + wMeters / 2, oy + hMeters / 2, z + .025),
          new THREE.Vector3(ox - wMeters / 2, oy + hMeters / 2, z + .025)
        ]),
        new THREE.LineBasicMaterial({ color: isActive ? 0x087f73 : 0x59758a, transparent: true, opacity: isActive ? .9 : .5 })
      )
      border.renderOrder = 20 + i
      border.userData.floor = l
      this.root.add(border)
      this.floorBorders.push(border)

      if (showLabels) {
        const label = new THREE.Sprite(new THREE.SpriteMaterial({
          map: roundedLabel(l.name || `${i + 1} 层`, isActive ? 'rgba(7,127,115,.96)' : 'rgba(16,36,62,.86)', 320, 84, 32),
          transparent: true, opacity: isActive ? 1 : .78, depthTest: false, depthWrite: false
        }))
        label.scale.set(labelFloorW, labelFloorW * .2625, 1)
        // Stack floor labels outside the front-left corner so stacked plans stay readable in top view.
        const labelStep = Math.max(.42, labelFloorW * .3)
        label.position.set(
          ox - wMeters / 2 - labelFloorW * .58,
          oy - hMeters / 2 - labelFloorW * .12 - fullIndex * labelStep,
          z + .05
        )
        label.renderOrder = 100
        label.userData.floor = l
        this.root.add(label)
        this.floorLabels.push(label)
      }

      if (showWalls) {
        const wallHeight = Math.max(.1, Math.min((l.height ?? 3) * .92, 1.4))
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
              color, roughness: .8, metalness: 0, transparent: !isActive,
              opacity: isActive ? 1 : .5, depthWrite: isActive
            })
          )
          wall.position.set((x1 + x2) / 2, (y1 + y2) / 2, z + wallHeight / 2)
          wall.rotation.z = Math.atan2(y2 - y1, x2 - x1)
          wall.renderOrder = 40 + i
          this.root.add(wall)
        }
      }

      for (const [n, a] of (l.a || []).entries()) {
        const ax = (a[0] * l.scale) - wMeters / 2 + ox
        const ay = hMeters / 2 - (a[1] * l.scale) + oy
        const az = z + Math.max(.25, a[4]?.height ?? 2.6)
        const group = new THREE.Group()
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(.36, .42, .2, 32),
          new THREE.MeshStandardMaterial({ color: isActive ? 0x0b8c7f : 0x5b7589, roughness: .28, metalness: .45 })
        )
        body.rotation.x = Math.PI / 2
        group.add(body)
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(.52, .06, 12, 48),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x45f0d8 : 0x9cc2d4, transparent: true, opacity: .95 })
        )
        group.add(ring)
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(.05, .05, 1.1, 12),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x1fc0aa : 0x8db0c2, transparent: true, opacity: .8 })
        )
        stem.rotation.x = Math.PI / 2
        stem.position.z = .55
        group.add(stem)
        const tip = new THREE.Mesh(
          new THREE.SphereGeometry(.1, 16, 12),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x6bfbe6 : 0xb9d8e6 })
        )
        tip.position.z = 1.12
        group.add(tip)
        const r = radio(a, currentBand)
        const info = `<strong>${l.name || `${i + 1} 层`} · R${n + 1}</strong>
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
          const apLabel = new THREE.Sprite(new THREE.SpriteMaterial({
            map: roundedLabel('R' + (n + 1), isActive ? 'rgba(7,127,115,.96)' : 'rgba(45,73,96,.92)', 160, 78, 38),
            transparent: true, opacity: isActive ? 1 : .62, depthTest: false, depthWrite: false
          }))
          apLabel.scale.set(labelApW, labelApW * .48, 1)
          const stagger = (fullIndex % 2 ? 1 : -1) * apOffset * .42
          apLabel.position.set(ax + apOffset + stagger, ay - apOffset, az + apOffset * 1.1)
          apLabel.renderOrder = 110
          apLabel.userData.floor = l
          apLabel.userData.apIndex = n
          this.root.add(apLabel)
          this.apLabels.push(apLabel)
        }
        // Dim upper floors slightly in the combined view so the active floor stays legible.
        if (!isActive) {
          group.traverse(o => {
            if (!o.material) return
            const mats = Array.isArray(o.material) ? o.material : [o.material]
            mats.forEach(m => { if (m.transparent) m.opacity *= .72 })
          })
        }
      }
    }

    const gridSize = Math.max(24, span * 1.55)
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / Math.max(1, span / 28)), ...(document.documentElement.dataset.theme === 'dark' ? [0x34506a, 0x1c2c3d] : [0x95b2c2, 0xc0d2dc]))
    grid.position.z = baseZ - .24
    grid.rotation.x = Math.PI / 2
    grid.material.transparent = true
    grid.material.opacity = .38
    grid.material.depthWrite = false
    this.root.add(grid)

    this.updateCamera()
    this.updateStats(valid)
    this.highlightFloor(null)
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
    const sub = $('viewerBand')
    if (sub) sub.textContent = `${bands[band()]} · ${$('layer')?.value || '信号强度'} · ${$('source')?.value || '规划预测'}`
    const heatOption = $('heat3')?.closest('label')
    if (heatOption) heatOption.hidden = ($('layer')?.selectedIndex ?? 0) === 3
    this.updatePose()
  }
}

const viewer = new Viewer3D()
window.scene3d = viewer

async function openViewer() {
  if (!f?.scale) return alert('请先标定图纸')
  if (!$('view')?.open) $('view').showModal()
  viewer.ensure()
  await viewer.rebuild({ keepView: false })
  viewer.reset()
}

window.addEventListener('DOMContentLoaded', () => {
  if ($('three')) $('three').onclick = openViewer
  if ($('reset')) $('reset').onclick = () => viewer.reset()
  for (const id of ['solo', 'walls3', 'heat3', 'labels3']) {
    if ($(id)) $(id).onchange = () => viewer.rebuild({ keepView: id !== 'solo' })
  }
  document.querySelectorAll('[data-view-preset]').forEach(button => {
    button.onclick = () => viewer.setPreset(button.dataset.viewPreset)
  })
})

const legacyScene = window.scene
window.scene = async () => {
  if ($('view')?.open) {
    if (!viewer.ready) viewer.ensure()
    await viewer.rebuild({ keepView: true })
  } else if (typeof legacyScene === 'function') {
    return legacyScene()
  }
}
