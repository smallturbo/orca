import { join } from 'node:path'
import {
  wslGatedReaddir,
  wslGatedStat
} from '../native-chat/transcript-filesystem/wsl-transcript-fs-access'
import { WslTranscriptFsError } from '../native-chat/transcript-filesystem/wsl-transcript-fs-error'
import { resolveNewtouchCodeDataDirectory, resolveNewtouchCodeDatabasePath } from './data-directory'

export async function listNewtouchCodeDatabases(
  onRefusal?: (path: string, error: WslTranscriptFsError) => void,
  onFsError?: (path: string, error: unknown) => void,
  signal?: AbortSignal,
  environment: NodeJS.ProcessEnv = process.env
): Promise<string[]> {
  const override = environment.NEWTOUCHCODE_DB?.trim() || environment.OPENCODE_DB?.trim()
  if (override) {
    const dbPath = resolveNewtouchCodeDatabasePath(environment)
    if (!dbPath) {
      return []
    }
    try {
      return (await wslGatedStat(dbPath, 'scan', signal)).isFile() ? [dbPath] : []
    } catch (error) {
      signal?.throwIfAborted()
      reportFailure(dbPath, error, onRefusal, onFsError)
      return []
    }
  }
  return listNewtouchCodeDatabasesInDirectory(
    resolveNewtouchCodeDataDirectory(environment),
    onRefusal,
    signal,
    onFsError
  )
}

export async function listNewtouchCodeDatabasesInDirectory(
  dataDirectory: string,
  onRefusal?: (path: string, error: WslTranscriptFsError) => void,
  signal?: AbortSignal,
  onFsError?: (path: string, error: unknown) => void
): Promise<string[]> {
  try {
    const entries = await wslGatedReaddir(dataDirectory, 'scan', signal)
    return entries
      .filter(
        (entry) => entry.isFile() && /^newtouchcode(?:-[A-Za-z0-9_.-]+)?\.db$/.test(entry.name)
      )
      .map((entry) => join(dataDirectory, entry.name))
      .sort()
  } catch (error) {
    signal?.throwIfAborted()
    reportFailure(dataDirectory, error, onRefusal, onFsError)
    return []
  }
}

function reportFailure(
  path: string,
  error: unknown,
  onRefusal?: (path: string, error: WslTranscriptFsError) => void,
  onFsError?: (path: string, error: unknown) => void
): void {
  if (error instanceof WslTranscriptFsError) {
    onRefusal?.(path, error)
  } else {
    onFsError?.(path, error)
  }
}
