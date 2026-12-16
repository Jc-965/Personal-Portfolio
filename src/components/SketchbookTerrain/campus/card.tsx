import './campus.css'

/**
 * The picture on the campus card of the world atlas, drawn inside the card's own 180 by 110 drawing. It covers
 * the whole card: a hall of buff brick with a copper roof and a round tower, the lawn in front of it, and the
 * Fence. The world atlas is part of the main sketchbook, so this file must stay free of the campus dataset.
 */
export default function CampusCard() {
  return (
    <g>
      <path d="M1 5 178 2 176 104 3 107Z" fill="#8fb6d9" />
      <circle cx="141" cy="27" r="15" fill="#ffd9a0" />
      <path fill="#7fa98c" d="M3 62Q30 44 58 55T110 50 177 58L176 104 3 107Z" />
      {/* The tower: a plinth, a drum with its columns, and a copper cap. */}
      <path fill="#dcc58f" d="M72 60V40H98V60Z" />
      <path fill="#ece4cf" d="M75 40V36H95V40Z" />
      <path fill="#dcc58f" d="M78 36V20H92V36Z" />
      <path fill="none" d="M81.5 36V20M85 36V20M88.5 36V20" strokeWidth="1" />
      <path fill="#79ad98" d="M76 20H94L87 8H83Z" />
      {/* The hall under it, with a hipped copper roof and a row of tall windows. */}
      <path fill="#79ad98" d="M24 62 31 51H139L146 62Z" />
      <path fill="#dcc58f" d="M27 62H143V86H27Z" />
      <path fill="#3d3a38" d="M80 86V74Q85 66 90 74V86Z" />
      <path fill="#4b5a66" stroke="none"
        d="M35 67h6v12h-6ZM48 67h6v12h-6ZM61 67h6v12h-6ZM103 67h6v12h-6ZM116 67h6v12h-6ZM129 67h6v12h-6Z" />
      <path fill="#86b95a" d="M3 84Q60 80 176 86V104L3 107Z" />
      <path fill="#e9dfc7" d="M78 86H92L104 105 66 106Z" />
      {/* The Fence, in the school's red. */}
      <path fill="none" stroke="#c41230" strokeWidth="2.6" strokeLinecap="round"
        d="M118 99V91M130 100V92M142 101V93M154 102V94M116 94 156 97M116 97.5 156 100.5" />
      <path fill="#4f8a3f" d="M9 90Q4 76 13 70 24 74 19 90ZM160 84Q156 72 164 67 173 72 169 85Z" />
    </g>
  )
}
