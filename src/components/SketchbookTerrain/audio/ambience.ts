// The sound of the place: looping beds for the wind, the leaves, the water, the insects, and the campfire, and the
// wildlife that keeps its own clocks. Every bed follows the world signals and what the ground around the listener
// is like, which is probed a few times a second: where the water is and whether it is a lake or a stream, and how
// much high ground closes the listener in.
import type { RefObject } from 'react'
import type { Camera, Group } from 'three'
import type { Mood } from '../atmosphere.ts'
import type { TerrainHeightSampler } from '../sketchbookCamera.ts'
import { signals } from '../worldSignals.ts'
import { WATER_LEVEL, type World } from '../worlds.ts'
import { clamp, rand, type Engine } from './engine.ts'
import type { Foley } from './foley.ts'
import type { Voices } from './voices.ts'

/** Level of the looping beds against the one-shot sounds on the ambience bus, about -4.5 dB. */
const BED_GAIN = .6

/** Who is listening and what is around them. `sample` may be replaced while the scene runs. */
export interface Listener {
  camera: RefObject<Camera | null>
  animals: RefObject<Group | null>
  sample: TerrainHeightSampler
}

// The air of each world: wind level, the filter that colours it, how much the leaves, grass, or snow hiss, how
// many birds there are, and the level, pitch, and pulse rate of the daytime insects.
const AIR = [
  // Cedar Lake: soft forest air, plenty of leaves, grasshoppers in the open meadow.
  { wind: .2, tone: 420, band: false, leaves: .11, leafTone: 3000, birds: 1,
    insects: .07, insectTone: 6800, pulse: 38 },
  // Copper Bend: a low, dry wind over sparse grass, and the hum of insects in the heat. The wind is a soft
  // low-pass and not a hissing band, because a band of noise near 1 kHz sounds like the river.
  { wind: .12, tone: 500, band: false, leaves: .04, leafTone: 5000, birds: .55,
    insects: .12, insectTone: 5600, pulse: 61 },
  // Glacier Pass: a cold wind, blown snow, and no insects. The wind is a soft low-pass here too, and the howl
  // over the ridges carries its character.
  { wind: .11, tone: 460, band: false, leaves: .026, leafTone: 6400, birds: .35,
    insects: 0, insectTone: 6000, pulse: 40 },
  // Carnegie Mellon: a quiet campus between classes. A light wind in the lawn trees, songbirds, and few insects.
  { wind: .13, tone: 440, band: false, leaves: .08, leafTone: 3400, birds: .8,
    insects: .035, insectTone: 6400, pulse: 44 },
]
// Seconds between bird phrases at each hour, before the world's own bird count is applied.
const BIRD_GAP: Record<Mood, [number, number]> = { morning: [1.1, 3.4], golden: [3, 8], dusk: [7, 15] }
// The ground is sampled in eight directions at these distances from the listener.
const PROBE_RADII = [3, 7, 13, 24]
const PROBE_DIRECTIONS = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4)])

export type Ambience = ReturnType<typeof createAmbience>

export function createAmbience(engine: Engine, voices: Voices, foley: Foley, world: World, mood: Mood,
  listener: Listener) {
  const { ctx } = engine
  const { camera, animals } = listener
  const sample: TerrainHeightSampler = (x, z) => listener.sample(x, z)
  const air = AIR[world.kind] ?? AIR[0]

  // The looping beds share one fader, so the wind, leaves, water, insects, and fire sit lower than the animals and
  // the visitor's own sounds, which play on the same bus.
  const bedBus = ctx.createGain()
  bedBus.gain.value = BED_GAIN
  bedBus.connect(engine.ambience)
  // A looping bed: noise through one filter into a gain that starts silent. `into` defaults to the bed fader.
  const bed = (buffer: AudioBuffer, type: BiquadFilterType, frequency: number, q: number,
    into: AudioNode = bedBus) => {
    const source = engine.loop(buffer), filter = ctx.createBiquadFilter(), level = ctx.createGain()
    filter.type = type
    filter.frequency.value = frequency
    filter.Q.value = q
    level.gain.value = 0
    source.connect(filter).connect(level).connect(into)
    return { source, filter, level }
  }
  const panner = () => {
    const pan = ctx.createStereoPanner()
    pan.connect(bedBus)
    return pan
  }
  const { pink, white } = engine.noise

  const wind = bed(pink, air.band ? 'bandpass' : 'lowpass', air.tone, air.band ? .6 : .5)
  // A narrow band of the wind sings as it crosses a ridge. It is strongest on the glacier.
  const howl = bed(pink, 'bandpass', 360, 14)
  howl.level.connect(engine.reverb)
  const leaves = bed(white, 'bandpass', air.leafTone, .6)
  const waterPan = panner()
  // The body of the water and its sparkle. A lake laps low and slow, and a stream runs brighter and steadier.
  const water = bed(pink, 'bandpass', 620, .7, waterPan)
  const brook = bed(white, 'bandpass', 1900, 1.6, waterPan)
  const firePan = panner()
  const fireBody = bed(pink, 'lowpass', 850, .5, firePan)
  const fireCrackle = bed(engine.clicks(4, 40, 0), 'bandpass', 2600, .7, firePan)
  const beds = [wind, howl, leaves, water, brook, fireBody, fireCrackle]
  const always: AudioScheduledSourceNode[] = beds.map(one => one.source)

  // Daytime insects: a band of hiss that an oscillator switches on and off many times a second.
  let insects: ReturnType<typeof bed> | null = null
  if (air.insects && mood !== 'dusk') {
    const pulse = ctx.createGain(), rate = ctx.createOscillator(), depth = ctx.createGain(), side = panner()
    side.pan.value = .35
    pulse.gain.value = .5
    rate.frequency.value = air.pulse
    depth.gain.value = .5
    rate.connect(depth).connect(pulse.gain)
    rate.start()
    pulse.connect(side)
    insects = bed(white, 'bandpass', air.insectTone, 7, pulse)
    always.push(insects.source, rate)
  }

  // Crickets at dusk: two steady tones that are gated into chirps of three pulses.
  const crickets = mood === 'dusk' && world.kind !== 2 ? [4350, 4720].map((pitch, i) => {
    const tone = ctx.createOscillator(), gate = ctx.createGain(), level = ctx.createGain(), side = panner()
    tone.frequency.value = pitch
    gate.gain.value = 0
    level.gain.value = 0
    side.pan.value = i ? .5 : -.42
    tone.connect(gate).connect(level).connect(side)
    tone.start()
    always.push(tone)
    return { gate, level, next: 0, period: i ? .61 : .53 }
  }) : []

  let ticks = 0
  // What the probe found: how near the water is, the direction to it, how much of it is open lake and not a
  // stream, and how much high ground stands around the listener. All run from 0 to 1.
  let shore = 0, shoreX = 0, shoreZ = 0, lake = world.kind === 1 ? 0 : 1, walls = 0
  // How much snow lies around the listener, which hushes the air.
  let snow = world.kind === 2 ? .4 : 0
  let nextBird = 0, nextFrog = 0, nextHawk = 0, nextIce = 0, nextPop = 0, nextCreak = 0

  const glide = (param: AudioParam, value: number, t: number, constant = .25) =>
    param.setTargetAtTime(value, t, constant)

  // Sample the ground around the listener. Water within thirteen units sets `shore` and the direction to it. Water
  // that is still there at the two far rings is a lake, and water that is not is a stream or a pool. Ground that
  // rises well above the listener counts toward `walls`.
  const probe = (x: number, z: number) => {
    const here = sample(x, z)
    let best = here <= WATER_LEVEL ? 1 : 0, sumX = 0, sumZ = 0, far = 0, enclosed = 0
    for (const [dx, dz] of PROBE_DIRECTIONS) {
      let wall = 0
      for (const radius of PROBE_RADII) {
        const height = sample(x + dx * radius, z + dz * radius)
        if (height <= WATER_LEVEL) {
          const weight = Math.max(0, 1 - radius / 16)
          best = Math.max(best, weight)
          sumX += dx * weight
          sumZ += dz * weight
          if (radius > 8) far++
        } else if (radius > 4) wall = Math.max(wall, clamp((height - here - 3) / (4 + radius * .25), 0, 1))
      }
      enclosed += wall
    }
    const length = Math.hypot(sumX, sumZ)
    shore = best
    shoreX = length > .01 ? sumX / length : 0
    shoreZ = length > .01 ? sumZ / length : 0
    if (best > 0) lake += (clamp((far - 3.5) / 3, 0, 1) - lake) * .35
    walls = clamp(enclosed / 5, 0, 1)
  }

  // Set the level and colour of every bed from the listener's position and the world signals.
  const steerBeds = (t: number, eye: Camera['position'], detail: number, high: number, audible: boolean) => {
    const { strength, gust } = signals.wind
    // The wind breathes by itself as well, so the air is never frozen while the scene reports no gusts.
    const breath = .5 + .5 * Math.sin(t * .21) * Math.sin(t * .13 + 1.7)
    const blow = clamp(strength * .6 + gust * .6 + breath * .18, 0, 1.2)
    const shelter = signals.shelter * (1 - high)
    const calm = mood === 'morning' ? .8 : mood === 'dusk' ? .9 : 1
    glide(wind.level.gain, air.wind * calm * (.35 + blow) * (1 + high * .6) * (1 - shelter * .45), t)
    glide(wind.filter.frequency, air.tone * (1 + blow * .9 + high * .5), t, .4)
    // The howl needs something to blow across: it grows on high ground and between walls of rock.
    const exposed = .6 + .5 * Math.max(high, walls)
    glide(howl.level.gain, (world.kind === 2 ? .14 : .07) * (gust + breath * .5) * exposed, t, .5)
    glide(howl.filter.frequency, 330 + 160 * gust + 40 * Math.sin(t * .37), t, .6)
    // Leaves answer the gusts, and there are more of them to hear under the trees. In the open the same bed is
    // the thinner, higher swish of grass.
    const flutter = .8 + .2 * Math.sin(t * 1.3)
    const cover = (.35 + .9 * shelter) * (1 - .5 * snow)
    glide(leaves.level.gain, air.leaves * (.105 + .7 * blow) * cover * detail * flutter, t, .2)
    glide(leaves.filter.frequency, air.leafTone * (1.45 - .45 * shelter), t, .8)

    // Snow swallows the high end of everything, and so does the height of the view from above.
    snow += ((signals.surface === 'snow' ? 1 : world.kind === 2 ? .4 : 0) - snow) * .06
    engine.setAir(1 - .7 * snow * (1 - high), t)
    // High ground around the listener returns their sounds.
    engine.space += (walls * (1 - high) - engine.space) * .2

    // Water: louder as the shore nears and panned toward it. A lake laps in slow swells, and a stream keeps a
    // steady, brighter rush.
    const swell = .62 + .38 * Math.sin(t * 1.9 + Math.sin(t * .7) * 1.4), run = .9 + .1 * Math.sin(t * 5.3)
    const wet = shore * shore * detail
    glide(water.level.gain, wet * (.028 + .03 * lake) * (run + (swell - run) * lake), t, .18)
    glide(water.filter.frequency, 900 - 280 * lake, t, .5)
    glide(brook.level.gain, wet * (.016 - .006 * lake) * (.8 + .2 * Math.sin(t * 7.1)), t, .15)
    glide(brook.filter.frequency, (2500 - 600 * lake) * (1 + .18 * Math.sin(t * 3.3)), t, .2)
    const toShore = engine.place(camera.current, eye.x + shoreX * 8, eye.y, eye.z + shoreZ * 8)
    glide(waterPan.pan, toShore.pan * (1 - shore * .4), t, .3)

    // Insects sing in warm, open, still air: less under trees, on snow, in a gust, or at a height.
    if (insects) {
      const open = world.kind === 1 ? 1 : (1 - shelter) * (signals.surface === 'grass' ? 1 : .35)
      const warm = mood === 'golden' ? 1 : .55
      const waves = (.55 + .45 * Math.sin(t * .17)) * (1 - gust * .5)
      glide(insects.level.gain, air.insects * open * warm * detail * waves, t, .5)
    }
    for (const cricket of crickets) glide(cricket.level.gain, .04 * detail * (.6 + .4 * shore), t, .5)

    // The campfire: a soft roar and a crackle within about 25 units, a little louder at dusk. Standing still
    // beside it warms the piece.
    const fire = signals.fire
    let burning = 0, resting = false
    if (fire) {
      const where = engine.place(camera.current, fire.x, fire.y, fire.z, 7)
      burning = where.gain * clamp(1 - where.distance / 25, 0, 1) * (mood === 'dusk' ? 1.3 : 1)
      resting = where.distance < 9 && signals.mode === 'explore' && signals.walkSpeed < .6
      glide(firePan.pan, where.pan, t, .2)
      glide(fireBody.filter.frequency, 500 + 700 * where.gain, t)
      if (audible && burning > .03 && t >= nextPop) {
        voices.pop(t + .02, where, .34 * rand(.4, 1) * burning / where.gain)
        nextPop = t + rand(.07, .55)
      }
    }
    engine.scene.hearth += ((resting ? 1 : 0) - engine.scene.hearth) * (resting ? .025 : .04)
    glide(fireBody.level.gain, burning * .17 * (.85 + .15 * Math.sin(t * 9.1)), t, .12)
    glide(fireCrackle.level.gain, burning * .45, t, .15)
  }

  // Birds, frogs, the hawk, the ice, and the trees each keep their own clock.
  const wildlife = (t: number, eye: Camera['position'], detail: number) => {
    if (t >= nextBird) {
      const [low, high] = BIRD_GAP[mood]
      nextBird = t + rand(low, high) / air.birds
      // The birds fall silent for a while after a fright.
      if (Math.random() < detail + .1 && engine.scene.tension < .5) {
        // Most phrases come from a bird that is really there. The rest come from the trees around the listener.
        const flock = animals.current?.children ?? []
        let bird: Group['children'][number] | undefined
        for (let i = 0, seen = 0; i < flock.length; i++) {
          if (flock[i].name === 'bird' && Math.random() < 1 / ++seen) bird = flock[i]
        }
        const level = .1 * (mood === 'morning' ? 1.15 : 1)
        if (bird && Math.random() < .65) {
          // A bird on the wing gives short flight calls. A settled one sings a whole phrase.
          const { x, y, z } = bird.position, action = bird.userData.action
          const flying = (action === 'soar' || action === 'glide') && Math.random() < .6
          voices.birdsong(t + .03, engine.place(camera.current, x, y, z, 16), level, flying ? 'chip' : undefined)
        } else {
          const bearing = rand(0, Math.PI * 2), range = rand(9, 34)
          voices.birdsong(t + .03, engine.place(camera.current, eye.x + Math.cos(bearing) * range, eye.y + rand(2, 9),
            eye.z + Math.sin(bearing) * range, 16), level)
        }
      }
    }
    if (mood === 'dusk' && world.kind !== 2 && shore > .15 && t >= nextFrog) {
      nextFrog = t + rand(1.1, 4.2) / (.4 + shore)
      const range = 3 + (1 - shore) * 11
      voices.frog(t + .03, engine.place(camera.current, eye.x + shoreX * range + rand(-3, 3), eye.y - 1,
        eye.z + shoreZ * range + rand(-3, 3), 9))
    }
    if (world.kind === 1 && mood !== 'dusk' && t >= nextHawk) {
      if (nextHawk) {
        const bearing = rand(0, Math.PI * 2)
        voices.hawk(t + .03, engine.place(camera.current, eye.x + Math.cos(bearing) * 60, eye.y + 25,
          eye.z + Math.sin(bearing) * 60, 30))
      }
      nextHawk = t + rand(24, 70)
    }
    if (world.kind === 2 && t >= nextIce) {
      if (nextIce) {
        const bearing = rand(0, Math.PI * 2), range = rand(25, 55)
        voices.ice(t + .03, engine.place(camera.current, eye.x + Math.cos(bearing) * range, eye.y - 2,
          eye.z + Math.sin(bearing) * range, 30))
      }
      nextIce = t + rand(16, 48)
    }
    // A strong gust under the trees leans on a trunk somewhere close.
    if (signals.wind.gust > .55 && signals.shelter > .45 && detail > .6 && t >= nextCreak) {
      const bearing = rand(0, Math.PI * 2), range = rand(4, 11)
      foley.creak(t + .03, engine.place(camera.current, eye.x + Math.cos(bearing) * range, eye.y + 2,
        eye.z + Math.sin(bearing) * range, 10))
      nextCreak = t + rand(5, 14)
    }
    // Each cricket chirp is three short pulses of its tone.
    for (const cricket of crickets) {
      if (cricket.next < t) cricket.next = t + rand(0, cricket.period)
      while (cricket.next < t + .3) {
        for (let pulse = 0; pulse < 3; pulse++) {
          const at = cricket.next + pulse * .034
          cricket.gate.gain.setValueAtTime(0, at)
          cricket.gate.gain.linearRampToValueAtTime(1, at + .006)
          cricket.gate.gain.linearRampToValueAtTime(0, at + .02)
        }
        cricket.next += cricket.period * rand(.94, 1.08)
      }
    }
  }

  return {
    /**
     * Read the world and steer every bed. Call it about ten times a second while the context is running. With
     * `audible` false the beds are still steered, because the bus that carries them is silent, and no one-shot
     * plays.
     */
    steer(t: number, audible: boolean) {
      const eye = camera.current?.position
      if (!eye) return
      // The higher the listener floats above the ground, the more wind and the less detail there is to hear.
      const high = clamp((eye.y - Math.max(sample(eye.x, eye.z), WATER_LEVEL) - 3) / 32, 0, 1)
      const detail = 1 - .75 * high
      if (++ticks % 2 === 0) probe(eye.x, eye.z)
      steerBeds(t, eye, detail, high, audible)
      if (audible) wildlife(t, eye, detail)
    },

    dispose() {
      for (const source of always) source.stop()
    },
  }
}
