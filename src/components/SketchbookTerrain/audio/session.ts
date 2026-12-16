// One listening session: the engine, the instruments, the piece, and everything that makes the place audible,
// driven by one timer.
//
// A session belongs to one visit to one world. The soundscape component creates it on the first press that asks
// for sound and closes it when the scene unmounts.
import { atmosphereFor, type Mood } from '../atmosphere.ts'
import { activeWorld } from '../terrainCache.ts'
import { signals } from '../worldSignals.ts'
import { createAmbience, type Listener } from './ambience.ts'
import { createCreatures } from './creatures.ts'
import { createEngine } from './engine.ts'
import { createFoley } from './foley.ts'
import { createInstruments } from './instruments.ts'
import { createSong, type Song } from './song.ts'
import { createVisitor } from './visitor.ts'
import { createVoices } from './voices.ts'

// The timer wakes this often, and the piece schedules about 200 ms ahead of the audio clock on each wake.
const TICK_MS = 50
// A suspend or a close waits for the output fade to finish, so it does not click.
const FADE_MS = 260
// Gain in decibels for each world (Cedar Lake, Copper Bend, Glacier Pass) at each hour. Measured on offline
// renders, they bring every combination to the same loudness.
const NATURE_DB: Record<Mood, number[]> = { golden: [-.3, -.4, -.8], morning: [0, .8, .5], dusk: [.8, .6, 0] }
const MUSIC_DB: Record<Mood, number[]> = { golden: [-.3, 2.1, .2], morning: [-.1, 2, .4], dusk: [-3.3, .2, -3.2] }
const gain = (decibels = 0) => 10 ** (decibels / 20)

/** The gain of the nature layer and of the music in one world at one hour. */
export const layerTrim = (kind: number, mood: Mood) =>
  ({ nature: gain(NATURE_DB[mood][kind]), music: gain(MUSIC_DB[mood][kind]) })

export type Session = ReturnType<typeof createSession>

export function createSession(listener: Listener) {
  const world = activeWorld(), mood = atmosphereFor(world).mood
  const engine = createEngine(mood, layerTrim(world.kind, mood))
  const instruments = createInstruments(engine)
  const voices = createVoices(engine, world.kind)
  const foley = createFoley(engine, voices)
  const ambience = createAmbience(engine, voices, foley, world, mood, listener)
  const creatures = createCreatures(engine, voices, foley, listener.camera)
  const visitor = createVisitor(engine, voices, foley, world.kind, listener.camera, (x, z) => listener.sample(x, z))
  // The piece is built when the music is first switched on, which is also when the clarinet is fetched.
  let song: Song | null = null
  let wanted = false, nature = false
  let sleep = 0, ticks = 0
  // The slots still hold the animals of the last world until the frame loop writes this one's.
  signals.animalCount = 0
  signals.flock.count = 0

  const timer = window.setInterval(() => {
    if (!wanted || engine.ctx.state !== 'running') return
    const t = engine.ctx.currentTime
    // A fright among the animals fades over about five seconds.
    engine.scene.tension *= .99
    creatures.tick(t, nature)
    visitor.tick(t, nature)
    if (++ticks % 2 === 0) {
      ambience.steer(t, nature)
      visitor.steer(t, nature)
    }
    song?.tick()
  }, TICK_MS)

  return {
    /** Whether sound is coming out. A browser keeps the context suspended until the visitor's first press. */
    get running() {
      return engine.ctx.state === 'running'
    },

    /** Apply the two toggles. The context sleeps when both are off, while paused, and while the tab is hidden. */
    update(natureOn: boolean, music: boolean, paused: boolean) {
      window.clearTimeout(sleep)
      const waking = !wanted
      wanted = (natureOn || music) && !paused && !document.hidden
      nature = natureOn
      // The frame loop copies the animals for the soundscape only while it runs.
      signals.listening = wanted
      if (wanted && waking) creatures.forget()
      engine.setLayers(natureOn, music)
      if (!music) song?.stop()
      else if (wanted) {
        song ??= createSong(engine, instruments, world, mood)
        song.start()
      }
      engine.fade(wanted)
      if (wanted) void engine.ctx.resume().catch(() => {})
      else sleep = window.setTimeout(() => void engine.ctx.suspend().catch(() => {}), FADE_MS)
    },

    /** Fade out, then stop every source and close the context. */
    close() {
      window.clearInterval(timer)
      window.clearTimeout(sleep)
      wanted = false
      signals.listening = false
      engine.fade(false)
      window.setTimeout(() => {
        song?.dispose()
        ambience.dispose()
        visitor.dispose()
        engine.close()
      }, FADE_MS)
    },
  }
}
