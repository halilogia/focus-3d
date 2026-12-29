import { describe, expect, it } from 'vitest'
import {
  DAILY_HISTORY_MIGRATED_KEY,
  DAILY_HISTORY_STORAGE_KEY,
  buildLastSevenDays,
  formatDateKey,
  getCurrentDailyStats,
  getWeeklyTotals,
  isValidDateKey,
  loadDailyHistory,
  parseDailyHistory,
  recordCompletedFocusSession,
  saveDailyHistory,
  shiftDateKey,
} from './focusHistory'
import type { StorageLike } from './focusHistory'

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & {
  dump: () => Record<string, string>
} {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    getItem: (key) => (data.has(key) ? data.get(key) ?? null : null),
    setItem: (key, value) => {
      data.set(key, value)
    },
    dump: () => Object.fromEntries(data.entries()),
  }
}

describe('date key helpers', () => {
  it('formats local dates as YYYY-MM-DD', () => {
    expect(formatDateKey(new Date(2026, 11, 29, 23, 59, 59))).toBe('2026-12-29')
    expect(formatDateKey(new Date(2027, 0, 1, 0, 0, 0))).toBe('2027-01-01')
  })

  it('validates real calendar dates', () => {
    expect(isValidDateKey('2026-12-29')).toBe(true)
    expect(isValidDateKey('2026-02-30')).toBe(false)
    expect(isValidDateKey('2026-13-01')).toBe(false)
    expect(isValidDateKey('29-12-2026')).toBe(false)
  })

  it('shifts dates across month and year boundaries', () => {
    expect(shiftDateKey('2027-01-01', -1)).toBe('2026-12-31')
    expect(shiftDateKey('2026-12-29', 3)).toBe('2027-01-01')
  })
})

describe('loadDailyHistory legacy migration', () => {
  it('migrates today legacy dailyStats exactly once', () => {
    const today = '2026-12-29'
    const legacy = JSON.stringify({
      date: today,
      completedSessions: 3,
      totalFocusMinutes: 75,
    })
    const storage = createMemoryStorage()

    const firstLoad = loadDailyHistory(storage, legacy, today)
    expect(firstLoad[today]).toEqual({
      date: today,
      completedSessions: 3,
      totalFocusMinutes: 75,
    })
    expect(storage.getItem(DAILY_HISTORY_MIGRATED_KEY)).toBe('1')

    // Simulate reload after history was cleared or legacy changed:
    // migration flag prevents re-importing legacy dailyStats.
    saveDailyHistory(storage, {})
    const modifiedLegacy = JSON.stringify({
      date: today,
      completedSessions: 9,
      totalFocusMinutes: 225,
    })
    const secondLoad = loadDailyHistory(storage, modifiedLegacy, today)
    expect(secondLoad).toEqual({})
  })

  it('does not migrate legacy dailyStats from a previous day', () => {
    const storage = createMemoryStorage()
    const yesterdayLegacy = JSON.stringify({
      date: '2026-12-28',
      completedSessions: 2,
      totalFocusMinutes: 50,
    })

    const loaded = loadDailyHistory(storage, yesterdayLegacy, '2026-12-29')
    expect(loaded).toEqual({})
    expect(storage.getItem(DAILY_HISTORY_MIGRATED_KEY)).toBe('1')
  })

  it('ignores malformed legacy and history JSON safely', () => {
    const storage = createMemoryStorage({
      [DAILY_HISTORY_STORAGE_KEY]: '{broken',
    })
    const loaded = loadDailyHistory(storage, 'not-json', '2026-12-29')
    expect(loaded).toEqual({})
    expect(storage.getItem(DAILY_HISTORY_MIGRATED_KEY)).toBe('1')
  })

  it('sanitizes invalid entries when parsing history', () => {
    const raw = JSON.stringify({
      '2026-12-29': { date: '2026-12-29', completedSessions: 2, totalFocusMinutes: 50 },
      '2026-12-28': { date: '2026-12-27', completedSessions: 4, totalFocusMinutes: 100 },
      'bad-date': { date: 'bad-date', completedSessions: 1, totalFocusMinutes: 25 },
      '2026-12-26': { date: '2026-12-26', completedSessions: -3, totalFocusMinutes: 'oops' },
    })

    expect(parseDailyHistory(raw)).toEqual({
      '2026-12-29': { date: '2026-12-29', completedSessions: 2, totalFocusMinutes: 50 },
      '2026-12-26': { date: '2026-12-26', completedSessions: 0, totalFocusMinutes: 0 },
    })
  })
})

describe('recording, reload, and midnight rollover', () => {
  it('persists completed focus sessions across reload', () => {
    const storage = createMemoryStorage()
    const today = '2026-12-29'

    let history = loadDailyHistory(storage, null, today)
    history = recordCompletedFocusSession(history, today, 25)
    history = recordCompletedFocusSession(history, today, 50)
    saveDailyHistory(storage, history)

    const reloaded = loadDailyHistory(storage, null, today)
    expect(getCurrentDailyStats(reloaded, today)).toEqual({
      date: today,
      completedSessions: 2,
      totalFocusMinutes: 75,
    })
  })

  it('preserves yesterday record and starts today at zero after midnight rollover', () => {
    const storage = createMemoryStorage()
    const beforeMidnight = '2026-12-31'
    const afterMidnight = '2027-01-01'

    let history = loadDailyHistory(storage, null, beforeMidnight)
    history = recordCompletedFocusSession(history, beforeMidnight, 25)
    saveDailyHistory(storage, history)

    const nextDayHistory = loadDailyHistory(storage, null, afterMidnight)
    expect(getCurrentDailyStats(nextDayHistory, afterMidnight)).toEqual({
      date: afterMidnight,
      completedSessions: 0,
      totalFocusMinutes: 0,
    })
    expect(nextDayHistory[beforeMidnight]).toEqual({
      date: beforeMidnight,
      completedSessions: 1,
      totalFocusMinutes: 25,
    })
  })
})

describe('buildLastSevenDays and getWeeklyTotals', () => {
  it('does not fabricate missing days and totals only the last 7 days', () => {
    const today = '2026-12-29'
    const history = {
      '2026-12-21': { date: '2026-12-21', completedSessions: 5, totalFocusMinutes: 125 }, // 8 days ago
      '2026-12-23': { date: '2026-12-23', completedSessions: 1, totalFocusMinutes: 25 }, // 6 days ago
      '2026-12-29': { date: '2026-12-29', completedSessions: 2, totalFocusMinutes: 50 }, // today
    }

    const days = buildLastSevenDays(history, today)
    expect(days).toHaveLength(7)
    expect(days[0].date).toBe('2026-12-23')
    expect(days[0].hasRecord).toBe(true)
    expect(days[1].date).toBe('2026-12-24')
    expect(days[1].hasRecord).toBe(false)
    expect(days[1].completedSessions).toBe(0)
    expect(days[1].totalFocusMinutes).toBe(0)
    expect(days[6].date).toBe(today)
    expect(days[6].isToday).toBe(true)
    expect(days[6].hasRecord).toBe(true)

    expect(getWeeklyTotals(days)).toEqual({
      totalSessions: 3,
      totalFocusMinutes: 75,
    })
  })
})
