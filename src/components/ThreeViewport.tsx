import { useEffect, useRef, useState } from 'react'
import { FocusEngine } from '../engine/FocusEngine'
import type { SoundEngine } from '../audio/SoundEngine'
import type { EngineStateSnapshot, QualityTier, SceneId, TimerPhase } from '../types'

interface ThreeViewportProps {
  sceneId: SceneId
  progress: number
  isActive: boolean
  phase: TimerPhase
  isBreak: boolean
  quality: QualityTier
  soundEngine: SoundEngine
}

export function ThreeViewport({
  sceneId,
  progress,
  isActive,
  phase,
  isBreak,
  quality,
  soundEngine,
}: ThreeViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const engineRef = useRef<FocusEngine | null>(null)
  const didMountRef = useRef(false)
  const [initError, setInitError] = useState<Error | null>(null)

  const initialPropsRef = useRef<{
    sceneId: SceneId
    state: EngineStateSnapshot
  }>({
    sceneId,
    state: {
      progress,
      isActive,
      phase,
      isBreak,
      quality,
      audioEnergy: 0,
    },
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let engine: FocusEngine
    try {
      engine = new FocusEngine(
        container,
        initialPropsRef.current.sceneId,
        initialPropsRef.current.state
      )
    } catch (error) {
      setInitError(error instanceof Error ? error : new Error(String(error)))
      return
    }

    engineRef.current = engine
    didMountRef.current = true

    return () => {
      didMountRef.current = false
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  if (initError) {
    throw initError
  }

  useEffect(() => {
    if (!didMountRef.current) return
    engineRef.current?.setScene(sceneId)
  }, [sceneId])

  useEffect(() => {
    if (!didMountRef.current) return
    engineRef.current?.updateState({
      progress,
      isActive,
      phase,
      isBreak,
      quality,
    })
  }, [progress, isActive, phase, isBreak, quality])

  // Stream smoothed audio energy into the 3D engine without overwriting debug/timer state
  useEffect(() => {
    let rafId = 0
    let lastSent = -1

    const loop = () => {
      const energy = soundEngine.getEnergy()
      if (Math.abs(energy - lastSent) > 0.004 || (energy === 0 && lastSent !== 0)) {
        lastSent = energy
        engineRef.current?.updateState({ audioEnergy: energy })
      }
      rafId = window.requestAnimationFrame(loop)
    }

    rafId = window.requestAnimationFrame(loop)
    return () => window.cancelAnimationFrame(rafId)
  }, [soundEngine])

  return <div ref={containerRef} className="viewport-canvas" aria-hidden="true" />
}
