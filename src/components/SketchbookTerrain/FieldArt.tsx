// Pen drawings shared by the field guide, the loading page and the controls.
const marks = {
  sound: 'M3 9h4l6-5v16l-6-5H3Zm13-1q4 4 0 8m3-11q7 7 0 14',
  map: 'M2 5l7-2 6 3 7-2-1 15-6 2-7-3-6 2ZM9 3 8 18M15 6v15',
  music: 'M8 17V5l13-3v13M8 8l13-3M8 17c-1-3-7-1-6 2s7 1 6-2Zm13-2c-1-3-7-1-6 2s7 1 6-2Z',
  mountain: 'M2 19 9 6l4 6 3-4 6 11-20 .4M6 12l3-1 1 2 1.8-2.6M13 12l-3 5',
  compass: 'M12 2C-1 2-1 22 12 22c13 0 13-20 0-20ZM8 17l2-7 6-3-2 7-6 3Zm2-7 4 4M12 2v2m-1 16v2M2 12h2m16 0h2',
  pencil: 'm3 21 2-6L17 3q2-1 4 3L9 19l-6 2ZM5 15l4 4m5-13 4 4m-11 7 9-9M3 21l2-2',
  book: 'M2 5q5-2 10 1 5-3 10-1l-.4 15Q16 18 12 21q-5-3-10-1L2 5ZM12 6v15M5 9l4 .5M5 12h3m7-2 4-1m-4 4 3-1',
  camera: 'M2 7h5l1-3h7l2 3h5l-.4 13L2 20.5 2 7ZM12 9c-6 0-6 9 0 9s6-9 0-9ZM18 10h1',
  hide: 'M2 11Q11-2 22 11 11 24 2 11ZM12 8c-5 0-5 7 0 7s5-7 0-7ZM4 3l16 17',
  show: 'M2 11Q11-2 22 11 11 24 2 11ZM12 8c-5 0-5 7 0 7s5-7 0-7Z',
  back: 'M22 12Q13 11 3 12m7-7-7 7 7 6',
  next: 'M2 13q9-1 19 0m-7-7 7 7-7 6',
  close: 'M5 5l14 14M19 5Q13 12 5 19',
  swap: 'M4 10C6 2 16 2 20 9l-1-5m1 5-5-1m5 6C18 22 8 22 4 15l1 5m-1-5 5 1',
  copy: 'M8 8h12v13H8L8 8Zm-3 8H3V3l12 .2V5',
  save: 'M12 2v13m-5-5 5 5 5-5M3 15v6l18-.5V15',
  mouse: 'M12 2Q4 2 5 13c0 12 14 12 14 0Q20 2 12 2Zm0 3v5M5 12h14',
  move: 'M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4',
  time: 'M5 3h14M5 21h14M7 3C7 14 17 10 17 21M17 3C17 14 7 10 7 21M9 7h6m-5 11h4',
  hand: 'M6 14V7q1-3 3 0v4-7q2-3 3 0v7-6q2-3 3 0v6-4q2-2 3 .3V15q-1 9-9 6l-6-7q-1-4 3 0Z',
  tap: 'M9 13V6q1.5-2.6 3 0v6l5.4 1q2 .6 1.8 3l-.9 5H10l-4.6-6q.2-2.6 3.6-.5ZM6 6q-1.6-3 1-5.2M15 6q1.6-3-1-5.2',
}

export type Mark = keyof typeof marks
export function Pen({ name }: { name: Mark }) {
  return (
    <svg className="field-pen" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={marks[name]} />
    </svg>
  )
}

export function Fir({ x, y, size, shade }: { x: number; y: number; size: number; shade: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`} stroke="#273e34">
      <path d="M1 1 0-73" strokeWidth="3" />
      <path fill={shade} d="M0-81-9-58-5-60-16-44-10-45-21-29-15-30-25-14-18-16-22-9-2-15 6-12 7-16 21-10 18-17 24-14 12-31 19-29 8-48 14-46 4-64 8-62Z"/>
      <path d="M1-70 0-15m-7-35 7-6 8 5M-12-34l12-9 8 6M-17-21l17-10 12 8M-13-29l12-9" opacity=".76" />
    </g>
  )
}

// The deckled edge is part of the wash itself. No runtime blur or displacement filter.
function Valley() {
  return (
    <>
      <path fill="#bdd6d6" stroke="none" d="M22 142 14 131 29 127 12 120 31 111 20 107 27 98 17 91 40 87 25 81 63 77 46 71 54 68 42 65 82 59 69 54 106 52 89 46 150 44 132 36 213 40 203 34 264 46 253 50 310 57 285 59 335 68 316 72 350 78 333 84 347 94 324 94 353 110 343 119 356 134 336 142Z"/>
      <path fill="#e99b58" d="M218 81c-3-41 59-44 62-4 3 43-60 45-62 4Z" stroke="#a25b35"/>
      <path d="M40 91h65m-51-5 30-1m148 5 79-2m-35-6 46-1M150 61l-52 1" stroke="#fff5d9" strokeWidth="4"/>
      <path d="M20 145 91 90l33 21 41-27 27 8 44-12 37 39 38-22 33 45-9 38H29Z" fill="#c38b73"/>
      <path d="m22 155 45-38 20 8 33-35 12-4 34-34 37 47 7-1 29 27 11-8 27 14 31-23 41 48-16 20-300 4Z" fill="#7c9cab"/>
      <path d="m43 155 42-16 37-44 40-34-21 51-12 6-22 33m67-81 17 39-3 6 44 40-64-39Z" fill="#537589" stroke="none"/>
      <path d="m112 99 11-11 10-3 33-33 37 47-19-12-5 4-12-18-8 23-4-12-20 21 7-15-11 6 2-6Z" fill="#fff9e9"/>
      <path d="m119 111 15-15m-16 23 25-17m6 4 10-14m7-7 8 21-2-14m-28 31 14-9m29-13 9 18 4-1 19 15m42-7 10 12m33-12 15-10" opacity=".68"/>
      <path fill="#90aa75" d="M19 152q73-58 139-10 37 25 89-3 40-23 96-7l-6 48-300 5Z"/>
      <path fill="#578077" d="m16 167 43-18 4-9 8 5 6-15 7 11 8-4 6 7 13-4 15 12 76 18 67-15 21-11 29 3 20 21-21 13-252 6Z"/>
      <path fill="#6ea9ae" d="M36 174q90-9 153-5l131-4-32 40 11 7-24 8 14 4-64 5 18 6-63 1-86-19Z"/>
      <path d="m81 177 96-2m36 2 62-3m-140 11 49-1m-44 6h13m81-7h30m-64 12 58-2m-84 8h62m-88 2h12m43 8h30" stroke="#f5edc9" strokeWidth="2.2"/>
      <path fill="#d8b459" d="M28 181q54-9 112 13l-13 1 66 18-15 2 66 17-36 3 12 4-98-5 12-4-43-6 10-4-55-9 13-3-34-9 12-4-28-6Z"/>
      <path fill="#78924e" d="M188 204q88-11 140-45l-2 7 21-1-14 12 10 6-19 5 10 4-29 5 9 5-62 14Z"/>
      <Fir x={302} y={183} size={1.21} shade="#38675a" />
      <Fir x={278} y={184} size={.79} shade="#4e7861" />
      <Fir x={319} y={177} size={.65} shade="#65804b" />
      <Fir x={58} y={194} size={1.62} shade="#365f51" />
      <Fir x={95} y={192} size={1.05} shade="#5f834c" />
      <Fir x={34} y={193} size={.75} shade="#65845a" />
      <path d="m79 207-8-10 12 8 2-13 3 14 5-9m13 19 4-6 1 7m178-21 3-8 2 7 8-11M31 195l25 5m-5 5 17 2m55 15 44 4m119-23 21-3M95 40q8-4 13 3 2-9 12-10m-37 18q5-5 10-1 2-5 8-6m23-15q5-3 7 1 1-5 6-7" />
    </>
  )
}

function Stag() {
  return (
    <g transform="translate(66 41)">
      <path d="M11 174q77-13 197-3l-19 9-87 7-88-6" stroke="none" fill="#b4b778"/>
      <path d="M24 172 13 163l18 8 7-16 1 14m142 3 5-11 1 9 13-10m-35 18 26-2m-124 2 46 2M44 171h18" />
      <path fill="#865540" d="M72 108l24 31-7 36 7-1 11-39-15-34m46 7 16 31 17 32-8 1-30-42-9-19"/>
      <path d="m152 48-12-18-2-21m2 22-18-8-4-11m19 11-10-18m26 41 16-20-1-19m1 20 15-9 2-12m-20 18 12-21" strokeWidth="3.2"/>
      <path fill="#c77b41" d="M160 44q-17-14-26 11l-19 29q-26 3-54-1L42 72q-2 17 16 21-9 20-6 37l1 41 7 1 6-36 21-21q19 7 31 4l9 52 6 1 3-59q22-16 21-47l20-4 7-10Z"/>
      <path fill="#fff0cf" stroke="none" d="m154 58 25-2-4 6-19 5c-2 33-11 34-20 40l6-17Zm-67 57 31-4v8Z"/>
      <path fill="#c77b41" d="M140 48q-21-1-22-15 15 0 22 15m17-7q12-13 18-10-3 9-18 10"/>
      <path d="m154 48 2 .5m23 5 4-1M55 171l5 1m67-2h5" strokeWidth="4.5"/>
      <path d="M68 93h2m6 4h2m7-6h1m9 4h1m-26 7h1" stroke="#ffdfaa" strokeWidth="3.5"/>
    </g>
  )
}

export function FieldStudy({ page = 0 }: { page?: number }) {
  return (
    <svg className="field-study" viewBox="0 0 360 265" aria-hidden="true" stroke="#343c32" fill="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      {page === 0 && <Valley />}
      {page === 1 && <>
        <circle cx="160" cy="125" r="94" fill="#f1cc88" stroke="none"/>
        <Fir x={61} y={207} size={2.1} shade="#427762"/><Fir x={95} y={205} size={1.37} shade="#82a269"/>
        <Fir x={284} y={202} size={1.65} shade="#618662"/>
        <Stag />
      </>}
      {page === 2 && <>
        <Valley />
        <g fill="#304739" strokeWidth="2.5">
          <path d="M39 81Q213-14 333 70" fill="none" strokeDasharray="3 6"/>
          {[77, 114, 151, 187, 222, 257, 287].map((x, i) => (
            <g key={x} transform={'translate(' + x + ' ' + [75, 62, 66, 34, 46, 57, 64][i] + ') rotate(9)'}>
              <ellipse rx="5" ry="3.5"/><path d="M4 0v-17" />
            </g>
          ))}
        </g>
      </>}
      {page === 3 && <>
        <g transform="translate(37 50) rotate(-11 111 87)">
          <path d="M0 0h218v186H0Z" fill="#fbf3d8"/>
          <g transform="translate(6 0) scale(.58)"><Valley /></g>
          <path d="m23 158 59 1m-53 6 93 1"/>
        </g>
        <g transform="translate(227 29) rotate(13)">
          <path fill="#fffbeb" d="M0 0h110v129H0Z"/>
          <g transform="translate(-19 4) scale(.41)"><Stag /></g>
          <path d="m14 108 62 1m-52 6 32 1"/>
        </g>
        <g transform="translate(176 142) rotate(6)" strokeWidth="2.1">
          <path fill="#35554a" d="M1 3h29l9-15h39L87 3l28 1 1 75L0 77Z"/>
          <path fill="#e5cf9d" d="M0 4h116v22H0Zm9-6h12v6H9Z"/>
          <circle cx="59" cy="42" r="29" fill="#d6974c"/>
          <circle cx="59" cy="42" r="22" fill="#294452"/>
          <circle cx="53" cy="35" r="6" fill="#faf3dd"/>
          <path d="M92 10h16v9H92Z" fill="#354139"/>
        </g>
      </>}
    </svg>
  )
}
