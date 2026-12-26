/*
 * Suggestions that come from a confirmed test. A person edits, accepts or rejects each one. An
 * accepted suggestion is still only a local record: no suite and no rule changes here.
 */
import { Refusal, type Rule } from '../../missions/model.js'
import { protect } from '../protect.js'
import { originOf } from './compare.js'
import { sameDigest } from './draft.js'
import {
  backed,
  confirmed,
  type GatheredCase,
  type Material,
  needMaterial,
  sameTest,
  shownExecution,
  supporting,
  vaultOf,
} from './material.js'
import type { DeliveryDesk, DeliveryFile, Proposal, ProposalKind } from './model.js'
import { checkLinks, safeJson } from './privacy.js'
import {
  digestOf,
  loadProposal,
  type StoredProposal,
  storedProposals,
  storeProposal,
} from './proposal-store.js'
import { type Regression, runRegression, writeRegression } from './regression.js'

const maxText = 4000

function ruleOf(desk: DeliveryDesk, material: Material, item: GatheredCase): Rule | undefined {
  const rules = desk.catalog.rules(material.attempt.ticketNumber)
  return rules.find((rule) => rule.id === item.view.spec.rule)
}

/** A test needs repeated evidence and a result that the rules back and no source disputes. */
const eligible = (desk: DeliveryDesk, material: Material, item: GatheredCase) =>
  confirmed(material, item) && backed(item) && ruleOf(desk, material, item)?.state !== 'divergent'

/** Where the test must fail and pass. A retest numbers the findings of the reviewer again. */
function versionsOf(
  desk: DeliveryDesk,
  material: Material,
  item: GatheredCase,
): Regression['versions'] {
  const { attempt } = material
  if (item.status === 'failed') {
    const { fixedVersion } = desk.catalog
    const fails = { version: attempt.version, wanted: 'failed' } as const
    return fixedVersion === attempt.version
      ? [fails]
      : [fails, { version: fixedVersion, wanted: 'passed' }]
  }
  const passes = { version: attempt.version, wanted: 'passed' } as const
  const origin = originOf(desk, material)?.material
  return origin?.cases.some((before) => before.status === 'failed' && sameTest(before, item))
    ? [{ version: origin.attempt.version, wanted: 'failed' }, passes]
    : [passes]
}

type Content = Pick<StoredProposal, 'title' | 'text' | 'content'>

function regressionContent(
  desk: DeliveryDesk,
  material: Material,
  item: GatheredCase,
): Content | undefined {
  const { spec } = item.view
  const content = writeRegression({
    ticket: material.attempt.ticketNumber,
    caseId: spec.id,
    title: spec.title,
    rule: spec.rule,
    program: spec.program,
    versions: versionsOf(desk, material, item),
  })
  if (content === undefined) return undefined
  const expected = shownExecution(item)?.result.evidence.expected ?? ''
  return {
    title: protect(`Teste permanente: ${spec.title}`),
    text: protect(
      `Repetir ${spec.id} a cada versão. Resultado esperado, pela base ${spec.rule}: ${expected}.`,
    ),
    content,
  }
}

const seen = { failed: 'falhou', passed: 'passou', unknown: 'ficou sem conclusão' } as const

/** The observed result never becomes the rule. It is only an example for who decides. */
function libraryContent(desk: DeliveryDesk, material: Material, item: GatheredCase): Content {
  const { spec } = item.view
  const { attempt } = material
  const rule = ruleOf(desk, material, item)
  const evidence = supporting(item).map(({ result, proof }) => ({
    execucao: `${result.agent}, ${result.round}`,
    registro: result.evidence.subject,
    esperado: result.evidence.expected,
    observado: result.evidence.observed,
    sha256: result.digest,
    prova: proof?.id ?? '',
  }))
  const current = rule
    ? `A regra ${rule.id} continua como está: "${rule.text}"`
    : `Não há regra aprovada para "${spec.rule}". Confirme com o responsável antes de criar uma.`
  const example = `Acrescentar o exemplo "${spec.title}", que ${seen[item.status]} na versão ${attempt.version}.`
  return {
    title: protect(rule ? `Exemplo para ${rule.id}: ${spec.title}` : `Regra nova: ${spec.title}`),
    text: protect(`${current}\n${example}`),
    content: safeJson({
      formato: 'axiom.biblioteca/1',
      regra: rule ?? null,
      caso: spec.id,
      chamado: attempt.ticketNumber,
      investigacao: attempt.id,
      versao: attempt.version,
      evidencias: evidence,
    }),
  }
}

const unproved = 'A evidência que sustentava esta proposta não está mais confirmada.'

/** The case behind a proposal. It is read again each time, and refused when it lost its support. */
function sustained(desk: DeliveryDesk, { attempt, caseId }: StoredProposal) {
  const material = needMaterial(desk, attempt)
  const problem = originOf(desk, material)?.problem
  if (problem) return { problem }
  const item = material.cases.find(({ view }) => view.spec.id === caseId)
  return item && eligible(desk, material, item) ? { material, item } : { problem: unproved }
}

/** A test that only failed may be wrong about the product. It has to pass where it was fixed. */
function uncorrected(runs: StoredProposal['runs']): string[] {
  const failing = runs.filter((run) => run.wanted === 'failed').map((run) => run.version)
  const corrected = runs.some((run) => run.wanted === 'passed' && !failing.includes(run.version))
  if (failing.length === 0 || corrected) return []
  return [
    `O teste falha na versão ${failing.join(', ')} e ainda não passou em uma versão corrigida. Guarde a proposta e execute de novo quando houver correção.`,
  ]
}

/** Versions where the defect was seen and the test did not run, as in an older proposal. */
function untested(wanted: Regression['versions'], runs: StoredProposal['runs']): string[] {
  return wanted
    .filter((entry) => entry.wanted === 'failed')
    .filter(
      ({ version }) => !runs.some((run) => run.version === version && run.wanted === 'failed'),
    )
    .map(
      ({ version }) =>
        `O teste ainda não foi executado na versão ${version}, onde a falha foi vista. Execute de novo.`,
    )
}

/** Why a proposal may not be accepted now. */
function blockersOf(desk: DeliveryDesk, entry: StoredProposal): string[] {
  const { problem, material, item } = sustained(desk, entry)
  if (problem !== undefined) return [problem]
  if (entry.kind === 'library') return []
  if (entry.runs.length === 0) return ['Execute o teste antes de aceitar.']
  const wrong = entry.runs
    .filter((run) => run.status !== run.wanted)
    .map((run) => {
      const wanted = run.wanted === 'failed' ? 'detectar a falha' : 'passar'
      return `Na versão ${run.version} o teste deveria ${wanted}, mas ${seen[run.status]}.`
    })
  const missing = untested(versionsOf(desk, material, item), entry.runs)
  return [...wrong, ...uncorrected(entry.runs), ...missing]
}

const complete = (desk: DeliveryDesk, entry: StoredProposal): Proposal => ({
  ...entry,
  digest: digestOf(entry),
  blockers: blockersOf(desk, entry),
})

function load(desk: DeliveryDesk, id: string): StoredProposal {
  const entry = loadProposal(vaultOf(desk), id)
  if (!entry) throw new Refusal('Não encontrei essa proposta.')
  return entry
}

function loadPending(desk: DeliveryDesk, id: string): StoredProposal {
  const entry = load(desk, id)
  if (entry.state !== 'pending') throw new Refusal('Esta proposta já foi decidida.')
  return entry
}

function keep(desk: DeliveryDesk, entry: StoredProposal): Proposal {
  storeProposal(vaultOf(desk), entry)
  return complete(desk, entry)
}

/** Proposals of an attempt, oldest first. */
export const proposalsOf = (desk: DeliveryDesk, attempt: string): Proposal[] =>
  storedProposals(vaultOf(desk), attempt).map((entry) => complete(desk, entry))

/** Cases that may become a permanent test or a suggestion for the library. */
export function proposalOptions(
  desk: DeliveryDesk,
  attempt: string,
): Record<ProposalKind, { caseId: string; title: string }[]> {
  const material = needMaterial(desk, attempt)
  const lost = originOf(desk, material)?.problem
  const cases = material.cases.filter((item) => !lost && eligible(desk, material, item))
  const option = ({ view: { spec } }: GatheredCase) => ({
    caseId: spec.id,
    title: protect(spec.title),
  })
  return {
    regression: cases
      .filter((item) => regressionContent(desk, material, item) !== undefined)
      .map(option),
    library: cases.map(option),
  }
}

/**
 * Create a pending proposal. Asking again returns the one that already exists, unless a person
 * rejected it: then a new one is created and the rejected one stays in the history.
 */
export function propose(
  desk: DeliveryDesk,
  attempt: string,
  caseId: string,
  kind: ProposalKind,
): Proposal {
  const material = needMaterial(desk, attempt)
  const lost = originOf(desk, material)?.problem
  if (lost) throw new Refusal(lost)
  const item = material.cases.find(({ view }) => view.spec.id === caseId)
  if (!item || !eligible(desk, material, item))
    throw new Refusal(
      'Só um teste confirmado em duas execuções iguais, com apoio das regras, pode virar proposta.',
    )
  const earlier = storedProposals(vaultOf(desk), attempt).filter(
    (entry) => entry.caseId === caseId && entry.kind === kind,
  )
  const open = earlier.find((entry) => entry.state !== 'rejected')
  if (open) return complete(desk, open)
  const content =
    kind === 'library'
      ? libraryContent(desk, material, item)
      : regressionContent(desk, material, item)
  if (!content) throw new Refusal('O teste tem um dado que precisa ser ocultado. Não o exporte.')
  return keep(desk, {
    id: `${attempt}.${kind}.${caseId}.${earlier.length + 1}`,
    attempt,
    caseId,
    kind,
    ...content,
    state: 'pending',
    created: new Date().toISOString(),
    reviewed: '',
    note: '',
    runs: [],
  })
}

/** Change the text of a pending proposal. */
export function editProposal(
  desk: DeliveryDesk,
  id: string,
  input: { text: string; digest: string },
): Proposal {
  const entry = loadPending(desk, id)
  sameDigest(digestOf(entry), input.digest)
  const text = input.text.trim()
  if (text.length === 0 || text.length > maxText)
    throw new Refusal('O texto precisa ter de 1 a 4000 caracteres.')
  checkLinks(text)
  return keep(desk, { ...entry, text: protect(text) })
}

/** Record the decision of a person over exactly what was read. */
export function reviewProposal(
  desk: DeliveryDesk,
  id: string,
  input: { decision: 'accepted' | 'rejected'; digest: string; note: string },
): Proposal {
  const entry = loadPending(desk, id)
  sameDigest(digestOf(entry), input.digest)
  const [blocker] = input.decision === 'accepted' ? blockersOf(desk, entry) : []
  if (blocker) throw new Refusal(blocker)
  const note = protect(input.note.trim().slice(0, 500))
  return keep(desk, { ...entry, state: input.decision, note, reviewed: new Date().toISOString() })
}

/** Run the exported test on its versions, in a temporary laboratory. */
export async function rerunRegression(desk: DeliveryDesk, id: string): Promise<Proposal> {
  const entry = load(desk, id)
  if (entry.kind !== 'regression') throw new Refusal('Só um teste permanente pode ser executado.')
  if (entry.state !== 'pending') throw new Refusal('Esta proposta já foi decidida.')
  const { problem, material, item } = sustained(desk, entry)
  if (problem !== undefined) throw new Refusal(problem)
  // The correction may have been released after the proposal was created.
  const content = regressionContent(desk, material, item)?.content ?? entry.content
  const runs = await runRegression(desk.catalog, content, vaultOf(desk).area('deliveries'))
  // A person may have edited or decided while the laboratory was running.
  return keep(desk, { ...loadPending(desk, id), content, runs })
}

/**
 * The proposal as a JSON file, with its state: a pending one says that nobody approved it. It does
 * not leave without the evidence that sustained it.
 */
export function exportProposal(desk: DeliveryDesk, id: string): DeliveryFile {
  const stored = load(desk, id)
  const { problem } = sustained(desk, stored)
  if (problem !== undefined) throw new Refusal(problem)
  const { content, ...entry } = stored
  const inner: unknown = JSON.parse(content)
  return {
    name: `proposta-${entry.kind === 'regression' ? 'regressao' : 'biblioteca'}-${entry.caseId}.json`,
    type: 'application/json; charset=utf-8',
    body: Buffer.from(
      safeJson({ aviso: 'Proposta local. Nada foi aplicado.', ...entry, conteudo: inner }),
    ),
  }
}
