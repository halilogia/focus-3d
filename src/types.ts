export type SceneId = 'cosmos' | 'airplane' | 'sanctuary' | 'zen'

export type TimerPhase = 'focus' | 'shortBreak' | 'longBreak'

export type QualityTier = 'auto' | 'high' | 'balanced'

export interface TimerPreset {
  id: string
  label: string
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  cyclesBeforeLongBreak: number
}

export interface FocusSettings {
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  cyclesBeforeLongBreak: number
  autoStartNext: boolean
  quality: QualityTier
  soundEnabled: boolean
  soundVolume: number
  chimeEnabled: boolean
  binauralEnabled: boolean
}

export interface DailyStats {
  date: string
  completedSessions: number
  totalFocusMinutes: number
}

export type DailyHistory = Record<string, DailyStats>

export interface WeeklyHistoryDay {
  date: string
  label: string
  completedSessions: number
  totalFocusMinutes: number
  hasRecord: boolean
  isToday: boolean
}

export interface EngineStateSnapshot {
  progress: number
  isActive: boolean
  phase: TimerPhase
  isBreak: boolean
  quality: QualityTier
  audioEnergy: number
}

export interface SceneMeta {
  id: SceneId
  label: string
  subtitle: string
  accent: string
}
