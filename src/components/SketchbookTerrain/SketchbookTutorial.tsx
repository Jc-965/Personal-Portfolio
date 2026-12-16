import { useRef, useState, type ReactNode } from 'react'
import useDialogFocus from '../../hooks/useDialogFocus'
import useTouchDevice from '../../hooks/useTouchDevice'
import { FieldStudy, Pen, type Mark } from './FieldArt'
import { isApplePlatform } from './controls.ts'

interface Page {
  title: string
  caption: string
  text: string
  tab: Mark
  tips: [Mark, ReactNode][]
}

function guidePages(touch: boolean): Page[] {
  // The key names printed on the visitor's keyboard.
  const apple = isApplePlatform()
  const alt = apple ? 'Option' : 'Alt'
  const undo = apple ? 'Cmd Z' : 'Ctrl Z'
  return [
    {
      title: 'Shape the hills',
      caption: 'The valley, just before dusk',
      text: 'You found my sketchbook. Start above the pines and try drawing a ridge by the lake.',
      tab: 'pencil',
      tips: touch ? [
        ['hand', 'Drag to paint. Move two fingers to turn the view. Pinch to zoom.'],
        ['swap', 'Tap the view name to change angles.'],
        ['pencil', 'Tap a brush to pick it. Choose Look to turn the camera with one finger.'],
        ['time', 'Undo a stroke or turn on decay to let the hills settle.'],
      ] : [
        ['mouse', <>Drag to sculpt. Right drag turns the camera, and so does <kbd>Space</kbd> with a drag. Scroll to zoom.</>],
        ['swap', <>Pan with <kbd>W A S D</kbd>, turn with <kbd>Q E</kbd>, and rise or sink with <kbd>R C</kbd>. Click the view name for another angle.</>],
        ['pencil', <>Pick a brush, or press <kbd>1</kbd> to <kbd>5</kbd>. <kbd>Shift</kbd> smooths, and <kbd>{alt}</kbd> digs where you would raise.</>],
        ['time', <><kbd>[</kbd> and <kbd>]</kbd> resize the brush. Undo with <kbd>{undo}</kbd>, or turn on decay to let the hills settle.</>],
      ],
    },
    {
      title: 'Take a walk',
      caption: 'Spotted near the pines',
      text: touch
        ? 'Choose Explore to head down to the trail. Keep an eye out for deer along the water.'
        : 'Press M to switch modes. In Explore, click the valley to look around with the mouse. Press Esc to free it.',
      tab: 'compass',
      tips: touch ? [
        ['move', 'Press and hold the walk button to move forward. Lift your finger to stop.'],
        ['hand', 'Drag across the valley to look around. Use your other thumb to steer as you walk.'],
        ['sound', 'Tap Jump to hop. Tap the whistle, and the animals can hear you.'],
        ['swap', 'Tap a map dot to jump to a different trail.'],
      ] : [
        ['move', <><kbd>W S</kbd> walk forward or back. <kbd>A D</kbd> step sideways. Hold <kbd>Shift</kbd> to run.</>],
        ['compass', <>Turn with <kbd>Q E</kbd> or <kbd>← →</kbd>. Use <kbd>↑ ↓</kbd> to look up or down.</>],
        ['sound', <><kbd>Space</kbd> jumps. <kbd>F</kbd> whistles, and the animals can hear you.</>],
        ['swap', 'Click a map dot to jump to a different trail.'],
      ],
    },
    {
      title: 'Play the ridge',
      caption: 'A line for clarinet',
      text: 'I play clarinet. In Ridgeline, you can draw a skyline and hear it played.',
      tab: 'music',
      tips: [
        ['mountain', touch ? 'Drag a summit up or down, or sweep across the skyline.' : 'Drag across the peaks or tab to a note and use the arrow keys.'],
        ['music', touch
          ? 'Open Rhythm to pick a pattern, add notes, or set the tempo. Tap a beat for the next length, and hold it to go back.'
          : 'Open Rhythm to pick a pattern, add notes, or set the tempo. Click a beat for the next length, and right click to go back.'],
        ['compass', 'Walk ridge takes you to your highest note. Your tune stays in this browser.'],
      ],
    },
    {
      title: 'Keep a picture',
      caption: 'Two prints from one walk',
      text: 'In Sculpt or Explore, press Photo to keep your view. I’ll frame a second shot from another spot in the valley.',
      tab: 'camera',
      tips: [
        ['hand', 'Want a deer in the shot? With the brush active, tap one to pick it up. Tap again to set it down.'],
        ['save', 'Save a clean photo or select one and save it as a postcard.'],
        ['show', 'Photos leave out the tools. Tap the eye to hide them while you explore.'],
      ],
    },
  ]
}

export default function SketchbookTutorial({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null)
  const [index, setIndex] = useState(0)
  const pages = guidePages(useTouchDevice())
  const page = pages[index]
  const last = index === pages.length - 1
  useDialogFocus(dialogRef, onClose)

  return (
    <div className="sketch-modal sketch-tutorial-shell">
      <section ref={dialogRef} tabIndex={-1} className="sketch-tutorial" role="dialog" aria-modal="true"
        aria-labelledby="sketch-tutorial-title" aria-describedby="sketch-tutorial-description"
        onKeyDown={event => {
          if (event.key === 'ArrowRight') setIndex(Math.min(pages.length - 1, index + 1))
          if (event.key === 'ArrowLeft') setIndex(Math.max(0, index - 1))
        }}>
        <div className="guide-illustration">
          <div className="guide-paint" key={index}>
            <FieldStudy page={index} />
            <p>{page.caption}</p>
          </div>
          <div className="guide-swatches" aria-hidden="true"><i/><i/><i/><i/><i/></div>
        </div>
        <div className="guide-leaf">
          <header className="guide-heading">
            <span><Pen name="book"/> Field guide</span>
            <span className="guide-count">0{index + 1} / 0{pages.length}</span>
            <button className="sketch-btn sketch-dismiss" type="button" aria-label="Close guide" onClick={onClose}><Pen name="close"/></button>
          </header>
          <div className="guide-notes" key={index} aria-live="polite">
            <h2 id="sketch-tutorial-title">{page.title}</h2>
            <p id="sketch-tutorial-description">{page.text}</p>
            <ul>{page.tips.map(([icon, tip]) => <li key={icon}><Pen name={icon}/><span>{tip}</span></li>)}</ul>
          </div>
          <footer>
            <button type="button" className="sketch-btn" onClick={index ? () => setIndex(index - 1) : onClose}>
              {index ? <><Pen name="back"/> Back</> : 'Skip intro'}
            </button>
            <button type="button" className="sketch-btn sketch-btn--active" onClick={() => last ? onClose() : setIndex(index + 1)}>
              {last ? 'Start sketching' : 'Next'} <Pen name="next"/>
            </button>
          </footer>
        </div>
        <nav className="guide-tabs" aria-label="Guide pages">
          {pages.map(({ tab, title }, i) => (
            <button key={tab} type="button" aria-label={title} aria-current={i === index ? 'page' : undefined}
              onClick={() => setIndex(i)}><Pen name={tab}/></button>
          ))}
        </nav>
      </section>
    </div>
  )
}
