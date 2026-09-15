import { access, stat, writeFile, readFile } from 'node:fs/promises'
import { constants } from 'node:fs'
import path from 'node:path'
import { runProcess } from './process.js'
import { LOOKS, type CinemaMeta, type ShotRequest } from './types.js'

export interface LocalImageEngine { status(): Promise<CinemaMeta>; generate(request: ShotRequest, directory: string): Promise<Buffer> }

/** Optional local MLX runtime. Credentials and prompts never go to a hosted API. */
export function localImageEngine(config = { binary: process.env.EXPLAIN_CINEMA_BIN, model: process.env.EXPLAIN_CINEMA_MODEL }): LocalImageEngine {
  return {
    async status() {
      const imageModel = 'FLUX.2 Klein 4B · local'
      if (!config.binary || !config.model) return { image: false, imageModel, message: 'Local image generation needs a model. You can use your own photos now. Setup instructions are in the local generation guide.' }
      const available = path.isAbsolute(config.binary) && path.isAbsolute(config.model) && await access(config.binary, constants.X_OK).then(() => true, () => false) && await stat(config.model).then((s) => s.isDirectory(), () => false)
      return { image: available, imageModel, message: available ? 'Local runtime configured. Model compatibility is checked when you generate.' : 'The configured local model or executable could not be found.' }
    },
    async generate(request, directory) {
      const state = await this.status()
      if (!state.image) throw new Error(state.message)
      const prompt = [request.prompt, LOOKS[request.look], request.continuity ? `Keep this visual identity: ${request.continuity}` : '', 'Compose a single cinematic photograph. No captions, watermarks, or borders.'].filter(Boolean).join('\n\n')
      const promptFile = path.join(directory, 'prompt.txt'), output = path.join(directory, 'generated.png')
      await writeFile(promptFile, prompt)
      const [w, h] = request.aspect === '9:16' ? [432, 768] : request.aspect === '2.39:1' ? [768, 320] : [768, 432]
      // Prompt file avoids command-line parsing of user input; shell is never enabled.
      await runProcess(config.binary!, ['--model', config.model!, '--base-model', 'flux2-klein-4b', '--prompt-file', promptFile, '--steps', '4', '--seed', String(request.seed), '--width', String(w), '--height', String(h), '--output', output], {
        cwd: directory, timeout: 900_000,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, HF_HOME: process.env.HF_HOME, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', DO_NOT_TRACK: '1' },
      })
      const size = (await stat(output)).size
      if (size > 20_000_000) throw new Error('Generated image exceeds 20 MB.')
      return readFile(output)
    },
  }
}
