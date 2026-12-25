import type { AiVaultScanIssue } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import type { SessionFileCandidate } from '../../session-scanner-types'
import {
  captureOpenCode2FamilySqliteSession,
  parseOpenCode2FamilySqliteSession
} from '../opencode2/session-scanner-opencode2-sqlite'
import { listOpenCode2FamilySqliteSessions } from '../opencode2/session-scanner-opencode2-sqlite-list'

/** NewtouchCode is an OpenCode 2.x fork storing the same session_v2/session_message schema. */
export async function listNewtouchCodeSqliteSessions(args: {
  dbPaths: readonly string[]
  limit: number
  issues: AiVaultScanIssue[]
  scopePaths?: readonly string[]
}): Promise<SessionFileCandidate[]> {
  return listOpenCode2FamilySqliteSessions({ ...args, agent: 'newtouchcode' })
}

export async function parseNewtouchCodeSqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
  messages?: Parameters<typeof parseOpenCode2FamilySqliteSession>[0]['messages']
}) {
  return parseOpenCode2FamilySqliteSession({ ...args, agent: 'newtouchcode' })
}

export async function captureNewtouchCodeSqliteSession(args: {
  dbPath: string
  sessionId: string
  platform: NodeJS.Platform
}) {
  return captureOpenCode2FamilySqliteSession({ ...args, agent: 'newtouchcode' })
}
