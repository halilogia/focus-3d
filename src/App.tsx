import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { SoundEngine } from './audio/SoundEngine'
import { FocusDock } from './components/FocusDock'
import { SettingsDrawer } from './components/SettingsDrawer'
import { ThreeViewport } from './components/ThreeViewport'
import { TopBar } from './components/TopBar'
import { ZenOverlay } from './components/ZenOverlay'
import { SCENE_CATALOG } from './engine/scenes'
import { useFocusStore } from './state/useFocusStore'
import type { SceneId, TimerPhase } from './types'

const SCENE_IDS: SceneId[] = SCENE_CATALOG.map((scene) => scene.id)

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function App() {
  const soundEngine = useMemo(() => new SoundEngine(), [])
  const chimeEnabledRef = useRef(true)

  const handlePhaseComplete = useCallback(
    (completedPhase: TimerPhase) => {
      if (!chimeEnabledRef.current) return
      soundEngine.playChime(completedPhase === 'focus' ? 'focusComplete' : 'breakComplete')
    },
    [soundEngine]
  )

  const store = useFocusStore({ onPhaseComplete: handlePhaseComplete })
  chimeEnabledRef.current = store.settings.chimeEnabled

  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isZenMode, setIsZenMode] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const activeSceneMeta = useMemo(
    () => SCENE_CATALOG.find((s) => s.id === store.sceneId) ?? SCENE_CATALOG[0],
    [store.sceneId]
  )

  // Keep the engine usable across StrictMode's simulated unmount/remount cycle.
  // Declared before the sync effects so activation runs first on remount.
  useEffect(() => {
    soundEngine.activate()
    return () => {
      soundEngine.dispose()
    }
  }, [soundEngine])

  // Sync audio parameters cleanly
  useEffect(() => {
    soundEngine.setScene(store.sceneId)
  }, [soundEngine, store.sceneId])

  useEffect(() => {
    soundEngine.setVolume(store.settings.soundVolume)
  }, [soundEngine, store.settings.soundVolume])

  useEffect(() => {
    soundEngine.setEnabled(store.settings.soundEnabled)
  }, [soundEngine, store.settings.soundEnabled])

  useEffect(() => {
    soundEngine.setBinaural(store.settings.binauralEnabled)
  }, [soundEngine, store.settings.binauralEnabled])

  // Unlock WebAudio lazily on first genuine user gesture
  useEffect(() => {
    const unlockOnce = () => {
      void soundEngine.unlock()
    }
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true })
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true })
    return () => {
      window.removeEventListener('pointerdown', unlockOnce)
      window.removeEventListener('keydown', unlockOnce)
    }
  }, [soundEngine])

  // Sync fullscreen state
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange)
  }, [])

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen()
      } else {
        await document.exitFullscreen()
      }
    } catch {
      // Fullscreen may be blocked in headless or embedded environments
    }
  }, [])

  const { updateSettings, toggleActive, setSceneId, resetTimer, settings } = store

  const handleToggleSound = useCallback(() => {
    void soundEngine.unlock()
    updateSettings({ soundEnabled: !settings.soundEnabled })
  }, [soundEngine, updateSettings, settings.soundEnabled])

  const handleToggleActive = useCallback(() => {
    void soundEngine.unlock()
    toggleActive()
  }, [soundEngine, toggleActive])

  const handleSelectScene = useCallback(
    (id: SceneId) => {
      void soundEngine.unlock()
      setSceneId(id)
    },
    [soundEngine, setSceneId]
  )

  const handleOpenZen = useCallback(() => {
    setIsSettingsOpen(false)
    setIsZenMode(true)
  }, [])

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return

      if (event.key === 'Escape') {
        if (isSettingsOpen) {
          event.preventDefault()
          setIsSettingsOpen(false)
        } else if (isZenMode) {
          event.preventDefault()
          setIsZenMode(false)
        }
        return
      }

      if (isSettingsOpen) return
      if (isEditableTarget(event.target)) return

      const key = event.key.toLowerCase()

      if (event.code === 'Space') {
        event.preventDefault()
        handleToggleActive()
        return
      }

      if (key === 'r') {
        event.preventDefault()
        resetTimer()
        return
      }

      if (key === 'h') {
        event.preventDefault()
        setIsSettingsOpen(false)
        setIsZenMode((prev) => !prev)
        return
      }

      if (key === 'm') {
        event.preventDefault()
        handleToggleSound()
        return
      }

      if (key === 'f') {
        event.preventDefault()
        void handleToggleFullscreen()
        return
      }

      if (key === '1' || key === '2' || key === '3' || key === '4') {
        const index = Number(key) - 1
        const nextScene = SCENE_IDS[index]
        if (nextScene) {
          event.preventDefault()
          handleSelectScene(nextScene)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    handleSelectScene,
    handleToggleActive,
    handleToggleFullscreen,
    handleToggleSound,
    isSettingsOpen,
    isZenMode,
    resetTimer,
  ])

  const shellStyle = {
    '--scene-accent': activeSceneMeta.accent,
  } as CSSProperties

  return (
    <div className="app-shell" style={shellStyle}>
      <ThreeViewport
        sceneId={store.sceneId}
        progress={store.progress}
        isActive={store.isActive}
        phase={store.phase}
        isBreak={store.isBreak}
        quality={store.settings.quality}
        soundEngine={soundEngine}
      />

      {!isZenMode && (
        <main className="ui-overlay">
          <TopBar
            sceneId={store.sceneId}
            isActive={store.isActive}
            soundEnabled={store.settings.soundEnabled}
            isFullscreen={isFullscreen}
            onSelectScene={handleSelectScene}
            onToggleSound={handleToggleSound}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onToggleZen={handleOpenZen}
            onToggleFullscreen={() => void handleToggleFullscreen()}
          />

          <FocusDock
            phaseLabel={store.phaseLabel}
            formattedTime={store.formattedTime}
            progress={store.progress}
            isActive={store.isActive}
            completedCycles={store.completedCycles}
            totalCycles={store.settings.cyclesBeforeLongBreak}
            intention={store.intention}
            onChangeIntention={store.setIntention}
            onToggleActive={handleToggleActive}
            onReset={store.resetTimer}
            onSkip={store.skipPhase}
          />
        </main>
      )}

      {isZenMode && (
        <ZenOverlay
          formattedTime={store.formattedTime}
          progress={store.progress}
          onExitZen={() => setIsZenMode(false)}
        />
      )}

      <SettingsDrawer
        isOpen={isSettingsOpen && !isZenMode}
        settings={store.settings}
        dailyStats={store.dailyStats}
        weeklyHistory={store.weeklyHistory}
        weeklyTotals={store.weeklyTotals}
        onClose={() => setIsSettingsOpen(false)}
        onApplyPreset={store.applyPreset}
        onUpdateSettings={store.updateSettings}
      />
    </div>
  )
}

export default App
