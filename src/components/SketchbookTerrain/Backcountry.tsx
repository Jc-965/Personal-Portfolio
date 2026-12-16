import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { outerTerrain, terrainGrid } from './terrainCache.ts'
import { TERRAIN_SEGMENTS as N, terrainSlopes } from './terrainField.ts'
import { look } from './look.ts'
import { terrainVertexShader } from './shaders/terrainVertex'
import { terrainFragmentShader } from './shaders/terrainFragment'

// The land outside the sculptable square. It is the same world carried on to the horizon: its first ring repeats
// the valley's edge vertex for vertex, and it is painted by the terrain's own shader, so slopes, snow lines, and
// haze run across the boundary without a break.
function buildOuterLand() {
  const outer = outerTerrain()
  const grid = terrainGrid()
  if (!outer || !grid) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(outer.positions, 3))
  geometry.setAttribute('field', new THREE.BufferAttribute(outer.field, 4))
  geometry.setIndex(new THREE.BufferAttribute(outer.indices, 1))
  geometry.computeVertexNormals()
  const normals = geometry.attributes.normal as THREE.BufferAttribute

  // Normals must point up whichever way the triangles wind. The winding also says which side faces the sky, so
  // the far sides of the mountains can be culled.
  let up = 0
  for (let i = 0; i < normals.count; i++) up += normals.getY(i)
  const side = up < 0 ? THREE.BackSide : THREE.FrontSide
  if (up < 0) for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i))

  // The first ring takes the valley's own normals, so light does not change across the shared edge.
  const slopes = terrainSlopes(grid)
  const normal = new THREE.Vector3()
  for (let i = 0; i < Math.min(outer.ringSize, 4 * N); i++) {
    const k = i % N
    const [column, row] = [[k, 0], [N, k], [N - k, N], [0, N - k]][Math.floor(i / N)]
    const vertex = row * (N + 1) + column
    normal.set(-slopes[vertex * 2], 1, -slopes[vertex * 2 + 1]).normalize()
    normals.setXYZ(i, normal.x, normal.y, normal.z)
  }
  return { geometry, side }
}

export default function Backcountry() {
  const land = useMemo(() => buildOuterLand(), [])
  const geometry = land?.geometry
  const material = useMemo(() => new THREE.ShaderMaterial({
    defines: { OUTER: '' },
    uniforms: look().uniforms,
    vertexShader: terrainVertexShader,
    fragmentShader: terrainFragmentShader,
    side: land?.side ?? THREE.DoubleSide,
  }), [land])
  useEffect(() => () => {
    geometry?.dispose()
    material.dispose()
  }, [geometry, material])
  if (!geometry) return null
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}
