import type { TuiAgentConfigSource } from './tui-agent-config-types'

export const NEWTOUCHCODE_TUI_AGENT_CONFIG: TuiAgentConfigSource = {
  detectCmd: 'newtouchcode',
  // The private server inherits this pane's hook endpoint and identity.
  launchCmd: 'newtouchcode --standalone',
  promptInjectionMode: 'flag-prompt',
  draftPasteReadySignal: 'render-cursor-after-bracketed-paste',
  submitPasteReadySignal: 'opencode-agent-row',
  draftPasteReadyTimeoutMs: 20_000,
  submitRetryBudgetMs: 1000,
  ctrlEnterEncoding: 'csi-u',
  kittyCmdArrowEncoding: 'ctrl-a-e'
}
