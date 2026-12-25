import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { isLegacyAgentSessionAccountHome } from '../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { admitTranscriptPath } from '../native-chat/transcript-discovery/transcript-path-admission'
import {
  absoluteConversationStore,
  type StructuredAgentTranscriptImport
} from '../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { readOpenCodeTranscriptSignalViaWorker } from '../ai-vault/scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { resolveNewtouchCodeDatabasePath } from './data-directory'

/** NewtouchCode keeps OpenCode 2's session_v2 store in newtouchcode.db under its own data root. */
export const NEWTOUCHCODE_TRANSCRIPT_IMPORT: StructuredAgentTranscriptImport = {
  readableContext: { kind: 'container' },
  conversationStore: ({ accountHome, launchEnv }) =>
    isLegacyAgentSessionAccountHome(accountHome)
      ? absoluteConversationStore(resolveNewtouchCodeDatabasePath(launchEnv))
      : null,
  admitTranscriptPath: async ({ store: dbPath, transcriptPath }) => {
    const [expected, actual] = await Promise.all([
      admitTranscriptPath(dirname(dbPath), dbPath),
      admitTranscriptPath(dirname(dbPath), transcriptPath)
    ])
    return expected && actual && expected.path === actual.path ? actual.path : null
  },
  accountHomeCandidates: ({ selectedAccountHome }) => [selectedAccountHome],
  findTranscript: async ({ providerSessionId, store: dbPath }) => {
    try {
      if (!(await stat(dbPath)).isFile()) {
        return null
      }
    } catch (error) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error.code === 'ENOENT' || error.code === 'ENOTDIR')
      ) {
        return null
      }
      throw error
    }
    const signal = await readOpenCodeTranscriptSignalViaWorker({
      dbPath,
      sessionId: providerSessionId,
      agent: 'newtouchcode'
    })
    return signal ? dbPath : null
  }
}
