import { join } from 'node:path'
import type { AcpLaunchSpec } from '../acp/launch/acp-launch-contract'
import { OPENCODE_REACTIVE_ACP_DIALECT } from '../acp/acp-dialects/opencode-dialect'
import { OPENCODE2_MINIMUM_VERSIONS } from '../acp/launch/acp-minimum-versions'
import { directoryAccountBinding } from '../acp/launch/acp-account-binding'
import { deliverNewtouchCodeInstructions } from './acp-instructions'
import {
  openCodeUserConfigFiles,
  type OpenCodeConfigLayout
} from '../opencode/model-launch/opencode-model-config-files'
import { agentSessionSetupFor } from '../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { openCodeForkSessionHistory } from '../opencode/transcripts/opencode-session-history'
import { NEWTOUCHCODE_TRANSCRIPT_IMPORT } from './transcript-import'
import { restoreOrStripOverlayEnv } from '../../shared/agent-launch/startup/agent-overlay-env'

const NEWTOUCHCODE_CONFIG_LAYOUT: OpenCodeConfigLayout = {
  app: 'newtouchcode',
  names: ['newtouchcode.json', 'newtouchcode.jsonc'],
  homeFolders: ['.newtouchcode']
}

const STRIP_PREFIXES = ['ORCA_NEWTOUCHCODE_', 'ORCA_OPENCODE_', 'ORCA_DATA_ACCOUNT_']

/** Run after account setup: drop terminal-hook overlays and OpenCode's config dir fallback. */
export function scrubNewtouchCodeAcpEnvironment(
  env: Record<string, string>,
  inherited: NodeJS.ProcessEnv
): string[] {
  const view: Record<string, string> = {}
  for (const [key, value] of Object.entries(inherited)) {
    if (value !== undefined) {
      view[key] = value
    }
  }
  Object.assign(view, env)
  restoreOrStripOverlayEnv(
    view,
    {
      primary: 'NEWTOUCHCODE_CONFIG_DIR',
      overlay: 'ORCA_NEWTOUCHCODE_CONFIG_DIR',
      source: 'ORCA_NEWTOUCHCODE_SOURCE_CONFIG_DIR',
      preserveExplicitPrimary: true
    },
    {}
  )
  const removed = new Set<string>()
  const setOrRemove = (key: string): void => {
    if (view[key] === undefined) {
      delete env[key]
      removed.add(key)
    } else {
      env[key] = view[key]
    }
  }
  setOrRemove('NEWTOUCHCODE_CONFIG_DIR')
  for (const key of ['OPENCODE_CONFIG_DIR', 'XDG_DATA_HOME', 'XDG_STATE_HOME']) {
    if (env[key] === undefined) {
      removed.add(key)
    }
  }
  for (const key of new Set([...Object.keys(env), ...Object.keys(inherited)])) {
    if (
      key === 'OPENCODE_CONFIG_DIR' ||
      key === 'ORCA_OPENCODE_AGENT' ||
      STRIP_PREFIXES.some((prefix) => key.startsWith(prefix))
    ) {
      delete env[key]
      removed.add(key)
    }
  }
  return [...removed]
}

// OpenCode 2.x fork; sign-in and sessions live in `<XDG_DATA_HOME>/newtouchcode`.
export const NEWTOUCHCODE_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'newtouchcode',
  command: 'newtouchcode',
  minimumVersions: OPENCODE2_MINIMUM_VERSIONS,
  commandSettingArgs: (prefixArgs) => prefixArgs.filter((arg) => arg !== '--standalone'),
  args: () => ['acp'],
  env: { OPENCODE_CLIENT: 'acp', OPENCODE_ENABLE_QUESTION_TOOL: 'false' },
  scrubEnvironment: (env, inherited) => scrubNewtouchCodeAcpEnvironment(env, inherited),
  dialect: OPENCODE_REACTIVE_ACP_DIALECT,
  historyCatchUp: 'user-message-id',
  loginCommand: agentSessionSetupFor('newtouchcode')?.loginCommand ?? [],
  account: directoryAccountBinding('XDG_DATA_HOME', (homePath) =>
    join(homePath, '.local', 'share')
  ),
  installDirectories: ({ homePath }) => [join(homePath, '.newtouchcode', 'bin')],
  modelDiscovery: { kind: 'session', listingNamesConfiguredModel: false },
  modelConfigFiles: (input) => openCodeUserConfigFiles(input, NEWTOUCHCODE_CONFIG_LAYOUT),
  modelConfigEfforts: async (input) =>
    (
      await import('../opencode/model-launch/opencode-config-model-efforts')
    ).readOpenCodeConfigModelEfforts(input),
  instructions: deliverNewtouchCodeInstructions,
  compaction: true,
  transcriptImport: NEWTOUCHCODE_TRANSCRIPT_IMPORT,
  sessionHistory: openCodeForkSessionHistory('newtouchcode')
}
