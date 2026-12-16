import { useEffect, useRef } from 'react'
import { WALK_HALF_SIZE as HALF } from '../terrainField.ts'
import { CAMPUS_DATA } from './campusData.ts'
import { campusPlan, type Outline } from './plan.ts'

/** Pixels along each side of the plan. The trail map shows it at a third of this size or less, so it stays sharp. */
const SHEET = 588

// Map inks: paper, the four kinds of green, and the surfaces and buildings drawn over them.
const PAPER = '#efe8d6'
const GREENS = ['#c7dba0', '#a5c387', '#bcd69a', '#d3e0b0']
const INK = {
  water: '#9cc3cf', parking: '#ded8ca', plaza: '#e9dfc7', casing: '#b3ab95', street: '#fdf8ea', path: '#bf9f6c',
  rail: '#6a645c', court: '#7fa7d6', pitch: '#8fbf7a', track: '#cf7a5c', town: '#cdc7b8', hall: '#dcab6b',
  wall: '#5d4129', bridge: '#7a52b3', fence: '#c41230',
}

/**
 * The plan of the campus for the trail map: lawns, streets, footpaths, courts, the track, and the footprint of
 * every building, with the campus buildings in a warmer ink than the town around them. It is a canvas drawn
 * once, laid over the map's paper, and the map's own glyphs and arrow are drawn above it.
 */
export default function CampusMap() {
  const sheet = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = sheet.current?.getContext('2d')
    if (!ctx) return
    const plan = campusPlan(CAMPUS_DATA)
    const { data } = plan
    // Draw in world units, with the middle of the square at the middle of the sheet.
    const scale = SHEET / (HALF * 2)
    ctx.setTransform(scale, 0, 0, scale, SHEET / 2, SHEET / 2)
    ctx.lineJoin = ctx.lineCap = 'round'
    ctx.fillStyle = PAPER
    ctx.fillRect(-HALF, -HALF, HALF * 2, HALF * 2)

    const trace = (line: Outline, close: boolean) => {
      ctx.moveTo(line[0], line[1])
      for (let i = 2; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1])
      if (close) ctx.closePath()
    }
    const fill = (shapes: Outline[][], colour: string) => {
      ctx.beginPath()
      for (const rings of shapes) for (const ring of rings) trace(ring, true)
      ctx.fillStyle = colour
      ctx.fill('evenodd')
    }
    const stroke = (lines: Outline[], colour: string, width: number, close = false) => {
      ctx.beginPath()
      for (const line of lines) trace(line, close)
      ctx.strokeStyle = colour
      ctx.lineWidth = width
      ctx.stroke()
    }

    // Parkland first, so that a named lawn or a wood inside a park keeps its own green.
    for (const kind of [3, 0, 2, 1]) fill(plan.lawns.filter(lawn => lawn.kind === kind).map(lawn => lawn.rings), GREENS[kind])
    fill(data.water.map(ring => [plan.outline(ring)]), INK.water)
    fill(data.parking.map(ring => [plan.outline(ring)]), INK.parking)
    fill(data.plazas.map(ring => [plan.outline(ring)]), INK.plaza)
    ctx.setLineDash([1.6, 1.2])
    stroke(data.rail.map(plan.outline), INK.rail, .7)
    ctx.setLineDash([])
    // Each rank of street is cased and then filled, lowest rank first, so that an avenue lies over a side street.
    for (let rank = 0; rank <= 3; rank++) {
      const streets = plan.roads.filter(road => road.rank === rank)
      for (const road of streets) stroke([road.line], INK.casing, road.width + .7)
      for (const road of streets) stroke([road.line], INK.street, road.width)
    }
    stroke(plan.paths.map(path => path.line), INK.path, .45)
    for (const court of data.courts) {
      fill([[plan.outline(court.ring)]], court.sport === 'tennis' || court.sport === 'basketball' ? INK.court : INK.pitch)
    }
    if (data.track.length > 1) fill([data.track.map(plan.outline)], INK.track)

    const town = plan.blocks.filter(block => !block.campus), halls = plan.blocks.filter(block => block.campus)
    fill(town.map(block => block.rings), INK.town)
    fill(halls.map(block => block.rings), INK.hall)
    stroke(halls.flatMap(block => block.rings), INK.wall, .5, true)
    stroke([plan.outline(data.bridge)], INK.bridge, 1.1)
    stroke([plan.outline(data.fence)], INK.fence, 1.4)
  }, [])
  return <canvas ref={sheet} width={SHEET} height={SHEET} aria-hidden="true" />
}
