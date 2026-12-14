import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import type { Page } from 'playwright'

import { snapshot } from './browser-dom.js'
import { errorMessage, withinTime } from './browser-operation.js'
import type { BrowserRuntime } from './browser-session.js'
import type {
  BrowserLog,
  BrowserSnapshot,
  ExperimentArtifacts,
  ExperimentLog,
  SessionName,
} from './browser-types.js'

const logLimit = 80

/** Records bounded diagnostics and finalizes evidence for completed or interrupted experiments. */
export class ExperimentEvidence {
  readonly artifacts: ExperimentArtifacts = {}
  readonly logs: ExperimentLog[] = []
  droppedLogs = 0

  /** Records an event without terminal control characters. */
  readonly log: BrowserLog = (type, message) => {
    if (this.logs.length < logLimit)
      this.logs.push({ type, message: stripVTControlCharacters(String(message)).slice(0, 600) })
    else this.droppedLogs++
  }

  private async attempt(name: string, create: () => Promise<void>): Promise<void> {
    try {
      await create()
    } catch (cause) {
      this.log('evidence-error', `${name}: ${errorMessage(cause)}`)
    }
  }

  private async capturePage(
    page: Page,
    base: URL,
    directory: string,
    finalSnapshot: BrowserSnapshot | undefined,
  ) {
    if (!finalSnapshot)
      await this.attempt('final-snapshot', async () => {
        finalSnapshot = await withinTime(snapshot(page, base, 1000), 1000)
      })
    await this.attempt('screenshot', async () => {
      const path = join(directory, 'screenshot.png')
      await page.screenshot({ path, timeout: 2000 })
      this.artifacts.screenshot = path
    })
    return finalSnapshot
  }

  private async stopTraces(runtime: BrowserRuntime, directory: string): Promise<void> {
    const traces: Partial<Record<SessionName, string>> = {}
    for (const { name, context, traceStarted } of runtime.sessions.values()) {
      if (!traceStarted || !context) continue
      await this.attempt(`trace-${name}`, async () => {
        const path = join(directory, name === 'primary' ? 'trace.zip' : 'trace-secondary.zip')
        await context.tracing.stop({ path })
        traces[name] = path
      })
    }
    const trace = runtime.active ? traces[runtime.active.name] : undefined
    if (trace) this.artifacts.trace = trace
    if (runtime.sessions.size > 1) this.artifacts.traces = traces
  }

  private async writeLog(directory: string): Promise<void> {
    const { logs, droppedLogs } = this
    const path = join(directory, 'log.json')
    await writeFile(path, JSON.stringify({ logs, droppedLogs }, null, 2), 'utf8')
    this.artifacts.log = path
  }

  /** Disposes network controls, writes available evidence, and closes browser and proxy resources. */
  async collect(runtime: BrowserRuntime, finalSnapshot: BrowserSnapshot | undefined) {
    for (const { network } of runtime.sessions.values()) network.dispose()
    const { active, base, browser, directory, proxy } = runtime
    const page = active?.page
    if (page && base && directory && !page.isClosed())
      finalSnapshot = await this.capturePage(page, base, directory, finalSnapshot)
    if (directory) await this.stopTraces(runtime, directory)
    if (browser) await this.attempt('browser-close', () => browser.close())
    if (proxy) proxy.close()
    if (directory) await this.attempt('log', () => this.writeLog(directory))
    return finalSnapshot
  }
}
