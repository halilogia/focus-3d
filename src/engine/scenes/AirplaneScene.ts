import * as THREE from 'three'
import type { EngineStateSnapshot } from '../../types'
import type {
  FocusScene,
  SceneCameraDefaults,
  SceneInitContext,
  ScenePostConfig,
} from '../types'
import { disposeObject3D } from '../utils/dispose'
import { GLSL_NOISE_CHUNK } from '../utils/shaders'
import { createCloudPuffTexture, createRadialGlowTexture } from '../utils/textures'

const WIN_W = 1.60
const WIN_H = 1.98
const WIN_HALF_W = WIN_W * 0.5
const WIN_HALF_H = WIN_H * 0.5
const WIN_EXPONENT = 3.4

interface CloudStratumItem {
  group: THREE.Group
  x0: number
  y: number
  z: number
  speed: number
  bobPhase: number
  materials: THREE.SpriteMaterial[]
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function evalSuperellipse(theta: number, halfW: number, halfH: number, exp = WIN_EXPONENT): [number, number] {
  const cosT = Math.cos(theta)
  const sinT = Math.sin(theta)
  const p = 2 / exp
  return [
    Math.sign(cosT) * Math.pow(Math.abs(cosT), p) * halfW,
    Math.sign(sinT) * Math.pow(Math.abs(sinT), p) * halfH,
  ]
}

function evalSuperellipseNormal(theta: number, halfW: number, halfH: number): [number, number] {
  const eps = 0.002
  const [x1, y1] = evalSuperellipse(theta + eps, halfW, halfH)
  const [x0, y0] = evalSuperellipse(theta - eps, halfW, halfH)
  const tx = x1 - x0
  const ty = y1 - y0
  const len = Math.hypot(tx, ty) || 1
  return [ty / len, -tx / len]
}

function createSuperellipseShape(halfW: number, halfH: number, segments = 128): THREE.Shape {
  const shape = new THREE.Shape()
  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2
    const [x, y] = evalSuperellipse(theta, halfW, halfH)
    if (i === 0) {
      shape.moveTo(x, y)
    } else {
      shape.lineTo(x, y)
    }
  }
  return shape
}

function fuselageCurveZ(x: number, y: number): number {
  return -0.14 * y * y - 0.012 * x * x
}

function applyFuselageCurvature(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geometry.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    pos.setZ(i, z + fuselageCurveZ(x, y))
  }
  pos.needsUpdate = true
  geometry.computeVertexNormals()
  return geometry
}

function createCurvedFrameRingGeometry(
  profile: Array<[number, number]>,
  angSegs = 128
): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const ringCount = profile.length
  const stride = angSegs + 1

  for (let r = 0; r < ringCount; r++) {
    const [rOff, zOff] = profile[r]
    const v = r / Math.max(ringCount - 1, 1)
    for (let a = 0; a <= angSegs; a++) {
      const theta = (a / angSegs) * Math.PI * 2
      const [bx, by] = evalSuperellipse(theta, WIN_HALF_W, WIN_HALF_H)
      const [nx, ny] = evalSuperellipseNormal(theta, WIN_HALF_W, WIN_HALF_H)
      const x = bx + nx * rOff
      const y = by + ny * rOff
      const z = zOff + fuselageCurveZ(x, y)
      positions.push(x, y, z)
      uvs.push(a / angSegs, v)
    }
  }

  for (let r = 0; r < ringCount - 1; r++) {
    for (let a = 0; a < angSegs; a++) {
      const i0 = r * stride + a
      const i1 = i0 + 1
      const i2 = i0 + stride
      const i3 = i2 + 1
      indices.push(i0, i2, i1)
      indices.push(i1, i2, i3)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createCurvedCabinWallGeometry(
  outerW: number,
  outerH: number,
  angSegs = 128,
  radSegs = 30
): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const outerHalfW = outerW * 0.5
  const outerHalfH = outerH * 0.5

  for (let r = 0; r <= radSegs; r++) {
    const t = r / radSegs
    const easeT = t * t * (3 - 2 * t)
    for (let a = 0; a <= angSegs; a++) {
      const theta = (a / angSegs) * Math.PI * 2
      const [ix, iy] = evalSuperellipse(theta, WIN_HALF_W, WIN_HALF_H)

      const cosT = Math.cos(theta)
      const sinT = Math.sin(theta)
      const scaleRect = Math.min(
        outerHalfW / Math.max(Math.abs(cosT), 1e-4),
        outerHalfH / Math.max(Math.abs(sinT), 1e-4)
      )
      const ox = cosT * scaleRect
      const oy = sinT * scaleRect

      const x = THREE.MathUtils.lerp(ix, ox, easeT)
      const y = THREE.MathUtils.lerp(iy, oy, easeT)
      const z = fuselageCurveZ(x, y)

      positions.push(x, y, z)
      uvs.push(x / outerW + 0.5, y / outerH + 0.5)
    }
  }

  const stride = angSegs + 1
  for (let r = 0; r < radSegs; r++) {
    for (let a = 0; a < angSegs; a++) {
      const i0 = r * stride + a
      const i1 = i0 + 1
      const i2 = i0 + stride
      const i3 = i2 + 1
      indices.push(i0, i2, i1)
      indices.push(i1, i2, i3)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createLoftedSweptWingGeometry(): THREE.BufferGeometry {
  const spanStations = 20
  const profilePoints = 32

  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const airfoilCoords: Array<[number, number]> = []
  for (let p = 0; p <= profilePoints; p++) {
    const angle = (p / profilePoints) * Math.PI * 2
    const xc = 0.5 * (1 + Math.cos(angle))
    const yt =
      0.62 *
      (0.2969 * Math.sqrt(Math.max(xc, 0)) -
        0.126 * xc -
        0.3516 * xc * xc +
        0.2843 * xc * xc * xc -
        0.1015 * xc * xc * xc * xc)
    const camber = 0.025 * Math.sin(xc * Math.PI)
    const yc = Math.sin(angle) >= 0 ? camber + yt : camber - yt * 0.72
    airfoilCoords.push([xc, yc])
  }

  for (let s = 0; s <= spanStations; s++) {
    const u = s / spanStations
    const chord = THREE.MathUtils.lerp(3.55, 1.02, Math.pow(u, 0.92))
    const thicknessScale = THREE.MathUtils.lerp(1.0, 0.68, u)
    const leX = THREE.MathUtils.lerp(5.8, -1.75, u)
    const baseY = THREE.MathUtils.lerp(-3.55, -2.55, Math.pow(u, 1.12))
    const zSpan = THREE.MathUtils.lerp(-12.2, -23.6, u)

    for (let p = 0; p <= profilePoints; p++) {
      const [xc, yc] = airfoilCoords[p]
      const x = leX - xc * chord
      const y = baseY + yc * chord * thicknessScale
      positions.push(x, y, zSpan)
      // UV: u = span (0..1), v = chord fraction xc (0 leading edge -> 1 trailing edge)
      uvs.push(u, xc)
    }
  }

  const stride = profilePoints + 1
  for (let s = 0; s < spanStations; s++) {
    for (let p = 0; p < profilePoints; p++) {
      const a = s * stride + p
      const b = a + 1
      const c = a + stride
      const d = c + 1
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createCabinWallTexture(): THREE.CanvasTexture {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  if (ctx) {
    ctx.fillStyle = '#252b38'
    ctx.fillRect(0, 0, size, size)

    // Fine composite micro-grain
    const rng = seededRandom(7104)
    for (let i = 0; i < 6500; i++) {
      const x = rng() * size
      const y = rng() * size
      const v = 32 + Math.floor(rng() * 20)
      ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 12}, 0.14)`
      ctx.fillRect(x, y, 2, 1)
    }

    // Subtle vertical cabin panel seams
    const seams = [0.16, 0.34, 0.66, 0.84]
    for (const sx of seams) {
      const px = Math.round(sx * size)
      ctx.fillStyle = 'rgba(10, 12, 18, 0.55)'
      ctx.fillRect(px, 0, 2, size)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.05)'
      ctx.fillRect(px + 2, 0, 1, size)
    }

    // Subtle horizontal acoustic molding lines
    ctx.fillStyle = 'rgba(12, 15, 22, 0.35)'
    ctx.fillRect(0, Math.round(size * 0.25), size, 2)
    ctx.fillRect(0, Math.round(size * 0.72), size, 2)
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  tex.needsUpdate = true
  return tex
}

function createWingSurfaceTextures(): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const w = 1024
  const h = 512

  const albedoCanvas = document.createElement('canvas')
  albedoCanvas.width = w
  albedoCanvas.height = h
  const actx = albedoCanvas.getContext('2d')

  const roughCanvas = document.createElement('canvas')
  roughCanvas.width = w
  roughCanvas.height = h
  const rctx = roughCanvas.getContext('2d')

  if (actx && rctx) {
    // Base aerospace satin-grey composite coating
    actx.fillStyle = '#8692a6'
    actx.fillRect(0, 0, w, h)

    rctx.fillStyle = '#686868'
    rctx.fillRect(0, 0, w, h)

    // Subtle tonal panel variations across ribs & spars
    const rng = seededRandom(55901)
    const spanCols = 14
    const chordRows = 5
    const colW = w / spanCols
    const rowH = h / chordRows

    for (let c = 0; c < spanCols; c++) {
      for (let r = 0; r < chordRows; r++) {
        const shade = 124 + Math.floor((rng() - 0.5) * 14)
        actx.fillStyle = `rgb(${shade}, ${shade + 10}, ${shade + 24})`
        actx.fillRect(c * colW + 2, r * rowH + 2, colW - 3, rowH - 3)

        const roughVal = 92 + Math.floor(rng() * 32)
        rctx.fillStyle = `rgb(${roughVal}, ${roughVal}, ${roughVal})`
        rctx.fillRect(c * colW + 2, r * rowH + 2, colW - 3, rowH - 3)
      }
    }

    // Crisp panel seams & structural rib lines
    actx.strokeStyle = 'rgba(26, 32, 44, 0.52)'
    actx.lineWidth = 2
    rctx.strokeStyle = '#c8c8c8'
    rctx.lineWidth = 2

    for (let c = 1; c < spanCols; c++) {
      const x = Math.round(c * colW)
      actx.beginPath()
      actx.moveTo(x, 0)
      actx.lineTo(x, h)
      actx.stroke()

      rctx.beginPath()
      rctx.moveTo(x, 0)
      rctx.lineTo(x, h)
      rctx.stroke()
    }

    for (let r = 1; r < chordRows; r++) {
      const y = Math.round(r * rowH)
      actx.beginPath()
      actx.moveTo(0, y)
      actx.lineTo(w, y)
      actx.stroke()

      rctx.beginPath()
      rctx.moveTo(0, y)
      rctx.lineTo(w, y)
      rctx.stroke()
    }

    // Dark anti-slip walkway stripe & wing inspection corridor
    const walkY = Math.round(h * 0.42)
    const walkH = Math.round(h * 0.12)
    actx.fillStyle = 'rgba(42, 48, 60, 0.85)'
    actx.fillRect(0, walkY, Math.round(w * 0.62), walkH)
    rctx.fillStyle = '#dadada'
    rctx.fillRect(0, walkY, Math.round(w * 0.62), walkH)

    // Subtle yellow/amber safety border along anti-slip walkway + NO STEP markings
    actx.strokeStyle = 'rgba(218, 178, 92, 0.55)'
    actx.lineWidth = 2.5
    actx.strokeRect(4, walkY + 2, Math.round(w * 0.62) - 8, walkH - 4)

    actx.fillStyle = 'rgba(235, 240, 248, 0.48)'
    actx.font = 'bold 14px monospace'
    actx.fillText('NO STEP', Math.round(w * 0.24), Math.round(h * 0.68))
    actx.fillText('NO STEP', Math.round(w * 0.54), Math.round(h * 0.68))
  }

  const map = new THREE.CanvasTexture(albedoCanvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  map.needsUpdate = true

  const roughnessMap = new THREE.CanvasTexture(roughCanvas)
  roughnessMap.anisotropy = 4
  roughnessMap.needsUpdate = true

  return { map, roughnessMap }
}

function createSpinnerSpiralTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')

  if (ctx) {
    ctx.fillStyle = '#202633'
    ctx.fillRect(0, 0, size, size)

    // Crisp white safety spiral stripe wrapped around cone UVs
    ctx.strokeStyle = '#e5ecf7'
    ctx.lineWidth = 18
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (let i = 0; i <= 40; i++) {
      const t = i / 40
      const x = t * size
      const y = (t * size * 1.45) % size
      if (i === 0 || y < 12) {
        ctx.moveTo(x, y)
      } else {
        ctx.lineTo(x, y)
      }
    }
    ctx.stroke()
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.needsUpdate = true
  return tex
}

const GLSL_LINEAR_HELPER = /* glsl */ `
vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}
`

const SKY_DOME_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKY_DOME_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying vec3 vWorldDir;
  uniform float uProgress;
  uniform float uBreak;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, -0.25, 1.0);
    float up = clamp(h, 0.0, 1.0);

    float dawn = smoothstep(0.18, 0.96, uProgress) * (1.0 - uBreak * 0.72);
    float preDawn = smoothstep(0.05, 0.62, uProgress) * (1.0 - dawn * 0.45);

    vec3 nightZenith = srgbToLinear(vec3(0.014, 0.024, 0.072));
    vec3 nightMid = srgbToLinear(vec3(0.042, 0.090, 0.235));
    vec3 nightHoriz = srgbToLinear(vec3(0.105, 0.175, 0.37));

    vec3 preZenith = srgbToLinear(vec3(0.024, 0.044, 0.145));
    vec3 preMid = srgbToLinear(vec3(0.090, 0.145, 0.36));
    vec3 preHoriz = srgbToLinear(vec3(0.36, 0.21, 0.40));

    vec3 dawnZenith = srgbToLinear(vec3(0.048, 0.105, 0.30));
    vec3 dawnMid = srgbToLinear(vec3(0.19, 0.25, 0.50));
    vec3 dawnRose = srgbToLinear(vec3(0.74, 0.33, 0.38));
    vec3 dawnGold = srgbToLinear(vec3(0.92, 0.56, 0.25));

    vec3 brkZenith = srgbToLinear(vec3(0.028, 0.048, 0.165));
    vec3 brkMid = srgbToLinear(vec3(0.135, 0.135, 0.36));
    vec3 brkHoriz = srgbToLinear(vec3(0.34, 0.25, 0.52));

    vec3 zenith = mix(nightZenith, preZenith, preDawn);
    zenith = mix(zenith, dawnZenith, dawn);
    zenith = mix(zenith, brkZenith, uBreak);

    vec3 mid = mix(nightMid, preMid, preDawn);
    mid = mix(mid, dawnMid, dawn);
    mid = mix(mid, brkMid, uBreak);

    vec3 horiz = mix(nightHoriz, preHoriz, preDawn);
    horiz = mix(horiz, dawnRose, dawn);
    horiz = mix(horiz, brkHoriz, uBreak);

    vec3 sky = mix(horiz, mid, smoothstep(0.0, 0.26, up));
    sky = mix(sky, zenith, smoothstep(0.22, 0.78, up));

    float sunElevation = mix(-0.16, 0.070, dawn);
    vec3 sunDir = normalize(vec3(0.14, sunElevation, -1.0));
    float cosTheta = max(dot(dir, sunDir), 0.0);

    float mieHalo = pow(max(cosTheta, 1e-4), 6.0) * (0.35 + 0.45 * smoothstep(0.35, -0.04, up));
    float mieCore = pow(max(cosTheta, 1e-4), 52.0);
    float horizonGlow = exp(-abs(h - 0.01) * 14.0);

    sky += dawnGold * (mieHalo * 0.40 + horizonGlow * 0.26) * dawn;
    sky += srgbToLinear(vec3(1.0, 0.88, 0.66)) * mieCore * 0.78 * pow(max(dawn, 1e-4), 1.4);

    float belowMask = smoothstep(-0.02, -0.18, h);
    vec3 earthShadow = mix(srgbToLinear(vec3(0.022, 0.032, 0.080)), srgbToLinear(vec3(0.13, 0.095, 0.15)), dawn);
    sky = mix(sky, earthShadow, belowMask * 0.85);

    gl_FragColor = vec4(sky, 1.0);
  }
`

const AURORA_RIBBON_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const AURORA_RIBBON_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec2 vUv;
  uniform float uTime;
  uniform float uVisibility;

  void main() {
    float wave = sin(vUv.x * 9.0 + uTime * 0.22) * 0.16 + cos(vUv.x * 4.5 - uTime * 0.14) * 0.12;
    float yBand = vUv.y + wave;
    float curtain = smoothstep(0.05, 0.34, yBand) * (1.0 - smoothstep(0.34, 0.92, yBand));

    float streaks = fbm2D(vec2(vUv.x * 11.0 + uTime * 0.05, vUv.y * 2.5 - uTime * 0.04));
    float fine = fbm2D(vec2(vUv.x * 24.0 - uTime * 0.07, vUv.y * 4.0));
    float shimmer = smoothstep(0.30, 0.82, streaks * 0.65 + fine * 0.35);

    float edgeX = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));

    vec3 emerald = srgbToLinear(vec3(0.16, 0.86, 0.62));
    vec3 violet = srgbToLinear(vec3(0.45, 0.34, 0.88));
    vec3 col = mix(emerald, violet, smoothstep(0.28, 0.78, yBand));

    float alpha = curtain * shimmer * edgeX * uVisibility * 0.28;
    gl_FragColor = vec4(col * alpha * 1.4, clamp(alpha, 0.0, 1.0));
  }
`

const MOON_DISC_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const MOON_DISC_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec2 vUv;
  uniform float uVisibility;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    float z = sqrt(max(1.0 - r2, 0.0));
    vec3 normal = normalize(vec3(p, z));
    vec3 lightDir = normalize(vec3(0.36, 0.28, 0.88));

    // Lunar maria (dark basalt plains) & cratered highlands
    float maria = smoothstep(0.38, 0.68, fbm2D(p * 2.6 + vec2(1.4, -0.8)));
    float craters = fbm2D(p * 8.5 + vec2(-2.1, 3.3));
    float micro = noise2D(p * 22.0);

    vec3 highland = srgbToLinear(vec3(0.86, 0.90, 0.97));
    vec3 mareCol = srgbToLinear(vec3(0.44, 0.50, 0.62));
    vec3 albedo = mix(highland, mareCol, maria * 0.62);
    albedo *= 0.82 + 0.18 * craters + 0.06 * micro;

    float ndotl = smoothstep(-0.18, 0.85, dot(normal, lightDir));
    float limb = smoothstep(1.0, 0.72, sqrt(r2));

    vec3 col = albedo * (0.28 + 0.72 * ndotl) * limb;
    gl_FragColor = vec4(col * uVisibility, clamp(limb * uVisibility, 0.0, 1.0));
  }
`

const HIGH_ALT_STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uPixelRatio;
  varying float vAlpha;

  void main() {
    vAlpha = 0.65 + 0.35 * sin(uTime * 1.4 + aPhase);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (190.0 / max(-mvPos.z, 1.0));
    gl_Position = projectionMatrix * mvPos;
  }
`

const HIGH_ALT_STAR_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying float vAlpha;
  uniform float uVisibility;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    float glow = exp(-d * d * 36.0);
    vec3 col = srgbToLinear(vec3(0.92, 0.95, 1.0)) * glow * vAlpha * uVisibility;
    gl_FragColor = vec4(col, clamp(glow * vAlpha * uVisibility, 0.0, 1.0));
  }
`

const CLOUD_SEA_VERT = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec3 pos = position;
    float dist = max(-pos.z, 0.0);
    pos.y -= dist * dist * 0.00038 + pos.x * pos.x * 0.00018;
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const CLOUD_SEA_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec3 vWorldPos;
  uniform float uTime;
  uniform float uProgress;
  uniform float uBreak;

  void main() {
    float dawn = smoothstep(0.22, 0.96, uProgress) * (1.0 - uBreak * 0.72);
    float nightFactor = (1.0 - smoothstep(0.18, 0.58, uProgress)) * (1.0 - uBreak * 0.35);

    vec2 flow = vec2(-uTime * 0.032, uTime * 0.012);
    vec2 worldXZ = vWorldPos.xz;
    vec2 p = worldXZ * 0.042 + flow;

    float baseFbm = fbm2D(p);
    float detailFbm = fbm2D(p * 2.55 - flow * 1.3 + vec2(baseFbm * 0.72));
    float cloudDensity = smoothstep(0.24, 0.82, baseFbm * 0.62 + detailFbm * 0.38);

    // Sculpted cumulus ridge rim-lighting
    float ridgeShift = fbm2D(p + vec2(0.11, -0.13));
    float rim = clamp((cloudDensity - ridgeShift) * 3.1 + 0.35, 0.0, 1.0);

    // Distant night city lights & highway webs visible through cloud troughs far below
    float distXZ = length(worldXZ);
    float gapMask = (1.0 - smoothstep(0.18, 0.62, cloudDensity))
      * smoothstep(22.0, 145.0, distXZ)
      * (1.0 - smoothstep(145.0, 220.0, distXZ));
    vec3 cityCol = vec3(0.0);
    if (nightFactor > 0.01 && gapMask > 0.01) {
      vec2 groundP = worldXZ * 0.16 + vec2(-uTime * 0.08, 0.0);
      float clusterMask = smoothstep(0.54, 0.80, fbm2D(groundP * 0.28 + vec2(3.1, 7.2)));
      vec2 roadCell = abs(fract(groundP * 0.85 + fbm2D(groundP * 0.5) * 0.35) - 0.5);
      float roadLine = smoothstep(0.055, 0.01, min(roadCell.x, roadCell.y));
      vec2 gridId = floor(groundP * 6.5);
      float sparkle = step(0.76, hash21(gridId)) * (0.7 + 0.3 * sin(uTime * 2.2 + hash21(gridId + 9.1) * 6.28));
      float cityGlow = (roadLine * 0.65 + sparkle * 0.85) * clusterMask * nightFactor;
      cityCol = srgbToLinear(vec3(1.0, 0.72, 0.34)) * cityGlow * gapMask * 0.95;
    }

    vec3 nightShadow = srgbToLinear(vec3(0.032, 0.050, 0.13));
    vec3 nightCrest = srgbToLinear(vec3(0.30, 0.42, 0.70));

    vec3 dawnShadow = srgbToLinear(vec3(0.18, 0.15, 0.28));
    vec3 dawnCrest = srgbToLinear(vec3(0.90, 0.58, 0.40));

    vec3 breakShadow = srgbToLinear(vec3(0.08, 0.09, 0.24));
    vec3 breakCrest = srgbToLinear(vec3(0.42, 0.38, 0.72));

    vec3 shadowCol = mix(nightShadow, dawnShadow, dawn);
    shadowCol = mix(shadowCol, breakShadow, uBreak);

    vec3 crestCol = mix(nightCrest, dawnCrest, dawn);
    crestCol = mix(crestCol, breakCrest, uBreak);

    vec3 cloudCol = mix(shadowCol, crestCol, cloudDensity * (0.52 + 0.48 * rim)) + cityCol;

    float dist = length(worldXZ);
    float fogFactor = smoothstep(45.0, 235.0, dist);
    vec3 nightHoriz = srgbToLinear(vec3(0.105, 0.175, 0.37));
    vec3 dawnHoriz = srgbToLinear(vec3(0.82, 0.48, 0.38));
    vec3 breakHoriz = srgbToLinear(vec3(0.34, 0.25, 0.52));
    vec3 fogCol = mix(nightHoriz, dawnHoriz, dawn);
    fogCol = mix(fogCol, breakHoriz, uBreak);

    vec3 finalCol = mix(cloudCol, fogCol, fogFactor);
    float edgeFade = smoothstep(12.0, 32.0, dist) * (1.0 - smoothstep(235.0, 265.0, dist));

    gl_FragColor = vec4(finalCol, clamp(edgeFade * (0.76 + cloudDensity * 0.24), 0.0, 1.0));
  }
`

const CONTRAIL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const CONTRAIL_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec2 vUv;
  uniform float uTime;
  uniform float uDawn;
  uniform float uBreak;

  void main() {
    // vUv.x: 0 at source (wingtip/engine) -> 1 trailing aft
    float taper = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.25, 1.0, vUv.x));
    float crossWidth = 1.0 - smoothstep(0.0, 0.48, abs(vUv.y - 0.5));
    float wisp = fbm2D(vec2(vUv.x * 7.5 + uTime * 1.4, vUv.y * 4.0));
    float density = taper * pow(max(crossWidth, 1e-4), 1.8) * (0.45 + 0.55 * wisp);

    vec3 nightCol = srgbToLinear(vec3(0.56, 0.68, 0.92));
    vec3 dawnCol = srgbToLinear(vec3(0.96, 0.72, 0.56));
    vec3 brkCol = srgbToLinear(vec3(0.68, 0.66, 0.94));
    vec3 col = mix(nightCol, dawnCol, uDawn);
    col = mix(col, brkCol, uBreak * 0.6);

    gl_FragColor = vec4(col, clamp(density * 0.28, 0.0, 0.32));
  }
`

const WINDOW_GLASS_VERT = /* glsl */ `
  varying vec2 vLocalXY;
  void main() {
    vLocalXY = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const WINDOW_GLASS_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec2 vLocalXY;
  uniform float uTime;
  uniform float uHalfW;
  uniform float uHalfH;
  uniform float uProgress;
  uniform float uBreak;

  void main() {
    vec2 norm = vec2(vLocalXY.x / uHalfW, vLocalXY.y / uHalfH);
    float radial = length(norm);

    float diag = (norm.x * 0.72 + norm.y * 0.52) + sin(uTime * 0.22) * 0.06;
    float sheenDelta = (diag - 0.18) * 5.2;
    float sheenSecDelta = (diag + 0.36) * 8.5;
    float sheen = exp(-(sheenDelta * sheenDelta)) * 0.055;
    float sheenSecondary = exp(-(sheenSecDelta * sheenSecDelta)) * 0.025;

    // Keep center crystal clear; frost ONLY near outer rim
    float bottomWeight = smoothstep(0.35, -0.95, norm.y) * 0.08;
    float rimMask = smoothstep(0.82, 0.995, radial + bottomWeight);

    // Authentic tiny acrylic breather pinhole near lower-center of inner glass pane
    vec2 pinDelta = norm - vec2(0.0, -0.72);
    pinDelta.y *= (uHalfH / uHalfW);
    float pinDist = length(pinDelta);
    float pinRingDelta = (pinDist - 0.028) * 160.0;
    float pinholeRing = exp(-(pinRingDelta * pinRingDelta)) * 0.35;

    float frost = 0.0;
    float pinFrost = 0.0;
    if (rimMask > 0.001 || pinDist < 0.095) {
      float f1 = fbm2D(norm * 9.5 + vec2(1.4, 2.7));
      float f2 = fbm2D(norm * 20.0 - vec2(f1 * 1.4, -f1 * 0.9));
      float crystalRidge = pow(max(1.0 - abs(f2 * 2.0 - 1.0), 1e-4), 3.6);
      frost = rimMask * smoothstep(0.36, 0.82, f1 * 0.65 + crystalRidge * 0.55);
      pinFrost = smoothstep(0.095, 0.028, pinDist) * (0.35 + 0.65 * f2) * 0.16;
    }

    vec3 warmCabin = srgbToLinear(vec3(1.0, 0.88, 0.76));
    vec3 coolSheen = mix(
      srgbToLinear(vec3(0.76, 0.86, 1.0)),
      srgbToLinear(vec3(1.0, 0.84, 0.72)),
      smoothstep(0.4, 0.95, uProgress) * (1.0 - uBreak)
    );
    vec3 frostCol = srgbToLinear(vec3(0.84, 0.92, 1.0));

    vec3 col = coolSheen * (sheen + sheenSecondary)
      + warmCabin * 0.012
      + frostCol * (frost * 0.22 + pinholeRing + pinFrost);
    float alpha = clamp(sheen + sheenSecondary + 0.012 + frost * 0.18 + pinholeRing + pinFrost, 0.0, 0.34);

    gl_FragColor = vec4(col, alpha);
  }
`

const WINDOW_SHADE_VERT = /* glsl */ `
  varying vec2 vLocalXY;
  void main() {
    vLocalXY = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const WINDOW_SHADE_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying vec2 vLocalXY;
  uniform float uHalfH;
  uniform float uShadeOpen;
  uniform float uDawn;
  uniform float uBreak;

  void main() {
    float yNorm = clamp((vLocalXY.y / uHalfH + 1.0) * 0.5, 0.0, 1.0);
    if (yNorm < uShadeOpen) discard;

    float distFromBottomEdge = yNorm - uShadeOpen;
    float pleat = 0.88 + 0.12 * sin(vLocalXY.y * 58.0);
    float pullBar = smoothstep(0.036, 0.0, distFromBottomEdge);
    float centerGrip = smoothstep(0.14, 0.09, abs(vLocalXY.x)) * smoothstep(0.022, 0.002, distFromBottomEdge);

    vec3 baseShade = srgbToLinear(vec3(0.20, 0.22, 0.28)) * pleat;
    vec3 backlight = mix(srgbToLinear(vec3(0.10, 0.16, 0.30)), srgbToLinear(vec3(0.46, 0.28, 0.22)), uDawn);
    backlight = mix(backlight, srgbToLinear(vec3(0.20, 0.18, 0.36)), uBreak);

    vec3 shadeCol = baseShade + backlight * 0.24;
    shadeCol = mix(shadeCol, srgbToLinear(vec3(0.46, 0.50, 0.58)), pullBar * 0.82);
    shadeCol = mix(shadeCol, srgbToLinear(vec3(0.66, 0.70, 0.78)), centerGrip * 0.85);

    gl_FragColor = vec4(shadeCol, 0.94);
  }
`

export class AirplaneScene implements FocusScene {
  public readonly id = 'airplane' as const
  public readonly scene = new THREE.Scene()

  public readonly cameraDefaults: SceneCameraDefaults = {
    position: [-0.30, 0.14, 4.65],
    target: [0.05, -0.22, 0.0],
    fov: 44,
    near: 0.1,
    far: 550,
    parallaxStrength: 0.28,
    enableOrbit: false,
  }

  public readonly postConfig: ScenePostConfig = {
    bloomStrength: 0.36,
    bloomRadius: 0.44,
    bloomThreshold: 0.86,
    vignetteIntensity: 0.40,
    exposure: 0.95,
  }

  private skyMaterial: THREE.ShaderMaterial | null = null
  private auroraMaterial: THREE.ShaderMaterial | null = null
  private starMaterial: THREE.ShaderMaterial | null = null
  private cloudSeaMaterial: THREE.ShaderMaterial | null = null
  private contrailMaterials: THREE.ShaderMaterial[] = []
  private glassMaterial: THREE.ShaderMaterial | null = null
  private shadeMaterial: THREE.ShaderMaterial | null = null

  private moonGroup = new THREE.Group()
  private moonDiscMat: THREE.ShaderMaterial | null = null
  private moonHaloMat: THREE.SpriteMaterial | null = null

  private cloudStrata: CloudStratumItem[] = []
  private wingGroup = new THREE.Group()
  private fanRotorGroup = new THREE.Group()

  private navLightMat: THREE.MeshBasicMaterial | null = null
  private navGlowMat: THREE.SpriteMaterial | null = null
  private strobeMat: THREE.MeshBasicMaterial | null = null
  private strobeGlowMat: THREE.SpriteMaterial | null = null
  private wingFloodLight: THREE.SpotLight | null = null

  private coveStripMat: THREE.MeshBasicMaterial | null = null
  private dimmerRingMat: THREE.MeshBasicMaterial | null = null
  private outerKeyLight: THREE.DirectionalLight | null = null
  private windowBounceLight: THREE.PointLight | null = null
  private cabinAmbientLight: THREE.AmbientLight | null = null

  private smoothBreak = 0
  private smoothActive = 0
  private shadeOpenCurrent = 0.91
  private initializedState = false

  private readonly nightLightCol = new THREE.Color('#7c9ce0')
  private readonly dawnLightCol = new THREE.Color('#e68f5c')
  private readonly breakLightCol = new THREE.Color('#8c7bd6')
  private readonly cloudTint = new THREE.Color()
  private readonly cloudNightCol = new THREE.Color('#5c72a6')
  private readonly cloudDawnCol = new THREE.Color('#d98866')
  private readonly cloudBreakCol = new THREE.Color('#766ab0')
  private readonly coveFocusCol = new THREE.Color('#ffd3a1')
  private readonly coveBreakCol = new THREE.Color('#98b4f5')
  private readonly dimmerFocusCol = new THREE.Color('#6366f1')
  private readonly dimmerBreakCol = new THREE.Color('#2dd4bf')

  public init(ctx: SceneInitContext): void {
    this.scene.background = new THREE.Color('#04060c')
    this.scene.environmentIntensity = 0.16

    this.buildLights()
    this.buildSkyDome()
    this.buildAuroraRibbon()
    this.buildHighAltitudeStars(ctx)
    this.buildMoon()
    this.buildCloudSea()
    this.buildCloudStrata(ctx.quality)
    this.buildSweptWingAndEngine()
    this.buildCabinFuselage()
  }

  private buildLights(): void {
    this.cabinAmbientLight = new THREE.AmbientLight('#6a7796', 0.28)
    this.scene.add(this.cabinAmbientLight)

    const hemi = new THREE.HemisphereLight('#5c72ab', '#12101a', 0.30)
    this.scene.add(hemi)

    // Soft overhead LED cove wash illuminating curved cabin wall & ribs
    const coveLeft = new THREE.PointLight('#ffd4a3', 0.65, 6.5, 1.5)
    coveLeft.position.set(-1.6, 1.38, 0.45)
    this.scene.add(coveLeft)

    const coveRight = new THREE.PointLight('#ffd4a3', 0.65, 6.5, 1.5)
    coveRight.position.set(1.6, 1.38, 0.45)
    this.scene.add(coveRight)

    // Subtle warm reading-light pool aimed at lower-left console & ceramic cup
    const readingPool = new THREE.PointLight('#ffdfb8', 0.55, 3.2, 1.6)
    readingPool.position.set(-1.35, -0.35, 0.65)
    this.scene.add(readingPool)

    this.outerKeyLight = new THREE.DirectionalLight('#7c9ce0', 0.65)
    this.outerKeyLight.position.set(14, 10, -32)
    this.scene.add(this.outerKeyLight)

    this.windowBounceLight = new THREE.PointLight('#7c9ce0', 0.52, 4.5, 1.6)
    this.windowBounceLight.position.set(0.05, 0.15, -0.8)
    this.scene.add(this.windowBounceLight)

    const cloudBounce = new THREE.DirectionalLight('#3b4c78', 0.28)
    cloudBounce.position.set(-6, -12, -18)
    this.scene.add(cloudBounce)
  }

  private buildSkyDome(): void {
    const geo = new THREE.SphereGeometry(420, 64, 40)
    this.skyMaterial = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uBreak: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
    })
    const dome = new THREE.Mesh(geo, this.skyMaterial)
    dome.frustumCulled = false
    this.scene.add(dome)
  }

  private buildAuroraRibbon(): void {
    const geo = new THREE.PlaneGeometry(88, 18, 48, 8)
    this.auroraMaterial = new THREE.ShaderMaterial({
      vertexShader: AURORA_RIBBON_VERT,
      fragmentShader: AURORA_RIBBON_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uVisibility: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const ribbon = new THREE.Mesh(geo, this.auroraMaterial)
    ribbon.position.set(6, 26, -210)
    ribbon.rotation.set(0.18, 0.14, -0.08)
    this.scene.add(ribbon)
  }

  private buildHighAltitudeStars(ctx: SceneInitContext): void {
    const count = ctx.quality === 'high' ? 2000 : 1500
    const rng = seededRandom(99103)

    const positions = new Float32Array(count * 3)
    const sizes = new Float32Array(count)
    const phases = new Float32Array(count)

    for (let i = 0; i < count; i++) {
      const theta = -Math.PI * 0.9 + rng() * Math.PI * 0.8
      const phi = rng() * Math.PI * 0.48
      const r = 340
      positions[i * 3] = r * Math.cos(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.sin(phi) - 18
      positions[i * 3 + 2] = r * Math.cos(phi) * Math.sin(theta)
      sizes[i] = 1.0 + rng() * 2.2
      phases[i] = rng() * Math.PI * 2
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))

    this.starMaterial = new THREE.ShaderMaterial({
      vertexShader: HIGH_ALT_STAR_VERT,
      fragmentShader: HIGH_ALT_STAR_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(ctx.renderer.getPixelRatio(), 2) },
        uVisibility: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const stars = new THREE.Points(geo, this.starMaterial)
    stars.frustumCulled = false
    this.scene.add(stars)
  }

  private buildMoon(): void {
    const glowTex = createRadialGlowTexture([
      [0, 'rgba(255, 255, 255, 0.85)'],
      [0.24, 'rgba(198, 218, 255, 0.38)'],
      [0.58, 'rgba(130, 168, 255, 0.08)'],
      [1, 'rgba(110, 145, 255, 0.0)'],
    ])

    this.moonHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#a8c2f5',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const haloSprite = new THREE.Sprite(this.moonHaloMat)
    haloSprite.scale.set(22, 22, 1)

    this.moonDiscMat = new THREE.ShaderMaterial({
      vertexShader: MOON_DISC_VERT,
      fragmentShader: MOON_DISC_FRAG,
      uniforms: {
        uVisibility: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
    })
    const discMesh = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), this.moonDiscMat)
    discMesh.lookAt(new THREE.Vector3(...this.cameraDefaults.position))

    this.moonGroup.position.set(17.5, 15.5, -135)
    this.moonGroup.add(haloSprite, discMesh)
    this.scene.add(this.moonGroup)
  }

  private buildCloudSea(): void {
    const geo = new THREE.PlaneGeometry(480, 280, 64, 48)
    geo.rotateX(-Math.PI * 0.5)

    this.cloudSeaMaterial = new THREE.ShaderMaterial({
      vertexShader: CLOUD_SEA_VERT,
      fragmentShader: CLOUD_SEA_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uBreak: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })

    const cloudDeck = new THREE.Mesh(geo, this.cloudSeaMaterial)
    cloudDeck.position.set(0, -10.2, -135)
    this.scene.add(cloudDeck)
  }

  private buildCloudStrata(quality: 'high' | 'balanced'): void {
    const puffTex = createCloudPuffTexture(42, 512)
    const rng = seededRandom(31055)
    const clusterCount = quality === 'high' ? 18 : 12

    for (let i = 0; i < clusterCount; i++) {
      const cluster = new THREE.Group()
      const x0 = (rng() - 0.5) * 140
      const y = -5.8 - rng() * 5.2
      const z = -20 - rng() * 72
      const scale = 6.5 + rng() * 9.5
      const speed = 1.2 + rng() * 2.2
      const mats: THREE.SpriteMaterial[] = []

      cluster.position.set(x0, y, z)
      cluster.scale.setScalar(scale)

      const puffs = 5
      for (let j = 0; j < puffs; j++) {
        const mat = new THREE.SpriteMaterial({
          map: puffTex,
          color: '#5c72a6',
          transparent: true,
          opacity: 0.14 + rng() * 0.16,
          depthWrite: false,
        })
        mats.push(mat)
        const sprite = new THREE.Sprite(mat)
        sprite.position.set((rng() - 0.5) * 1.4, (rng() - 0.5) * 0.38, (rng() - 0.5) * 0.4)
        const sx = 0.8 + rng() * 0.8
        sprite.scale.set(sx, sx * 0.55, 1)
        cluster.add(sprite)
      }

      this.scene.add(cluster)
      this.cloudStrata.push({
        group: cluster,
        x0,
        y,
        z,
        speed,
        bobPhase: rng() * Math.PI * 2,
        materials: mats,
      })
    }
  }

  private buildSweptWingAndEngine(): void {
    this.scene.add(this.wingGroup)

    // Procedural high-res wing panel seams, ribs, anti-slip stripe & NO STEP markings
    const { map: wingMap, roughnessMap: wingRoughness } = createWingSurfaceTextures()
    const wingGeo = createLoftedSweptWingGeometry()
    const wingMat = new THREE.MeshStandardMaterial({
      map: wingMap,
      roughnessMap: wingRoughness,
      color: '#aeb9cc',
      metalness: 0.24,
      roughness: 0.65,
      side: THREE.DoubleSide,
    })
    const wingMesh = new THREE.Mesh(wingGeo, wingMat)
    this.wingGroup.add(wingMesh)

    const leadingEdgeGeo = new THREE.CylinderGeometry(0.085, 0.042, 13.71, 16)
    const leadingEdgeMat = new THREE.MeshStandardMaterial({
      color: '#bcc8dc',
      metalness: 0.82,
      roughness: 0.22,
    })
    const leadingEdge = new THREE.Mesh(leadingEdgeGeo, leadingEdgeMat)
    leadingEdge.position.set(2.025, -3.05, -17.9)
    leadingEdge.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-7.55, 1.0, -11.4).normalize()
    )
    this.wingGroup.add(leadingEdge)

    // Upturned blended winglet
    const wingletShape = new THREE.Shape()
    wingletShape.moveTo(0, 0)
    wingletShape.lineTo(-0.92, 0)
    wingletShape.lineTo(-1.18, 1.08)
    wingletShape.lineTo(-0.78, 1.15)
    wingletShape.lineTo(-0.15, 0.25)
    wingletShape.closePath()
    const wingletGeo = new THREE.ExtrudeGeometry(wingletShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 2,
    })
    const winglet = new THREE.Mesh(wingletGeo, wingMat)
    winglet.position.set(-1.78, -2.54, -23.58)
    winglet.rotation.set(-0.26, 0.0, 0.0)
    this.wingGroup.add(winglet)

    // 3 Sculpted flap-track canoes underneath trailing edge
    const canoeProfile = [
      new THREE.Vector2(0.01, 0.62),
      new THREE.Vector2(0.11, 0.42),
      new THREE.Vector2(0.13, 0.0),
      new THREE.Vector2(0.08, -0.58),
      new THREE.Vector2(0.01, -0.92),
    ]
    const canoeGeo = new THREE.LatheGeometry(canoeProfile, 16)
    canoeGeo.rotateZ(-Math.PI * 0.5)
    const fairingMat = new THREE.MeshStandardMaterial({
      color: '#69748a',
      metalness: 0.30,
      roughness: 0.48,
    })
    const fairingStations = [0.22, 0.48, 0.72]
    for (const u of fairingStations) {
      const chord = THREE.MathUtils.lerp(3.55, 1.02, Math.pow(u, 0.92))
      const fx = THREE.MathUtils.lerp(5.8, -1.75, u) - chord * 0.85
      const fy = THREE.MathUtils.lerp(-3.55, -2.55, Math.pow(u, 1.12)) - 0.14
      const fz = THREE.MathUtils.lerp(-12.2, -23.6, u)
      const canoe = new THREE.Mesh(canoeGeo, fairingMat)
      canoe.position.set(fx, fy, fz)
      this.wingGroup.add(canoe)
    }

    // Delicate static-discharge wicks along wingtip & outer trailing edge
    const wickGeo = new THREE.CylinderGeometry(0.006, 0.010, 0.36, 6)
    wickGeo.rotateZ(Math.PI * 0.5)
    const wickMat = new THREE.MeshStandardMaterial({
      color: '#202632',
      metalness: 0.5,
      roughness: 0.45,
    })
    const wickOffsets: Array<[number, number, number]> = [
      [-2.82, -2.52, -23.58],
      [-2.94, -2.14, -23.66],
      [-3.02, -1.75, -23.74],
      [-1.85, -2.76, -21.2],
      [-0.85, -2.98, -18.8],
    ]
    for (const [wx, wy, wz] of wickOffsets) {
      const wick = new THREE.Mesh(wickGeo, wickMat)
      wick.position.set(wx, wy, wz)
      this.wingGroup.add(wick)
    }

    // Underslung Turbofan Nacelle Assembly around u = 0.36
    const engineGroup = new THREE.Group()
    engineGroup.position.set(2.85, -3.92, -16.30)
    engineGroup.rotation.y = -0.04
    this.wingGroup.add(engineGroup)

    const pylonGeo = new THREE.BoxGeometry(1.55, 0.68, 0.18)
    const pylon = new THREE.Mesh(pylonGeo, fairingMat)
    pylon.position.set(-0.25, 0.62, 0)
    engineGroup.add(pylon)

    const cowlProfile = [
      new THREE.Vector2(0.54, 1.15),
      new THREE.Vector2(0.64, 1.12),
      new THREE.Vector2(0.74, 0.85),
      new THREE.Vector2(0.77, 0.25),
      new THREE.Vector2(0.74, -0.45),
      new THREE.Vector2(0.64, -1.05),
      new THREE.Vector2(0.52, -1.25),
      new THREE.Vector2(0.49, -1.15),
      new THREE.Vector2(0.54, 0.85),
    ]
    const cowlGeo = new THREE.LatheGeometry(cowlProfile, 36)
    cowlGeo.rotateZ(-Math.PI * 0.5)
    const cowlMat = new THREE.MeshStandardMaterial({
      color: '#7e8aa0',
      metalness: 0.32,
      roughness: 0.44,
    })
    const cowl = new THREE.Mesh(cowlGeo, cowlMat)
    engineGroup.add(cowl)

    // Polished chrome intake lip ring
    const lipMat = new THREE.MeshStandardMaterial({
      color: '#dce4f2',
      metalness: 0.92,
      roughness: 0.14,
    })
    const lipGeo = new THREE.TorusGeometry(0.60, 0.065, 16, 40)
    lipGeo.rotateY(Math.PI * 0.5)
    const lip = new THREE.Mesh(lipGeo, lipMat)
    lip.position.set(1.13, 0, 0)
    engineGroup.add(lip)

    // Dark acoustic liner ring
    const acousticGeo = new THREE.CylinderGeometry(0.54, 0.52, 0.85, 28, 1, true)
    acousticGeo.rotateZ(Math.PI * 0.5)
    const acousticMat = new THREE.MeshStandardMaterial({
      color: '#11151d',
      roughness: 0.92,
      metalness: 0.10,
      side: THREE.BackSide,
    })
    const acousticBarrel = new THREE.Mesh(acousticGeo, acousticMat)
    acousticBarrel.position.set(0.72, 0, 0)
    engineGroup.add(acousticBarrel)

    // Exhaust core nozzle
    const exhaustGeo = new THREE.CylinderGeometry(0.32, 0.18, 0.65, 24)
    exhaustGeo.rotateZ(Math.PI * 0.5)
    const exhaustMat = new THREE.MeshStandardMaterial({
      color: '#2e3440',
      metalness: 0.68,
      roughness: 0.38,
    })
    const exhaustNozzle = new THREE.Mesh(exhaustGeo, exhaustMat)
    exhaustNozzle.position.set(-1.35, 0, 0)
    engineGroup.add(exhaustNozzle)

    // Spinning fan rotor: spiral spinner cone + 20 curved titanium blades
    this.fanRotorGroup.position.set(0.72, 0, 0)
    engineGroup.add(this.fanRotorGroup)

    const spinnerTex = createSpinnerSpiralTexture()
    const spinnerGeo = new THREE.ConeGeometry(0.16, 0.38, 24)
    spinnerGeo.rotateZ(-Math.PI * 0.5)
    const spinnerMat = new THREE.MeshStandardMaterial({
      map: spinnerTex,
      metalness: 0.40,
      roughness: 0.36,
    })
    const spinner = new THREE.Mesh(spinnerGeo, spinnerMat)
    spinner.position.set(0.15, 0, 0)
    this.fanRotorGroup.add(spinner)

    const bladeShape = new THREE.Shape()
    bladeShape.moveTo(0, 0)
    bladeShape.quadraticCurveTo(0.055, 0.22, 0.035, 0.43)
    bladeShape.lineTo(-0.042, 0.43)
    bladeShape.quadraticCurveTo(-0.025, 0.22, -0.02, 0)
    bladeShape.closePath()
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.016,
      bevelEnabled: false,
      curveSegments: 8,
    })
    bladeGeo.rotateY(Math.PI * 0.5)

    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#737f94',
      metalness: 0.72,
      roughness: 0.30,
    })
    const bladeCount = 20
    for (let i = 0; i < bladeCount; i++) {
      const a = (i / bladeCount) * Math.PI * 2
      const bladeHolder = new THREE.Group()
      bladeHolder.rotation.x = a
      const blade = new THREE.Mesh(bladeGeo, bladeMat)
      blade.position.set(0, 0.11, 0)
      blade.rotation.set(0, 0.46, 0.08)
      bladeHolder.add(blade)
      this.fanRotorGroup.add(bladeHolder)
    }

    // Faint wispy high-altitude engine & wingtip contrail ribbons streaming aft (-X)
    const contrailAnchors: Array<{ pos: [number, number, number]; length: number; width: number }> = [
      { pos: [-3.0, -3.9, -16.3], length: 8.5, width: 0.95 },
      { pos: [-6.5, -2.5, -23.6], length: 7.5, width: 0.45 },
    ]
    for (const ca of contrailAnchors) {
      const cGeo = new THREE.PlaneGeometry(ca.length, ca.width, 12, 2)
      const cMat = new THREE.ShaderMaterial({
        vertexShader: CONTRAIL_VERT,
        fragmentShader: CONTRAIL_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uDawn: { value: 0 },
          uBreak: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      this.contrailMaterials.push(cMat)
      const ribbon = new THREE.Mesh(cGeo, cMat)
      ribbon.position.set(...ca.pos)
      ribbon.rotation.x = Math.PI * 0.35
      this.wingGroup.add(ribbon)
    }

    // Wing-inspection floodlight grazing leading edge & engine cowling at night
    this.wingFloodLight = new THREE.SpotLight('#d8e6ff', 1.4, 24, 0.48, 0.65, 1.2)
    this.wingFloodLight.position.set(5.2, -1.6, -8.5)
    this.wingFloodLight.target.position.set(1.2, -3.2, -17.5)
    this.scene.add(this.wingFloodLight)
    this.scene.add(this.wingFloodLight.target)

    // Wingtip Navigation (Red port) & Double-Flash White Strobe Beacons
    const glowTex = createRadialGlowTexture([
      [0, 'rgba(255,255,255,1)'],
      [0.3, 'rgba(255,255,255,0.45)'],
      [1, 'rgba(255,255,255,0)'],
    ])

    const navBulbGeo = new THREE.SphereGeometry(0.055, 12, 12)
    this.navLightMat = new THREE.MeshBasicMaterial({ color: '#ff2b3a' })
    const navBulb = new THREE.Mesh(navBulbGeo, this.navLightMat)
    navBulb.position.set(-1.74, -2.53, -23.62)
    this.wingGroup.add(navBulb)

    this.navGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff3344',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const navGlow = new THREE.Sprite(this.navGlowMat)
    navGlow.position.copy(navBulb.position)
    navGlow.scale.set(0.95, 0.95, 1)
    this.wingGroup.add(navGlow)

    const strobeBulbGeo = new THREE.SphereGeometry(0.05, 12, 12)
    this.strobeMat = new THREE.MeshBasicMaterial({ color: '#ffffff' })
    const strobeBulb = new THREE.Mesh(strobeBulbGeo, this.strobeMat)
    strobeBulb.position.set(-2.68, -2.53, -23.64)
    this.wingGroup.add(strobeBulb)

    this.strobeGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#e8f4ff',
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const strobeGlow = new THREE.Sprite(this.strobeGlowMat)
    strobeGlow.position.copy(strobeBulb.position)
    strobeGlow.scale.set(2.0, 2.0, 1)
    this.wingGroup.add(strobeGlow)
  }

  private buildCabinFuselage(): void {
    const cabinGroup = new THREE.Group()
    this.scene.add(cabinGroup)

    // Satin-matte curved composite sidewall with vertical panel seams
    const cabinTex = createCabinWallTexture()
    const wallGeo = createCurvedCabinWallGeometry(13.5, 9.6, 128, 30)
    const wallMat = new THREE.MeshStandardMaterial({
      map: cabinTex,
      color: '#c8d0de',
      roughness: 0.68,
      metalness: 0.08,
    })
    const wallMesh = new THREE.Mesh(wallGeo, wallMat)
    cabinGroup.add(wallMesh)

    // Sculpted side cabin rib pilasters flanking the window
    const ribMat = new THREE.MeshStandardMaterial({
      color: '#252b37',
      roughness: 0.62,
      metalness: 0.12,
    })
    const ribGeoLeft = applyFuselageCurvature(new THREE.BoxGeometry(0.24, 5.2, 0.14, 6, 28, 2))
    const ribLeft = new THREE.Mesh(ribGeoLeft, ribMat)
    ribLeft.position.set(-1.95, 0.1, 0.05)
    cabinGroup.add(ribLeft)

    const ribGeoRight = applyFuselageCurvature(new THREE.BoxGeometry(0.24, 5.2, 0.14, 6, 28, 2))
    const ribRight = new THREE.Mesh(ribGeoRight, ribMat)
    ribRight.position.set(1.95, 0.1, 0.05)
    cabinGroup.add(ribRight)

    // Curved overhead luggage bin lip at top edge + mood-light LED cove strip
    const binGeo = applyFuselageCurvature(new THREE.BoxGeometry(12.0, 0.55, 0.52, 36, 4, 2))
    const binMat = new THREE.MeshStandardMaterial({
      color: '#262d3b',
      roughness: 0.58,
      metalness: 0.14,
    })
    const binLip = new THREE.Mesh(binGeo, binMat)
    binLip.position.set(0, 1.72, 0.24)
    cabinGroup.add(binLip)

    const coveStripGeo = applyFuselageCurvature(new THREE.BoxGeometry(11.6, 0.032, 0.04, 36, 1, 1))
    this.coveStripMat = new THREE.MeshBasicMaterial({ color: this.coveFocusCol })
    const coveStrip = new THREE.Mesh(coveStripGeo, this.coveStripMat)
    coveStrip.position.set(0, 1.43, 0.16)
    cabinGroup.add(coveStrip)

    // Contoured cabin dado/sill molding
    const sillGeo = applyFuselageCurvature(new THREE.BoxGeometry(12.0, 0.11, 0.26, 36, 2, 2))
    const sillMat = new THREE.MeshStandardMaterial({
      color: '#242a36',
      roughness: 0.64,
      metalness: 0.12,
    })
    const sillMesh = new THREE.Mesh(sillGeo, sillMat)
    sillMesh.position.set(0, -1.68, 0.05)
    cabinGroup.add(sillMesh)

    // Lower-left & lower-right dark leather armrests / side consoles (clear of bottom-center FocusDock)
    const leatherMat = new THREE.MeshStandardMaterial({
      color: '#171a22',
      roughness: 0.44,
      metalness: 0.08,
    })
    const consoleShelfMat = new THREE.MeshStandardMaterial({
      color: '#222834',
      roughness: 0.36,
      metalness: 0.32,
    })

    // Left sculpted side console & leather armrest
    const leftConsole = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 0.72), consoleShelfMat)
    leftConsole.position.set(-1.95, -1.26, 0.36)
    leftConsole.rotation.y = 0.08
    cabinGroup.add(leftConsole)

    const leftArmrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.95, 6, 14), leatherMat)
    leftArmrest.rotation.z = Math.PI * 0.5
    leftArmrest.position.set(-1.95, -1.16, 0.62)
    cabinGroup.add(leftArmrest)

    // Right sculpted leather armrest
    const rightConsole = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 0.72), consoleShelfMat)
    rightConsole.position.set(2.05, -1.26, 0.36)
    rightConsole.rotation.y = -0.08
    cabinGroup.add(rightConsole)

    const rightArmrest = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.95, 6, 14), leatherMat)
    rightArmrest.rotation.z = Math.PI * 0.5
    rightArmrest.position.set(2.05, -1.16, 0.62)
    cabinGroup.add(rightArmrest)

    // Warm ceramic travel cup on lower-left console shelf
    const cupGroup = new THREE.Group()
    cupGroup.position.set(-1.58, -1.20, 0.38)
    cabinGroup.add(cupGroup)

    const cupProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.068, 0.0),
      new THREE.Vector2(0.082, 0.17),
      new THREE.Vector2(0.086, 0.21),
      new THREE.Vector2(0.078, 0.21),
      new THREE.Vector2(0.066, 0.02),
      new THREE.Vector2(0.0, 0.02),
    ]
    const cupGeo = new THREE.LatheGeometry(cupProfile, 24)
    const cupMat = new THREE.MeshStandardMaterial({
      color: '#c7b8a8',
      roughness: 0.34,
      metalness: 0.05,
    })
    cupGroup.add(new THREE.Mesh(cupGeo, cupMat))

    const lidGeo = new THREE.CylinderGeometry(0.087, 0.084, 0.028, 24)
    const lidMat = new THREE.MeshStandardMaterial({
      color: '#1b1f28',
      roughness: 0.55,
      metalness: 0.1,
    })
    const lid = new THREE.Mesh(lidGeo, lidMat)
    lid.position.y = 0.215
    cupGroup.add(lid)

    // Dreamliner-style electrochromic window dimmer ring button mounted beside bezel
    const dimmerGroup = new THREE.Group()
    const dimX = 1.24
    const dimY = -0.58
    dimmerGroup.position.set(dimX, dimY, fuselageCurveZ(dimX, dimY) + 0.025)
    dimmerGroup.rotation.y = -0.06
    cabinGroup.add(dimmerGroup)

    const dimmerBodyGeo = new THREE.CylinderGeometry(0.068, 0.074, 0.024, 28)
    dimmerBodyGeo.rotateX(Math.PI * 0.5)
    const dimmerBodyMat = new THREE.MeshStandardMaterial({
      color: '#2c3342',
      metalness: 0.72,
      roughness: 0.32,
    })
    dimmerGroup.add(new THREE.Mesh(dimmerBodyGeo, dimmerBodyMat))

    const dimmerRingGeo = new THREE.TorusGeometry(0.048, 0.008, 12, 32)
    this.dimmerRingMat = new THREE.MeshBasicMaterial({ color: this.dimmerFocusCol })
    const dimmerRing = new THREE.Mesh(dimmerRingGeo, this.dimmerRingMat)
    dimmerRing.position.z = 0.014
    dimmerGroup.add(dimmerRing)

    // Silky-smooth parametric sculpted outer reveal bezel
    const bezelProfile: Array<[number, number]> = [
      [0.02, -0.055],
      [0.035, -0.005],
      [0.065, 0.038],
      [0.105, 0.062],
      [0.155, 0.068],
      [0.205, 0.056],
      [0.245, 0.030],
      [0.275, 0.002],
    ]
    const bezelGeo = createCurvedFrameRingGeometry(bezelProfile, 128)
    const bezelMat = new THREE.MeshStandardMaterial({
      color: '#2b3240',
      roughness: 0.58,
      metalness: 0.14,
    })
    cabinGroup.add(new THREE.Mesh(bezelGeo, bezelMat))

    // Recessed dark rubber gasket
    const gasketProfile: Array<[number, number]> = [
      [-0.015, -0.22],
      [-0.005, -0.14],
      [0.012, -0.08],
      [0.032, -0.055],
    ]
    const gasketGeo = createCurvedFrameRingGeometry(gasketProfile, 128)
    const gasketMat = new THREE.MeshStandardMaterial({
      color: '#0b0d12',
      roughness: 0.94,
      metalness: 0.02,
    })
    cabinGroup.add(new THREE.Mesh(gasketGeo, gasketMat))

    // Brushed metallic inner accent trim ring
    const trimProfile: Array<[number, number]> = [
      [0.028, -0.01],
      [0.042, 0.024],
      [0.062, 0.046],
      [0.080, 0.044],
      [0.092, 0.028],
    ]
    const trimGeo = createCurvedFrameRingGeometry(trimProfile, 128)
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#636d80',
      metalness: 0.72,
      roughness: 0.30,
    })
    cabinGroup.add(new THREE.Mesh(trimGeo, trimMat))

    // Motorized translucent window shade with recessed pull-handle lip
    const shadeGeo = applyFuselageCurvature(
      new THREE.ShapeGeometry(createSuperellipseShape(WIN_HALF_W + 0.01, WIN_HALF_H + 0.01, 128))
    )
    this.shadeMaterial = new THREE.ShaderMaterial({
      vertexShader: WINDOW_SHADE_VERT,
      fragmentShader: WINDOW_SHADE_FRAG,
      uniforms: {
        uHalfH: { value: WIN_HALF_H },
        uShadeOpen: { value: this.shadeOpenCurrent },
        uDawn: { value: 0 },
        uBreak: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })
    const shadeMesh = new THREE.Mesh(shadeGeo, this.shadeMaterial)
    shadeMesh.position.z = -0.13
    cabinGroup.add(shadeMesh)

    // Layered outer window pane with diagonal sheen, outer-rim frost & breather pinhole
    const glassGeo = applyFuselageCurvature(
      new THREE.ShapeGeometry(createSuperellipseShape(WIN_HALF_W + 0.01, WIN_HALF_H + 0.01, 128))
    )
    this.glassMaterial = new THREE.ShaderMaterial({
      vertexShader: WINDOW_GLASS_VERT,
      fragmentShader: WINDOW_GLASS_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uHalfW: { value: WIN_HALF_W },
        uHalfH: { value: WIN_HALF_H },
        uProgress: { value: 0 },
        uBreak: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    })
    const glassMesh = new THREE.Mesh(glassGeo, this.glassMaterial)
    glassMesh.position.z = -0.22
    cabinGroup.add(glassMesh)
  }

  public update(elapsed: number, delta: number, state: EngineStateSnapshot): void {
    const dt = Math.min(delta, 0.1)
    const lerpRate = 1 - Math.exp(-dt * 4.5)
    const targetBreak = state.isBreak ? 1 : 0
    const targetActive = state.isActive ? 1 : 0
    const targetShadeOpen = state.isBreak ? 0.68 : 0.91

    if (!this.initializedState) {
      this.smoothBreak = targetBreak
      this.smoothActive = targetActive
      this.shadeOpenCurrent = targetShadeOpen
      this.initializedState = true
    } else {
      this.smoothBreak = THREE.MathUtils.lerp(this.smoothBreak, targetBreak, lerpRate)
      this.smoothActive = THREE.MathUtils.lerp(this.smoothActive, targetActive, lerpRate)
      this.shadeOpenCurrent = THREE.MathUtils.lerp(this.shadeOpenCurrent, targetShadeOpen, 1 - Math.exp(-dt * 2.6))
    }

    const progress = THREE.MathUtils.clamp(state.progress, 0, 1)
    const audioEnergy = THREE.MathUtils.clamp(state.audioEnergy, 0, 1)
    const dawn = THREE.MathUtils.smoothstep(progress, 0.18, 0.96) * (1 - this.smoothBreak * 0.72)

    if (this.skyMaterial) {
      this.skyMaterial.uniforms.uProgress.value = progress
      this.skyMaterial.uniforms.uBreak.value = this.smoothBreak
    }

    if (this.auroraMaterial) {
      this.auroraMaterial.uniforms.uTime.value = elapsed
      const auroraVis = THREE.MathUtils.clamp((1.0 - dawn * 1.15) * (0.62 + this.smoothBreak * 0.38), 0.0, 1.0)
      this.auroraMaterial.uniforms.uVisibility.value = auroraVis
    }

    if (this.starMaterial) {
      this.starMaterial.uniforms.uTime.value = elapsed
      const starVis = THREE.MathUtils.clamp(1.0 - dawn * 0.88 + this.smoothBreak * 0.35, 0.08, 1.0)
      this.starMaterial.uniforms.uVisibility.value = starVis
    }

    const moonVis = THREE.MathUtils.clamp(1.0 - dawn * 0.78 + this.smoothBreak * 0.25, 0.15, 1.0)
    if (this.moonDiscMat) {
      this.moonDiscMat.uniforms.uVisibility.value = moonVis
    }
    if (this.moonHaloMat) {
      this.moonHaloMat.opacity = 0.42 * moonVis
    }

    if (this.cloudSeaMaterial) {
      this.cloudSeaMaterial.uniforms.uTime.value = elapsed
      this.cloudSeaMaterial.uniforms.uProgress.value = progress
      this.cloudSeaMaterial.uniforms.uBreak.value = this.smoothBreak
    }

    this.cloudTint.copy(this.cloudNightCol).lerp(this.cloudDawnCol, dawn).lerp(this.cloudBreakCol, this.smoothBreak * 0.7)
    for (let i = 0; i < this.cloudStrata.length; i++) {
      const c = this.cloudStrata[i]
      c.group.position.x = 70 - (((70 - c.x0 + elapsed * c.speed) % 140) + 140) % 140
      c.group.position.y = c.y + Math.sin(elapsed * 0.25 + c.bobPhase) * 0.28
      for (let j = 0; j < c.materials.length; j++) {
        c.materials[j].color.copy(this.cloudTint)
      }
    }

    for (let i = 0; i < this.contrailMaterials.length; i++) {
      this.contrailMaterials[i].uniforms.uTime.value = elapsed
      this.contrailMaterials[i].uniforms.uDawn.value = dawn
      this.contrailMaterials[i].uniforms.uBreak.value = this.smoothBreak
    }

    if (this.glassMaterial) {
      this.glassMaterial.uniforms.uTime.value = elapsed
      this.glassMaterial.uniforms.uProgress.value = progress
      this.glassMaterial.uniforms.uBreak.value = this.smoothBreak
    }

    if (this.shadeMaterial) {
      this.shadeMaterial.uniforms.uShadeOpen.value = this.shadeOpenCurrent
      this.shadeMaterial.uniforms.uDawn.value = dawn
      this.shadeMaterial.uniforms.uBreak.value = this.smoothBreak
    }

    if (this.coveStripMat) {
      this.coveStripMat.color.lerpColors(this.coveFocusCol, this.coveBreakCol, this.smoothBreak)
    }
    if (this.dimmerRingMat) {
      this.dimmerRingMat.color.lerpColors(this.dimmerFocusCol, this.dimmerBreakCol, this.smoothBreak)
    }

    const motionAmp = 0.6 + 0.4 * this.smoothActive
    this.wingGroup.position.y = Math.sin(elapsed * 0.72) * 0.055 * motionAmp
    this.wingGroup.rotation.z = Math.sin(elapsed * 0.58) * 0.005 * motionAmp
    this.wingGroup.rotation.x = Math.sin(elapsed * 0.41) * 0.003 * motionAmp

    const fanSpeed = 2.4 + 1.4 * this.smoothActive + audioEnergy * 0.8
    this.fanRotorGroup.rotation.x += dt * fanSpeed

    const navPulse = 0.65 + 0.35 * Math.sin(elapsed * 2.2)
    if (this.navLightMat && this.navGlowMat) {
      this.navLightMat.color.setRGB(1.0 * navPulse, 0.14 * navPulse, 0.2 * navPulse)
      this.navGlowMat.opacity = 0.55 + 0.4 * navPulse
    }

    const cycle = elapsed % 1.8
    const doubleStrobe =
      (cycle > 0.05 && cycle < 0.12) || (cycle > 0.21 && cycle < 0.28) ? 1.0 : 0.0
    if (this.strobeMat && this.strobeGlowMat) {
      this.strobeMat.color.setScalar(0.35 + doubleStrobe * 1.4)
      this.strobeGlowMat.opacity = doubleStrobe * 0.95
    }

    if (this.wingFloodLight) {
      this.wingFloodLight.intensity = (1.0 - dawn * 0.85) * 1.35
    }

    if (this.outerKeyLight) {
      this.outerKeyLight.color
        .copy(this.nightLightCol)
        .lerp(this.dawnLightCol, dawn)
        .lerp(this.breakLightCol, this.smoothBreak * 0.65)
      this.outerKeyLight.intensity = 0.55 + dawn * 0.45
    }
    if (this.windowBounceLight) {
      this.windowBounceLight.color.copy(this.outerKeyLight?.color ?? this.nightLightCol)
      this.windowBounceLight.intensity = 0.52 + dawn * 0.35 + audioEnergy * 0.15
    }
    if (this.cabinAmbientLight) {
      this.cabinAmbientLight.intensity = 0.28 + dawn * 0.08
    }
  }

  public resize(): void {
    // Aspect handled by FocusEngine
  }

  public dispose(): void {
    disposeObject3D(this.scene)
  }
}
