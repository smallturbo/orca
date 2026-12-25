import {
  captureWithTextBudget,
  OPENCODE_CAPTURE_RECORD_LIMIT
} from '../opencode/sqlite/opencode-transcript-capture-limits'
import { openOpenCodeDatabaseReadonly } from '../opencode/sqlite/session-scanner-opencode-sqlite-open'
import type { AiVaultSession } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import {
  createAccumulator,
  finalizeSession,
  updateTimeline,
  timestampIso
} from '../../parsing/session-scanner-accumulator'
import { addDecodedSessionMessage } from '../../parsing/session-scanner-messages'
import { shouldCaptureFullFirstUserPrompt } from '../../prompts/session-scanner-first-user-prompt'
import { normalizeTitleText } from '../../parsing/session-scanner-text-normalization'
import { asRecord } from '../../parsing/session-record-fields'
import {
  decodeOpenCode2Message,
  parseOpenCode2MessageRow
} from './session-scanner-opencode2-message'
import {
  buildPreviewQuery,
  canCountOpenCode2Messages,
  canReadOpenCode2Messages,
  extractModelId,
  mapPreviewRole,
  OPENCODE2_MESSAGE_TABLE,
  readFirstUserPromptFromDb
} from './session-scanner-opencode2-sqlite-preview'
import type SyncDatabase from '../../../sqlite/sync-database'
import { columnExists, tableExists } from '../../../opencode-usage/schema-helpers'
import {
  sessionTokenTotal,
  type OpenCodeSessionTokens
} from '../../../opencode-usage/opencode-usage-row-queries'
import { withOpenCode2SessionParts } from '../../../native-chat/transcript-history/opencode/opencode2-session-parts'
import { OPENCODE_TRANSCRIPT_MAX_ROW_BYTES } from '../../../native-chat/transcript-history/opencode/transcript-opencode-part-blocks'
import type {
  TranscriptMessage,
  TranscriptMessageSink
} from '../../transcripts/session-transcript-consumers'

// V2 stores tagged message JSON in session_message rather than v1 part rows; schemas vary by release.

const OPENCODE2_SESSION_TABLE = 'session_v2'

const OPENCODE2_PREVIEW_LIMIT = 5
// Capture rows looked up in session_part per query.
const CAPTURE_PART_BATCH = 100

type SessionRow = OpenCodeSessionTokens & {
  id: string
  title: string | null
  directory: string | null
  agent: string | null
  model: string | null
  cost: number
  message_count: number
  time_created: number
  time_updated: number
}

type PreviewRow = {
  id: string
  type: string | null
  data: string
  time_created: number
}

function openReadonlyDatabase(dbPath: string): SyncDatabase {
  return openOpenCodeDatabaseReadonly(dbPath)
}

function canReadOpenCode2Sessions(db: SyncDatabase): boolean {
  return (
    tableExists(db, OPENCODE2_SESSION_TABLE) &&
    columnExists(db, OPENCODE2_SESSION_TABLE, 'time_created') &&
    columnExists(db, OPENCODE2_SESSION_TABLE, 'time_updated')
  )
}

function sessionColumnSelect(db: SyncDatabase, columnName: string): string {
  return columnExists(db, OPENCODE2_SESSION_TABLE, columnName) ? `s.${columnName}` : 'NULL'
}

function sessionNumberColumnSelect(db: SyncDatabase, columnName: string): string {
  return columnExists(db, OPENCODE2_SESSION_TABLE, columnName) ? `s.${columnName}` : '0'
}

function buildSessionQuery(db: SyncDatabase): string {
  const messageCountSubquery = canCountOpenCode2Messages(db)
    ? `(SELECT COUNT(*) FROM ${OPENCODE2_MESSAGE_TABLE} m
        WHERE m.session_id = s.id
          AND m.type IN ('user','assistant'))`
    : '0'
  return `SELECT s.id,
                 ${sessionColumnSelect(db, 'title')} AS title,
                 ${sessionColumnSelect(db, 'directory')} AS directory,
                 ${sessionColumnSelect(db, 'agent')} AS agent,
                 ${sessionColumnSelect(db, 'model')} AS model,
                 ${sessionNumberColumnSelect(db, 'tokens_input')} AS tokens_input,
                 ${sessionNumberColumnSelect(db, 'tokens_output')} AS tokens_output,
                 ${sessionNumberColumnSelect(db, 'tokens_reasoning')} AS tokens_reasoning,
                 ${sessionNumberColumnSelect(db, 'tokens_cache_read')} AS tokens_cache_read,
                 ${sessionNumberColumnSelect(db, 'tokens_cache_write')} AS tokens_cache_write,
                 ${sessionNumberColumnSelect(db, 'cost')} AS cost,
                 ${messageCountSubquery} AS message_count,
                 s.time_created,
                 s.time_updated
          FROM ${OPENCODE2_SESSION_TABLE} s
          WHERE s.id = ?
          LIMIT 1`
}

function* readCaptureRows(db: SyncDatabase, sessionId: string): Generator<PreviewRow> {
  if (!canReadOpenCode2Messages(db)) {
    throw new Error('OpenCode 2 transcript schema is unreadable')
  }
  const rows = db
    .prepare(`SELECT id, type, time_created,
    CASE WHEN length(CAST(data AS BLOB)) <= ${OPENCODE_TRANSCRIPT_MAX_ROW_BYTES} THEN data ELSE NULL END AS data
    FROM session_message WHERE session_id = ? AND type IN ('user','assistant','tool') ORDER BY time_created, seq`)
    .iterate(sessionId)
  let count = 0
  let batch: PreviewRow[] = []
  for (const value of rows) {
    if (++count > OPENCODE_CAPTURE_RECORD_LIMIT) {
      throw new Error('OpenCode 2 transcript exceeds capture limits; no partial read was published')
    }
    // An oversized 2.3 message (parts inline) is left out, as one whose session_part rows outgrow the cap.
    if (asRecord(value)?.data !== null) {
      batch.push(parseOpenCode2MessageRow(value))
    }
    if (batch.length === CAPTURE_PART_BATCH) {
      yield* withCappedSessionParts(db, sessionId, batch)
      batch = []
    }
  }
  yield* withCappedSessionParts(db, sessionId, batch)
}

// Same per-message cap as transcript pages, so one batch can't load unbounded data before the capture budget counts it.
function withCappedSessionParts(
  db: SyncDatabase,
  sessionId: string,
  batch: PreviewRow[]
): PreviewRow[] {
  return withOpenCode2SessionParts(db, sessionId, batch, OPENCODE_TRANSCRIPT_MAX_ROW_BYTES).filter(
    (row) => typeof row.data === 'string'
  )
}

/** Read v2 metadata and previews; absent required session schema returns null, while database errors propagate. */
export async function parseOpenCode2FamilySqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
  messages?: TranscriptMessageSink
  agent: 'opencode2' | 'newtouchcode'
}): Promise<AiVaultSession | null> {
  const { dbPath, sessionId, platform, agent } = args
  let db: SyncDatabase | null = null
  try {
    db = openReadonlyDatabase(dbPath)
    if (!canReadOpenCode2Sessions(db)) {
      return null
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Runtime validation or the local test fixture establishes the asserted shape.
    const row = db.prepare(buildSessionQuery(db)).get(sessionId) as SessionRow | undefined
    if (!row || row.id !== sessionId) {
      return null
    }

    const mtimeMs =
      typeof row.time_updated === 'number' && row.time_updated > 0
        ? row.time_updated
        : row.time_created
    const accumulator = createAccumulator({
      agent,
      file: {
        path: dbPath,
        mtimeMs,
        modifiedAt: new Date(mtimeMs).toISOString()
      },
      sessionId,
      messages: args.messages
    })
    accumulator.title = normalizeTitleText(row.title ?? '')
    accumulator.cwd = row.directory
    accumulator.model = extractModelId(row.model)
    accumulator.totalTokens = sessionTokenTotal(row)
    accumulator.messageCount = row.message_count ?? 0
    updateTimeline(accumulator, row.time_created)
    updateTimeline(accumulator, row.time_updated)

    const previewSql = buildPreviewQuery(db)
    if (args.messages?.active || previewSql) {
      const probedRows =
        previewSql && !args.messages?.active
          ? withOpenCode2SessionParts(
              db,
              sessionId,
              db
                .prepare(previewSql)
                .all(sessionId, OPENCODE2_PREVIEW_LIMIT + 1)
                .map(parseOpenCode2MessageRow)
            )
          : []
      if (probedRows.length > OPENCODE2_PREVIEW_LIMIT) {
        accumulator.previewMessagesTruncated = true
      }
      const previewRows = args.messages?.active
        ? readCaptureRows(db, sessionId)
        : probedRows.slice(0, OPENCODE2_PREVIEW_LIMIT).toReversed()
      for (const previewRow of previewRows) {
        const role = mapPreviewRole(previewRow.type)
        addDecodedSessionMessage(
          accumulator,
          decodeOpenCode2Message(previewRow.data, role, timestampIso(previewRow.time_created), {
            includeTools: accumulator.messages.active
          }),
          { seedFirstUserPrompt: false }
        )
      }
    }

    if (shouldCaptureFullFirstUserPrompt()) {
      accumulator.firstUserPrompt = readFirstUserPromptFromDb(db, sessionId)
    }

    return finalizeSession(accumulator, platform)
  } finally {
    db?.close()
  }
}

export async function parseOpenCode2SqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
  messages?: TranscriptMessageSink
}): Promise<AiVaultSession | null> {
  return parseOpenCode2FamilySqliteSession({ ...args, agent: 'opencode2' })
}

export async function captureOpenCode2FamilySqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
  agent: 'opencode2' | 'newtouchcode'
}): Promise<{ session: AiVaultSession | null; messages: TranscriptMessage[] }> {
  const label = args.agent === 'newtouchcode' ? 'NewtouchCode' : 'OpenCode 2'
  const { result, messages } = captureWithTextBudget(label, (sink) =>
    parseOpenCode2FamilySqliteSession({ ...args, messages: sink })
  )
  return { session: await result, messages }
}

export async function captureOpenCode2SqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
}): Promise<{ session: AiVaultSession | null; messages: TranscriptMessage[] }> {
  return captureOpenCode2FamilySqliteSession({ ...args, agent: 'opencode2' })
}
