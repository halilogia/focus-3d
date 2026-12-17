import * as THREE from 'three'
import type { EngineStateSnapshot, QualityTier, SceneId } from '../types'

export interface SceneInitContext {
  renderer: THREE.WebGLRenderer
  quality: Exclude<QualityTier, 'auto'>
  width: number
  height: number
}

export interface SceneCameraDefaults {
  position: [number, number, number]
  target: [number, number, number]
  fov: number
  near?: number
  far?: number
  parallaxStrength?: number
  enableOrbit?: boolean
  minDistance?: number
  maxDistance?: number
  minPolarAngle?: number
  maxPolarAngle?: number
}

export interface ScenePostConfig {
  bloomStrength: number
  bloomRadius: number
  bloomThreshold: number
  vignetteIntensity: number
  exposure: number
}

export interface FocusScene {
  readonly id: SceneId
  readonly scene: THREE.Scene
  readonly cameraDefaults: SceneCameraDefaults
  readonly postConfig: ScenePostConfig
  init(ctx: SceneInitContext): void
  update(elapsed: number, delta: number, state: EngineStateSnapshot): void
  resize(width: number, height: number): void
  dispose(): void
}
