import { useEffect, useState } from 'react'
import type { Ticket } from '../../../shared/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { addTicketToStack, updateTicket } from '@/lib/planner'

export function TicketDialog({ ticket, onClose }: { ticket: Ticket | null; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [acceptance, setAcceptance] = useState('')

  useEffect(() => {
    if (!ticket) return
    setTitle(ticket.title)
    setDescription(ticket.description)
    setAcceptance((ticket.acceptance ?? []).join('\n'))
  }, [ticket])

  const save = async () => {
    if (!ticket) return
    await updateTicket(ticket.id, {
      title: title.trim() || ticket.title,
      description,
      acceptance: acceptance
        .split('\n')
        .map((l) => l.replace(/^[-*]\s*/, '').trim())
        .filter(Boolean)
    })
    onClose()
  }

  return (
    <Dialog open={!!ticket} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Ticket</DialogTitle>
          <DialogDescription>
            {ticket?.files?.length ? `Likely files: ${ticket.files.join(', ')}` : 'Edit before running.'}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ticket-title">Title</Label>
            <Input id="ticket-title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ticket-description">Description</Label>
            <Textarea
              id="ticket-description"
              className="max-h-64"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ticket-acceptance">Acceptance criteria (one per line)</Label>
            <Textarea
              id="ticket-acceptance"
              className="max-h-40"
              value={acceptance}
              onChange={(e) => setAcceptance(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              if (ticket) void addTicketToStack(ticket.id)
            }}
          >
            Add to stack
          </Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
