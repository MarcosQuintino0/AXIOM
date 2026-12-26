/* The values, steps and pictures of a case in the PDF, Word and ZIP belong to one execution. */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import { exportDelivery, saveDelivery } from '../../src/modules/axiom/proofs/delivery.js'
import { ContentReader } from '../../src/modules/axiom/proofs/delivery/content.js'
import type { ReportDocument } from '../../src/modules/axiom/proofs/delivery/document.js'
import { draftOf } from '../../src/modules/axiom/proofs/delivery/draft.js'
import { needMaterial, vaultOf } from '../../src/modules/axiom/proofs/delivery/material.js'
import { reportHtml } from '../../src/modules/axiom/proofs/delivery/pdf.js'
import { reportOf } from '../../src/modules/axiom/proofs/delivery/report.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { double, single } from '../support/agents.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'

/** The same defect of the plan, reached by another scenario. */
const triple: AgentCase = {
  ...double,
  title: 'Três cancelamentos geram um só estorno',
  steps: double.steps.map((step) =>
    step.action === 'cancel-sale' ? { ...step, simultaneous: 3 } : step,
  ),
}
const baseless: AgentCase = {
  ...single,
  title: 'Dois estornos pedidos',
  checks: [{ check: 'refund-count', sale: 'venda1', expected: 2 }],
}
const script = {
  challenge: () => ({ summary: 'Casos.', cases: [triple, baseless] }),
}

/** Sales such as `V-104`, and not the end of a case such as `RV-01`. */
const salesIn = (text: string) => [...new Set(text.match(/\bV-\d+/g))]

/** The document that both the PDF and the Word file are written from. */
function reportFor(missions: Missions, id: string): ReportDocument {
  const draft = draftOf(missions, needMaterial(missions, id))
  const reader = new ContentReader(vaultOf(missions), draft.selected)
  return reportOf(draft, reader, '2026-12-26T10:00:00.000Z')
}

/** Everything written about each case, captions included. */
function sections({ blocks }: ReportDocument): Map<string, string> {
  const found = new Map<string, string>()
  let current = ''
  for (const block of blocks) {
    if (block.kind === 'heading') current = /^(?:CT|RV)-\d+/.exec(block.text)?.[0] ?? ''
    const shown = block.kind === 'picture' ? block.caption : JSON.stringify(block)
    if (current) found.set(current, `${found.get(current) ?? ''}\n${shown}`)
  }
  return found
}

test('by default each case shows the sale of one execution, the first that supports it', async (t) => {
  const { missions, id } = await delivered(t, script)
  const attempt = missions.attempt(id)
  assert.ok(attempt)
  const texts = sections(reportFor(missions, id))
  const view = delivery(missions, id)
  assert.equal(texts.size, 4)
  for (const { spec, status, results } of [...attempt.cases, ...(attempt.reviewCases ?? [])]) {
    const text = texts.get(spec.id) ?? ''
    const [sale, ...others] = salesIn(text)
    assert.deepEqual(others, [], `${spec.id} mixes executions`)
    const shown = view.cases.find((item) => item.id === spec.id)
    assert.ok(sale && shown?.subject.includes(sale))
    const first = results.find((result) => result.status === status)
    if (first) assert.equal(`Venda ${sale}`, first.evidence.subject)
  }
  // The repetitions exist, so the default had what to mix.
  assert.ok((attempt.cases.find((item) => item.spec.id === 'CT-02')?.results.length ?? 0) > 1)
  const failed = view.text.split('- CT-02: ')[1]?.split('- RV-01: ')[0] ?? ''
  assert.equal(salesIn(failed).length, 1)
})

test('a picture of another execution names its sale, agent and execution in every file', async (t) => {
  const { missions, id } = await delivered(t, script)
  const first = delivery(missions, id)
  const results = missions.attempt(id)?.cases.find((item) => item.spec.id === 'CT-02')?.results
  assert.ok(results && results.length > 1)
  const images = first.attachments.filter(
    (item) => item.caseId === 'CT-02' && ['image', 'steps'].includes(item.kind),
  )
  const { digest } = saveDelivery(missions, id, {
    text: first.text,
    attachments: images.map((item) => item.id),
    digest: first.digest,
  })
  const captions = results.map(
    ({ agent, round, evidence }) =>
      new RegExp(
        `CT-02, ${agent}, execução ${round}(?: \\(reprodução da falha\\))?, ${evidence.subject}: `,
      ),
  )
  assert.equal(new Set(results.map((result) => result.evidence.subject)).size, results.length)

  const report = reportFor(missions, id)
  // The check of the default would notice the other executions, which are here by choice.
  assert.equal(salesIn(sections(report).get('CT-02') ?? '').length, results.length)
  const html = reportHtml(report)
  const word = await exportDelivery(missions, id, 'word', digest)
  const [body = ''] = readZipped(word.body, 'word/document.xml')
  for (const caption of captions) {
    assert.match(html, caption)
    assert.match(body, caption)
  }

  const pdf = await exportDelivery(missions, id, 'pdf', digest)
  const pictures = pdf.body.toString('latin1').match(/\/Subtype\s*\/Image\b/g)?.length ?? 0
  assert.ok(pictures > 0)

  const zip = await exportDelivery(missions, id, 'zip', digest)
  const steps = readZipped(zip.body, 'passos.json').map(
    (text) => JSON.parse(text) as { execucao: string; registro: string },
  )
  assert.deepEqual(
    steps.map(({ execucao, registro }) => [execucao, registro]).sort(),
    results
      .map(({ agent, round, evidence }) => [`${agent}, execução ${round}`, evidence.subject])
      .sort(),
  )
})

test('another scenario of the reviewer is not told as another defect', async (t) => {
  const { missions, id } = await delivered(t, script)
  const view = delivery(missions, id)
  assert.equal(view.cases.find((item) => item.id === 'RV-01')?.standing, 'additional')
  const html = reportHtml(reportFor(missions, id))
  for (const text of [view.headline, view.text, html]) {
    assert.doesNotMatch(text, /outra diferença|outro defeito/)
    assert.match(text, /não prova um defeito distinto/)
  }
  // The title says what the product should do, so it never follows the failure without a name.
  assert.match(view.headline, /CT-02\. Objetivo do teste, não a falha: "Dois cancelamentos/)
})
