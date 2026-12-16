import { memo } from 'react'
import { point, range, scatter } from './ridgeGeometry'

/** A stand of trees follows the bank in clumps, with a few tall leaders above the canopy. */
function stand(start: number, end: number, count: number, height: number, bank: (x: number) => number) {
  return range(count).map(i => {
    const k = count * 3 + i * 7
    const x = start + (end - start) * (i + scatter(k)) / count
    const h = height * (.52 + .22 * Math.cos(i * .6) + .64 * scatter(k + 1))
    const w = h * (.75 + scatter(k + 2) * .73) * (i % 2 ? -1 : 1)
    return <use key={i} href="#ridge-spruce"
      transform={`translate(${point(x, bank(x))}) scale(${(w / 100).toFixed(2)} ${(h / 100).toFixed(2)})`}/>
  })
}

const west = (x: number) => 446 + .21 * x + 7 * Math.sin(x / 54)
const east = (x: number) => 510 - 120 * ((x - 640) / 600) ** 2 + 9 * Math.sin(x / 45) + Math.max(0, 740 - x) * .26
const bank = (start: number, end: number, y: (x: number) => number) =>
  'M' + range(61).map(i => {
    const x = start + (end - start) * i / 60
    return point(x, y(x) - 6 + scatter(i) * 4)
  }).join('L') + 'V536H' + start + 'Z'

/** The two spurs recede into a sunlit gap across the water. */
export const Foothills = memo(function Foothills() {
  return (
    <svg className="ridge-hills" viewBox="0 310 1200 226" preserveAspectRatio="none">
      <defs>
        <path id="ridge-spruce" d="M0-102l-3 18-3 9 4-2-8 16 5-2-1 6-6 8 6-3-2 6-7 10 5-2-2 5 5-2-11 15 5-1-3 5 11-4-10 11-5 2 8-1-3 4 12-4L-2 3h4l1-14 13 4-4-5 8 2-8-9-4-7 9 5-6-10 4 1-9-16 7 3-6-12 4 1-7-12 4 1-6-16 3 1Z"/>
        <linearGradient id="ridge-fog" gradientUnits="userSpaceOnUse" x2="0" y1="417" y2="536">
          <stop stopColor="#fee5bb" stopOpacity="0"/>
          <stop offset="1" stopColor="#fee5bb" stopOpacity=".48"/>
        </linearGradient>
      </defs>
      <path fill="#869c99" d="M-12 427Q150 435 212 469T488 503L676 525 731 510Q852 493 902 464T1040 425L1210 434V536H-12Z"/>
      <path fill="#ffe4b8" opacity=".66" d="M4 478q161-2 283 8l-102-1 307 15 173 4-89 4 262 3-296 8 239 3-35 14H329Z"/>
      <g fill="#4b7578">
        <path d={bank(568, 1220, east)}/>
        {stand(568, 1220, 184, 19, east)}
      </g>
      <path fill="#ffe2bb" opacity=".73" d="M288 509l338 5 207-9-59 4 202-2-178 8 44 1-268 13 177 2-56 5H202Z"/>
      <g fill="#2a5664">
        <path d={bank(-16, 567, west)}/>
        {stand(-16, 567, 145, 25, west)}
      </g>
      <path fill="url(#ridge-fog)" d="M0 417h1200v119H0Z"/>
      <path fill="#fff1c9" opacity=".51" d="M113 511l158 6-43-5 188 17 277 5 127-4-27 4 384-9-110 11H146Z"/>
    </svg>
  )
})

/** Two spits of land and their compressed, broken reflections. */
export const Headlands = memo(function Headlands() {
  return (
    <svg className="ridge-shores" viewBox="0 360 1200 360" preserveAspectRatio="none">
      <defs>
        <g id="ridge-island">
          <path d="M734 564l38-5 16-7 11-1 5-4 18 1 14-8 36-4 18 8 29 5 27 2 8 6 36 3 41 5Z"/>
          {stand(777, 947, 39, 26, x => 556 - 14 * Math.sin((x - 777) * .018))}
          <use href="#ridge-spruce" transform="translate(864 547) scale(.66 .86)"/>
          <use href="#ridge-spruce" transform="translate(883 547) scale(-.55 .65)"/>
          <use href="#ridge-spruce" transform="translate(833 548) scale(-.45 .56)"/>
          <use href="#ridge-spruce" transform="translate(814 552) scale(.39 .42)"/>
        </g>
        <g id="ridge-point">
          <path d="M-24 458l51 17 39 23 38 2 34 18 44 8 25 15 44 1 34 15 42 2 9 9 57 11-95 1 16 5-93 4-245 1Z"/>
          {stand(-18, 336, 82, 38, x => 485 + x * .272 + 6 * Math.sin(x / 29))}
          <use href="#ridge-spruce" transform="translate(120 526) scale(.84 1.18)"/>
          <use href="#ridge-spruce" transform="translate(153 534) scale(-.56 .85)"/>
          <use href="#ridge-spruce" transform="translate(169 541) scale(.49 .62)"/>
          <use href="#ridge-spruce" transform="translate(253 555) scale(.49 .76)"/>
        </g>
      </defs>
      <g fill="#315d5e">
        <use href="#ridge-island"/>
        <use href="#ridge-island" opacity=".39" transform="translate(0 893) scale(1 -.58)"/>
      </g>
      <g fill="#224854">
        <use href="#ridge-point"/>
        <use href="#ridge-point" opacity=".51" transform="translate(0 914) scale(1 -.56)"/>
      </g>
      <path fill="#ffdfab" d="M728 564h283l-64 2-96-1-56 2Zm49 8 139-2 35 1-112 2 37 2-81-1ZM-10 591l301-3 72 1-186 3Zm97 8 95-1 159 1-210 2Zm143 13 74-3-52 4Z"/>
      <path fill="#214b52" d="M753 568l107-2 85 2-36 1Zm63 21 46-3 25 2-15 1ZM252 588l118-4-70 4Z"/>
    </svg>
  )
})

// Split each bough into little fans of needles, drawn in one silhouette.
const NEEDLES = range(58).map(i => {
  const t = i / 57
  const x = 132 * t, y = 5 - 17 * Math.sin(t * 3) + scatter(i) * 10
  const length = 7 + scatter(i * 7) * 15
  return 'M' + point(x, y + 8) + 'l' + point(scatter(i + 18) * 30 - 13, -length) + 'l' + point(7 - scatter(i + 18) * 30 + 13, length) + 'Z'
}).join('')

/** One windswept pine frames the open side of the lake. */
export const Banks = memo(function Banks() {
  return <>
    <svg className="ridge-pine" viewBox="0 0 400 500">
      <defs>
        <g id="ridge-bough">
          <path d="M-4 16Q42-17 90-6L128 4 146 14 98 11 109 15 46 11 18 20 27 14Z"/>
          <path d={NEEDLES}/>
        </g>
      </defs>
      <path d="M-76 474Q41 359 43 281L32 205 66 136 53 81 85 24 63 84 79 141 50 207 67 271Q73 318 52 363L88 341 44 389 33 444Z"/>
      <path d="M49 266Q125 219 181 231L222 197 207 221 242 211 186 241 132 242 51 287ZM77 245L110 201 91 240ZM40 190L-13 149 8 177-32 163 38 212ZM56 166L133 113 197 111 137 118 65 180ZM109 136L164 73 145 105ZM65 104L20 74 56 90ZM53 304L-15 268 41 316ZM36 369l50-32 42-5-42 10-42 38Z"/>
      <path d="M35 358l20-67-7 9 10-22-7 9 4-12-8-35 4 48ZM44 206l26-59-6 19ZM63 120l-5-39 14 55ZM103 243l31-6 27 1Z" fill="#a66b48"/>
      <g className="ridge-crown">
        <use href="#ridge-bough" transform="translate(30 44) rotate(-6) scale(.71)"/>
        <use href="#ridge-bough" transform="translate(-64 75) rotate(-8) scale(.94)"/>
        <use href="#ridge-bough" transform="translate(26 84) scale(.59)"/>
        <use href="#ridge-bough" transform="translate(116 76) rotate(3) scale(.66)"/>
        <use href="#ridge-bough" transform="translate(117 104) rotate(-4) scale(.9)"/>
        <use href="#ridge-bough" transform="translate(195 111) rotate(4) scale(.58)"/>
        <use href="#ridge-bough" transform="translate(-71 147) rotate(3) scale(1.07)"/>
        <use href="#ridge-bough" transform="translate(-85 177) scale(.93)"/>
        <use href="#ridge-bough" transform="translate(145 195) rotate(-5) scale(1.1)"/>
        <use href="#ridge-bough" transform="translate(192 205) scale(.71)"/>
        <use href="#ridge-bough" transform="translate(252 209) rotate(5) scale(.62)"/>
        <use href="#ridge-bough" transform="translate(47 202) scale(.78)"/>
        <use href="#ridge-bough" transform="translate(-126 261) rotate(4) scale(1.16)"/>
        <use href="#ridge-bough" transform="translate(60 334) rotate(-6) scale(.86)"/>
      </g>
      <path d="M-32 384l77-13 56 31 16-3 39 21 9 21 52 23 14-5 32 12 12 21 88 18H-42Z"/>
      <path fill="#386064" d="M-20 388l65-15 52 29-40-14 20 13-52-17ZM108 404l12-3 34 23-16-6 18 16Z"/>
    </svg>
    <svg className="ridge-reeds" viewBox="0 0 420 330">
      <path d="M433 95l-49 31-29 43-56 8-13 28-57 6-39 38-92 21-13 22-82 30-16 37h460Z"/>
      <path fill="#3b6263" d="M425 115l-41 26-39 49 8-19 36-50ZM343 181l-50 14 9-16 48-5ZM283 211l-62 21-30 20 39-38Z"/>
      {range(44).map(i => {
        const x = 117 + scatter(i) * 316, y = 373 - x * .55
        const h = 33 + scatter(i * 3) * 81, dx = scatter(i * 7) * 92 - 72
        return <path key={i} d={`M${point(x, y)}q${point(dx * .33, -h * .74)} ${point(dx, -h)}q${point(-dx * .58, h * .34)} ${point(-dx + 8, h)}Z`}/>
      })}
    </svg>
  </>
})

/** A single paddle stroke, with the pivot at the paddler's hands. */
export const Canoe = memo(function Canoe() {
  return (
    <svg className="ridge-canoe" viewBox="0 0 192 84">
      <path className="ridge-wake" fill="#ffefc6" d="M-68 52l150-3 124 3-41 1-89-1-73 3Zm46 6 94-3-11 2ZM90 57l69-2-16 2Zm-18 9 76-3-18 2Z"/>
      <path fill="#244458" opacity=".55" d="M27 53h135l-33 4-16 1 12 1-38 3 10 2-18 2 10 2-22 5 6-7-7-4 14-2-33-2Z"/>
      <path fill="#be4d31" opacity=".77" d="M37 54l84-1 29 2-61 3 6-2-38 1Zm52 6 33-1-7 2Z"/>
      <g className="ridge-hull">
        <path fill="#122e39" d="M66 46l2-19 7-7 1-8-6-2 2-3 7-2 5 3 2 11-4-2 1 5 9 8 7 1 3 5-15-2-4-4 1 9 16 6Z"/>
        <path fill="#df5330" d="M71 12q2-10 12-6l3 5-12 3ZM82 22l-13 3-19-4-11 3 13-6 16 3 16-3Z"/>
        <path fill="#ffdf9e" d="M79 14l5-1 1 4-4 2Zm6 14 14 4-4 2Z"/>
        <path fill="#142f38" d="M10 34Q70 45 179 31L162 47 139 51H45L24 45Z"/>
        <path fill="#d44525" d="M12 36Q87 50 177 33L160 47 137 49H45L24 44Z"/>
        <path fill="#ffb761" d="M22 39q64 10 143-1l-17 5-76 2Z"/>
        <g className="ridge-paddle">
          <path fill="#152e38" d="M103 24l2 1-46 37-10 3 7-8Z"/>
          <path fill="#ffe5b6" d="M89 35l-19 17 5-6Z"/>
        </g>
      </g>
    </svg>
  )
})
