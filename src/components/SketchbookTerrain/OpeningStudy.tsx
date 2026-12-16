import { Fir } from './FieldArt'

// The horizon is inked twice, once in graphite and once with the side of the pencil.
const crest = 'M-20 466 105 331 121 338 185 274 207 313 228 310 327 416 417 347 438 354 513 267 529 273 595 198 628 233 682 151 703 134 727 87 768 161 790 170 883 318 913 288 951 344 1002 302 1024 316 1094 230 1254 391 1351 288 1391 329 1411 317 1460 378'
const bank = 'M-10 447 Q123 380 316 465 T623 505 Q780 467 873 495 T1160 443 Q1292 388 1450 461'
const distant = 'M-10 332 85 226 224 356 342 257 421 341 530 311 695 189 782 254 942 158 1010 243 1050 237 1194 365 1342 204 1460 302'

export default function OpeningStudy() {
  return (
    <svg className="opening-study" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none"
      stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <defs>
        <pattern id="pencil-grain" patternUnits="userSpaceOnUse" width="27" height="29">
          <path strokeWidth="1.25" d="M0 29 27 0M-4 23 18 0M10 29 28 9M21 28l7-10M0 10 8 0"/>
        </pattern>
        <linearGradient id="opening-sky" x2="0" y2="1">
          <stop stopColor="#aac8cf"/><stop offset=".6" stopColor="#ffdb9f"/><stop offset="1" stopColor="#fcf4da"/>
        </linearGradient>
      </defs>
      <path className="study-colour" d="M0 0h1440v602H0Z" fill="url(#opening-sky)" stroke="none"/>
      <g className="study-lines">
        <path pathLength="1" strokeWidth="1" strokeDasharray="1" d="M0 505H1440M720 0V900M178 736 1187-50M1270 620 491-25"/>
        <circle pathLength="1" cx="720" cy="375" r="301" strokeWidth="1"/>
        <circle pathLength="1" cx="720" cy="375" r="290" strokeWidth="1"/>
        <circle pathLength="1" cx="860" cy="225" r="116" strokeWidth="1"/>
        <path pathLength="1" d="M661 375h118m-59-60v120M528 226h664M860 59v321"/>
      </g>
      <circle pathLength="1" className="study-ink" cx="860" cy="225" r="96" fill="#f3a453"/>
      <path pathLength="1" className="study-ink" d={distant + 'V578H-10Z'} fill="#d39b7a"/>
      <path pathLength="1" className="study-ink" d={crest + 'V566H-20Z'} fill="#8eabb4" strokeWidth="3.2"/>
      <path pathLength="1" className="study-ink" d={crest} transform="translate(2 5)" strokeWidth="1.3"/>
      <path className="study-shadows" fill="url(#pencil-grain)" d="M727 87 702 210 646 316 679 294 514 525 263 472 439 354 513 267 529 273 595 198 628 233 682 151 703 134Z M742 171 808 294 773 270 927 485 815 410 746 254Z M1094 230 1012 451 884 471Z M185 274 87 426 0 451Z"/>
      <path pathLength="1" className="study-ink study-snow" fill="#fffbef" d="M595 198 628 233 682 151 703 134 727 87 768 161 790 170 883 318 814 245 823 287 743 182 748 222 724 169 680 252 684 206 630 284 637 259 580 301 611 244 560 255Z"/>
      <path pathLength="1" className="study-ink study-snow" d="M621 326l43-46-13 30 35-48-36 78m87-70 39 85-17-13 48 72m-357-41 43-48m18 9 57-67M802 504l193-119 27 2 43-67M475 418l-46 54M787 370l19 36 11 9M668 256l-23 46M561 337l23-36M409 181q21-8 34 5 4-13 18-16m-2-29q20-8 26 6 10-17 31-18"/>
      <path className="study-ink study-bank" pathLength="1" d={bank + 'V564H0Z'} fill="#829965"/>
      <g className="study-firs">
        {Array.from({length: 38}, (_, i) => <Fir key={i} x={15+i*38} y={560 - 53*Math.cos(i*.33)}
          size={.41 + .84*Math.abs(Math.sin(7*i))} shade={i%2 ? '#456759' : '#598170'}/>)}
        <path d="M0 507Q441 531 648 580L531 611 587 638Q361 568 0 650ZM1440 531Q1118 570 963 611L1140 670 1440 627Z" fill="#789459"/>
        {[50,174,261,370,465,1012,1125,1246,1390].map((x,i) => <Fir key={x} x={x} y={604+16*Math.sin(i)} size={1.6+2*Math.abs(Math.sin(i*5))} shade="#385e50"/>)}
        <path d="M0 672l215-71 352 47-75 4 99 27-211-9-96 52L0 839ZM1440 604l-215 6-271 64 104 13 382 98Z" fill="url(#pencil-grain)"/>
      </g>
      <path className="study-ink study-bank" pathLength="1" d="m503 555 478-8m-270 15 148 1m-192 9 212-1m-266 21 149-2m29 4 91-1m-219 20 72 1m110-5 114-5M341 694l103-3m495-7 134 1" />
    </svg>
  )
}
