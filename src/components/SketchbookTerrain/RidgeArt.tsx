import { memo, useMemo, type CSSProperties } from 'react'
import { Banks, Canoe, Foothills, Headlands } from './RidgeShore'
import { SHORE, ripples, rockCuts, skyline, spacing, xAt, yAt } from './ridgeGeometry'
import { duration, isRest, type Score } from './rhythm'
import { MAX_PITCH } from '../ridgeProfile'
import '../../styles/ridgeline.css'

const Sky = memo(function Sky() {
  return <>
    <div className="ridge-sun"/>
    <svg className="ridge-clouds" viewBox="0 0 1200 400" preserveAspectRatio="none">
      <g fill="#fff4d8">
        <path d="M-130 190q152 6 205-7c51-12 75-35 135-33l-36 9c66-2 72 1 132 14l-72-4c-68-4-87 28-169 28l46 4-241 3ZM96 206c91-3 101-37 195-26-61 1-101 27-195 26Z"/>
        <path d="M340 217q73-5 98-16c45-20 75-13 103-7-61-2-53 20-201 23Zm-95 4 123 1-65 3ZM508 210q69-14 133-6l-69 2Z"/>
        <path d="M657 158q129 8 171-9c74-30 92-14 163-34-41 19-108 20-127 29l64-2-97 13 30 2-93 6ZM1023 188q137-13 180-48l139-9v22l-185 20 51-2Z"/>
        <path d="M666 282q133-12 263-11l-98-4 214-5q86-2 153-27l158 4v21l-163-4-186 21 74 1-144 6 30-5Zm302 10 94-9 45 1-85 4Z"/>
      </g>
    </svg>
    <div className="ridge-swifts">
      {[[0, 64, 23], [28, 24, 38], [61, 56, 26], [83, 0, 18]].map(([left, top, width], i) => (
        <svg key={i} viewBox="0 0 52 30" style={{ left: left + '%', top: top + '%', width: width + '%', animationDelay: -i * 1.6 + 's' }}>
          <path d="M17 19l-9 9 14-7 5-1 5-5 4-2-6-2-6 4-13 3Z"/>
          <g style={{ animationDelay: -i * 1.6 + 's' }}>
            <path d="M24 19Q18 4 0 6q11 3 19 14ZM25 17Q29 1 51 1 35 4 29 18Z"/>
          </g>
        </svg>
      ))}
    </div>
    <svg className="ridge-distant" viewBox="0 240 1200 296" preserveAspectRatio="none">
      <path fill="#e9ad83" d="M-20 334l99-55 45 28 18-2 72 43 56-12 22 6 106-48 15-2 33-22 41 27 17-3 57 29 60-8 132-67 19 16 16-3 38 24 15 1 77 51 26-12 22 12 112-50 19 13 63 17 49 42v180H-20Z"/>
      <path fill="#ffdcaa" d="M79 279l-16 39 23-21 30 8-15-10ZM446 270l-50 63 44-35 24-4 33 18-38-33ZM753 248l-37 63 32-29 11 5 15-11 46 23-49-35ZM1098 287l-43 47 49-27 38 10Z"/>
      <path fill="#bb8d7d" d="M-12 355l139-39 52 35 44-5 93 40 80-24 67-36 18 6 37-7 52 26 16-9 62 12 61-42 23 9 26-5 36-18 54 20 16-5 44 26 42 11 115-19 53-20 16 5 60-29 48 14v264H-12Z"/>
      <path fill="#8e8482" d="M-30 304l87 55 47-4 94 52 106 5 54-32 42 14 101-35 59 24 86-7 73-26 25 1 39-24 57 44 49 1 78-20 36 9 58-22 41 9 69-14 60-16v240H-30Z"/>
    </svg>
  </>
})

const Peaks = memo(function Peaks({ notes, line }: { notes: number[]; line: string }) {
  const { shade, light, snow, hatch } = rockCuts(notes)
  return (
    <svg className="ridge-peaks" viewBox="0 200 1200 336" preserveAspectRatio="none">
      <defs>
        <clipPath id="ridge-rock"><path d={line}/></clipPath>
        <linearGradient id="ridge-wash" gradientUnits="userSpaceOnUse" x2="0" y1="320" y2="535">
          <stop stopColor="#ffddaa" stopOpacity="0"/>
          <stop offset=".65" stopColor="#f8dfb9" stopOpacity=".24"/>
          <stop offset="1" stopColor="#ffedc7" stopOpacity=".96"/>
        </linearGradient>
      </defs>
      <g clipPath="url(#ridge-rock)">
        <path fill="#42637a" d={line}/>
        <path fill="#244660" d={shade}/>
        <path fill="#73959f" d={light}/>
        <path fill="#ffebc6" d={snow}/>
        <path fill="#f9edca" opacity=".31" d={hatch}/>
        <path fill="url(#ridge-wash)" d="M0 306h1200v230H0Z"/>
      </g>
    </svg>
  )
})

const waves = ripples(10, 148, 600, 1400, 255)
const gold = [ripples(4, 46, 945, 172, 210), ripples(8, 32, 945, 113, 184)]

const Lake = memo(function Lake({ line }: { line: string }) {
  return (
    <svg className="ridge-lake" viewBox="0 536 1200 264" preserveAspectRatio="none">
      <defs>
        <linearGradient id="ridge-water" x2="0" y2="1">
          <stop stopColor="#ffebc1"/><stop offset=".28" stopColor="#ebd6ab"/>
          <stop offset=".66" stopColor="#699a99"/><stop offset="1" stopColor="#346873"/>
        </linearGradient>
      </defs>
      <path fill="url(#ridge-water)" d="M0 536h1200v264H0Z"/>
      <path className="ridge-reflection" d={line} transform={`translate(0 ${SHORE * 1.64}) scale(1 -.64)`}/>
      <path fill="#315766" opacity=".23" d="M0 536h532L258 584 0 638Zm642 0h558v95l-154-64-139-5Z"/>
      <path fill="#fff2cd" opacity=".56" d={waves}/>
      {gold.map((d, i) => <path key={i} className="ridge-glitter" d={d}/>)}
    </svg>
  )
})

/** Start each slur on the audible onset. Rests leave a break in the ink and a still patch of water. */
function PhraseMarks({ score, active }: { score: Score; active: number }) {
  const { notes, tempo, rhythm } = score
  const bow = Math.min(64, spacing(notes) * .38)
  return <>
    <svg className="ridge-slurs" viewBox="0 0 1200 800" preserveAspectRatio="none">
      {notes.slice(0, -1).map((pitch, i) => {
        if (isRest(rhythm[i]) || isRest(rhythm[i + 1])) return null
        const x = xAt(notes, i), y = yAt(pitch), end = xAt(notes, i + 1), next = yAt(notes[i + 1])
        return <path key={i} data-drawing={active === i || undefined} data-played={active > i || undefined}
          style={{ animationDuration: duration(rhythm[i], tempo) + 's' }}
          d={`M${x} ${y}Q${(x + end) / 2} ${(y + next) / 2 - bow} ${end} ${next}`}/>
      })}
    </svg>
    {notes.map((pitch, i) => isRest(rhythm[i]) ? null : (
      <svg key={i} className="ridge-rings" viewBox="-86 -15 172 30" data-sounding={active >= i || undefined}
        style={{ left: xAt(notes, i) / 12 + '%', top: 73 + pitch * 8 / MAX_PITCH + '%',
          '--decay': .95 + duration(rhythm[i], tempo) * .6 + 's' } as CSSProperties}>
        <path d="M-8-8C86-8 106 5 17 8-64 10-109-5-20-8M28-10C85-9 99 1 78 5"/>
        <path d="M-80 1C-83-8 54-12 80-2M79 2C62 10-64 11-79 3"/>
      </svg>
    ))}
  </>
}

export default function RidgeScene({ score, active }: { score: Score; active: number }) {
  const { notes } = score
  const line = useMemo(() => skyline(notes), [notes])
  return (
    <div className="ridge-art" aria-hidden="true">
      <Sky/>
      <Peaks line={line} notes={notes}/>
      <Foothills/>
      <Lake line={line}/>
      <Headlands/>
      <PhraseMarks score={score} active={active}/>
      <Canoe/>
      <Banks/>
    </div>
  )
}
