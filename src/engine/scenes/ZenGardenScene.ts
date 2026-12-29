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

interface KoiAgent {
  group: THREE.Group
  material: THREE.ShaderMaterial
  centerX: number
  centerZ: number
  radiusX: number
  radiusZ: number
  speed: number
  phase: number
  depthY: number
  prevX: number
  prevZ: number
}

interface CloudWisp {
  sprite: THREE.Sprite
  baseX: number
  speed: number
  phase: number
  baseOpacity: number
}

const GLSL_LINEAR_HELPER = /* glsl */ `
vec3 toLinear(vec3 srgb) {
  return pow(max(srgb, 0.0), vec3(2.2));
}
`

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
  ${GLSL_LINEAR_HELPER}

  void main() {
    float h = clamp(vWorldDir.y, 0.0, 1.0);

    vec3 horizonNight = toLinear(vec3(0.055, 0.082, 0.148));
    vec3 midNight = toLinear(vec3(0.024, 0.038, 0.082));
    vec3 zenithNight = toLinear(vec3(0.010, 0.016, 0.038));

    vec3 horizonBreak = toLinear(vec3(0.045, 0.118, 0.125));
    vec3 midBreak = toLinear(vec3(0.024, 0.058, 0.092));

    vec3 horizon = mix(horizonNight, horizonBreak, clamp(uIsBreak * 0.78 + uProgress * 0.22, 0.0, 1.0));
    vec3 mid = mix(midNight, midBreak, uIsBreak * 0.6);

    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.34, h));
    col = mix(col, zenithNight, smoothstep(0.30, 0.90, h));

    // Crisp twinkling stars
    vec2 starUv = vec2(atan(vWorldDir.z, vWorldDir.x) * 42.0, vWorldDir.y * 74.0);
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.982) {
      float d = length(f);
      float twinkle = 0.55 + 0.45 * sin(uTime * 1.9 + rnd * 50.0);
      float star = smoothstep(0.22, 0.0, d) * twinkle * smoothstep(0.06, 0.38, h);
      col += toLinear(vec3(0.78, 0.89, 1.0)) * star * 0.72;
    }

    gl_FragColor = vec4(col, 1.0);
  }
`

const MOON_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const MOON_FRAGMENT_SHADER = /* glsl */ `
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;

    float z = sqrt(max(0.0, 1.0 - r2));
    vec3 normal = normalize(vec3(p.x, p.y, z));

    // Lunar maria & subtle crater shading
    float maria = fbm2D(p * 2.3 + vec2(1.4, 2.7));
    float detail = fbm2D(p * 6.5 + vec2(maria * 0.5, -maria * 0.4));
    vec3 highland = toLinear(vec3(0.88, 0.91, 0.96));
    vec3 mare = toLinear(vec3(0.56, 0.61, 0.70));
    vec3 albedo = mix(mare, highland, smoothstep(0.36, 0.72, maria * 0.7 + detail * 0.3));

    float limb = smoothstep(0.0, 0.55, z);
    float edgeGlow = pow(clamp(1.0 - z, 0.0, 1.0), 2.2) * 0.18;
    vec3 col = albedo * (0.68 + 0.32 * limb) + toLinear(vec3(0.78, 0.88, 1.0)) * edgeGlow;

    gl_FragColor = vec4(col * 0.92, 1.0);
  }
`

const RIDGE_VERTEX_SHADER = /* glsl */ `
  varying float vElevation;
  varying float vDistFade;
  void main() {
    vElevation = position.y;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vDistFade = clamp((-worldPos.z - 12.0) / 14.0, 0.0, 1.0);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const RIDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uBaseColor;
  uniform vec3 uMistColor;
  uniform float uMistHeight;
  varying float vElevation;
  varying float vDistFade;

  ${GLSL_LINEAR_HELPER}

  void main() {
    float lowMist = 1.0 - smoothstep(0.2, uMistHeight, vElevation);
    // THREE.Color uniforms are already converted to linear space by Three.js.
    vec3 col = mix(uBaseColor, uMistColor, clamp(lowMist * 0.68 + vDistFade * 0.45, 0.0, 0.88));
    gl_FragColor = vec4(col, 1.0);
  }
`

const SHOJI_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SHOJI_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFlicker;
  uniform float uIsBreak;
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  void main() {
    // 4 sliding shoji bays across horizontal span
    float bayU = fract(vUv.x * 4.0);
    float bayIdx = floor(vUv.x * 4.0);
    float v = vUv.y;

    // Lower solid cedar kick panel (koshita)
    if (v < 0.22) {
      float woodGrain = noise2D(vec2(vUv.x * 45.0, v * 12.0));
      vec3 cedar = toLinear(vec3(0.085, 0.056, 0.038)) * (0.85 + 0.3 * woodGrain);
      gl_FragColor = vec4(cedar, 1.0);
      return;
    }

    // Crisp kumiko lattice muntins & bay stiles
    float stile = step(bayU, 0.045) + step(0.955, bayU);
    float topRail = step(0.96, v);
    float midRail = step(abs(v - 0.22), 0.022);
    float kumikoV = step(fract(bayU * 4.0), 0.06) + step(0.94, fract(bayU * 4.0));
    float kumikoH = step(fract((v - 0.22) * 7.6), 0.065) + step(0.935, fract((v - 0.22) * 7.6));
    float frameMask = clamp(stile + topRail + midRail + kumikoV + kumikoH, 0.0, 1.0);

    // Warm translucent washi paper interior candle glow
    float fiber = fbm2D(vUv * vec2(26.0, 18.0));
    float warmDx = (vUv.x - 0.48) * 1.45;
    float warmDy = (v - 0.46) * 2.1;
    float centerWarmth = exp(-(warmDx * warmDx)) * exp(-(warmDy * warmDy));
    float bayGlow = 0.72 + 0.28 * sin(bayIdx * 1.7 + 0.4);

    // Subtle interior tokonoma pine-bough silhouette in bay 1
    float shadowMask = 0.0;
    if (bayIdx > 0.5 && bayIdx < 1.5) {
      float branchY = 0.46 + (bayU - 0.2) * 0.28 + sin(bayU * 14.0) * 0.03;
      float dBranch = abs(v - branchY);
      shadowMask = smoothstep(0.065, 0.015, dBranch) * smoothstep(0.15, 0.75, bayU) * 0.42;
    }

    vec3 paperEdge = toLinear(vec3(0.46, 0.26, 0.12));
    vec3 paperCore = mix(toLinear(vec3(0.92, 0.58, 0.26)), toLinear(vec3(0.86, 0.66, 0.34)), uIsBreak * 0.35);
    vec3 washi = mix(paperEdge, paperCore, clamp(centerWarmth * 0.85 + 0.25 * bayGlow, 0.0, 1.0));
    washi *= (0.90 + 0.12 * fiber) * uFlicker * (1.0 - shadowMask);

    vec3 darkCedar = toLinear(vec3(0.055, 0.036, 0.024));
    vec3 col = mix(washi, darkCedar, frameMask);

    gl_FragColor = vec4(col, 1.0);
  }
`

const INCENSE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 pos = position;
    float h = clamp(uv.y, 0.0, 1.0);
    // Gentle curling sinusoidal drift increasing with height
    pos.x += sin(h * 7.5 - uTime * 0.95) * 0.09 * h + sin(h * 14.0 - uTime * 1.6) * 0.03 * h;
    pos.z += cos(h * 6.2 - uTime * 0.82) * 0.07 * h;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`

const INCENSE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  void main() {
    float h = clamp(vUv.y, 0.0, 1.0);
    float center = abs(vUv.x - 0.5) * 2.0;
    float wisp = fbm2D(vec2(vUv.x * 3.2, h * 4.5 - uTime * 0.35));
    float ribbon = smoothstep(0.95, 0.10, center + (wisp - 0.5) * 0.45);
    float fadeV = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.45, 1.0, h));
    float alpha = ribbon * fadeV * 0.36;
    vec3 smokeCol = toLinear(vec3(0.68, 0.74, 0.84));
    gl_FragColor = vec4(smokeCol, alpha);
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
  uniform vec3 uShojiPos;
  uniform float uProgress;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  float pondSignedDist(vec2 xz) {
    vec2 rel = (xz - vec2(2.05, 0.45)) / vec2(1.98, 1.48);
    return (length(rel) - 1.0) * 1.65;
  }

  float sandGrooveHeight(vec2 xz) {
    float d0 = length(xz - vec2(-1.35, -0.45)) - 0.62;
    float d1 = length(xz - vec2(-2.05, 0.08)) - 0.44;
    float d2 = length(xz - vec2(-0.55, 0.15)) - 0.42;
    float dStones = min(d0, min(d1, d2));

    float dPond = pondSignedDist(xz);
    float dFeature = min(dStones, dPond);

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

    vec3 normal = normalize(vec3(-grad.x * 0.068, 1.0, -grad.y * 0.068));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);

    float fineNoise = noise2D(xz * 26.0);
    vec3 sandShadow = toLinear(vec3(0.068, 0.074, 0.092));
    vec3 sandCrest = toLinear(vec3(0.235, 0.250, 0.285));
    vec3 baseCol = mix(sandShadow, sandCrest, clamp(pow(max(clamp(hC, 0.0, 1.0), 1e-4), 1.32) * 0.85 + fineNoise * 0.16, 0.0, 1.0));

    // Grazing cool moonlight
    vec3 moonDir = normalize(vec3(-0.35, 0.46, -0.82));
    float moonDiff = max(dot(normal, moonDir), 0.0);
    vec3 moonHalf = normalize(moonDir + viewDir);
    float moonSpec = pow(max(dot(normal, moonHalf), 0.0), 36.0);
    vec3 col = baseCol * (0.36 + 1.08 * moonDiff);
    col += toLinear(vec3(0.62, 0.78, 1.0)) * moonSpec * 0.26;

    // Warm flickering Toro lantern light
    vec3 toLantern = uLanternPos - vWorldPos;
    float lDist = length(toLantern);
    vec3 lDir = normalize(toLantern);
    float lAtten = 1.0 / (1.0 + lDist * lDist * 0.26);
    float lDiff = max(dot(normal, lDir), 0.0);
    vec3 lHalf = normalize(lDir + viewDir);
    float lSpec = pow(max(dot(normal, lHalf), 0.0), 26.0);
    vec3 warmAmber = toLinear(vec3(1.0, 0.60, 0.22));
    col += warmAmber * baseCol * lDiff * lAtten * uLanternIntensity * 3.8;
    col += warmAmber * lSpec * lAtten * uLanternIntensity * 0.28;

    // Warm shoji veranda spill onto rear raked sand
    vec3 toShoji = uShojiPos - vWorldPos;
    float sDist = length(toShoji);
    float sAtten = 1.0 / (1.0 + sDist * sDist * 0.14);
    float sDiff = max(dot(normal, normalize(toShoji)), 0.0);
    col += toLinear(vec3(1.0, 0.64, 0.30)) * baseCol * sDiff * sAtten * uLanternIntensity * 1.45;

    // Mineral quartz sparkle
    vec2 sparkleCell = floor(xz * 42.0);
    float spRnd = hash21(sparkleCell);
    if (spRnd > 0.94) {
      float glint = pow(max(dot(normal, viewDir), 0.0), 4.0) * (0.5 + 0.5 * sin(uTime * 1.4 + spRnd * 50.0));
      vec3 spCol = mix(toLinear(vec3(0.68, 0.80, 1.0)), warmAmber, clamp(lAtten * 2.2, 0.0, 1.0));
      col += spCol * glint * 0.22;
    }

    // Subtle bioluminescent ambient tint
    vec3 bioTint = toLinear(vec3(0.18, 0.68, 0.46));
    col += bioTint * (0.008 + 0.020 * uIsBreak + 0.012 * uProgress + 0.008 * uAudioEnergy) * smoothstep(0.0, 1.8, dPond);

    // Contact AO
    float d0 = length(xz - vec2(-1.35, -0.45)) - 0.62;
    float d1 = length(xz - vec2(-2.05, 0.08)) - 0.44;
    float d2 = length(xz - vec2(-0.55, 0.15)) - 0.42;
    float ao = smoothstep(-0.08, 0.45, min(d0, min(d1, d2))) * smoothstep(-0.02, 0.32, dPond);
    col *= (0.42 + 0.58 * ao);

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
  uniform float uStrikePhase;
  uniform vec3 uLanternPos;
  uniform float uLanternIntensity;
  uniform float uProgress;
  uniform float uIsBreak;
  uniform float uAudioEnergy;
  varying vec2 vUv;
  varying vec3 vWorldPos;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  float pondRipples(vec2 xz, float t, float strikePhase) {
    vec2 dropPt = vec2(2.74, -0.22);
    float d = length(xz - dropPt);

    // Primary synchronized shishi-odoshi tip pulse
    float front = strikePhase * 3.8;
    float env = exp(-abs(d - front) * 3.2) * (1.0 - strikePhase * 0.65) * exp(-d * 0.36);
    float wave1 = sin((d - front) * 20.0) * env;

    // Continuous fountain spout micro-ripples
    float c2 = fract(t * 0.45);
    float front2 = c2 * 2.2;
    float env2 = exp(-abs(d - front2) * 4.5) * (1.0 - c2 * 0.8) * exp(-d * 0.65);
    float wave2 = sin((d - front2) * 24.0) * env2 * 0.45;

    float breeze = (noise2D(xz * 1.8 + vec2(t * 0.08, -t * 0.06)) - 0.5) * 0.11;
    return (wave1 + wave2) * 0.65 + breeze;
  }

  void main() {
    vec2 xz = vWorldPos.xz;
    float h = pondRipples(xz, uTime, uStrikePhase);
    float eps = 0.02;
    float hx = pondRipples(xz + vec2(eps, 0.0), uTime, uStrikePhase);
    float hz = pondRipples(xz + vec2(0.0, eps), uTime, uStrikePhase);
    vec2 grad = vec2(hx - h, hz - h) / eps;

    vec3 normal = normalize(vec3(-grad.x * 0.10, 1.0, -grad.y * 0.10));
    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(clamp(1.0 - max(dot(viewDir, normal), 0.0), 0.0, 1.0), 2.5);

    vec3 deepPond = toLinear(vec3(0.014, 0.024, 0.042));
    vec3 skyMirror = mix(toLinear(vec3(0.068, 0.112, 0.195)), toLinear(vec3(0.060, 0.138, 0.155)), uIsBreak * 0.7 + uProgress * 0.2);
    vec3 col = mix(deepPond, skyMirror, clamp(fresnel * 0.82 + 0.06, 0.0, 1.0));

    // Moon specular reflection
    vec3 moonDir = normalize(vec3(-0.22, 0.52, -0.82));
    vec3 refl = reflect(-viewDir, normal);
    float moonSpec = pow(max(dot(refl, moonDir), 0.0), 68.0);
    col += toLinear(vec3(0.74, 0.88, 1.0)) * moonSpec * 0.85;

    // Warm Toro lantern reflection column
    vec3 toLantern = normalize(uLanternPos - vWorldPos);
    float lanternRefl = pow(max(dot(refl, toLantern), 0.0), 20.0);
    float lanternGlow = pow(max(dot(refl, toLantern), 0.0), 4.5);
    vec3 warmAmber = toLinear(vec3(1.0, 0.58, 0.22));
    col += warmAmber * (lanternRefl * 0.90 + lanternGlow * 0.20) * uLanternIntensity;

    // Subtle shoji warm reflection on rear pond edge
    vec3 toShoji = normalize(vec3(-2.5, 1.1, -5.8) - vWorldPos);
    float shojiGlow = pow(max(dot(refl, toShoji), 0.0), 7.0);
    col += toLinear(vec3(0.95, 0.56, 0.24)) * shojiGlow * 0.14 * uLanternIntensity;

    // Sakura & firefly shimmer on upper-right pond
    float blossomRefl = smoothstep(1.2, 3.6, xz.x) * smoothstep(1.8, -0.8, xz.y);
    vec3 sakuraTint = mix(toLinear(vec3(0.85, 0.45, 0.68)), toLinear(vec3(0.45, 0.92, 0.72)), uIsBreak * 0.65);
    col += sakuraTint * blossomRefl * (0.04 + 0.05 * uProgress + 0.04 * uAudioEnergy) * (0.5 + 0.5 * fresnel);

    // Ripple crest highlight
    float ringHighlight = clamp(length(grad) * 0.055, 0.0, 0.24);
    col += toLinear(vec3(0.46, 0.66, 0.88)) * ringHighlight;

    // Translucent water so swimming Koi fish remain clearly visible beneath ripples
    float alpha = clamp(mix(0.44, 0.92, fresnel) + moonSpec * 0.35 + lanternRefl * 0.30, 0.42, 0.94);
    gl_FragColor = vec4(col, alpha);
  }
`

const KOI_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSwimSpeed;
  uniform float uSwimPhase;
  varying vec3 vLocalPos;
  varying vec3 vNormal;

  void main() {
    vLocalPos = position;
    vec3 pos = position;
    // Body aligned along +Z (head) to -Z (tail); tail undulates smoothly
    float tailWeight = clamp((0.14 - pos.z) / 0.34, 0.0, 1.0);
    float swimWave = sin(pos.z * 14.0 + uTime * uSwimSpeed + uSwimPhase) * 0.038 * tailWeight * tailWeight;
    pos.x += swimWave;
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`

const KOI_FRAGMENT_SHADER = /* glsl */ `
  uniform float uVariant; // 0 = Kohaku (vermilion/white), 1 = Yamabuki (gold)
  uniform float uSeed;
  varying vec3 vLocalPos;
  varying vec3 vNormal;

  ${GLSL_NOISE_CHUNK}
  ${GLSL_LINEAR_HELPER}

  void main() {
    float n = fbm2D(vLocalPos.xz * 12.0 + vec2(uSeed, uSeed * 2.1));
    vec3 white = toLinear(vec3(0.95, 0.92, 0.88));
    vec3 vermilion = toLinear(vec3(0.96, 0.28, 0.08));
    vec3 gold = toLinear(vec3(0.98, 0.72, 0.18));
    vec3 deepGold = toLinear(vec3(0.76, 0.42, 0.08));

    vec3 kohaku = mix(white, vermilion, smoothstep(0.44, 0.56, n));
    vec3 yamabuki = mix(deepGold, gold, smoothstep(0.32, 0.72, n));
    vec3 baseCol = mix(kohaku, yamabuki, uVariant);

    float topLight = 0.55 + 0.45 * max(vNormal.y, 0.0);
    // Subtle luminous underwater visibility
    vec3 col = baseCol * topLight * 0.78;
    gl_FragColor = vec4(col, 1.0);
  }
`

function createEngawaWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#2b1d14'
    ctx.fillRect(0, 0, 512, 256)
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = 'rgba(10, 6, 4, 0.65)'
      ctx.fillRect(0, y, 512, 2)
      for (let g = 2; g < 30; g += 3) {
        ctx.strokeStyle = `rgba(68, 46, 31, ${0.08 + ((g * 7) % 5) * 0.025})`
        ctx.beginPath()
        ctx.moveTo(0, y + g)
        ctx.bezierCurveTo(160, y + g + 2, 340, y + g - 2, 512, y + g)
        ctx.stroke()
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function createBambooFenceTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#1f2617'
    ctx.fillRect(0, 0, 512, 256)
    // Vertical bamboo slats with organic warm olive-tan gradient & node rings
    const slatW = 16
    for (let x = 0; x < 512; x += slatW) {
      const grad = ctx.createLinearGradient(x, 0, x + slatW, 0)
      grad.addColorStop(0, '#161b10')
      grad.addColorStop(0.35, '#464b2c')
      grad.addColorStop(0.65, '#3b4125')
      grad.addColorStop(1, '#12160d')
      ctx.fillStyle = grad
      ctx.fillRect(x, 0, slatW - 1, 256)

      const nodeY = 48 + ((x * 13) % 90)
      ctx.fillStyle = 'rgba(18, 20, 12, 0.7)'
      ctx.fillRect(x, nodeY, slatW - 1, 3)
      ctx.fillRect(x, (nodeY + 128) % 256, slatW - 1, 3)
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 1)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function createMountainRidgeGeometry(
  width: number,
  segments: number,
  baseY: number,
  amplitude: number,
  seed: number,
): THREE.BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const x = (t - 0.5) * width
    const h =
      baseY +
      amplitude *
        (0.5 +
          0.35 * Math.sin(t * 7.5 + seed) +
          0.22 * Math.cos(t * 17.0 + seed * 1.9) +
          0.10 * Math.sin(t * 33.0 + seed * 3.1))
    positions.push(x, 0, 0)
    positions.push(x, Math.max(0.4, h), 0)
  }
  for (let i = 0; i < segments; i++) {
    const b0 = i * 2
    indices.push(b0, b0 + 2, b0 + 1, b0 + 1, b0 + 2, b0 + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function createSculptedMossyBasalt(
  radiusX: number,
  radiusY: number,
  radiusZ: number,
  seed: number,
): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 4)
  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)

  const rockBase = new THREE.Color('#1d222b')
  const rockLight = new THREE.Color('#343c4a')
  const mossDeep = new THREE.Color('#1e3f23')
  const mossBright = new THREE.Color('#386936')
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
  }

  geo.computeVertexNormals()
  const norm = geo.attributes.normal

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const ny = norm.getY(i)

    const heightNorm = THREE.MathUtils.clamp((y + radiusY * 0.25) / (radiusY * 1.25), 0, 1)
    const grain = 0.5 + 0.5 * Math.sin(x * 19.0 + seed) * Math.cos(z * 17.0 - seed)
    tmpColor.copy(rockBase).lerp(rockLight, heightNorm * 0.65 + grain * 0.22)

    // Lush velvet moss caps on upward-facing facets & damp crevices
    const mossNoise = Math.sin(x * 6.5 + seed * 2.4) * Math.cos(z * 6.5 - seed) * 0.5 + 0.5
    const capMoss = THREE.MathUtils.smoothstep(ny, 0.25, 0.78) * THREE.MathUtils.smoothstep(mossNoise, 0.34, 0.78)
    const baseMoss = (1.0 - THREE.MathUtils.smoothstep(heightNorm, 0.05, 0.38)) * THREE.MathUtils.smoothstep(mossNoise, 0.38, 0.82)
    const mossWeight = Math.min(1, capMoss * 0.92 + baseMoss * 0.72)

    const mossCol = mossDeep.clone().lerp(mossBright, THREE.MathUtils.clamp(ny * 0.8 + grain * 0.3, 0, 1))
    tmpColor.lerp(mossCol, mossWeight)

    colors[i * 3] = tmpColor.r
    colors[i * 3 + 1] = tmpColor.g
    colors[i * 3 + 2] = tmpColor.b
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geo
}

function createKoiBodyGeometry(): THREE.BufferGeometry {
  // Lathe profile along Y then rotated to +Z forward
  const pts = [
    new THREE.Vector2(0.001, -0.22), // tail tip
    new THREE.Vector2(0.028, -0.18), // caudal fin flare
    new THREE.Vector2(0.011, -0.11), // tail peduncle
    new THREE.Vector2(0.028, -0.02),
    new THREE.Vector2(0.036, 0.06), // plump mid-body
    new THREE.Vector2(0.031, 0.12),
    new THREE.Vector2(0.016, 0.16),
    new THREE.Vector2(0.001, 0.18), // nose
  ]
  const geo = new THREE.LatheGeometry(pts, 14)
  geo.rotateX(Math.PI / 2)
  geo.scale(0.82, 0.74, 1.0)
  geo.computeVertexNormals()
  return geo
}

function createPetalGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array([
    0, 0, -0.040,
    -0.026, 0.007, 0.005,
    0, 0.001, 0.040,
    0.026, 0.007, 0.005,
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
    position: [0, 3.35, 8.85],
    target: [0, 0.62, -0.6],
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
    bloomRadius: 0.44,
    bloomThreshold: 0.87,
    vignetteIntensity: 0.34,
    exposure: 0.98,
  }

  private skyMaterial: THREE.ShaderMaterial | null = null
  private sandMaterial: THREE.ShaderMaterial | null = null
  private pondMaterial: THREE.ShaderMaterial | null = null
  private shojiMaterial: THREE.ShaderMaterial | null = null
  private incenseMaterial: THREE.ShaderMaterial | null = null

  private lanternPos = new THREE.Vector3(-2.65, 1.02, -1.85)
  private lanternLight: THREE.PointLight | null = null
  private lanternFlameMat: THREE.MeshBasicMaterial | null = null
  private lanternHalo: THREE.Sprite | null = null
  private shojiLight: THREE.PointLight | null = null

  private shishiArmPivot: THREE.Group | null = null
  private cloudWisps: CloudWisp[] = []
  private koiAgents: KoiAgent[] = []
  private lotusMeshes: THREE.Group[] = []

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
    this.scene.background = new THREE.Color('#040812')
    this.scene.fog = new THREE.FogExp2('#070d1b', 0.014)
    this.scene.environmentIntensity = 0.12

    this.buildLighting()
    this.buildNightSkyMoonAndMountains()
    this.buildKyotoTempleAndBambooFence()
    this.buildCourtyardEnclosureAndSteppingStones()
    this.buildRakedSandAndPond()
    this.buildKoiFishAndWaterLilies()
    this.buildBasaltZenStones()
    this.buildToroLantern()
    this.buildTsukubaiAndShishiOdoshi()
    this.buildWeepingSakuraTree()
    this.buildDriftingPetals(ctx.quality)
    this.buildFireflies(ctx.quality)
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight('#5c7eb2', '#151922', 0.36)
    this.scene.add(hemi)

    // Primary silver-blue moonlight from upper-left rear casting crisp rim highlights
    const moonKey = new THREE.DirectionalLight('#9dc2f5', 0.92)
    moonKey.position.set(-4.5, 9.2, -10.5)
    this.scene.add(moonKey)

    // Gentle front-right cool fill so sculpted basalt facets & moss caps remain readable
    const frontRim = new THREE.DirectionalLight('#4a6694', 0.34)
    frontRim.position.set(5.5, 3.8, 7.5)
    this.scene.add(frontRim)
  }

  private buildNightSkyMoonAndMountains(): void {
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

    // Luminous cratered Moon positioned cleanly in upper-left sky above temple roof
    const moonMat = new THREE.ShaderMaterial({
      vertexShader: MOON_VERTEX_SHADER,
      fragmentShader: MOON_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      fog: false,
    })
    const moonDisc = new THREE.Mesh(new THREE.PlaneGeometry(2.35, 2.35), moonMat)
    moonDisc.position.set(-3.4, 4.35, -24)
    this.scene.add(moonDisc)

    const moonHaloTex = createRadialGlowTexture(
      [
        [0, 'rgba(215, 232, 255, 0.55)'],
        [0.24, 'rgba(155, 192, 245, 0.22)'],
        [0.60, 'rgba(90, 132, 198, 0.06)'],
        [1, 'rgba(60, 90, 145, 0)'],
      ],
      256,
    )
    const moonHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: moonHaloTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        opacity: 0.72,
        fog: false,
      }),
    )
    moonHalo.position.set(-3.4, 4.35, -24.2)
    moonHalo.scale.set(7.6, 7.6, 1)
    this.scene.add(moonHalo)

    // Drifting translucent moonlit night clouds
    const cloudTex = createCloudPuffTexture(77, 256)
    const cloudSpecs = [
      { x: -6.5, y: 4.5, z: -20, w: 7.5, h: 2.0, speed: 0.11, opacity: 0.14 },
      { x: -1.8, y: 3.9, z: -19, w: 6.4, h: 1.8, speed: 0.08, opacity: 0.12 },
      { x: 4.2, y: 4.4, z: -21, w: 8.0, h: 2.2, speed: 0.09, opacity: 0.13 },
      { x: 8.5, y: 3.7, z: -18, w: 6.2, h: 1.7, speed: 0.12, opacity: 0.10 },
    ]
    for (let i = 0; i < cloudSpecs.length; i++) {
      const s = cloudSpecs[i]
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        color: '#88a8d8',
        transparent: true,
        opacity: s.opacity,
        depthWrite: false,
        fog: false,
      })
      const sprite = new THREE.Sprite(mat)
      sprite.position.set(s.x, s.y, s.z)
      sprite.scale.set(s.w, s.h, 1)
      this.scene.add(sprite)
      this.cloudWisps.push({
        sprite,
        baseX: s.x,
        speed: s.speed,
        phase: i * 1.4,
        baseOpacity: s.opacity,
      })
    }

    // Layered misty Kyoto mountains behind temple & bamboo fence
    const mountainLayers = [
      { z: -22, width: 46, baseY: 2.3, amp: 2.2, seed: 2.1, baseCol: '#121b2e', mistCol: '#1c2b46', mistH: 3.2 },
      { z: -15, width: 38, baseY: 1.6, amp: 1.6, seed: 5.4, baseCol: '#0d1422', mistCol: '#162238', mistH: 2.4 },
    ]
    for (const m of mountainLayers) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uBaseColor: { value: new THREE.Color(m.baseCol) },
          uMistColor: { value: new THREE.Color(m.mistCol) },
          uMistHeight: { value: m.mistH },
        },
        vertexShader: RIDGE_VERTEX_SHADER,
        fragmentShader: RIDGE_FRAGMENT_SHADER,
        fog: false,
      })
      const mesh = new THREE.Mesh(
        createMountainRidgeGeometry(m.width, 120, m.baseY, m.amp, m.seed),
        mat,
      )
      mesh.position.set(0, 0.2, m.z)
      this.scene.add(mesh)
    }
  }

  private buildKyotoTempleAndBambooFence(): void {
    const woodTex = createEngawaWoodTexture()
    const cedarMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      color: '#322218',
      roughness: 0.78,
      metalness: 0.04,
      envMapIntensity: 0.14,
    })
    const darkTimberMat = new THREE.MeshStandardMaterial({
      color: '#1f1610',
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })
    const foundationStoneMat = new THREE.MeshStandardMaterial({
      color: '#2c323d',
      roughness: 0.86,
      metalness: 0.05,
      envMapIntensity: 0.16,
    })
    const kawaraTileMat = new THREE.MeshStandardMaterial({
      color: '#1e2430',
      roughness: 0.62,
      metalness: 0.18,
      envMapIntensity: 0.22,
    })

    const templeGroup = new THREE.Group()

    // Raised stone plinths & engawa veranda deck (x = -7.0 .. +1.2, z = -5.1 .. -6.3)
    const deck = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.12, 1.35), cedarMat)
    deck.position.set(-2.9, 0.34, -5.65)
    templeGroup.add(deck)

    // Foundation stone blocks & kutsunugi step stone leading onto engawa
    for (let x = -6.6; x <= 0.8; x += 1.85) {
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.32), foundationStoneMat)
      plinth.position.set(x, 0.14, -5.12)
      templeGroup.add(plinth)

      const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.98, 0.14), darkTimberMat)
      post.position.set(x, 1.36, -5.12)
      templeGroup.add(post)
    }

    const stepStone = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.16, 0.56), foundationStoneMat)
    stepStone.position.set(-2.9, 0.08, -4.82)
    templeGroup.add(stepStone)

    // Glowing Shoji sliding paper screens with kumiko lattice
    this.shojiMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFlicker: { value: 1.0 },
        uIsBreak: { value: 0 },
      },
      vertexShader: SHOJI_VERTEX_SHADER,
      fragmentShader: SHOJI_FRAGMENT_SHADER,
    })
    const shojiWall = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.95), this.shojiMaterial)
    shojiWall.position.set(-2.9, 1.38, -6.08)
    templeGroup.add(shojiWall)

    // Overhead lintel beam + subtle exposed rafters (taruki) under eave
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.14, 0.24), darkTimberMat)
    lintel.position.set(-2.9, 2.34, -5.12)
    templeGroup.add(lintel)

    for (let x = -6.9; x <= 1.1; x += 0.48) {
      const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 1.85), darkTimberMat)
      rafter.rotation.x = 0.26
      rafter.position.set(x, 2.52, -5.35)
      templeGroup.add(rafter)
    }

    // Sweeping curved Kawara tiled roof eave
    const roofSlope = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.11, 2.15), kawaraTileMat)
    roofSlope.rotation.x = 0.28
    roofSlope.position.set(-2.9, 2.66, -5.42)
    templeGroup.add(roofSlope)

    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.16, 0.22), kawaraTileMat)
    ridgeBeam.position.set(-2.9, 2.98, -6.32)
    templeGroup.add(ridgeBeam)

    // Sculpted semicylindrical kawara roof tile ribs along the front eave
    const tileRibGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.16, 8)
    tileRibGeo.rotateX(Math.PI / 2 + 0.28)
    const ribCount = 28
    const tileRibs = new THREE.InstancedMesh(tileRibGeo, kawaraTileMat, ribCount)
    for (let i = 0; i < ribCount; i++) {
      const rx = -7.25 + (i / (ribCount - 1)) * 8.7
      this.dummy.position.set(rx, 2.71, -5.42)
      this.dummy.rotation.set(0, 0, 0)
      this.dummy.scale.set(1, 1, 1)
      this.dummy.updateMatrix()
      tileRibs.setMatrixAt(i, this.dummy.matrix)
    }
    tileRibs.instanceMatrix.needsUpdate = true
    templeGroup.add(tileRibs)

    // Warm PointLight washing the engawa veranda & rear stones
    this.shojiLight = new THREE.PointLight('#ff9a40', 2.2, 8.5, 1.7)
    this.shojiLight.position.set(-2.9, 1.35, -4.65)
    templeGroup.add(this.shojiLight)

    // Tiny stone incense burner (koro) on engawa corner + slow-curling GLSL smoke ribbon
    const burner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.072, 0.11, 12),
      foundationStoneMat,
    )
    burner.position.set(0.68, 0.455, -5.24)
    templeGroup.add(burner)

    const ember = new THREE.Mesh(
      new THREE.SphereGeometry(0.015, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#ff7028' }),
    )
    ember.position.set(0.68, 0.525, -5.24)
    templeGroup.add(ember)

    this.incenseMaterial = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: INCENSE_VERTEX_SHADER,
      fragmentShader: INCENSE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const smokeGeo = new THREE.PlaneGeometry(0.22, 1.75, 1, 28)
    smokeGeo.translate(0, 0.875, 0)
    const smokeMesh = new THREE.Mesh(smokeGeo, this.incenseMaterial)
    smokeMesh.position.set(0.68, 0.52, -5.24)
    smokeMesh.renderOrder = 6
    templeGroup.add(smokeMesh)

    this.scene.add(templeGroup)

    // Woven bamboo Takegaki garden fence along rear-right & right perimeter
    const bambooTex = createBambooFenceTexture()
    const fencePanelMat = new THREE.MeshStandardMaterial({
      map: bambooTex,
      color: '#5a613c',
      roughness: 0.76,
      metalness: 0.02,
      envMapIntensity: 0.14,
    })
    const bambooRailMat = new THREE.MeshStandardMaterial({
      color: '#4b5232',
      roughness: 0.65,
      metalness: 0.03,
      envMapIntensity: 0.16,
    })
    const cordMat = new THREE.MeshStandardMaterial({
      color: '#111114',
      roughness: 0.92,
    })

    const fenceGroup = new THREE.Group()
    // Rear-right fence segment (x = 1.35 .. 7.1, z = -5.55)
    const rearFence = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.55, 0.08), fencePanelMat)
    rearFence.position.set(4.25, 0.82, -5.55)
    fenceGroup.add(rearFence)

    // Split-bamboo top rail & horizontal cross-bars
    const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 5.95, 10), bambooRailMat)
    topCap.rotation.z = Math.PI / 2
    topCap.position.set(4.25, 1.62, -5.55)
    fenceGroup.add(topCap)

    for (const ry of [0.55, 1.15]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 5.85, 8), bambooRailMat)
      rail.rotation.z = Math.PI / 2
      rail.position.set(4.25, ry, -5.49)
      fenceGroup.add(rail)
    }

    for (let px = 1.45; px <= 7.05; px += 1.4) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 1.72, 10), bambooRailMat)
      post.position.set(px, 0.86, -5.48)
      fenceGroup.add(post)

      for (const ry of [0.55, 1.15]) {
        const tie = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.08), cordMat)
        tie.position.set(px, ry, -5.47)
        fenceGroup.add(tie)
      }
    }

    // Side bamboo fence running along right edge (x = 7.15, z = -5.5 .. +5.2)
    const sideFence = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.45, 10.7), fencePanelMat)
    sideFence.position.set(7.15, 0.78, -0.15)
    fenceGroup.add(sideFence)

    const sideCap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 10.8, 10), bambooRailMat)
    sideCap.rotation.x = Math.PI / 2
    sideCap.position.set(7.15, 1.52, -0.15)
    fenceGroup.add(sideCap)

    this.scene.add(fenceGroup)
  }

  private buildCourtyardEnclosureAndSteppingStones(): void {
    const charredWoodMat = new THREE.MeshStandardMaterial({
      color: '#221a15',
      roughness: 0.84,
      metalness: 0.04,
      envMapIntensity: 0.12,
    })
    const slateBorderMat = new THREE.MeshStandardMaterial({
      color: '#242934',
      roughness: 0.82,
      metalness: 0.06,
      envMapIntensity: 0.16,
    })

    const outerApron = new THREE.Mesh(
      new THREE.PlaneGeometry(42, 42),
      new THREE.MeshStandardMaterial({
        color: '#11151e',
        roughness: 0.90,
        envMapIntensity: 0.08,
      }),
    )
    outerApron.rotation.x = -Math.PI / 2
    outerApron.position.y = -0.08
    this.scene.add(outerApron)

    // Raised timber & stone garden border curbing framing raked karesansui sand
    const borders: Array<[number, number, number, number, number, number]> = [
      [0, 0.06, -5.05, 14.2, 0.18, 0.24],
      [0, 0.06, 5.35, 14.4, 0.18, 0.26],
      [-7.05, 0.06, 0.15, 0.26, 0.18, 10.6],
      [7.05, 0.06, 0.15, 0.26, 0.18, 10.6],
    ]
    for (const [x, y, z, w, h, d] of borders) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), charredWoodMat)
      beam.position.set(x, y, z)
      this.scene.add(beam)
    }

    // Textured moonlit Tobi-ishi stepping stones with mossy edges
    const stepMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.05,
      envMapIntensity: 0.18,
    })
    const stepPositions: Array<[number, number, number, number]> = [
      [-4.1, 0.02, 3.45, 0.45],
      [-3.3, 0.02, 2.55, 0.42],
      [-2.45, 0.02, 1.72, 0.39],
      [-3.25, 0.02, -3.75, 0.38],
    ]
    for (let i = 0; i < stepPositions.length; i++) {
      const [sx, sy, sz, rad] = stepPositions[i]
      const geo = createSculptedMossyBasalt(rad * 1.22, 0.11, rad * 0.92, i * 2.17 + 1.5)
      const stone = new THREE.Mesh(geo, stepMat)
      stone.position.set(sx, sy, sz)
      stone.rotation.y = 0.3 * (i + 1)
      this.scene.add(stone)
    }

    // Subtle stone curbing accent near foreground edge
    const edgeAccent = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.04, 0.08), slateBorderMat)
    edgeAccent.position.set(0, 0.16, 5.26)
    this.scene.add(edgeAccent)
  }

  private buildRakedSandAndPond(): void {
    this.sandMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLanternPos: { value: this.lanternPos.clone() },
        uLanternIntensity: { value: 1.0 },
        uShojiPos: { value: new THREE.Vector3(-2.9, 1.35, -5.2) },
        uProgress: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: RAKED_SAND_VERTEX_SHADER,
      fragmentShader: RAKED_SAND_FRAGMENT_SHADER,
    })

    const sandGeo = new THREE.PlaneGeometry(14.0, 10.4, 1, 1)
    sandGeo.rotateX(-Math.PI / 2)
    const sand = new THREE.Mesh(sandGeo, this.sandMaterial)
    sand.position.set(0, 0, 0.15)
    this.scene.add(sand)

    // Sculpted dark pond basin floor underneath water so Koi fish have deep backdrop
    const basinGeo = new THREE.CircleGeometry(1.0, 48)
    basinGeo.rotateX(-Math.PI / 2)
    basinGeo.scale(2.04, 1, 1.54)
    const basin = new THREE.Mesh(
      basinGeo,
      new THREE.MeshStandardMaterial({
        color: '#09101a',
        roughness: 0.92,
        envMapIntensity: 0.06,
      }),
    )
    basin.position.set(2.05, -0.26, 0.45)
    this.scene.add(basin)

    // Translucent reflective mirror pond surface
    this.pondMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStrikePhase: { value: 0 },
        uLanternPos: { value: this.lanternPos.clone() },
        uLanternIntensity: { value: 1.0 },
        uProgress: { value: 0 },
        uIsBreak: { value: 0 },
        uAudioEnergy: { value: 0 },
      },
      vertexShader: POND_VERTEX_SHADER,
      fragmentShader: POND_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    })

    const pondGeo = new THREE.CircleGeometry(1.0, 64)
    pondGeo.rotateX(-Math.PI / 2)
    pondGeo.scale(2.04, 1, 1.54)
    const pond = new THREE.Mesh(pondGeo, this.pondMaterial)
    pond.position.set(2.05, -0.012, 0.45)
    pond.renderOrder = 3
    this.scene.add(pond)

    // Rim-lit mossy river stones lining pond border
    const pebbleMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 0.18,
    })
    const pebbleCount = 22
    for (let i = 0; i < pebbleCount; i++) {
      const angle = (i / pebbleCount) * Math.PI * 2
      const rx = 1.98 + Math.sin(i * 2.7) * 0.06
      const rz = 1.48 + Math.cos(i * 1.9) * 0.05
      const px = 2.05 + Math.cos(angle) * rx
      const pz = 0.45 + Math.sin(angle) * rz
      const size = 0.17 + ((i * 7) % 5) * 0.032
      const geo = createSculptedMossyBasalt(size * 1.32, size * 0.68, size * 1.06, i * 1.73)
      const stone = new THREE.Mesh(geo, pebbleMat)
      stone.position.set(px, size * 0.09, pz)
      stone.rotation.y = angle + i * 0.4
      this.scene.add(stone)
    }
  }

  private buildKoiFishAndWaterLilies(): void {
    const bodyGeo = createKoiBodyGeometry()
    const tailFinGeo = new THREE.PlaneGeometry(0.02, 0.11)
    tailFinGeo.rotateY(Math.PI / 2)
    const pectFinGeo = new THREE.PlaneGeometry(0.085, 0.045)
    pectFinGeo.rotateX(-Math.PI / 2)

    const koiSpecs = [
      { cx: 1.95, cz: 0.45, rx: 1.05, rz: 0.62, speed: 0.34, phase: 0.0, variant: 0.0, scale: 1.1 },
      { cx: 2.15, cz: 0.42, rx: 0.78, rz: 0.52, speed: -0.29, phase: 1.9, variant: 1.0, scale: 0.95 },
      { cx: 1.75, cz: 0.55, rx: 0.68, rz: 0.44, speed: 0.38, phase: 3.4, variant: 0.0, scale: 0.88 },
      { cx: 2.25, cz: 0.38, rx: 0.95, rz: 0.58, speed: 0.26, phase: 4.8, variant: 1.0, scale: 1.02 },
      { cx: 2.05, cz: 0.52, rx: 0.55, rz: 0.36, speed: -0.36, phase: 2.6, variant: 0.0, scale: 0.82 },
    ]

    for (let i = 0; i < koiSpecs.length; i++) {
      const sp = koiSpecs[i]
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uSwimSpeed: { value: 6.2 + i * 0.6 },
          uSwimPhase: { value: sp.phase },
          uVariant: { value: sp.variant },
          uSeed: { value: i * 3.17 + 1.1 },
        },
        vertexShader: KOI_VERTEX_SHADER,
        fragmentShader: KOI_FRAGMENT_SHADER,
        side: THREE.DoubleSide,
      })

      const group = new THREE.Group()
      const body = new THREE.Mesh(bodyGeo, mat)
      group.add(body)

      const tail = new THREE.Mesh(tailFinGeo, mat)
      tail.position.set(0, 0, -0.21)
      group.add(tail)

      const finL = new THREE.Mesh(pectFinGeo, mat)
      finL.position.set(-0.045, -0.005, 0.05)
      finL.rotation.y = 0.45
      group.add(finL)

      const finR = new THREE.Mesh(pectFinGeo, mat)
      finR.position.set(0.045, -0.005, 0.05)
      finR.rotation.y = -0.45
      group.add(finR)

      group.scale.setScalar(sp.scale)
      const depthY = -0.11 - (i % 3) * 0.025
      const initX = sp.cx + Math.cos(sp.phase) * sp.rx
      const initZ = sp.cz + Math.sin(sp.phase) * sp.rz
      group.position.set(initX, depthY, initZ)
      group.renderOrder = 2
      this.scene.add(group)

      this.koiAgents.push({
        group,
        material: mat,
        centerX: sp.cx,
        centerZ: sp.cz,
        radiusX: sp.rx,
        radiusZ: sp.rz,
        speed: sp.speed,
        phase: sp.phase,
        depthY,
        prevX: initX,
        prevZ: initZ,
      })
    }

    // Floating notched Water-Lily Pads
    const padMat = new THREE.MeshStandardMaterial({
      color: '#294c2c',
      roughness: 0.62,
      metalness: 0.02,
      envMapIntensity: 0.16,
      side: THREE.DoubleSide,
    })
    const padGeo = new THREE.CircleGeometry(1, 20, 0.18, Math.PI * 2 - 0.36)
    padGeo.rotateX(-Math.PI / 2)

    const padSpecs: Array<[number, number, number, number]> = [
      [1.05, 0.95, 0.21, 0.4],
      [1.32, 1.18, 0.17, 1.7],
      [0.85, 0.58, 0.16, 2.5],
      [3.12, 0.92, 0.22, -0.8],
      [2.88, 1.15, 0.16, -2.1],
      [2.65, -0.58, 0.18, 1.1],
      [1.48, -0.45, 0.15, 3.0],
    ]
    for (const [px, pz, rad, rot] of padSpecs) {
      const pad = new THREE.Mesh(padGeo, padMat)
      pad.position.set(px, -0.004, pz)
      pad.scale.setScalar(rad)
      pad.rotation.y = rot
      pad.renderOrder = 4
      this.scene.add(pad)
    }

    // 2 Delicate glowing pale-pink / ivory Lotus Blossoms resting on lily pads
    const lotusCoords: Array<[number, number]> = [
      [1.05, 0.95],
      [3.12, 0.92],
    ]
    const lotusPetalGeo = new THREE.ConeGeometry(0.032, 0.09, 5)
    lotusPetalGeo.translate(0, 0.045, 0)
    const lotusMat = new THREE.MeshStandardMaterial({
      color: '#f5cedc',
      emissive: '#a65070',
      emissiveIntensity: 0.18,
      roughness: 0.55,
      envMapIntensity: 0.15,
    })
    const stamenMat = new THREE.MeshBasicMaterial({ color: '#ffd984' })

    for (const [lx, lz] of lotusCoords) {
      const lotus = new THREE.Group()
      for (let ring = 0; ring < 2; ring++) {
        const count = ring === 0 ? 7 : 5
        const tilt = ring === 0 ? 0.95 : 0.48
        for (let p = 0; p < count; p++) {
          const ang = (p / count) * Math.PI * 2 + ring * 0.35
          const petal = new THREE.Mesh(lotusPetalGeo, lotusMat)
          petal.rotation.y = ang
          petal.rotation.x = tilt
          petal.scale.setScalar(ring === 0 ? 1.0 : 0.78)
          petal.renderOrder = 4
          lotus.add(petal)
        }
      }
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), stamenMat)
      core.position.y = 0.028
      core.renderOrder = 4
      lotus.add(core)

      lotus.position.set(lx, 0.002, lz)
      this.scene.add(lotus)
      this.lotusMeshes.push(lotus)
    }
  }

  private buildBasaltZenStones(): void {
    const stoneMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.05,
      envMapIntensity: 0.18,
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
      const geo = createSculptedMossyBasalt(s.scale[0], s.scale[1], s.scale[2], s.seed)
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
      color: '#343a46',
      roughness: 0.84,
      metalness: 0.06,
      envMapIntensity: 0.20,
    })
    const mossCapMat = new THREE.MeshStandardMaterial({
      color: '#284a29',
      roughness: 0.90,
      envMapIntensity: 0.12,
    })

    // Stepped hexagonal plinth & lotus pedestal base
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 6), graniteMat)
    plinth.position.y = 0.07
    group.add(plinth)

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.56, 8), graniteMat)
    shaft.position.y = 0.42
    group.add(shaft)

    const platform = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.20, 0.14, 6), graniteMat)
    platform.position.y = 0.77
    group.add(platform)

    // Hexagonal carved lattice firebox (6 corner pillars + horizontal window bars)
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.34, 0.046), graniteMat)
      pillar.position.set(Math.cos(ang) * 0.18, 1.01, Math.sin(ang) * 0.18)
      pillar.rotation.y = -ang
      group.add(pillar)
    }
    const latticeRing = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.03, 6, 1, true), graniteMat)
    latticeRing.position.y = 1.01
    group.add(latticeRing)

    // Curved upturned pagoda roof (kasa) + subtle moss patch
    const roofPoints = [
      new THREE.Vector2(0.50, 0.02),
      new THREE.Vector2(0.42, 0.045),
      new THREE.Vector2(0.28, 0.115),
      new THREE.Vector2(0.14, 0.205),
      new THREE.Vector2(0.07, 0.245),
    ]
    const roof = new THREE.Mesh(new THREE.LatheGeometry(roofPoints, 6), graniteMat)
    roof.position.y = 1.18
    group.add(roof)

    const roofMoss = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), mossCapMat)
    roofMoss.scale.set(1.4, 0.22, 1.1)
    roofMoss.position.set(0.15, 1.32, 0.10)
    group.add(roofMoss)

    const finialBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 0.05, 6), graniteMat)
    finialBase.position.y = 1.44
    group.add(finialBase)

    const finialOrb = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), graniteMat)
    finialOrb.scale.set(1, 1.35, 1)
    finialOrb.position.y = 1.52
    group.add(finialOrb)

    // Warm glowing paper core & candle flame inside firebox
    const paperCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.26, 6),
      new THREE.MeshBasicMaterial({
        color: '#ffb65c',
        transparent: true,
        opacity: 0.72,
      }),
    )
    paperCore.position.y = 1.01
    group.add(paperCore)

    this.lanternFlameMat = new THREE.MeshBasicMaterial({
      color: '#ff9a38',
      toneMapped: false,
    })
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 12), this.lanternFlameMat)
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
    this.lanternHalo.scale.set(1.12, 1.12, 1)
    this.lanternHalo.renderOrder = 4
    group.add(this.lanternHalo)

    this.lanternLight = new THREE.PointLight('#ff9438', 3.0, 10.5, 1.65)
    this.lanternLight.position.y = 1.02
    group.add(this.lanternLight)

    this.scene.add(group)
  }

  private buildTsukubaiAndShishiOdoshi(): void {
    const bambooMat = new THREE.MeshStandardMaterial({
      color: '#465a34',
      roughness: 0.62,
      metalness: 0.04,
      envMapIntensity: 0.16,
    })
    const stoneBasinMat = new THREE.MeshStandardMaterial({
      color: '#2c323d',
      roughness: 0.82,
      metalness: 0.06,
      envMapIntensity: 0.18,
    })

    const group = new THREE.Group()
    group.position.set(3.25, 0, -0.58)

    // Carved stone Tsukubai water basin beside the spout
    const basinPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.28, 0.14),
      new THREE.Vector2(0.26, 0.26),
      new THREE.Vector2(0.18, 0.26),
      new THREE.Vector2(0.16, 0.14),
      new THREE.Vector2(0.0, 0.14),
    ]
    const tsukubai = new THREE.Mesh(new THREE.LatheGeometry(basinPts, 16), stoneBasinMat)
    tsukubai.position.set(0.24, 0.0, -0.18)
    group.add(tsukubai)

    const basinWater = new THREE.Mesh(
      new THREE.CircleGeometry(0.17, 16),
      new THREE.MeshStandardMaterial({
        color: '#102236',
        roughness: 0.12,
        metalness: 0.25,
        envMapIntensity: 0.5,
      }),
    )
    basinWater.rotation.x = -Math.PI / 2
    basinWater.position.set(0.24, 0.21, -0.18)
    group.add(basinWater)

    // Tall bamboo feeder stand pouring continuous water stream
    const feederPost = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.040, 0.92, 12), bambooMat)
    feederPost.position.set(0.24, 0.46, -0.18)
    group.add(feederPost)

    const feederSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.46, 10), bambooMat)
    feederSpout.rotation.z = 1.28
    feederSpout.rotation.y = -0.56
    feederSpout.position.set(0.08, 0.80, -0.06)
    group.add(feederSpout)

    // Continuous shimmering water stream pouring from feeder spout onto rocking arm
    const streamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.011, 0.28, 8),
      new THREE.MeshBasicMaterial({
        color: '#9ec8f5',
        transparent: true,
        opacity: 0.55,
      }),
    )
    streamMesh.position.set(-0.07, 0.62, 0.05)
    streamMesh.renderOrder = 4
    group.add(streamMesh)

    // Twin upright bamboo fulcrum posts
    const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.56, 12), bambooMat)
    postL.position.set(-0.1, 0.28, 0)
    group.add(postL)

    const postR = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.034, 0.56, 12), bambooMat)
    postR.position.set(0.1, 0.28, 0)
    group.add(postR)

    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.26, 10), bambooMat)
    crossbar.rotation.z = Math.PI / 2
    crossbar.position.set(0, 0.44, 0)
    group.add(crossbar)

    // Rocking Shishi-odoshi bamboo arm pivoted on crossbar
    this.shishiArmPivot = new THREE.Group()
    this.shishiArmPivot.position.set(0, 0.44, 0)
    this.shishiArmPivot.rotation.y = -0.56

    const armTube = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.74, 12), bambooMat)
    armTube.rotation.z = Math.PI / 2
    armTube.position.set(0.14, 0, 0) // extends forward toward (-X, +Z) pond drop point
    this.shishiArmPivot.add(armTube)

    group.add(this.shishiArmPivot)
    this.scene.add(group)
  }

  private buildWeepingSakuraTree(): void {
    this.sakuraGroup = new THREE.Group()

    const barkMat = new THREE.MeshStandardMaterial({
      color: '#22191e',
      roughness: 0.90,
      metalness: 0.02,
      envMapIntensity: 0.12,
    })

    const branchPaths: Array<{ points: THREE.Vector3[]; radius: number }> = [
      {
        // Main sweeping gnarled sakura trunk & primary arching bough
        points: [
          new THREE.Vector3(5.6, -0.1, -3.1),
          new THREE.Vector3(4.85, 1.75, -2.35),
          new THREE.Vector3(3.75, 2.85, -1.55),
          new THREE.Vector3(2.25, 3.05, -0.88),
          new THREE.Vector3(0.90, 2.72, -0.42),
        ],
        radius: 0.145,
      },
      {
        // Upper crown fork
        points: [
          new THREE.Vector3(3.75, 2.85, -1.55),
          new THREE.Vector3(3.15, 3.45, -1.15),
          new THREE.Vector3(2.10, 3.72, -0.75),
        ],
        radius: 0.070,
      },
      {
        // Lower weeping spray draping gently toward pond
        points: [
          new THREE.Vector3(3.15, 2.98, -1.2),
          new THREE.Vector3(2.52, 2.48, -0.65),
          new THREE.Vector3(1.88, 2.02, -0.25),
        ],
        radius: 0.052,
      },
      {
        // Right accent weeping limb
        points: [
          new THREE.Vector3(4.45, 2.38, -1.95),
          new THREE.Vector3(4.05, 3.05, -1.55),
          new THREE.Vector3(3.55, 3.42, -1.25),
          new THREE.Vector3(3.15, 2.68, -0.95),
        ],
        radius: 0.052,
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
        const taper = THREE.MathUtils.lerp(1.0, 0.28, t)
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

    // Layered multi-tone blossom clusters (soft rose, blush pink, ivory highlights — zero harsh bloom)
    const blossomGeo = new THREE.DodecahedronGeometry(0.068, 0)
    const blossomMat = new THREE.MeshStandardMaterial({
      color: '#e5b2c6',
      emissive: '#642442',
      emissiveIntensity: 0.11,
      roughness: 0.76,
      metalness: 0.0,
      envMapIntensity: 0.14,
    })

    const blossomCount = 175
    const blossoms = new THREE.InstancedMesh(blossomGeo, blossomMat, blossomCount)
    blossoms.instanceMatrix.setUsage(THREE.DynamicDrawUsage)

    const palette = [
      new THREE.Color('#c86d90'), // soft rose
      new THREE.Color('#e39ab6'), // blush pink
      new THREE.Color('#f2d6e3'), // moonlit ivory-pink
    ]

    for (let i = 0; i < blossomCount; i++) {
      const curve = tipCurves[i % tipCurves.length]
      const t = 0.34 + ((i * 0.6180339) % 0.65)
      const pt = curve.getPointAt(t)
      const r1 = Math.sin(i * 19.31) * 0.32
      const r2 = Math.cos(i * 27.17) * 0.24 - 0.05
      const r3 = Math.sin(i * 41.73) * 0.26

      const basePos = new THREE.Vector3(pt.x + r1, pt.y + r2 * 0.75 + 0.02, pt.z + r3)
      const euler = new THREE.Euler(r1 * 2, r2 * 3, r3 * 2)
      const quat = new THREE.Quaternion().setFromEuler(euler)
      const scale = 0.56 + ((i * 13) % 9) * 0.072

      this.blossomAnchors.push({ basePos, quat, scale, phase: i * 0.41 })
      this.dummy.position.copy(basePos)
      this.dummy.quaternion.copy(quat)
      this.dummy.scale.set(scale, scale * 0.74, scale)
      this.dummy.updateMatrix()
      blossoms.setMatrixAt(i, this.dummy.matrix)
      blossoms.setColorAt(i, palette[i % palette.length])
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
      color: '#d888a8',
      emissive: '#591e3a',
      emissiveIntensity: 0.09,
      roughness: 0.72,
      side: THREE.DoubleSide,
      envMapIntensity: 0.12,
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

      this.tmpColor.setHSL(0.935 + (i % 4) * 0.012, 0.58, 0.65 + (i % 3) * 0.05)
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

    // Shishi-odoshi 4.5s fill -> tip -> strike -> bounce cycle
    const cycleT = (elapsed * 0.22) % 1
    const strikePhase = (cycleT - 0.72 + 1.0) % 1.0
    if (this.shishiArmPivot) {
      let tilt = 0.28
      if (cycleT < 0.65) {
        // Slowly filling with water, tilting gradually forward
        tilt = THREE.MathUtils.lerp(0.28, -0.05, cycleT / 0.65)
      } else if (cycleT < 0.74) {
        // Tipping sharply downward onto pond strike
        const k = (cycleT - 0.65) / 0.09
        tilt = THREE.MathUtils.lerp(-0.05, -0.58, k * k)
      } else {
        // Snapping back with gentle damped bounce
        const k = (cycleT - 0.74) / 0.26
        const bounce = Math.exp(-k * 5.5) * Math.sin(k * 16.0) * 0.16
        tilt = THREE.MathUtils.lerp(-0.58, 0.28, Math.min(1, k * 1.4)) + bounce
      }
      this.shishiArmPivot.rotation.z = tilt
    }

    if (this.skyMaterial) {
      this.skyMaterial.uniforms.uTime.value = elapsed
      this.skyMaterial.uniforms.uProgress.value = p
      this.skyMaterial.uniforms.uIsBreak.value = isBreakMix
    }

    if (this.shojiMaterial) {
      this.shojiMaterial.uniforms.uTime.value = elapsed
      this.shojiMaterial.uniforms.uFlicker.value = 0.94 + 0.06 * Math.sin(elapsed * 4.1)
      this.shojiMaterial.uniforms.uIsBreak.value = isBreakMix
    }

    if (this.incenseMaterial) {
      this.incenseMaterial.uniforms.uTime.value = elapsed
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
      this.pondMaterial.uniforms.uStrikePhase.value = strikePhase
      this.pondMaterial.uniforms.uLanternIntensity.value = flicker
      this.pondMaterial.uniforms.uProgress.value = p
      this.pondMaterial.uniforms.uIsBreak.value = isBreakMix
      this.pondMaterial.uniforms.uAudioEnergy.value = state.audioEnergy
    }

    if (this.shojiLight) {
      this.shojiLight.intensity = 2.1 * (0.95 + 0.05 * Math.sin(elapsed * 3.8))
    }

    if (this.lanternLight) {
      this.lanternLight.intensity = 2.95 * flicker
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

    // Drifting moonlit clouds
    for (const c of this.cloudWisps) {
      const span = 22
      const offset = ((elapsed * c.speed + c.phase * 2.7) % span + span) % span
      c.sprite.position.x = c.baseX + (offset - span * 0.5)
      c.sprite.material.opacity = c.baseOpacity * (0.85 + 0.15 * Math.sin(elapsed * 0.3 + c.phase))
    }

    // Articulated swimming Koi fish gliding beneath pond ripples
    for (const koi of this.koiAgents) {
      const angle = elapsed * koi.speed + koi.phase
      const nx = koi.centerX + Math.cos(angle) * koi.radiusX
      const nz = koi.centerZ + Math.sin(angle) * koi.radiusZ
      const dx = nx - koi.prevX
      const dz = nz - koi.prevZ
      if (dx * dx + dz * dz > 1e-10) {
        koi.group.rotation.y = Math.atan2(dx, dz)
      }
      koi.group.position.set(nx, koi.depthY + Math.sin(elapsed * 0.9 + koi.phase) * 0.012, nz)
      koi.prevX = nx
      koi.prevZ = nz
      koi.material.uniforms.uTime.value = elapsed
    }

    // Gentle lotus blossom bobbing
    for (let i = 0; i < this.lotusMeshes.length; i++) {
      this.lotusMeshes[i].position.y = 0.002 + Math.sin(elapsed * 1.4 + i * 2.1) * 0.004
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
        this.dummy.scale.set(breathe, breathe * 0.74, breathe)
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
    this.shojiMaterial = null
    this.incenseMaterial = null
    this.lanternLight = null
    this.lanternFlameMat = null
    this.lanternHalo = null
    this.shojiLight = null
    this.shishiArmPivot = null
    this.cloudWisps = []
    this.koiAgents = []
    this.lotusMeshes = []
    this.sakuraGroup = null
    this.blossomMesh = null
    this.blossomAnchors = []
    this.petalMesh = null
    this.petalSeeds = []
    this.fireflyMesh = null
    this.fireflySeeds = []
  }
}
