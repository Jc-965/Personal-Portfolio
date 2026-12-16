import { useSyncExternalStore } from 'react'
import useTouchDevice from '../../hooks/useTouchDevice'
import { Pen } from './FieldArt'
import { USE_KEY, prompt } from './useAction.ts'
import '../../styles/sketchbook-field.css'

/**
 * The prompt that names what the visitor can use from where they stand, such as "Sit" or "Light the fire". It is
 * a button, so a tap or a click uses the thing, and so does the key that it shows. `onUse` reports a press.
 */
export default function UsePrompt({ onUse }: { onUse: () => void }) {
  const offered = useSyncExternalStore(prompt.subscribe, prompt.get)
  const touch = useTouchDevice()
  if (!offered) return null
  return (
    <button type="button" className="sketch-btn sketch-ui-surface sketch-use" aria-label={offered.label}
      aria-keyshortcuts={USE_KEY.toUpperCase()} onClick={onUse}>
      {touch ? <Pen name="tap"/> : <kbd>{USE_KEY.toUpperCase()}</kbd>}
      <span>{offered.label}</span>
    </button>
  )
}
