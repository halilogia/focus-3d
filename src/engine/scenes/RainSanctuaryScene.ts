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
import {
  createCloudPuffTexture,
  createRadialGlowTexture,
} from '../utils/textures'

interface RainStreakSeed {
  x: number
  y: number
  z: number
  speed: number
  scaleY: number
}

interface VaporWisp {
  sprite: THREE.Sprite
  phase: number
  speed: number
  baseX: number
  baseZ: number
  driftX: number
}

interface MistLayer {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  baseX: number
  speed: number
  phase: number
  baseOpacity: number
}

const SKY_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uDawnMix;
  uniform float uIsBreak;
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  void main() {
    float h = clamp(vUv.y, 0.0, 1.0);

    vec3 nightZenith = toLinear(vec3(0.025, 0.038, 0.075));
    vec3 nightMid = toLinear(vec3(0.048, 0.078, 0.145));
    vec3 nightHorizon = toLinear(vec3(0.092, 0.138, 0.215));

    vec3 dawnZenith = toLinear(vec3(0.055, 0.072, 0.132));
    vec3 dawnMid = toLinear(vec3(0.145, 0.150, 0.218));
    vec3 dawnHorizon = toLinear(vec3(0.365, 0.255, 0.235));

    vec3 breakZenith = toLinear(vec3(0.026, 0.052, 0.095));
    vec3 breakMid = toLinear(vec3(0.055, 0.105, 0.168));
    vec3 breakHorizon = toLinear(vec3(0.112, 0.188, 0.245));

    vec3 zenith = mix(nightZenith, dawnZenith, uDawnMix);
    vec3 mid = mix(nightMid, dawnMid, uDawnMix);
    vec3 horizon = mix(nightHorizon, dawnHorizon, uDawnMix);

    zenith = mix(zenith, breakZenith, uIsBreak);
    mid = mix(mid, breakMid, uIsBreak);
    horizon = mix(horizon, breakHorizon, uIsBreak);

    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.42, h));
    col = mix(col, zenith, smoothstep(0.38, 0.95, h));

    // Faint drifting nocturnal clouds
    vec2 cloudUv = vec2(vUv.x * 4.2 + uTime * 0.004, vUv.y * 2.6);
    float cloud = fbm2D(cloudUv);
    float cloudMask = smoothstep(0.46, 0.86, cloud) * smoothstep(0.12, 0.68, h);
    vec3 cloudTint = mix(toLinear(vec3(0.12, 0.17, 0.27)), toLinear(vec3(0.28, 0.22, 0.25)), uDawnMix);
    col = mix(col, cloudTint, cloudMask * 0.35);

    // Subtle stars near upper sky that fade with dawn glow
    vec2 starGrid = vUv * vec2(200.0, 100.0);
    vec2 starCell = floor(starGrid);
    vec2 starFract = fract(starGrid) - 0.5;
    float starRnd = hash21(starCell);
    if (starRnd > 0.986) {
      float dist = length(starFract);
      float twinkle = 0.55 + 0.45 * sin(uTime * 1.8 + starRnd * 62.83);
      float star = smoothstep(0.22, 0.0, dist) * twinkle * smoothstep(0.38, 0.82, h);
      col += toLinear(vec3(0.76, 0.88, 1.0)) * star * (1.0 - uDawnMix * 0.82) * 0.55;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`

const RIDGE_VERTEX_SHADER = /* glsl */ `
  varying float vElevation;
  varying float vDistFade;
  void main() {
    vElevation = position.y;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vDistFade = clamp((-worldPos.z - 35.0) / 55.0, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const RIDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uMistColor;
  uniform float uMistHeight;
  uniform float uAlpha;
  varying float vElevation;
  varying float vDistFade;

  void main() {
    float lowMist = 1.0 - smoothstep(0.4, uMistHeight, vElevation);
    vec3 col = mix(uBaseColor, uMistColor, clamp(lowMist * 0.72 + vDistFade * 0.55, 0.0, 0.92));
    gl_FragColor = vec4(col, uAlpha);
  }
`

const LAKE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const LAKE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uRainIntensity;
  uniform float uDawnMix;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  float rippleRing(vec2 p, float t, float seed) {
    vec2 cell = floor(p);
    vec2 f = fract(p) - 0.5;
    float h = hash21(cell + seed);
    vec2 offset = (vec2(h, fract(h * 17.31)) - 0.5) * 0.55;
    float phase = fract(t * (0.48 + 0.35 * h) + h * 7.13);
    float d = length(f - offset);
    float radius = phase * 0.44;
    float ringDelta = (d - radius) * 26.0;
    float ring = exp(-(ringDelta * ringDelta));
    float fade = (1.0 - phase) * smoothstep(0.0, 0.08, phase);
    return ring * fade * step(0.32, h);
  }

  vec2 rippleGradient(vec2 worldXZ, float t) {
    float r1 = rippleRing(worldXZ * 0.65, t, 1.3);
    float r2 = rippleRing(worldXZ * 1.15 + vec2(3.7, 9.2), t * 1.12, 5.9);
    float eps = 0.04;
    float r1x = rippleRing((worldXZ + vec2(eps, 0.0)) * 0.65, t, 1.3)
              + rippleRing((worldXZ + vec2(eps, 0.0)) * 1.15 + vec2(3.7, 9.2), t * 1.12, 5.9);
    float r1z = rippleRing((worldXZ + vec2(0.0, eps)) * 0.65, t, 1.3)
              + rippleRing((worldXZ + vec2(0.0, eps)) * 1.15 + vec2(3.7, 9.2), t * 1.12, 5.9);
    float center = r1 + r2;
    return vec2(r1x - center, r1z - center) / eps;
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    // Subtle wind capillary waves + expanding concentric rain ripples
    float windWave = fbm2D(xz * vec2(0.28, 0.72) + vec2(uTime * 0.08, -uTime * 0.14)) - 0.5;
    float windWaveX = fbm2D((xz + vec2(0.08, 0.0)) * vec2(0.28, 0.72) + vec2(uTime * 0.08, -uTime * 0.14)) - 0.5;
    float windWaveZ = fbm2D((xz + vec2(0.0, 0.08)) * vec2(0.28, 0.72) + vec2(uTime * 0.08, -uTime * 0.14)) - 0.5;
    vec2 windGrad = vec2(windWaveX - windWave, windWaveZ - windWave) * 3.8;

    vec2 rGrad = rippleGradient(xz, uTime) * (0.28 + 0.52 * uRainIntensity);
    vec3 normal = normalize(vec3(-(windGrad.x + rGrad.x) * 0.15, 1.0, -(windGrad.y + rGrad.y) * 0.15));

    float fresnel = pow(clamp(1.0 - max(dot(viewDir, normal), 0.0), 0.0, 1.0), 3.4);

    vec3 deepWater = mix(toLinear(vec3(0.025, 0.042, 0.072)), toLinear(vec3(0.045, 0.055, 0.085)), uDawnMix);
    vec3 skyReflect = mix(toLinear(vec3(0.085, 0.132, 0.212)), toLinear(vec3(0.265, 0.205, 0.210)), uDawnMix);
    skyReflect = mix(skyReflect, toLinear(vec3(0.105, 0.175, 0.235)), uIsBreak);

    vec3 col = mix(deepWater, skyReflect, clamp(fresnel * 0.76 + 0.08, 0.0, 1.0));

    // Moonlight specular reflection shimmer path
    vec3 moonDir = normalize(vec3(0.18, 0.23, -0.95));
    vec3 refl = reflect(-viewDir, normal);
    float moonSpec = pow(max(dot(refl, moonDir), 0.0), 92.0);
    float moonGlow = pow(max(dot(refl, moonDir), 0.0), 14.0);
    vec3 moonTint = mix(toLinear(vec3(0.72, 0.85, 1.0)), toLinear(vec3(0.90, 0.80, 0.74)), uDawnMix * 0.55);
    col += moonTint * (moonSpec * 0.85 + moonGlow * 0.14) * (0.88 + 0.12 * uAudioEnergy);

    // Concentric raindrop ring highlights catching cool skylight
    float ringVis = length(rGrad) * 0.042 * (0.35 + 0.65 * uRainIntensity);
    col += toLinear(vec3(0.28, 0.42, 0.58)) * clamp(ringVis, 0.0, 0.28);

    // Warm distant cabin light vertical reflection streaks along far shore
    float cabinXs[3];
    cabinXs[0] = -8.4;
    cabinXs[1] = -3.1;
    cabinXs[2] = 6.8;
    for (int i = 0; i < 3; i++) {
      float dx = abs(xz.x - cabinXs[i] - normal.x * 1.8);
      float streak = exp(-dx * dx * 3.0) * smoothstep(-4.0, -34.0, xz.y);
      float shimmer = 0.65 + 0.35 * sin(xz.y * 2.2 + uTime * 2.4 + float(i) * 3.1);
      col += toLinear(vec3(1.0, 0.62, 0.28)) * streak * shimmer * 0.34;
    }

    // Smooth horizon mist blend
    float farMist = smoothstep(-24.0, -45.0, xz.y);
    vec3 mistCol = mix(toLinear(vec3(0.068, 0.102, 0.158)), toLinear(vec3(0.220, 0.175, 0.185)), uDawnMix);
    mistCol = mix(mistCol, toLinear(vec3(0.088, 0.145, 0.195)), uIsBreak);
    col = mix(col, mistCol, farMist * 0.85);

    gl_FragColor = vec4(col, 1.0);
  }
`

const RAIN_GLASS_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const RAIN_GLASS_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uRainIntensity;
  uniform float uDawnMix;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  uniform vec2 uAspect;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_NOISE_CHUNK}

  vec3 toLinear(vec3 srgb) {
    return pow(max(srgb, 0.0), vec3(2.2));
  }

  // Returns vec3(dropMask, trailMask, heightField) for sliding rain streaks
  vec3 dropLayer(vec2 uv, float t, float scaleX, float scaleY, float seed) {
    vec2 aspectUv = uv * vec2(scaleX, scaleY);
    vec2 grid = aspectUv;
    grid.y += t * 0.42;

    vec2 id = floor(grid);
    float colRand = hash21(vec2(id.x, seed));
    grid.y += colRand * 12.0;

    id = floor(grid);
    vec2 f = fract(grid) - vec2(0.5, 0.5);

    float rnd = hash21(id + seed * 17.0);
    float activeDrop = smoothstep(0.18, 0.92, uRainIntensity) * step(0.30, rnd);

    float wobble = sin(uv.y * 22.0 + rnd * 40.0) * 0.16 * (0.5 + 0.5 * sin(uv.y * 7.0));
    float dropX = (rnd - 0.5) * 0.58 + wobble;

    float cycle = fract(t * (0.16 + 0.14 * rnd) + rnd * 6.28);
    float dropY = 0.42 - cycle * 0.84;

    vec2 toDrop = vec2((f.x - dropX) * 1.15, (f.y - dropY) * 1.45);
    float d = length(toDrop);
    float radius = 0.15 + 0.08 * fract(rnd * 13.7);
    float drop = smoothstep(radius, radius * 0.15, d) * activeDrop;
    float dome = sqrt(max(0.0, 1.0 - clamp(d / max(radius, 0.001), 0.0, 1.0))) * activeDrop;

    float trailWidth = radius * 0.62;
    float inTrailY = smoothstep(dropY, dropY + 0.05, f.y) * smoothstep(0.50, 0.34, f.y);
    float trailDist = abs(f.x - dropX - sin((f.y - dropY) * 10.0) * 0.02);
    float trail = smoothstep(trailWidth, trailWidth * 0.1, trailDist) * inTrailY * activeDrop;

    float beadPhase = fract(f.y * 6.0 + rnd * 9.0) - 0.5;
    float bead = smoothstep(0.18, 0.02, length(vec2(f.x - dropX, beadPhase * 0.45))) * inTrailY * activeDrop * 0.45;

    return vec3(clamp(drop + bead * 0.5, 0.0, 1.0), trail, dome + bead * 0.3);
  }

  float staticDrops(vec2 uv, float t, float density) {
    vec2 p = uv * vec2(52.0, 26.0);
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float h = hash21(id);
    float h2 = hash21(id + 31.7);
    vec2 pos = (vec2(h, h2) - 0.5) * 0.68;
    float d = length(f - pos);
    float radius = (0.09 + 0.10 * fract(h * 19.3)) * density;
    float pulse = 0.72 + 0.28 * sin(t * 0.8 + h * 40.0);
    return smoothstep(radius, radius * 0.15, d) * step(0.38, h) * pulse;
  }

  vec3 sampleGlassField(vec2 uv, float t) {
    vec3 l1 = dropLayer(uv, t, 14.0, 5.2, 1.0);
    vec3 l2 = dropLayer(uv + vec2(0.37, 0.19), t * 0.82, 22.0, 7.6, 3.7);
    float st = staticDrops(uv, t, 0.65 + 0.35 * uRainIntensity);
    float dropMask = clamp(l1.x + l2.x * 0.85 + st * 0.55, 0.0, 1.0);
    float trailMask = clamp(l1.y + l2.y * 0.75, 0.0, 1.0);
    float height = l1.z * 0.9 + l2.z * 0.6 + st * 0.35;
    return vec3(dropMask, trailMask, height);
  }

  void main() {
    vec2 uv = vUv;
    float t = uTime;

    vec3 field = sampleGlassField(uv, t);
    vec2 eps = vec2(0.0022, 0.0044);
    float hx = sampleGlassField(uv + vec2(eps.x, 0.0), t).z;
    float hy = sampleGlassField(uv + vec2(0.0, eps.y), t).z;
    vec2 grad = vec2(hx - field.z, hy - field.z) * 14.0;

    vec3 normal = normalize(vec3(-grad.x, -grad.y, 1.0));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    float edgeMist = smoothstep(0.32, 0.02, min(uv.x, 1.0 - uv.x)) * 0.50
                   + smoothstep(0.34, 0.0, uv.y) * 0.58;
    float mistNoise = fbm2D(uv * vec2(7.5, 4.5) + vec2(t * 0.004, 0.0));
    float condensation = clamp((edgeMist * 0.58 + 0.12) * smoothstep(0.34, 0.86, mistNoise), 0.0, 0.45);
    condensation *= (1.0 - clamp(field.x * 1.2 + field.y * 0.95, 0.0, 0.92));

    // Warm interior ceramic lamp light catching droplets & condensation
    vec3 lampPos = vec3(-1.38, 0.82, 0.14);
    vec3 toLamp = lampPos - vWorldPos;
    float lampDist = length(toLamp);
    vec3 lampDir = normalize(toLamp);
    float lampAtten = 1.0 / (1.0 + lampDist * lampDist * 0.48);
    vec3 lampHalf = normalize(lampDir + viewDir);
    float lampSpec = pow(max(dot(normal, lampHalf), 0.0), 42.0) * lampAtten;
    float lampRim = smoothstep(0.08, 0.75, field.x) * lampAtten * 0.52;

    // Cool moonlight from upper-right sky catching droplets
    vec3 moonDir = normalize(vec3(0.36, 0.44, -0.82));
    vec3 moonHalf = normalize(moonDir + viewDir);
    float moonSpec = pow(max(dot(normal, moonHalf), 0.0), 56.0);

    vec3 refractedTint = mix(
      toLinear(vec3(0.07, 0.12, 0.21)),
      toLinear(vec3(0.28, 0.21, 0.22)),
      uDawnMix * smoothstep(0.25, 0.65, uv.y + grad.y * 0.2)
    );
    refractedTint = mix(refractedTint, toLinear(vec3(0.09, 0.17, 0.24)), uIsBreak);

    vec3 lampWarm = toLinear(vec3(1.0, 0.62, 0.26));
    vec3 moonCool = mix(toLinear(vec3(0.68, 0.84, 1.0)), toLinear(vec3(0.92, 0.82, 0.76)), uDawnMix * 0.4);

    vec3 col = vec3(0.0);
    vec3 mistCol = mix(toLinear(vec3(0.08, 0.12, 0.19)), lampWarm * 0.42, clamp(lampAtten * 1.1, 0.0, 0.75));
    col += mistCol * condensation;

    float dropBody = field.x * 0.24 + field.y * 0.06;
    col += refractedTint * dropBody;
    col += lampWarm * (lampSpec * (1.15 + 0.3 * uAudioEnergy) + lampRim * 0.38) * (0.25 + 0.75 * field.x);
    col += moonCool * moonSpec * (0.45 + 0.95 * field.x) * (0.85 + 0.15 * uAudioEnergy);

    float glassFresnel = pow(clamp(1.0 - max(dot(viewDir, vec3(0.0, 0.0, 1.0)), 0.0), 0.0, 1.0), 3.0);
    col += lampWarm * glassFresnel * lampAtten * 0.15;

    float alpha = clamp(
      condensation * 0.42 +
      field.x * 0.36 +
      field.y * 0.09 +
      lampSpec * 0.52 +
      moonSpec * 0.40 +
      glassFresnel * 0.06,
      0.0,
      0.82
    );

    float edgeSoft = smoothstep(0.0, 0.015, uv.x * uAspect.x) * smoothstep(0.0, 0.015, (1.0 - uv.x) * uAspect.x);
    gl_FragColor = vec4(col, alpha * edgeSoft);
  }
`

function createOakGrainTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#1b130e'
    ctx.fillRect(0, 0, 512, 512)
    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.065) * 6 + Math.cos(y * 0.018) * 9
      const alpha = 0.05 + 0.06 * Math.abs(Math.sin(y * 0.14))
      ctx.strokeStyle = y % 6 === 0
        ? `rgba(8, 5, 3, ${alpha * 1.7})`
        : `rgba(52, 36, 24, ${alpha})`
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.bezierCurveTo(170, y + wave, 340, y - wave * 0.7, 512, y)
      ctx.stroke()
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 1.5)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function buildMountainRidgeGeometry(
  width: number,
  segments: number,
  baseY: number,
  amplitude: number,
  seed: number,
  pineSpikes: boolean,
): THREE.BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []

  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const x = (t - 0.5) * width
    const n1 = Math.sin(t * 9.5 + seed) * 0.45
    const n2 = Math.sin(t * 23.0 + seed * 2.1) * 0.28
    const n3 = Math.cos(t * 47.0 + seed * 3.7) * 0.14
    let h = baseY + amplitude * (0.55 + n1 + n2 + n3)

    if (pineSpikes) {
      const spire = Math.abs(Math.sin(t * 210.0 + seed * 5.0))
      const cluster = 0.5 + 0.5 * Math.sin(t * 42.0 + seed)
      h += spire * (0.35 + 0.75 * cluster)
    }

    positions.push(x, 0.2, 0)
    positions.push(x, Math.max(0.6, h), 0)
  }

  for (let i = 0; i < segments; i++) {
    const b0 = i * 2
    const t0 = b0 + 1
    const b1 = b0 + 2
    const t1 = b0 + 3
    indices.push(b0, b1, t0, t0, b1, t1)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

export class RainSanctuaryScene implements FocusScene {
  readonly id: SceneId = 'sanctuary'
  readonly scene = new THREE.Scene()

  readonly cameraDefaults: SceneCameraDefaults = {
    position: [0, 1.38, 4.15],
    target: [0, 1.32, -1.8],
    fov: 46,
    near: 0.1,
    far: 180,
    parallaxStrength: 0.22,
    enableOrbit: false,
  }

  readonly postConfig: ScenePostConfig = {
    bloomStrength: 0.36,
    bloomRadius: 0.45,
    bloomThreshold: 0.85,
    vignetteIntensity: 0.38,
    exposure: 1.0,
  }

  private skyMaterial: THREE.ShaderMaterial | null = null
  private lakeMaterial: THREE.ShaderMaterial | null = null
  private glassMaterial: THREE.ShaderMaterial | null = null
  private ridgeMaterials: THREE.ShaderMaterial[] = []
  private lampLight: THREE.PointLight | null = null
  private lampShadeMaterial: THREE.MeshStandardMaterial | null = null
  private lampGlowSprite: THREE.Sprite | null = null
  private rainMesh: THREE.InstancedMesh | null = null
  private rainSeeds: RainStreakSeed[] = []
  private vaporWisps: VaporWisp[] = []
  private mistLayers: MistLayer[] = []
  private rainDummy = new THREE.Object3D()
  private readonly nightMistColor = new THREE.Color('#0f1927')
  private readonly dawnMistColor = new THREE.Color('#251e26')
  private readonly breakMistColor = new THREE.Color('#101e2e')
  private readonly activeMistColor = new THREE.Color()

  init(ctx: SceneInitContext): void {
    this.scene.background = new THREE.Color('#04070d')
    this.scene.fog = new THREE.FogExp2('#060b14', 0.008)
    this.scene.environmentIntensity = 0.08

    this.buildLighting()
    this.buildOutdoorSkyAndMoon()
    this.buildMountainRidgesAndCabinLights()
    this.buildAlpineLake()
    this.buildDriftingMist()
    this.buildFallingRain(ctx.quality)
    this.buildCabinArchitecture()
    this.buildDeskLampAndMug()
    this.buildRainGlassWindow(ctx.width, ctx.height)
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight('#446088', '#0e0b09', 0.24)
    this.scene.add(hemi)

    const moonDir = new THREE.DirectionalLight('#7ea6db', 0.42)
    moonDir.position.set(8, 12, -16)
    this.scene.add(moonDir)

    const interiorFill = new THREE.DirectionalLight('#2b364a', 0.16)
    interiorFill.position.set(2.5, 2.8, 4.5)
    this.scene.add(interiorFill)
  }

  private buildOutdoorSkyAndMoon(): void {
    this.skyMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDawnMix: { value: 0 },
        uIsBreak: { value: 0 },
      },
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      depthWrite: false,
      fog: false,
    })

    const skyGeo = new THREE.PlaneGeometry(210, 96)
    const skyMesh = new THREE.Mesh(skyGeo, this.skyMaterial)
    skyMesh.position.set(0, 18, -110)
    this.scene.add(skyMesh)

    // Moon orb & atmospheric halo clearly above mountain ridges in upper-right sky
    const haloTex = createRadialGlowTexture(
      [
        [0, 'rgba(220, 236, 255, 0.78)'],
        [0.18, 'rgba(165, 198, 244, 0.34)'],
        [0.52, 'rgba(95, 138, 198, 0.10)'],
        [1, 'rgba(60, 90, 145, 0)'],
      ],
      256,
    )
    const haloMat = new THREE.SpriteMaterial({
      map: haloTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.65,
      fog: false,
    })
    const moonHalo = new THREE.Sprite(haloMat)
    moonHalo.position.set(13.5, 17.5, -96)
    moonHalo.scale.set(13, 13, 1)
    this.scene.add(moonHalo)

    const moonDisc = new THREE.Mesh(
      new THREE.CircleGeometry(1.05, 32),
      new THREE.MeshBasicMaterial({
        color: '#d8e7ff',
        transparent: true,
        opacity: 0.82,
        fog: false,
      }),
    )
    moonDisc.position.set(13.5, 17.5, -95.5)
    this.scene.add(moonDisc)
  }

  private buildMountainRidgesAndCabinLights(): void {
    const ridgeConfigs = [
      {
        z: -86,
        width: 170,
        baseY: 5.2,
        amp: 6.4,
        seed: 1.4,
        pine: false,
        baseColor: '#0e1726',
        mistColor: '#17253a',
        mistHeight: 6.5,
        alpha: 0.96,
      },
      {
        z: -64,
        width: 145,
        baseY: 2.9,
        amp: 4.1,
        seed: 3.9,
        pine: false,
        baseColor: '#0a111d',
        mistColor: '#132032',
        mistHeight: 4.4,
        alpha: 0.98,
      },
      {
        z: -45,
        width: 118,
        baseY: 1.3,
        amp: 1.9,
        seed: 6.8,
        pine: true,
        baseColor: '#060a12',
        mistColor: '#0f1927',
        mistHeight: 2.5,
        alpha: 1.0,
      },
    ]

    for (const cfg of ridgeConfigs) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uBaseColor: { value: new THREE.Color(cfg.baseColor) },
          uMistColor: { value: new THREE.Color(cfg.mistColor) },
          uMistHeight: { value: cfg.mistHeight },
          uAlpha: { value: cfg.alpha },
        },
        vertexShader: RIDGE_VERTEX_SHADER,
        fragmentShader: RIDGE_FRAGMENT_SHADER,
        transparent: cfg.alpha < 1,
        fog: false,
      })
      this.ridgeMaterials.push(mat)
      const geo = buildMountainRidgeGeometry(
        cfg.width,
        180,
        cfg.baseY,
        cfg.amp,
        cfg.seed,
        cfg.pine,
      )
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(0, 0.45, cfg.z)
      this.scene.add(mesh)
    }

    // Tiny distant warm shore cabin lights reflecting in the lake
    const cabinGlowTex = createRadialGlowTexture(
      [
        [0, 'rgba(255, 195, 115, 1)'],
        [0.35, 'rgba(255, 138, 55, 0.42)'],
        [1, 'rgba(255, 100, 25, 0)'],
      ],
      64,
    )
    const cabinCoords: Array<[number, number]> = [
      [-8.4, 0.95],
      [-3.1, 0.88],
      [6.8, 0.92],
    ]
    for (const [cx, cy] of cabinCoords) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cabinGlowTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.85,
          fog: false,
        }),
      )
      sprite.position.set(cx, cy, -44.2)
      sprite.scale.set(0.46, 0.46, 1)
      this.scene.add(sprite)
    }
  }

  private buildAlpineLake(): void {
    this.lakeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRainIntensity: { value: 0.85 },
        uDawnMix: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: LAKE_VERTEX_SHADER,
      fragmentShader: LAKE_FRAGMENT_SHADER,
      fog: false,
    })

    const lakeGeo = new THREE.PlaneGeometry(92, 46, 1, 1)
    lakeGeo.rotateX(-Math.PI / 2)
    const lake = new THREE.Mesh(lakeGeo, this.lakeMaterial)
    lake.position.set(0, 0.65, -24.5)
    this.scene.add(lake)
  }

  private buildDriftingMist(): void {
    const puffTex = createCloudPuffTexture(42, 256)
    const mistSpecs = [
      { x: -12, y: 1.5, z: -38, w: 26, h: 4.2, speed: 0.22, opacity: 0.11 },
      { x: 9, y: 1.8, z: -41, w: 28, h: 4.6, speed: -0.18, opacity: 0.10 },
      { x: -4, y: 2.3, z: -56, w: 34, h: 6.0, speed: 0.15, opacity: 0.12 },
      { x: 14, y: 2.6, z: -60, w: 32, h: 5.5, speed: -0.14, opacity: 0.11 },
      { x: 2, y: 1.15, z: -26, w: 22, h: 2.8, speed: 0.28, opacity: 0.07 },
      { x: -14, y: 1.25, z: -29, w: 24, h: 3.1, speed: 0.21, opacity: 0.08 },
    ]

    for (let i = 0; i < mistSpecs.length; i++) {
      const s = mistSpecs[i]
      const mat = new THREE.MeshBasicMaterial({
        map: puffTex,
        color: '#466185',
        transparent: true,
        opacity: s.opacity,
        depthWrite: false,
        fog: false,
      })
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat)
      mesh.position.set(s.x, s.y, s.z)
      mesh.renderOrder = 1
      this.scene.add(mesh)
      this.mistLayers.push({
        mesh,
        baseX: s.x,
        speed: s.speed,
        phase: i * 1.37,
        baseOpacity: s.opacity,
      })
    }
  }

  private buildFallingRain(quality: Exclude<'high' | 'balanced', 'auto'>): void {
    const count = quality === 'high' ? 1400 : 1220
    const streakGeo = new THREE.PlaneGeometry(0.0055, 0.34)
    const streakMat = new THREE.MeshBasicMaterial({
      color: '#7fa4d4',
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    })

    const rain = new THREE.InstancedMesh(streakGeo, streakMat, count)
    rain.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    rain.frustumCulled = false
    rain.renderOrder = 2

    this.rainDummy.rotation.set(0, 0, -0.11)
    for (let i = 0; i < count; i++) {
      const r1 = Math.sin(i * 12.9898) * 43758.5453
      const r2 = Math.sin((i + 17) * 78.233) * 24634.6345
      const r3 = Math.sin((i + 53) * 37.719) * 19341.123
      const f1 = r1 - Math.floor(r1)
      const f2 = r2 - Math.floor(r2)
      const f3 = r3 - Math.floor(r3)

      const z = -1.6 - f1 * 21.0
      const spreadX = 10.5 + (-z) * 0.72
      const x = (f2 - 0.5) * spreadX * 2.0
      const y = -0.5 + f3 * 10.5
      const speed = 10.5 + (i % 7) * 1.15
      const scaleY = 0.7 + ((i * 13) % 10) * 0.065

      this.rainSeeds.push({ x, y, z, speed, scaleY })
      this.rainDummy.position.set(x, y, z)
      this.rainDummy.scale.set(1, scaleY, 1)
      this.rainDummy.updateMatrix()
      rain.setMatrixAt(i, this.rainDummy.matrix)
    }

    rain.instanceMatrix.needsUpdate = true
    this.rainMesh = rain
    this.scene.add(rain)
  }

  private buildCabinArchitecture(): void {
    const oakTex = createOakGrainTexture()
    const darkOakMat = new THREE.MeshStandardMaterial({
      map: oakTex,
      color: '#221710',
      roughness: 0.74,
      metalness: 0.04,
      envMapIntensity: 0.10,
    })

    const slateMat = new THREE.MeshStandardMaterial({
      color: '#0c1017',
      roughness: 0.90,
      metalness: 0.04,
      envMapIntensity: 0.08,
    })

    // Sleek dark oak windowsill / desk surface (comfortably above bottom 110px dock)
    const deskGeo = new THREE.BoxGeometry(8.6, 0.11, 1.15)
    const desk = new THREE.Mesh(deskGeo, darkOakMat)
    desk.position.set(0, 0.385, 0.14)
    this.scene.add(desk)

    // Lower interior wall apron below desk (anchors bottom area behind HUD dock)
    const apron = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.6, 0.4), slateMat)
    apron.position.set(0, -0.42, -0.2)
    this.scene.add(apron)

    // Side slate wall piers framing panoramic window
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.2, 2.2), slateMat)
    leftWall.position.set(-4.9, 1.85, 0.25)
    this.scene.add(leftWall)

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.2, 2.2), slateMat)
    rightWall.position.set(4.9, 1.85, 0.25)
    this.scene.add(rightWall)

    // Overhead dark wood ceiling & architectural beam
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.5, 3.2), slateMat)
    ceiling.position.set(0, 3.72, 0.45)
    this.scene.add(ceiling)

    const headerBeam = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.22, 0.24), darkOakMat)
    headerBeam.position.set(0, 3.36, -0.34)
    this.scene.add(headerBeam)

    const sillTrim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.08, 0.18), darkOakMat)
    sillTrim.position.set(0, 0.45, -0.34)
    this.scene.add(sillTrim)

    // Slim dark oak window mullions dividing panoramic glass
    const mullionXs = [-4.05, -1.78, 1.78, 4.05]
    for (const mx of mullionXs) {
      const mullion = new THREE.Mesh(
        new THREE.BoxGeometry(mx === -4.05 || mx === 4.05 ? 0.14 : 0.065, 2.95, 0.11),
        darkOakMat,
      )
      mullion.position.set(mx, 1.9, -0.34)
      this.scene.add(mullion)
    }

    // High transom bar near top of window
    const transom = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.055, 0.09), darkOakMat)
    transom.position.set(0, 2.98, -0.34)
    this.scene.add(transom)
  }

  private buildDeskLampAndMug(): void {
    const group = new THREE.Group()

    // Sculpted ceramic base (LatheGeometry)
    const basePoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.14, 0.0),
      new THREE.Vector2(0.145, 0.025),
      new THREE.Vector2(0.11, 0.08),
      new THREE.Vector2(0.055, 0.18),
      new THREE.Vector2(0.042, 0.25),
    ]
    const ceramicBaseMat = new THREE.MeshStandardMaterial({
      color: '#211915',
      roughness: 0.68,
      metalness: 0.06,
      envMapIntensity: 0.14,
    })
    const lampBase = new THREE.Mesh(new THREE.LatheGeometry(basePoints, 28), ceramicBaseMat)
    lampBase.position.set(-1.38, 0.44, 0.14)
    group.add(lampBase)

    // Brushed brass stem
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#8f6a39',
      roughness: 0.38,
      metalness: 0.76,
      envMapIntensity: 0.28,
    })
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.18, 16), brassMat)
    stem.position.set(-1.38, 0.73, 0.14)
    group.add(stem)

    // Warm translucent amber ceramic lamp shade
    const shadePoints = [
      new THREE.Vector2(0.205, 0.0),
      new THREE.Vector2(0.185, 0.08),
      new THREE.Vector2(0.135, 0.16),
      new THREE.Vector2(0.075, 0.21),
      new THREE.Vector2(0.028, 0.22),
    ]
    this.lampShadeMaterial = new THREE.MeshStandardMaterial({
      color: '#db7c32',
      emissive: '#ff7b24',
      emissiveIntensity: 0.92,
      roughness: 0.56,
      metalness: 0.02,
      side: THREE.DoubleSide,
      envMapIntensity: 0.10,
    })
    const shade = new THREE.Mesh(
      new THREE.LatheGeometry(shadePoints, 32),
      this.lampShadeMaterial,
    )
    shade.position.set(-1.38, 0.77, 0.14)
    group.add(shade)

    // Warm inner bulb core
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 16, 12),
      new THREE.MeshBasicMaterial({ color: '#ffcb85' }),
    )
    bulb.position.set(-1.38, 0.83, 0.14)
    group.add(bulb)

    // Warm lamp halo sprite
    const lampHaloTex = createRadialGlowTexture(
      [
        [0, 'rgba(255, 178, 96, 0.52)'],
        [0.38, 'rgba(255, 125, 48, 0.20)'],
        [1, 'rgba(255, 95, 25, 0)'],
      ],
      128,
    )
    this.lampGlowSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: lampHaloTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.62,
      }),
    )
    this.lampGlowSprite.position.set(-1.38, 0.85, 0.14)
    this.lampGlowSprite.scale.set(1.22, 1.02, 1)
    this.lampGlowSprite.renderOrder = 8
    group.add(this.lampGlowSprite)

    // Warm desk pool PointLight
    this.lampLight = new THREE.PointLight('#ff943d', 2.0, 5.2, 1.8)
    this.lampLight.position.set(-1.35, 0.84, 0.18)
    group.add(this.lampLight)

    // Minimalist walnut coaster & matte stoneware mug (dark clay so it never blows out to white)
    const coaster = new THREE.Mesh(
      new THREE.CylinderGeometry(0.088, 0.092, 0.012, 24),
      new THREE.MeshStandardMaterial({
        color: '#1b120d',
        roughness: 0.78,
        envMapIntensity: 0.12,
      }),
    )
    coaster.position.set(-0.78, 0.446, 0.28)
    group.add(coaster)

    const mugProfile = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.056, 0.0),
      new THREE.Vector2(0.062, 0.045),
      new THREE.Vector2(0.060, 0.125),
      new THREE.Vector2(0.052, 0.125),
      new THREE.Vector2(0.049, 0.025),
      new THREE.Vector2(0.0, 0.025),
    ]
    const mugMat = new THREE.MeshStandardMaterial({
      color: '#46413e',
      roughness: 0.76,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })
    const mug = new THREE.Mesh(new THREE.LatheGeometry(mugProfile, 24), mugMat)
    mug.position.set(-0.78, 0.452, 0.28)
    group.add(mug)

    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.033, 0.0085, 10, 20, Math.PI),
      mugMat,
    )
    handle.rotation.z = -Math.PI / 2
    handle.position.set(-0.722, 0.515, 0.28)
    group.add(handle)

    const coffee = new THREE.Mesh(
      new THREE.CircleGeometry(0.051, 20),
      new THREE.MeshStandardMaterial({
        color: '#160d07',
        roughness: 0.18,
        metalness: 0.08,
        envMapIntensity: 0.25,
      }),
    )
    coffee.rotation.x = -Math.PI / 2
    coffee.position.set(-0.78, 0.558, 0.28)
    group.add(coffee)

    // Rising steam vapor wisps
    const steamTex = createCloudPuffTexture(19, 128)
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.SpriteMaterial({
        map: steamTex,
        color: '#dfd5cb',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
      const sprite = new THREE.Sprite(mat)
      sprite.position.set(-0.78, 0.58, 0.28)
      sprite.scale.set(0.08, 0.08, 1)
      sprite.renderOrder = 8
      group.add(sprite)
      this.vaporWisps.push({
        sprite,
        phase: i / 6,
        speed: 0.24 + (i % 3) * 0.03,
        baseX: -0.78 + ((i % 2) - 0.5) * 0.014,
        baseZ: 0.28,
        driftX: (i % 2 === 0 ? 1 : -1) * 0.018,
      })
    }

    // Minimalist closed linen notebook + brass pen placed cleanly to the right of FocusDock
    const notebook = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.022, 0.20),
      new THREE.MeshStandardMaterial({
        color: '#181c24',
        roughness: 0.88,
        envMapIntensity: 0.10,
      }),
    )
    notebook.position.set(1.22, 0.451, 0.28)
    notebook.rotation.y = -0.18
    group.add(notebook)

    const pen = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0045, 0.0045, 0.17, 10),
      brassMat,
    )
    pen.rotation.z = Math.PI / 2
    pen.rotation.y = -0.06
    pen.position.set(1.23, 0.466, 0.29)
    group.add(pen)

    this.scene.add(group)
  }

  private buildRainGlassWindow(width: number, height: number): void {
    const aspect = width / Math.max(1, height)
    this.glassMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRainIntensity: { value: 0.85 },
        uDawnMix: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
        uAspect: { value: new THREE.Vector2(aspect, 1.0) },
      },
      vertexShader: RAIN_GLASS_VERTEX_SHADER,
      fragmentShader: RAIN_GLASS_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      fog: false,
    })

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 2.95), this.glassMaterial)
    glass.position.set(0, 1.9, -0.35)
    glass.renderOrder = 5
    this.scene.add(glass)
  }

  update(elapsed: number, delta: number, state: EngineStateSnapshot): void {
    const p = THREE.MathUtils.clamp(state.progress, 0, 1)
    const isBreakMix = state.isBreak ? 1.0 : 0.0
    const targetRain = state.isBreak
      ? 0.42
      : THREE.MathUtils.lerp(0.92, 0.48, p)
    const dawnMix = state.isBreak ? 0.08 : p * 0.72

    if (this.skyMaterial) {
      this.skyMaterial.uniforms.uTime.value = elapsed
      this.skyMaterial.uniforms.uDawnMix.value = dawnMix
      this.skyMaterial.uniforms.uIsBreak.value = isBreakMix
    }

    if (this.lakeMaterial) {
      this.lakeMaterial.uniforms.uTime.value = elapsed
      this.lakeMaterial.uniforms.uRainIntensity.value = targetRain
      this.lakeMaterial.uniforms.uDawnMix.value = dawnMix
      this.lakeMaterial.uniforms.uIsBreak.value = isBreakMix
      this.lakeMaterial.uniforms.uAudioEnergy.value = state.audioEnergy
    }

    if (this.glassMaterial) {
      this.glassMaterial.uniforms.uTime.value = elapsed
      this.glassMaterial.uniforms.uRainIntensity.value = targetRain
      this.glassMaterial.uniforms.uDawnMix.value = dawnMix
      this.glassMaterial.uniforms.uIsBreak.value = isBreakMix
      this.glassMaterial.uniforms.uAudioEnergy.value = state.audioEnergy
    }

    this.activeMistColor
      .copy(this.nightMistColor)
      .lerp(this.dawnMistColor, dawnMix * 0.75)
      .lerp(this.breakMistColor, isBreakMix)
    for (let i = 0; i < this.ridgeMaterials.length; i++) {
      this.ridgeMaterials[i].uniforms.uMistColor.value.copy(this.activeMistColor)
    }

    const pulse =
      1.0 +
      Math.sin(elapsed * 1.45) * 0.04 +
      Math.sin(elapsed * 3.1) * 0.015 +
      state.audioEnergy * 0.08
    if (this.lampLight) {
      this.lampLight.intensity = 2.0 * pulse
    }
    if (this.lampShadeMaterial) {
      this.lampShadeMaterial.emissiveIntensity = 0.92 * pulse
    }
    if (this.lampGlowSprite) {
      this.lampGlowSprite.material.opacity = 0.62 * pulse
    }

    for (const m of this.mistLayers) {
      const span = 26
      const offset = ((elapsed * m.speed + m.phase * 3.1) % span + span) % span
      m.mesh.position.x = m.baseX + (offset - span * 0.5)
      m.mesh.material.opacity = m.baseOpacity * (0.85 + 0.15 * Math.sin(elapsed * 0.35 + m.phase))
    }

    if (this.rainMesh) {
      const dt = Math.min(delta, 0.05)
      const speedFactor = 0.65 + 0.42 * targetRain
      const mat = this.rainMesh.material as THREE.MeshBasicMaterial
      mat.opacity = 0.10 + 0.13 * targetRain

      const arr = this.rainMesh.instanceMatrix.array as Float32Array
      for (let i = 0; i < this.rainSeeds.length; i++) {
        const seed = this.rainSeeds[i]
        seed.y -= seed.speed * speedFactor * dt
        seed.x -= seed.speed * speedFactor * dt * 0.11
        if (seed.y < -0.6) {
          seed.y += 10.5
          seed.x += 10.5 * 0.11
        }
        const offset = i * 16
        arr[offset + 12] = seed.x
        arr[offset + 13] = seed.y
        arr[offset + 14] = seed.z
      }
      this.rainMesh.instanceMatrix.needsUpdate = true
    }

    for (const w of this.vaporWisps) {
      const t = (elapsed * w.speed + w.phase) % 1
      const y = 0.58 + t * 0.34
      const sway = Math.sin(t * 5.0 + w.phase * 12.0) * w.driftX
      w.sprite.position.set(w.baseX + sway, y, w.baseZ + Math.cos(t * 4.0) * 0.01)
      const size = 0.065 + t * 0.16
      w.sprite.scale.set(size, size * 1.15, 1)
      const fadeIn = THREE.MathUtils.smoothstep(t, 0, 0.22)
      const fadeOut = 1.0 - THREE.MathUtils.smoothstep(t, 0.45, 1.0)
      w.sprite.material.opacity = fadeIn * fadeOut * 0.22
    }
  }

  resize(width: number, height: number): void {
    if (this.glassMaterial) {
      const aspect = width / Math.max(1, height)
      ;(this.glassMaterial.uniforms.uAspect.value as THREE.Vector2).set(aspect, 1.0)
    }
  }

  dispose(): void {
    disposeObject3D(this.scene)
    this.skyMaterial = null
    this.lakeMaterial = null
    this.glassMaterial = null
    this.ridgeMaterials = []
    this.lampLight = null
    this.lampShadeMaterial = null
    this.lampGlowSprite = null
    this.rainMesh = null
    this.rainSeeds = []
    this.vaporWisps = []
    this.mistLayers = []
  }
}
