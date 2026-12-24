import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import type { EngineStateSnapshot, QualityTier, SceneId } from '../types'
import { createFocusScene } from './scenes'
import type { FocusScene } from './types'
import { CinematicPostShader } from './utils/shaders'

interface FocusDebugBridge {
  setScene: (id: SceneId) => void
  setState: (partial: Partial<EngineStateSnapshot>) => void
  getSceneId: () => SceneId
  getState: () => EngineStateSnapshot
}

declare global {
  interface Window {
    __FOCUS_DEBUG__?: FocusDebugBridge
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

function resolveQuality(quality: QualityTier): Exclude<QualityTier, 'auto'> {
  if (quality === 'high' || quality === 'balanced') {
    return quality
  }
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4
  return cores >= 6 ? 'high' : 'balanced'
}

function computePixelRatio(quality: QualityTier): number {
  const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
  if (quality === 'high') {
    return Math.min(nativeDpr, 2)
  }
  if (quality === 'balanced') {
    return Math.min(nativeDpr, 1.5)
  }
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4
  const cap = cores >= 6 ? 1.75 : 1.5
  return Math.min(nativeDpr, cap)
}

export class FocusEngine {
  private readonly container: HTMLElement
  private readonly renderer: THREE.WebGLRenderer
  private readonly composer: EffectComposer
  private readonly renderPass: RenderPass
  private readonly bloomPass: UnrealBloomPass
  private readonly cinematicPass: ShaderPass
  private readonly outputPass: OutputPass
  private readonly camera: THREE.PerspectiveCamera
  private readonly pmremGenerator: THREE.PMREMGenerator
  private envRenderTarget: THREE.WebGLRenderTarget
  private controls: OrbitControls | null = null

  private activeScene: FocusScene
  private activeSceneId: SceneId
  private pendingSceneId: SceneId | null = null
  private fadeValue = 0
  private fadePhase: 'idle' | 'fadingOut' | 'fadingIn' = 'fadingIn'

  private targetState: EngineStateSnapshot
  private smoothedState: EngineStateSnapshot
  private quality: QualityTier

  private pointerTarget = { x: 0, y: 0 }
  private pointerSmooth = { x: 0, y: 0 }
  private baseCameraPos = new THREE.Vector3(0, 0, 5)
  private baseCameraTarget = new THREE.Vector3(0, 0, 0)

  private width: number
  private height: number
  private rafId: number | null = null
  private lastTimestamp = 0
  private elapsed = 0
  private disposed = false
  private contextLost = false

  private resizeObserver: ResizeObserver | null = null
  private readonly debugBridge: FocusDebugBridge

  constructor(
    container: HTMLElement,
    initialScene: SceneId,
    initialState: EngineStateSnapshot,
  ) {
    this.container = container
    this.activeSceneId = initialScene
    this.quality = initialState.quality
    this.targetState = { ...initialState }
    this.smoothedState = { ...initialState }

    this.width = Math.max(container.clientWidth || window.innerWidth || 1, 1)
    this.height = Math.max(container.clientHeight || window.innerHeight || 1, 1)

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    })
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.setPixelRatio(computePixelRatio(this.quality))
    this.renderer.setSize(this.width, this.height)
    this.renderer.setClearColor(0x06070a, 1)
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.container.appendChild(this.renderer.domElement)

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer)
    this.pmremGenerator.compileEquirectangularShader()
    const roomEnv = new RoomEnvironment()
    this.envRenderTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
    roomEnv.dispose()

    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.1, 200)

    this.activeScene = createFocusScene(initialScene)
    this.initSceneInstance(this.activeScene)

    this.composer = new EffectComposer(this.renderer)
    this.composer.setPixelRatio(computePixelRatio(this.quality))
    this.composer.setSize(this.width, this.height)

    this.renderPass = new RenderPass(this.activeScene.scene, this.camera)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      this.activeScene.postConfig.bloomStrength,
      this.activeScene.postConfig.bloomRadius,
      this.activeScene.postConfig.bloomThreshold,
    )
    this.cinematicPass = new ShaderPass(CinematicPostShader)
    this.cinematicPass.uniforms.uVignette.value = this.activeScene.postConfig.vignetteIntensity
    this.cinematicPass.uniforms.uFade.value = this.fadeValue
    this.outputPass = new OutputPass()

    this.composer.addPass(this.renderPass)
    this.composer.addPass(this.bloomPass)
    this.composer.addPass(this.cinematicPass)
    this.composer.addPass(this.outputPass)

    this.bindEvents()

    this.debugBridge = {
      setScene: (id: SceneId) => this.setSceneImmediate(id),
      setState: (partial: Partial<EngineStateSnapshot>) => {
        this.updateState(partial)
        this.smoothedState = { ...this.targetState }
      },
      getSceneId: () => this.getActiveSceneId(),
      getState: () => ({ ...this.smoothedState }),
    }
    window.__FOCUS_DEBUG__ = this.debugBridge

    this.lastTimestamp = performance.now()
    this.startLoop()
  }

  public setScene(id: SceneId): void {
    if (this.disposed) return
    if (id === this.activeSceneId && this.fadePhase !== 'fadingOut') {
      this.pendingSceneId = null
      return
    }
    this.pendingSceneId = id
    this.fadePhase = 'fadingOut'
  }

  public updateState(partial: Partial<EngineStateSnapshot>): void {
    if (this.disposed) return
    if (partial.quality !== undefined && partial.quality !== this.quality) {
      this.setQuality(partial.quality)
    }
    this.targetState = {
      ...this.targetState,
      ...partial,
      progress: partial.progress !== undefined ? clamp01(partial.progress) : this.targetState.progress,
      audioEnergy:
        partial.audioEnergy !== undefined
          ? clamp01(partial.audioEnergy)
          : this.targetState.audioEnergy,
    }
    this.smoothedState.isActive = this.targetState.isActive
    this.smoothedState.phase = this.targetState.phase
    this.smoothedState.isBreak = this.targetState.isBreak
    this.smoothedState.quality = this.targetState.quality
  }

  public setQuality(quality: QualityTier): void {
    if (this.disposed) return
    const prevResolved = resolveQuality(this.quality)
    const nextResolved = resolveQuality(quality)
    this.quality = quality
    this.targetState.quality = quality
    this.smoothedState.quality = quality

    const dpr = computePixelRatio(quality)
    this.renderer.setPixelRatio(dpr)
    this.composer.setPixelRatio(dpr)
    this.composer.setSize(this.width, this.height)
    this.bloomPass.resolution.set(this.width, this.height)

    if (prevResolved !== nextResolved) {
      const currentSceneId = this.activeSceneId
      this.swapScene(currentSceneId)
    }
  }

  public resetCamera(): void {
    if (this.disposed) return
    const defaults = this.activeScene.cameraDefaults
    this.baseCameraPos.set(...defaults.position)
    this.baseCameraTarget.set(...defaults.target)
    this.camera.position.copy(this.baseCameraPos)
    this.camera.fov = defaults.fov
    this.camera.near = defaults.near ?? 0.1
    this.camera.far = defaults.far ?? 200
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.baseCameraTarget)

    this.pointerTarget.x = 0
    this.pointerTarget.y = 0
    this.pointerSmooth.x = 0
    this.pointerSmooth.y = 0

    if (this.controls) {
      this.controls.target.copy(this.baseCameraTarget)
      this.controls.update()
    }
  }

  public getActiveSceneId(): SceneId {
    return this.activeSceneId
  }

  public dispose(): void {
    if (this.disposed) return
    this.disposed = true

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }

    this.unbindEvents()

    if (this.controls) {
      this.controls.dispose()
      this.controls = null
    }

    this.activeScene.dispose()
    this.bloomPass.dispose()
    this.cinematicPass.dispose()
    this.outputPass.dispose()
    this.renderPass.dispose()
    this.composer.dispose()
    this.envRenderTarget.dispose()
    this.pmremGenerator.dispose()
    this.renderer.dispose()

    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }

    if (window.__FOCUS_DEBUG__ === this.debugBridge) {
      delete window.__FOCUS_DEBUG__
    }
  }

  private setSceneImmediate(id: SceneId): void {
    if (this.disposed) return
    this.pendingSceneId = null
    if (id !== this.activeSceneId) {
      this.swapScene(id)
    }
    this.fadeValue = 1
    this.fadePhase = 'idle'
    this.cinematicPass.uniforms.uFade.value = 1
  }

  private initSceneInstance(sceneInstance: FocusScene): void {
    if (!sceneInstance.scene.environment) {
      sceneInstance.scene.environment = this.envRenderTarget.texture
      if (sceneInstance.scene.environmentIntensity === 1) {
        sceneInstance.scene.environmentIntensity = 0.12
      }
    }

    sceneInstance.init({
      renderer: this.renderer,
      quality: resolveQuality(this.quality),
      width: this.width,
      height: this.height,
    })

    const defaults = sceneInstance.cameraDefaults
    this.baseCameraPos.set(...defaults.position)
    this.baseCameraTarget.set(...defaults.target)

    this.camera.fov = defaults.fov
    this.camera.near = defaults.near ?? 0.1
    this.camera.far = defaults.far ?? 200
    this.camera.aspect = this.width / this.height
    this.camera.position.copy(this.baseCameraPos)
    this.camera.updateProjectionMatrix()
    this.camera.lookAt(this.baseCameraTarget)

    if (this.controls) {
      this.controls.dispose()
      this.controls = null
    }

    if (defaults.enableOrbit) {
      const controls = new OrbitControls(this.camera, this.renderer.domElement)
      controls.target.copy(this.baseCameraTarget)
      controls.enableDamping = true
      controls.dampingFactor = 0.055
      controls.enablePan = false
      controls.minDistance = defaults.minDistance ?? 3.5
      controls.maxDistance = defaults.maxDistance ?? 18
      controls.minPolarAngle = defaults.minPolarAngle ?? 0.25
      controls.maxPolarAngle = defaults.maxPolarAngle ?? Math.PI * 0.48
      controls.update()
      this.controls = controls
    }

    this.renderer.toneMappingExposure = sceneInstance.postConfig.exposure
  }

  private swapScene(nextId: SceneId): void {
    const previousScene = this.activeScene
    previousScene.dispose()

    const nextScene = createFocusScene(nextId)
    this.activeScene = nextScene
    this.activeSceneId = nextId

    this.initSceneInstance(nextScene)

    this.renderPass.scene = nextScene.scene
    this.bloomPass.strength = nextScene.postConfig.bloomStrength
    this.bloomPass.radius = nextScene.postConfig.bloomRadius
    this.bloomPass.threshold = nextScene.postConfig.bloomThreshold
    this.cinematicPass.uniforms.uVignette.value = nextScene.postConfig.vignetteIntensity
  }

  private startLoop(): void {
    const tick = (now: number) => {
      if (this.disposed) return
      this.rafId = requestAnimationFrame(tick)

      if (this.contextLost) {
        this.lastTimestamp = now
        return
      }

      const rawDelta = (now - this.lastTimestamp) / 1000
      this.lastTimestamp = now
      const delta = Math.min(Math.max(rawDelta, 0.001), 0.1)
      this.elapsed += delta

      this.updateFade(delta)
      this.updateSmoothedState(delta)
      this.updateCameraParallax(delta)

      if (this.controls) {
        this.controls.update()
      }

      this.activeScene.update(this.elapsed, delta, this.smoothedState)
      this.cinematicPass.uniforms.uTime.value = this.elapsed
      this.cinematicPass.uniforms.uFade.value = this.fadeValue

      this.composer.render()
    }

    this.rafId = requestAnimationFrame(tick)
  }

  private updateFade(delta: number): void {
    if (this.fadePhase === 'fadingOut') {
      this.fadeValue = Math.max(0, this.fadeValue - delta * 4.2)
      if (this.fadeValue <= 0.001) {
        this.fadeValue = 0
        if (this.pendingSceneId && this.pendingSceneId !== this.activeSceneId) {
          const nextId = this.pendingSceneId
          this.pendingSceneId = null
          this.swapScene(nextId)
        } else {
          this.pendingSceneId = null
        }
        this.fadePhase = 'fadingIn'
      }
    } else if (this.fadePhase === 'fadingIn') {
      this.fadeValue = Math.min(1, this.fadeValue + delta * 3.0)
      if (this.fadeValue >= 0.999) {
        this.fadeValue = 1
        this.fadePhase = 'idle'
      }
    }
  }

  private updateSmoothedState(delta: number): void {
    const progressLerp = 1 - Math.exp(-9 * delta)
    const audioLerp = 1 - Math.exp(-12 * delta)

    if (Math.abs(this.targetState.progress - this.smoothedState.progress) > 0.65) {
      this.smoothedState.progress = this.targetState.progress
    } else {
      this.smoothedState.progress +=
        (this.targetState.progress - this.smoothedState.progress) * progressLerp
    }

    this.smoothedState.audioEnergy +=
      (this.targetState.audioEnergy - this.smoothedState.audioEnergy) * audioLerp
  }

  private updateCameraParallax(delta: number): void {
    const strength = this.activeScene.cameraDefaults.parallaxStrength ?? 0
    const smoothFactor = 1 - Math.exp(-5.5 * delta)
    this.pointerSmooth.x += (this.pointerTarget.x - this.pointerSmooth.x) * smoothFactor
    this.pointerSmooth.y += (this.pointerTarget.y - this.pointerSmooth.y) * smoothFactor

    if (strength <= 0) return

    if (this.controls) {
      this.controls.target.set(
        this.baseCameraTarget.x + this.pointerSmooth.x * strength * 0.45,
        this.baseCameraTarget.y + this.pointerSmooth.y * strength * 0.3,
        this.baseCameraTarget.z,
      )
    } else {
      this.camera.position.set(
        this.baseCameraPos.x + this.pointerSmooth.x * strength,
        this.baseCameraPos.y + this.pointerSmooth.y * strength * 0.65,
        this.baseCameraPos.z,
      )
      this.camera.lookAt(this.baseCameraTarget)
    }
  }

  private readonly handleResize = (): void => {
    if (this.disposed) return
    const nextWidth = Math.max(this.container.clientWidth || window.innerWidth || 1, 1)
    const nextHeight = Math.max(this.container.clientHeight || window.innerHeight || 1, 1)
    if (nextWidth === this.width && nextHeight === this.height) return

    this.width = nextWidth
    this.height = nextHeight

    this.camera.aspect = nextWidth / nextHeight
    this.camera.updateProjectionMatrix()

    this.renderer.setSize(nextWidth, nextHeight)
    this.composer.setSize(nextWidth, nextHeight)
    this.bloomPass.resolution.set(nextWidth, nextHeight)
    this.activeScene.resize(nextWidth, nextHeight)
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.disposed) return
    const rect = this.container.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1
    const ny = -(((event.clientY - rect.top) / rect.height) * 2 - 1)
    this.pointerTarget.x = Math.max(-1, Math.min(1, nx))
    this.pointerTarget.y = Math.max(-1, Math.min(1, ny))
  }

  private readonly handlePointerLeave = (): void => {
    this.pointerTarget.x = 0
    this.pointerTarget.y = 0
  }

  private readonly handleContextLost = (event: Event): void => {
    event.preventDefault()
    this.contextLost = true
  }

  private readonly handleContextRestored = (): void => {
    if (this.disposed) return
    this.contextLost = false
    this.envRenderTarget.dispose()
    const roomEnv = new RoomEnvironment()
    this.envRenderTarget = this.pmremGenerator.fromScene(roomEnv, 0.04)
    roomEnv.dispose()
    this.swapScene(this.activeSceneId)
    this.composer.setSize(this.width, this.height)
    this.bloomPass.resolution.set(this.width, this.height)
    this.lastTimestamp = performance.now()
  }

  private bindEvents(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(this.handleResize)
      this.resizeObserver.observe(this.container)
    }
    window.addEventListener('resize', this.handleResize)
    window.addEventListener('pointermove', this.handlePointerMove, { passive: true })
    window.addEventListener('pointerleave', this.handlePointerLeave)
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost)
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored)
  }

  private unbindEvents(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect()
      this.resizeObserver = null
    }
    window.removeEventListener('resize', this.handleResize)
    window.removeEventListener('pointermove', this.handlePointerMove)
    window.removeEventListener('pointerleave', this.handlePointerLeave)
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored)
  }
}
