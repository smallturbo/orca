import { homedir } from 'node:os'
import { readEnvironmentVariable } from '../../shared/shell/launch/environment-overlay'
import { resolveOpenCodeConfigDirectory } from '../../shared/agent-launch/plugins/opencode/opencode-config-directory'
import {
  openCodeTakesConfigDirInstructions,
  writeOpenCodeInstructionsConfigDir
} from '../opencode/opencode-instructions-config-dir'
import {
  givenEachStart,
  inlineConfigInstructions,
  removeTreeKeepingLinkTargets,
  type AcpInstructionsLaunch
} from '../acp/launch/acp-instructions'

/** OpenCode 2.x fork: follows the user's global AGENTS.md in a config folder that links their config. */
export const deliverNewtouchCodeInstructions = givenEachStart(
  async (input): Promise<AcpInstructionsLaunch | null> => {
    const { text, emptyFolder, env, version } = input
    if (openCodeTakesConfigDirInstructions(version)) {
      const configDir = await emptyFolder()
      const release = () => removeTreeKeepingLinkTargets(configDir)
      const sourceConfigDir =
        readEnvironmentVariable(env, 'NEWTOUCHCODE_CONFIG_DIR')?.trim() ||
        resolveOpenCodeConfigDirectory(env, homedir(), 'newtouchcode')
      await writeOpenCodeInstructionsConfigDir(configDir, sourceConfigDir, text).catch(
        async (error: unknown) => {
          await release()
          throw error
        }
      )
      return { env: { NEWTOUCHCODE_CONFIG_DIR: configDir }, release }
    }
    return inlineConfigInstructions('OPENCODE_CONFIG_CONTENT')(input)
  }
)
