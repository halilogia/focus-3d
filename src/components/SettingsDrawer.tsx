import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { TIMER_PRESETS } from '../state/useFocusStore'
import type { WeeklyTotals } from '../state/focusHistory'
import type {
  DailyStats,
  FocusSettings,
  QualityTier,
  TimerPreset,
  WeeklyHistoryDay,
} from '../types'

interface SettingsDrawerProps {
  isOpen: boolean
  settings: FocusSettings
  dailyStats: DailyStats
  weeklyHistory: WeeklyHistoryDay[]
  weeklyTotals: WeeklyTotals
  onClose: () => void
  onApplyPreset: (preset: TimerPreset) => void
  onUpdateSettings: (partial: Partial<FocusSettings>) => void
}

const QUALITY_OPTIONS: Array<{ value: QualityTier; label: string }> = [
  { value: 'auto', label: 'Otomatik' },
  { value: 'high', label: 'Yüksek' },
  { value: 'balanced', label: 'Dengeli' },
]

export function SettingsDrawer({
  isOpen,
  settings,
  dailyStats,
  weeklyHistory,
  weeklyTotals,
  onClose,
  onApplyPreset,
  onUpdateSettings,
}: SettingsDrawerProps) {
  const drawerRef = useRef<HTMLElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null
      closeButtonRef.current?.focus()
      return
    }
    if (previousFocusRef.current) {
      previousFocusRef.current.focus()
      previousFocusRef.current = null
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const handleFocusTrap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const drawer = drawerRef.current
      if (!drawer) return
      const focusables = drawer.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
      if (focusables.length === 0) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleFocusTrap)
    return () => window.removeEventListener('keydown', handleFocusTrap)
  }, [isOpen])

  const maxWeeklyMinutes = Math.max(
    1,
    ...weeklyHistory.map((day) => day.totalFocusMinutes)
  )
  const activePresetId =
    TIMER_PRESETS.find(
      (preset) =>
        preset.focusMinutes === settings.focusMinutes &&
        preset.shortBreakMinutes === settings.shortBreakMinutes &&
        preset.longBreakMinutes === settings.longBreakMinutes &&
        preset.cyclesBeforeLongBreak === settings.cyclesBeforeLongBreak
    )?.id ?? null

  return (
    <div
      className={`drawer-backdrop ${isOpen ? 'is-open' : ''}`}
      onClick={onClose}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      <aside
        ref={drawerRef}
        className={`settings-drawer ${isOpen ? 'is-open' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Ayarlar"
      >
        <div className="drawer-header">
          <h2 className="drawer-title">Ayarlar</h2>
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-glass-btn"
            onClick={onClose}
            aria-label="Ayarları Kapat"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        <div className="drawer-body">
          <section className="drawer-section">
            <h3 className="drawer-section-title">Önayarlar</h3>
            <div className="preset-grid">
              {TIMER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-pill ${activePresetId === preset.id ? 'is-active' : ''}`}
                  onClick={() => onApplyPreset(preset)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </section>

          <section className="drawer-section">
            <h3 className="drawer-section-title">Süreler</h3>

            <label className="slider-row">
              <div className="slider-header">
                <span>Odak</span>
                <span className="slider-value">{settings.focusMinutes} dk</span>
              </div>
              <input
                type="range"
                min={5}
                max={120}
                step={5}
                value={settings.focusMinutes}
                onChange={(e) =>
                  onUpdateSettings({ focusMinutes: Number(e.target.value) })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-header">
                <span>Kısa Mola</span>
                <span className="slider-value">{settings.shortBreakMinutes} dk</span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={1}
                value={settings.shortBreakMinutes}
                onChange={(e) =>
                  onUpdateSettings({ shortBreakMinutes: Number(e.target.value) })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-header">
                <span>Uzun Mola</span>
                <span className="slider-value">{settings.longBreakMinutes} dk</span>
              </div>
              <input
                type="range"
                min={5}
                max={45}
                step={5}
                value={settings.longBreakMinutes}
                onChange={(e) =>
                  onUpdateSettings({ longBreakMinutes: Number(e.target.value) })
                }
              />
            </label>

            <label className="slider-row">
              <div className="slider-header">
                <span>Uzun Mola Döngüsü</span>
                <span className="slider-value">{settings.cyclesBeforeLongBreak} oturum</span>
              </div>
              <input
                type="range"
                min={2}
                max={6}
                step={1}
                value={settings.cyclesBeforeLongBreak}
                onChange={(e) =>
                  onUpdateSettings({ cyclesBeforeLongBreak: Number(e.target.value) })
                }
              />
            </label>

            <div className="toggle-row">
              <span>Otomatik Geçiş</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoStartNext}
                className={`glass-switch ${settings.autoStartNext ? 'is-on' : ''}`}
                onClick={() =>
                  onUpdateSettings({ autoStartNext: !settings.autoStartNext })
                }
              >
                <span className="glass-switch-thumb" />
              </button>
            </div>
          </section>

          <section className="drawer-section">
            <h3 className="drawer-section-title">Ses &amp; Atmosfer</h3>

            <div className="toggle-row">
              <span>Ortam Sesi</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.soundEnabled}
                className={`glass-switch ${settings.soundEnabled ? 'is-on' : ''}`}
                onClick={() =>
                  onUpdateSettings({ soundEnabled: !settings.soundEnabled })
                }
              >
                <span className="glass-switch-thumb" />
              </button>
            </div>

            <label className="slider-row">
              <div className="slider-header">
                <span>Ses Düzeyi</span>
                <span className="slider-value">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(settings.soundVolume * 100)}
                onChange={(e) =>
                  onUpdateSettings({ soundVolume: Number(e.target.value) / 100 })
                }
              />
            </label>

            <div className="toggle-row">
              <span>Bitiş Zili</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.chimeEnabled}
                className={`glass-switch ${settings.chimeEnabled ? 'is-on' : ''}`}
                onClick={() =>
                  onUpdateSettings({ chimeEnabled: !settings.chimeEnabled })
                }
              >
                <span className="glass-switch-thumb" />
              </button>
            </div>

            <div className="toggle-row">
              <span>Binaural Odak (Kozmos)</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.binauralEnabled}
                className={`glass-switch ${settings.binauralEnabled ? 'is-on' : ''}`}
                onClick={() =>
                  onUpdateSettings({ binauralEnabled: !settings.binauralEnabled })
                }
              >
                <span className="glass-switch-thumb" />
              </button>
            </div>
          </section>

          <section className="drawer-section">
            <h3 className="drawer-section-title">Görüntü Kalitesi</h3>
            <div className="segmented-control">
              {QUALITY_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`segment-btn ${
                    settings.quality === option.value ? 'is-active' : ''
                  }`}
                  onClick={() => onUpdateSettings({ quality: option.value })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <section className="drawer-section" aria-label="Son 7 günlük odak geçmişi">
            <div className="weekly-header">
              <h3 className="drawer-section-title">Son 7 Gün</h3>
              <span className="weekly-total">
                {weeklyTotals.totalFocusMinutes} dk · {weeklyTotals.totalSessions} oturum
              </span>
            </div>

            <div className="weekly-chart" role="list">
              {weeklyHistory.map((day) => {
                const barHeightPercent =
                  day.hasRecord && day.totalFocusMinutes > 0
                    ? Math.max(12, Math.round((day.totalFocusMinutes / maxWeeklyMinutes) * 100))
                    : 0
                const dayAriaLabel = day.hasRecord
                  ? `${day.date}: ${day.completedSessions} oturum, ${day.totalFocusMinutes} dk`
                  : `${day.date}: Kayıt yok`

                return (
                  <div
                    key={day.date}
                    className={`weekly-day ${day.isToday ? 'is-today' : ''} ${
                      day.hasRecord ? 'has-record' : 'is-empty'
                    }`}
                    role="listitem"
                    title={dayAriaLabel}
                    aria-label={dayAriaLabel}
                  >
                    <span className="weekly-value">
                      {day.hasRecord ? day.totalFocusMinutes : '—'}
                    </span>
                    <div className="weekly-bar-track">
                      {day.hasRecord && day.totalFocusMinutes > 0 ? (
                        <div
                          className="weekly-bar-fill"
                          style={{ height: `${barHeightPercent}%` }}
                        />
                      ) : day.hasRecord ? (
                        <div className="weekly-bar-zero" />
                      ) : (
                        <div className="weekly-bar-empty" />
                      )}
                    </div>
                    <span className="weekly-label">{day.label}</span>
                  </div>
                )
              })}
            </div>

            <div className="drawer-summary">
              Bugün: {dailyStats.completedSessions} oturum · {dailyStats.totalFocusMinutes} dk
            </div>
          </section>
        </div>

        <div className="drawer-shortcuts">
          Boşluk: Başlat · R: Sıfırla · 1-4: Dünya · H: Zen · M: Ses · F: Tam Ekran
        </div>
      </aside>
    </div>
  )
}
