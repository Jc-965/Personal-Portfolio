import { useMemo } from 'react'
import * as THREE from 'three'
import { look } from './look.ts'

// Three's own lights for the animals, which use a built-in material. The land, plants, water, and sky light
// themselves from the shared look, and these lights are set to give the same result on an animal's coat.
export default function SceneLight() {
  const { horizon, sky, ground, sun, position } = useMemo(() => {
    const { uniforms, atmosphere } = look()
    const sky = (uniforms.uSkyLight.value as THREE.Color).clone()
    return {
      horizon: (uniforms.uHorizon.value as THREE.Color).clone(),
      sky,
      ground: sky.clone().multiplyScalar(.18).add((uniforms.uSunLight.value as THREE.Color).clone().multiplyScalar(.1)),
      sun: (uniforms.uSunLight.value as THREE.Color).clone(),
      position: atmosphere.sun.map(axis => axis * 100) as [number, number, number],
    }
  }, [])
  return (
    <>
      <color attach="background" args={[horizon]} />
      <hemisphereLight args={[sky, ground, Math.PI]} />
      <directionalLight position={position} intensity={Math.PI * 1.15} color={sun} />
    </>
  )
}
