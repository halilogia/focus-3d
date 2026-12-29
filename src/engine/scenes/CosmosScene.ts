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

interface ShardOrbitData {
  baseRadius: number
  baseAngle: number
  angularSpeed: number
  inclination: number
  azimuthTilt: number
  phase: number
  scale: number
  harmonicRing: number
  spinSpeed: number
}

const GLSL_LINEAR_HELPER = /* glsl */ `
vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}
`

const COSMOS_NEBULA_VERT = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const COSMOS_NEBULA_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec3 vWorldDir;
  uniform float uTime;
  uniform float uBreak;
  uniform float uProgress;

  void main() {
    vec3 dir = normalize(vWorldDir);
    float t = uTime * 0.014;

    // Sample on 2D orthogonal projections of unit vector to avoid polar UV seams
    vec2 p1 = dir.xy * 1.95 + vec2(dir.z * 0.72, -dir.z * 0.58) + vec2(t, -t * 0.6);
    vec2 p2 = dir.yz * 2.45 + vec2(-dir.x * 0.85, dir.x * 0.64) + vec2(-t * 0.7, t * 0.45);

    float n1 = fbm2D(p1);
    float n2 = fbm2D(p2 + vec2(n1 * 0.65, -n1 * 0.42));
    float nebula = smoothstep(0.32, 0.86, n1 * 0.58 + n2 * 0.42);

    // Subtle tilted galactic dust band
    vec3 planeNormal = normalize(vec3(0.24, 0.86, 0.44));
    float band = exp(-abs(dot(dir, planeNormal)) * 4.5);
    float bandDetail = fbm2D(dir.xz * 3.6 + vec2(t * 0.4, 0.0));
    float dustLane = band * smoothstep(0.28, 0.80, bandDetail);

    vec3 deepSpace = srgbToLinear(vec3(0.016, 0.020, 0.048));
    vec3 indigo = srgbToLinear(vec3(0.075, 0.088, 0.25));
    vec3 violet = srgbToLinear(vec3(0.18, 0.082, 0.30));
    vec3 teal = srgbToLinear(vec3(0.035, 0.16, 0.22));

    vec3 breakTeal = srgbToLinear(vec3(0.03, 0.20, 0.24));
    vec3 breakEmerald = srgbToLinear(vec3(0.045, 0.26, 0.21));

    vec3 focusNebula = mix(indigo, violet, smoothstep(0.3, 0.8, n2));
    focusNebula = mix(focusNebula, teal, smoothstep(0.45, 0.9, n1) * (0.42 + 0.38 * uProgress));

    vec3 breakNebula = mix(indigo * 0.7, breakTeal, smoothstep(0.25, 0.8, n2));
    breakNebula = mix(breakNebula, breakEmerald, smoothstep(0.45, 0.9, n1));

    vec3 nebulaCol = mix(focusNebula, breakNebula, uBreak);
    vec3 col = deepSpace + nebulaCol * nebula * 0.88;
    col += mix(srgbToLinear(vec3(0.10, 0.08, 0.22)), srgbToLinear(vec3(0.04, 0.19, 0.21)), uBreak) * dustLane * 0.55;

    gl_FragColor = vec4(col, 1.0);
  }
`

const COSMOS_STAR_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aTemp;
  attribute float aPhase;
  attribute float aSpeed;

  uniform float uTime;
  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vTemp;
  varying float vBright;

  void main() {
    vTemp = aTemp;
    float twinkle = 0.60 + 0.40 * sin(uTime * aSpeed + aPhase);
    float microPulse = 0.86 + 0.14 * sin(uTime * (aSpeed * 2.3) + aPhase * 1.7);
    vAlpha = twinkle * microPulse;
    vBright = step(3.2, aSize);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio * (115.0 / max(-mvPosition.z, 1.0)) * (0.85 + 0.22 * twinkle);
    gl_Position = projectionMatrix * mvPosition;
  }
`

const COSMOS_STAR_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying float vAlpha;
  varying float vTemp;
  varying float vBright;
  uniform float uBreak;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;

    float core = exp(-d * d * 44.0);
    float halo = exp(-d * 9.0) * 0.35;

    float spikeX = exp(-abs(uv.y) * 36.0) * exp(-abs(uv.x) * 6.5);
    float spikeY = exp(-abs(uv.x) * 36.0) * exp(-abs(uv.y) * 6.5);
    float spikes = (spikeX + spikeY) * 0.32 * vBright;

    vec3 warmStar = srgbToLinear(vec3(1.0, 0.86, 0.66));
    vec3 pureWhite = srgbToLinear(vec3(0.95, 0.97, 1.0));
    vec3 coolBlue = srgbToLinear(vec3(0.68, 0.83, 1.0));
    vec3 breakTint = srgbToLinear(vec3(0.70, 0.98, 0.92));

    vec3 starColor = vTemp < 0.5
      ? mix(warmStar, pureWhite, vTemp * 2.0)
      : mix(pureWhite, coolBlue, (vTemp - 0.5) * 2.0);
    starColor = mix(starColor, mix(starColor, breakTint, 0.42), uBreak);

    float intensity = (core + halo + spikes) * vAlpha * 0.92;
    gl_FragColor = vec4(starColor * intensity, clamp(intensity, 0.0, 1.0));
  }
`

const HORIZON_CORE_VERT = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const HORIZON_CORE_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  uniform float uTime;
  uniform float uBreak;
  uniform float uAudioEnergy;

  void main() {
    float ndotv = max(dot(normalize(vNormalWorld), normalize(vViewDir)), 0.0);
    float fresnel = pow(max(1.0 - ndotv, 1e-4), 6.2);
    float photonRing = smoothstep(0.14, 0.01, ndotv) * (0.85 + 0.15 * sin(uTime * 1.4));

    vec3 focusRim = mix(srgbToLinear(vec3(0.45, 0.36, 0.95)), srgbToLinear(vec3(1.0, 0.76, 0.34)), fresnel);
    vec3 breakRim = mix(srgbToLinear(vec3(0.12, 0.65, 0.68)), srgbToLinear(vec3(0.45, 0.98, 0.82)), fresnel);
    vec3 rimCol = mix(focusRim, breakRim, uBreak);

    float energyBoost = 1.0 + uAudioEnergy * 0.38;
    // Pitch-black gravitational singularity core
    vec3 col = rimCol * (fresnel * 1.45 + photonRing * 1.15) * energyBoost;

    gl_FragColor = vec4(col, 1.0);
  }
`

const PHOTON_HALO_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying vec3 vNormalWorld;
  varying vec3 vViewDir;
  uniform float uTime;
  uniform float uBreak;
  uniform float uAudioEnergy;

  void main() {
    float ndotv = abs(dot(normalize(vNormalWorld), normalize(vViewDir)));
    float rim = pow(max(1.0 - ndotv, 1e-4), 3.8) * smoothstep(0.0, 0.28, ndotv);
    float shimmer = 0.88 + 0.12 * sin(uTime * 1.8);

    vec3 focusGlow = srgbToLinear(vec3(1.0, 0.70, 0.30));
    vec3 breakGlow = srgbToLinear(vec3(0.28, 0.94, 0.78));
    vec3 col = mix(focusGlow, breakGlow, uBreak) * rim * shimmer * (0.95 + uAudioEnergy * 0.42);

    gl_FragColor = vec4(col, clamp(rim * 0.82, 0.0, 1.0));
  }
`

const ACCRETION_DISK_VERT = /* glsl */ `
  varying vec3 vLocalPos;
  void main() {
    vLocalPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const ACCRETION_DISK_FRAG = /* glsl */ `
  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}
  varying vec3 vLocalPos;
  uniform float uTime;
  uniform float uProgress;
  uniform float uBreak;
  uniform float uAudioEnergy;

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  void main() {
    vec2 p = vLocalPos.xy;
    float r = length(p);
    float rNorm = clamp((r - 0.98) / (3.05 - 0.98), 0.0, 1.0);

    // Differential relativistic swirl without polar UV seams
    float speed = 0.38 + 1.25 / max(r, 0.65);
    float swirlAngle = uTime * speed - r * 1.55;
    vec2 swirled = rot2(swirlAngle) * p;
    vec2 counterSwirl = rot2(-uTime * 0.22 + r * 0.95) * p;

    float f1 = fbm2D(swirled * 1.65);
    float f2 = fbm2D(counterSwirl * 3.05 + vec2(f1 * 0.85, -f1 * 0.55));
    float rings = 0.55 + 0.45 * sin(r * 14.0 - f1 * 3.8 + uTime * 0.8);
    float plasma = smoothstep(0.22, 0.86, f1 * 0.55 + f2 * 0.45) * (0.65 + 0.35 * rings);

    float innerEdge = smoothstep(0.0, 0.09, rNorm);
    float outerFade = 1.0 - smoothstep(0.52, 1.0, rNorm);
    float hotCoreBand = exp(-rNorm * 6.2);

    vec3 whiteGold = srgbToLinear(vec3(1.0, 0.92, 0.72));
    vec3 moltenAmber = srgbToLinear(vec3(0.98, 0.56, 0.14));
    vec3 deepIndigo = srgbToLinear(vec3(0.28, 0.22, 0.78));

    vec3 brightEmerald = srgbToLinear(vec3(0.58, 1.0, 0.85));
    vec3 bioTeal = srgbToLinear(vec3(0.08, 0.76, 0.68));
    vec3 abyssTeal = srgbToLinear(vec3(0.06, 0.26, 0.45));

    vec3 focusCol = mix(moltenAmber, deepIndigo, smoothstep(0.16, 0.80, rNorm));
    focusCol = mix(focusCol, whiteGold, hotCoreBand * 0.88 + smoothstep(0.74, 0.98, plasma) * (1.0 - rNorm) * 0.38);

    vec3 breakCol = mix(bioTeal, abyssTeal, smoothstep(0.16, 0.82, rNorm));
    breakCol = mix(breakCol, brightEmerald, hotCoreBand * 0.85 + smoothstep(0.72, 0.98, plasma) * (1.0 - rNorm) * 0.35);

    vec3 col = mix(focusCol, breakCol, uBreak);

    float doppler = 0.88 + 0.24 * clamp(-p.x / max(r, 0.001), -1.0, 1.0);
    float alpha = innerEdge * outerFade * (0.22 + 0.68 * plasma + hotCoreBand * 0.38);
    float boost = (0.95 + uProgress * 0.20 + uAudioEnergy * 0.36) * doppler;

    gl_FragColor = vec4(col * boost, clamp(alpha * 0.88, 0.0, 1.0));
  }
`

const PROGRESS_ARC_VERT = /* glsl */ `
  varying vec2 vLocalXY;
  void main() {
    vLocalXY = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const PROGRESS_ARC_FRAG = /* glsl */ `
  ${GLSL_LINEAR_HELPER}
  varying vec2 vLocalXY;
  uniform float uProgress;
  uniform float uTime;
  uniform float uBreak;
  uniform float uIsActive;

  void main() {
    float r = length(vLocalXY);
    float radial = 1.0 - smoothstep(0.028, 0.082, abs(r - 3.59));

    // Clockwise normalized angle starting from 12 o'clock (top)
    float angle = mod(atan(vLocalXY.x, vLocalXY.y), 6.2831853);
    float t = angle / 6.2831853;

    float prog = clamp(uProgress, 0.0, 1.0);
    float activeArc = prog > 0.002 ? smoothstep(prog + 0.005, prog - 0.005, t) : 0.0;

    float distBehind = mod(prog - t + 1.0, 1.0);
    float cometTail = prog > 0.002 ? exp(-distBehind * 24.0) * activeArc : 0.0;

    float headAngle = prog * 6.2831853;
    vec2 headPos = vec2(sin(headAngle), cos(headAngle)) * 3.59;
    float headDist = length(vLocalXY - headPos);
    float cometHead = exp(-headDist * 14.0) * (0.78 + 0.22 * sin(uTime * 3.5));

    vec3 trackCol = srgbToLinear(vec3(0.32, 0.38, 0.56)) * 0.22;
    vec3 focusTail = mix(srgbToLinear(vec3(0.42, 0.38, 0.96)), srgbToLinear(vec3(1.0, 0.74, 0.32)), smoothstep(0.0, max(prog, 0.05), t));
    vec3 breakTail = mix(srgbToLinear(vec3(0.12, 0.52, 0.62)), srgbToLinear(vec3(0.34, 0.96, 0.78)), smoothstep(0.0, max(prog, 0.05), t));
    vec3 arcCol = mix(focusTail, breakTail, uBreak);

    vec3 headCol = mix(srgbToLinear(vec3(1.0, 0.94, 0.76)), srgbToLinear(vec3(0.76, 1.0, 0.92)), uBreak);

    float activeBoost = mix(0.82, 1.08, uIsActive);
    vec3 col = trackCol * radial;
    col += arcCol * radial * activeArc * 0.85 * activeBoost;
    col += headCol * radial * cometTail * 1.05;
    col += headCol * cometHead * 1.45;

    float alpha = max(radial * (0.26 + activeArc * 0.74), cometHead * 0.92);
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`

function seededRandom(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export class CosmosScene implements FocusScene {
  public readonly id = 'cosmos' as const
  public readonly scene = new THREE.Scene()

  public readonly cameraDefaults: SceneCameraDefaults = {
    position: [0, 1.75, 13.0],
    target: [0, -0.68, 0],
    fov: 45,
    near: 0.1,
    far: 240,
    parallaxStrength: 0.25,
    enableOrbit: true,
    minDistance: 7.5,
    maxDistance: 19.0,
    minPolarAngle: 0.42,
    maxPolarAngle: Math.PI * 0.68,
  }

  public readonly postConfig: ScenePostConfig = {
    bloomStrength: 0.42,
    bloomRadius: 0.46,
    bloomThreshold: 0.86,
    vignetteIntensity: 0.40,
    exposure: 0.95,
  }

  private nebulaMaterial: THREE.ShaderMaterial | null = null
  private starMaterial: THREE.ShaderMaterial | null = null
  private coreMaterial: THREE.ShaderMaterial | null = null
  private haloMaterial: THREE.ShaderMaterial | null = null
  private accretionMaterial: THREE.ShaderMaterial | null = null
  private progressMaterial: THREE.ShaderMaterial | null = null

  private astrolabeGroup = new THREE.Group()
  private gimbalOuter: THREE.Mesh | null = null
  private gimbalMid: THREE.Mesh | null = null
  private gimbalInner: THREE.Mesh | null = null
  private accretionMesh: THREE.Mesh | null = null

  private tickMesh: THREE.InstancedMesh | null = null
  private tickCount = 60

  private shardMesh: THREE.InstancedMesh | null = null
  private shardMaterial: THREE.MeshStandardMaterial | null = null
  private shardOrbits: ShardOrbitData[] = []

  private corePointLight: THREE.PointLight | null = null
  private keyDirLight: THREE.DirectionalLight | null = null

  private smoothBreak = 0
  private smoothActive = 0
  private initializedState = false

  private readonly dummyColor = new THREE.Color()
  private readonly tickMajorIdleColor = new THREE.Color('#8894b2')
  private readonly tickMinorIdleColor = new THREE.Color('#414b66')
  private lastTickProgress = -1
  private lastTickBreak = -1
  private readonly focusLightColor = new THREE.Color('#f59e0b')
  private readonly breakLightColor = new THREE.Color('#2dd4bf')
  private readonly focusCrystalColorA = new THREE.Color('#6366f1')
  private readonly focusCrystalColorB = new THREE.Color('#f59e0b')
  private readonly breakCrystalColorA = new THREE.Color('#14b8a6')
  private readonly breakCrystalColorB = new THREE.Color('#5eead4')
  private readonly shardBaseFocusColor = new THREE.Color('#b4c0e8')

  public init(ctx: SceneInitContext): void {
    this.scene.background = new THREE.Color('#020308')
    this.scene.environmentIntensity = 0.16

    this.buildNebulaSky()
    this.buildStarField(ctx)
    this.buildLights()
    this.buildSingularityCore()
    this.buildAstrolabe()
    this.buildCrystalShards(ctx.quality)
  }

  private buildNebulaSky(): void {
    const geo = new THREE.SphereGeometry(98, 48, 32)
    this.nebulaMaterial = new THREE.ShaderMaterial({
      vertexShader: COSMOS_NEBULA_VERT,
      fragmentShader: COSMOS_NEBULA_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBreak: { value: 0 },
        uProgress: { value: 0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
    })
    const sky = new THREE.Mesh(geo, this.nebulaMaterial)
    sky.frustumCulled = false
    this.scene.add(sky)
  }

  private buildStarField(ctx: SceneInitContext): void {
    const count = ctx.quality === 'high' ? 3600 : 3200
    const rng = seededRandom(42019)

    const positions = new Float32Array(count * 3)
    const sizes = new Float32Array(count)
    const temps = new Float32Array(count)
    const phases = new Float32Array(count)
    const speeds = new Float32Array(count)

    for (let i = 0; i < count; i++) {
      const u = rng()
      const v = rng()
      const theta = 2 * Math.PI * u
      const phi = Math.acos(2 * v - 1)
      const r = 38 + rng() * 52

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta)
      positions[i * 3 + 1] = r * Math.cos(phi)
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta)

      const brightRoll = rng()
      sizes[i] = brightRoll > 0.96 ? 3.2 + rng() * 1.3 : 0.9 + rng() * 2.0
      temps[i] = rng()
      phases[i] = rng() * Math.PI * 2
      speeds[i] = 0.65 + rng() * 1.65
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
    geo.setAttribute('aTemp', new THREE.BufferAttribute(temps, 1))
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))

    this.starMaterial = new THREE.ShaderMaterial({
      vertexShader: COSMOS_STAR_VERT,
      fragmentShader: COSMOS_STAR_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(ctx.renderer.getPixelRatio(), 2) },
        uBreak: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })

    const stars = new THREE.Points(geo, this.starMaterial)
    stars.frustumCulled = false
    this.scene.add(stars)
  }

  private buildLights(): void {
    const ambient = new THREE.AmbientLight('#272e4f', 0.25)
    this.scene.add(ambient)

    const hemi = new THREE.HemisphereLight('#4e5ba8', '#060812', 0.28)
    this.scene.add(hemi)

    this.corePointLight = new THREE.PointLight('#f59e0b', 1.85, 14, 1.8)
    this.corePointLight.position.set(0, 0, 0)
    this.scene.add(this.corePointLight)

    this.keyDirLight = new THREE.DirectionalLight('#818cf8', 0.55)
    this.keyDirLight.position.set(6, 8, 7)
    this.scene.add(this.keyDirLight)

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.35)
    rimLight.position.set(-7, -4, -6)
    this.scene.add(rimLight)
  }

  private buildSingularityCore(): void {
    const coreGeo = new THREE.SphereGeometry(0.80, 64, 48)
    this.coreMaterial = new THREE.ShaderMaterial({
      vertexShader: HORIZON_CORE_VERT,
      fragmentShader: HORIZON_CORE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
    })
    const coreMesh = new THREE.Mesh(coreGeo, this.coreMaterial)
    this.scene.add(coreMesh)

    const haloGeo = new THREE.SphereGeometry(1.04, 48, 32)
    this.haloMaterial = new THREE.ShaderMaterial({
      vertexShader: HORIZON_CORE_VERT,
      fragmentShader: PHOTON_HALO_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
    })
    const haloMesh = new THREE.Mesh(haloGeo, this.haloMaterial)
    this.scene.add(haloMesh)

    const diskGeo = new THREE.RingGeometry(0.96, 3.05, 160, 10)
    this.accretionMaterial = new THREE.ShaderMaterial({
      vertexShader: ACCRETION_DISK_VERT,
      fragmentShader: ACCRETION_DISK_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uProgress: { value: 0 },
        uBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })

    this.accretionMesh = new THREE.Mesh(diskGeo, this.accretionMaterial)
    this.accretionMesh.rotation.set(Math.PI * 0.41, 0.14, -0.18)
    this.scene.add(this.accretionMesh)

    // Subtle vertical gravitational lensing photon-ring warp
    const lensingMat = new THREE.ShaderMaterial({
      vertexShader: HORIZON_CORE_VERT,
      fragmentShader: PHOTON_HALO_FRAG,
      uniforms: this.haloMaterial.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const lensingHalo = new THREE.Mesh(new THREE.TorusGeometry(1.00, 0.036, 16, 128), lensingMat)
    lensingHalo.rotation.set(0.18, 0.25, 0.1)
    this.scene.add(lensingHalo)
  }

  private buildAstrolabe(): void {
    this.astrolabeGroup.rotation.set(0.24, -0.14, 0.05)
    this.scene.add(this.astrolabeGroup)

    const outerMat = new THREE.MeshStandardMaterial({
      color: '#7c869e',
      metalness: 0.82,
      roughness: 0.28,
    })
    const midMat = new THREE.MeshStandardMaterial({
      color: '#b09166',
      metalness: 0.80,
      roughness: 0.30,
    })
    const innerMat = new THREE.MeshStandardMaterial({
      color: '#7cb3f5',
      metalness: 0.35,
      roughness: 0.22,
      emissive: '#3b6ca8',
      emissiveIntensity: 0.24,
      transparent: true,
      opacity: 0.72,
    })

    this.gimbalOuter = new THREE.Mesh(new THREE.TorusGeometry(3.32, 0.026, 20, 144), outerMat)
    this.gimbalOuter.rotation.set(Math.PI * 0.48, 0.18, 0)
    this.astrolabeGroup.add(this.gimbalOuter)

    this.gimbalMid = new THREE.Mesh(new THREE.TorusGeometry(3.04, 0.022, 20, 144), midMat)
    this.gimbalMid.rotation.set(-0.38, Math.PI * 0.35, 0.42)
    this.astrolabeGroup.add(this.gimbalMid)

    this.gimbalInner = new THREE.Mesh(new THREE.TorusGeometry(2.74, 0.018, 18, 128), innerMat)
    this.gimbalInner.rotation.set(0.62, -0.42, 0.15)
    this.astrolabeGroup.add(this.gimbalInner)

    // Hero 3D Progress Ring faced cleanly toward the viewer
    const progressRingGeo = new THREE.RingGeometry(3.49, 3.69, 192, 1)
    this.progressMaterial = new THREE.ShaderMaterial({
      vertexShader: PROGRESS_ARC_VERT,
      fragmentShader: PROGRESS_ARC_FRAG,
      uniforms: {
        uProgress: { value: 0 },
        uTime: { value: 0 },
        uBreak: { value: 0 },
        uIsActive: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    const progressMesh = new THREE.Mesh(progressRingGeo, this.progressMaterial)
    progressMesh.rotation.set(-0.14, 0.08, 0)
    this.scene.add(progressMesh)

    // 60 Instanced metallic minute ticks aligned to the Hero Progress Ring plane
    const tickGeo = new THREE.BoxGeometry(0.022, 0.11, 0.030)
    const tickMat = new THREE.MeshStandardMaterial({
      color: '#a8b4cf',
      metalness: 0.78,
      roughness: 0.28,
      emissive: '#1e2645',
      emissiveIntensity: 0.25,
    })
    this.tickMesh = new THREE.InstancedMesh(tickGeo, tickMat, this.tickCount)
    this.tickMesh.rotation.copy(progressMesh.rotation)

    const dummy = new THREE.Object3D()
    for (let i = 0; i < this.tickCount; i++) {
      const angle = (i / this.tickCount) * Math.PI * 2
      const isMajor = i % 5 === 0
      const radius = 3.78
      dummy.position.set(Math.sin(angle) * radius, Math.cos(angle) * radius, 0)
      dummy.rotation.set(0, 0, -angle)
      dummy.scale.set(isMajor ? 1.35 : 0.85, isMajor ? 1.5 : 0.9, 1)
      dummy.updateMatrix()
      this.tickMesh.setMatrixAt(i, dummy.matrix)
      this.tickMesh.setColorAt(i, this.dummyColor.set(isMajor ? '#cbd5e1' : '#586480'))
    }
    this.tickMesh.instanceMatrix.needsUpdate = true
    if (this.tickMesh.instanceColor) {
      this.tickMesh.instanceColor.needsUpdate = true
    }
    this.scene.add(this.tickMesh)
  }

  private buildCrystalShards(quality: 'high' | 'balanced'): void {
    const count = quality === 'high' ? 2800 : 2480
    const rng = seededRandom(88421)

    const shardGeo = new THREE.OctahedronGeometry(0.036, 0)
    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: this.shardBaseFocusColor,
      metalness: 0.70,
      roughness: 0.34,
      emissive: '#1e1b4b',
      emissiveIntensity: 0.16,
    })

    this.shardMesh = new THREE.InstancedMesh(shardGeo, this.shardMaterial, count)
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    const ringRadii = [1.85, 2.34, 2.82]
    this.shardOrbits = new Array<ShardOrbitData>(count)

    for (let i = 0; i < count; i++) {
      const ringIdx = i % 3
      const baseRadius = 1.38 + rng() * 2.55
      const baseAngle = rng() * Math.PI * 2
      const angularSpeed = (0.14 + 0.34 / Math.sqrt(baseRadius)) * (rng() > 0.12 ? 1 : -0.6)

      this.shardOrbits[i] = {
        baseRadius,
        baseAngle,
        angularSpeed,
        inclination: (rng() - 0.5) * 0.68,
        azimuthTilt: (rng() - 0.5) * 0.35,
        phase: rng() * Math.PI * 2,
        scale: 0.42 + Math.pow(rng(), 1.8) * 1.05,
        harmonicRing: ringRadii[ringIdx],
        spinSpeed: (rng() - 0.5) * 2.2,
      }

      this.dummyColor.copy(this.focusCrystalColorA).lerp(this.focusCrystalColorB, rng())
      this.shardMesh.setColorAt(i, this.dummyColor)
    }

    if (this.shardMesh.instanceColor) {
      this.shardMesh.instanceColor.needsUpdate = true
    }

    this.updateCrystalShards(0, 0, 0, 0)
    this.scene.add(this.shardMesh)
  }

  private updateCrystalShards(elapsed: number, progress: number, isBreak: number, audioEnergy: number): void {
    if (!this.shardMesh) return
    const count = this.shardOrbits.length
    const matArray = this.shardMesh.instanceMatrix.array as Float32Array

    const harmonicTightness = THREE.MathUtils.smoothstep(progress, 0.05, 0.96) * (1 - isBreak * 0.85)
    const breakExpand = isBreak * 0.28
    const breathe = 1 + isBreak * Math.sin(elapsed * 0.65) * 0.045 + audioEnergy * 0.035
    const timeFactor = elapsed * (1 - isBreak * 0.48)

    for (let i = 0; i < count; i++) {
      const o = this.shardOrbits[i]
      const chaoticR = o.baseRadius + Math.sin(elapsed * 0.5 + o.phase) * 0.12
      const targetR = o.harmonicRing + Math.sin(o.baseAngle * 3 + elapsed * 0.4) * 0.04
      const r = (THREE.MathUtils.lerp(chaoticR, targetR, harmonicTightness) + breakExpand) * breathe

      const angle = o.baseAngle + timeFactor * o.angularSpeed
      const tilt = THREE.MathUtils.lerp(o.inclination, o.inclination * 0.14, harmonicTightness) + isBreak * Math.sin(o.phase + elapsed * 0.35) * 0.20

      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)
      const x = cosA * r
      const zFlat = sinA * r
      const y = Math.sin(angle + o.azimuthTilt) * tilt * r * 0.42 + Math.sin(elapsed * 0.8 + o.phase) * (0.07 * (1 - harmonicTightness) + isBreak * 0.14)
      const z = zFlat * 0.96

      const tiltedY = y * 0.92 - z * 0.22
      const tiltedZ = y * 0.22 + z * 0.92

      const s = o.scale * (0.9 + audioEnergy * 0.2)
      const spin = elapsed * o.spinSpeed + o.phase
      const cs = Math.cos(spin)
      const ss = Math.sin(spin)

      // Orthonormal rotation around tilted axis (1, 1, 0)/sqrt(2) * uniform scale
      const invSqrt2 = 0.70710678
      const ax = invSqrt2
      const ay = invSqrt2
      const oneMinusC = 1 - cs

      const r00 = (cs + ax * ax * oneMinusC) * s
      const r01 = (ax * ay * oneMinusC) * s
      const r02 = (ay * ss) * s

      const r10 = (ay * ax * oneMinusC) * s
      const r11 = (cs + ay * ay * oneMinusC) * s
      const r12 = (-ax * ss) * s

      const r20 = (-ay * ss) * s
      const r21 = (ax * ss) * s
      const r22 = cs * s

      const idx = i * 16
      matArray[idx] = r00
      matArray[idx + 1] = r10
      matArray[idx + 2] = r20
      matArray[idx + 3] = 0

      matArray[idx + 4] = r01
      matArray[idx + 5] = r11
      matArray[idx + 6] = r21
      matArray[idx + 7] = 0

      matArray[idx + 8] = r02
      matArray[idx + 9] = r12
      matArray[idx + 10] = r22
      matArray[idx + 11] = 0

      matArray[idx + 12] = x
      matArray[idx + 13] = tiltedY
      matArray[idx + 14] = tiltedZ
      matArray[idx + 15] = 1
    }

    this.shardMesh.instanceMatrix.needsUpdate = true
  }

  public update(elapsed: number, delta: number, state: EngineStateSnapshot): void {
    const dt = Math.min(delta, 0.1)
    const lerpRate = 1 - Math.exp(-dt * 4.5)
    const targetBreak = state.isBreak ? 1 : 0
    const targetActive = state.isActive ? 1 : 0

    if (!this.initializedState) {
      this.smoothBreak = targetBreak
      this.smoothActive = targetActive
      this.initializedState = true
    } else {
      this.smoothBreak = THREE.MathUtils.lerp(this.smoothBreak, targetBreak, lerpRate)
      this.smoothActive = THREE.MathUtils.lerp(this.smoothActive, targetActive, lerpRate)
    }

    const progress = THREE.MathUtils.clamp(state.progress, 0, 1)
    const audioEnergy = THREE.MathUtils.clamp(state.audioEnergy, 0, 1)

    if (this.nebulaMaterial) {
      this.nebulaMaterial.uniforms.uTime.value = elapsed
      this.nebulaMaterial.uniforms.uBreak.value = this.smoothBreak
      this.nebulaMaterial.uniforms.uProgress.value = progress
    }
    if (this.starMaterial) {
      this.starMaterial.uniforms.uTime.value = elapsed
      this.starMaterial.uniforms.uBreak.value = this.smoothBreak
    }
    if (this.coreMaterial) {
      this.coreMaterial.uniforms.uTime.value = elapsed
      this.coreMaterial.uniforms.uBreak.value = this.smoothBreak
      this.coreMaterial.uniforms.uAudioEnergy.value = audioEnergy
    }
    if (this.haloMaterial) {
      this.haloMaterial.uniforms.uTime.value = elapsed
      this.haloMaterial.uniforms.uBreak.value = this.smoothBreak
      this.haloMaterial.uniforms.uAudioEnergy.value = audioEnergy
    }
    if (this.accretionMaterial) {
      this.accretionMaterial.uniforms.uTime.value = elapsed
      this.accretionMaterial.uniforms.uProgress.value = progress
      this.accretionMaterial.uniforms.uBreak.value = this.smoothBreak
      this.accretionMaterial.uniforms.uAudioEnergy.value = audioEnergy
    }
    if (this.progressMaterial) {
      this.progressMaterial.uniforms.uProgress.value = progress
      this.progressMaterial.uniforms.uTime.value = elapsed
      this.progressMaterial.uniforms.uBreak.value = this.smoothBreak
      this.progressMaterial.uniforms.uIsActive.value = this.smoothActive
    }

    const motionMul = (0.35 + 0.65 * this.smoothActive) * (1 - this.smoothBreak * 0.45)
    if (this.gimbalOuter) {
      this.gimbalOuter.rotation.z += dt * 0.09 * motionMul
      this.gimbalOuter.rotation.x += dt * 0.03 * motionMul
    }
    if (this.gimbalMid) {
      this.gimbalMid.rotation.y += dt * 0.14 * motionMul
      this.gimbalMid.rotation.z -= dt * 0.05 * motionMul
    }
    if (this.gimbalInner) {
      this.gimbalInner.rotation.x -= dt * 0.19 * motionMul
      this.gimbalInner.rotation.y -= dt * 0.07 * motionMul
    }

    this.astrolabeGroup.rotation.y = -0.14 + Math.sin(elapsed * 0.16) * 0.05

    if (
      this.tickMesh &&
      this.tickMesh.instanceColor &&
      (Math.abs(progress - this.lastTickProgress) > 0.0005 ||
        Math.abs(this.smoothBreak - this.lastTickBreak) > 0.002)
    ) {
      this.lastTickProgress = progress
      this.lastTickBreak = this.smoothBreak
      for (let i = 0; i < this.tickCount; i++) {
        const tickProg = i / this.tickCount
        const passed = tickProg <= progress + 0.004
        const isMajor = i % 5 === 0
        if (passed) {
          this.dummyColor.lerpColors(this.focusLightColor, this.breakCrystalColorB, this.smoothBreak)
        } else {
          this.dummyColor.copy(isMajor ? this.tickMajorIdleColor : this.tickMinorIdleColor)
        }
        this.tickMesh.setColorAt(i, this.dummyColor)
      }
      this.tickMesh.instanceColor.needsUpdate = true
    }

    this.updateCrystalShards(elapsed, progress, this.smoothBreak, audioEnergy)

    if (this.shardMaterial) {
      this.shardMaterial.color.lerpColors(this.shardBaseFocusColor, this.breakCrystalColorB, this.smoothBreak * 0.72)
      this.shardMaterial.emissive.lerpColors(this.focusCrystalColorA, this.breakCrystalColorA, this.smoothBreak)
      this.shardMaterial.emissiveIntensity = 0.16 + audioEnergy * 0.22
    }
    if (this.corePointLight) {
      this.corePointLight.color.lerpColors(this.focusLightColor, this.breakLightColor, this.smoothBreak)
      this.corePointLight.intensity = 1.85 + audioEnergy * 0.85
    }
    if (this.keyDirLight) {
      this.keyDirLight.color.lerpColors(this.focusCrystalColorA, this.breakCrystalColorB, this.smoothBreak)
    }
  }

  public resize(): void {
    // Camera aspect handled by FocusEngine
  }

  public dispose(): void {
    disposeObject3D(this.scene)
    this.shardOrbits = []
    this.tickMesh = null
    this.shardMesh = null
    this.gimbalOuter = null
    this.gimbalMid = null
    this.gimbalInner = null
    this.accretionMesh = null
    this.corePointLight = null
    this.keyDirLight = null
  }
}
