import * as THREE from 'three'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Creates a smooth radial gradient CanvasTexture for additive glows, halos, and particles.
 */
export function createRadialGlowTexture(
  stops: Array<[number, string]>,
  size = 256,
): THREE.CanvasTexture {
  const safeSize = Math.max(1, Math.round(Number.isFinite(size) ? size : 256))
  const canvas = document.createElement('canvas')
  canvas.width = safeSize
  canvas.height = safeSize
  const ctx = canvas.getContext('2d')

  if (ctx) {
    const half = safeSize * 0.5
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half)
    for (const [offset, color] of stops) {
      const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.min(1, offset)) : 0
      gradient.addColorStop(safeOffset, color)
    }
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, safeSize, safeSize)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Creates a soft layered cloud puff CanvasTexture using deterministic seeded overlapping lobes.
 */
export function createCloudPuffTexture(seed = 42, size = 256): THREE.CanvasTexture {
  const safeSize = Math.max(1, Math.round(Number.isFinite(size) ? size : 256))
  const canvas = document.createElement('canvas')
  canvas.width = safeSize
  canvas.height = safeSize
  const ctx = canvas.getContext('2d')

  if (ctx) {
    const rand = mulberry32(seed)
    ctx.clearRect(0, 0, safeSize, safeSize)

    const lobeCount = 14
    for (let i = 0; i < lobeCount; i++) {
      const angle = rand() * Math.PI * 2
      const dist = Math.pow(rand(), 0.7) * safeSize * 0.22
      const cx = safeSize * 0.5 + Math.cos(angle) * dist
      const cy = safeSize * 0.5 + Math.sin(angle) * dist * 0.75
      const r = safeSize * (0.18 + rand() * 0.2)
      const alpha = 0.12 + rand() * 0.14

      const grad = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r)
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`)
      grad.addColorStop(0.55, `rgba(240, 246, 255, ${(alpha * 0.45).toFixed(3)})`)
      grad.addColorStop(1, 'rgba(240, 246, 255, 0)')

      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/**
 * Creates a tileable RGBA DataTexture filled with pseudo-random values for procedural shaders.
 */
export function createNoiseTexture(size = 256): THREE.DataTexture {
  const safeSize = Math.max(1, Math.round(Number.isFinite(size) ? size : 256))
  const data = new Uint8Array(safeSize * safeSize * 4)
  const rand = mulberry32(1337 + safeSize)

  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.floor(rand() * 256)
    data[i + 1] = Math.floor(rand() * 256)
    data[i + 2] = Math.floor(rand() * 256)
    data[i + 3] = 255
  }

  const texture = new THREE.DataTexture(data, safeSize, safeSize, THREE.RGBAFormat)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
