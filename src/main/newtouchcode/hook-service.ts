import { getAppEnvironment } from '../../shared/app-lifecycle/app-environment'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, lstatSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { getNewtouchCodePluginSource } from '../opencode/status-hooks/plugin-source/status-plugin-module-source'
import { sourceOverlayDirName } from '../opencode/status-hooks/overlay-dir-names'
import {
  OPENCODE_OVERLAY_MANIFEST_FILE,
  clearOpenCodeOverlayManifestEntries,
  readOpenCodeOverlayManifest,
  writeOpenCodeOverlayManifest,
  type OpenCodeOverlayManifest
} from '../opencode/status-hooks/opencode-overlay-manifest'
import { writeOpenCodePluginConfig } from '../opencode/status-hooks/opencode-plugin-config-writer'
import { openCodeTuiPluginDirName } from '../../shared/agent-launch/plugins/opencode/opencode-tui-plugin-install'
import { resolveOpenCodeConfigDirectory } from '../../shared/agent-launch/plugins/opencode/opencode-config-directory'
import {
  isSafeDescendCandidate,
  mirrorEntry,
  safeRemoveOverlay
} from '../pty/scrollback/overlay-mirror'

export const ORCA_NEWTOUCHCODE_PLUGIN_FILE = 'orca-newtouchcode-status.js'
const NEWTOUCHCODE_HOOKS_DIR = 'newtouchcode-hooks'
const SOURCE_CONFIG_OVERLAYS_DIR = 'config-overlays'
const PLUGIN_ONLY_CONFIG_DIR = 'config'
const TUI_PLUGIN_DIR_NAME = openCodeTuiPluginDirName(ORCA_NEWTOUCHCODE_PLUGIN_FILE)

function ensureRealDirectory(path: string): boolean {
  mkdirSync(path, { recursive: true })
  return isSafeDescendCandidate(lstatSync(path))
}

function isDirectoryFollowingLinks(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function mirrorInto(sourcePath: string, targetDir: string, name: string): void {
  safeRemoveOverlay(join(targetDir, name), targetDir)
  mirrorEntry(sourcePath, join(targetDir, name))
}

function mirrorConfigDir(sourceConfigDir: string, targetConfigDir: string): void {
  clearOpenCodeOverlayManifestEntries(
    targetConfigDir,
    readOpenCodeOverlayManifest(targetConfigDir),
    ORCA_NEWTOUCHCODE_PLUGIN_FILE
  )
  const manifest: OpenCodeOverlayManifest = {
    topLevelEntries: [],
    pluginEntries: [],
    sourceConfigDir
  }
  for (const entry of readdirSync(sourceConfigDir, { withFileTypes: true })) {
    if (entry.name.toLowerCase() === OPENCODE_OVERLAY_MANIFEST_FILE.toLowerCase()) {
      continue
    }
    const sourcePath = join(sourceConfigDir, entry.name)
    // A linked plugins dir must stay a real directory in the overlay so our plugin never lands in user config.
    if (entry.name === 'plugins' && isDirectoryFollowingLinks(sourcePath)) {
      const overlayPlugins = join(targetConfigDir, 'plugins')
      if (!ensureRealDirectory(overlayPlugins)) {
        throw new Error('NewtouchCode overlay plugins folder is not a real directory')
      }
      for (const pluginName of readdirSync(sourcePath)) {
        if (pluginName === ORCA_NEWTOUCHCODE_PLUGIN_FILE || pluginName === TUI_PLUGIN_DIR_NAME) {
          continue
        }
        mirrorInto(join(sourcePath, pluginName), overlayPlugins, pluginName)
        manifest.pluginEntries.push(pluginName)
      }
      continue
    }
    mirrorInto(sourcePath, targetConfigDir, entry.name)
    manifest.topLevelEntries.push(entry.name)
  }
  writeOpenCodeOverlayManifest(targetConfigDir, manifest)
}

export function resolveDefaultNewtouchCodeConfigDir(
  env: NodeJS.ProcessEnv | Record<string, string> = process.env
): string {
  return resolveOpenCodeConfigDirectory(env, homedir(), 'newtouchcode')
}

export class NewtouchCodeHookService {
  clearPty(_ptyId: string): void {}

  /** NEWTOUCHCODE_CONFIG_DIR adds a config layer; never write into the user's own config folder. */
  buildPtyEnv(
    _ptyId: string,
    sourceConfigDir?: string,
    defaultConfigDir = resolveDefaultNewtouchCodeConfigDir()
  ): { NEWTOUCHCODE_CONFIG_DIR?: string } {
    const root = join(getAppEnvironment().getPath('userData'), NEWTOUCHCODE_HOOKS_DIR)
    const mirrorSource =
      sourceConfigDir && existsSync(sourceConfigDir)
        ? sourceConfigDir
        : existsSync(defaultConfigDir)
          ? defaultConfigDir
          : undefined
    const overlay = mirrorSource
      ? join(root, SOURCE_CONFIG_OVERLAYS_DIR, sourceOverlayDirName(mirrorSource))
      : join(root, PLUGIN_ONLY_CONFIG_DIR)
    try {
      if (![root, overlay].every(ensureRealDirectory)) {
        return {}
      }
      if (mirrorSource) {
        mirrorConfigDir(mirrorSource, overlay)
      }
      const pluginsDir = join(overlay, 'plugins')
      if (!ensureRealDirectory(pluginsDir)) {
        return {}
      }
      const source = getNewtouchCodePluginSource()
      // Installs TUI entry before server file; never registers config entries or touches user files.
      writeOpenCodePluginConfig({
        configDir: overlay,
        pluginFileName: ORCA_NEWTOUCHCODE_PLUGIN_FILE,
        getSource: () => source,
        installsTuiPlugin: true,
        tuiOnlyDirectory: undefined,
        ownership: 'overlay'
      })
    } catch {
      return {}
    }
    return { NEWTOUCHCODE_CONFIG_DIR: overlay }
  }
}

export const newtouchCodeHookService = new NewtouchCodeHookService()
