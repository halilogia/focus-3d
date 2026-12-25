import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  PHASE_LABELS,
  TIMER_PRESETS,
  formatClock,
  getTodayDateKey,
} from './useFocusStore'

describe('formatClock', () => {
  it('formats whole minutes and seconds with two digits', () => {
    expect(formatClock(0)).toBe('00:00')
    expect(formatClock(65)).toBe('01:05')
    expect(formatClock(25 * 60)).toBe('25:00')
  })

  it('rounds fractional seconds up and clamps negatives to zero', () => {
    expect(formatClock(59.2)).toBe('01:00')
    expect(formatClock(-10)).toBe('00:00')
  })
})

describe('getTodayDateKey', () => {
  it('returns a local YYYY-MM-DD key', () => {
    expect(getTodayDateKey()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('timer presets and defaults', () => {
  it('keeps every preset internally consistent', () => {
    for (const preset of TIMER_PRESETS) {
      expect(preset.focusMinutes).toBeGreaterThan(0)
      expect(preset.shortBreakMinutes).toBeGreaterThan(0)
      expect(preset.longBreakMinutes).toBeGreaterThanOrEqual(preset.shortBreakMinutes)
      expect(preset.cyclesBeforeLongBreak).toBeGreaterThan(0)
    }
  })

  it('matches the Pomodoro preset in default settings', () => {
    const pomodoro = TIMER_PRESETS.find((preset) => preset.id === 'pomodoro')
    expect(pomodoro).toBeDefined()
    expect(DEFAULT_SETTINGS.focusMinutes).toBe(pomodoro?.focusMinutes)
    expect(DEFAULT_SETTINGS.shortBreakMinutes).toBe(pomodoro?.shortBreakMinutes)
    expect(DEFAULT_SETTINGS.longBreakMinutes).toBe(pomodoro?.longBreakMinutes)
    expect(DEFAULT_SETTINGS.cyclesBeforeLongBreak).toBe(pomodoro?.cyclesBeforeLongBreak)
  })

  it('labels all timer phases', () => {
    expect(Object.keys(PHASE_LABELS).sort()).toEqual(['focus', 'longBreak', 'shortBreak'])
  })
})
