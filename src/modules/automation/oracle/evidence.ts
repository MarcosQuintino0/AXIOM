import { requireThat as check } from '../../../core/shared/assertions.js'
import { captureReport } from '../api/capture/validation.js'
import { fields, relativePath, text } from '../input-fields.js'
import { readHashed } from './load.js'
import { distinct, fileDigest } from './pins.js'

function executedFile(value: unknown) {
  const raw = fields(value, 'executed file', ['path', 'sha256'])
  return {
    path: relativePath(raw.path, 'executed file path'),
    sha256: fileDigest(raw.sha256, 'executed file sha256'),
  }
}

/** Parse the list of files that one run of the suite reports having loaded. */
function executedList(value: unknown) {
  const keys = ['schema', 'project', 'testRevision', 'delivery', 'run', 'complete', 'files']
  const raw = fields(value, 'executed files', keys)
  check(raw.schema === 1, 'Expected executed files schema 1')
  check(typeof raw.complete === 'boolean', 'executed files complete must be a boolean')
  return {
    project: text(raw.project, 'executed files project', 500),
    testRevision: text(raw.testRevision, 'executed files testRevision', 500),
    delivery: text(raw.delivery, 'executed files delivery', 500),
    run: text(raw.run, 'executed files run', 500),
    complete: raw.complete,
    files: distinct(raw.files, 'executed files', executedFile, (item) => item.path),
  }
}

/** Read the capture reports and executed file lists that the request names. */
export async function readEvidence(
  root: string,
  request: { captures: string[]; executedFiles: string[] },
) {
  const captures = await Promise.all(
    request.captures.map(async (path) => {
      const { hash, value } = await readHashed(root, path)
      return { path, hash, report: captureReport(value) }
    }),
  )
  const manifests = await Promise.all(
    request.executedFiles.map(async (path) => ({
      path,
      ...executedList((await readHashed(root, path)).value),
    })),
  )
  return { captures, manifests }
}

export type Evidence = Awaited<ReturnType<typeof readEvidence>>
