/* What the delivery says about a confirmed failure, an additional finding and an open case. */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AgentCase, ProgramCheck } from '../../src/modules/axiom/missions/agent-model.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import type { CaseView } from '../../src/modules/axiom/missions/model.js'
import {
  deliveryView,
  exportDelivery,
  proposalOptions,
  propose,
  retestComparison,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import { ContentReader } from '../../src/modules/axiom/proofs/delivery/content.js'
import { draftOf } from '../../src/modules/axiom/proofs/delivery/draft.js'
import { needMaterial, vaultOf } from '../../src/modules/axiom/proofs/delivery/material.js'
import type { DeliveryDesk } from '../../src/modules/axiom/proofs/delivery/model.js'
import { packageOf } from '../../src/modules/axiom/proofs/delivery/package.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { double, single } from '../support/agents.js'
import { delivered, delivery, retested } from '../support/axiom-deliveries.js'

const [create] = single.steps
assert.ok(create)
const sale = 'venda1'
const refunds = (expected: number): ProgramCheck => ({ check: 'refund-count', sale, expected })
const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })

/** The rules ask for one refund, so the product is right when this case differs. */
const baseless: AgentCase = { ...single, title: 'Dois estornos pedidos', checks: [refunds(2)] }
/** A real defect of every version, which has nothing to do with the ticket. */
const side: AgentCase = {
  ...single,
  title: 'Busca em minúsculas',
  steps: [create, { action: 'edit-note', sale, note: 'Loja Sul' }],
  checks: [{ check: 'found-by-search', sale, text: 'loja sul', expected: true }],
}

const standings = (missions: Missions, id: string) =>
  Object.fromEntries(delivery(missions, id).cases.map((item) => [item.id, item.standing]))
const proposable = (desk: DeliveryDesk, id: string) => {
  const { regression, library } = proposalOptions(desk, id)
  return [...new Set([...regression, ...library].map((item) => item.caseId))]
}
const wordText = async (missions: Missions, id: string) => {
  const file = await exportDelivery(missions, id, 'word', delivery(missions, id).digest)
  return readZipped(file.body, 'word/document.xml')[0] ?? ''
}

/** The metadata of the package, which needs no browser when the PDF is given. */
function metadataOf(missions: Missions, id: string) {
  const draft = draftOf(missions, needMaterial(missions, id))
  const reader = new ContentReader(vaultOf(missions), draft.selected)
  const report = { pdf: Buffer.from('%PDF-'), created: '2026-12-26T10:00:00.000Z' }
  const [text = ''] = readZipped(packageOf(draft, reader, report), 'metadados.json')
  return JSON.parse(text) as {
    conclusao: string
    investigacao: { resultado: string }
    casos: { caso: string; conclusao: string; execucoes: { comparacao: string }[] }[]
  }
}

test('a case of the reviewer without a base never becomes a defect in any output', async (t) => {
  const { missions, id } = await delivered(t, {
    plan: () => answer(single),
    challenge: () => answer(baseless),
  })
  const view = delivery(missions, id)
  assert.equal(view.verdict, 'unknown')
  assert.deepEqual(standings(missions, id), { 'CT-01': 'passed', 'RV-01': 'inconclusive' })
  const open = view.cases.find((item) => item.id === 'RV-01')
  assert.equal(open?.additional, false)
  assert.match(open.result, /^Sem conclusão: Os valores foram diferentes nas duas execuções/)
  assert.match(open.proves, /Não é falha, achado adicional nem aprovação/)
  assert.match(view.headline, /RV-01, caso do revisor, ficou sem conclusão e não conta como falha/)

  const body = await wordText(missions, id)
  assert.match(body, /Pedido pelo caso/)
  for (const text of [view.headline, view.text, body])
    assert.doesNotMatch(text, /Falha confirmada|Achado adicional|Falhou em/)

  const files = view.attachments.filter((item) => item.caseId === 'RV-01')
  assert.ok(files.some((item) => item.label.includes('(repetição do teste)')))
  assert.ok(files.every((item) => !item.label.includes('falha')))
  // Steps and calls are plain records. Pictures and videos wait for a person to choose them.
  const chosen = files.filter((item) => item.selected).map((item) => item.kind)
  assert.ok(chosen.every((kind) => kind === 'steps' || kind === 'api'))

  const metadata = metadataOf(missions, id)
  assert.equal(metadata.investigacao.resultado, 'unknown')
  const kept = metadata.casos.find((item) => item.caso === 'RV-01')
  assert.equal(kept?.conclusao, 'sem-conclusao')
  // The difference that was read stays as a fact of each execution.
  assert.deepEqual(
    kept.execucoes.map((item) => item.comparacao),
    ['diferente', 'diferente'],
  )

  // The case of the plan passed twice, so only that success may become a test.
  assert.deepEqual(proposable(missions, id), ['CT-01'])
  for (const kind of ['regression', 'library'] as const)
    assert.throws(() => propose(missions, id, 'RV-01', kind), /com apoio das regras/)
})

test('choosing the files of a case without a base does not turn it into a failure', async (t) => {
  const { missions, id } = await delivered(t, {
    plan: () => answer(single),
    challenge: () => answer(baseless),
  })
  const view = delivery(missions, id)
  const files = view.attachments.filter((item) => item.caseId === 'RV-01' && item.available)
  const attachments = files.map((item) => item.id)
  saveDelivery(missions, id, { text: 'Texto revisado.', attachments, digest: view.digest })
  const body = await wordText(missions, id)
  assert.match(body, /Caso do revisor sem conclusão/)
  assert.doesNotMatch(body, /reprodução da falha|Achado adicional:|Falhou em/)
})

test('a confirmed failure, its repetition, a finding and an open case are told apart', async (t) => {
  const { missions, id } = await delivered(t, {
    challenge: () => answer(double, side, baseless),
  })
  const expected = {
    'CT-01': 'passed',
    'CT-02': 'failure',
    'RV-01': 'repeated',
    'RV-02': 'additional',
    'RV-03': 'inconclusive',
  }
  assert.deepEqual(standings(missions, id), expected)
  const view = delivery(missions, id)
  assert.equal(view.verdict, 'failed')
  assert.match(view.headline, /^Falha confirmada em CT-02\. Objetivo do teste, não a falha: "/)
  assert.match(
    view.headline,
    /na versão 4\.18\.2, o resultado foi diferente do que as regras pedem/,
  )
  assert.match(view.headline, /não comprova o sintoma relatado no chamado/)
  assert.match(view.headline, /Achado adicional em RV-02: .*não responde ao sintoma original/)
  assert.match(view.headline, /RV-03, caso do revisor, ficou sem conclusão/)
  const body = await wordText(missions, id)
  // Advice for the person who reviews belongs to the page, not to who receives the file.
  for (const text of [view.text, body]) assert.doesNotMatch(text, /Compare com|antes de responder/)
  assert.match(body, /obteve a mesma falha/)
  // What was proved is not listed as unproved, and the open case is.
  assert.ok(!view.limits.some((text) => /^RV-0[12]/.test(text)))
  assert.ok(view.limits.some((text) => text.startsWith('RV-03, caso do revisor, falhou na comp')))
  assert.deepEqual(proposable(missions, id).sort(), ['CT-02', 'RV-01', 'RV-02'])
  assert.deepEqual(
    metadataOf(missions, id).casos.map((item) => item.conclusao),
    [
      'passou',
      'falha-confirmada',
      'falha-repetida-pelo-revisor',
      'achado-adicional',
      'sem-conclusao',
    ],
  )
})

test('a finding of the reviewer alone leaves the ticket without a conclusion', async (t) => {
  const { missions, id } = await delivered(t, {
    plan: () => answer(single),
    challenge: () => answer(side),
    judge: () => ({
      opinion: 'Parecer.',
      decisions: [
        { caseId: 'CT-01', agrees: true, reason: 'Certo.' },
        { caseId: 'RV-01', agrees: false, reason: 'Fora do chamado.' },
      ],
    }),
  })
  const view = delivery(missions, id)
  assert.equal(view.verdict, 'unknown')
  assert.match(view.headline, /^Sem conclusão sobre o chamado: .*Achado adicional em RV-01/)
  const found = view.cases.find((item) => item.id === 'RV-01')
  assert.equal(found?.standing, 'additional')
  assert.match(found.proves, /O revisor não concordou: Fora do chamado/)
  assert.match(view.text, /RV-01.*[^]*O revisor não concordou: Fora do chamado/)
})

test('a retest tells an additional failure from a case without a base', async (t) => {
  for (const [last, standing] of [
    [side, 'additional'],
    [baseless, 'inconclusive'],
  ] as const) {
    let reviews = 0
    const { missions, id } = await delivered(t, {
      challenge: () => answer(reviews++ === 0 ? double : last),
    })
    const retest = await retested(missions, id)
    const summary = retestComparison(missions, retest)?.summary ?? ''
    assert.equal(standings(missions, retest)['RV-01'], standing)
    assert.match(summary, /agora passou, com o mesmo teste e dados novos: CT-02/)
    assert.equal(/Achado adicional: RV-01\. Não trate/.test(summary), standing === 'additional')
    assert.equal(/RV-01, caso do revisor, ficou sem/.test(summary), standing === 'inconclusive')
    assert.notEqual(delivery(missions, retest).verdict, 'passed')
  }
})

test('a finding of the reviewer that fails again in the retest is not a new one', async (t) => {
  const { missions, id } = await delivered(t, { challenge: () => answer(side) })
  assert.equal(standings(missions, id)['RV-01'], 'additional')
  const retest = await retested(missions, id)
  const again = missions.attempt(retest)?.cases.find((item) => item.spec.title === side.title)
  assert.equal(again?.status, 'failed')
  assert.equal(standings(missions, retest)[again.spec.id], 'failure')
  const summary = retestComparison(missions, retest)?.summary ?? ''
  assert.match(summary, /A falha continua: RV-01/)
  assert.doesNotMatch(summary, /Achado adicional/)
})

test('a failure with one check that the rules refuse is told, but never automated', async (t) => {
  const mixed: AgentCase = {
    ...double,
    checks: [refunds(1), { check: 'credit-count', sale, expected: 2 }],
  }
  const { missions, id } = await delivered(t, { plan: () => answer(mixed) })
  const found = delivery(missions, id).cases.find((item) => item.id === 'CT-01')
  assert.equal(found?.standing, 'failure')
  // The text shows the wrong expected value, so it also tells that this value does not count.
  assert.match(found.proves, /Verificação que não sustenta conclusão/)
  assert.match(delivery(missions, id).text, /Conclusão: .*Verificação que não sustenta conclusão/)
  assert.ok(!proposable(missions, id).includes('CT-01'))
  assert.throws(() => propose(missions, id, 'CT-01', 'regression'), /com apoio das regras/)
})

test('one execution without a base is enough to take the failure away', async (t) => {
  const { missions, id } = await delivered(t)
  const weaken = (view: CaseView): CaseView => ({
    ...view,
    results: view.results.map((result, index) =>
      index === 0
        ? { ...result, evidence: { ...result.evidence, unsupported: true as const } }
        : result,
    ),
  })
  const desk: DeliveryDesk = {
    catalog: missions.catalog,
    proofs: missions.proofs,
    attempt: (wanted) => {
      const found = missions.attempt(wanted)
      return found && { ...found, cases: found.cases.map(weaken) }
    },
  }
  const view = deliveryView(desk, id)
  assert.equal(view?.verdict, 'unknown')
  const lowered = view.cases.find((item) => item.id === 'CT-02')
  assert.equal(lowered?.standing, 'inconclusive')
  assert.match(lowered.result, /as regras não sustentam o resultado esperado/)
  assert.ok(!proposable(desk, id).includes('CT-02'))
})
