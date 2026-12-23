import { inputBytes, utf8 } from '../audit/files.js'
import type { planAutomation } from '../decision/index.js'
import { entityMarker, readbackMarker } from './evidence-files.js'
import { projectLayout } from './helper-path.js'
import type { ApiScript, WebScript } from './input.js'

type Approval = Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>

/** Require the final save and independent read to address the same approved resource. */
export function matchesReadback(approval: Approval, script: ApiScript | WebScript) {
  if (!approval.readback) return true
  if (script.layer !== 'backend') return false
  const { resource } = approval.readback
  const write = script.setup.at(-1)
  const read = script.request
  return (
    !!write &&
    (write.method === 'PUT' || write.method === 'PATCH') &&
    write.path === resource &&
    [200, 201, 204].includes(write.status) &&
    read.method === 'GET' &&
    read.status === 200 &&
    read.path === resource
  )
}

function supportsEvidence(project: string, markers: readonly string[]) {
  try {
    const { capture } = projectLayout(project, 'api')
    return ['model', 'writer', 'playwright'].every((part) => {
      const lines = utf8(inputBytes(project, capture + '/comparison-' + part + '.ts')).split(
        /\r?\n/u,
        markers.length,
      )
      return markers.every((marker, index) => lines[index] === marker)
    })
  } catch (error) {
    if (!(error instanceof Error)) throw error
    return false
  }
}

/** Older generated projects cannot publish traces for a persistence comparison. */
export function supportsReadback(project: string) {
  return supportsEvidence(project, [readbackMarker])
}

/** Require all three API support files to publish per-reading entity observations. */
export function supportsEntity(project: string) {
  return supportsEvidence(project, [readbackMarker, entityMarker])
}
