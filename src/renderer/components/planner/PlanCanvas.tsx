import { memo, useEffect, useMemo, useState } from 'react'
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ListPlus } from 'lucide-react'
import type { Phase, Plan, Ticket } from '../../../shared/types'
import { addTicketToStack } from '@/lib/planner'
import { TicketDialog } from './TicketDialog'

const PHASE_W = 300
const PHASE_GAP = 48
const HEADER_H = 64
const CARD_H = 124
const CARD_GAP = 12
const PAD = 12

type PhaseNodeData = { phase: Phase; index: number }
type TicketNodeData = { ticket: Ticket; stacked: number; onOpen: (t: Ticket) => void }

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
  const { ticket, stacked, onOpen } = data
  return (
    <div
      onDoubleClick={() => onOpen(ticket)}
      className="flex h-full w-full flex-col rounded-md border border-border-subtle bg-surface p-2.5 shadow-sm"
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
      <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-text-muted">{ticket.description}</p>
      <Handle type="source" position={Position.Right} className="opacity-0" />
    </div>
  )
})

const nodeTypes = { phase: PhaseNode, ticket: TicketNode }

function layout(plan: Plan, onOpen: (t: Ticket) => void): { nodes: Node[]; edges: Edge[] } {
  const stackCounts = new Map<string, number>()
  for (const item of plan.run.items) {
    if (item.ticketId) stackCounts.set(item.ticketId, (stackCounts.get(item.ticketId) ?? 0) + 1)
  }
  const nodes: Node[] = []
  const edges: Edge[] = []
  plan.phases.forEach((phase, index) => {
    const height = HEADER_H + phase.tickets.length * (CARD_H + CARD_GAP) + PAD
    nodes.push({
      id: `phase:${phase.id}`,
      type: 'phase',
      position: { x: index * (PHASE_W + PHASE_GAP), y: 0 },
      data: { phase, index },
      style: { width: PHASE_W, height },
      selectable: false
    })
    phase.tickets.forEach((ticket, i) => {
      nodes.push({
        id: ticket.id,
        type: 'ticket',
        parentId: `phase:${phase.id}`,
        extent: 'parent',
        position: { x: PAD, y: HEADER_H + i * (CARD_H + CARD_GAP) },
        data: { ticket, stacked: stackCounts.get(ticket.id) ?? 0, onOpen },
        style: { width: PHASE_W - PAD * 2, height: CARD_H }
      })
      for (const dep of ticket.dependsOn ?? []) {
        edges.push({ id: `${dep}->${ticket.id}`, source: dep, target: ticket.id, animated: false })
      }
    })
  })
  const ids = new Set(nodes.map((n) => n.id))
  return { nodes, edges: edges.filter((e) => ids.has(e.source)) }
}

export function PlanCanvas({ plan }: { plan: Plan }) {
  const [openTicket, setOpenTicket] = useState<Ticket | null>(null)
  const computed = useMemo(() => layout(plan, setOpenTicket), [plan.phases, plan.run.items])
  const [nodes, setNodes, onNodesChange] = useNodesState(computed.nodes)

  // Keep user-dragged positions for nodes that still exist; take new data from the plan.
  useEffect(() => {
    setNodes((prev) => {
      const pos = new Map(prev.map((n) => [n.id, n.position]))
      return computed.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position }))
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
        onNodesChange={onNodesChange}
        fitView
        fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
        minZoom={0.2}
        nodesConnectable={false}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={20} size={1} />
        <Controls showInteractive={false} position="top-left" />
      </ReactFlow>
      <TicketDialog ticket={openTicket} onClose={() => setOpenTicket(null)} />
    </>
  )
}
