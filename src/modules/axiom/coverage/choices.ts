/** What the person decides about the cases of the map. Every choice is recorded at once. */
import { Refusal } from '../missions/model.js'
import { briefOf } from './brief.js'
import { guideFor } from './case-guide.js'
import type { Coverage } from './engine.js'
import { acceptRule, keepRule } from './merge.js'
import { type Case, type CoverageMap, idOf, type Rule } from './model.js'
import { selectable, statusOf } from './numbers.js'
import { shorten } from './words.js'

const texts = {
  gone: 'Este item não está mais no mapa.',
  selectable: 'Este caso não pode ser selecionado agora. Confira a regra ou a mudança pendente.',
  empty: 'Selecione pelo menos um caso antes de pedir a automação.',
  expected: 'Escreva o resultado esperado e de onde veio a confirmação.',
  test: 'Este teste não está mais no repositório de automação.',
}

const without = (list: readonly string[], id: string) => list.filter((entry) => entry !== id)

function caseIn(owner: Coverage, id: string): Case {
  const item = owner.caseOf(id)
  if (!item) throw new Refusal(texts.gone)
  return item
}
const status = (owner: Coverage, item: Case) => statusOf(owner.need(), owner.tests, item)

/** Put a case in the selection, or take it out. */
export function choose(owner: Coverage, id: string, on: boolean) {
  const map = owner.need()
  const item = caseIn(owner, id)
  if (on && !selectable(status(owner, item))) throw new Refusal(texts.selectable)
  map.plan = on ? [...without(map.plan, id), id] : without(map.plan, id)
  if (on) map.later = without(map.later, id)
  owner.save()
}
/** Take every case out of the selection. */
export function clearPlan(owner: Coverage) {
  owner.need().plan = []
  owner.save()
}
/** Leave a suggestion for another moment, or bring it back. */
export function postpone(owner: Coverage, id: string) {
  const map = owner.need()
  const item = caseIn(owner, id)
  if (!selectable(status(owner, item))) throw new Refusal(texts.selectable)
  const waiting = map.later.includes(id)
  map.later = waiting ? without(map.later, id) : [...map.later, id]
  map.plan = without(map.plan, id)
  owner.save()
  return !waiting
}
/** Keep a question in the list of open points, or remove it from there. */
export function keepQuestion(owner: Coverage, id: string) {
  const map = owner.need()
  if (caseIn(owner, id).state !== 'question') throw new Refusal(texts.gone)
  const kept = map.asked.includes(id)
  map.asked = kept ? without(map.asked, id) : [...map.asked, id]
  owner.save()
  return !kept
}

/** The person confirms a rule that no source had. It says who confirmed and becomes a case. */
export function confirmRule(
  owner: Coverage,
  id: string,
  input: { expected: string; source: string },
) {
  owner.requireIdle()
  const map = owner.need()
  const item = caseIn(owner, id)
  const expected = input.expected.trim().slice(0, 600)
  const source = input.source.trim().slice(0, 200)
  if (item.state !== 'question' || !expected || !source) throw new Refusal(texts.expected)
  const rule: Rule = {
    ...{ id: idOf('r', 'person', id, expected), key: id, text: expected, file: '', title: source },
    ...{ line: 0, section: '', origin: 'person' },
  }
  const area = map.areas.find((entry) => entry.id === item.area)
  const confirmed: Case = {
    ...item,
    ...{ id: idOf('c', rule.id, 'person'), rule: rule.id, state: 'defined', kind: 'person' },
    ...{ origin: 'person', expected, missing: '', next: '' },
    title: item.kind === 'no-rule' ? shorten(expected, 100) : item.title,
    ...guideFor(area, expected),
  }
  map.rules.push(rule)
  map.cases = map.cases.map((entry) => (entry.id === id ? confirmed : entry))
  map.asked = without(map.asked, id)
  owner.record(map, {
    ...{ at: new Date().toISOString(), title: 'Regra confirmada', by: 'Você', decisions: [] },
    summary: `${confirmed.title}. Resultado esperado: ${expected}`,
    impact: `Confirmação informada: ${source}.`,
  })
  owner.replace(map)
  return confirmed.id
}

/** Tie a test to a case, or say that it checks something else. */
export function linkTest(
  owner: Coverage,
  input: { id: string; file: string; title: string; accepted: boolean },
) {
  const map = owner.need()
  const { id, file, title, accepted } = input
  const item = caseIn(owner, id)
  const test = map.tests.some((entry) => entry.file === file && entry.title === title)
  if (!test || item.state !== 'defined') throw new Refusal(texts.test)
  const others = map.links.filter(
    (link) => link.case !== id || link.file !== file || link.title !== title,
  )
  map.links = [...others, { case: id, file, title, status: accepted ? 'reviewed' : 'rejected' }]
  owner.replace(map)
  // A case with automation leaves the selection by itself.
  if (accepted && !selectable(status(owner, item))) {
    map.plan = without(map.plan, id)
    map.later = without(map.later, id)
    owner.save()
  }
}

/** Turn the selection into a recorded request. Nothing is sent and no test is created. */
export function requestAutomation(owner: Coverage) {
  owner.requireIdle()
  const map = owner.need()
  const cases = map.plan.filter((id) => {
    const item = owner.caseOf(id)
    return item && selectable(status(owner, item))
  })
  if (!cases.length) throw new Refusal(texts.empty)
  const created = new Date().toISOString()
  const id = idOf('pedido', created, ...cases)
  const text = briefOf(owner.productName, map, { id, created, cases })
  map.requests = [{ id, created, cases, text }, ...map.requests].slice(0, 50)
  map.plan = map.plan.filter((entry) => !cases.includes(entry))
  owner.save()
  return id
}

function answer(map: CoverageMap, owner: Coverage, id: string, accepted: boolean) {
  const decision = map.decisions.find((entry) => entry.id === id && entry.status === 'pending')
  if (!decision) throw new Refusal(texts.gone)
  const now = new Date().toISOString()
  if (accepted)
    acceptRule(map, decision, now, (item) =>
      (owner.tests.get(item) ?? []).map(({ test }) => test.file),
    )
  else keepRule(map, decision, now)
  return decision
}

/** Keep the confirmed expectation, or accept what the source says now. */
export function decide(owner: Coverage, ids: readonly string[], accepted: boolean) {
  owner.requireIdle()
  const map = structuredClone(owner.need())
  const decisions = ids.map((id) => answer(map, owner, id, accepted))
  const [first] = decisions
  if (!first) throw new Refusal(texts.gone)
  const about = decisions.length === 1 ? 'Regra decidida' : `${decisions.length} regras decididas`
  owner.record(map, {
    ...{ at: new Date().toISOString(), title: about, by: 'Você', decisions: [...ids] },
    summary: accepted
      ? `Valendo agora: ${first.proposal || 'a regra saiu do mapa'}`
      : `Mantido: ${first.current}`,
    impact: accepted
      ? 'Testes da regra anterior só voltam a contar depois de alterados.'
      : 'A mesma proposta não será apresentada de novo nesta versão.',
  })
  owner.replace(map)
}
