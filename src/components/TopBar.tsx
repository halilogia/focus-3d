import {
  CloudRain,
  EyeOff,
  Flower2,
  Maximize2,
  Minimize2,
  Plane,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { SCENE_CATALOG } from '../engine/scenes'
import type { SceneId } from '../types'

interface TopBarProps {
  sceneId: SceneId
  isActive: boolean
  soundEnabled: boolean
  isFullscreen: boolean
  onSelectScene: (id: SceneId) => void
  onToggleSound: () => void
  onOpenSettings: () => void
  onToggleZen: () => void
  onToggleFullscreen: () => void
}

const SCENE_ICONS: Record<SceneId, typeof Sparkles> = {
  cosmos: Sparkles,
  airplane: Plane,
  sanctuary: CloudRain,
  zen: Flower2,
}

export function TopBar({
  sceneId,
  isActive,
  soundEnabled,
  isFullscreen,
  onSelectScene,
  onToggleSound,
  onOpenSettings,
  onToggleZen,
  onToggleFullscreen,
}: TopBarProps) {
  return (
    <header className="top-bar">
      <div className="brand-mark">
        <span className={`brand-dot ${isActive ? 'is-active' : ''}`} aria-hidden="true" />
        <span className="brand-name">focus 3d</span>
      </div>

      <nav className="world-switcher" aria-label="Odak dünyaları">
        {SCENE_CATALOG.map((scene, index) => {
          const Icon = SCENE_ICONS[scene.id]
          const active = scene.id === sceneId
          return (
            <button
              key={scene.id}
              type="button"
              className={`world-pill ${active ? 'is-active' : ''}`}
              onClick={() => onSelectScene(scene.id)}
              title={`${scene.label} (${index + 1})`}
              aria-current={active ? 'true' : undefined}
              aria-pressed={active}
            >
              <Icon size={14} strokeWidth={1.8} />
              <span className="world-pill-label">{scene.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="top-actions">
        <button
          type="button"
          className={`icon-glass-btn ${!soundEnabled ? 'is-muted' : ''}`}
          onClick={onToggleSound}
          title={soundEnabled ? 'Sesi Kapat (M)' : 'Sesi Aç (M)'}
          aria-label={soundEnabled ? 'Sesi Kapat' : 'Sesi Aç'}
        >
          {soundEnabled ? (
            <Volume2 size={16} strokeWidth={1.75} />
          ) : (
            <VolumeX size={16} strokeWidth={1.75} />
          )}
        </button>

        <button
          type="button"
          className="icon-glass-btn"
          onClick={onOpenSettings}
          title="Ayarlar"
          aria-label="Ayarlar"
        >
          <SlidersHorizontal size={16} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          className="icon-glass-btn"
          onClick={onToggleZen}
          title="Zen Modu (H)"
          aria-label="Zen Modu"
        >
          <EyeOff size={16} strokeWidth={1.75} />
        </button>

        <button
          type="button"
          className="icon-glass-btn"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Tam Ekrandan Çık (F)' : 'Tam Ekran (F)'}
          aria-label={isFullscreen ? 'Tam Ekrandan Çık' : 'Tam Ekran'}
        >
          {isFullscreen ? (
            <Minimize2 size={16} strokeWidth={1.75} />
          ) : (
            <Maximize2 size={16} strokeWidth={1.75} />
          )}
        </button>
      </div>
    </header>
  )
}
