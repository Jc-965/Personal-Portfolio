import { useRef } from 'react'
import { activeWorld } from './terrainCache'
import { WORLDS, newWorld, type World } from './worlds'
import { Pen } from './FieldArt'
import useDialogFocus from '../../hooks/useDialogFocus'
import CampusCard from './campus/card'
import { CAMPUS } from './campus/season'

export default function WorldAtlas({ onWorld, close }: { onWorld: (world: World) => void; close: () => void }) {
  const sheet = useRef<HTMLElement>(null)
  const current = activeWorld()
  useDialogFocus(sheet, close)
  return (
    <div className="sketch-modal">
      <section className="atlas" role="dialog" aria-modal="true" aria-label="World atlas" ref={sheet}>
        <header>
          <h2>World atlas</h2>
          <button className="sketch-btn" aria-label="Close atlas" onClick={close}><Pen name="close"/></button>
        </header>
        <p>Choose a new landscape. Your melody is preserved, but terrain edits do not carry over.</p>
        <div>
          {WORLDS.map((land, kind) => (
            <button key={land.name} onClick={() => onWorld(newWorld(kind))}>
              <svg aria-hidden="true" viewBox="0 0 180 110" stroke="#313d34" strokeWidth="1.5">
                <path d="M1 5 178 2 176 104 3 107Z" fill={land.sky}/>
                <circle cx={kind === 1 ? 63 : 127} cy="33" r="18" fill={land.light}/>
                <path fill={land.stone} d={kind === 1 ? 'M2 40h39l6 21 47-3 8-27 37 2 5 22 33 7-1 31H2Z' :
                  'M2 71 30 33 41 42 79 11 122 56 144 34 177 72 176 98H3Z'}/>
                {kind !== 1 && <path fill="#fff9eb" d="M41 42 79 11 122 56 88 37 92 47 75 30 61 52 63 38Z"/>}
                <path fill={land.trees} d="M3 60Q45 85 96 68T177 65L176 104 3 107Z"/>
                <path fill="#80b5bd" d="M12 85 133 75 96 92 148 102 35 105 75 93Z"/>
                <path d="M26 92 37 61 47 90ZM43 96 54 49 68 94ZM144 88 154 55 168 91Z" fill={kind === 2 ? '#e2edef' : land.trees}/>
                {/* The campus card has a drawing of its own, which covers the mountains. */}
                {kind === CAMPUS && <CampusCard/>}
              </svg>
              <strong>{land.name}</strong>
              <span>{land.description}</span>
              {current.kind === kind && <small>Redraw this world</small>}
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
