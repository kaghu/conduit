import type { InstructionKind, Phase, Plan, Ticket } from '../shared/types'

export const INSTRUCTION_PROMPTS: Record<Exclude<InstructionKind, 'clear' | 'custom'>, string> = {
  review:
    'Review the changes made so far in this session (use git diff). Look for bugs, missed edge cases and anything that deviates from the ticket. Fix real problems you find, then summarise what you checked and changed.',
  security:
    'Do a security review of the uncommitted changes in this repository (git diff): injection, unsafe input handling, secrets, authz gaps, unsafe file or process access. Fix high-confidence issues and summarise findings.',
  test:
    "Run the project's relevant tests, type checks and linters for the changes made so far. Fix failures caused by these changes and summarise the results.",
  compact: '/compact'
}

export function ticketPrompt(plan: Plan, phase: Phase | undefined, ticket: Ticket, extra?: string): string {
  const lines = [
    `You are implementing one ticket from the plan "${plan.title}".`,
    phase ? `Phase: ${phase.title}${phase.summary ? ` — ${phase.summary}` : ''}` : '',
    '',
    `Ticket: ${ticket.title}`,
    ticket.description,
    ticket.acceptance?.length ? `\nAcceptance criteria:\n${ticket.acceptance.map((a) => `- ${a}`).join('\n')}` : '',
    ticket.files?.length ? `\nLikely files: ${ticket.files.join(', ')}` : '',
    extra?.trim() ? `\nAdditional instructions:\n${extra.trim()}` : '',
    '',
    'Implement the ticket completely, verify it, and finish with a short summary of what changed. Do not commit.'
  ]
  return lines.filter((l, i) => l !== '' || i > 0).join('\n')
}
