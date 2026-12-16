// The arranger. It walks the form in score.ts one sixteenth note at a time, slightly ahead of the audio clock, and
// decides at every bar line which layers play, from the section, the hour, and what the visitor is doing.
import { readRidge } from '../../ridgeProfile.ts'
import type { Mood } from '../atmosphere.ts'
import { WALK_SPEED } from '../controls.ts'
import { MIDI, duration, isRest, readScore } from '../rhythm.ts'
import { seededRandom } from '../seededRandom.ts'
import { signals } from '../worldSignals.ts'
import type { World } from '../worlds.ts'
import { clamp, pick, type Engine } from './engine.ts'
import type { Instruments } from './instruments.ts'
import {
  ARPEGGIOS, BASS_LINES, BIOME_SOUND, CHORDS, COMPS, DRUMS, FILLS, FORM, HAND_GHOSTS, LOOP_FROM, MELODIES,
  PROGRESSIONS, SHAKER, SPARKLE_CELLS, approach, chordAt, toChordTone,
  type Bar, type Chord, type DrumPattern, type MelodyNote,
} from './score.ts'

/** How far ahead of the audio clock notes are scheduled, in seconds. */
const LOOKAHEAD = .2
// Layers change level at bar lines with this time constant, which takes about a second and a half to settle.
const LAYER_FADE = .45

export type Song = ReturnType<typeof createSong>

export function createSong(engine: Engine, instruments: Instruments, world: World, mood: Mood) {
  const { ctx } = engine
  const biome = BIOME_SOUND[world.kind] ?? BIOME_SOUND[0]
  // The same world always makes the same choices, and each pass through the form draws fresh ones.
  const random = seededRandom(world.seed * 7 + world.kind * 131 + 1)
  const tempo = biome.tempo + world.seed % 3 - 1
  const sixteenth = 15 / tempo
  const sparse = mood !== 'golden'
  const wet = mood === 'dusk' ? 1.45 : 1

  // One channel per instrument: a fader that the arranger moves, a fixed trim, a pan, and a reverb send.
  const channel = (trim: number, pan: number, send: number, insert?: AudioNode) => {
    const fader = ctx.createGain(), level = ctx.createGain(), side = ctx.createStereoPanner()
    fader.gain.value = 0
    level.gain.value = trim
    side.pan.value = pan
    if (insert) fader.connect(insert).connect(level)
    else fader.connect(level)
    level.connect(side).connect(engine.music)
    if (send) {
      const tail = ctx.createGain()
      tail.gain.value = send * wet
      side.connect(tail).connect(engine.reverb)
    }
    return fader
  }
  // The electric piano gets a gentle tremolo. The pad passes through a gain that dips under every kick.
  const tremolo = ctx.createGain(), wobble = ctx.createOscillator(), wobbleDepth = ctx.createGain()
  wobble.frequency.value = 4.4
  wobbleDepth.gain.value = biome.keys === 'epiano' ? .09 : .03
  wobble.connect(wobbleDepth).connect(tremolo.gain)
  wobble.start()
  const duck = ctx.createGain()
  const mix = {
    keys: channel(.8, -.14, .22, tremolo),
    pad: channel(.85, 0, .34, duck),
    bass: channel(.62, 0, 0),
    kick: channel(.66, 0, 0),
    snare: channel(.9, .1, .2),
    hats: channel(.5, .26, .06),
    shaker: channel(.5, -.3, .08),
    lead: channel(1, .08, .34),
    sparkle: channel(.8, .3, .5),
    warm: channel(.9, 0, .3),
  }
  const pad = instruments.pad(mix.pad, biome.padSpread, mood === 'morning' ? 1500 : 1050)
  // A second, darker pad an octave down. It comes in while the visitor rests by the fire.
  const warm = instruments.pad(mix.warm, 4, 480)
  // Vinyl crackle: sparse clicks over a faint hiss, always on under the music.
  const crackle = engine.loop(engine.clicks(6, 9, .03))
  const crackleTone = ctx.createBiquadFilter(), crackleLevel = ctx.createGain()
  crackleTone.type = 'highpass'
  crackleTone.frequency.value = 1300
  crackleLevel.gain.value = .12
  crackle.connect(crackleTone).connect(crackleLevel).connect(engine.music)

  let playing = false
  let score = readScore(readRidge())
  let sectionIndex = 0, barIndex = 0, step = 0, barTime = 0, nextTime = 0
  // How much the visitor has been walking lately, 0 to 1, smoothed over about a second.
  let walk = 0
  // The plan of the bar that is being scheduled. `arrange` fills it at every bar line.
  let section = FORM[0], chords: Bar = PROGRESSIONS.intro[0]
  let nextChord: Chord = CHORDS.Dmaj9
  let drums: DrumPattern = DRUMS.light, openHat = -1, shaker = 0
  let arpeggio = ARPEGGIOS[0], aerial = true, leadOpen = true
  let ridge: MelodyNote[] = []
  const leadNotes: MelodyNote[] = [], sparkles: { step: number; midi: number }[] = []

  const progression = (index: number) => PROGRESSIONS[FORM[index].progression]
  const following = (index: number) => index + 1 < FORM.length ? index + 1 : LOOP_FROM

  // Turn the visitor's ridge melody into lead notes for a section. Each note keeps its length in beats, the tune
  // moves by whole octaves into the clarinet's middle register, and phrase endings, long notes, and notes on a
  // strong beat move to the nearest tone of the chord under them. `echo` plays it at half speed for the breakdown.
  const quoteRidge = (index: number, echo: boolean) => {
    const bars = progression(index), notes: MelodyNote[] = []
    let total = 0, count = 0
    score.notes.forEach((note, i) => {
      if (isRest(score.rhythm[i])) return
      total += MIDI[note]
      count++
    })
    if (!count) return notes
    const lift = Math.round((68 - total / count) / 12) * 12
    let at = echo ? 16 : 4
    for (let i = 0; i < score.notes.length && at < bars.length * 16 - 8; i++) {
      const steps = Math.max(1, Math.round(duration(score.rhythm[i], score.tempo) * score.tempo / 15)) * (echo ? 2 : 1)
      if (!isRest(score.rhythm[i])) {
        let midi = MIDI[score.notes[i]] + lift
        while (midi < 57) midi += 12
        while (midi > 79) midi -= 12
        notes.push([Math.floor(at / 16), at % 16, midi, steps])
      }
      at += steps
    }
    // A short tune comes back in the second half of the section.
    if (!echo && at <= 60 && bars.length >= 8) {
      for (const [bar, start, midi, steps] of [...notes]) notes.push([bar + 4, start, midi, steps])
    }
    return notes.map(([bar, start, midi, steps], i): MelodyNote => {
      const chord = chordAt(bars[bar], start)
      const last = i === notes.length - 1 || notes[i + 1][0] * 16 + notes[i + 1][1] > bar * 16 + start + steps + 3
      const lands = last || chord.colour || steps >= 6 || start % 8 === 0
      return [bar, start, lands ? toChordTone(midi, chord) : midi, last ? Math.max(steps, 6) : steps]
    })
  }

  // Plan one bar: the chords, the drum pattern, the notes of the lead and the sparkles, and the level of every layer.
  const arrange = (time: number) => {
    section = FORM[sectionIndex]
    const bars = progression(sectionIndex), lastBar = barIndex === bars.length - 1
    chords = bars[barIndex]
    nextChord = CHORDS[(lastBar ? progression(following(sectionIndex))[0] : bars[barIndex + 1])[0]]
    if (barIndex === 0) {
      ridge = section.leadPlan === 'ridge' || section.leadPlan === 'ridgeEcho'
        ? quoteRidge(sectionIndex, section.leadPlan === 'ridgeEcho') : []
      arpeggio = pick(ARPEGGIOS, random)
    }

    // The scene: a fright among the animals, a long bout of sculpting, or a rest by the fire.
    const { tension, sculpting, hearth } = engine.scene
    const calm = 1 - Math.max(tension, sculpting * .8)
    leadOpen = tension < .45 && sculpting < .6

    // Drums: the section's groove, its neighbour now and then for variety, and a fill into the next section.
    aerial = signals.mode !== 'explore'
    const other = section.groove === 'full' ? 'push' : section.groove === 'push' ? 'full' : 'light'
    drums = DRUMS[barIndex % 4 === 3 && random() < .35 ? other : section.groove]
    openHat = -1
    if (lastBar && section.fill && section.drums > 0 && !aerial && calm > .6) {
      const fill = pick(FILLS, random)
      drums = fill
      openHat = fill.open
    }

    // The lead: a written melody, thinned a little differently on each pass, or the visitor's own tune.
    leadNotes.length = 0
    const written = section.leadPlan === 'a' || section.leadPlan === 'b' ? MELODIES[section.leadPlan] : ridge
    for (const note of written) {
      if (note[0] !== barIndex) continue
      if (written !== ridge && note[3] <= 2 && random() < .2) continue
      leadNotes.push(note)
    }

    // Sparkles: a few high chord tones on one of the rhythm cells, rising or falling.
    sparkles.length = 0
    if (random() < section.sparkle * (aerial ? 1.3 : 1) * (mood === 'dusk' ? .8 : 1) * (.25 + .75 * calm)) {
      const cell = pick(SPARKLE_CELLS, random), falling = random() < .5, from = Math.floor(random() * 4)
      cell.forEach((at, i) => {
        const tone = chordAt(chords, at).notes[(from + (falling ? 4 - i : i)) % 4]
        sparkles.push({ step: at, midi: tone + (tone < 57 ? 36 : 24) })
      })
    }

    // Layer levels. Seen from above the drums thin out and the pad opens up. On foot the hats follow the walking
    // pace and the shaker joins in. Morning and dusk play lighter than golden hour. The piece thins out while the
    // animals are frightened or the visitor is hard at work on the ground, and by the fire the drums soften and
    // the warm pad comes in under a darker tape.
    const kit = section.drums * (aerial ? .5 : 1) * (mood === 'morning' ? .8 : mood === 'dusk' ? .7 : 1)
      * (1 - .7 * tension) * (1 - .45 * sculpting) * (1 - .4 * hearth)
    shaker = Math.max(biome.shakerFloor * (section.drums ? 1 : .4) * (aerial ? .5 : 1),
      !aerial && walk > .2 ? .4 + .6 * walk : 0)
    const set = (fader: GainNode, level: number) => fader.gain.setTargetAtTime(level, time, LAYER_FADE)
    set(mix.keys, section.keys * (1 - .3 * sculpting - .2 * tension))
    set(mix.pad, section.pad * biome.padLevel * (aerial ? 1.1 : 1) * (1 + .15 * hearth))
    set(mix.bass, section.bass * (aerial ? .85 : 1) * (1 - .5 * tension))
    set(mix.warm, hearth)
    engine.setWarmth(hearth, time)
    set(mix.kick, kit)
    set(mix.snare, kit * (aerial ? .8 : 1))
    set(mix.hats, kit * (aerial ? .3 : .55 + .45 * walk) * (mood === 'dusk' ? .5 : 1))
    set(mix.shaker, shaker)
    set(mix.sparkle, 1)
    pad.chord(time, CHORDS[chords[0]].notes)
    warm.chord(time, CHORDS[chords[0]].notes.map(note => note - 12))
  }

  const human = (time: number, spread: number) => time + (Math.random() - .5) * spread
  const touch = (velocity: number) => velocity * (.88 + Math.random() * .2)

  // The glass keys leave out the lowest note of each voicing. Their notes ring for a long time, and the pad
  // already holds the full chord.
  const playChord = (chord: Chord, time: number, steps: number, velocity: number, roll: number) => {
    chord.notes.forEach((note, i) => {
      if (biome.keys === 'glass' && i === 0) return
      const at = human(time, .008) + i * roll, level = touch(velocity) * (i === 3 ? 1 : .86)
      if (biome.keys === 'pluck') instruments.pluck(mix.keys, at, note, steps * sixteenth + .3, level)
      else instruments.fm(mix.keys, biome.keys, at, note, steps * sixteenth, level)
    })
  }

  // Schedule everything that falls on one sixteenth note.
  const play = (at: number, time: number) => {
    const chord = chordAt(chords, at)
    if (at === 8 && chords.length > 1) {
      pad.chord(time, chord.notes)
      warm.chord(time, chord.notes.map(note => note - 12))
    }

    // Drums. In the sparse hours the ghost notes are left out.
    const kick = drums.kick[at], snare = drums.snare[at], hat = drums.hat[at]
    if (kick && !(sparse && kick < .5)) {
      const when = human(time, .008)
      if (biome.hands) instruments.handDrum(mix.kick, when, touch(kick), false)
      else instruments.kick(mix.kick, when, touch(kick))
      duck.gain.setTargetAtTime(.68, when, .012)
      duck.gain.setTargetAtTime(1, when + .1, .15)
    }
    // The backbeat sits a hair behind the grid, which is most of the lazy feel.
    if (snare) {
      if (biome.hands) instruments.handDrum(mix.snare, human(time + .01, .012), touch(snare), true)
      else instruments.snare(mix.snare, human(time + .012, .012), touch(snare), biome.brushed)
    }
    if (hat && !(sparse && hat < .5)) instruments.hat(mix.hats, human(time, .01), touch(hat), false)
    if (at === openHat) instruments.hat(mix.hats, time, .6, true)
    if (shaker > 0) instruments.shaker(mix.shaker, human(time, .012), touch(SHAKER[at]))
    if (biome.hands && section.drums > 0 && HAND_GHOSTS[at] && !aerial) {
      instruments.handDrum(mix.snare, human(time, .012), touch(HAND_GHOSTS[at]), true)
    }

    // Chords. The plucked strings fingerpick the voicing in eighth notes, and the keys play the comping pattern.
    if (biome.keys === 'pluck') {
      const quiet = section.comp === 'sparse'
      if (at === 0 && (quiet || barIndex % 4 === 0)) playChord(chord, time, 10, .7, .034)
      else if (at % 2 === 0 && (!quiet || at === 8 || at === 12)) {
        const accent = at % 8 === 0 ? .78 : at % 4 === 0 ? .62 : .5
        instruments.pluck(mix.keys, human(time, .01), chord.notes[arpeggio[at / 2]], 3 * sixteenth + .3, touch(accent))
      }
    } else {
      for (const hit of COMPS[section.comp]) {
        if (hit.step !== at || biome.keys === 'glass' && hit.velocity < .5) continue
        playChord(hit.ahead ? nextChord : chord, time, hit.steps, hit.velocity, at === 0 ? .014 : .006)
      }
    }

    // Bass. A second chord in the bar gets its root on beat three when the line has no note there.
    let rooted = false
    for (const hit of BASS_LINES[section.bassLine]) {
      if (hit.step !== at) continue
      rooted = true
      let note = hit.interval === 'next' ? approach(nextChord.bass) : chord.bass + hit.interval
      if (note > 55) note -= 12
      instruments.bass(mix.bass, human(time, .006), note, hit.steps * sixteenth * .92, touch(hit.velocity))
    }
    if (at === 8 && chords.length > 1 && !rooted) instruments.bass(mix.bass, time, chord.bass, 5 * sixteenth, .75)

    // The lead rests while an animal or the visitor's whistle has the floor.
    const free = leadOpen && time > engine.busyUntil + .15
    mix.lead.gain.setTargetAtTime(free ? section.lead : 0, time, free ? .3 : .06)
    if (free) {
      for (const [, start, midi, steps] of leadNotes) {
        if (start === at) instruments.lead(mix.lead, human(time + .01, .014), midi, steps * sixteenth * .96, touch(.8))
      }
    }

    for (const sparkle of sparkles) {
      if (sparkle.step !== at) continue
      const when = human(time, .016), level = touch(.6)
      if (biome.sparkle === 'pluck') instruments.pluck(mix.sparkle, when, sparkle.midi, 1.1, level, false)
      else instruments.fm(mix.sparkle, biome.sparkle, when, sparkle.midi, .5, level, false)
    }
  }

  return {
    /** Beats per minute in this world. */
    tempo,
    get playing() { return playing },

    /** Begin or resume the piece at the start of the current bar. The visitor's melody is read again. */
    start() {
      instruments.loadClarinet()
      score = readScore(readRidge())
      if (playing) return
      playing = true
      step = 0
      barTime = ctx.currentTime + .15
      nextTime = barTime
    },

    stop() {
      playing = false
    },

    /** Schedule every sixteenth note that begins within the lookahead window. */
    tick() {
      const now = ctx.currentTime
      const pace = signals.mode === 'explore' ? clamp(signals.walkSpeed / WALK_SPEED, 0, 1) : 0
      walk += (pace - walk) * .05
      if (!playing) return
      // After a stall, such as a throttled timer, pick up from now instead of playing the missed notes in a burst.
      if (nextTime < now - .05) {
        barTime += now + .08 - nextTime
        nextTime = now + .08
      }
      while (nextTime < now + LOOKAHEAD) {
        if (step === 0) arrange(barTime)
        play(step, nextTime)
        if (++step === 16) {
          step = 0
          barTime += 16 * sixteenth
          if (++barIndex === progression(sectionIndex).length) {
            barIndex = 0
            sectionIndex = following(sectionIndex)
          }
        }
        // Odd sixteenths arrive late, which is the swing.
        nextTime = barTime + step * sixteenth + (step % 2 ? biome.swing * sixteenth : 0)
      }
    },

    dispose() {
      playing = false
      pad.stop()
      warm.stop()
      crackle.stop()
      wobble.stop()
    },
  }
}
