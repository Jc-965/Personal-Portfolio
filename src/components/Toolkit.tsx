import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react'
import { m, useInView, useReducedMotion } from 'framer-motion'
import portfolio from '../content/portfolio.json'
import type { Line, SkillGroup } from './toolkitShell'

/** The three groups from the resume, in its order. */
const groups: SkillGroup[] = [
  { id: 'languages', items: ['Python', 'TypeScript', 'Kotlin', 'Swift', 'Java', 'C', 'C++', 'SQL', 'Dart', 'JavaScript', 'HTML/CSS'] },
  { id: 'technologies', items: ['React', 'Next.js', 'FastAPI', 'LangGraph', 'Android SDK', 'Flutter', 'Node.js', 'MCP', 'Supabase'] },
  { id: 'platforms', items: ['PostgreSQL', 'pgvector', 'Redis', 'Docker', 'AWS', 'Vercel', 'Firebase', 'GitHub Actions (CI/CD)'] },
]

/**
 * Hover and focus colour per skill, from Simple Icons where it has the mark.
 * Java, MCP, Next.js, and Vercel are black there, so they use a colour that reads on the dark terminal.
 */
const brand: Record<string, string> = {
  Python: '3776ab', TypeScript: '3178c6', Kotlin: '7f52ff', Swift: 'f05138', Java: 'ed8b00', C: 'a8b9cc', 'C++': '00599c', SQL: 'ffcc00', Dart: '0175c2', JavaScript: 'f7df1e', 'HTML/CSS': 'e34f26',
  React: '61dafb', 'Next.js': 'ffffff', FastAPI: '009688', LangGraph: '7fc8ff', 'Android SDK': '3ddc84', Flutter: '02569b', 'Node.js': '5fa04e', MCP: 'ffffff', Supabase: '3fcf8e',
  PostgreSQL: '4169e1', pgvector: '4169e1', Redis: 'ff4438', Docker: '2496ed', AWS: 'ff9900', Vercel: 'ffffff', Firebase: 'dd2c00', 'GitHub Actions (CI/CD)': '2088ff',
}

/**
 * One skill as its logo. The symbol id in public/skills/icons.svg is the name
 * lowercased with each plus sign spelled out and everything but letters and
 * digits removed, so Node.js is #nodejs and C++ is #cplusplus. The name stays in the DOM as the item's only text, which screen
 * readers announce and crawlers index, and CSS shows it as the tooltip.
 */
const skill = (name: string) => {
  const id = name.toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]/g, '')
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Focus is how keyboard and touch users reveal the name tooltip.
    <li key={name} className="toolkit__item" tabIndex={0} style={{ '--brand': `#${brand[name]}` } as CSSProperties}>
      <svg className={id === 'htmlcss' ? 'toolkit__icon toolkit__icon--pair' : 'toolkit__icon'} aria-hidden="true"><use href={`/skills/icons.svg#${id}`} /></svg>
      <span className="toolkit__name">{name}</span>
    </li>
  )
}

/** Half the widest tooltip, [GitHub Actions (CI/CD)], in CSS px, with margin. */
const TIP_HALF = 100

const INTRO = 'tree ~/skills'
const fileCount = groups.reduce((sum, group) => sum + group.items.length, 0)
const INTRO_OUTPUT: Line[] = [{ kind: 'text', text: 'skills' }, { kind: 'tree', groups }]

interface Entry {
  id: number
  command: string
  output: Line[]
}

let nextId = 0

/**
 * The Toolkit section, drawn as a terminal. The opening command types itself and prints the skills tree, and then
 * the prompt takes commands (toolkitShell.ts). Clicking a directory in the tree runs ls on it. Every skill is on
 * screen without typing anything.
 */
export default function Toolkit({ onOpenSketchbook }: { onOpenSketchbook: () => void }) {
  const headerRef = useRef<HTMLElement>(null)
  const terminalRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const headerInView = useInView(headerRef, { once: true, margin: '-60px' })
  const terminalInView = useInView(terminalRef, { once: true, margin: '-80px' })
  const reduce = useReducedMotion()
  const [typed, setTyped] = useState('')
  const [entries, setEntries] = useState<Entry[]>([])
  const [ready, setReady] = useState(false)
  const [shell, setShell] = useState<typeof import('./toolkitShell')>()
  const [cwd, setCwd] = useState('')
  const [matches, setMatches] = useState<string[]>([])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyIndex, setHistoryIndex] = useState(-1)

  useEffect(() => {
    if (terminalInView) void import('./toolkitShell').then(setShell)
  }, [terminalInView])

  // The opening command types itself, then its output arrives.
  useEffect(() => {
    if (!terminalInView || !shell || ready) return
    let i = 0
    const timers: number[] = []
    if (reduce) {
      // Reduced motion skips the typing. The output still prints from a timer, which keeps the state updates out
      // of the effect body.
      timers.push(window.setTimeout(() => {
        setTyped(INTRO)
        setEntries([{ id: nextId++, command: INTRO, output: INTRO_OUTPUT }])
        setReady(true)
      }, 0))
      return () => timers.forEach(window.clearTimeout)
    }
    const type = () => {
      i += 1
      setTyped(INTRO.slice(0, i))
      if (i < INTRO.length) timers.push(window.setTimeout(type, 42 + Math.random() * 40))
      else timers.push(window.setTimeout(() => {
        setEntries([{ id: nextId++, command: INTRO, output: INTRO_OUTPUT }])
        timers.push(window.setTimeout(() => setReady(true), 900))
      }, 260))
    }
    timers.push(window.setTimeout(type, 400))
    return () => timers.forEach(window.clearTimeout)
  }, [terminalInView, ready, reduce, shell])

  const run = (raw: string) => {
    const command = raw.trim()
    if (!command || !shell) return
    setMatches([])
    const output = shell.runCommand(command, groups, portfolio.profile, cwd)
    if (output === 'sketchbook') onOpenSketchbook()
    else if (output === 'clear') setEntries([])
    else if ('cwd' in output) {
      setCwd(output.cwd)
      setEntries(prev => [...prev.slice(-4), { id: nextId++, command, output: [] }])
    }
    // The window grows with its output but never scrolls, so only the last few entries stay.
    else setEntries(prev => [...prev.slice(-4), { id: nextId++, command, output }])
    setHistory(prev => [command, ...prev.slice(0, 40)])
    setHistoryIndex(-1)
    setInput('')
  }

  const onSubmit = (event: FormEvent) => { event.preventDefault(); run(input) }
  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (matches.length) setMatches([])
      else event.currentTarget.blur()
      return
    }
    if (event.key !== 'Tab') setMatches([])
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      const next = Math.min(history.length - 1, historyIndex + 1)
      setHistoryIndex(next)
      setInput(history[next] ?? '')
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      const next = Math.max(-1, historyIndex - 1)
      setHistoryIndex(next)
      setInput(next < 0 ? '' : history[next])
    } else if (event.key === 'Tab' && !event.shiftKey && shell) {
      event.preventDefault()
      const item = event.currentTarget
      const result = shell.complete(input, item.selectionStart ?? input.length, groups)
      setInput(result.value)
      setMatches(result.matches)
      requestAnimationFrame(() => item.setSelectionRange(result.caret, result.caret))
    }
  }
  // A press on an icon leaves focus on the icon, so its name shows and a phone keyboard stays closed.
  const focusInput = (event: PointerEvent) => {
    if (window.getSelection()?.toString() || (event.target as Element).closest('.toolkit__item, button')) return
    inputRef.current?.focus({ preventScroll: true })
  }
  // A tooltip centres on its icon unless that crosses the terminal's edge, then it aligns with the icon's near side.
  const placeName = (event: SyntheticEvent) => {
    const item = (event.target as Element).closest<HTMLElement>('.toolkit__item')
    const frame = terminalRef.current?.getBoundingClientRect()
    if (!item || !frame) return
    const box = item.getBoundingClientRect()
    const x = (box.left + box.right) / 2 - frame.left
    item.dataset.align = x < TIP_HALF ? 'start' : frame.width - x < TIP_HALF ? 'end' : ''
  }

  const renderLine = (line: Line, key: number) => {
    if (line.kind === 'hidden') return (
      <p key={key} className="toolkit__line">
        <button type="button" className="toolkit__dir toolkit__dir--button" onClick={onOpenSketchbook}>.sketchbook/</button>
        <span className="toolkit__line--muted">  cd .sketchbook</span>
      </p>
    )
    if (line.kind === 'text') return <p key={key} className={`toolkit__line ${line.tone ? `toolkit__line--${line.tone}` : ''}`}>{line.text}</p>
    if (line.kind === 'items') return (
      <div key={key} className="toolkit__line toolkit__ls">
        <span className="toolkit__dir">{line.dir}/</span>
        <ul className="toolkit__items" aria-label={line.dir}>{line.items.map(skill)}</ul>
      </div>
    )
    return (
      <div key={key} className="toolkit__tree">
        {line.groups.map((group, i) => (
          <m.div
            key={group.id}
            className="toolkit__row"
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25, delay: reduce ? 0 : 0.12 + i * 0.14 }}
          >
            <span className="toolkit__branch" aria-hidden="true">{i === line.groups.length - 1 ? '└──' : '├──'}</span>
            <button type="button" className="toolkit__dir toolkit__dir--button" onClick={() => run(`ls ${group.id}`)} title={`ls ${group.id}`}>{group.id}/</button>
            <ul className="toolkit__items" aria-label={group.id}>
              {group.items.map(skill)}
            </ul>
          </m.div>
        ))}
        <p className="toolkit__line toolkit__line--muted">{line.groups.length} directories, {fileCount} files</p>
      </div>
    )
  }

  return (
    <>
      <m.header
        ref={headerRef}
        className="section__header"
        initial={{ opacity: 0, y: 30 }}
        animate={headerInView ? { opacity: 1, y: 0 } : {}}
        transition={{ duration: 0.4 }}
      >
        <p className="section__eyebrow">
          <span className="section__eyebrow-icon">&#9670;</span>
          Toolkit
        </p>
        <h2>Languages, technologies, and platforms</h2>
      </m.header>

      {/* A press anywhere in the terminal focuses the prompt. data-target-cursor="off" keeps the target cursor's
          brackets off the whole terminal, skill icons included. */}
      <div ref={terminalRef} className="toolkit__terminal" data-target-cursor="off" onPointerDown={focusInput} onPointerOver={placeName} onFocus={placeName}>
        <div className="toolkit__bar">
          <span className="toolkit__bar-title">~/skills{cwd && '/' + cwd}</span>
          <span className="toolkit__bar-hint">{ready ? 'type help' : 'zsh'}</span>
        </div>
        <div className="toolkit__body">
          {entries.length === 0 && (
            <p className="toolkit__line toolkit__line--cmd">
              <span className="toolkit__prompt">$</span> {typed}
              {!ready && <span className="toolkit__cursor" aria-hidden="true" />}
            </p>
          )}
          {entries.map(entry => (
            <div key={entry.id} className="toolkit__entry">
              <p className="toolkit__line toolkit__line--cmd"><span className="toolkit__prompt">$</span> {entry.command}</p>
              {entry.output.map((line, i) => renderLine(line, i))}
            </div>
          ))}
          {ready && (
            <form className="toolkit__line toolkit__line--cmd toolkit__form" onSubmit={onSubmit}>
              <label htmlFor="toolkit-input" className="toolkit__prompt">$</label>
              <input
                id="toolkit-input"
                ref={inputRef}
                className="toolkit__input"
                value={input}
                onChange={event => { setMatches([]); setInput(event.target.value) }}
                onBlur={() => setMatches([])}
                onKeyDown={onKey}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label="Type a command, for example help"
                placeholder="help"
              />
            </form>
          )}
          {!!matches.length && <p className="toolkit__line toolkit__line--muted" role="status">{matches.join('  ')}</p>}
          {/* An invisible copy of the intro output and the prompt holds the terminal at its final height from the
              first paint. If the terminal grew while the opening command typed, it could grow above the viewport
              of a reader who has scrolled past, and the page under them would jump by the same amount. */}
          {!ready && (
            <div className="toolkit__reserve" aria-hidden="true" inert>
              {entries.length === 0 && INTRO_OUTPUT.map((line, i) => renderLine(line, i))}
              <p className="toolkit__line">&nbsp;</p>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
