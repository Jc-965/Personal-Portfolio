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

function guidePages(touch: boolean, campus: boolean): Page[] {
  // The key names printed on the visitor's keyboard.
  const apple = isApplePlatform()
  const undo = apple ? 'Cmd Z' : 'Ctrl Z'
  return [
    {
      title: campus ? 'Shape the lawns' : 'Shape the hills',
      caption: campus ? 'From the Cut to the Mall' : 'The valley, just before dusk',
      text: campus ? 'Drag over a lawn to shape it. The brush follows the grass and stops at the paths. Restore brings back the original slope.'
        : 'Welcome to my sketchbook. Use the sculpting tools to shape the hills and explore the valley.',
      tab: 'pencil',
      tips: touch ? [
        ['hand', 'Drag to paint. Move two fingers to turn the view. Pinch to zoom.'],
        ['swap', 'Tap the view name to change angles.'],
        ['pencil', 'Tap a brush to pick it. Choose Look to turn the camera with one finger.'],
        ['time', 'Undo your last stroke, or turn on decay to gradually restore the terrain.'],
      ] : [
        ['mouse', <>Drag to sculpt. To turn the camera, right-drag or hold <kbd>Space</kbd> and drag. Scroll to zoom.</>],
        ['swap', <>Pan with <kbd>W A S D</kbd>, turn with <kbd>Q E</kbd>, and rise or sink with <kbd>R C</kbd>. Click the view name for another angle.</>],
        ['pencil', campus ? 'Use 1 to 5 for Mound, Hollow, Level, Smooth and Restore. Hold the brush in place to build up a slope.' : <>Pick a brush, or press <kbd>1</kbd> to <kbd>5</kbd>. Smooth softens sharp edges, and Dig lowers the land.</>],
        ['time', <><kbd>[</kbd> and <kbd>]</kbd> resize the brush. Undo with <kbd>{undo}</kbd>, or turn on decay to gradually restore the terrain.</>],
      ],
    },
    {
      title: 'Take a walk',
      caption: campus ? 'A walk across campus' : 'Spotted near the pines',
      text: touch
        ? campus ? 'Choose Explore to walk across campus. Tap the map to visit a landmark.' : 'Choose Explore to head down to the trail. Keep an eye out for deer along the water.'
        : 'Press M to switch modes. In Explore, click the scene to control the camera with your mouse. Press Esc to release the cursor.',
      tab: 'compass',
      tips: touch ? [
        ['move', 'Press and hold the walk button to move forward. Lift your finger to stop.'],
        ['hand', 'Drag across the scene to look around. Use your other thumb to steer as you walk.'],
        ['sound', 'Tap Jump to hop, or tap the whistle. The animals react when they hear it.'],
        ['swap', 'Tap a map dot to visit another place.'],
        ['tap', campus ? 'Tap the prompt at the Fence to paint it, or try a bench for a new view.' : 'Tap the prompt to use what it names: sit on a bench, light the campfire, skip a stone, or take the canoe out.'],
      ] : [
        ['move', <>Walk forward or back with <kbd>W S</kbd>, and step sideways with <kbd>A D</kbd>. Hold <kbd>Shift</kbd> to run.</>],
        ['compass', <>Turn with <kbd>← →</kbd>. Use <kbd>↑ ↓</kbd> to look up or down.</>],
        ['sound', <>Press <kbd>Space</kbd> to jump and <kbd>F</kbd> to whistle. The animals react when they hear it.</>],
        ['swap', 'Click a map dot to visit another place.'],
        ['tap', campus ? <>Walk up to the Fence and press <kbd>E</kbd> to paint it. You can also sit on a bench or pet a terrier.</> : <>Press <kbd>E</kbd> to use what the prompt names: sit on a bench, light the campfire, skip a stone, or take the canoe out.</>],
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
        ['compass', 'Select Walk ridge to visit the highest peak in your melody. Your melody is saved in this browser.'],
      ],
    },
    {
      title: 'Keep a picture',
      caption: 'Two prints from one walk',
      text: 'Select Photo in Sculpt or Explore to capture your current view and an alternate angle of the valley.',
      tab: 'camera',
      tips: [
        ['hand', 'With a brush selected, tap an animal to pet it. Hold one to pick it up, then tap to place it.'],
        ['save', 'Save a clean photo or select one and save it as a postcard.'],
        ['show', 'Photos exclude the interface. Select the eye icon to hide the tools while exploring.'],
      ],
    },
  ]
}

export default function SketchbookTutorial({ onClose, campus }: { campus: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null)
  const [index, setIndex] = useState(0)
  const pages = guidePages(useTouchDevice(), campus)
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
