import type { TestContext } from 'node:test'

import { launchDebuggable } from '../../src/modules/performance/screen/devtools.js'

/** Browser lists already seen to open in this process: opening one for every test costs time. */
const installed = new Set<string>()

/** True when a browser is installed. Without one the test is skipped, except on CI. */
export async function requireBrowser(
  t: TestContext,
  channels?: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (installed.has(String(channels))) return true
  try {
    const { browser } = await launchDebuggable(channels)
    await browser.close()
    installed.add(String(channels))
    return true
  } catch (error) {
    if (env.CI) throw error
    t.skip((error as Error).message)
    return false
  }
}
