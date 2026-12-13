/**
 * dsh-memory-plugin — Host half.
 *
 * Owns the user's durable memories: a small JSON list stored in the DSH home
 * directory. Enabled memories are injected into the system prompt of every
 * session through a dynamic prompt section, so a preference saved once applies
 * to every later conversation without the user repeating it. The same store is
 * exposed to the agent through the `memory` tool and to the Settings page
 * through one owner-only Exact Fetch route on the shared `/api` channel.
 *
 * @module dsh-memory-plugin
 */

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { defineTool } from '@deepseek-ai/dsh-tools'

/** Stable diagnostic name. */
export const name = 'dsh-memory-plugin'

/** Services required before this plugin may activate. */
export const inject = ['tools', 'systemPrompt']

/** File under the DSH home directory that owns every memory. */
const MEMORY_FILE_NAME = 'memory.json'

/** Ownership bits for the memory file; memories can hold personal preferences. */
const MEMORY_FILE_MODE = 0o600

/** Longest accepted title, in characters. */
const MAX_TITLE_LENGTH = 200

/** Longest accepted memory body, in characters. */
const MAX_CONTENT_LENGTH = 8000

/** Upper bound on the text one prompt section adds across all memories. */
const MAX_PROMPT_CHARS = 12000

/** Rejected memory operation; `status` is the HTTP status the Settings page sees. */
class MemoryError extends Error {
  /**
   * @param message - human-readable reason.
   * @param status - HTTP status for the Settings page; the tool only keeps the message.
   */
  constructor(message, status = 400) {
    super(message)
    this.name = 'MemoryError'
    this.status = status
  }
}

/**
 * Mint a stable identity for one memory.
 * @returns a collision-resistant id.
 */
function newId() {
  return `mem_${randomUUID()}`
}

/**
 * Trim and validate the one mandatory field of a memory.
 * @param value - candidate body from the tool or the Settings page.
 * @returns the normalized body.
 * @throws {MemoryError} when the body is missing, blank, or too long.
 */
function normalizeContent(value) {
  if (typeof value !== 'string') throw new MemoryError('content is required')
  const content = value.trim()
  if (content.length === 0) throw new MemoryError('content is required')
  if (content.length > MAX_CONTENT_LENGTH) {
    throw new MemoryError(`content must be at most ${String(MAX_CONTENT_LENGTH)} characters`)
  }
  return content
}

/**
 * Normalize one stored record, dropping records that cannot represent a memory.
 * @param value - candidate record read from disk.
 * @param usedIds - ids already claimed by earlier records in this load.
 * @returns the normalized entry, or undefined for an unusable record.
 */
function sanitizeStoredEntry(value, usedIds) {
  if (typeof value !== 'object' || value === null) return undefined
  const content = typeof value.content === 'string' ? value.content.trim() : ''
  if (content.length === 0) return undefined
  const storedId = typeof value.id === 'string' && value.id.length > 0 ? value.id : newId()
  const id = usedIds.has(storedId) ? newId() : storedId
  usedIds.add(id)
  return {
    id,
    title: typeof value.title === 'string' ? value.title.trim().slice(0, MAX_TITLE_LENGTH) : '',
    content,
    enabled: value.enabled !== false,
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date().toISOString(),
  }
}

/**
 * Read the stored memories, preserving the caller's file when it cannot be parsed
 * or holds invalid records. Content longer than the current write limit is kept
 * intact and reported, so a later save never silently persists a truncated copy.
 * @param file - absolute path of the memory store.
 * @returns the usable entries, a localized-code warning, and whether the file
 *   itself could not be read (an unreadable store stays read-only until it recovers).
 */
async function readEntries(file) {
  let text
  try {
    // Windows text editors may prepend a UTF-8 BOM; JSON.parse rejects it.
    text = (await readFile(file, 'utf8')).replace(/^\uFEFF/, '')
  } catch (error) {
    if (error?.code === 'ENOENT') return { entries: [], warning: null, failed: false }
    return {
      entries: [],
      warning: { code: 'unreadable', message: error instanceof Error ? error.message : String(error) },
      failed: true,
    }
  }
  try {
    const parsed = JSON.parse(text)
    const raw = Array.isArray(parsed) ? parsed : parsed?.entries
    if (!Array.isArray(raw)) throw new Error('memory file has no entries array')
    const usedIds = new Set()
    const entries = raw.map(value => sanitizeStoredEntry(value, usedIds)).filter(entry => entry !== undefined)
    const dropped = raw.length - entries.length
    if (dropped > 0) {
      const backup = `${file}.invalid-${Date.now()}`
      try {
        await writeFileAtomic(backup, text, { mode: MEMORY_FILE_MODE })
        return { entries, warning: { code: 'dropped', count: dropped, path: backup }, failed: false }
      } catch {
        return { entries, warning: { code: 'dropped', count: dropped }, failed: false }
      }
    }
    const oversize = entries.filter(entry => entry.content.length > MAX_CONTENT_LENGTH).length
    return {
      entries,
      warning: oversize === 0 ? null : { code: 'oversize', count: oversize },
      failed: false,
    }
  } catch {
    const backup = `${file}.corrupt-${Date.now()}`
    try {
      await writeFileAtomic(backup, text, { mode: MEMORY_FILE_MODE })
      return { entries: [], warning: { code: 'corrupt', path: backup }, failed: false }
    } catch {
      return { entries: [], warning: { code: 'corrupt-unbacked' }, failed: false }
    }
  }
}

/**
 * Register durable user memory: prompt injection, the agent tool, and the
 * Settings page's owner-only read/write route.
 * @param ctx - Host plugin context.
 * @returns when the store is loaded and every contribution is registered.
 */
export async function apply(ctx) {
  const file = join(resolveDshHome(), MEMORY_FILE_NAME)
  const loaded = await readEntries(file)
  const state = { entries: loaded.entries, warning: loaded.warning, readFailed: loaded.failed }

  /** Mutations run one at a time so an in-memory snapshot cannot race a write. */
  let mutationTail = Promise.resolve()

  /**
   * Retry a store that could not be read at startup; a successful retry adopts
   * the current file so a fixed permission or file lock needs no Host restart.
   */
  async function reloadStoreIfUnreadable() {
    if (!state.readFailed) return
    const next = await readEntries(file)
    if (next.failed) return
    state.entries = next.entries
    state.warning = next.warning
    state.readFailed = false
  }

  /**
   * Refuse writes while the store was never successfully read, so an inaccessible
   * file is never overwritten with an empty in-memory list.
   * @throws {MemoryError} when the file still cannot be read.
   */
  async function ensureWritable() {
    await reloadStoreIfUnreadable()
    if (state.readFailed) {
      const reason = state.warning?.code === 'unreadable' ? `: ${state.warning.message}` : ''
      throw new MemoryError(`the memory file cannot be read${reason}`, 409)
    }
  }

  /**
   * Run one mutation after every previously accepted mutation settled.
   * @param operation - state change and its awaited atomic write.
   * @returns the operation's result.
   */
  function runMutation(operation) {
    const run = mutationTail.then(async () => {
      await ensureWritable()
      return operation()
    })
    mutationTail = run.catch(() => {})
    return run
  }

  /**
   * Keep the load-time warning truthful after a successful write: a rewritten
   * file is no longer corrupt, and the oversize count follows the current entries.
   */
  function reconcileWarning() {
    if (state.warning === null) return
    if (state.warning.code === 'oversize') {
      const count = state.entries.filter(entry => entry.content.length > MAX_CONTENT_LENGTH).length
      state.warning = count === 0 ? null : { code: 'oversize', count }
      return
    }
    state.warning = null
  }

  /**
   * Atomically persist the current entries.
   * @returns when the complete file replaced the previous one.
   */
  async function persist() {
    const body = `${JSON.stringify({ version: 1, entries: state.entries }, null, 2)}\n`
    await writeFileAtomic(file, body, { mode: MEMORY_FILE_MODE })
    reconcileWarning()
  }

  /**
   * Create a memory, or update one selected by id.
   * @param input - `id` to update, plus `title` and `content`.
   * @returns the saved entry.
   */
  function saveEntry(input) {
    return runMutation(async () => {
      const content = normalizeContent(input.content)
      const requestedId = typeof input.id === 'string' && input.id.length > 0 ? input.id : undefined
      const existing = requestedId === undefined
        ? undefined
        : state.entries.find(entry => entry.id === requestedId)
      if (requestedId !== undefined && existing === undefined) {
        throw new MemoryError(`no memory with id ${JSON.stringify(requestedId)}`, 404)
      }
      const existingTitle = existing?.title ?? ''
      const title = typeof input.title === 'string'
        ? input.title.trim().slice(0, MAX_TITLE_LENGTH)
        : existingTitle
      const entry = {
        id: existing?.id ?? requestedId ?? newId(),
        title,
        content,
        enabled: existing?.enabled ?? true,
        updatedAt: new Date().toISOString(),
      }
      const previous = state.entries
      state.entries = existing === undefined
        ? [entry, ...previous]
        : previous.map(candidate => candidate.id === entry.id ? entry : candidate)
      try {
        await persist()
      } catch (error) {
        state.entries = previous
        throw error
      }
      return entry
    })
  }

  /**
   * Remove one memory.
   * @param id - memory identity.
   * @returns the removed entry.
   */
  function deleteEntry(id) {
    return runMutation(async () => {
      const index = state.entries.findIndex(entry => entry.id === id)
      if (index === -1) throw new MemoryError(`no memory with id ${JSON.stringify(id)}`, 404)
      const previous = state.entries
      const [removed] = previous.slice(index, index + 1)
      state.entries = previous.filter(entry => entry.id !== id)
      try {
        await persist()
      } catch (error) {
        state.entries = previous
        throw error
      }
      return removed
    })
  }

  /**
   * Pause or re-enable one memory without deleting it.
   * @param id - memory identity.
   * @param enabled - target state.
   * @returns the updated entry.
   */
  function setEntryEnabled(id, enabled) {
    return runMutation(async () => {
      const previous = state.entries
      const existing = previous.find(entry => entry.id === id)
      if (existing === undefined) throw new MemoryError(`no memory with id ${JSON.stringify(id)}`, 404)
      const entry = { ...existing, enabled, updatedAt: new Date().toISOString() }
      state.entries = previous.map(candidate => candidate.id === id ? entry : candidate)
      try {
        await persist()
      } catch (error) {
        state.entries = previous
        throw error
      }
      return entry
    })
  }

  /**
   * Summarize the store for the agent tool with bounded output: ids, state, and
   * a short preview only, so a long memory cannot flood the model context.
   * Full text stays available on the Settings page.
   * @returns a one-shot tool result.
   */
  function listResult() {
    if (state.readFailed) {
      const reason = state.warning?.code === 'unreadable' ? `: ${state.warning.message}` : ''
      return { ok: true, message: `The memory file cannot be read${reason}. Fix access from Settings → Memory, then retry.` }
    }
    if (state.entries.length === 0) return { ok: true, message: 'No memories are saved.' }
    const PREVIEW_CHARS = 160
    const TOTAL_CHARS = 4000
    const lines = []
    let used = 0
    let omitted = 0
    for (const entry of state.entries) {
      const preview = entry.content.length > PREVIEW_CHARS
        ? `${entry.content.slice(0, PREVIEW_CHARS).trimEnd()}…`
        : entry.content
      const line = `- ${entry.id} [${entry.enabled ? 'enabled' : 'disabled'}]${entry.title ? ` ${entry.title}:` : ''} ${preview}`
      if (used + line.length > TOTAL_CHARS) {
        omitted += 1
        continue
      }
      lines.push(line)
      used += line.length + 1
    }
    const note = omitted === 0
      ? ''
      : `\n(${String(omitted)} more not shown; open Settings → Memory for their full text.)`
    return { ok: true, message: `Saved memories (${String(state.entries.length)}):\n${lines.join('\n')}${note}` }
  }

  /**
   * Render the enabled memories as prompt text, bounded by MAX_PROMPT_CHARS.
   * A long memory is shortened rather than dropped so it still applies.
   * @returns the section text, or '' when nothing is enabled.
   */
  function renderPromptSection() {
    const entries = state.entries.filter(entry => entry.enabled)
    if (entries.length === 0) return ''
    const lines = [
      '## User memory',
      'Durable preferences and facts the user asked you to remember. Apply them as standing instructions in every '
        + 'conversation without being reminded. The user\'s latest instruction takes precedence when it conflicts '
        + 'with a memory.',
      '',
    ]
    let remaining = MAX_PROMPT_CHARS
    let shortened = 0
    let omitted = 0
    for (const entry of entries) {
      const line = entry.title ? `- ${entry.title}: ${entry.content}` : `- ${entry.content}`
      if (line.length <= remaining) {
        lines.push(line)
        remaining -= line.length + 1
      } else if (remaining > 120) {
        lines.push(`${line.slice(0, remaining - 60).trimEnd()}… (shortened to fit the prompt budget)`)
        shortened += 1
        remaining = 0
      } else {
        omitted += 1
      }
    }
    if (shortened > 0 || omitted > 0) {
      lines.push(`- (${String(shortened)} shortened, ${String(omitted)} omitted to keep the prompt within its budget)`)
    }
    return lines.join('\n')
  }

  /** Snapshot the whole store for the Settings page. */
  function snapshot() {
    return {
      entries: state.entries.map(entry => ({ ...entry })),
      file,
      warning: state.warning,
    }
  }

  /**
   * Answer one JSON value to the Settings page.
   * @param status - HTTP status.
   * @param value - JSON-serializable body.
   * @returns the Fetch response.
   */
  function jsonResponse(status, value) {
    return new Response(JSON.stringify(value), {
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    })
  }

  /**
   * Serve the Settings page's read and mutation requests.
   * @param request - authenticated same-origin GET or POST.
   * @returns the JSON response.
   */
  async function handleHttp(request) {
    try {
      if (request.method === 'GET') {
        // A read waits for any accepted mutation, including its rollback on failure,
        // and retries a store that could not be read at startup.
        await mutationTail.catch(() => {})
        await reloadStoreIfUnreadable()
        return jsonResponse(200, snapshot())
      }
      const body = await request.json().catch(() => undefined)
      if (typeof body !== 'object' || body === null) throw new MemoryError('request body must be a JSON object')
      const id = typeof body.id === 'string' ? body.id : ''
      if (body.action === 'save') {
        await saveEntry(body)
      } else if (body.action === 'delete') {
        await deleteEntry(id)
      } else if (body.action === 'setEnabled') {
        if (typeof body.enabled !== 'boolean') throw new MemoryError('setEnabled requires enabled to be a boolean')
        await setEntryEnabled(id, body.enabled)
      } else {
        throw new MemoryError(`unknown action ${JSON.stringify(body.action)}`)
      }
      return jsonResponse(200, snapshot())
    } catch (error) {
      const status = error instanceof MemoryError ? error.status : 500
      return jsonResponse(status, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Refuse changes requested by a delegated subagent session. Only the main
   * conversation (or the user in Settings) may rewrite durable memory, so a
   * subagent working on untrusted content cannot persist an instruction.
   * The live Agent keeps its Session at runtime; read it defensively so a
   * runtime without that extra face simply allows the call.
   * @param exec - tool execution context; a caller without an agent is not a subagent.
   */
  function assertMainAgent(exec) {
    const session = exec.agent?.session
    if (session?.header?.origin === 'subagent') {
      throw new MemoryError('a delegated subagent cannot change the user\'s durable memories; report the change to the calling agent instead')
    }
  }

  // The model-facing tool: the same store the Settings page edits, so a memory
  // the agent saves is immediately visible and editable in the UI.
  ctx.tools.register(defineTool({
    name: 'memory',
    description: 'Manage the user\'s durable memories. Enabled memories are already included in every '
      + 'session\'s system prompt as "User memory", so treat them as standing preferences. Call this tool '
      + 'when the user asks you to remember, correct, pause, or forget something, or to review saved '
      + 'memories. Read the existing User memory section first to avoid saving a duplicate.',
    parameters: {
      action: {
        type: 'string',
        required: true,
        enum: ['list', 'save', 'delete', 'setEnabled'],
        description: 'list: show every saved memory; save: create a memory, or update one when id is '
          + 'given; delete: remove the memory with this id; setEnabled: pause or re-enable the memory with this id.',
      },
      id: { type: 'string', description: 'Memory id. Required for delete and setEnabled, and to update an existing memory.' },
      title: { type: 'string', description: 'Short label shown in the memory list; optional.' },
      content: { type: 'string', description: 'What must be remembered. Required for save.' },
      enabled: { type: 'boolean', description: 'Target state for setEnabled: false pauses it, true re-enables it.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean', required: true },
          message: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    presentCall: args => ({ card: 'generic', title: `Memory · ${args.action}`, kind: 'other', rawInput: args }),
    async execute(args, exec) {
      if (args.action === 'list') {
        await reloadStoreIfUnreadable()
        return listResult()
      }
      if (args.action === 'save') {
        assertMainAgent(exec)
        const saved = await saveEntry(args)
        const label = `memory ${saved.id}${saved.title ? ` (${saved.title})` : ''}`
        return {
          ok: true,
          message: saved.enabled
            ? `Saved ${label}. It now applies to every session automatically.`
            : `Saved ${label}, but it is paused. It will not apply until it is enabled.`,
        }
      }
      if (args.id === undefined || args.id.length === 0) {
        throw new MemoryError(`action ${JSON.stringify(args.action)} requires an id`)
      }
      assertMainAgent(exec)
      if (args.action === 'delete') {
        const removed = await deleteEntry(args.id)
        return { ok: true, message: `Deleted memory ${removed.id}.` }
      }
      if (typeof args.enabled !== 'boolean') {
        throw new MemoryError('setEnabled requires enabled to be a boolean')
      }
      const entry = await setEntryEnabled(args.id, args.enabled)
      return { ok: true, message: `Memory ${entry.id} is now ${entry.enabled ? 'enabled' : 'disabled'}.` }
    },
  }))

  // Every session, including subagents, sees the enabled memories. The dynamic
  // text provider runs at each assembly, so a Settings edit applies to the next
  // model step without restarting anything. A late order keeps ordinary prompt
  // prefixes cacheable when a memory changes.
  ctx.systemPrompt.section({
    name: 'dsh-memory:user',
    order: 9500,
    interpolate: false,
    text: renderPromptSection,
  })

  // The Settings page is a browser client; production profiles expose the shared
  // `/api` channel only when the Web carrier is composed.
  ctx.inject(['connection'], (connectionCtx) => {
    connectionCtx.connection.fetch.register({
      path: '/api/memory',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: handleHttp,
    })
  })
}
