import { useRef, useState } from 'react'
import { m, AnimatePresence } from 'framer-motion'
import { STAR_COLORS } from './star'

/** Outcome of saving a message. Null when the page has no star to save it on. */
export type MessageSaveResult = 'saved' | 'flagged' | 'unavailable' | null

/** Why the server did not store a message the parent sent on its own: it was flagged, or the save failed. */
export type MessageSaveError = 'flagged' | 'unavailable'

interface StarEditorProps {
  hasVisitStar: boolean
  isPhone: boolean
  selectedColor: string
  onColorSelect: (color: string) => void
  /** Save a trimmed message on the visitor's star. */
  onSaveMessage: (message: string) => Promise<MessageSaveResult>
  /**
   * The server did not store the message. The parent owns this state because
   * star creation also sends a message typed before the star had its key.
   */
  saveError: MessageSaveError | null
  /** Called on every edit of the message. The parent clears saveError. */
  onMessageChange: () => void
}

/**
 * The panel under the sky: a colour picker and a one-line message for the
 * visitor's star. The star already exists when the panel appears, so the
 * message field is read-only until the visitor chooses to edit it.
 */
export default function StarEditor({
  hasVisitStar,
  isPhone,
  selectedColor,
  onColorSelect,
  onSaveMessage,
  saveError,
  onMessageChange,
}: StarEditorProps) {
  const messageInputRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')
  const [isEditingMessage, setIsEditingMessage] = useState(false)
  const [hasSavedMessage, setHasSavedMessage] = useState(false)
  const [isModeratingMessage, setIsModeratingMessage] = useState(false)
  // The last submitted message failed moderation.
  const [filterError, setFilterError] = useState(false)
  const isMessageLocked = !isEditingMessage

  const handleMessageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setMessage(e.target.value)
    setFilterError(false)
    onMessageChange()
  }

  const submitMessage = async () => {
    if (isModeratingMessage) return

    setIsModeratingMessage(true)
    try {
      const result = await onSaveMessage(message.trim())
      if (result === null) return
      setFilterError(result === 'flagged')
      if (result === 'saved') {
        setIsEditingMessage(false)
        setHasSavedMessage(true)
      }
    } finally {
      setIsModeratingMessage(false)
    }
  }

  const startEditing = () => {
    setIsEditingMessage(true)
    setHasSavedMessage(false)
    window.requestAnimationFrame(() => messageInputRef.current?.focus())
  }

  const messageButtonLabel = isEditingMessage
    ? 'Submit'
    : (message.trim() ? 'Edit' : 'Add')

  return (
    <div className="constellation__editor">
      <div className="constellation__editor-header">
        <span className="constellation__editor-kicker">
          {hasVisitStar ? 'Your star is live' : 'Placing your star'}
        </span>
        <span className="constellation__editor-hint">
          {isPhone
            ? 'Drag your star, or double-tap the sky to send it there.'
            : 'Drag your star, double-click the sky to send it there, or use the arrow keys.'}
        </span>
      </div>

      <div className="constellation__controls" role="group" aria-label="Edit your star">
        <div
          className="constellation__color-picker"
          aria-label="Choose your star color"
        >
          {STAR_COLORS.map(c => (
            <button
              key={c.value}
              type="button"
              className={selectedColor === c.value ? 'active' : ''}
              style={{ '--btn-color': c.value } as React.CSSProperties}
              onClick={() => onColorSelect(c.value)}
              disabled={!hasVisitStar}
              aria-label={c.label}
            />
          ))}
        </div>
        <div className="constellation__input-wrap">
          <div className="constellation__message-row">
            <input
              ref={messageInputRef}
              type="text"
              className={`constellation__message ${filterError || saveError ? 'is-error' : ''} ${isMessageLocked || isModeratingMessage ? 'is-submitted' : ''}`}
              placeholder={isMessageLocked && !message
                ? 'No message yet. Your star is already up.'
                : 'Add a message to your star'}
              aria-label="Message for your star"
              maxLength={50}
              value={message}
              readOnly={isMessageLocked || isModeratingMessage}
              onChange={handleMessageChange}
              onKeyDown={e => {
                if (e.key === 'Enter' && isEditingMessage && !isModeratingMessage) {
                  e.preventDefault()
                  void submitMessage()
                }
              }}
            />
            <m.button
              type="button"
              className={`constellation__msg-btn ${isEditingMessage ? 'constellation__msg-btn--submit' : 'constellation__msg-btn--edit'}`}
              onClick={isEditingMessage ? () => { void submitMessage() } : startEditing}
              disabled={!hasVisitStar || isModeratingMessage}
              whileTap={{ scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              aria-label={isModeratingMessage
                ? 'Checking message'
                : isEditingMessage
                  ? 'Submit your message'
                  : message.trim()
                    ? 'Edit your message'
                    : 'Add a message to your star'}
              aria-busy={isModeratingMessage}
            >
              <AnimatePresence mode="wait" initial={false}>
                <m.span
                  key={messageButtonLabel}
                  className="constellation__msg-btn-label"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                >
                  {messageButtonLabel}
                </m.span>
              </AnimatePresence>
            </m.button>
          </div>
          <div role="status" aria-live="polite">
            <AnimatePresence>
              {hasSavedMessage && !isEditingMessage && !filterError && !saveError && (
                <m.span
                  className="constellation__saved"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.25 }}
                >
                  &#10003; saved to your star
                </m.span>
              )}
            </AnimatePresence>
            {(filterError || saveError === 'flagged') && (
              <span className="constellation__filter-error">Message blocked by the filter. Try rewording.</span>
            )}
            {!filterError && saveError === 'unavailable' && (
              <span className="constellation__filter-error">Couldn&apos;t save your message. Try again.</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
