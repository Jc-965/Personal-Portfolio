import { useMemo, useRef, useEffect, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { getTerrainHeight } from '../terrainField.ts'
import { createPlacements, placementRandom, type PlacementOptions } from '../placement.ts'
import { animalFactories, type AnimalType } from './animalDefinitions'

const ANIMAL_COLORS: Record<AnimalType, string> = {
  capybara: '#ab8555',
  tasmanianDevil: '#5e4336',
  scotty: '#393838',
  deer: '#bc8d60',
  bird: '#587f73',
  rabbit: '#cfba9a',
}

/** Height of a walking animal's origin above the ground. */
const GROUND_CLEARANCE = 0.8
/** Share of the gap to the sculpted ground height that an animal closes each frame. */
const DEFORM_LERP = 0.04

interface AnimalsProps {
  isMobile: boolean
  /** Receives the group whose children are the animal meshes, in the order of the placement. */
  animalsRef: RefObject<THREE.Group | null>
  /** The animal the visitor is carrying. The animation leaves it alone. */
  carriedRef: RefObject<THREE.Mesh | null>
  getDeformOffset: (worldX: number, worldZ: number) => number
}

export default function Animals({ isMobile, animalsRef, carriedRef, getDeformOffset }: AnimalsProps) {
  const animalData = useMemo(() => {
    const rand = placementRandom(54321)
    const animals: { type: AnimalType; geo: THREE.BufferGeometry; position: THREE.Vector3; rotation: number; scale: number; isFlying: boolean }[] = []
    const specs: { type: AnimalType; count: number; minDist?: number; filter: PlacementOptions['filter'] }[] = [
      {
        type: 'capybara',
        count: isMobile ? 1 : 5,
        filter: sample => sample.moisture > 0.58 && sample.height < 3.2 && sample.slope < 0.56,
      },
      {
        type: 'tasmanianDevil',
        count: isMobile ? 1 : 2,
        filter: sample => sample.height > -0.5 && sample.height < 6.8 && sample.slope < 0.64 && sample.moisture < 0.68,
      },
      {
        type: 'deer',
        count: isMobile ? 2 : 4,
        filter: sample => sample.height > -0.2 && sample.height < 7.4 && sample.slope < 0.58 && (sample.meadow > 0.24 || sample.forest > 0.45),
      },
      {
        type: 'rabbit',
        count: isMobile ? 2 : 4,
        filter: sample => sample.height > -0.6 && sample.height < 5.8 && sample.slope < 0.44 && sample.meadow > 0.34,
      },
      {
        type: 'bird',
        count: isMobile ? 1 : 2,
        filter: sample => sample.height > 1.2 && sample.height < 10.8 && sample.slope < 0.76,
      },
      {
        type: 'scotty',
        count: isMobile ? 1 : 3,
        minDist: 3.8,
        filter: sample => (
          sample.height > -0.4 &&
          sample.height < 5.8 &&
          sample.slope < 0.5 &&
          (sample.meadow > 0.2 || sample.forest > 0.22)
        ),
      },
    ]

    // One geometry per species, shared by its animals.
    for (const spec of specs) {
      const geometry = animalFactories[spec.type]()
      const placements = createPlacements({
        count: spec.count,
        rangeX: 104,
        rangeZ: 104,
        minDist: spec.minDist ?? 4.8,
        seed: Math.floor(rand() * 100000),
        scaleRange: [0.92, 1.38],
        filter: spec.filter,
      })

      placements.forEach(item => {
        const isFlying = spec.type === 'bird'
        const position = item.position.clone()
        if (isFlying) position.y += 4.5 + rand() * 3.5

        animals.push({
          type: spec.type,
          geo: geometry,
          position,
          rotation: item.rotation,
          scale: spec.type === 'scotty' ? 3.45 + rand() * 0.5 : spec.type === 'bird' ? 2.4 : 3.0 + rand() * 1.7,
          isFlying,
        })
      })
    }

    return animals
  }, [isMobile])

  useEffect(() => {
    return () => {
      const disposed = new Set<THREE.BufferGeometry>()
      animalData.forEach(animal => {
        if (!disposed.has(animal.geo)) {
          animal.geo.dispose()
          disposed.add(animal.geo)
        }
      })
    }
  }, [animalData])

  const smoothDeformY = useRef<Float32Array | null>(null)

  // Each animal moves on a closed path around its home position (data.position). The path is a function of time
  // alone, and `phase` and the index-based speeds keep animals of one species out of step.
  useFrame(({ clock }) => {
    if (!animalsRef.current) return

    const time = clock.getElapsedTime()
    if (!smoothDeformY.current || smoothDeformY.current.length !== animalData.length) {
      smoothDeformY.current = new Float32Array(animalData.length)
    }

    animalsRef.current.children.forEach((child, index) => {
      const data = animalData[index]
      if (!data || carriedRef.current === child) return

      const phase = index * 2.71828

      if (data.isFlying) {
        const radius = 4 + (index % 3) * 1.5
        const speed = 0.25 + (index % 4) * 0.06
        const bankAngle = Math.sin(time * speed * 0.5 + phase) * 0.15
        child.position.x = data.position.x + Math.sin(time * speed + phase) * radius
        child.position.z = data.position.z + Math.cos(time * speed + phase) * radius
        child.position.y = data.position.y + Math.sin(time * 1.5 + phase) * 1.5 + Math.sin(time * 0.4 + phase * 0.3) * 2.0
        child.rotation.y = Math.atan2(Math.cos(time * speed + phase), -Math.sin(time * speed + phase))
        child.rotation.z = Math.sin(time * speed + phase) * 0.35 + bankAngle
        child.rotation.x = Math.sin(time * 3.0 + phase) * 0.08
        return
      }

      let nextX = child.position.x
      let nextZ = child.position.z
      let yBonus = 0

      switch (data.type) {
        case 'rabbit': {
          // A 3.5 s cycle: one 0.8 s hop in a new direction, then a pause.
          const hopCycle = (time * 1.0 + phase) % 3.5
          const isHopping = hopCycle < 0.8
          if (isHopping) {
            const hopT = hopCycle / 0.8
            const direction = Math.floor((time * 1.0 + phase) / 3.5) * 1.618
            nextX = data.position.x + Math.sin(phase + direction) * hopT * 1.4
            nextZ = data.position.z + Math.cos(phase + direction) * hopT * 1.4
            yBonus = Math.sin(hopT * Math.PI) * 1.8
            child.rotation.x = Math.sin(hopT * Math.PI) * 0.25
            child.rotation.y = phase + direction
          } else {
            const settleT = (hopCycle - 0.8) / 2.7
            child.rotation.y = data.rotation + Math.sin(time * 2.0 + phase) * 0.5
            child.rotation.x = 0
            child.rotation.z = Math.sin(time * 8.0 + phase) * 0.02 * (settleT < 0.3 ? 1 : 0)
          }
          break
        }
        case 'deer': {
          const walkSpeed = 0.12 + (index % 3) * 0.04
          const wanderRadius = 3.5 + (index % 2) * 1.5
          nextX = data.position.x + Math.sin(time * walkSpeed + phase) * wanderRadius
          nextZ = data.position.z + Math.cos(time * walkSpeed * 0.7 + phase) * wanderRadius * 0.7
          yBonus = Math.abs(Math.sin(time * walkSpeed * 3.5 + phase)) * 0.2
          child.rotation.y = Math.atan2(
            Math.cos(time * walkSpeed + phase) * walkSpeed,
            -Math.sin(time * walkSpeed * 0.7 + phase) * walkSpeed * 0.7,
          )
          child.rotation.x = Math.sin(time * walkSpeed * 2.5 + phase) * 0.06
          if (Math.sin(time * 0.15 + phase * 3.0) > 0.92) {
            child.rotation.x = -0.08
          }
          break
        }
        case 'capybara': {
          const ambleSpeed = 0.06 + (index % 3) * 0.025
          nextX = data.position.x + Math.sin(time * ambleSpeed + phase) * 2.0
          nextZ = data.position.z + Math.cos(time * ambleSpeed * 0.5 + phase) * 1.4
          child.rotation.y = data.rotation + Math.sin(time * ambleSpeed + phase) * 0.6
          const grazeCycle = Math.sin(time * 0.35 + phase)
          child.rotation.x = grazeCycle > 0.6 ? (grazeCycle - 0.6) * 0.6 : 0
          child.rotation.z = Math.sin(time * 0.4 + phase) * 0.04
          break
        }
        case 'scotty': {
          const trotSpeed = 0.22
          nextX = data.position.x + Math.sin(time * trotSpeed + phase) * 2.8
          nextZ = data.position.z + Math.cos(time * trotSpeed * 0.8 + phase) * 2.0
          yBonus = Math.abs(Math.sin(time * trotSpeed * 5.0 + phase)) * 0.25
          child.rotation.y = data.rotation + Math.sin(time * trotSpeed + phase) * 0.7
          child.rotation.z = Math.sin(time * 4.0 + phase) * 0.08
          child.rotation.x = Math.sin(time * 6.0 + phase) * 0.03
          break
        }
        case 'tasmanianDevil': {
          const dartSpeed = 0.3 + (index % 3) * 0.1
          const dartRadius = 2.0 + (index % 2) * 1.0
          nextX = data.position.x + Math.sin(time * dartSpeed + phase) * dartRadius
          nextZ = data.position.z + Math.cos(time * dartSpeed * 1.3 + phase) * dartRadius * 0.8
          child.rotation.y = data.rotation + Math.sin(time * dartSpeed + phase) * 1.0
          child.rotation.x = Math.sin(time * 3.0 + phase) * 0.12
          child.rotation.z = Math.sin(time * 2.0 + phase) * 0.08
          if (Math.sin(time * 1.2 + phase * 5.0) > 0.95) {
            child.rotation.y += 0.5
          }
          break
        }
        case 'bird':
          return
        default: {
          const exhaustiveCheck: never = data.type
          return exhaustiveCheck
        }
      }

      child.position.x = nextX
      child.position.z = nextZ

      // Stand on the terrain and ease toward the sculpted height.
      const baseY = getTerrainHeight(nextX, nextZ)
      const rawDeform = getDeformOffset(nextX, nextZ)
      smoothDeformY.current![index] += (rawDeform - smoothDeformY.current![index]) * DEFORM_LERP
      child.position.y = baseY + smoothDeformY.current![index] + GROUND_CLEARANCE + yBonus

      // AnimalInteraction leaves a new home in userData.basePosition when an animal is dropped.
      const persistedBase = child.userData.basePosition as THREE.Vector3 | undefined
      if (persistedBase) {
        data.position.copy(persistedBase)
        child.userData.basePosition = undefined
      }
    })
  })

  return (
    <group ref={animalsRef}>
      {animalData.map((animal, index) => (
        <mesh
          key={index}
          geometry={animal.geo}
          position={animal.position}
          rotation={[0, animal.rotation, 0]}
          scale={animal.scale}
          onUpdate={mesh => {
            if (!mesh.userData.basePosition) {
              mesh.userData.basePosition = animal.position.clone()
            }
          }}
        >
          <meshStandardMaterial color={ANIMAL_COLORS[animal.type]} roughness={0.88} />
        </mesh>
      ))}
    </group>
  )
}
