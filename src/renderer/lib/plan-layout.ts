import type { Phase } from '../../shared/types'

// Pure geometry for the plan canvas: phases are columns, tickets share one row
// grid across all columns. Dependency links are routed at right angles through
// space that is guaranteed free of cards:
//   - gutters between phases (vertical lanes),
//   - row gaps between cards (horizontal tracks, for links that skip a phase),
//   - the left padding of a phase (vertical lanes, for links within a phase).
// Links from the same ticket share a lane; links from different tickets never do.

export interface Point {
  x: number
  y: number
}

export interface PhaseBox extends Point {
  width: number
  height: number
}

/** Position is relative to the phase. */
export interface TicketBox extends Point {
  width: number
  height: number
}

export interface LinkRoute {
  id: string
  source: string
  target: string
  points: Point[]
}

export interface PlanLayout {
  phases: Map<string, PhaseBox>
  tickets: Map<string, TicketBox>
  links: LinkRoute[]
}

const CARD_W = 280
const CARD_H = 124
const HEADER_H = 68
const PHASE_PAD = 28
const MIN_ROW_GAP = 44
const MIN_GUTTER = 112
/** Clear space between a phase border and the nearest lane (fits the arrow run-in). */
const GUTTER_MARGIN = 36
/** Clear space between a card and the nearest horizontal track. */
const TRACK_MARGIN = 16
const LANE = 14
const PORT = 14

interface Cell {
  id: string
  col: number
  row: number
}

interface Link {
  id: string
  source: Cell
  target: Cell
  kind: 'down' | 'side' | 'straight' | 'cross'
  /** Row gap used to get past phases in between; gap N sits above row N. */
  gap: number | null
}

/** A vertical run to place in a gutter or phase padding; `from`/`to` are in row units. */
interface Run {
  from: number
  to: number
}

function classify(source: Cell, target: Cell): Pick<Link, 'kind' | 'gap'> {
  if (source.col === target.col) {
    return { kind: target.row === source.row + 1 ? 'down' : 'side', gap: null }
  }
  if (target.col === source.col + 1) {
    return { kind: target.row === source.row ? 'straight' : 'cross', gap: null }
  }
  return { kind: 'cross', gap: source.row < target.row ? target.row : target.row + 1 }
}

/** Order runs left to right so that they cross each other as little as possible. */
function assignLanes(runs: Map<string, Run>): Map<string, number> {
  const down = [...runs].filter(([, r]) => r.to >= r.from).sort((a, b) => b[1].from - a[1].from)
  const up = [...runs].filter(([, r]) => r.to < r.from).sort((a, b) => a[1].from - b[1].from)
  return new Map([...down, ...up].map(([key], i) => [key, i]))
}

function addRun(runs: Map<string, Run>, key: string, from: number, to: number): void {
  const prev = runs.get(key)
  // Shared lane: keep whichever branch travels furthest.
  if (!prev || Math.abs(to - from) > Math.abs(prev.to - prev.from)) runs.set(key, { from, to })
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  let value = map.get(key)
  if (value === undefined) {
    value = make()
    map.set(key, value)
  }
  return value
}

export function layoutPlan(phases: Phase[]): PlanLayout {
  const cells = new Map<string, Cell>()
  phases.forEach((phase, col) =>
    phase.tickets.forEach((t, row) => cells.set(t.id, { id: t.id, col, row }))
  )

  const links: Link[] = []
  for (const phase of phases) {
    for (const ticket of phase.tickets) {
      for (const dep of new Set(ticket.dependsOn)) {
        const source = cells.get(dep)
        const target = cells.get(ticket.id)
        if (!source || !target || source === target) continue
        links.push({ id: `${dep}->${ticket.id}`, source, target, ...classify(source, target) })
      }
    }
  }

  // 1. Reserve lanes and tracks.
  const gutterRuns = phases.map(() => new Map<string, Run>()) // gutter N is right of phase N
  const firstGutterRuns = new Map<string, Run>() // left of the first phase
  const runsAt = (gutter: number) => (gutter < 0 ? firstGutterRuns : gutterRuns[gutter])
  const padRuns = phases.map(() => new Map<string, Run>())
  const gapTracks = new Map<number, string[]>()
  // Everything touching a card's left edge: arrivals, plus one exit for 'side' links.
  const ports = new Map<string, { key: string; from: number }[]>()

  for (const { id, source, target, kind, gap } of links) {
    if (kind === 'down' || kind === 'straight') continue
    let arrivesFrom = source.row
    if (kind === 'side') {
      addRun(padRuns[source.col], source.id, source.row, target.row)
      const exits = getOrCreate(ports, source.id, () => [])
      if (!exits.some((p) => p.key === source.id)) exits.push({ key: source.id, from: target.row })
    } else if (gap === null) {
      addRun(runsAt(source.col), source.id, source.row, target.row)
    } else {
      arrivesFrom = gap - 0.5
      addRun(runsAt(source.col), source.id, source.row, arrivesFrom)
      addRun(runsAt(target.col - 1), source.id, arrivesFrom, target.row)
      const tracks = getOrCreate(gapTracks, gap, () => [])
      if (!tracks.includes(source.id)) tracks.push(source.id)
    }
    getOrCreate(ports, target.id, () => []).push({ key: id, from: arrivesFrom })
  }

  const gutterLanes = gutterRuns.map(assignLanes)
  const firstGutterLanes = assignLanes(firstGutterRuns)
  const padLanes = padRuns.map(assignLanes)

  // 2. Size columns and rows so every lane and track has room.
  const rowCount = Math.max(0, ...phases.map((p) => p.tickets.length))
  const gapTop: number[] = []
  const gapHeight: number[] = []
  const rowTop: number[] = []
  let y = HEADER_H
  for (let gap = 0; gap <= rowCount; gap++) {
    const tracks = gapTracks.get(gap)?.length ?? 0
    const needed = tracks ? TRACK_MARGIN * 2 + (tracks - 1) * LANE : 0
    // The header already separates itself from the first row.
    gapTop[gap] = y
    gapHeight[gap] = Math.max(gap === 0 ? TRACK_MARGIN : MIN_ROW_GAP, needed)
    rowTop[gap] = y + gapHeight[gap]
    y = rowTop[gap] + CARD_H
  }

  const phaseX: number[] = []
  const cardX: number[] = []
  const gutterX: number[] = []
  const gutterW: number[] = []
  const phaseBoxes = new Map<string, PhaseBox>()
  const ticketBoxes = new Map<string, TicketBox>()
  let x = 0
  phases.forEach((phase, col) => {
    const padLeft = PHASE_PAD + padLanes[col].size * LANE
    const width = padLeft + CARD_W + PHASE_PAD
    phaseX[col] = x
    cardX[col] = x + padLeft
    phaseBoxes.set(phase.id, { x, y: 0, width, height: rowTop[phase.tickets.length] })
    phase.tickets.forEach((t, row) =>
      ticketBoxes.set(t.id, { x: padLeft, y: rowTop[row], width: CARD_W, height: CARD_H })
    )
    gutterX[col] = x + width
    gutterW[col] = Math.max(MIN_GUTTER, GUTTER_MARGIN * 2 + (gutterLanes[col].size - 1) * LANE)
    x += width + gutterW[col]
  })

  // 3. Resolve coordinates.
  const laneX = (gutter: number, key: string): number => {
    if (gutter < 0) {
      return -GUTTER_MARGIN - (firstGutterLanes.size - 1 - (firstGutterLanes.get(key) ?? 0)) * LANE
    }
    const lanes = gutterLanes[gutter]
    const span = (lanes.size - 1) * LANE
    return gutterX[gutter] + (gutterW[gutter] - span) / 2 + (lanes.get(key) ?? 0) * LANE
  }
  const trackY = (gap: number, key: string): number => {
    const tracks = gapTracks.get(gap) ?? []
    const span = (tracks.length - 1) * LANE
    return gapTop[gap] + (gapHeight[gap] - span) / 2 + tracks.indexOf(key) * LANE
  }
  const midY = (cell: Cell) => rowTop[cell.row] + CARD_H / 2
  // The exact middle of a card's side is reserved for its right-hand exit and
  // for 'straight' arrivals, so the other ports sit above or below it.
  const portY = (cell: Cell, key: string): number => {
    const sorted = [...(ports.get(cell.id) ?? [])].sort((a, b) => a.from - b.from)
    const above = sorted.filter((p) => p.from < cell.row)
    const below = sorted.filter((p) => p.from >= cell.row)
    const step = (n: number) => Math.min(PORT, (CARD_H / 2 - 10) / n)
    const i = above.findIndex((p) => p.key === key)
    if (i >= 0) return midY(cell) - (above.length - i) * step(above.length)
    return midY(cell) + (below.findIndex((p) => p.key === key) + 1) * step(below.length)
  }

  const route = ({ id, source, target, kind, gap }: Link): Point[] => {
    const exit = { x: cardX[source.col] + CARD_W, y: midY(source) }
    if (kind === 'down') {
      const cx = cardX[source.col] + CARD_W / 2
      return [
        { x: cx, y: rowTop[source.row] + CARD_H },
        { x: cx, y: rowTop[target.row] }
      ]
    }
    if (kind === 'straight') return [exit, { x: cardX[target.col], y: midY(target) }]

    const end = { x: cardX[target.col], y: portY(target, id) }
    if (kind === 'side') {
      const lane = phaseX[source.col] + LANE + (padLanes[source.col].get(source.id) ?? 0) * LANE
      const startY = portY(source, source.id)
      return [{ x: cardX[source.col], y: startY }, { x: lane, y: startY }, { x: lane, y: end.y }, end]
    }
    const out = laneX(source.col, source.id)
    if (gap === null) return [exit, { x: out, y: exit.y }, { x: out, y: end.y }, end]
    const into = laneX(target.col - 1, source.id)
    const track = trackY(gap, source.id)
    return [
      exit,
      { x: out, y: exit.y },
      { x: out, y: track },
      { x: into, y: track },
      { x: into, y: end.y },
      end
    ]
  }

  return {
    phases: phaseBoxes,
    tickets: ticketBoxes,
    links: links.map((l) => ({ id: l.id, source: l.source.id, target: l.target.id, points: route(l) }))
  }
}

/**
 * Adapt a planned route after its cards were dragged by `from` / `to` (relative
 * to their planned place). Lanes stay put, so the link keeps its right angles.
 */
export function stretchRoute(points: Point[], from: Point, to: Point): Point[] {
  const first = points[0]
  const last = points[points.length - 1]
  const start = { x: first.x + from.x, y: first.y + from.y }
  const end = { x: last.x + to.x, y: last.y + to.y }
  if (points.length > 2) {
    const inner = points.slice(1, -1)
    inner[0] = { x: inner[0].x, y: start.y }
    inner[inner.length - 1] = { x: inner[inner.length - 1].x, y: end.y }
    return [start, ...inner, end]
  }
  if (first.y === last.y) {
    const x = (first.x + last.x) / 2
    return [start, { x, y: start.y }, { x, y: end.y }, end]
  }
  if (end.y > start.y + TRACK_MARGIN) {
    const y = (start.y + end.y) / 2
    return [start, { x: start.x, y }, { x: end.x, y }, end]
  }
  // The lower card was dragged level with or above the upper one: go round the left side.
  const startY = start.y - CARD_H / 2
  const endY = end.y + CARD_H / 2
  const startX = start.x - CARD_W / 2
  const endX = end.x - CARD_W / 2
  const x = Math.min(startX, endX) - PHASE_PAD / 2
  return [{ x: startX, y: startY }, { x, y: startY }, { x, y: endY }, { x: endX, y: endY }]
}
