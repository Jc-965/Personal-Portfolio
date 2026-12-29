/** What the go-to prompt lists, and how a query narrows it. No DOM here. */

export interface Place {
  id: string
  group: 'sections' | 'work' | 'projects' | 'contact'
  label: string
  /** A second, dimmer column that the query also searches. */
  detail: string
  target:
    | { kind: 'section'; href: string }
    | { kind: 'journey'; id: string }
    | { kind: 'link'; href: string }
    | { kind: 'copy'; text: string }
}

interface Content {
  profile: { email: string; github: string; linkedin: string }
  experiences: readonly { id: string; company: string; role: string; track: string; stack: readonly string[] }[]
  projects: readonly { id: string; name: string; tag: string; tech: readonly string[] }[]
}

/** Every place on the site in page order. Technologies are searchable through `keywords` and are not shown. */
export function placesFrom({ profile, experiences, projects }: Content): (Place & { keywords: string })[] {
  const section = (href: string, label: string, detail = '') => ({ id: href, group: 'sections' as const, label, detail, keywords: '', target: { kind: 'section' as const, href } })
  return [
    ...experiences.map(({ id, company, role, track, stack }) => ({
      id, group: 'work' as const, label: company, detail: role, keywords: [track, ...stack].join(' '), target: { kind: 'journey' as const, id },
    })),
    ...projects.map(({ id, name, tag, tech }) => ({
      id, group: 'projects' as const, label: name, detail: tag.split(' · ')[0], keywords: tech.join(' '), target: { kind: 'journey' as const, id },
    })),
    section('#top', 'Home'),
    section('#journey', 'Journey', 'Experience'),
    section('#projects', 'Projects'),
    section('#life', 'Beyond', 'Outside the code'),
    section('#skills', 'Skills', 'Toolkit terminal'),
    section('#constellation', 'Constellation', 'Visitor stars'),
    section('#contact', 'Contact'),
    { id: 'email', group: 'contact', label: 'Copy email address', detail: profile.email, keywords: '', target: { kind: 'copy', text: profile.email } },
    { id: 'github', group: 'contact', label: 'GitHub', detail: 'github.com', keywords: '', target: { kind: 'link', href: profile.github } },
    { id: 'linkedin', group: 'contact', label: 'LinkedIn', detail: 'linkedin.com', keywords: '', target: { kind: 'link', href: profile.linkedin } },
  ]
}

/** How well one query word matches a place: lower is better, and -1 is no match. */
function rank(word: string, label: string, rest: string): number {
  if (label.startsWith(word)) return 0
  if (label.split(/\s+/).some((part) => part.startsWith(word))) return 1
  if (label.includes(word)) return 2
  return rest.split(/\s+/).some((part) => part.startsWith(word)) ? 3 : -1
}

/** The places that match every word of `query`, best first. Equal matches and an empty query keep page order. */
export function search<P extends Place & { keywords: string }>(places: readonly P[], query: string): P[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return places
    .map((place, order) => {
      const rest = `${place.detail} ${place.keywords} ${place.group}`.toLowerCase()
      const ranks = words.map((word) => rank(word, place.label.toLowerCase(), rest))
      return { place, order, miss: ranks.includes(-1), score: ranks.reduce((sum, value) => sum + value, 0) }
    })
    .filter(({ miss }) => !miss)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map(({ place }) => place)
}
