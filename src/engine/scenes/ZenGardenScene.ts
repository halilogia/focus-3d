import * as THREE from 'three'
import type { EngineStateSnapshot, SceneId } from '../../types'
import type {
  FocusScene,
  SceneCameraDefaults,
  SceneInitContext,
  ScenePostConfig,
} from '../types'
import { disposeObject3D } from '../utils/dispose'
import { GLSL_NOISE_CHUNK } from '../utils/shaders'
import { createRadialGlowTexture } from '../utils/textures'

interface PetalSeed {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  vz: number
  rx: number
  ry: number
  rz: number
  spinX: number
  spinY: number
  spinZ: number
  phase: number
  scale: number
}

interface FireflySeed {
  baseX: number
  baseY: number
  baseZ: number
  ampX: number
  ampY: number
  ampZ: number
  freq: number
  phase: number
  threshold: number
  hueMix: number
}

interface BlossomAnchor {
  basePos: THREE.Vector3
  quat: THREE.Quaternion
  scale: number
  phase: number
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uProgress;
  uniform float uIsBreak;
  varying vec3 vWorldDir;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  void main() {
    float h = clamp(vWorldDir.y, 0.0, 1.0);

    vec3 horizonNight = toLinear(vec3(0.038, 0.055, 0.098));
    vec3 midNight = toLinear(vec3(0.018, 0.028, 0.062));
    vec3 zenithNight = toLinear(vec3(0.008, 0.013, 0.030));

    vec3 horizonBreak = toLinear(vec3(0.032, 0.088, 0.092));
    vec3 midBreak = toLinear(vec3(0.018, 0.045, 0.072));

    vec3 horizon = mix(horizonNight, horizonBreak, clamp(uIsBreak * 0.8 + uProgress * 0.25, 0.0, 1.0));
    vec3 mid = mix(midNight, midBreak, uIsBreak * 0.6);

    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.35, h));
    col = mix(col, zenithNight, smoothstep(0.32, 0.92, h));

    // Crisp twinkling stars in nocturnal sky
    vec2 starUv = vec2(atan(vWorldDir.z, vWorldDir.x) * 38.0, vWorldDir.y * 68.0);
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.985) {
      float d = length(f);
      float twinkle = 0.55 + 0.45 * sin(uTime * 1.9 + rnd * 50.0);
      float star = smoothstep(0.22, 0.0, d) * twinkle * smoothstep(0.08, 0.42, h);
      col += toLinear(vec3(0.76, 0.88, 1.0)) * star * 0.68;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`

const RAKED_SAND_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const RAKED_SAND_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLanternPos;
  uniform float uLanternIntensity;
  uniform float uProgress;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  float pondSignedDist(vec2 xz) {
    vec2 rel = (xz - vec2(2.05, 0.45)) / vec2(1.98, 1.48);
    return (length(rel) - 1.0) * 1.65;
  }

  float sandGrooveHeight(vec2 xz) {
    // Distance from hero zen stone triad & pond rim
    float d0 = length(xz - vec2(-1.35, -0.45)) - 0.62;
    float d1 = length(xz - vec2(-2.05, 0.08)) - 0.44;
    float d2 = length(xz - vec2(-0.55, 0.15)) - 0.42;
    float dStones = min(d0, min(d1, d2));

    float dPond = pondSignedDist(xz);
    float dFeature = min(dStones, dPond);

    // Blend concentric grooves smoothly into longitudinal raked lines
    float ringMask = 1.0 - smoothstep(0.15, 2.75, dFeature);
    float ringWave = sin(dFeature * 21.0);

    float lineWarp = 0.22 * sin(xz.x * 0.45) + 0.08 * sin(xz.x * 1.1 + 1.4);
    float parallelWave = sin((xz.y + lineWarp) * 20.0);

    float groove = mix(parallelWave, ringWave, ringMask);
    float ridge = 1.0 - abs(groove);
    float grain = (noise2D(xz * 18.0) - 0.5) * 0.14;
    return ridge * 0.92 + grain;
  }

  void main() {
    vec2 xz = vWorldPos.xz;

    float dPond = pondSignedDist(xz);
    if (dPond < -0.05) {
      discard;
    }

    float hC = sandGrooveHeight(xz);
    float eps = 0.025;
    float hX = sandGrooveHeight(xz + vec2(eps, 0.0));
    float hZ = sandGrooveHeight(xz + vec2(0.0, eps));
    vec2 grad = vec2(hX - hC, hZ - hC) / eps;

    // Pronounced normal tilt so raked karesansui ridges read crisply under grazing moonlight
    vec3 normal = normalize(vec3(-grad.x * 0.068, 1.0, -grad.y * 0.068));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    float fineNoise = noise2D(xz * 26.0);
    vec3 sandShadow = toLinear(vec3(0.062, 0.068, 0.085));
    vec3 sandCrest = toLinear(vec3(0.215, 0.228, 0.258));
    vec3 baseCol = mix(sandShadow, sandCrest, clamp(pow(clamp(hC, 0.0, 1.0), 1.35) * 0.85 + fineNoise * 0.16, 0.0, 1.0));

    // Grazing cool moonlight
    vec3 moonDir = normalize(vec3(0.45, 0.42, -0.78));
    float moonDiff = max(dot(normal, moonDir), 0.0);
    vec3 moonHalf = normalize(moonDir + viewDir);
    float moonSpec = pow(max(dot(normal, moonHalf), 0.0), 38.0);
    vec3 col = baseCol * (0.34 + 1.05 * moonDiff);
    col += toLinear(vec3(0.58, 0.74, 0.98)) * moonSpec * 0.24;

    // Warm flickering Toro lantern light spilling over raked grooves
    vec3 toLantern = uLanternPos - vWorldPos;
    float lDist = length(toLantern);
    vec3 lDir = normalize(toLantern);
    float lAtten = 1.0 / (1.0 + lDist * lDist * 0.28);
    float lDiff = max(dot(normal, lDir), 0.0);
    vec3 lHalf = normalize(lDir + viewDir);
    float lSpec = pow(max(dot(normal, lHalf), 0.0), 26.0);
    vec3 warmAmber = toLinear(vec3(1.0, 0.60, 0.22));
    col += warmAmber * baseCol * lDiff * lAtten * uLanternIntensity * 3.8;
    col += warmAmber * lSpec * lAtten * uLanternIntensity * 0.28;

    // Subtle mineral quartz sparkle in sand grains
    vec2 sparkleCell = floor(xz * 42.0);
    float spRnd = hash21(sparkleCell);
    if (spRnd > 0.94) {
      float glint = pow(max(dot(normal, viewDir), 0.0), 4.0) * (0.5 + 0.5 * sin(uTime * 1.4 + spRnd * 50.0));
      vec3 spCol = mix(toLinear(vec3(0.68, 0.80, 1.0)), warmAmber, clamp(lAtten * 2.2, 0.0, 1.0));
      col += spCol * glint * 0.22;
    }

    // Subtle bioluminescent ambient tint during progress / break
    vec3 bioTint = toLinear(vec3(0.18, 0.68, 0.46));
    col += bioTint * (0.008 + 0.022 * uIsBreak + 0.012 * uProgress + 0.008 * uAudioEnergy) * smoothstep(0.0, 1.8, dPond);

    // Contact ambient occlusion near rocks and pond border
    float d0 = length(xz - vec2(-1.35, -0.45)) - 0.62;
    float d1 = length(xz - vec2(-2.05, 0.08)) - 0.44;
    float d2 = length(xz - vec2(-0.55, 0.15)) - 0.42;
    float ao = smoothstep(-0.08, 0.45, min(d0, min(d1, d2))) * smoothstep(-0.02, 0.32, dPond);
    col *= (0.40 + 0.60 * ao);

    gl_FragColor = vec4(col, 1.0);
  }
`

const POND_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const POND_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLanternPos;
  uniform float uLanternIntensity;
  uniform float uProgress;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  float pondRipples(vec2 xz, float t) {
    vec2 dropPt = vec2(2.82, -0.32);
    float d = length(xz - dropPt);

    // Primary repeating concentric shishi-odoshi ripples
    float cycle = fract(t * 0.24);
    float front = cycle * 3.6;
    float env = exp(-abs(d - front) * 3.4) * (1.0 - cycle * 0.68) * exp(-d * 0.38);
    float wave1 = sin((d - front) * 20.0) * env;

    // Secondary staggered ripple train
    float cycle2 = fract(t * 0.24 + 0.5);
    float front2 = cycle2 * 3.6;
    float env2 = exp(-abs(d - front2) * 3.6) * (1.0 - cycle2 * 0.72) * exp(-d * 0.42);
    float wave2 = sin((d - front2) * 20.0) * env2;

    float breeze = (noise2D(xz * 1.8 + vec2(t * 0.08, -t * 0.06)) - 0.5) * 0.12;
    return (wave1 + wave2) * 0.65 + breeze;
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float h = pondRipples(xz, uTime);
    float eps = 0.02;
    float hx = pondRipples(xz + vec2(eps, 0.0), uTime);
    float hz = pondRipples(xz + vec2(0.0, eps), uTime);
    vec2 grad = vec2(hx - h, hz - h) / eps;

    vec3 normal = normalize(vec3(-grad.x * 0.10, 1.0, -grad.y * 0.10));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(clamp(1.0 - max(dot(viewDir, normal), 0.0), 0.0, 1.0), 2.8);

    vec3 deepPond = toLinear(vec3(0.018, 0.026, 0.044));
    vec3 skyMirror = mix(toLinear(vec3(0.058, 0.095, 0.165)), toLinear(vec3(0.055, 0.125, 0.140)), uIsBreak * 0.7 + uProgress * 0.2);
    vec3 col = mix(deepPond, skyMirror, clamp(fresnel * 0.85 + 0.08, 0.0, 1.0));

    // Moonlight reflection specular
    vec3 moonDir = normalize(vec3(0.35, 0.52, -0.78));
    vec3 refl = reflect(-viewDir, normal);
    float moonSpec = pow(max(dot(refl, moonDir), 0.0), 75.0);
    col += toLinear(vec3(0.72, 0.86, 1.0)) * moonSpec * 0.82;

    // Warm Toro lantern reflection column shimmering across pond ripples
    vec3 toLantern = normalize(uLanternPos - vWorldPos);
    float lanternRefl = pow(max(dot(refl, toLantern), 0.0), 22.0);
    float lanternGlow = pow(max(dot(refl, toLantern), 0.0), 5.0);
    vec3 warmAmber = toLinear(vec3(1.0, 0.58, 0.22));
    col += warmAmber * (lanternRefl * 0.95 + lanternGlow * 0.20) * uLanternIntensity;

    // Subtle sakura blossom & firefly reflection shimmer on upper-right pond
    float blossomRefl = smoothstep(1.2, 3.6, xz.x) * smoothstep(1.8, -0.8, xz.y);
    vec3 sakuraTint = mix(toLinear(vec3(0.85, 0.45, 0.68)), toLinear(vec3(0.45, 0.92, 0.72)), uIsBreak * 0.65);
    col += sakuraTint * blossomRefl * (0.04 + 0.05 * uProgress + 0.04 * uAudioEnergy) * (0.5 + 0.5 * fresnel);

    // Subtle edge ring glint on expanding concentric ripples
    float ringHighlight = clamp(length(grad) * 0.055, 0.0, 0.22);
    col += toLinear(vec3(0.42, 0.62, 0.85)) * ringHighlight;

    gl_FragColor = vec4(col, 1.0);
  }
`

function createSculptedBasaltRock(
  radiusX: number,
  radiusY: number,
  radiusZ: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 4)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)

  const rockDark = new THREE.Color('#0c0f14')
  const rockMid = new THREE.Color('#1c2129')
  const mossGreen = new THREE.Color('#1a3320')
  const tmpColor = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i)
    let y = pos.getY(i)
    let z = pos.getZ(i)

    if (y < -0.25) {
      y = -0.25 + (y + 0.25) * 0.28
    }

    const n1 = Math.sin(x * 3.4 + seed) * Math.cos(y * 4.2 + seed * 1.7) * 0.13
    const n2 = Math.sin(z * 5.1 + seed * 2.3) * Math.sin(y * 2.7 + x * 2.1) * 0.09
    const strata = Math.sin(y * 11.0 + seed) * 0.03
    const disp = 1.0 + n1 + n2 + strata

    x *= radiusX * disp
    y *= radiusY * disp
    z *= radiusZ * disp
    pos.setXYZ(i, x, y, z)

    const heightNorm = THREE.MathUtils.clamp((y + radiusY * 0.25) / (radiusY * 1.25), 0, 1)
    tmpColor.copy(rockDark).lerp(rockMid, heightNorm * 0.72)
    const mossPattern =
      Math.sin(x * 5.0 + seed * 3.1) * Math.cos(z * 5.0 - seed) * 0.5 + 0.5
    const mossMask =
      (1.0 - THREE.MathUtils.smoothstep(heightNorm, 0.05, 0.42)) *
      THREE.MathUtils.smoothstep(mossPattern, 0.42, 0.85)
    tmpColor.lerp(mossGreen, mossMask * 0.78)

    colors[i * 3] = tmpColor.r
    colors[i * 3 + 1] = tmpColor.g
    colors[i * 3 + 2] = tmpColor.b
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

function createPetalGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    0, 0, -0.042,
    -0.028, 0.007, 0.006,
    0, 0.001, 0.042,
    0.028, 0.007, 0.006,
  ])
  const indices = [0, 1, 2, 0, 2, 3]
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export class ZenGardenScene implements FocusScene {
  readonly id: SceneId = 'zen'
  readonly scene = new THREE.Scene()

  readonly cameraDefaults: SceneCameraDefaults = {
    position: [0, 3.6, 8.8],
    target: [0, 0.2, 0],
    fov: 45,
    near: 0.1,
    far: 120,
    parallaxStrength: 0.14,
    enableOrbit: true,
    minDistance: 5.5,
    maxDistance: 13.5,
    minPolarAngle: 0.45,
    maxPolarAngle: 1.38,
  }

  readonly postConfig: ScenePostConfig = {
    bloomStrength: 0.36,
    bloomRadius: 0.42,
    bloomThreshold: 0.88,
    vignetteIntensity: 0.36,
    exposure: 0.98,
  }

  private skyMaterial: THREE.ShaderMaterial | null = null
  private sandMaterial: THREE.ShaderMaterial | null = null
  private pondMaterial: THREE.ShaderMaterial | null = null

  private lanternPos = new THREE.Vector3(-2.65, 1.02, -1.85)
  private lanternLight: THREE.PointLight | null = null
  private lanternFlameMat: THREE.MeshBasicMaterial | null = null
  private lanternHalo: THREE.Sprite | null = null

  private waterDropMesh: THREE.Mesh | null = null
  private sakuraGroup: THREE.Group | null = null
  private blossomMesh: THREE.InstancedMesh | null = null
  private blossomAnchors: BlossomAnchor[] = []
  private petalMesh: THREE.InstancedMesh | null = null
  private petalSeeds: PetalSeed[] = []
  private fireflyMesh: THREE.InstancedMesh | null = null
  private fireflySeeds: FireflySeed[] = []

  private dummy = new THREE.Object3D()
  private tmpColor = new THREE.Color()
  private emeraldColor = new THREE.Color('#5affaa')
  private goldColor = new THREE.Color('#ffd366')
  private warmFireflyColor = new THREE.Color('#ffb54a')

  init(ctx: SceneInitContext): void {
    this.scene.background = new THREE.Color('#04070e')
    this.scene.fog = new THREE.FogExp2('#050912', 0.018)
    this.scene.environmentIntensity = 0.08

    this.buildLighting()
    this.buildNightSky()
    this.buildCourtyardEnclosure()
    this.buildRakedSandAndPond()
    this.buildBasaltZenStones()
    this.buildToroLantern()
    this.buildBambooShishiOdoshi()
    this.buildSakuraBranchAndBlossoms()
    this.buildDriftingPetals(ctx.quality)
    this.buildFireflies(ctx.quality)
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight('#3c557c', '#0d0f14', 0.24)
    this.scene.add(hemi)

    const moon = new THREE.DirectionalLight('#7ea4de', 0.58)
    moon.position.set(5.5, 9.5, -8.5)
    this.scene.add(moon)

    const softRim = new THREE.DirectionalLight('#263652', 0.16)
    softRim.position.set(-4.5, 3.0, 6.0)
    this.scene.add(softRim)
  }

  private buildNightSky(): void {
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uIsBreak: { value: 0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(56, 32, 20), this.skyMaterial)
    this.scene.add(skyDome)
  }

  private buildCourtyardEnclosure(): void {
    const charredWoodMat = new THREE.MeshStandardMaterial({
      color: '#141110',
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.08,
    })
    const darkSlateMat = new THREE.MeshStandardMaterial({
      color: '#13161d',
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.10,
    })

    const outerApron = new THREE.Mesh(new THREE.PlaneGeometry(42, 42), darkSlateMat)
    outerApron.rotation.x = -Math.PI / 2
    outerApron.position.y = -0.08
    this.scene.add(outerApron)

    const borders: Array<[number, number, number, number, number, number]> = [
      [0, 0.06, -5.35, 14.4, 0.22, 0.26],
      [0, 0.06, 5.35, 14.4, 0.22, 0.26],
      [-7.1, 0.06, 0, 0.26, 0.22, 10.9],
      [7.1, 0.06, 0, 0.26, 0.22, 10.9],
    ]
    for (const [x, y, z, w, h, d] of borders) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), charredWoodMat)
      beam.position.set(x, y, z)
      this.scene.add(beam)
    }

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(14.8, 2.2, 0.24), darkSlateMat)
    backWall.position.set(0, 1.05, -5.85)
    this.scene.add(backWall)

    const wallCap = new THREE.Mesh(new THREE.BoxGeometry(15.1, 0.14, 0.36), charredWoodMat)
    wallCap.position.set(0, 2.18, -5.85)
    this.scene.add(wallCap)

    for (let x = -6.8; x <= 6.8; x += 0.56) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.05, 0.07), charredWoodMat)
      slat.position.set(x, 1.05, -5.7)
      this.scene.add(slat)
    }

    const stepPositions: Array<[number, number, number]> = [
      [-3.9, 0.03, 3.3],
      [-3.1, 0.03, 2.45],
      [-2.35, 0.03, 1.7],
    ]
    for (let i = 0; i < stepPositions.length; i++) {
      const [sx, sy, sz] = stepPositions[i]
      const stone = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42 - i * 0.03, 0.45 - i * 0.03, 0.07, 16),
        darkSlateMat,
      )
      stone.scale.set(1.18, 1, 0.85)
      stone.rotation.y = 0.25 * (i + 1)
      stone.position.set(sx, sy, sz)
      this.scene.add(stone)
    }
  }

  private buildRakedSandAndPond(): void {
    this.sandMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLanternPos: { value: this.lanternPos.clone() },
        uLanternIntensity: { value: 1.0 },
        uProgress: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: RAKED_SAND_VERTEX_SHADER,
      fragmentShader: RAKED_SAND_FRAGMENT_SHADER,
    })

    const sandGeo = new THREE.PlaneGeometry(14.0, 10.5, 1, 1)
    sandGeo.rotateX(-Math.PI / 2)
    const sand = new THREE.Mesh(sandGeo, this.sandMaterial)
    sand.position.set(0, 0, 0)
    this.scene.add(sand)

    this.pondMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLanternPos: { value: this.lanternPos.clone() },
        uLanternIntensity: { value: 1.0 },
        uProgress: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: POND_VERTEX_SHADER,
      fragmentShader: POND_FRAGMENT_SHADER,
    })

    const pondGeo = new THREE.CircleGeometry(1.0, 64)
    pondGeo.rotateX(-Math.PI / 2)
    pondGeo.scale(2.04, 1, 1.54)
    const pond = new THREE.Mesh(pondGeo, this.pondMaterial)
    pond.position.set(2.05, -0.015, 0.45)
    this.scene.add(pond)

    const pebbleMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.14,
    })
    const pebbleCount = 22
    for (let i = 0; i < pebbleCount; i++) {
      const angle = (i / pebbleCount) * Math.PI * 2
      const rx = 1.98 + Math.sin(i * 2.7) * 0.06
      const rz = 1.48 + Math.cos(i * 1.9) * 0.05
      const px = 2.05 + Math.cos(angle) * rx
      const pz = 0.45 + Math.sin(angle) * rz
      const size = 0.16 + ((i * 7) % 5) * 0.032
      const geo = createSculptedBasaltRock(size * 1.3, size * 0.65, size * 1.05, i * 1.73)
      const stone = new THREE.Mesh(geo, pebbleMat)
      stone.position.set(px, size * 0.08, pz)
      stone.rotation.y = angle + i * 0.4
      this.scene.add(stone)
    }
  }

  private buildBasaltZenStones(): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })

    const specs: Array<{
      pos: [number, number, number]
      scale: [number, number, number]
      rot: [number, number, number]
      seed: number
    }> = [
      { pos: [-1.35, 0.24, -0.45], scale: [0.58, 1.08, 0.50], rot: [0.06, 0.4, -0.05], seed: 1.2 },
      { pos: [-2.05, 0.14, 0.08], scale: [0.44, 0.62, 0.38], rot: [-0.08, 1.1, 0.14], seed: 4.5 },
      { pos: [-0.55, 0.10, 0.15], scale: [0.46, 0.34, 0.36], rot: [0.04, -0.5, -0.08], seed: 7.9 },
    ]

    for (const s of specs) {
      const geo = createSculptedBasaltRock(s.scale[0], s.scale[1], s.scale[2], s.seed)
      const mesh = new THREE.Mesh(geo, stoneMat)
      mesh.position.set(...s.pos)
      mesh.rotation.set(...s.rot)
      this.scene.add(mesh)
    }
  }

  private buildToroLantern(): void {
    const group = new THREE.Group()
    group.position.set(this.lanternPos.x, 0, this.lanternPos.z)

    const graniteMat = new THREE.MeshStandardMaterial({
      color: '#232730',
      roughness: 0.90,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 6), graniteMat)
    plinth.position.y = 0.07
    group.add(plinth)

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.56, 8), graniteMat)
    shaft.position.y = 0.42
    group.add(shaft)

    const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.20, 0.14, 6), graniteMat)
    platform.position.y = 0.77
    group.add(platform)

    const pillarOffsets: Array<[number, number]> = [
      [-0.14, -0.14],
      [0.14, -0.14],
      [-0.14, 0.14],
      [0.14, 0.14],
    ]
    for (const [px, pz] of pillarOffsets) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.34, 0.055), graniteMat)
      pillar.position.set(px, 1.01, pz)
      group.add(pillar)
    }

    const roofPoints = [
      new THREE.Vector2(0.48, 0.0),
      new THREE.Vector2(0.42, 0.045),
      new THREE.Vector2(0.28, 0.11),
      new THREE.Vector2(0.14, 0.20),
      new THREE.Vector2(0.07, 0.24),
    ]
    const roof = new THREE.Mesh(new THREE.LatheGeometry(roofPoints, 6), graniteMat)
    roof.position.y = 1.18
    group.add(roof)

    const finialBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.05, 6), graniteMat)
    finialBase.position.y = 1.44
    group.add(finialBase)

    const finialOrb = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), graniteMat)
    finialOrb.scale.set(1, 1.35, 1)
    finialOrb.position.y = 1.52
    group.add(finialOrb)

    this.lanternFlameMat = new THREE.MeshBasicMaterial({
      color: '#ff9a38',
      toneMapped: false,
    })
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.058, 14, 12), this.lanternFlameMat)
    flame.scale.set(0.85, 1.35, 0.85)
    flame.position.y = 1.01
    group.add(flame)

    const haloTex = createRadialGlowTexture(
      [
        [0, 'rgba(255, 185, 105, 0.65)'],
        [0.34, 'rgba(255, 128, 45, 0.26)'],
        [1, 'rgba(255, 95, 20, 0)'],
      ],
      128,
    )
    this.lanternHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.72,
      }),
    )
    this.lanternHalo.position.y = 1.02
    this.lanternHalo.scale.set(1.1, 1.1, 1)
    this.lanternHalo.renderOrder = 4
    group.add(this.lanternHalo)

    this.lanternLight = new THREE.PointLight('#ff9438', 2.8, 10.0, 1.65)
    this.lanternLight.position.y = 1.02
    group.add(this.lanternLight)

    this.scene.add(group)
  }

  private buildBambooShishiOdoshi(): void {
    const bambooMat = new THREE.MeshStandardMaterial({
      color: '#2b3822',
      roughness: 0.68,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })

    const group = new THREE.Group()
    group.position.set(3.25, 0, -0.58)

    const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.66, 12), bambooMat)
    postL.position.set(-0.1, 0.32, 0)
    group.add(postL)

    const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.66, 12), bambooMat)
    postR.position.set(0.1, 0.32, 0)
    group.add(postR)

    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.28, 10), bambooMat)
    crossbar.rotation.z = Math.PI / 2
    crossbar.position.set(0, 0.54, 0)
    group.add(crossbar)

    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.040, 0.72, 12), bambooMat)
    spout.rotation.z = 1.18
    spout.rotation.y = -0.56
    spout.position.set(-0.22, 0.56, 0.14)
    group.add(spout)

    this.scene.add(group)

    this.waterDropMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 10, 8),
      new THREE.MeshBasicMaterial({
        color: '#9bc4f0',
        transparent: true,
        opacity: 0.80,
      }),
    )
    this.waterDropMesh.position.set(2.82, 0.44, -0.32)
    this.waterDropMesh.renderOrder = 2
    this.scene.add(this.waterDropMesh)
  }

  private buildSakuraBranchAndBlossoms(): void {
    this.sakuraGroup = new THREE.Group()

    const barkMat = new THREE.MeshStandardMaterial({
      color: '#151014',
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.08,
    })

    const branchPaths: Array<{ points: THREE.Vector3[]; radius: number }> = [
      {
        points: [
          new THREE.Vector3(5.6, -0.1, -3.1),
          new THREE.Vector3(4.9, 1.85, -2.35),
          new THREE.Vector3(3.75, 2.85, -1.55),
          new THREE.Vector3(2.25, 3.05, -0.88),
          new THREE.Vector3(0.95, 2.75, -0.45),
        ],
        radius: 0.14,
      },
      {
        points: [
          new THREE.Vector3(3.75, 2.85, -1.55),
          new THREE.Vector3(3.15, 3.45, -1.15),
          new THREE.Vector3(2.15, 3.72, -0.75),
        ],
        radius: 0.068,
      },
      {
        points: [
          new THREE.Vector3(3.15, 2.98, -1.2),
          new THREE.Vector3(2.55, 2.52, -0.65),
          new THREE.Vector3(1.85, 2.28, -0.25),
        ],
        radius: 0.055,
      },
      {
        points: [
          new THREE.Vector3(4.45, 2.38, -1.95),
          new THREE.Vector3(4.05, 3.05, -1.55),
          new THREE.Vector3(3.55, 3.42, -1.25),
        ],
        radius: 0.05,
      },
    ]

    const tipCurves: THREE.CatmullRomCurve3[] = []
    for (const bp of branchPaths) {
      const curve = new THREE.CatmullRomCurve3(bp.points)
      tipCurves.push(curve)
      const tubeGeo = new THREE.TubeGeometry(curve, 28, bp.radius, 8, false)
      const pos = tubeGeo.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const ringIdx = Math.floor(i / 9)
        const t = ringIdx / 28
        const center = curve.getPointAt(Math.min(1, t))
        const taper = THREE.MathUtils.lerp(1.0, 0.32, t)
        pos.setXYZ(
          i,
          center.x + (pos.getX(i) - center.x) * taper,
          center.y + (pos.getY(i) - center.y) * taper,
          center.z + (pos.getZ(i) - center.z) * taper,
        )
      }
      tubeGeo.computeVertexNormals()
      this.sakuraGroup.add(new THREE.Mesh(tubeGeo, barkMat))
    }

    // Softly glowing delicate sakura blossom clusters without bloom blowout
    const blossomGeo = new THREE.IcosahedronGeometry(0.072, 1)
    const blossomMat = new THREE.MeshStandardMaterial({
      color: '#c47292',
      emissive: '#6e2848',
      emissiveIntensity: 0.14,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.10,
    })

    const blossomCount = 135
    const blossoms = new THREE.InstancedMesh(blossomGeo, blossomMat, blossomCount)
    blossoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    for (let i = 0; i < blossomCount; i++) {
      const curve = tipCurves[i % tipCurves.length]
      const t = 0.36 + ((i * 0.6180339) % 0.63)
      const pt = curve.getPointAt(t)
      const r1 = Math.sin(i * 19.31) * 0.30
      const r2 = Math.cos(i * 27.17) * 0.22
      const r3 = Math.sin(i * 41.73) * 0.24

      const basePos = new THREE.Vector3(pt.x + r1, pt.y + r2 * 0.7 + 0.04, pt.z + r3)
      const euler = new THREE.Euler(r1 * 2, r2 * 3, r3 * 2)
      const quat = new THREE.Quaternion().setFromEuler(euler)
      const scale = 0.62 + ((i * 13) % 9) * 0.075

      this.blossomAnchors.push({ basePos, quat, scale, phase: i * 0.41 })
      this.dummy.position.copy(basePos)
      this.dummy.quaternion.copy(quat)
      this.dummy.scale.set(scale, scale * 0.76, scale)
      this.dummy.updateMatrix()
      blossoms.setMatrixAt(i, this.dummy.matrix)

      this.tmpColor.setHSL(0.94 + (i % 5) * 0.008, 0.58, 0.58 + (i % 3) * 0.04)
      blossoms.setColorAt(i, this.tmpColor)
    }

    blossoms.instanceMatrix.needsUpdate = true
    if (blossoms.instanceColor) blossoms.instanceColor.needsUpdate = true
    this.blossomMesh = blossoms
    this.sakuraGroup.add(blossoms)
    this.scene.add(this.sakuraGroup)
  }

  private buildDriftingPetals(quality: Exclude<'high' | 'balanced', 'auto'>): void {
    const count = quality === 'high' ? 440 : 405
    const petalGeo = createPetalGeometry()
    const petalMat = new THREE.MeshStandardMaterial({
      color: '#cf7d9e',
      emissive: '#591e3a',
      emissiveIntensity: 0.10,
      roughness: 0.72,
      side: THREE.DoubleSide,
      envMapIntensity: 0.10,
    })

    const mesh = new THREE.InstancedMesh(petalGeo, petalMat, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false

    for (let i = 0; i < count; i++) {
      const f1 = Math.abs(Math.sin(i * 12.9898))
      const f2 = Math.abs(Math.sin(i * 78.233))
      const f3 = Math.abs(Math.sin(i * 37.719))

      const seed: PetalSeed = {
        x: -3.2 + f1 * 8.2,
        y: 0.1 + f2 * 4.1,
        z: -2.8 + f3 * 5.6,
        vx: -0.22 - (i % 5) * 0.045,
        vy: -0.24 - (i % 7) * 0.032,
        vz: 0.06 + (i % 3) * 0.035,
        rx: f1 * Math.PI * 2,
        ry: f2 * Math.PI * 2,
        rz: f3 * Math.PI * 2,
        spinX: 0.9 + (i % 4) * 0.45,
        spinY: 1.1 + (i % 5) * 0.35,
        spinZ: 0.7 + (i % 3) * 0.5,
        phase: i * 0.37,
        scale: 0.55 + (i % 6) * 0.08,
      }
      this.petalSeeds.push(seed)

      this.tmpColor.setHSL(0.935 + (i % 4) * 0.012, 0.58, 0.62 + (i % 3) * 0.05)
      mesh.setColorAt(i, this.tmpColor)
    }

    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    this.petalMesh = mesh
    this.scene.add(mesh)
  }

  private buildFireflies(quality: Exclude<'high' | 'balanced', 'auto'>): void {
    const count = quality === 'high' ? 250 : 205
    const geo = new THREE.SphereGeometry(0.017, 8, 6)
    const mat = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    })

    const mesh = new THREE.InstancedMesh(geo, mat, count)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.renderOrder = 5

    for (let i = 0; i < count; i++) {
      const h1 = (Math.sin(i * 17.13) * 43758.5453) % 1
      const h2 = (Math.sin(i * 63.71) * 19341.123) % 1
      const h3 = (Math.sin(i * 91.37) * 28411.771) % 1
      const f1 = h1 < 0 ? h1 + 1 : h1
      const f2 = h2 < 0 ? h2 + 1 : h2
      const f3 = h3 < 0 ? h3 + 1 : h3

      const seed: FireflySeed = {
        baseX: (f1 - 0.5) * 10.6,
        baseY: 0.18 + f2 * 2.15,
        baseZ: -4.2 + f3 * 7.8,
        ampX: 0.25 + (i % 5) * 0.09,
        ampY: 0.18 + (i % 4) * 0.08,
        ampZ: 0.22 + (i % 6) * 0.07,
        freq: 0.45 + (i % 7) * 0.08,
        phase: i * 0.53,
        threshold: i / count,
        hueMix: (i % 10) / 10,
      }
      this.fireflySeeds.push(seed)

      this.dummy.position.set(seed.baseX, seed.baseY, seed.baseZ)
      this.dummy.scale.setScalar(0.01)
      this.dummy.updateMatrix()
      mesh.setMatrixAt(i, this.dummy.matrix)
      mesh.setColorAt(i, this.warmFireflyColor)
    }

    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    this.fireflyMesh = mesh
    this.scene.add(mesh)
  }

  update(elapsed: number, delta: number, state: EngineStateSnapshot): void {
    const p = THREE.MathUtils.clamp(state.progress, 0, 1)
    const isBreakMix = state.isBreak ? 1.0 : 0.0
    const dt = Math.min(delta, 0.05)

    const flicker =
      0.92 +
      0.08 * Math.sin(elapsed * 5.8) +
      0.05 * Math.sin(elapsed * 13.7 + 1.2) +
      state.audioEnergy * 0.10

    if (this.skyMaterial) {
      this.skyMaterial.uniforms.uTime.value = elapsed
      this.skyMaterial.uniforms.uProgress.value = p
      this.skyMaterial.uniforms.uIsBreak.value = isBreakMix
    }

    if (this.sandMaterial) {
      this.sandMaterial.uniforms.uTime.value = elapsed
      this.sandMaterial.uniforms.uLanternIntensity.value = flicker
      this.sandMaterial.uniforms.uProgress.value = p
      this.sandMaterial.uniforms.uIsBreak.value = isBreakMix
      this.sandMaterial.uniforms.uAudioEnergy.value = state.audioEnergy
    }

    if (this.pondMaterial) {
      this.pondMaterial.uniforms.uTime.value = elapsed
      this.pondMaterial.uniforms.uLanternIntensity.value = flicker
      this.pondMaterial.uniforms.uProgress.value = p
      this.pondMaterial.uniforms.uIsBreak.value = isBreakMix
      this.pondMaterial.uniforms.uAudioEnergy.value = state.audioEnergy
    }

    if (this.lanternLight) {
      this.lanternLight.intensity = 2.75 * flicker
      this.lanternLight.position.x = Math.sin(elapsed * 6.4) * 0.012
      this.lanternLight.position.z = Math.cos(elapsed * 5.1) * 0.012
    }
    if (this.lanternFlameMat) {
      this.lanternFlameMat.color.setRGB(1.15 * flicker, 0.68 * flicker, 0.28 * flicker)
    }
    if (this.lanternHalo) {
      this.lanternHalo.material.opacity = 0.68 * flicker
      const s = 1.08 + 0.06 * Math.sin(elapsed * 4.2)
      this.lanternHalo.scale.set(s, s, 1)
    }

    if (this.waterDropMesh) {
      const cycle = (elapsed * 0.24) % 1
      if (cycle < 0.16) {
        const dropT = cycle / 0.16
        this.waterDropMesh.visible = true
        this.waterDropMesh.position.y = 0.44 - dropT * dropT * 0.45
      } else {
        this.waterDropMesh.visible = false
      }
    }

    if (this.sakuraGroup) {
      this.sakuraGroup.rotation.z = Math.sin(elapsed * 0.55) * 0.012
      this.sakuraGroup.rotation.x = Math.cos(elapsed * 0.42) * 0.008
    }

    if (this.blossomMesh) {
      for (let i = 0; i < this.blossomAnchors.length; i++) {
        const b = this.blossomAnchors[i]
        const flutter = Math.sin(elapsed * 1.4 + b.phase) * 0.012
        this.dummy.position.set(b.basePos.x + flutter, b.basePos.y + flutter * 0.5, b.basePos.z)
        this.dummy.quaternion.copy(b.quat)
        const breathe = b.scale * (1.0 + 0.04 * Math.sin(elapsed * 1.1 + b.phase))
        this.dummy.scale.set(breathe, breathe * 0.76, breathe)
        this.dummy.updateMatrix()
        this.blossomMesh.setMatrixAt(i, this.dummy.matrix)
      }
      this.blossomMesh.instanceMatrix.needsUpdate = true
    }

    if (this.petalMesh) {
      const breezeX = -0.18 + Math.sin(elapsed * 0.35) * 0.12
      for (let i = 0; i < this.petalSeeds.length; i++) {
        const s = this.petalSeeds[i]
        const flutterX = Math.sin(elapsed * 2.1 + s.phase) * 0.22
        const flutterZ = Math.cos(elapsed * 1.7 + s.phase * 1.3) * 0.16

        s.x += (s.vx + breezeX + flutterX) * dt
        s.y += s.vy * dt
        s.z += (s.vz + flutterZ) * dt
        s.rx += s.spinX * dt
        s.ry += s.spinY * dt
        s.rz += s.spinZ * dt

        if (s.y < 0.02 || s.x < -5.8) {
          s.x = 0.8 + ((i * 0.37) % 4.3)
          s.y = 2.7 + ((i * 0.53) % 1.4)
          s.z = -2.2 + ((i * 0.71) % 2.4)
        }

        this.dummy.position.set(s.x, s.y, s.z)
        this.dummy.rotation.set(s.rx, s.ry, s.rz)
        this.dummy.scale.setScalar(s.scale)
        this.dummy.updateMatrix()
        this.petalMesh.setMatrixAt(i, this.dummy.matrix)
      }
      this.petalMesh.instanceMatrix.needsUpdate = true
    }

    if (this.fireflyMesh) {
      const activeRatio = state.isBreak ? 1.0 : 0.38 + p * 0.62
      const riseLift = state.isBreak ? 0.55 : p * 0.65
      const glowGain =
        (state.isBreak ? 1.18 : 0.82 + p * 0.42) * (1.0 + state.audioEnergy * 0.18)

      for (let i = 0; i < this.fireflySeeds.length; i++) {
        const f = this.fireflySeeds[i]
        const enabled = THREE.MathUtils.smoothstep(
          activeRatio,
          f.threshold - 0.12,
          f.threshold + 0.06,
        )
        const pulse = 0.35 + 0.65 * Math.sin(elapsed * (1.5 + f.freq) + f.phase)
        const scale = Math.max(0.001, enabled * (0.45 + 0.70 * pulse))

        const x = f.baseX + Math.sin(elapsed * f.freq + f.phase) * f.ampX
        const y = f.baseY + riseLift + Math.sin(elapsed * f.freq * 0.75 + f.phase * 1.4) * f.ampY
        const z = f.baseZ + Math.cos(elapsed * f.freq * 0.85 + f.phase) * f.ampZ

        this.dummy.position.set(x, y, z)
        this.dummy.rotation.set(0, 0, 0)
        this.dummy.scale.setScalar(scale)
        this.dummy.updateMatrix()
        this.fireflyMesh.setMatrixAt(i, this.dummy.matrix)

        if (state.isBreak) {
          this.tmpColor.copy(this.emeraldColor).lerp(this.goldColor, f.hueMix)
        } else {
          this.tmpColor
            .copy(this.warmFireflyColor)
            .lerp(this.emeraldColor, p * 0.45 * f.hueMix)
        }
        this.tmpColor.multiplyScalar((0.55 + 0.68 * pulse) * glowGain)
        this.fireflyMesh.setColorAt(i, this.tmpColor)
      }
      this.fireflyMesh.instanceMatrix.needsUpdate = true
      if (this.fireflyMesh.instanceColor) this.fireflyMesh.instanceColor.needsUpdate = true
    }
  }

  resize(_width: number, _height: number): void {
    // Camera aspect and composer sizing are managed by FocusEngine
  }

  dispose(): void {
    disposeObject3D(this.scene)
    this.skyMaterial = null
    this.sandMaterial = null
    this.pondMaterial = null
    this.lanternLight = null
    this.lanternFlameMat = null
    this.lanternHalo = null
    this.waterDropMesh = null
    this.sakuraGroup = null
    this.blossomMesh = null
    this.blossomAnchors = []
    this.petalMesh = null
    this.petalSeeds = []
    this.fireflyMesh = null
    this.fireflySeeds = []
  }
}
