import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'

export function resolveNewtouchCodeDataDirectory(
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory = homedir()
): string {
  const xdgDataHome = environment.XDG_DATA_HOME?.trim()
  return join(xdgDataHome || join(homeDirectory, '.local', 'share'), 'newtouchcode')
}

/** NewtouchCode resolves NEWTOUCHCODE_DB before falling back to OPENCODE_DB and newtouchcode.db. */
export function resolveNewtouchCodeDatabasePath(
  environment: NodeJS.ProcessEnv = process.env,
  homeDirectory = homedir()
): string | null {
  const selection = environment.NEWTOUCHCODE_DB?.trim() || environment.OPENCODE_DB?.trim()
  if (selection === ':memory:') {
    return null
  }
  const dataDirectory = resolveNewtouchCodeDataDirectory(environment, homeDirectory)
  return selection && isAbsolute(selection)
    ? selection
    : join(dataDirectory, selection || 'newtouchcode.db')
}
