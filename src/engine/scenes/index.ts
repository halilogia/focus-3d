import type { SceneId, SceneMeta } from '../../types'
import type { FocusScene } from '../types'
import { AirplaneScene } from './AirplaneScene'
import { CosmosScene } from './CosmosScene'
import { RainSanctuaryScene } from './RainSanctuaryScene'
import { ZenGardenScene } from './ZenGardenScene'

export const SCENE_CATALOG: readonly SceneMeta[] = [
  {
    id: 'cosmos',
    label: 'Kozmos',
    subtitle: 'Yerçekimi Tekilliği ve Astrolab',
    accent: '#a78bfa',
  },
  {
    id: 'airplane',
    label: 'Uçak Camı',
    subtitle: 'Stratosferde Geceden Şafağa',
    accent: '#f59e0b',
  },
  {
    id: 'sanctuary',
    label: 'Yağmurlu Kabin',
    subtitle: 'Kuzey Yağmur Köşkü',
    accent: '#38bdf8',
  },
  {
    id: 'zen',
    label: 'Zen Bahçesi',
    subtitle: 'Biyolüminesan Taş Avlu',
    accent: '#34d399',
  },
]

export function createFocusScene(id: SceneId): FocusScene {
  switch (id) {
    case 'cosmos':
      return new CosmosScene()
    case 'airplane':
      return new AirplaneScene()
    case 'sanctuary':
      return new RainSanctuaryScene()
    case 'zen':
      return new ZenGardenScene()
    default: {
      const exhaustive: never = id
      throw new Error(`Unknown scene id: ${String(exhaustive)}`)
    }
  }
}
