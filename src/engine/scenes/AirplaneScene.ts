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

/**
 * Builds a silky-smooth lofted ring around the superellipse window contour
 * using a 2D cross-section profile [radialOffset, zOffset], curved onto the fuselage.
 */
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
  radSegs = 28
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
  const spanStations = 18
  const profilePoints = 28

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
      uvs.push(u, p / profilePoints)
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

    // Night stratosphere (deep starlit cobalt)
    vec3 nightZenith = srgbToLinear(vec3(0.015, 0.025, 0.075));
    vec3 nightMid = srgbToLinear(vec3(0.045, 0.095, 0.24));
    vec3 nightHoriz = srgbToLinear(vec3(0.11, 0.18, 0.38));

    // Pre-dawn indigo-violet
    vec3 preZenith = srgbToLinear(vec3(0.025, 0.045, 0.15));
    vec3 preMid = srgbToLinear(vec3(0.095, 0.15, 0.38));
    vec3 preHoriz = srgbToLinear(vec3(0.38, 0.22, 0.42));

    // Golden-rose sunrise
    vec3 dawnZenith = srgbToLinear(vec3(0.05, 0.11, 0.32));
    vec3 dawnMid = srgbToLinear(vec3(0.20, 0.26, 0.52));
    vec3 dawnRose = srgbToLinear(vec3(0.76, 0.34, 0.40));
    vec3 dawnGold = srgbToLinear(vec3(0.95, 0.58, 0.26));

    // Break twilight violet-blue
    vec3 brkZenith = srgbToLinear(vec3(0.03, 0.05, 0.17));
    vec3 brkMid = srgbToLinear(vec3(0.14, 0.14, 0.38));
    vec3 brkHoriz = srgbToLinear(vec3(0.36, 0.26, 0.54));

    vec3 zenith = mix(nightZenith, preZenith, preDawn);
    zenith = mix(zenith, dawnZenith, dawn);
    zenith = mix(zenith, brkZenith, uBreak);

    vec3 mid = mix(nightMid, preMid, preDawn);
    mid = mix(mid, dawnMid, dawn);
    mid = mix(mid, brkMid, uBreak);

    vec3 horiz = mix(nightHoriz, preHoriz, preDawn);
    horiz = mix(horiz, dawnRose, dawn);
    horiz = mix(horiz, brkHoriz, uBreak);

    // Rayleigh vertical gradient
    vec3 sky = mix(horiz, mid, smoothstep(0.0, 0.26, up));
    sky = mix(sky, zenith, smoothstep(0.22, 0.78, up));

    // Restrained Mie solar forward scatter so sunrise glows warmly without whiteout
    float sunElevation = mix(-0.16, 0.070, dawn);
    vec3 sunDir = normalize(vec3(0.14, sunElevation, -1.0));
    float cosTheta = max(dot(dir, sunDir), 0.0);

    float mieHalo = pow(cosTheta, 6.0) * (0.35 + 0.45 * smoothstep(0.35, -0.04, up));
    float mieCore = pow(cosTheta, 48.0);
    float horizonGlow = exp(-abs(h - 0.01) * 14.0);

    sky += dawnGold * (mieHalo * 0.42 + horizonGlow * 0.28) * dawn;
    sky += srgbToLinear(vec3(1.0, 0.88, 0.66)) * mieCore * 0.82 * pow(dawn, 1.4);

    float belowMask = smoothstep(-0.02, -0.18, h);
    vec3 earthShadow = mix(srgbToLinear(vec3(0.025, 0.035, 0.085)), srgbToLinear(vec3(0.14, 0.10, 0.16)), dawn);
    sky = mix(sky, earthShadow, belowMask * 0.85);

    gl_FragColor = vec4(sky, 1.0);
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

    vec2 flow = vec2(-uTime * 0.032, uTime * 0.012);
    vec2 p = vWorldPos.xz * 0.042 + flow;

    float baseFbm = fbm2D(p);
    float detailFbm = fbm2D(p * 2.4 - flow * 1.3 + vec2(baseFbm * 0.7));
    float height = smoothstep(0.26, 0.84, baseFbm * 0.65 + detailFbm * 0.35);

    float ridgeShift = fbm2D(p + vec2(0.12, -0.14));
    float rim = clamp((height - ridgeShift) * 2.8 + 0.35, 0.0, 1.0);

    vec3 nightShadow = srgbToLinear(vec3(0.035, 0.055, 0.14));
    vec3 nightCrest = srgbToLinear(vec3(0.28, 0.40, 0.68));

    vec3 dawnShadow = srgbToLinear(vec3(0.18, 0.15, 0.28));
    vec3 dawnCrest = srgbToLinear(vec3(0.88, 0.56, 0.40));

    vec3 breakShadow = srgbToLinear(vec3(0.08, 0.09, 0.24));
    vec3 breakCrest = srgbToLinear(vec3(0.42, 0.38, 0.72));

    vec3 shadowCol = mix(nightShadow, dawnShadow, dawn);
    shadowCol = mix(shadowCol, breakShadow, uBreak);

    vec3 crestCol = mix(nightCrest, dawnCrest, dawn);
    crestCol = mix(crestCol, breakCrest, uBreak);

    vec3 cloudCol = mix(shadowCol, crestCol, height * (0.55 + 0.45 * rim));

    float dist = length(vWorldPos.xz);
    float fogFactor = smoothstep(45.0, 235.0, dist);
    vec3 nightHoriz = srgbToLinear(vec3(0.11, 0.18, 0.38));
    vec3 dawnHoriz = srgbToLinear(vec3(0.82, 0.48, 0.38));
    vec3 breakHoriz = srgbToLinear(vec3(0.36, 0.26, 0.54));
    vec3 fogCol = mix(nightHoriz, dawnHoriz, dawn);
    fogCol = mix(fogCol, breakHoriz, uBreak);

    vec3 finalCol = mix(cloudCol, fogCol, fogFactor);
    float edgeFade = smoothstep(12.0, 32.0, dist) * (1.0 - smoothstep(235.0, 265.0, dist));

    gl_FragColor = vec4(finalCol, clamp(edgeFade * (0.76 + height * 0.24), 0.0, 1.0));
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
    float sheen = exp(-pow((diag - 0.18) * 5.2, 2.0)) * 0.065;
    float sheenSecondary = exp(-pow((diag + 0.36) * 8.5, 2.0)) * 0.03;

    float bottomWeight = smoothstep(0.35, -0.95, norm.y) * 0.16;
    float rimMask = smoothstep(0.72, 0.99, radial + bottomWeight);
    float f1 = fbm2D(norm * 8.5 + vec2(1.4, 2.7));
    float f2 = fbm2D(norm * 18.0 - vec2(f1 * 1.4, -f1 * 0.9));
    float crystalRidge = pow(1.0 - abs(f2 * 2.0 - 1.0), 3.4);
    float frost = rimMask * smoothstep(0.32, 0.80, f1 * 0.65 + crystalRidge * 0.55);

    vec3 warmCabin = srgbToLinear(vec3(1.0, 0.88, 0.76));
    vec3 coolSheen = mix(
      srgbToLinear(vec3(0.76, 0.86, 1.0)),
      srgbToLinear(vec3(1.0, 0.84, 0.72)),
      smoothstep(0.4, 0.95, uProgress) * (1.0 - uBreak)
    );
    vec3 frostCol = srgbToLinear(vec3(0.84, 0.92, 1.0));

    vec3 col = coolSheen * (sheen + sheenSecondary) + warmCabin * 0.015 + frostCol * frost * 0.22;
    float alpha = clamp(sheen + sheenSecondary + 0.015 + frost * 0.18, 0.0, 0.32);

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
    float pleat = 0.88 + 0.12 * sin(vLocalXY.y * 56.0);
    float pullBar = smoothstep(0.032, 0.0, distFromBottomEdge);

    vec3 baseShade = srgbToLinear(vec3(0.18, 0.20, 0.26)) * pleat;
    vec3 backlight = mix(srgbToLinear(vec3(0.10, 0.16, 0.30)), srgbToLinear(vec3(0.46, 0.28, 0.22)), uDawn);
    backlight = mix(backlight, srgbToLinear(vec3(0.20, 0.18, 0.36)), uBreak);

    vec3 shadeCol = baseShade + backlight * 0.24;
    shadeCol = mix(shadeCol, srgbToLinear(vec3(0.42, 0.46, 0.54)), pullBar * 0.75);

    gl_FragColor = vec4(shadeCol, 0.92);
  }
`

function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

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
    bloomThreshold: 0.88,
    vignetteIntensity: 0.42,
    exposure: 0.94,
  }

  private skyMaterial: THREE.ShaderMaterial | null = null
  private starMaterial: THREE.ShaderMaterial | null = null
  private cloudSeaMaterial: THREE.ShaderMaterial | null = null
  private glassMaterial: THREE.ShaderMaterial | null = null
  private shadeMaterial: THREE.ShaderMaterial | null = null

  private moonGroup = new THREE.Group()
  private moonHaloMat: THREE.SpriteMaterial | null = null
  private moonCoreMat: THREE.SpriteMaterial | null = null

  private cloudStrata: CloudStratumItem[] = []
  private wingGroup = new THREE.Group()
  private fanRotorGroup = new THREE.Group()

  private navLightMat: THREE.MeshBasicMaterial | null = null
  private navGlowMat: THREE.SpriteMaterial | null = null
  private strobeMat: THREE.MeshBasicMaterial | null = null
  private strobeGlowMat: THREE.SpriteMaterial | null = null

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

  public init(ctx: SceneInitContext): void {
    this.scene.background = new THREE.Color('#03050a')
    this.scene.environmentIntensity = 0.12

    this.buildLights()
    this.buildSkyDome()
    this.buildHighAltitudeStars(ctx)
    this.buildMoon()
    this.buildCloudSea()
    this.buildCloudStrata(ctx.quality)
    this.buildSweptWingAndEngine()
    this.buildCabinFuselage()
  }

  private buildLights(): void {
    this.cabinAmbientLight = new THREE.AmbientLight('#5e6b8a', 0.22)
    this.scene.add(this.cabinAmbientLight)

    const hemi = new THREE.HemisphereLight('#475d96', '#0c0a12', 0.24)
    this.scene.add(hemi)

    const cabinCoveLight = new THREE.PointLight('#ffd2a6', 0.85, 8.5, 1.6)
    cabinCoveLight.position.set(-0.6, 1.7, 2.8)
    this.scene.add(cabinCoveLight)

    this.outerKeyLight = new THREE.DirectionalLight('#7c9ce0', 0.65)
    this.outerKeyLight.position.set(14, 10, -32)
    this.scene.add(this.outerKeyLight)

    this.windowBounceLight = new THREE.PointLight('#7c9ce0', 0.55, 4.5, 1.6)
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

  private buildHighAltitudeStars(ctx: SceneInitContext): void {
    const count = ctx.quality === 'high' ? 1900 : 1400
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
      [0, 'rgba(255, 255, 255, 0.95)'],
      [0.22, 'rgba(204, 222, 255, 0.45)'],
      [0.55, 'rgba(130, 168, 255, 0.10)'],
      [1, 'rgba(110, 145, 255, 0.0)'],
    ])

    this.moonHaloMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#a8c2f5',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const haloSprite = new THREE.Sprite(this.moonHaloMat)
    haloSprite.scale.set(22, 22, 1)

    this.moonCoreMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#e8f0ff',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    const coreSprite = new THREE.Sprite(this.moonCoreMat)
    coreSprite.scale.set(3.8, 3.8, 1)

    this.moonGroup.position.set(17.5, 15.5, -135)
    this.moonGroup.add(haloSprite, coreSprite)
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

    const wingGeo = createLoftedSweptWingGeometry()
    const wingMat = new THREE.MeshStandardMaterial({
      color: '#7c889e',
      metalness: 0.24,
      roughness: 0.52,
      side: THREE.DoubleSide,
    })
    const wingMesh = new THREE.Mesh(wingGeo, wingMat)
    this.wingGroup.add(wingMesh)

    const leadingEdgeGeo = new THREE.CylinderGeometry(0.085, 0.042, 13.71, 16)
    const leadingEdgeMat = new THREE.MeshStandardMaterial({
      color: '#b2bed1',
      metalness: 0.72,
      roughness: 0.28,
    })
    const leadingEdge = new THREE.Mesh(leadingEdgeGeo, leadingEdgeMat)
    leadingEdge.position.set(2.025, -3.05, -17.9)
    leadingEdge.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-7.55, 1.0, -11.4).normalize()
    )
    this.wingGroup.add(leadingEdge)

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

    const fairingGeo = new THREE.CapsuleGeometry(0.11, 0.95, 6, 12)
    fairingGeo.rotateZ(Math.PI * 0.5)
    const fairingMat = new THREE.MeshStandardMaterial({
      color: '#69748a',
      metalness: 0.28,
      roughness: 0.50,
    })
    const fairingStations = [0.22, 0.48, 0.72]
    for (const u of fairingStations) {
      const chord = THREE.MathUtils.lerp(3.55, 1.02, Math.pow(u, 0.92))
      const fx = THREE.MathUtils.lerp(5.8, -1.75, u) - chord * 0.85
      const fy = THREE.MathUtils.lerp(-3.55, -2.55, Math.pow(u, 1.12)) - 0.14
      const fz = THREE.MathUtils.lerp(-12.2, -23.6, u)
      const fairing = new THREE.Mesh(fairingGeo, fairingMat)
      fairing.position.set(fx, fy, fz)
      this.wingGroup.add(fairing)
    }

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
      color: '#768299',
      metalness: 0.28,
      roughness: 0.48,
    })
    const cowl = new THREE.Mesh(cowlGeo, cowlMat)
    engineGroup.add(cowl)

    const lipGeo = new THREE.TorusGeometry(0.60, 0.065, 16, 40)
    lipGeo.rotateY(Math.PI * 0.5)
    const lip = new THREE.Mesh(lipGeo, leadingEdgeMat)
    lip.position.set(1.13, 0, 0)
    engineGroup.add(lip)

    const intakeBarrelGeo = new THREE.CylinderGeometry(0.54, 0.52, 0.85, 28, 1, true)
    intakeBarrelGeo.rotateZ(Math.PI * 0.5)
    const intakeBarrelMat = new THREE.MeshStandardMaterial({
      color: '#11151d',
      roughness: 0.88,
      metalness: 0.12,
      side: THREE.BackSide,
    })
    const intakeBarrel = new THREE.Mesh(intakeBarrelGeo, intakeBarrelMat)
    intakeBarrel.position.set(0.72, 0, 0)
    engineGroup.add(intakeBarrel)

    this.fanRotorGroup.position.set(0.72, 0, 0)
    engineGroup.add(this.fanRotorGroup)

    const spinnerGeo = new THREE.ConeGeometry(0.16, 0.38, 24)
    spinnerGeo.rotateZ(-Math.PI * 0.5)
    const spinnerMat = new THREE.MeshStandardMaterial({
      color: '#252b38',
      metalness: 0.45,
      roughness: 0.36,
    })
    const spinner = new THREE.Mesh(spinnerGeo, spinnerMat)
    spinner.position.set(0.15, 0, 0)
    this.fanRotorGroup.add(spinner)

    const bladeGeo = new THREE.BoxGeometry(0.03, 0.41, 0.09)
    const bladeMat = new THREE.MeshStandardMaterial({
      color: '#6e798d',
      metalness: 0.65,
      roughness: 0.34,
    })
    const bladeCount = 18
    for (let i = 0; i < bladeCount; i++) {
      const a = (i / bladeCount) * Math.PI * 2
      const blade = new THREE.Mesh(bladeGeo, bladeMat)
      blade.position.set(0, Math.cos(a) * 0.31, Math.sin(a) * 0.31)
      blade.rotation.set(a, 0.42, 0)
      this.fanRotorGroup.add(blade)
    }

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

    // Softly curved composite inner fuselage wall
    const wallGeo = createCurvedCabinWallGeometry(13.5, 9.6, 128, 28)
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#171b23',
      roughness: 0.88,
      metalness: 0.04,
    })
    const wallMesh = new THREE.Mesh(wallGeo, wallMat)
    cabinGroup.add(wallMesh)

    // Contoured lower cabin armrest / sill ledge below the window (well clear of bezel)
    const sillGeo = applyFuselageCurvature(new THREE.BoxGeometry(12.0, 0.14, 0.34, 36, 2, 2))
    const sillMat = new THREE.MeshStandardMaterial({
      color: '#1f2430',
      roughness: 0.68,
      metalness: 0.10,
    })
    const sillMesh = new THREE.Mesh(sillGeo, sillMat)
    sillMesh.position.set(0, -1.78, 0.06)
    cabinGroup.add(sillMesh)

    // Overhead cabin valance strip
    const valanceGeo = applyFuselageCurvature(new THREE.BoxGeometry(12.0, 0.12, 0.24, 36, 2, 2))
    const valanceMesh = new THREE.Mesh(valanceGeo, sillMat)
    valanceMesh.position.set(0, 1.72, 0.04)
    cabinGroup.add(valanceMesh)

    // Silky-smooth parametric sculpted outer reveal bezel (no faceted triangles)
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
      color: '#252b37',
      roughness: 0.64,
      metalness: 0.12,
    })
    const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat)
    cabinGroup.add(bezelMesh)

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
    const gasketMesh = new THREE.Mesh(gasketGeo, gasketMat)
    cabinGroup.add(gasketMesh)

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
      color: '#5b6475',
      metalness: 0.68,
      roughness: 0.34,
    })
    const trimMesh = new THREE.Mesh(trimGeo, trimMat)
    cabinGroup.add(trimMesh)

    // Motorized translucent window shade (inside recess, lowers slightly on break)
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

    // Layered outer window pane with diagonal sheen & frost filaments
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

    if (this.starMaterial) {
      this.starMaterial.uniforms.uTime.value = elapsed
      const starVis = THREE.MathUtils.clamp(1.0 - dawn * 0.88 + this.smoothBreak * 0.35, 0.08, 1.0)
      this.starMaterial.uniforms.uVisibility.value = starVis
    }

    if (this.moonHaloMat && this.moonCoreMat) {
      const moonVis = THREE.MathUtils.clamp(1.0 - dawn * 0.75 + this.smoothBreak * 0.25, 0.18, 1.0)
      this.moonHaloMat.opacity = 0.45 * moonVis
      this.moonCoreMat.opacity = 0.85 * moonVis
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
      this.cabinAmbientLight.intensity = 0.22 + dawn * 0.08
    }
  }

  public resize(): void {
    // Aspect handled by FocusEngine
  }

  public dispose(): void {
    disposeObject3D(this.scene)
  }
}
