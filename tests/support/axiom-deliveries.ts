import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { TestContext } from 'node:test'

import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import type { CaptureMedia } from '../../src/modules/axiom/proofs/capture/model.js'
import { type DeliveryView, deliveryView } from '../../src/modules/axiom/proofs/delivery.js'
import type { BeginCapture } from '../../src/modules/axiom/proofs/recorder.js'
import { encodePng } from '../../src/modules/performance/screen/behavior/png.js'
import { agentBench, investigate, type Script } from './agents.js'

/** A credential shaped like a real one, planted where a capture could leak it. */
export const planted = 'Bearer abcdefghijklmnop123456'

const picture = encodePng({ width: 40, height: 30, rgb: Buffer.alloc(40 * 30 * 3, 120) })
const video = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(2000, 7)])

/** Writes real files without a browser, so that a test controls exactly what was captured. */
const syntheticCapture: BeginCapture = async ({ folder, reader }) => {
  const started = new Date().toISOString()
  await mkdir(folder, { recursive: true })
  const keep = async (file: string, body: Buffer, shape: Omit<CaptureMedia, Kept>) => {
    await writeFile(join(folder, file), body)
    const sha256 = createHash('sha256').update(body).digest('hex')
    return { ...shape, file, bytes: body.length, sha256 }
  }
  return {
    reader,
    perform: (_operations, work) => work(),
    revisit: () => Promise.resolve(),
    finish: async () => {
      const trace = Buffer.from(
        JSON.stringify({
          schema: 1,
          note: planted,
          authorization: 'aberto',
          steps: [{ label: 'step-sentinel', exchanges: [{ path: 'api-sentinel' }] }],
          media: [{ file: 'unselected.png' }],
        }),
      )
      const size = { width: 40, height: 30 }
      return {
        status: 'recorded',
        gaps: [],
        started,
        ended: new Date().toISOString(),
        viewport: size,
        steps: [],
        media: [
          await keep('a.png', picture, { kind: 'screenshot', mime: 'image/png', ...size }),
          await keep('v.webm', video, { kind: 'video', mime: 'video/webm', ...size }),
          await keep('t.json', trace, { kind: 'trace', mime: 'application/json' }),
        ],
      }
    },
  }
}
type Kept = 'file' | 'bytes' | 'sha256'

/** The view of a delivery that must exist. */
export function delivery(missions: Missions, id: string): DeliveryView {
  const found = deliveryView(missions, id)
  if (!found) throw new Error(`Unknown delivery ${id}`)
  return found
}

/** One investigation that ended, with its evidence recorded. */
export async function delivered(
  t: TestContext,
  script: Script = {},
  capture: BeginCapture | undefined = syntheticCapture,
) {
  const proofs = { product: 'mercado-demo', capture, impactProfile: undefined }
  const bench = await agentBench(t, script, { proofs })
  const id = investigate(bench.missions, 'moderate')
  await bench.missions.idle()
  return { ...bench, id }
}

/** Report the failure in the simulated destination, install the fix and retest it. */
export async function retested(missions: Missions, id: string): Promise<string> {
  const report = missions.publication(id, 'report')
  if (!report) throw new Error('No report')
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const retest = missions.retest(id, 2)
  await missions.idle()
  return retest
}
