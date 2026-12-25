import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../shared/agent-launch/catalog/tui-agent-selection'
import { restoreOrStripOverlayEnv } from '../../shared/agent-launch/startup/agent-overlay-env'
import {
  isNewtouchCodeLaunchCommand,
  resolveNewtouchCodeSourceConfigDir
} from '../ipc/pty/host-env/pi-agent'
import { readSessionShellStartupEnvVar } from '../pty/shell-startup/shell-startup-env'
import { newtouchCodeHookService, resolveDefaultNewtouchCodeConfigDir } from './hook-service'
import { appendNewtouchCodeBinDirToChildPath } from './launch-path'

export type NewtouchCodePtyEnvOptions = {
  isWsl?: boolean
  launchAgent?: TuiAgent
  shellPath?: string
  agentStatusHooksEnabled: boolean
  disabledTuiAgents?: Iterable<unknown> | null
  allowLocalHook?: (agent: TuiAgent) => boolean
}

/** Restore nested overlays, then install this pane's hook overlay when NewtouchCode owns it. */
export function applyNewtouchCodePtyEnv(
  id: string,
  baseEnv: Record<string, string>,
  command: string | undefined,
  options: NewtouchCodePtyEnvOptions
): boolean {
  restoreOrStripOverlayEnv(baseEnv, {
    primary: 'NEWTOUCHCODE_CONFIG_DIR',
    overlay: 'ORCA_NEWTOUCHCODE_CONFIG_DIR',
    source: 'ORCA_NEWTOUCHCODE_SOURCE_CONFIG_DIR',
    preserveExplicitPrimary: true
  })
  const newtouchLaunch =
    options.launchAgent === 'newtouchcode' ||
    (options.launchAgent === undefined && isNewtouchCodeLaunchCommand(command))
  if (
    !options.isWsl &&
    options.agentStatusHooksEnabled &&
    newtouchLaunch &&
    isTuiAgentEnabled('newtouchcode', options.disabledTuiAgents) &&
    (options.allowLocalHook?.('newtouchcode') ?? true)
  ) {
    const newtouchSourceConfigDir = resolveNewtouchCodeSourceConfigDir(baseEnv)
    const executionEnv = { ...process.env, ...baseEnv }
    const shellConfigHome = readSessionShellStartupEnvVar(
      'XDG_CONFIG_HOME',
      baseEnv,
      options.shellPath
    )
    const newtouchDefaultConfigDir = resolveDefaultNewtouchCodeConfigDir({
      ...executionEnv,
      XDG_CONFIG_HOME: shellConfigHome ?? executionEnv.XDG_CONFIG_HOME
    })
    const overlay = newtouchCodeHookService.buildPtyEnv(
      id,
      newtouchSourceConfigDir,
      newtouchDefaultConfigDir
    ).NEWTOUCHCODE_CONFIG_DIR
    if (overlay) {
      baseEnv.NEWTOUCHCODE_CONFIG_DIR = overlay
      baseEnv.ORCA_NEWTOUCHCODE_CONFIG_DIR = overlay
      if (newtouchSourceConfigDir && newtouchSourceConfigDir !== newtouchDefaultConfigDir) {
        baseEnv.ORCA_NEWTOUCHCODE_SOURCE_CONFIG_DIR = newtouchSourceConfigDir
      } else {
        delete baseEnv.ORCA_NEWTOUCHCODE_SOURCE_CONFIG_DIR
      }
    }
    // Plugin source checks ORCA_OPENCODE_AGENT to stand down outside its owning agent.
    baseEnv.ORCA_OPENCODE_AGENT = 'newtouchcode'
  }
  return newtouchLaunch
}

/** The standalone installer does not edit shell PATH, so bare `newtouchcode` needs its bin dir. */
export function appendNewtouchCodeLaunchPath(
  baseEnv: Record<string, string>,
  options: Pick<NewtouchCodePtyEnvOptions, 'isWsl'>,
  newtouchLaunch: boolean
): void {
  if (!options.isWsl && (newtouchLaunch || baseEnv.NEWTOUCHCODE_CONFIG_DIR !== undefined)) {
    appendNewtouchCodeBinDirToChildPath(baseEnv)
  }
}
