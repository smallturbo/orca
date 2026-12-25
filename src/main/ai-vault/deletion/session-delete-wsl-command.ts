import { quotePosixShell } from '../../../shared/shell/launch/shell-argument-quoting'

export type SessionDeleteCommandAgent = 'codex' | 'opencode' | 'opencode2' | 'newtouchcode'

export function buildWslDeleteShellCommand(
  agent: SessionDeleteCommandAgent,
  target: string,
  sessionId: string
): string {
  const quotedArgs = deleteArgs(agent, sessionId, true).map(quotePosixShell).join(' ')
  if (agent === 'codex') {
    return `CODEX_HOME=${quotePosixShell(target)} codex ${quotedArgs}`
  }
  const xdgDataHome = dirnameOf(dirnameOf(target))
  if (agent === 'newtouchcode') {
    const assignments = [
      `NEWTOUCHCODE_DB=${quotePosixShell(target)}`,
      ...(xdgDataHome ? [`XDG_DATA_HOME=${quotePosixShell(xdgDataHome)}`] : [])
    ].join(' ')
    return `${assignments} newtouchcode ${quotedArgs}`
  }
  const assignments = [
    `OPENCODE_DB=${quotePosixShell(target)}`,
    ...(xdgDataHome ? [`XDG_DATA_HOME=${quotePosixShell(xdgDataHome)}`] : [])
  ].join(' ')
  return `if command -v opencode2 >/dev/null 2>&1; then ${assignments} opencode2 ${quotedArgs}; else ${assignments} opencode ${quotedArgs}; fi`
}

export function deleteArgs(
  agent: SessionDeleteCommandAgent,
  sessionId: string,
  standalone: boolean
): string[] {
  return agent === 'codex'
    ? ['--no-daemon', 'delete', '--force', sessionId]
    : ['session', 'delete', sessionId, ...(standalone ? ['--standalone'] : [])]
}

function dirnameOf(path: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return separator > 0 ? path.slice(0, separator) : ''
}
