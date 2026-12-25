import type { OpenCodeTranscriptAgent } from './transcript-opencode-sqlite-query'

export function pruneOpenCodeFingerprintCache(
  fingerprints: Map<number, string>,
  cap: number,
  agent?: OpenCodeTranscriptAgent
): void {
  if (fingerprints.size <= cap) {
    return
  }
  const keys = [...fingerprints.keys()]
  const newest = agent === 'zcode' ? keys.toReversed() : keys.sort((a, b) => b - a)
  const keep = new Set(newest.slice(0, cap))
  for (const rowid of fingerprints.keys()) {
    if (!keep.has(rowid)) {
      fingerprints.delete(rowid)
    }
  }
}
