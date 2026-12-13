/**
 * Builds the background's node graph: chains of nodes that run down the page
 * like trees, with a few links between neighbouring chains. Positions are CSS
 * pixels. The layout draws on Math.random, so every page load gets a different
 * graph.
 */
import type { PerformanceProfile } from './profile.ts'

export interface GraphNode {
  /** Index into the node list. */
  id: number
  x: number
  y: number
  /** Where the layout placed the node. */
  anchorX: number
  anchorY: number
  /** The anchor plus this frame's drift. A spring pulls the node here. */
  baseX: number
  baseY: number
  /** Pixels per frame. */
  vx: number
  vy: number
  radius: number
  /** Highlight from the pointer or a click, 0 to 1. It fades every frame. */
  halo: number
  /** Offsets the node's drift so that neighbours do not move in step. */
  phase: number
  /** 0 at the top of a chain, about 1 at the bottom. Deeper nodes are drawn larger and drift further. */
  depth: number
  driftRadius: number
  driftSpeed: number
  swirlSpeed: number
  jitter: number
}

export interface Graph {
  nodes: GraphNode[]
  /** Pairs of node ids. No pair repeats. */
  edges: [number, number][]
}

type Range = readonly [min: number, max: number]

/** How far and how fast a node wanders around its anchor. */
const DRIFT: Record<'phone' | 'narrow' | 'wide', { radius: Range; speed: Range; swirl: Range; jitter: Range }> = {
  phone: { radius: [28, 64], speed: [0.28, 0.54], swirl: [0.22, 0.46], jitter: [3.5, 9] },
  narrow: { radius: [1.6, 4.8], speed: [0.08, 0.18], swirl: [0.05, 0.14], jitter: [0.08, 0.32] },
  wide: { radius: [14, 40], speed: [0.1, 0.28], swirl: [0.06, 0.2], jitter: [4, 12] },
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const rand = (min: number, max: number) => Math.random() * (max - min) + min

interface GraphBuilder extends Graph {
  /** Adds a node at rest and returns its id. */
  addNode(x: number, y: number, depth: number): number
  /** Links two nodes unless they are already linked. */
  connect(a: number, b: number): void
}

function createBuilder(profile: PerformanceProfile): GraphBuilder {
  const nodes: GraphNode[] = []
  const edges: [number, number][] = []
  const linked = new Set<string>()
  const compact = profile.isCompact
  const drift = profile.isPhone ? DRIFT.phone : compact ? DRIFT.narrow : DRIFT.wide
  return {
    nodes,
    edges,
    addNode(x, y, depth) {
      const id = nodes.length
      nodes.push({
        id,
        x,
        y,
        baseX: x,
        baseY: y,
        anchorX: x,
        anchorY: y,
        vx: 0,
        vy: 0,
        radius: rand(compact ? 1.04 : 0.8, compact ? 1.62 : 1.6),
        halo: 0,
        phase: Math.random() * Math.PI * 2,
        depth: depth + Math.random() * 0.05,
        driftRadius: rand(drift.radius[0], drift.radius[1]) * (0.24 + depth * (compact ? 0.42 : 0.55)),
        driftSpeed: rand(drift.speed[0], drift.speed[1]),
        swirlSpeed: rand(drift.swirl[0], drift.swirl[1]),
        jitter: rand(drift.jitter[0], drift.jitter[1]),
      })
      return id
    },
    connect(a, b) {
      const key = a < b ? `${a}-${b}` : `${b}-${a}`
      if (linked.has(key)) return
      linked.add(key)
      edges.push([a, b])
    },
  }
}

/**
 * Narrow viewports: four or five clusters across the width. Each is a trunk
 * that runs down the page and grows one or two short side branches.
 * Neighbouring clusters are bridged at about the same height.
 */
function layoutClusters({ nodes, addNode, connect }: GraphBuilder, w: number, h: number, phone: boolean) {
  const clusterCount = phone ? 4 : Math.max(4, Math.min(5, Math.round(w / 150)))
  const trunkSegments = phone
    ? Math.round(clamp(h / 124, 9, 11))
    : Math.round(clamp(h / 116, 8, 10))
  const clusters: number[][] = []

  for (let c = 0; c < clusterCount; c++) {
    const cluster: number[] = []
    const lane = c / (clusterCount - 1)
    // Clusters in the outer thirds lean and branch toward their edge of the screen.
    const edgeBias = lane < 0.34 ? -1 : lane > 0.66 ? 1 : 0
    const baseX = clamp(
      w * (0.08 + lane * 0.84) + rand(-w * 0.035, w * 0.035),
      30,
      w - 30
    )
    const rootY = h * rand(0.03, phone ? 0.07 : 0.09)
    const lateralBias = edgeBias === 0
      ? rand(-0.18, 0.18)
      : rand(0.08, 0.24) * edgeBias
    let x = clamp(baseX, 34, w - 34)
    let y = rootY
    let previousId: number | undefined
    let branchBudget = Math.round(rand(1, phone ? 1.8 : 2.3))

    for (let i = 0; i < trunkSegments; i++) {
      const progress = i / (trunkSegments - 1)
      if (i > 0) {
        x = clamp(
          x + rand(phone ? -34 : -22, phone ? 34 : 22) + lateralBias * (18 + progress * 26) + Math.sin(progress * Math.PI * 2 + c) * (phone ? 14 : 8),
          30,
          w - 30
        )
        y = clamp(
          y + rand(
            h * (phone ? 0.082 : 0.075),
            h * (phone ? 0.12 : 0.115)
          ) + rand(phone ? -8 : 0, phone ? 8 : 0),
          36,
          h - 40
        )
      }

      const trunkId = addNode(x, y, 0.12 + progress * 0.82)
      cluster.push(trunkId)
      if (previousId !== undefined) connect(previousId, trunkId)
      if (i > 1 && Math.random() > 0.58) {
        connect(cluster[cluster.length - 2 - Math.floor(Math.random() * 2)], trunkId)
      }
      previousId = trunkId

      const canBranch = i > 1 && i < trunkSegments - 1 && branchBudget > 0
      if (!canBranch || Math.random() > (phone ? 0.58 : 0.46)) continue

      branchBudget -= 1
      const branchDirection = edgeBias === 0
        ? (Math.random() > 0.5 ? 1 : -1)
        : (Math.random() > 0.2 ? edgeBias : -edgeBias)
      const branchSegments = Math.round(rand(2, phone ? 2.8 : 3.2))
      let branchParent = trunkId
      let bx = x
      let by = y

      for (let j = 0; j < branchSegments; j++) {
        bx = clamp(
          bx + branchDirection * rand(14, 24) + lateralBias * 8 + rand(-10, 10),
          28,
          w - 28
        )
        by = clamp(
          by + rand(
            h * (phone ? 0.045 : 0.04),
            h * (phone ? 0.082 : 0.075)
          ),
          36,
          h - 36
        )
        const branchDepth = clamp(0.16 + (i + j + 1) / (trunkSegments + branchSegments), 0, 1)
        const branchId = addNode(bx, by, branchDepth)
        cluster.push(branchId)
        connect(branchParent, branchId)
        if (j > 0 && Math.random() > 0.62) connect(trunkId, branchId)
        branchParent = branchId
      }
    }

    // On a phone a trunk that stops short of the bottom grows a tail down to
    // 90% of the height. Tail nodes are clamped to h - 34, which is above that
    // line on a viewport shorter than 340px, so the tail stops at whichever
    // comes first. Without the second bound the loop would never end there.
    if (phone && previousId !== undefined && y < h * 0.86) {
      const tailEnd = Math.min(h * 0.9, h - 34)
      let tailParent = previousId
      let tailX = x
      let tailY = y

      while (tailY < tailEnd) {
        tailX = clamp(tailX + rand(-16, 16) + lateralBias * 14, 30, w - 30)
        tailY = clamp(tailY + rand(h * 0.08, h * 0.115), 36, h - 34)
        const tailDepth = clamp(0.72 + (tailY / h) * 0.3, 0, 1)
        const tailId = addNode(tailX, tailY, tailDepth)
        cluster.push(tailId)
        connect(tailParent, tailId)
        if (Math.random() > 0.58) {
          connect(cluster[cluster.length - 3], tailId)
        }
        tailParent = tailId
      }
    }

    clusters.push(cluster)
  }

  for (let i = 0; i < clusters.length - 1; i++) {
    const current = clusters[i]
    const next = clusters[i + 1]

    const bridges = Math.round(rand(1, phone ? 1.6 : 2.4))
    for (let b = 0; b < bridges; b++) {
      const from = current[Math.floor(rand(1, current.length - 2))]

      // Bridge to the node of the next cluster that is nearest in height,
      // with a smaller penalty for horizontal distance.
      let bestTo = next[0]
      let bestScore = Number.POSITIVE_INFINITY
      for (const candidate of next) {
        const score = Math.abs(nodes[from].y - nodes[candidate].y) + Math.abs(nodes[from].x - nodes[candidate].x) * 0.35
        if (score < bestScore) {
          bestScore = score
          bestTo = candidate
        }
      }

      connect(from, bestTo)
    }
  }
}

/**
 * Wide viewports: one swaying column of nodes about every 220px. Each column
 * links to the next one at a regular stride and now and then to the one after
 * that.
 */
function layoutColumns({ addNode, connect }: GraphBuilder, w: number, h: number) {
  const columnCount = Math.max(6, Math.round(w / 220))
  const perColumn = Math.round(clamp(h / 90, 14, 30))
  const columns: number[][] = []

  for (let t = 0; t < columnCount; t++) {
    const column: number[] = []
    const baseX = ((t + 0.5) / columnCount) * w + rand(-48, 48)
    const swing = rand(18, 32)
    const wobble = rand(0.8, 1.8)

    for (let i = 0; i < perColumn; i++) {
      const depth = i / (perColumn - 1)
      const sway = Math.sin(depth * Math.PI * wobble) * swing
      const x = clamp(baseX + sway + rand(-12, 12), 32, w - 32)
      const y = h * (0.04 + depth * 0.88) + rand(-18, 18)
      const id = addNode(x, y, depth)

      column.push(id)
      if (column.length > 1) connect(column[column.length - 2], id)
      // An occasional second link to a node a few steps back closes a loop in the column.
      if (column.length > 4 && Math.random() > 0.62) {
        const span = Math.min(4, column.length - 2)
        connect(column[column.length - 2 - Math.floor(Math.random() * span)], id)
      }
    }

    columns.push(column)
  }

  const stride = Math.floor(perColumn / 5)
  for (let t = 0; t < columns.length - 1; t++) {
    const current = columns[t]
    const next = columns[t + 1]
    for (let i = stride; i < perColumn; i += stride) {
      connect(
        current[i - Math.floor(Math.random() * 2)],
        next[Math.min(perColumn - 1, i + Math.floor(Math.random() * 3) - 1)]
      )
    }
  }

  const skipAttempts = Math.floor(perColumn / 6)
  for (let t = 0; t < columns.length - 2; t++) {
    const current = columns[t]
    const far = columns[t + 2]
    for (let i = 0; i < skipAttempts; i++) {
      if (Math.random() > 0.45) continue
      connect(current[Math.floor(Math.random() * perColumn)], far[Math.floor(Math.random() * perColumn)])
    }
  }
}

export function buildGraph(width: number, height: number, profile: PerformanceProfile): Graph {
  const builder = createBuilder(profile)
  if (profile.isCompact) layoutClusters(builder, width, height, profile.isPhone)
  else layoutColumns(builder, width, height)
  return { nodes: builder.nodes, edges: builder.edges }
}
