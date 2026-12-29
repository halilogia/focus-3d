import * as THREE from 'three'

function disposeMaterialTextures(
  material: THREE.Material,
  disposedTextures: Set<THREE.Texture>,
): void {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture && !disposedTextures.has(value)) {
      disposedTextures.add(value)
      value.dispose()
    }
  }

  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      const val = uniform?.value
      if (val instanceof THREE.Texture && !disposedTextures.has(val)) {
        disposedTextures.add(val)
        val.dispose()
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (item instanceof THREE.Texture && !disposedTextures.has(item)) {
            disposedTextures.add(item)
            item.dispose()
          }
        }
      }
    }
  }
}

/**
 * Recursively disposes geometries, materials, and material/uniform textures
 * owned by an Object3D subtree without touching shared scene environment maps.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>()
  const disposedMaterials = new Set<THREE.Material>()
  const disposedTextures = new Set<THREE.Texture>()

  root.traverse((obj) => {
    const renderable = obj as THREE.Object3D & {
      geometry?: THREE.BufferGeometry
      material?: THREE.Material | THREE.Material[]
    }

    // THREE.Sprite shares a module-level singleton geometry across all sprites.
    if (
      !(obj instanceof THREE.Sprite) &&
      renderable.geometry &&
      !disposedGeometries.has(renderable.geometry)
    ) {
      disposedGeometries.add(renderable.geometry)
      renderable.geometry.dispose()
    }

    if (obj instanceof THREE.InstancedMesh) {
      obj.dispose()
    }

    if (renderable.material) {
      const materials = Array.isArray(renderable.material)
        ? renderable.material
        : [renderable.material]
      for (const material of materials) {
        if (material && !disposedMaterials.has(material)) {
          disposedMaterials.add(material)
          disposeMaterialTextures(material, disposedTextures)
          material.dispose()
        }
      }
    }
  })

  if (root instanceof THREE.Scene && root.background instanceof THREE.Texture) {
    if (!disposedTextures.has(root.background)) {
      disposedTextures.add(root.background)
      root.background.dispose()
    }
    root.background = null
  }
}
