import { posix, win32 } from 'node:path'
import { getWslCliCommandName } from '../../../cli/wsl/wsl-managed-cli'
import type { BuildPtyHostEnvOptions } from './types'

/** One executable that takes the URL: tools like Expo and Claude spawn BROWSER without a shell (#21956). */
export function resolveTerminalBrowserCommand(
  cliLauncher: string | null,
  platform: NodeJS.Platform = process.platform
): string {
  if (!cliLauncher) {
    return 'orca'
  }
  // Why: xdg-open splits BROWSER on spaces and ':', Python reads '%s' as a template, gh eats '\'.
  if (platform !== 'win32' && !/[\s:]|%s/.test(cliLauncher)) {
    return cliLauncher
  }
  // The launcher's directory was just put first on PATH, so its bare name reaches it.
  return (platform === 'win32' ? win32 : posix).basename(cliLauncher)
}

export function applyTerminalBrowserEnv(
  env: Record<string, string>,
  options: Pick<BuildPtyHostEnvOptions, 'routeBrowserOpensToClient' | 'isWsl' | 'isPackaged'>,
  cliLauncher: string | null
): void {
  if (
    options.routeBrowserOpensToClient !== true ||
    env.BROWSER !== undefined ||
    process.env.BROWSER !== undefined
  ) {
    return
  }
  env.BROWSER = options.isWsl
    ? getWslCliCommandName(options.isPackaged)
    : resolveTerminalBrowserCommand(cliLauncher)
}
