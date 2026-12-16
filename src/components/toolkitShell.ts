/**
 * The shell behind the Toolkit terminal: a command line in, the lines it prints out. It has no state, and its
 * only file system is the skills tree.
 */

export interface SkillGroup {
  id: string
  items: string[]
}

export type Line =
  | { kind: 'hidden' }
  | { kind: 'text'; text: string; tone?: 'muted' | 'error' }
  | { kind: 'tree'; groups: SkillGroup[] }
  | { kind: 'items'; dir: string; items: string[] }

const HELP = [
  'help            this list',
  'tree            print the whole skills tree',
  'ls [dir]        list directories, or the tools in one',
  'ls -a           include hidden directories',
  'grep <term>     find tools matching a term',
  'cd <dir>        change directory, cd .. to return',
  'echo <text>     print text',
  'whoami          print the current user',
  'pwd             print the working directory',
  'clear           clear the screen',
]

/** Runs one command line against the skills tree. Returns the lines it prints, or a shell action. */
export function runCommand(input: string, groups: SkillGroup[], profile: { name: string; role: string }, cwd = ''): Line[] | 'clear' | 'sketchbook' | { cwd: string } {
  const parts = input.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return []
  const [command, ...args] = parts
  const cmd = command.toLowerCase()
  const path = (name: string) => name.replace(/^(?:~\/skills\/|\.\/)/, '').replace(/\/$/, '').toLowerCase()
  const dirOf = (name: string | undefined) => groups.find(g => g.id === path(name ?? ''))

  const hidden = path(args[0] ?? '') === '.sketchbook'
  if (cmd === 'sketchbook' || ((cmd === 'cd' || cmd === 'open') && hidden)) return 'sketchbook'

  switch (cmd) {
    case 'help':
    case '?':
      return HELP.map(text => ({ kind: 'text', text }))
    case 'tree':
      return [{ kind: 'text', text: 'skills' }, { kind: 'tree', groups }]
    case 'cd':
    case 'open': {
      const name = args[0] ?? ''
      if (['', '..', '../', '~', '~/skills', '~/skills/'].includes(name)) return { cwd: '' }
      if (name === '.') return { cwd }
      const dir = dirOf(name)
      return dir ? { cwd: dir.id } : [{ kind: 'text', text: cmd + ': no such directory: ' + name, tone: 'error' }]
    }
    case 'ls':
    case 'dir': {
      const all = ['-a', '-la', '-al', '--all'].includes(args[0])
      const name = args[all ? 1 : 0] ?? '.'
      const dest = name === '.' ? cwd : ['..', '../', '~/skills/', '~/skills'].includes(name) ? '' : name
      if (path(dest) === '.sketchbook') return [{ kind: 'hidden' }]
      if (all && !dest) return [{ kind: 'text', text: groups.map(g => g.id + '/').join('  ') }, { kind: 'hidden' }]
      if (!dest) return [{ kind: 'text', text: groups.map(g => `${g.id}/`).join('  ') }]
      const dir = dirOf(dest)
      return dir ? [{ kind: 'items', dir: dir.id, items: dir.items }] : [{ kind: 'text', text: `ls: no such directory: ${args[0]}`, tone: 'error' }]
    }
    case 'grep':
    case 'find': {
      const term = args.join(' ').toLowerCase()
      if (!term) return [{ kind: 'text', text: 'usage: grep <term>, for example grep py', tone: 'muted' }]
      const hits = groups.flatMap(g => g.items.filter(item => item.toLowerCase().includes(term)).map(item => `${g.id}/${item}`))
      return hits.length ? hits.map(text => ({ kind: 'text' as const, text })) : [{ kind: 'text', text: `grep: nothing matches "${term}"`, tone: 'muted' }]
    }
    case 'whoami':
      return [{ kind: 'text', text: `${profile.name.toLowerCase().replace(/\s+/g, '')}  ·  ${profile.role}` }]
    case 'pwd':
      return [{ kind: 'text', text: '~/skills' + (cwd ? '/' + cwd : '') }]
    case 'echo':
      return [{ kind: 'text', text: args.join(' ') }]
    case 'clear':
    case 'cls':
      return 'clear'
    case 'exit':
    case 'logout':
      return [{ kind: 'text', text: 'Type help to see available commands.', tone: 'muted' }]
    default:
      return [{ kind: 'text', text: `zsh: command not found: ${command}`, tone: 'error' }]
  }
}

const COMMANDS = ['help', 'tree', 'ls', 'dir', 'cd', 'open', 'grep', 'find', 'whoami', 'pwd', 'echo', 'clear', 'cls', 'exit', 'logout']

/** Complete the word at the caret, preserving arguments on either side. Show ambiguous matches. */
export function complete(input: string, caret: number, groups: SkillGroup[]) {
  const before = input.slice(0, caret)
  const token = before.match(/\S*$/)![0]
  const left = before.slice(0, before.length - token.length)
  const cmd = left.trim().split(/\s+/)[0]?.toLowerCase()
  const prefix = token.match(/^(?:~\/skills\/|\.\/)/)?.[0] ?? ''
  const word = token.slice(prefix.length).toLowerCase()
  let options: string[] = []
  if (!cmd) options = word.startsWith('sk') ? ['sketchbook'] : COMMANDS
  else if (['ls', 'dir', 'cd', 'open'].includes(cmd)) {
    options = word.startsWith('-') ? ['-a', '-la', '-al', '--all']
      : word.startsWith('.') ? ['.sketchbook/', '../'] : groups.map(group => group.id + '/')
  } else if (cmd === 'grep' || cmd === 'find') options = groups.flatMap(g => g.items)
  const hits = options.filter(o => o.toLowerCase().startsWith(word))
  if (!hits.length) return { value: input, caret, matches: [] }
  let shared = hits[0]
  while (!hits.every(option => option.startsWith(shared))) shared = shared.slice(0, -1)
  const right = input.slice(caret).replace(/^\S*/, '')
  const space = hits.length === 1 && !right && !shared.endsWith('/') ? ' ' : ''
  const next = left + prefix + shared + space
  return { value: next + right, caret: next.length, matches: hits.length === 1 ? [] : hits }
}
