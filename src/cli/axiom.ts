import { homedir } from 'node:os'
import { join } from 'node:path'

import { Center, productSpace } from '../modules/axiom/center.js'
import { loadProfile } from '../modules/axiom/config.js'
import { laboratory } from '../modules/axiom/lab.js'
import { Registry } from '../modules/axiom/products.js'
import { serve } from '../modules/axiom/server.js'
import { Workspace } from '../modules/axiom/workspace.js'

/** Start an isolated lab unless the operator explicitly supplies a private profile. */
export async function startPanel(env: NodeJS.ProcessEnv) {
  const folder = env.AXIOM_HOME || join(homedir(), '.qa-intelligence', 'axiom')
  const options = { folder, allowAssistant: env.AXIOM_AGENTS === '1', delay: 800 }
  const profile = env.AXIOM_PROFILE ? loadProfile(env.AXIOM_PROFILE) : undefined
  const [first] = new Registry(folder).list()
  const sample = profile ? undefined : await laboratory()
  const demo = sample && new Workspace(sample.profile, { ...options, demo: true })
  const own = profile
    ? new Workspace(profile, { ...options, demo: false })
    : first && productSpace(first, options)
  const root = own ?? demo
  if (!root) throw new Error('No product configured')
  const center = own ? new Center(own, demo) : new Center(root)
  try {
    const panel = await serve(center, Number(env.AXIOM_PORT || 0))
    return {
      url: panel.url,
      close: async () => {
        sample?.close()
        await panel.close()
      },
    }
  } catch (error) {
    sample?.close()
    await center.close()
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
