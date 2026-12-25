import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { readInheritedPath } from '../ipc/pty/host-env/path'
import { resolvePathEnvKey } from '../pty/environment/windows-path-segment-merge'
import { normalizePathDir } from '../../shared/shell/command-resolution/codex-app-launcher'

/** The standalone installer puts newtouchcode in ~/.newtouchcode/bin without editing shell PATH. */
export function appendNewtouchCodeBinDirToChildPath(
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform
): void {
  const home = (platform === 'win32' ? env.USERPROFILE || env.HOME : env.HOME)?.trim()
  if (!home) {
    return
  }
  const binDir = join(home, '.newtouchcode', 'bin')
  if (!existsSync(binDir)) {
    return
  }
  const key = resolvePathEnvKey(env, platform)
  const separator = platform === 'win32' ? ';' : delimiter
  const entries = readInheritedPath(env, platform).split(separator).filter(Boolean)
  const normalizedTarget = normalizePathDir(binDir, platform)
  if (entries.some((entry) => normalizePathDir(entry, platform) === normalizedTarget)) {
    return
  }
  env[key] = [...entries, binDir].join(separator)
}
