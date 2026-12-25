import { createImportedForkTip } from '../../agent-session-journal/history-import/imported-fork-tip'
import type {
  OpenCodeForkTipEvent,
  OpenCodeTranscriptAgent,
  OpenCodeTranscriptItem,
  OpenCodeTranscriptPage,
  OpenCodeTranscriptSignal
} from './transcript-opencode-sqlite-query'
import {
  OPENCODE_CAPTURE_RECORD_LIMIT,
  OPENCODE_CAPTURE_TEXT_LIMIT
} from '../../../ai-vault/scanners/opencode/sqlite/opencode-transcript-capture-limits'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { errorMessage } from '../../../../shared/errors/error-message'
import type { ReadTranscriptResult } from '../../transcript-reader'
import {
  readOpenCodeTranscriptPageViaWorker,
  readOpenCodeTranscriptSignalViaWorker
} from '../../../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { discoverOpenCodeTranscriptDatabase } from './transcript-opencode-database'
import { DESKTOP_READ_WINDOW } from '../../transcript-watching/transcript-watch-contract'
import { openCodeTranscriptPageLimit } from '../../../../shared/agent-session/lifecycle/provider-handles/opencode-transcript-page-limit'
import { HOST_COPY } from '../../../../shared/host-copy/host-copy'

export type OpenCodeTranscriptDeps = {
  resolveDbPath?: (
    sessionId?: string,
    signal?: AbortSignal,
    agent?: OpenCodeTranscriptAgent
  ) => Promise<string | null>
  readSignal?: (
    dbPath: string,
    sessionId: string,
    signal?: AbortSignal,
    agent?: OpenCodeTranscriptAgent
  ) => Promise<OpenCodeTranscriptSignal | null>
  readPage?: (
    args: {
      dbPath: string
      sessionId: string
      limit: number
      beforeMessageRowId?: number
      agent?: OpenCodeTranscriptAgent
    },
    signal?: AbortSignal
  ) => Promise<OpenCodeTranscriptPage | null>
}

export const openCodeTranscriptDefaultDeps: Required<OpenCodeTranscriptDeps> = {
  resolveDbPath: discoverOpenCodeTranscriptDatabase,
  readSignal: (dbPath, sessionId, signal, agent) =>
    readOpenCodeTranscriptSignalViaWorker({ dbPath, sessionId, agent }, signal),
  readPage: (args, signal) => readOpenCodeTranscriptPageViaWorker(args, signal)
}

/** Bind the fork agent once for every page read in a subscription. */
export function createOpenCodeReadPage(
  deps: OpenCodeTranscriptDeps,
  signal: AbortSignal,
  agent: OpenCodeTranscriptAgent | undefined
): NonNullable<OpenCodeTranscriptDeps['readPage']> {
  return (page) =>
    (deps.readPage ?? openCodeTranscriptDefaultDeps.readPage)(
      { ...page, ...(agent ? { agent } : {}) },
      signal
    )
}

export type OpenCodeTailResult =
  | { messages: NativeChatMessage[]; hasMore: boolean; beforeOffset: number }
  | { error: string; notFound?: true }

export async function readOpenCodeNativeChatTranscriptTail(
  args: { sessionId: string; limit: number; beforeOffset?: number; agent?: string | null },
  deps: OpenCodeTranscriptDeps = {},
  signal?: AbortSignal
): Promise<OpenCodeTailResult> {
  const limit = openCodeTranscriptPageLimit(args.limit > 0 ? args.limit : DESKTOP_READ_WINDOW)
  const openCodeAgent =
    args.agent === 'zcode' || args.agent === 'newtouchcode' ? args.agent : undefined
  try {
    const dbPath = await (deps.resolveDbPath ?? openCodeTranscriptDefaultDeps.resolveDbPath)(
      args.sessionId,
      signal,
      openCodeAgent
    )
    if (!dbPath) {
      return { error: HOST_COPY.transcriptUnavailable, notFound: true }
    }
    const page = await (deps.readPage ?? openCodeTranscriptDefaultDeps.readPage)(
      {
        dbPath,
        sessionId: args.sessionId,
        limit,
        ...(args.beforeOffset !== undefined ? { beforeMessageRowId: args.beforeOffset } : {}),
        ...(openCodeAgent ? { agent: openCodeAgent } : {})
      },
      signal
    )
    if (!page) {
      return { error: HOST_COPY.transcriptUnavailable, notFound: true }
    }
    return {
      messages: page.items.map((item) => item.message),
      hasMore: page.hasMore,
      beforeOffset: page.beforeMessageRowId ?? 0
    }
  } catch (err) {
    return { error: errorMessage(err) }
  }
}

export async function readOpenCodeNativeChatTranscriptFull(
  sessionId: string,
  deps: OpenCodeTranscriptDeps = {},
  signal?: AbortSignal,
  agent?: string | null
): Promise<ReadTranscriptResult> {
  // Reverse newest-first windows while preserving order inside each page.
  const pages: OpenCodeTranscriptItem[][] = []
  const forkPages: OpenCodeForkTipEvent[][] = []
  let records = 0
  let bytes = 0
  let cursor: number | undefined
  let sourceEmpty = false
  const openCodeAgent = agent === 'zcode' || agent === 'newtouchcode' ? agent : undefined
  try {
    const dbPath = await (deps.resolveDbPath ?? openCodeTranscriptDefaultDeps.resolveDbPath)(
      sessionId,
      signal,
      openCodeAgent
    )
    if (!dbPath) {
      return { error: HOST_COPY.transcriptUnavailable, notFound: true }
    }
    const readPage = deps.readPage ?? openCodeTranscriptDefaultDeps.readPage
    for (;;) {
      const page = await readPage(
        {
          dbPath,
          sessionId,
          limit: 500,
          ...(cursor !== undefined ? { beforeMessageRowId: cursor } : {}),
          ...(openCodeAgent ? { agent: openCodeAgent } : {})
        },
        signal
      )
      if (!page) {
        if (cursor === undefined) {
          return { error: HOST_COPY.transcriptUnavailable, notFound: true }
        }
        break
      }
      if (pages.length === 0) {
        sourceEmpty = page.beforeMessageRowId === null && !page.hasMore
      }
      pages.push(page.items)
      forkPages.push(
        page.forkTip ??
          page.items.map((item) => ({
            id: item.message.id,
            role: item.message.role,
            terminal: false
          }))
      )
      records += page.items.length
      bytes += Buffer.byteLength(JSON.stringify(page.items))
      if (records > OPENCODE_CAPTURE_RECORD_LIMIT || bytes > OPENCODE_CAPTURE_TEXT_LIMIT) {
        throw new Error('OpenCode transcript exceeds its full read limit')
      }
      if (!page.hasMore || page.beforeMessageRowId == null || page.beforeMessageRowId === cursor) {
        break
      }
      cursor = page.beforeMessageRowId
    }
  } catch (err) {
    return { error: errorMessage(err) }
  }
  const items = pages.toReversed().flat()
  const forkTip = createImportedForkTip()
  for (const event of forkPages.toReversed().flat()) {
    forkTip.observe(event.id, event.role, event.terminal)
  }
  return {
    messages: items.map((item) => item.message),
    sourceEmpty,
    forkTipItemIds: forkTip.settledItems()
  }
}
