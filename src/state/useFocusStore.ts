import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  DailyStats,
  FocusSettings,
  SceneId,
  TimerPhase,
  TimerPreset,
} from '../types'

const STORAGE_KEYS = {
  sceneId: 'focus3d.v2.sceneId',
  settings: 'focus3d.v2.settings',
  intention: 'focus3d.v2.intention',
  dailyStats: 'focus3d.v2.dailyStats',
} as const

export const TIMER_PRESETS: TimerPreset[] = [
  {
    id: 'pomodoro',
    label: 'Pomodoro (25/5)',
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    cyclesBeforeLongBreak: 4,
  },
  {
    id: 'deep',
    label: 'Derin Odak (50/10)',
    focusMinutes: 50,
    shortBreakMinutes: 10,
    longBreakMinutes: 20,
    cyclesBeforeLongBreak: 3,
  },
  {
    id: 'ultradian',
    label: 'Ultradian (90/20)',
    focusMinutes: 90,
    shortBreakMinutes: 20,
    longBreakMinutes: 30,
    cyclesBeforeLongBreak: 2,
  },
]

export const DEFAULT_SETTINGS: FocusSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  cyclesBeforeLongBreak: 4,
  autoStartNext: false,
  quality: 'auto',
  soundEnabled: true,
  soundVolume: 0.45,
  chimeEnabled: true,
  binauralEnabled: false,
}

export const PHASE_LABELS: Record<TimerPhase, string> = {
  focus: 'Odak',
  shortBreak: 'Kısa Mola',
  longBreak: 'Uzun Mola',
}

export function getTodayDateKey(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function getPhaseDurationSec(phase: TimerPhase, settings: FocusSettings): number {
  switch (phase) {
    case 'focus':
      return Math.max(1, Math.round(settings.focusMinutes)) * 60
    case 'shortBreak':
      return Math.max(1, Math.round(settings.shortBreakMinutes)) * 60
    case 'longBreak':
      return Math.max(1, Math.round(settings.longBreakMinutes)) * 60
  }
}

function isValidSceneId(value: unknown): value is SceneId {
  return value === 'cosmos' || value === 'airplane' || value === 'sanctuary' || value === 'zen'
}

function loadSceneId(): SceneId {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.sceneId)
    if (isValidSceneId(raw)) return raw
  } catch {
    // ignore storage errors
  }
  return 'cosmos'
}

function loadSettings(): FocusSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.settings)
    if (!raw) return DEFAULT_SETTINGS
    const parsed = JSON.parse(raw) as Partial<FocusSettings>
    return {
      focusMinutes:
        typeof parsed.focusMinutes === 'number' && parsed.focusMinutes >= 1 && parsed.focusMinutes <= 180
          ? parsed.focusMinutes
          : DEFAULT_SETTINGS.focusMinutes,
      shortBreakMinutes:
        typeof parsed.shortBreakMinutes === 'number' &&
        parsed.shortBreakMinutes >= 1 &&
        parsed.shortBreakMinutes <= 60
          ? parsed.shortBreakMinutes
          : DEFAULT_SETTINGS.shortBreakMinutes,
      longBreakMinutes:
        typeof parsed.longBreakMinutes === 'number' &&
        parsed.longBreakMinutes >= 1 &&
        parsed.longBreakMinutes <= 90
          ? parsed.longBreakMinutes
          : DEFAULT_SETTINGS.longBreakMinutes,
      cyclesBeforeLongBreak:
        typeof parsed.cyclesBeforeLongBreak === 'number' &&
        parsed.cyclesBeforeLongBreak >= 1 &&
        parsed.cyclesBeforeLongBreak <= 8
          ? parsed.cyclesBeforeLongBreak
          : DEFAULT_SETTINGS.cyclesBeforeLongBreak,
      autoStartNext:
        typeof parsed.autoStartNext === 'boolean'
          ? parsed.autoStartNext
          : DEFAULT_SETTINGS.autoStartNext,
      quality:
        parsed.quality === 'auto' || parsed.quality === 'high' || parsed.quality === 'balanced'
          ? parsed.quality
          : DEFAULT_SETTINGS.quality,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_SETTINGS.soundEnabled,
      soundVolume:
        typeof parsed.soundVolume === 'number'
          ? Math.min(1, Math.max(0, parsed.soundVolume))
          : DEFAULT_SETTINGS.soundVolume,
      chimeEnabled:
        typeof parsed.chimeEnabled === 'boolean'
          ? parsed.chimeEnabled
          : DEFAULT_SETTINGS.chimeEnabled,
      binauralEnabled:
        typeof parsed.binauralEnabled === 'boolean'
          ? parsed.binauralEnabled
          : DEFAULT_SETTINGS.binauralEnabled,
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function loadIntention(): string {
  try {
    return localStorage.getItem(STORAGE_KEYS.intention) ?? ''
  } catch {
    return ''
  }
}

function loadDailyStats(): DailyStats {
  const today = getTodayDateKey()
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.dailyStats)
    if (!raw) return { date: today, completedSessions: 0, totalFocusMinutes: 0 }
    const parsed = JSON.parse(raw) as Partial<DailyStats>
    if (parsed.date === today) {
      return {
        date: today,
        completedSessions: typeof parsed.completedSessions === 'number' ? parsed.completedSessions : 0,
        totalFocusMinutes: typeof parsed.totalFocusMinutes === 'number' ? parsed.totalFocusMinutes : 0,
      }
    }
  } catch {
    // ignore
  }
  return { date: today, completedSessions: 0, totalFocusMinutes: 0 }
}

interface UseFocusStoreOptions {
  onPhaseComplete?: (completedPhase: TimerPhase) => void
}

export function useFocusStore(options: UseFocusStoreOptions = {}) {
  const [sceneId, setSceneIdState] = useState<SceneId>(loadSceneId)
  const [settings, setSettingsState] = useState<FocusSettings>(loadSettings)
  const [intention, setIntentionState] = useState<string>(loadIntention)
  const [dailyStats, setDailyStats] = useState<DailyStats>(loadDailyStats)

  const [phase, setPhase] = useState<TimerPhase>('focus')
  const [isActive, setIsActive] = useState(false)
  const [completedCycles, setCompletedCycles] = useState(0)

  const initialDuration = getPhaseDurationSec('focus', settings)
  const [remainingMs, setRemainingMs] = useState(initialDuration * 1000)

  const endTimestampRef = useRef<number | null>(null)
  const isActiveRef = useRef(isActive)
  const remainingMsRef = useRef(remainingMs)
  const settingsRef = useRef(settings)
  const phaseRef = useRef(phase)
  const completedCyclesRef = useRef(completedCycles)
  const onPhaseCompleteRef = useRef(options.onPhaseComplete)

  isActiveRef.current = isActive
  remainingMsRef.current = remainingMs
  settingsRef.current = settings
  phaseRef.current = phase
  completedCyclesRef.current = completedCycles
  onPhaseCompleteRef.current = options.onPhaseComplete

  const phaseDurationSec = getPhaseDurationSec(phase, settings)
  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000))
  const progress = Math.min(
    1,
    Math.max(0, 1 - remainingMs / Math.max(1000, phaseDurationSec * 1000))
  )

  // Persist sceneId, settings, intention, dailyStats
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.sceneId, sceneId)
    } catch {
      // ignore
    }
  }, [sceneId])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings))
    } catch {
      // ignore
    }
  }, [settings])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.intention, intention)
    } catch {
      // ignore
    }
  }, [intention])

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.dailyStats, JSON.stringify(dailyStats))
    } catch {
      // ignore
    }
  }, [dailyStats])

  // Sync document.title
  useEffect(() => {
    if (isActive) {
      document.title = `${formatClock(remainingSec)} • ${PHASE_LABELS[phase]} — Focus 3D`
    } else {
      document.title = 'Focus 3D'
    }
  }, [isActive, remainingSec, phase])

  // Reset dailyStats automatically if day rolls over while app stays open
  useEffect(() => {
    const today = getTodayDateKey()
    if (dailyStats.date !== today) {
      setDailyStats({ date: today, completedSessions: 0, totalFocusMinutes: 0 })
    }
  }, [dailyStats.date, remainingSec])

  const completePhase = useCallback((finishedPhase: TimerPhase) => {
    const currentSettings = settingsRef.current
    onPhaseCompleteRef.current?.(finishedPhase)

    let nextPhase: TimerPhase
    let nextCycles = completedCyclesRef.current

    if (finishedPhase === 'focus') {
      const today = getTodayDateKey()
      setDailyStats((prev) => {
        const base =
          prev.date === today ? prev : { date: today, completedSessions: 0, totalFocusMinutes: 0 }
        return {
          date: today,
          completedSessions: base.completedSessions + 1,
          totalFocusMinutes: base.totalFocusMinutes + currentSettings.focusMinutes,
        }
      })

      nextCycles = completedCyclesRef.current + 1
      if (nextCycles >= currentSettings.cyclesBeforeLongBreak) {
        nextPhase = 'longBreak'
      } else {
        nextPhase = 'shortBreak'
      }
      setCompletedCycles(nextCycles)
    } else {
      if (finishedPhase === 'longBreak') {
        setCompletedCycles(0)
      }
      nextPhase = 'focus'
    }

    const nextDurationMs = getPhaseDurationSec(nextPhase, currentSettings) * 1000
    setPhase(nextPhase)
    setRemainingMs(nextDurationMs)

    if (currentSettings.autoStartNext) {
      endTimestampRef.current = Date.now() + nextDurationMs
      isActiveRef.current = true
      setIsActive(true)
    } else {
      endTimestampRef.current = null
      isActiveRef.current = false
      setIsActive(false)
    }
  }, [])

  // Drift-resistant wall-clock ticker
  useEffect(() => {
    if (!isActive) {
      endTimestampRef.current = null
      return
    }

    if (endTimestampRef.current === null) {
      endTimestampRef.current = Date.now() + remainingMsRef.current
    }

    const tick = () => {
      const target = endTimestampRef.current
      if (target === null) return
      const nextRemaining = Math.max(0, target - Date.now())
      setRemainingMs(nextRemaining)
      if (nextRemaining <= 0) {
        endTimestampRef.current = null
        completePhase(phaseRef.current)
      }
    }

    const intervalId = window.setInterval(tick, 200)
    return () => window.clearInterval(intervalId)
  }, [isActive, completePhase])

  const toggleActive = useCallback(() => {
    if (isActiveRef.current) {
      if (endTimestampRef.current !== null) {
        setRemainingMs(Math.max(0, endTimestampRef.current - Date.now()))
        endTimestampRef.current = null
      }
      isActiveRef.current = false
      setIsActive(false)
      return
    }
    const baseMs =
      remainingMsRef.current > 0
        ? remainingMsRef.current
        : getPhaseDurationSec(phaseRef.current, settingsRef.current) * 1000
    endTimestampRef.current = Date.now() + baseMs
    isActiveRef.current = true
    setIsActive(true)
  }, [])

  const resetTimer = useCallback(() => {
    endTimestampRef.current = null
    isActiveRef.current = false
    setIsActive(false)
    setRemainingMs(getPhaseDurationSec(phaseRef.current, settingsRef.current) * 1000)
  }, [])

  const skipPhase = useCallback(() => {
    endTimestampRef.current = null
    isActiveRef.current = false
    setIsActive(false)
    const currentSettings = settingsRef.current
    const currentPhase = phaseRef.current

    let nextPhase: TimerPhase
    if (currentPhase === 'focus') {
      const nextCycles = completedCyclesRef.current + 1
      setCompletedCycles(nextCycles)
      nextPhase =
        nextCycles >= currentSettings.cyclesBeforeLongBreak ? 'longBreak' : 'shortBreak'
    } else {
      if (currentPhase === 'longBreak') {
        setCompletedCycles(0)
      }
      nextPhase = 'focus'
    }

    setPhase(nextPhase)
    setRemainingMs(getPhaseDurationSec(nextPhase, currentSettings) * 1000)
  }, [])

  const setSceneId = useCallback((next: SceneId) => {
    setSceneIdState(next)
  }, [])

  const setIntention = useCallback((next: string) => {
    setIntentionState(next.slice(0, 60))
  }, [])

  const updateSettings = useCallback((partial: Partial<FocusSettings>) => {
    const prev = settingsRef.current
    const next = { ...prev, ...partial }
    settingsRef.current = next
    setSettingsState(next)
    // If paused at the start of the active phase, sync timer display immediately
    if (endTimestampRef.current === null) {
      const prevFullMs = getPhaseDurationSec(phaseRef.current, prev) * 1000
      const nextFullMs = getPhaseDurationSec(phaseRef.current, next) * 1000
      if (prevFullMs !== nextFullMs) {
        setRemainingMs((curr) => (curr === prevFullMs ? nextFullMs : curr))
      }
    }
  }, [])

  const applyPreset = useCallback((preset: TimerPreset) => {
    const prev = settingsRef.current
    const next: FocusSettings = {
      ...prev,
      focusMinutes: preset.focusMinutes,
      shortBreakMinutes: preset.shortBreakMinutes,
      longBreakMinutes: preset.longBreakMinutes,
      cyclesBeforeLongBreak: preset.cyclesBeforeLongBreak,
    }
    settingsRef.current = next
    setSettingsState(next)
    endTimestampRef.current = null
    isActiveRef.current = false
    setIsActive(false)
    setCompletedCycles(0)
    setPhase('focus')
    setRemainingMs(getPhaseDurationSec('focus', next) * 1000)
  }, [])

  return {
    sceneId,
    setSceneId,
    settings,
    updateSettings,
    applyPreset,
    intention,
    setIntention,
    dailyStats,
    phase,
    phaseLabel: PHASE_LABELS[phase],
    isActive,
    isBreak: phase !== 'focus',
    completedCycles,
    remainingSec,
    progress,
    formattedTime: formatClock(remainingSec),
    toggleActive,
    resetTimer,
    skipPhase,
  }
}
