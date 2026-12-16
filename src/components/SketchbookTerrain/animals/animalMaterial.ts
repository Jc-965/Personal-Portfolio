import * as THREE from 'three'
import { POSE_PARS_GLSL } from './animalRig.ts'
import { LIGHT_GLSL, lightUniforms } from './surroundings.ts'

// World position and sunlight travel from the vertex stage to the fragment stage.
const VARYINGS = 'varying vec3 vAnimalWorld;\nvarying float vAnimalSun;\n'

// Light each flat face like the land: sky light everywhere, sun where the face sees it, and the campfire nearby.
// A little of the coat's own colour is added so that an animal in shade keeps its markings.
const LIT_GLSL = /* glsl */ `
vec3 animalNormal = normalize(cross(dFdx(vAnimalWorld), dFdy(vAnimalWorld)));
outgoingLight = sunlit(diffuseColor.rgb, animalNormal, vAnimalSun)
  + firelight(diffuseColor.rgb, vAnimalWorld) + diffuseColor.rgb * .07;
`

/**
 * The material of one animal. Its colours come from the model's vertex colours and its shape from `pose`, the
 * array that locomotion.ts fills every frame.
 *
 * Every animal has its own material, because each carries its own pose. They all compile to a single program:
 * the callback below has the same source for every animal, and only the uniform values differ. The animals take
 * no fog, so they stay readable at a distance.
 */
export function createAnimalMaterial(pose: Float32Array) {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lightUniforms(), { pose: { value: pose } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VARYINGS + LIGHT_GLSL + POSE_PARS_GLSL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = posed(transformed);')
      .replace('#include <project_vertex>', '#include <project_vertex>\n' +
        'vAnimalWorld = (modelMatrix * vec4(transformed, 1.)).xyz;\n' +
        'vAnimalSun = pose[5].w * cloudShade(vAnimalWorld.xz);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + VARYINGS + LIGHT_GLSL)
      .replace('#include <opaque_fragment>', LIT_GLSL + '#include <opaque_fragment>')
  }
  return material
}
