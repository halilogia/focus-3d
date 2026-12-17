import { useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react'

interface FocusDockProps {
  phaseLabel: string
  formattedTime: string
  progress: number
  isActive: boolean
  completedCycles: number
  totalCycles: number
  intention: string
  onChangeIntention: (value: string) => void
  onToggleActive: () => void
  onReset: () => void
  onSkip: () => void
}

export function FocusDock({
  phaseLabel,
  formattedTime,
  progress,
  isActive,
  completedCycles,
  totalCycles,
  intention,
  onChangeIntention,
  onToggleActive,
  onReset,
  onSkip,
}: FocusDockProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(intention)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setDraft(intention)
  }, [intention])

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editing])

  const commitIntention = () => {
    onChangeIntention(draft.trim())
    setEditing(false)
  }

  const clampedPct = Math.min(100, Math.max(0, progress * 100))

  return (
    <section className="focus-dock" aria-label="Odak zamanlayıcısı">
      <div className="dock-progress-track" aria-hidden="true">
        <div className="dock-progress-fill" style={{ width: `${clampedPct}%` }} />
      </div>

      <div className="dock-meta">
        <span className="dock-phase-label">{phaseLabel}</span>
        <div
          className="cycle-dots"
          aria-label={`${completedCycles} / ${totalCycles} döngü tamamlandı`}
        >
          {Array.from({ length: totalCycles }, (_, idx) => {
            const filled = idx < completedCycles
            return (
              <span
                key={idx}
                className={`cycle-dot ${filled ? 'is-filled' : ''}`}
                aria-hidden="true"
              />
            )
          })}
        </div>
      </div>

      <div className="dock-intention">
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            className="intention-input"
            value={draft}
            maxLength={60}
            placeholder="Neye odaklanıyorsun?"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitIntention}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') {
                commitIntention()
              } else if (e.key === 'Escape') {
                setDraft(intention)
                setEditing(false)
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={`intention-trigger ${intention ? 'has-value' : ''}`}
            onClick={() => setEditing(true)}
            title="Odak niyetini düzenle"
          >
            {intention || 'Neye odaklanıyorsun?'}
          </button>
        )}
      </div>

      <div className="dock-timer" aria-live="off">
        {formattedTime}
      </div>

      <div className="dock-controls">
        <button
          type="button"
          className="dock-secondary-btn"
          onClick={onReset}
          title="Sıfırla (R)"
          aria-label="Sıfırla"
        >
          <RotateCcw size={16} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          className={`dock-primary-btn ${isActive ? 'is-running' : ''}`}
          onClick={onToggleActive}
        >
          {isActive ? (
            <>
              <Pause size={16} strokeWidth={2} />
              <span>Duraklat</span>
            </>
          ) : (
            <>
              <Play size={16} strokeWidth={2} fill="currentColor" />
              <span>Başlat</span>
            </>
          )}
        </button>

        <button
          type="button"
          className="dock-secondary-btn"
          onClick={onSkip}
          title="Sonraki Aşamaya Geç"
          aria-label="Sonraki Aşamaya Geç"
        >
          <SkipForward size={16} strokeWidth={1.75} />
        </button>
      </div>
    </section>
  )
}
