import { useLayoutEffect, useRef } from 'react'
import { signals } from './worldSignals.ts'

// Keep this mounted above every sheet, including during the initial shader compile.
export default function InkCursor() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const nib = ref.current!
    let x = -50, y = -50
    // What the last pointer event said: whether it was over the open scene, and which buttons were down.
    let overWorld = false
    let buttons = 0
    let secondary = false
    let space = false
    function position() {
      const locked = !!document.pointerLockElement
      nib.toggleAttribute('data-locked', locked)
      nib.style.transform = 'translate3d(' + ((locked ? innerWidth / 2 : x) - 14) + 'px,' +
        ((locked ? innerHeight / 2 : y) - 14) + 'px,0)'
    }
    // The pencil stands for the brush. It is put away while a drag would turn the camera instead: anywhere in
    // explore mode, and in sculpt mode with the right or middle button, a Control click, or Space held.
    function showTool() {
      const turning = signals.mode === 'explore'
        || (signals.mode === 'sculpt' && (space || secondary || (buttons & 6) !== 0))
      nib.toggleAttribute('data-turn', overWorld && turning)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      if (!document.pointerLockElement) {
        x = event.clientX
        y = event.clientY
      }
      const target = event.target instanceof Element ? event.target : null
      overWorld = !!target?.closest('.sketchbook-canvas-wrapper') && !target.closest('.sketch-ui-surface')
      buttons = event.buttons
      secondary = event.ctrlKey && (event.buttons & 1) !== 0
      nib.toggleAttribute('data-pressed', !!event.buttons)
      nib.toggleAttribute('data-link', !!target?.closest('button,input'))
      showTool()
      position()
    }
    const key = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return
      space = event.type === 'keydown'
      showTool()
    }
    const release = () => {
      space = false
      showTool()
    }
    const hide = () => { x = y = -50; position() }
    position()
    const events = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
    for (const type of events) document.addEventListener(type, move, true)
    document.addEventListener('keydown', key)
    document.addEventListener('keyup', key)
    window.addEventListener('blur', release)
    document.addEventListener('pointerlockchange', position)
    document.documentElement.addEventListener('pointerleave', hide)
    return () => {
      for (const type of events) document.removeEventListener(type, move, true)
      document.removeEventListener('keydown', key)
      document.removeEventListener('keyup', key)
      window.removeEventListener('blur', release)
      document.removeEventListener('pointerlockchange', position)
      document.documentElement.removeEventListener('pointerleave', hide)
    }
  }, [])
  return (
    <div ref={ref} className="sketch-cursor" aria-hidden="true">
      <div className="sketch-cursor__shape"/>
      <svg viewBox="0 0 30 30" fill="#f6c879" stroke="#203731" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M2 27 5 19 21 3q4-2 6 5L11 24Z"/>
        <path d="m5 19 6 5-9 3Z" fill="#fff9df"/><path d="m19 6 6 5M8 21 21 9"/>
      </svg>
    </div>
  )
}
