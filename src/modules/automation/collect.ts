import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { readMapJson } from '../product-map/files.js'
import { entries, fields, label } from '../product-map/validation.js'
import { planAutomation } from './decision/index.js'
import { diagnoseDoctor } from './diagnostics/doctor.js'
import { requireDoctorInput } from './diagnostics/validation.js'
import { strictJson } from './json.js'

function effectSubject(
  approved: Extract<ReturnType<typeof planAutomation>, { decision: 'automate' }>,
) {
  if (approved.layer === 'frontend') return { stage: 'ui', target: approved.subject, field: 'text' }
  const field = approved.subject
  return approved.readback
    ? { stage: 'persistence', target: approved.readback.resource, field }
    : { stage: 'api', target: 'response', field }
}

function batch(value: unknown) {
  const raw = fields(value, 'delivery expected files')
  return {
    delivery: label(raw.delivery),
    expected: raw.expected,
    files: entries(raw.files, (file) => label(file, 512), 250),
  }
}

type Parser = (text: string) => unknown

async function collect(
  root: string,
  declaration: ReturnType<typeof batch>,
  scope: unknown,
  parse: Parser,
) {
  const traces: unknown[] = []
  const files = []
  let total = 0
  for (const path of declaration.files) {
    const trace = await readMapJson(root, path, parse)
    const bytes = JSON.stringify(trace)
    total += Buffer.byteLength(bytes)
    check(total <= 8 * 1024 * 1024, 'Split the trace set by case')
    traces.push(trace)
    files.push({ path, contentHash: digest(bytes) })
  }
  return {
    files,
    data: { scope, delivery: declaration.delivery, expected: declaration.expected, traces },
  }
}

/** Evaluate the declared evidence and retain the same validated traces for reviewed imports. */
export async function collectContrast(root: string, manifest: string, parse: Parser = strictJson) {
  const raw = fields(
    await readMapJson(root, manifest, parse),
    'schema facts scope baseline contrast',
  )
  check(raw.schema === 1, 'Expected contrast schema 1')
  const decision = planAutomation(await readMapJson(root, raw.facts, parse))
  check(
    decision.decision === 'automate',
    'Contrast needs an independently approved preventive case',
  )
  const baseline = await collect(root, batch(raw.baseline), raw.scope, parse)
  const contrast = await collect(root, batch(raw.contrast), raw.scope, parse)
  const subject = effectSubject(decision)
  const data: unknown = {
    schema: 1,
    reference: { source: decision.source, revision: decision.revision },
    effect: { subject, expected: decision.expected },
    baseline: baseline.data,
    contrast: contrast.data,
  }
  requireDoctorInput(data)
  for (const side of [data.baseline, data.contrast]) {
    check(
      side.scope.product === decision.product &&
        side.expected.every((item) => item.caseId === decision.id),
      'Contrast belongs to another case or product',
    )
  }
  // Schema 1 fingerprints the reviewed evidence, not eligibility to correct an acceptance.
  const evidenceDecision = { ...decision }
  delete evidenceDecision.derivedExpectation
  return {
    data,
    proof: {
      id: decision.id,
      layer: decision.layer,
      evidenceHash: digest(JSON.stringify({ decision: evidenceDecision, data })),
      criterion: decision.criterion,
      files: { baseline: baseline.files, contrast: contrast.files },
      ...(decision.entity && { entity: decision.entity }),
      ...(decision.readback && { readback: decision.readback }),
      ...diagnoseDoctor(data, decision.readback?.initial, decision.entity),
    },
  }
}

/** Assemble a contrast without exposing the original trace data. */
export async function contrastCommand(root: string, args: string[]) {
  const [manifest] = args
  check(manifest && args.length === 1, 'Expected automation contrast MANIFEST.json')
  return (await collectContrast(root, manifest)).proof
}
