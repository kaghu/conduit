import os from 'node:os'
import { spawn, type ChildProcess } from 'node:child_process'
import type { StreamEvent } from '../shared/types'
import { buildClaudeEnv, resolveClaudePath, resolveWorkdir } from './terminal-manager'

export type PermissionMode = 'default' | 'plan' | 'acceptEdits' | 'bypassPermissions'

export interface HeadlessOptions {
  accountId: string
  cwd: string
  /** Sent on stdin so long prompts and odd characters never touch shell quoting. */
  prompt: string
  resume?: string
  model?: string
  permissionMode?: PermissionMode
  appendSystemPrompt?: string
  onEvent: (event: StreamEvent, raw: unknown) => void
}

export interface HeadlessResult {
  sessionId?: string
  isError: boolean
  text: string
  costUsd?: number
}

export interface HeadlessHandle {
  done: Promise<HeadlessResult>
  cancel: () => void
}

const SESSION_ID = /^[A-Za-z0-9-]+$/

function truncate(s: string, n = 160): string {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n)}…` : one
}

function summarizeToolInput(input: unknown): string {
  if (!input || typeof input !== 'object') return ''
  const o = input as Record<string, unknown>
  const key = ['command', 'file_path', 'path', 'pattern', 'url', 'description', 'prompt'].find(
    (k) => typeof o[k] === 'string'
  )
  return key ? truncate(String(o[key])) : truncate(JSON.stringify(o))
}

function resultContentToText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text) : ''))
      .join(' ')
  }
  return ''
}

/** Map one parsed stream-json line to zero or more UI events. */
export function toStreamEvents(line: Record<string, unknown>): StreamEvent[] {
  const type = line.type
  const message = line.message as { content?: unknown } | undefined
  const content = Array.isArray(message?.content) ? (message.content as Record<string, unknown>[]) : []

  if (type === 'system' && line.subtype === 'init') {
    return [{ type: 'system', text: `Session started (${String(line.model ?? 'default model')})` }]
  }
  if (type === 'system' && line.subtype === 'compact_boundary') {
    return [{ type: 'system', text: 'Context compacted' }]
  }
  if (type === 'assistant') {
    const out: StreamEvent[] = []
    for (const block of content) {
      if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        out.push({ type: 'text', text: block.text })
      } else if (block.type === 'tool_use') {
        out.push({ type: 'tool', name: String(block.name), summary: summarizeToolInput(block.input) })
      }
    }
    return out
  }
  if (type === 'user') {
    return content
      .filter((b) => b.type === 'tool_result')
      .map((b) => ({
        type: 'tool-result' as const,
        summary: truncate(resultContentToText(b.content)),
        isError: b.is_error === true
      }))
  }
  if (type === 'result') {
    return [
      {
        type: 'result',
        isError: line.is_error === true || line.subtype !== 'success',
        text: typeof line.result === 'string' ? line.result : String(line.subtype ?? ''),
        costUsd: typeof line.total_cost_usd === 'number' ? line.total_cost_usd : undefined,
        sessionId: typeof line.session_id === 'string' ? line.session_id : undefined
      }
    ]
  }
  return []
}

function buildArgs(opts: HeadlessOptions): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose']
  if (opts.resume && SESSION_ID.test(opts.resume)) args.push('--resume', opts.resume)
  if (opts.model) args.push('--model', opts.model)
  if (opts.permissionMode) args.push('--permission-mode', opts.permissionMode)
  if (opts.appendSystemPrompt) args.push('--append-system-prompt', opts.appendSystemPrompt)
  return args
}

function spawnClaude(args: string[], cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
  const claudePath = resolveClaudePath()
  if (os.platform() === 'win32' && /\.(cmd|bat)$/i.test(claudePath)) {
    // .cmd shims need cmd.exe; args here are flags + validated ids, the prompt goes via stdin.
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', claudePath, ...args], {
      cwd,
      env,
      windowsHide: true
    })
  }
  return spawn(claudePath, args, { cwd, env, windowsHide: true })
}

/** Run `claude -p` headless with stream-json output, reporting simplified events. */
export function runHeadless(opts: HeadlessOptions): HeadlessHandle {
  const cwd = resolveWorkdir(opts.accountId, opts.cwd)
  const child = spawnClaude(buildArgs(opts), cwd, buildClaudeEnv(opts.accountId))

  let sessionId: string | undefined
  let final: HeadlessResult | undefined
  let cancelled = false
  let stderr = ''
  let pending = ''

  const handleLine = (raw: string): void => {
    if (!raw.trim()) return
    let line: Record<string, unknown>
    try {
      line = JSON.parse(raw)
    } catch {
      opts.onEvent({ type: 'stderr', text: raw }, raw)
      return
    }
    if (typeof line.session_id === 'string') sessionId = line.session_id
    for (const event of toStreamEvents(line)) {
      if (event.type === 'result') {
        final = { sessionId: event.sessionId ?? sessionId, isError: event.isError, text: event.text, costUsd: event.costUsd }
      }
      opts.onEvent(event, line)
    }
  }

  child.stdout?.setEncoding('utf-8')
  child.stdout?.on('data', (chunk: string) => {
    pending += chunk
    const lines = pending.split('\n')
    pending = lines.pop() ?? ''
    lines.forEach(handleLine)
  })
  child.stderr?.setEncoding('utf-8')
  child.stderr?.on('data', (chunk: string) => {
    stderr += chunk
    opts.onEvent({ type: 'stderr', text: chunk }, chunk)
  })

  child.stdin?.on('error', () => {
    // process may exit before reading stdin; the exit handler reports it
  })
  child.stdin?.end(opts.prompt)

  const done = new Promise<HeadlessResult>((resolve) => {
    child.on('error', (err) => {
      resolve({ sessionId, isError: true, text: `Failed to start claude: ${err.message}` })
    })
    child.on('close', (code) => {
      if (pending) handleLine(pending)
      if (cancelled) return resolve({ sessionId, isError: true, text: 'Cancelled' })
      if (final) return resolve(final)
      resolve({
        sessionId,
        isError: true,
        text: truncate(stderr, 600) || `claude exited with code ${code}`
      })
    })
  })

  return {
    done,
    cancel: () => {
      cancelled = true
      child.kill('SIGTERM')
    }
  }
}
