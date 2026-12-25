import { join } from 'node:path'
import type { AiVaultScanIssue } from '../../../../shared/ai-vault/contracts/ai-vault-types'
import { resolveNewtouchCodeDatabasePath } from '../../../newtouchcode/data-directory'
import type { AiVaultScanOptions, SessionFileDiscovery } from '../../session-scanner-types'
import { discoverStandaloneSqliteSessions } from '../opencode/sqlite/session-scanner-opencode-sqlite-discovery'

export function newtouchCodeDatabasePaths(
  options: AiVaultScanOptions,
  wslHomeDirs: readonly string[]
): string[] {
  const native =
    options.newtouchcodeDbPaths ??
    [resolveNewtouchCodeDatabasePath()].filter((dbPath): dbPath is string => dbPath !== null)
  return [
    ...new Set([
      ...native,
      ...wslHomeDirs.map((home) => join(home, '.local', 'share', 'newtouchcode', 'newtouchcode.db'))
    ])
  ]
}

export function newtouchCodeDiscoveries(
  options: AiVaultScanOptions,
  wslHomeDirs: readonly string[],
  limit: number,
  issues: AiVaultScanIssue[]
): Promise<SessionFileDiscovery>[] {
  return newtouchCodeDatabasePaths(options, wslHomeDirs).map((dbPath) =>
    discoverStandaloneSqliteSessions('newtouchcode', dbPath, options, limit, issues)
  )
}
