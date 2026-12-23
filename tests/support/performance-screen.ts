import type { TestContext } from 'node:test'

import { launchDebuggable } from '../../src/modules/performance/screen/devtools.js'

/** True when a browser is installed. Without one the test is skipped, except on CI. */
export async function requireBrowser(
  t: TestContext,
  channels?: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  try {
    const { browser } = await launchDebuggable(channels)
    await browser.close()
    return true
  } catch (error) {
    if (env.CI) throw error
    t.skip((error as Error).message)
    return false
  }
}
