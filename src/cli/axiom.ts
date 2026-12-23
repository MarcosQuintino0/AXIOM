import { homedir } from 'node:os'
import { join } from 'node:path'

import { loadProfile } from '../modules/axiom/config.js'
import { laboratory } from '../modules/axiom/lab.js'
import { serve } from '../modules/axiom/server.js'
import { Workspace } from '../modules/axiom/workspace.js'

/** Start an isolated lab unless the operator explicitly supplies a private profile. */
export async function startPanel(env: NodeJS.ProcessEnv) {
  const folder = env.AXIOM_HOME || join(homedir(), '.qa-intelligence', 'axiom')
  const profile = env.AXIOM_PROFILE ? loadProfile(env.AXIOM_PROFILE) : undefined
  const sample = profile ? undefined : await laboratory()
  const selected = profile ?? sample?.profile
  if (!selected) throw new Error('No product configured')
  const workspace = new Workspace(selected, {
    folder,
    demo: !!sample,
    allowAssistant: env.AXIOM_AGENTS === '1',
    delay: 800,
  })
  try {
    const panel = await serve(workspace, Number(env.AXIOM_PORT || 0))
    return {
      url: panel.url,
      close: async () => {
        sample?.close()
        await panel.close()
      },
    }
  } catch (error) {
    sample?.close()
    await workspace.close()
    throw error
  }
}
if (import.meta.main) {
  const panel = await startPanel(process.env)
  console.log('AXIOM · ' + panel.url)
  const stop = () => {
    void panel.close()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
