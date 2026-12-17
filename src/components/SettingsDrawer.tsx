import { X } from 'lucide-react'
import { TIMER_PRESETS } from '../state/useFocusStore'
import type { DailyStats, FocusSettings, QualityTier, TimerPreset } from '../types'

interface SettingsDrawerProps {
  isOpen: boolean
  settings: FocusSettings
  dailyStats: DailyStats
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
  onClose,
  onApplyPreset,
  onUpdateSettings,
}: SettingsDrawerProps) {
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
    >
      <aside
        className={`settings-drawer ${isOpen ? 'is-open' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Ayarlar"
      >
        <div className="drawer-header">
          <h2 className="drawer-title">Ayarlar</h2>
          <button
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

          <div className="drawer-summary">
            Bugün: {dailyStats.completedSessions} oturum · {dailyStats.totalFocusMinutes} dk
          </div>
        </div>

        <div className="drawer-shortcuts">
          Boşluk: Başlat · R: Sıfırla · 1-4: Dünya · H: Zen · M: Ses · F: Tam Ekran
        </div>
      </aside>
    </div>
  )
}
