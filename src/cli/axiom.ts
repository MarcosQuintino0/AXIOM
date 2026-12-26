import { join } from 'node:path'

import { dataHome } from '../core/shared/data-home.js'
import { Center, productSpace } from '../modules/axiom/center.js'
import { loadProfile } from '../modules/axiom/config.js'
import { laboratory } from '../modules/axiom/lab.js'
import { marketSpace } from '../modules/axiom/market.js'
import { agentsFrom } from '../modules/axiom/missions/agent-config.js'
import { marketId, Registry } from '../modules/axiom/products.js'
import { serve } from '../modules/axiom/server.js'
import { type Options, Workspace } from '../modules/axiom/workspace.js'

/** The private profile, when given, or else the first registered product. */
function ownSpace(env: NodeJS.ProcessEnv, options: Omit<Options, 'demo'>) {
  if (env.AXIOM_PROFILE)
    return new Workspace(loadProfile(env.AXIOM_PROFILE), { ...options, demo: false })
  const [first] = new Registry(options.folder).list()
  return first && productSpace(first, options)
}
/** Recording opens a browser for each execution, so it only starts when the operator asks. */
function proofsFrom(env: NodeJS.ProcessEnv) {
  if (env.AXIOM_PROOFS !== '1') return
  const impactProfile = env.AXIOM_IMPACT_PROFILE
  return { capture: true, ...(impactProfile && { impactProfile }) }
}
/**
 * A product registered before the simulation existed keeps its address. A simulation that cannot
 * open, such as when another panel uses its folder, never stops the products of the person.
 */
function simulation(options: Omit<Options, 'demo'>, env: NodeJS.ProcessEnv) {
  if (new Registry(options.folder).find(marketId)) return
  try {
    const agents = agentsFrom(env)
    const proofs = proofsFrom(env)
    return marketSpace({ ...options, ...(agents && { agents }), ...(proofs && { proofs }) })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    console.error('AXIOM · Mercado Demo indisponível. ' + reason)
    return
  }
}
function centerOf(
  own: Workspace | undefined,
  demo: Workspace | undefined,
  market: Workspace | undefined,
) {
  if (own) return new Center(own, demo, market)
  if (demo) return new Center(demo, undefined, market)
  throw new Error('No product configured')
}

/** Start an isolated lab unless the operator explicitly supplies a private profile. */
export async function startPanel(env: NodeJS.ProcessEnv) {
  const folder = env.AXIOM_HOME || join(dataHome(), 'axiom')
  const options = { folder, allowAssistant: env.AXIOM_AGENTS === '1', delay: 800 }
  const own = ownSpace(env, options)
  const sample = env.AXIOM_PROFILE ? undefined : await laboratory()
  const demo = sample && new Workspace(sample.profile, { ...options, demo: true })
  // Like the clinic, the simulation never starts next to a private profile.
  const market = demo && simulation(options, env)
  const center = centerOf(own, demo, market)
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
