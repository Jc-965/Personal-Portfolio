import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { refreshInterval } from '../../utils/pacing'
import { sketchFragmentShader } from './shaders/sketchEffect'

interface PaperProps {
  onReady: () => void
  onScale: (scale: number) => void
  paused: boolean
  photo: RefObject<((canvas: HTMLCanvasElement) => void) | null>
  /** Multisampling of the landscape target. Phones use two samples and other screens four. */
  samples?: number
}

// The landscape renders into one multisampled target with a depth texture, and one direct pass draws the ink
// lines from that depth. The target stores sRGB, which keeps the sky's gradients smooth in eight bits.
export default function SketchPostProcessing({ onReady, photo, onScale, paused, samples = 4 }: PaperProps) {
  const { gl, scene, camera, invalidate } = useThree()
  const context = gl.getContext() as WebGL2RenderingContext
  const linked = useRef(false)
  const ready = useRef(false)
  const firstFrame = useRef<WebGLSync | null>(null)
  const quality = useRef({ scale: 1, total: 0, count: 0, stable: 0 })
  const paper = useMemo(() => {
    const depth = new THREE.DepthTexture(1, 1)
    depth.type = THREE.UnsignedIntType
    depth.minFilter = depth.magFilter = THREE.NearestFilter
    const target = new THREE.WebGLRenderTarget(1, 1, { samples: Math.min(samples, gl.capabilities.maxSamples), depthTexture: depth })
    target.texture.colorSpace = THREE.SRGBColorSpace
    const material = new THREE.ShaderMaterial({
      uniforms: {
        inputBuffer: { value: target.texture },
        depthBuffer: { value: depth },
        texelSize: { value: new THREE.Vector2() },
        uLens: { value: new THREE.Vector3(.1, 460, 1) },
        uInk: { value: new THREE.Color(.2, .21, .3) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = position.xy * .5 + .5;
          gl_Position = vec4(position.xy, 0., 1.);
        }
      `,
      fragmentShader: sketchFragmentShader,
      depthWrite: false,
      depthTest: false,
    })
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    mesh.frustumCulled = false
    const screen = new THREE.Scene()
    screen.add(mesh)
    return { depth, target, mesh, screen, material, camera: new THREE.Camera() }
  }, [gl, samples])

  useEffect(() => {
    // Closing a dialog changes no Three objects, so demand mode needs an explicit wake.
    if (!paused) invalidate()
  }, [paused, invalidate])

  // While the camera rests and the visitor does nothing, the wind, water, and animals do not need every frame of
  // a fast display. The scene then draws about sixty times a second and returns to the full rate on any input.
  const pace = useRef({ drawn: 0, input: 0, position: new THREE.Vector3(), turn: new THREE.Quaternion() })
  useEffect(() => {
    const stamp = () => { pace.current.input = performance.now() }
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'] as const
    for (const type of events) window.addEventListener(type, stamp, { passive: true })
    return () => {
      for (const type of events) window.removeEventListener(type, stamp)
    }
  }, [])

  useEffect(() => {
    let live = true
    // Compile both passes before the first render. WebGL can link the programs in parallel.
    gl.setRenderTarget(paper.target)
    const landscape = gl.compileAsync(scene, camera)
    gl.setRenderTarget(null)
    const start = () => {
      if (!live) return
      linked.current = true
      invalidate()
    }
    Promise.all([landscape, gl.compileAsync(paper.screen, paper.camera)]).then(start, start)
    return () => {
      live = false
      if (firstFrame.current) {
        context.deleteSync(firstFrame.current)
        firstFrame.current = null
      }
      paper.depth.dispose()
      paper.target.dispose()
      paper.mesh.geometry.dispose()
      paper.material.dispose()
    }
  }, [gl, camera, scene, invalidate, paper, context])

  // Demand mode keeps the last frame under the guide and contact sheet. When playing,
  // ask for every display frame, even on a high-refresh screen.
  useFrame((_, delta) => {
    if (!linked.current) return
    // On some drivers the first real draw still builds pipelines after shader
    // linking. Poll without blocking or queuing more draws behind that work.
    if (firstFrame.current) {
      if (context.clientWaitSync(firstFrame.current, 0, 0) === context.TIMEOUT_EXPIRED) {
        invalidate()
        return
      }
      context.deleteSync(firstFrame.current)
      firstFrame.current = null
      ready.current = true
      onReady()
    }
    if (!paused) invalidate()
    const { target, material, screen } = paper
    const { width, height } = gl.domElement
    if (width < 1 || height < 1) return
    if (ready.current && paused && target.width === width && target.height === height) return

    const rhythm = pace.current
    const time = performance.now()
    const still = rhythm.position.equals(camera.position) && rhythm.turn.equals(camera.quaternion)
    if (ready.current && still && !photo.current && time - rhythm.input > 300 && time - rhythm.drawn < 15.5
      && target.width === width && target.height === height) return
    rhythm.drawn = time
    rhythm.position.copy(camera.position)
    rhythm.turn.copy(camera.quaternion)

    // Respond to sustained missed frames, ignoring tab switches and startup. Only try
    // increasing detail after several seconds of steady movement to avoid oscillating.
    const q = quality.current
    if (ready.current && delta > 0 && delta < .5) {
      q.total += delta * 1000
      q.count++
      if (q.count >= 18 || (q.count >= 5 && q.total > 300)) {
        const ratio = q.total / (q.count * Math.min(1000 / 60, refreshInterval()))
        q.stable = ratio < 1.06 ? q.stable + q.total : 0
        const previous = q.scale
        if (ratio > 1.18) q.scale = Math.max(.58, q.scale - (ratio > 2 ? .28 : .14))
        else if (q.stable > 5000) q.scale = Math.min(1, q.scale + .07)
        if (previous !== q.scale) {
          q.stable = 0
          onScale(q.scale)
        }
        q.count = q.total = 0
      }
    }
    target.setSize(width, height)
    material.uniforms.texelSize.value.set(1 / width, 1 / height)
    // The line keeps the same width on screen at any resolution scale.
    const lens = camera as THREE.PerspectiveCamera
    material.uniforms.uLens.value.set(lens.near, lens.far, Math.max(1, gl.getPixelRatio() * .85))
    // The first frame draws every object, in view or not, so each one's pipeline is built while the opening
    // drawing covers the scene. An object that first came into view mid-turn would otherwise stall that frame.
    const first = !ready.current && !firstFrame.current
    const culled: THREE.Object3D[] = []
    if (first) {
      scene.traverse(object => {
        if (!object.frustumCulled) return
        object.frustumCulled = false
        culled.push(object)
      })
    }
    gl.setRenderTarget(target)
    gl.render(scene, camera)
    gl.setRenderTarget(null)
    gl.render(screen, paper.camera)
    for (const object of culled) object.frustumCulled = true
    if (!ready.current) {
      firstFrame.current = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (firstFrame.current) {
        context.flush()
        invalidate()
      } else {
        ready.current = true
        onReady()
      }
    }
    // Read only on the frame a photo was requested, before the browser swaps the buffer.
    if (photo.current) {
      const take = photo.current
      photo.current = null
      take(gl.domElement)
    }
  }, 1)
  return null
}
