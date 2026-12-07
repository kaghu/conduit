import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BaseEdge,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  getSmoothStepPath,
  useInternalNode,
  useNodesState,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { CircleCheck, CircleDashed, CircleX, ListPlus, Loader2 } from 'lucide-react'
import type { Phase, Plan, Ticket } from '../../../shared/types'
import { useAppStore } from '../../store'
import { layoutPlan, stretchRoute, type Point } from '@/lib/plan-layout'
import { TICKET_STATUS_LABELS, filterPlan, ticketStatuses, type FilteredPlan, type TicketStatus } from '@/lib/ticket-filter'
import { cn } from '@/lib/utils'
import { addTicketToStack } from '@/lib/planner'
import { TicketDialog } from './TicketDialog'

type PhaseNodeData = { phase: Phase; index: number }
type TicketNodeData = { ticket: Ticket; status: TicketStatus; stacked: number; onOpen: (t: Ticket) => void }

const STATUS_BADGE: Record<TicketStatus, { icon: React.ReactNode; className: string } | null> = {
  todo: null,
  queued: { icon: <CircleDashed className="size-3" />, className: 'text-text-muted' },
  running: { icon: <Loader2 className="size-3 animate-spin" />, className: 'text-text-primary' },
  done: { icon: <CircleCheck className="size-3" />, className: 'text-success' },
  failed: { icon: <CircleX className="size-3" />, className: 'text-danger' }
}

const PhaseNode = memo(function PhaseNode({ data }: NodeProps<Node<PhaseNodeData>>) {
  return (
    <div className="h-full w-full rounded-lg border border-chrome-border bg-surface-muted/80">
      <div className="px-3 pt-2.5">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
          Phase {data.index + 1}
        </div>
        <div className="truncate text-sm font-semibold text-text-primary">{data.phase.title}</div>
        {data.phase.summary && (
          <div className="truncate text-xs text-text-muted" title={data.phase.summary}>
            {data.phase.summary}
          </div>
        )}
      </div>
    </div>
  )
})

const TicketNode = memo(function TicketNode({ data }: NodeProps<Node<TicketNodeData>>) {
  const { ticket, status, stacked, onOpen } = data
  const badge = STATUS_BADGE[status]
  return (
    <div
      onDoubleClick={() => onOpen(ticket)}
      className={cn(
        'flex h-full w-full flex-col rounded-md border bg-surface p-2.5 shadow-sm',
        status === 'running' ? 'border-border-focus' : 'border-border-subtle',
        status === 'done' && 'opacity-70'
      )}
    >
      <Handle type="target" position={Position.Left} className="opacity-0" />
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onOpen(ticket)}
          className="nodrag min-w-0 flex-1 text-left text-sm font-medium leading-snug text-text-primary hover:underline"
        >
          <span className="line-clamp-2">{ticket.title}</span>
        </button>
        <button
          type="button"
          title="Add to execution stack"
          onClick={() => addTicketToStack(ticket.id)}
          className="nodrag flex shrink-0 items-center gap-1 rounded border border-border-subtle px-1.5 py-0.5 text-xs text-text-secondary hover:bg-surface-hover"
        >
          <ListPlus className="size-3.5" />
          {stacked > 0 ? stacked : null}
        </button>
      </div>
      {badge && (
        <span className={cn('mt-1 flex items-center gap-1 text-[11px]', badge.className)}>
          {badge.icon}
          {TICKET_STATUS_LABELS[status]}
        </span>
      )}
      <p className={cn('mt-1 text-xs leading-relaxed text-text-muted', badge ? 'line-clamp-2' : 'line-clamp-3')}>
        {ticket.description}
      </p>
      <Handle type="source" position={Position.Right} className="opacity-0" />
    </div>
  )
})

/** Planned absolute positions of a link's ends, to detect what the user dragged. */
type LinkEnd = { card: Point; phase: Point }
type LinkEdgeData = { points: Point[]; from: LinkEnd; to: LinkEnd }

const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })

/** How far a link end's phase moved, and its card within that phase. */
function useDragOffset(nodeId: string, planned: LinkEnd | undefined): { phase: Point; card: Point } | null {
  const card = useInternalNode(nodeId)
  const phase = useInternalNode(card?.parentId ?? '')
  if (!card || !phase || !planned) return null
  const phaseMoved = minus(phase.internals.positionAbsolute, planned.phase)
  return {
    phase: phaseMoved,
    card: minus(minus(card.internals.positionAbsolute, planned.card), phaseMoved)
  }
}

/** Right-angled link that follows its planned lanes unless the phases themselves were moved apart. */
const LinkEdge = memo(function LinkEdge(props: EdgeProps<Edge<LinkEdgeData>>) {
  const { id, source, target, data, markerEnd } = props
  const from = useDragOffset(source, data?.from)
  const to = useDragOffset(target, data?.to)
  let path: string
  if (data && from && to && from.phase.x === to.phase.x && from.phase.y === to.phase.y) {
    const { x, y } = from.phase
    const isStill = !from.card.x && !from.card.y && !to.card.x && !to.card.y
    const points = isStill ? data.points : stretchRoute(data.points, from.card, to.card)
    path = `M${points.map((p) => `${p.x + x},${p.y + y}`).join(' L')}`
  } else {
    path = getSmoothStepPath({ ...props, borderRadius: 0, offset: 24 })[0]
  }
  return <BaseEdge id={id} path={path} markerEnd={markerEnd} />
})

const nodeTypes = { phase: PhaseNode, ticket: TicketNode }
const edgeTypes = { link: LinkEdge }

function buildGraph(
  plan: Plan,
  visible: FilteredPlan['phases'],
  statuses: Map<string, TicketStatus>,
  onOpen: (t: Ticket) => void
): { nodes: Node[]; edges: Edge[] } {
  const stackCounts = new Map<string, number>()
  for (const item of plan.run.items) {
    if (item.ticketId) stackCounts.set(item.ticketId, (stackCounts.get(item.ticketId) ?? 0) + 1)
  }
  const layout = layoutPlan(visible.map((v) => v.phase))
  const nodes: Node[] = []
  const ends = new Map<string, LinkEnd>()
  visible.forEach(({ phase, index }) => {
    const box = layout.phases.get(phase.id)
    if (!box) return
    nodes.push({
      id: `phase:${phase.id}`,
      type: 'phase',
      position: { x: box.x, y: box.y },
      data: { phase, index },
      style: { width: box.width, height: box.height },
      selectable: false
    })
    for (const ticket of phase.tickets) {
      const card = layout.tickets.get(ticket.id)
      if (!card) continue
      ends.set(ticket.id, {
        card: { x: box.x + card.x, y: box.y + card.y },
        phase: { x: box.x, y: box.y }
      })
      nodes.push({
        id: ticket.id,
        type: 'ticket',
        parentId: `phase:${phase.id}`,
        extent: 'parent',
        position: { x: card.x, y: card.y },
        data: { ticket, status: statuses.get(ticket.id) ?? 'todo', stacked: stackCounts.get(ticket.id) ?? 0, onOpen },
        style: { width: card.width, height: card.height }
      })
    }
  })
  const edges = layout.links.map(({ id, source, target, points }) => ({
    id,
    source,
    target,
    type: 'link',
    data: { points, from: ends.get(source), to: ends.get(target) },
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18, color: 'var(--color-text-muted)' }
  }))
  return { nodes, edges }
}

export function PlanCanvas({ plan }: { plan: Plan }) {
  const [openTicket, setOpenTicket] = useState<Ticket | null>(null)
  const filter = useAppStore((s) => s.ticketFilter)
  const statuses = useMemo(() => ticketStatuses(plan), [plan.run.items])
  const filtered = useMemo(() => filterPlan(plan, statuses, filter), [plan.phases, statuses, filter])
  const computed = useMemo(
    () => buildGraph(plan, filtered.phases, statuses, setOpenTicket),
    [filtered, plan.run.items]
  )
  const [nodes, setNodes, onNodesChange] = useNodesState(computed.nodes)

  const laidOut = useRef(computed.nodes)

  // Keep positions the user dragged; everything else follows the new layout.
  useEffect(() => {
    const before = new Map(laidOut.current.map((n) => [n.id, n]))
    laidOut.current = computed.nodes
    setNodes((prev) => {
      const current = new Map(prev.map((n) => [n.id, n]))
      return computed.nodes.map((n) => {
        const now = current.get(n.id)
        const was = before.get(n.id)
        const dragged =
          now &&
          was &&
          now.parentId === n.parentId &&
          (now.position.x !== was.position.x || now.position.y !== was.position.y)
        return dragged ? { ...n, position: now.position } : n
      })
    })
  }, [computed, setNodes])

  if (plan.phases.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center">
        <div className="max-w-sm">
          <p className="text-sm font-medium text-text-secondary">No plan yet</p>
          <p className="mt-1 text-xs text-text-muted">
            Describe what you want to build below. When you're happy with the discussion, press
            “Generate plan” and the phases and tickets will appear here.
          </p>
        </div>
      </div>
    )
  }

  return (
    <>
      <ReactFlow
        key={plan.id}
        nodes={nodes}
        edges={computed.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        className="plan-canvas"
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.2}
        nodesConnectable={false}
        elevateNodesOnSelect={false} // would lift the links of a selected card above other cards
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} />
        <Controls showInteractive={false} position="top-left" />
      </ReactFlow>
      {filtered.visible === 0 && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 flex justify-center">
          <p className="rounded-md bg-surface-muted px-3 py-2 text-xs text-text-muted">
            No tickets match the current filter.
          </p>
        </div>
      )}
      <TicketDialog ticket={openTicket} onClose={() => setOpenTicket(null)} />
    </>
  )
}
