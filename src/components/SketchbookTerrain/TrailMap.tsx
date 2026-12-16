import { useEffect, useRef, type RefObject } from 'react'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'
import { activeWorld, worldLayout, type SiteKind } from './terrainCache.ts'
import { RIDGE_Z } from './terrainDeformation.ts'
import { TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE, WALK_HALF_SIZE as HALF } from './terrainField.ts'
import { campusFor } from './campus/gate.ts'
import '../../styles/sketchbook-world.css'

interface MapProps {
  marker: RefObject<SVGGElement | null>
  sample: TerrainHeightSampler
  onVisit: (index: number) => void
  summit: number | null
}

// Map inks per kind: water, then four bands of land from low to high. `bands` holds the heights where the land
// colour changes, and a contour line is drawn every `contour` units of height.
const INKS = [
  { water: '#77afbb', land: ['#d4d89c', '#99b17b', '#cdaf7b', '#eddec1'], bands: [2, 7, 13], contour: 3, line: '#827b545e' },
  { water: '#6ea7b2', land: ['#ecd2a0', '#dfa06c', '#c6744b', '#a8543a'], bands: [2.6, 7, 11], contour: 4, line: '#6b2f1c66' },
  { water: '#6c9cc4', land: ['#9db3ac', '#c3d2d6', '#dfe8ee', '#f6f9fb'], bands: [2, 6, 12], contour: 3, line: '#5c75895e' },
  // The campus draws a plan of its own over the sheet, so its paper is one plain colour with no contours.
  { water: '#9cc3cf', land: ['#efe8d6', '#efe8d6', '#efe8d6', '#efe8d6'], bands: [2, 7, 13], contour: 99, line: '#efe8d6' },
]

/** Side of the mapped land, which is everything a visitor can walk on: the sculpted square and the band around it. */
const SIZE = HALF * 2
/** Pixels along each side of the inked sheet. One pixel covers a square of the land this many units wide. */
const SHEET = 172
const CELL = SIZE / SHEET
/** World units per unit of the drawings below, which keeps them the same size on the sheet at any world size. */
const DRAWN = SIZE / 200

// One pen drawing per kind of landmark, in a box that runs from -6 to 6: a signpost, a jetty over a wave, a cairn
// with its pennant, a tent, a bench, a standing stone with a smaller one, a hut, and a boat. The last marks the
// visitor's own ridge.
const GLYPHS: Record<SiteKind | 'ridge', string> = {
  trailhead: 'M0 5V-5M0-4.2H3.6L5-3 3.6-1.8H0M0-.9H-3.4L-4.8.3-3.4 1.5H0',
  dock: 'M-5-1.6H3.6M-3.2-1.6V2.6M.2-1.6V2.6M3.6-1.6V2.6M-5.4 4.4q1.35-1.5 2.7 0t2.7 0 2.7 0 2.7 0',
  cairn: 'M-4 4.6H4L2.8 1.8H-2.8ZM-2.5 1.8H2.5L1.6-.8H-1.6ZM0-.8V-5.4L2.6-4.2 0-3',
  camp: 'M-5.2 4.2 0-4.4 5.2 4.2ZM0 4.2V.4',
  bench: 'M-4.8.4H4.8M-4.8-2.8H4.8M-3.7-2.8V4M3.7-2.8V4',
  stone: 'M-2.6 4.5-1.9-3.6Q-.6-5.2.7-3.6L1.3 4.5ZM2.6 4.5 3 1.4Q3.9.5 4.8 1.4L5.2 4.5Z',
  hut: 'M-4.6 4.5V-.6L0-4.6 4.6-.6V4.5ZM-1 4.5V1.1H1.5V4.5',
  boat: 'M-5.4-.2H5.4L3.6 3.6H-3.6ZM0-.2V-5.2L3.4-1.8H0',
  ridge: 'M-5.2 3.6-2-2.6 0 .6 2.2-3.8 5.2 3.6',
}

// The sheet is inset by five pixels on every side of the foldout, and a button has to sit on its glyph.
const across = (at: number) => `calc(5px + (100% - 10px) * ${((at + HALF) / SIZE).toFixed(4)})`

// Ink a contour map of the land as the visitor has edited it, on entry. Only the direction arrow moves.
export default function TrailMap({ marker, sample, onVisit, summit }: MapProps) {
  const paper = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = paper.current?.getContext('2d')
    if (!ctx) return
    const ink = INKS[activeWorld().kind] ?? INKS[0]
    for (let y = 0; y < SHEET; y++) {
      for (let x = 0; x < SHEET; x++) {
        const h = sample((x + .5) * CELL - HALF, (y + .5) * CELL - HALF)
        const band = ink.bands.findIndex(top => h < top)
        ctx.fillStyle = h < -.35 ? ink.water : ink.land[band < 0 ? ink.land.length - 1 : band]
        if (h > 1 && h % ink.contour < .44) ctx.fillStyle = ink.line
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }, [sample, summit])
  // Every dot stands on the landmark that it names. Visiting one puts the walker a few steps in front of it.
  const dots: { label: string; x: number; z: number; glyph: string }[] = worldLayout().sites
    .map(site => ({ label: site.label, x: site.x, z: site.z, glyph: GLYPHS[site.kind] }))
  if (summit !== null) dots.push({ label: 'your ridge', x: summit, z: RIDGE_Z, glyph: GLYPHS.ridge })
  // A story place is a small cross with no button. The visitor finds it on foot.
  const marks = (worldLayout().features ?? []).filter(feature => feature.mapped)
  const campus = campusFor(activeWorld())
  return (
    <div className="trail-map sketch-ui-surface" role="group" aria-label="Trail map">
      <canvas ref={paper} width={SHEET} height={SHEET} aria-hidden="true"/>
      {campus && <campus.MapSheet/>}
      <svg viewBox={`${-HALF} ${-HALF} ${SIZE} ${SIZE}`} aria-hidden="true">
        <path transform={`scale(${DRAWN})`} d="M-84-74v-10l-3 5m3-5 3 5" stroke="#304537" fill="none" strokeWidth="1.5" />
        {/* The dashed square is the valley that the brushes can sculpt. */}
        <rect x={-TERRAIN_HALF_SIZE} y={-TERRAIN_HALF_SIZE} width={TERRAIN_WORLD_SIZE} height={TERRAIN_WORLD_SIZE}
          stroke="#30453766" strokeDasharray={`${DRAWN * 2.4} ${DRAWN * 2.4}`} strokeWidth={DRAWN * .7} fill="none"/>
        {marks.map(mark => (
          <path key={mark.x + ' ' + mark.z} transform={`translate(${mark.x} ${mark.z}) scale(${DRAWN})`}
            d="M-2-2 2 2M-2 2 2-2" stroke="#8a3a1f" strokeWidth="1.1" strokeLinecap="round" fill="none"/>
        ))}
        {summit !== null && <path d="M-35-27H35" stroke="#693929" strokeDasharray="4.5 3" strokeWidth={DRAWN} fill="none"/>}
        {dots.map(dot => (
          <g key={dot.label} transform={`translate(${dot.x} ${dot.z}) scale(${DRAWN * .96})`}>
            <circle r="6.9" fill="#fff8e4" stroke="#304537" strokeWidth=".9"/>
            <path d={dot.glyph} transform="scale(.82)" stroke="#304537" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" fill="none"/>
          </g>
        ))}
        <g ref={marker}><path transform={`scale(${DRAWN})`} d="M0-11 6 7 0 4-6 7Z" stroke="#fff8e4" strokeWidth="1.6" fill="#ad3e1e"/></g>
      </svg>
      {dots.map((dot, i) => (
        <button key={dot.label} title={'Visit ' + dot.label} aria-label={'Visit ' + dot.label}
          style={{ left: across(dot.x), top: across(dot.z) }}
          onClick={() => onVisit(i)}/>
      ))}
    </div>
  )
}
