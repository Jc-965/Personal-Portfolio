import * as THREE from 'three'
import { POSE_PARS_GLSL } from './animalRig.ts'
import { LIGHT_GLSL, lightUniforms } from './surroundings.ts'

// World position and sunlight travel from the vertex stage to the fragment stage.
const VARYINGS = 'varying vec3 vAnimalWorld;\nvarying float vAnimalSun;\n'

// Read the slot of the vertex from the texture: six texels of pose, three rows of the transform, and the tint.
const SLOT_GLSL = /* glsl */ `
attribute float slot;
uniform highp sampler2D uAnimals;
vec4 animalRow[3];
vec3 animalTint;

void readAnimal() {
  int row = int(slot + .5);
  for (int i = 0; i < 6; i++) pose[i] = texelFetch(uAnimals, ivec2(i, row), 0);
  for (int i = 0; i < 3; i++) animalRow[i] = texelFetch(uAnimals, ivec2(6 + i, row), 0);
  animalTint = texelFetch(uAnimals, ivec2(9, row), 0).rgb;
}
`

// Pose the vertex in the model's own frame, then move it to the animal's place in the world.
const PLACE_GLSL = /* glsl */ `
vec4 animalPoint = vec4(posed(transformed), 1.);
transformed = vec3(dot(animalRow[0], animalPoint), dot(animalRow[1], animalPoint), dot(animalRow[2], animalPoint));
`

// Light each flat face like the land: sky light everywhere, sun where the face sees it, and the campfire nearby.
// A little of the coat's own colour is added so that an animal in shade keeps its markings.
const LIT_GLSL = /* glsl */ `
vec3 animalNormal = normalize(cross(dFdx(vAnimalWorld), dFdy(vAnimalWorld)));
outgoingLight = sunlit(diffuseColor.rgb, animalNormal, vAnimalSun)
  + firelight(diffuseColor.rgb, vAnimalWorld) + diffuseColor.rgb * .07;
`

/**
 * The material of the animal batch. Colours come from the models' vertex colours, and the shape and place of each
 * animal come from its row of `slots`, the texture that animalBatch.ts fills every frame. The animals take no
 * fog, so they stay readable at a distance.
 */
export function createAnimalMaterial(slots: THREE.Texture) {
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, lightUniforms(), { uAnimals: { value: slots } })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VARYINGS + LIGHT_GLSL + POSE_PARS_GLSL + SLOT_GLSL)
      .replace('#include <color_vertex>', 'readAnimal();\n#include <color_vertex>\nvColor.rgb *= animalTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PLACE_GLSL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' +
        'vAnimalWorld = (modelMatrix * vec4(transformed, 1.)).xyz;\n' +
        'vAnimalSun = pose[5].w * cloudShade(vAnimalWorld.xz);')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + VARYINGS + LIGHT_GLSL)
      .replace('#include <opaque_fragment>', LIT_GLSL + '#include <opaque_fragment>')
  }
  return material
}
