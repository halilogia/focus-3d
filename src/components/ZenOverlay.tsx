interface ZenOverlayProps {
  formattedTime: string
  progress: number
  onExitZen: () => void
}

export function ZenOverlay({ formattedTime, progress, onExitZen }: ZenOverlayProps) {
  const clampedPct = Math.min(100, Math.max(0, progress * 100))

  return (
    <div className="zen-overlay">
      <div className="zen-progress-track" aria-hidden="true">
        <div className="zen-progress-fill" style={{ width: `${clampedPct}%` }} />
      </div>

      <button
        type="button"
        className="zen-exit-pill"
        onClick={onExitZen}
        title="Zen Modundan Çık (H veya Esc)"
        aria-label="Zen Modundan Çık"
      >
        <span className="zen-exit-time">{formattedTime}</span>
        <span aria-hidden="true">·</span>
        <span>Çık</span>
      </button>
    </div>
  )
}
