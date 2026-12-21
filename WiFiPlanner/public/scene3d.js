import * as THREE from './vendor/three.module.min.js'

const $ = id => document.getElementById(id)
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

function materialsFromWindow() {
  return (materials || []).map(m => ({
    name: m[0], loss: [m[1], m[2], m[3]], reference: m[4] || 10
  }))
}

function floorElevation(index, floors, key) {
  return floors.slice(0, index).reduce((sum, l, j) => {
    if (key === 'height') return sum + (l.height ?? 3)
    return sum + (floors[j + 1]?.slab ?? 15)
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

class Viewer3D {
  constructor() {
    this.renderer = null
    this.scene = null
    this.camera = null
    this.root = null
    this.token = 0
    this.yaw = -0.58
    this.pitch = 0.93
    this.distance = 18
    this.target = new THREE.Vector3(0, 0, 0)
    this.dragging = false
    this.panMode = false
    this.last = null
    this.pointers = new Map()
    this.ready = false
    this.apMeshes = []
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
    this.renderer.toneMappingExposure = 1.08
    vp.replaceChildren(this.renderer.domElement)
    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(38, vp.clientWidth / Math.max(1, vp.clientHeight), 0.05, 300)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x7892a3, 2.15))
    const sun = new THREE.DirectionalLight(0xffffff, 2.5)
    sun.position.set(10, -14, 24)
    this.scene.add(sun)
    const rim = new THREE.DirectionalLight(0x89d6e5, 1.1)
    rim.position.set(-14, 8, 10)
    this.scene.add(rim)
    this.root = new THREE.Group()
    this.scene.add(this.root)
    this.bind()
    this.resize()
    this.ready = true
  }

  bind() {
    const vp = $('viewport')
    vp.addEventListener('contextmenu', e => e.preventDefault())
    vp.addEventListener('pointerdown', e => {
      vp.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, [e.clientX, e.clientY])
      this.dragging = true
      this.panMode = e.button !== 0 || e.shiftKey
      this.last = [e.clientX, e.clientY]
    })
    vp.addEventListener('pointermove', e => {
      const prev = this.pointers.get(e.pointerId)
      if (!prev) return
      const p = [e.clientX, e.clientY]
      const dx = p[0] - prev[0], dy = p[1] - prev[1]
      if (this.pointers.size === 2) {
        const other = [...this.pointers.values()].find(v => v !== prev)
        const before = Math.hypot(other[0] - prev[0], other[1] - prev[1])
        const after = Math.hypot(other[0] - p[0], other[1] - p[1])
        this.distance = clamp(this.distance * before / Math.max(1, after), 2.5, 80)
      } else if (this.panMode) {
        const scale = this.distance * 0.0017
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0)
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1)
        this.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale)
      } else {
        this.yaw += dx * 0.007
        this.pitch = clamp(this.pitch + dy * 0.007, 0.12, 1.48)
      }
      this.pointers.set(e.pointerId, p)
      this.updateCamera()
    })
    const end = e => {
      this.pointers.delete(e.pointerId)
      if (!this.pointers.size) this.dragging = false
    }
    vp.addEventListener('pointerup', end)
    vp.addEventListener('pointercancel', end)
    vp.addEventListener('lostpointercapture', end)
    vp.addEventListener('wheel', e => {
      e.preventDefault()
      this.distance = clamp(this.distance * Math.exp(e.deltaY * 0.001), 2.5, 80)
      this.updateCamera()
    }, { passive: false })
    window.addEventListener('resize', () => {
      if ($('view')?.open) this.resize()
    })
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
    this.yaw = -0.58
    this.pitch = 0.93
    this.distance = 18
    this.target.set(0, 0, 0)
    this.updateCamera()
  }

  updateCamera() {
    if (!this.camera) return
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch)
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.distance,
      this.target.y + Math.cos(this.yaw) * cp * this.distance,
      this.target.z + sp * this.distance
    )
    this.camera.lookAt(this.target)
    this.render()
  }

  render() {
    if (!this.renderer || !this.scene || !this.camera) return
    this.renderer.render(this.scene, this.camera)
  }

  async rebuild() {
    this.ensure()
    const token = ++this.token
    const floorList = floors || []
    const active = f
    const solo = !!$('solo')?.checked
    const showWalls = !!$('walls3')?.checked
    const layer = $('layer')?.selectedIndex ?? 0
    const opacity = (100 - (+$('opacity')?.value || 35)) / 100
    disposeGroup(this.root)
    this.root.clear()
    this.apMeshes = []
    if (!floorList.length) return

    const valid = floorList.filter(l => l.scale && (!solo || l === active))
    if (!valid.length) return
    const maxX = Math.max(...floorList.map(l => (l.width || 1200) * (l.scale || .025)))
    const maxY = Math.max(...floorList.map(l => (l.heightPx || 720) * (l.scale || .025)))
    const totalH = floorList.reduce((s, l, i) => s + (l.height ?? 3) + (i ? (floorList[i].slab ?? 15) / 100 : 0), 0)
    const span = Math.max(maxX, maxY, totalH, 4)
    const unit = 12 / span
    this.distance = 17 + span * .45
    this.target.set(0, 0, totalH * unit * .42)
    this.root.scale.setScalar(unit)

    const baseZ = -totalH / 2
    const allPoints = []
    for (const [i, l] of floorList.entries()) {
      if (!l.scale || (solo && l !== active)) continue
      const wMeters = (l.width || 1200) * l.scale
      const hMeters = (l.heightPx || 720) * l.scale
      const z = floorElevation(i, floorList, 'height') - totalH / 2
      const ox = (l.dx || 0) - (active?.dx || 0)
      const oy = (l.dy || 0) - (active?.dy || 0)
      const isActive = l === active
      allPoints.push([ox - wMeters / 2, oy - hMeters / 2, z])
      allPoints.push([ox + wMeters / 2, oy + hMeters / 2, z])

      // Floor plan surface, with a heat overlay generated by the same engine
      // as the 2D workspace. The overlay is intentionally semi-transparent so
      // architectural linework remains legible.
      const c = document.createElement('canvas')
      c.width = l.width || 1200
      c.height = l.heightPx || 720
      const g = c.getContext('2d')
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, c.width, c.height)
      if (l.img) {
        const im = new Image()
        im.src = l.img
        try { await im.decode() } catch {}
        g.drawImage(im, 0, 0, c.width, c.height)
      }
      if (layer !== 3 && typeof surface === 'function') {
        const h = document.createElement('canvas')
        const result = surface(l, band(), +$('source')?.selectedIndex || 0, layer, c.width, c.height, h)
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
          map: tex, roughness: .82, metalness: 0, transparent: true,
          opacity: isActive ? 1 : .72, side: THREE.DoubleSide
        })
      )
      plane.position.set(ox, oy, z)
      this.root.add(plane)

      // A subtle glass slab gives each floor physical separation.
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(wMeters, hMeters, Math.max(.08, (l.slab ?? 15) / 100)),
        new THREE.MeshPhysicalMaterial({
          color: isActive ? 0x8bc9d2 : 0x9eb5c2, transparent: true,
          opacity: .16, roughness: .35, metalness: .05, depthWrite: false
        })
      )
      slab.position.set(ox, oy, z - .09)
      this.root.add(slab)

      // Floor label rendered as a textured sprite.
      const labelCanvas = document.createElement('canvas')
      labelCanvas.width = 320; labelCanvas.height = 78
      const lg = labelCanvas.getContext('2d')
      lg.fillStyle = isActive ? 'rgba(8,127,115,.95)' : 'rgba(16,36,62,.82)'
      lg.roundRect(3, 3, 314, 72, 18); lg.fill()
      lg.fillStyle = '#fff'; lg.font = '600 30px "Microsoft YaHei", sans-serif'
      lg.textBaseline = 'middle'; lg.fillText(l.name || `${i + 1} 层`, 20, 40)
      const label = new THREE.Sprite(new THREE.SpriteMaterial({
        map: new THREE.CanvasTexture(labelCanvas), transparent: true, depthTest: false
      }))
      label.scale.set(6.4, 1.6, 1)
      label.position.set(ox - wMeters / 2 - 3.1, oy + hMeters / 2 + .55, z + .5)
      this.root.add(label)

      if (showWalls) {
        const wallHeight = Math.max(.1, (l.height ?? 3) * .93)
        for (const w of l.w || []) {
          const x1 = (w[0] * l.scale) - wMeters / 2 + ox
          const y1 = (w[1] * l.scale) - hMeters / 2 + oy
          const x2 = (w[2] * l.scale) - wMeters / 2 + ox
          const y2 = (w[3] * l.scale) - hMeters / 2 + oy
          const len = Math.hypot(x2 - x1, y2 - y1)
          if (len < .02) continue
          const thick = Math.max(.05, (w[5] || 10) / 100)
          const mat = materialsFromWindow()[w[4]]
          const color = new THREE.Color().setHSL(.54 - Math.min(.35, (w[4] || 0) * .028), .42, isActive ? .38 : .50)
          const wall = new THREE.Mesh(
            new THREE.BoxGeometry(len, thick, wallHeight),
            new THREE.MeshStandardMaterial({
              color, roughness: .72, metalness: .05, transparent: true,
              opacity: isActive ? .72 : .34, depthWrite: false
            })
          )
          wall.position.set((x1 + x2) / 2, (y1 + y2) / 2, z + wallHeight / 2)
          wall.rotation.z = Math.atan2(y2 - y1, x2 - x1)
          wall.userData.wall = w
          this.root.add(wall)
        }
      }

      for (const [n, a] of (l.a || []).entries()) {
        const ax = (a[0] * l.scale) - wMeters / 2 + ox
        const ay = (a[1] * l.scale) - hMeters / 2 + oy
        const az = z + Math.max(.25, a[4]?.height ?? 2.6)
        const group = new THREE.Group()
        const body = new THREE.Mesh(
          new THREE.CylinderGeometry(.30, .36, .16, 28),
          new THREE.MeshStandardMaterial({ color: isActive ? 0x087f73 : 0x536b7c, roughness: .35, metalness: .35 })
        )
        body.rotation.x = Math.PI / 2
        group.add(body)
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(.43, .045, 10, 36),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x31e0c7 : 0x8fb2c4 })
        )
        ring.position.z = .05
        group.add(ring)
        // An upright signal marker makes the AP visible from oblique angles.
        const stem = new THREE.Mesh(
          new THREE.CylinderGeometry(.035, .035, .85, 10),
          new THREE.MeshBasicMaterial({ color: isActive ? 0x1ab9a4 : 0x87a9ba })
        )
        stem.rotation.x = Math.PI / 2
        stem.position.z = .42
        group.add(stem)
        group.position.set(ax, ay, az)
        group.userData.ap = a
        group.userData.apIndex = n
        this.root.add(group)
        this.apMeshes.push(group)

        const apCanvas = document.createElement('canvas')
        apCanvas.width = 160; apCanvas.height = 80
        const ag = apCanvas.getContext('2d')
        ag.fillStyle = isActive ? 'rgba(7,127,115,.96)' : 'rgba(45,73,96,.9)'
        ag.beginPath(); ag.roundRect(4, 4, 152, 72, 22); ag.fill()
        ag.fillStyle = '#fff'; ag.font = '700 40px Inter, sans-serif'
        ag.textAlign = 'center'; ag.textBaseline = 'middle'; ag.fillText('R' + (n + 1), 80, 42)
        const apLabel = new THREE.Sprite(new THREE.SpriteMaterial({
          map: new THREE.CanvasTexture(apCanvas), transparent: true, depthTest: false
        }))
        apLabel.scale.set(2.1, 1.05, 1)
        apLabel.position.set(ax + .85, ay - .8, az + .85)
        this.root.add(apLabel)
      }
    }

    // Ground shadow and scale grid.
    const grid = new THREE.GridHelper(32, 32, 0x9ab6c5, 0xbfd1dc)
    grid.position.z = -totalH / 2 - .22
    grid.rotation.x = Math.PI / 2
    grid.material.transparent = true; grid.material.opacity = .35
    this.root.add(grid)

    this.updateCamera()
    this.updateStats(valid)
  }

  updateStats(floors) {
    const aps = floors.reduce((s, l) => s + (l.a?.length || 0), 0)
    const walls = floors.reduce((s, l) => s + (l.w?.length || 0), 0)
    const el = $('viewerStats')
    if (el) el.innerHTML = `<div class="viewer-stat"><span>显示楼层</span><b>${floors.length}</b></div><div class="viewer-stat"><span>路由器</span><b>${aps}</b></div><div class="viewer-stat"><span>墙体</span><b>${walls}</b></div>`
  }
}

const viewer = new Viewer3D()
window.scene3d = viewer

// Scene3D is loaded after scene.js and tools.js. Replace the CSS-based
// `scene()` entry point only after all globals are initialized.
window.addEventListener('DOMContentLoaded', () => {
  if ($('three')) {
    $('three').onclick = async () => {
      if (!f?.scale) return alert('请先标定图纸')
      if (!$('view')?.open) $('view').showModal()
      viewer.ensure()
      viewer.reset()
      await viewer.rebuild()
    }
  }
  if ($('reset')) $('reset').onclick = () => viewer.reset()
  if ($('solo')) $('solo').onchange = () => viewer.rebuild()
  if ($('walls3')) $('walls3').onchange = () => viewer.rebuild()
})

// Expose a safe render hook for the legacy controls that call scene().
const legacyScene = window.scene
window.scene = async () => {
  if ($('view')?.open) {
    if (!viewer.ready) viewer.ensure()
    await viewer.rebuild()
  } else if (typeof legacyScene === 'function') {
    return legacyScene()
  }
}
