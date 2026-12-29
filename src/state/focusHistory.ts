import type { DailyHistory, DailyStats, WeeklyHistoryDay } from '../types'

export const DAILY_HISTORY_STORAGE_KEY = 'focus3d.v2.dailyHistory'
export const DAILY_HISTORY_MIGRATED_KEY = 'focus3d.v2.dailyHistoryMigrated'

const SHORT_WEEKDAY_LABELS = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'] as const
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DAYS_IN_WEEK = 7

export interface StorageLike {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

export interface WeeklyTotals {
  totalSessions: number
  totalFocusMinutes: number
}

export function formatDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const parsed = new Date(year, month - 1, day)
  return (
    parsed.getFullYear() === year &&
    parsed.getMonth() === month - 1 &&
    parsed.getDate() === day
  )
}

function parseDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function shiftDateKey(dateKey: string, dayOffset: number): string {
  const date = parseDateKey(dateKey)
  date.setDate(date.getDate() + dayOffset)
  return formatDateKey(date)
}

function toSafeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.round(value))
}

export function sanitizeDailyStats(value: unknown, expectedDate?: string): DailyStats | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<DailyStats>
  if (!isValidDateKey(record.date)) return null
  if (expectedDate && record.date !== expectedDate) return null

  return {
    date: record.date,
    completedSessions: toSafeNonNegativeInt(record.completedSessions),
    totalFocusMinutes: toSafeNonNegativeInt(record.totalFocusMinutes),
  }
}

export function parseDailyHistory(raw: string | null): DailyHistory {
  if (!raw) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const history: DailyHistory = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (!isValidDateKey(key)) continue
      const entry = sanitizeDailyStats(value, key)
      if (entry) {
        history[key] = entry
      }
    }
    return history
  } catch {
    return {}
  }
}

export function saveDailyHistory(storage: StorageLike, history: DailyHistory): void {
  try {
    storage.setItem(DAILY_HISTORY_STORAGE_KEY, JSON.stringify(history))
  } catch {
    // ignore storage errors
  }
}

export function loadDailyHistory(
  storage: StorageLike,
  legacyDailyStatsRaw: string | null,
  todayKey: string
): DailyHistory {
  let history: DailyHistory = {}
  let alreadyMigrated = false

  try {
    history = parseDailyHistory(storage.getItem(DAILY_HISTORY_STORAGE_KEY))
    alreadyMigrated = storage.getItem(DAILY_HISTORY_MIGRATED_KEY) === '1'
  } catch {
    return {}
  }

  if (alreadyMigrated) {
    return history
  }

  if (legacyDailyStatsRaw) {
    try {
      const legacyParsed: unknown = JSON.parse(legacyDailyStatsRaw)
      const legacyToday = sanitizeDailyStats(legacyParsed, todayKey)
      const hasTodayActivity =
        legacyToday !== null &&
        (legacyToday.completedSessions > 0 || legacyToday.totalFocusMinutes > 0)

      if (hasTodayActivity && !Object.prototype.hasOwnProperty.call(history, todayKey)) {
        history = {
          ...history,
          [todayKey]: legacyToday,
        }
      }
    } catch {
      // ignore malformed legacy data
    }
  }

  try {
    storage.setItem(DAILY_HISTORY_STORAGE_KEY, JSON.stringify(history))
    storage.setItem(DAILY_HISTORY_MIGRATED_KEY, '1')
  } catch {
    // ignore storage errors
  }

  return history
}

export function getCurrentDailyStats(history: DailyHistory, todayKey: string): DailyStats {
  const existing = Object.prototype.hasOwnProperty.call(history, todayKey)
    ? history[todayKey]
    : null
  if (existing) return existing
  return {
    date: todayKey,
    completedSessions: 0,
    totalFocusMinutes: 0,
  }
}

export function recordCompletedFocusSession(
  history: DailyHistory,
  dateKey: string,
  focusMinutes: number
): DailyHistory {
  const existing = getCurrentDailyStats(history, dateKey)
  const minutesToAdd = toSafeNonNegativeInt(focusMinutes)
  return {
    ...history,
    [dateKey]: {
      date: dateKey,
      completedSessions: existing.completedSessions + 1,
      totalFocusMinutes: existing.totalFocusMinutes + minutesToAdd,
    },
  }
}

export function buildLastSevenDays(history: DailyHistory, todayKey: string): WeeklyHistoryDay[] {
  const days: WeeklyHistoryDay[] = []
  for (let offset = -(DAYS_IN_WEEK - 1); offset <= 0; offset += 1) {
    const dateKey = shiftDateKey(todayKey, offset)
    const hasRecord = Object.prototype.hasOwnProperty.call(history, dateKey)
    const entry = hasRecord ? history[dateKey] : null
    const dateObj = parseDateKey(dateKey)
    days.push({
      date: dateKey,
      label: SHORT_WEEKDAY_LABELS[dateObj.getDay()],
      completedSessions: entry ? entry.completedSessions : 0,
      totalFocusMinutes: entry ? entry.totalFocusMinutes : 0,
      hasRecord,
      isToday: dateKey === todayKey,
    })
  }
  return days
}

export function getWeeklyTotals(days: WeeklyHistoryDay[]): WeeklyTotals {
  return days.reduce<WeeklyTotals>(
    (acc, day) => ({
      totalSessions: acc.totalSessions + day.completedSessions,
      totalFocusMinutes: acc.totalFocusMinutes + day.totalFocusMinutes,
    }),
    { totalSessions: 0, totalFocusMinutes: 0 }
  )
}
