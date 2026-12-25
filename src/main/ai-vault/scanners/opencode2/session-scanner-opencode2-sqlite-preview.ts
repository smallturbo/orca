import type { AiVaultSessionPreviewMessage } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { asRecord } from '../../parsing/session-record-fields'
import { normalizeFullFirstUserPromptText } from '../../prompts/session-scanner-first-user-prompt'
import { columnExists, tableExists } from '../../../opencode-usage/schema-helpers'
import type SyncDatabase from '../../../sqlite/sync-database'
import { extractOpenCode2MessageText } from './session-scanner-opencode2-message'

export const OPENCODE2_MESSAGE_TABLE = 'session_message'
// Bound preview probes: a single inline message can contain large tool output.
export const OPENCODE2_PREVIEW_MESSAGE_WINDOW = 100

export function canCountOpenCode2Messages(db: SyncDatabase): boolean {
  return (
    tableExists(db, OPENCODE2_MESSAGE_TABLE) &&
    columnExists(db, OPENCODE2_MESSAGE_TABLE, 'session_id') &&
    columnExists(db, OPENCODE2_MESSAGE_TABLE, 'type')
  )
}

export function canReadOpenCode2Messages(db: SyncDatabase): boolean {
  return (
    canCountOpenCode2Messages(db) &&
    ['id', 'data', 'time_created', 'seq'].every((column) =>
      columnExists(db, OPENCODE2_MESSAGE_TABLE, column)
    )
  )
}

// Model refs may be a bare ID or JSON containing id/providerID, depending on the writer version.
export function extractModelId(modelText: string | null): string | null {
  if (!modelText) {
    return null
  }
  const trimmed = modelText.trim()
  if (!trimmed) {
    return null
  }
  if (!trimmed.startsWith('{')) {
    return trimmed
  }
  try {
    const record = asRecord(JSON.parse(trimmed))
    if (typeof record?.id === 'string' && record.id.trim()) {
      return record.id
    }
    if (typeof record?.modelID === 'string' && record.modelID.trim()) {
      return record.modelID
    }
  } catch {
    return null
  }
  return null
}

export function mapPreviewRole(type: string | null): AiVaultSessionPreviewMessage['role'] {
  if (type === 'user' || type === 'assistant' || type === 'system' || type === 'tool') {
    return type
  }
  return 'unknown'
}

export function readFirstUserPromptFromDb(db: SyncDatabase, sessionId: string): string | null {
  if (!canReadOpenCode2Messages(db)) {
    return null
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The query projects the declared data column from the guarded OpenCode 2 table.
    const rows = db
      .prepare(
        `SELECT data FROM ${OPENCODE2_MESSAGE_TABLE}
         WHERE session_id = ?
           AND type = 'user'
         ORDER BY time_created ASC, seq ASC
         LIMIT 1`
      )
      .all(sessionId) as { data: string }[]
    const text = rows[0] ? extractOpenCode2MessageText(rows[0].data) : null
    return text ? normalizeFullFirstUserPromptText(text) : null
  } catch {
    return null
  }
}

export function buildPreviewQuery(db: SyncDatabase): string | null {
  if (!canReadOpenCode2Messages(db)) {
    return null
  }
  return `SELECT id, type, data, time_created
          FROM (SELECT id, type, data, time_created, seq FROM ${OPENCODE2_MESSAGE_TABLE}
                WHERE session_id = ?
                  AND type IN ('user','assistant')
                ORDER BY time_created DESC, seq DESC
                LIMIT ${OPENCODE2_PREVIEW_MESSAGE_WINDOW})
          ORDER BY time_created DESC, seq DESC
          LIMIT ?`
}
