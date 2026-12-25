import type { Plan } from '../plan.js'
import type { Attack } from './batches.js'
import type { Round, TestResult } from './runner.js'
import { sabotageKey } from './sabotage.js'

export interface Reason {
  codigo: string
  casos: string[]
  correcao: string
  detalhe?: string
}

const reason = (codigo: string, casos: string[], correcao: string, detalhe?: string): Reason => ({
  codigo,
  casos,
  correcao,
  ...(detalhe && { detalhe }),
})

/** What failed, the value received and the server errors seen by the screen: often the real cause. */
function explain(result: TestResult | undefined) {
  const lines = result?.errors[0]?.split('\n').filter(Boolean) ?? []
  const error = lines[0] ?? ''
  const received =
    lines
      .slice(1)
      .find((line) => /^\s*Received\b/.test(line))
      ?.trim() ?? ''
  const server = result?.serverErrors.length
    ? `o servidor respondeu: ${result.serverErrors.join(', ')}`
    : ''
  return [error, received, server].filter(Boolean).join(' | ')
}

const failureOf = (rounds: Round[], id: string) =>
  rounds.map((round) => round.tests.get(id)).find((result) => result?.passed === false)

/** Cases whose result differs between rounds. */
function unstable(rounds: Round[], ids: string[]) {
  return ids.filter((id) => new Set(rounds.map((round) => round.tests.get(id)?.passed)).size > 1)
}

/** Compare every round with the defects that the plan declares. */
export function judgeRounds(plan: Plan, rounds: Round[], ids: string[]) {
  const defective = new Set(plan.defeitos.flatMap(({ casos }) => casos))
  const flaky = unstable(rounds, ids)
  const stable = ids.filter((id) => !flaky.includes(id))
  const green = stable.filter((id) => rounds[0]?.tests.get(id)?.passed)
  const red = stable.filter((id) => !green.includes(id))
  const reasons = [
    ...flaky.map((id) =>
      reason(
        'instavel',
        [id],
        failureOf(rounds, id)?.serverErrors.length
          ? 'O servidor falhou durante o teste. Investigue como defeito do sistema antes de mexer no teste.'
          : 'Isole os dados e espere um sinal da tela. O resultado não pode mudar com a ordem.',
        explain(failureOf(rounds, id)),
      ),
    ),
    ...red
      .filter((id) => !defective.has(id))
      .map((id) =>
        reason(
          'falha-sem-defeito',
          [id],
          'Corrija o teste ou, se a regra com fonte diz o contrário do sistema, declare o defeito.',
          explain(rounds[0]?.tests.get(id)),
        ),
      ),
    ...green
      .filter((id) => defective.has(id))
      .map((id) =>
        reason(
          'defeito-nao-reproduz',
          [id],
          'O teste passou: retire o defeito do plano ou faça o teste conferir o esperado.',
        ),
      ),
  ]
  return { reasons, green: green.filter((id) => !defective.has(id)) }
}

export interface CaseProof {
  id: string
  attacks: Attack[]
  omitted: string[]
  /** Essential sabotages not tried here because another test accused them. */
  relies: string[]
}

/** Every sabotage of every call that some test accused. */
export const accusedIn = (proofs: CaseProof[]) =>
  new Set(
    proofs
      .flatMap(({ attacks }) => attacks)
      .filter(({ outcome }) => outcome.verdict === 'acusada')
      .map(({ sabotage }) => sabotageKey(sabotage)),
  )

function accepted(plan: Plan, id: string, name: string) {
  return plan.sabotagemAceita.some(
    ({ casos, sabotagens }) => casos.includes(id) && sabotagens.includes(name),
  )
}

/** Each passing test must be knocked down by at least one sabotage it can receive. */
function weakTest(plan: Plan, proof: CaseProof): Reason | undefined {
  const { id, attacks } = proof
  if (!attacks.length || attacks.some(({ outcome }) => outcome.verdict === 'acusada'))
    return undefined
  const open = attacks
    .filter(({ outcome }) => outcome.verdict !== 'sem-efeito')
    .filter(({ sabotage }) => !accepted(plan, id, sabotage.name))
  if (!open.length) return undefined
  const survivors = open.filter(({ outcome }) => outcome.verdict === 'sobreviveu')
  if (!survivors.length)
    return reason(
      'sabotagem-inconclusiva',
      [id],
      'Nenhuma sabotagem pôde ser medida. Veja tools/resultados/prova.json.',
      open[0]?.outcome.detail,
    )
  return reason(
    'teste-nao-acusa',
    [id],
    'O teste passa com o sistema quebrado. Confira o efeito (releia o dado) e não só a mensagem.',
    'sobreviveu: ' + survivors.map(({ sabotage }) => sabotage.name).join(', '),
  )
}

/** For critical cases, the write and every filled field must be accused by some test. */
function criticalGaps(plan: Plan, proofs: CaseProof[]) {
  const accused = accusedIn(proofs)
  const critical = new Set(
    plan.casos.filter((item) => item.risco === 'critico').map(({ id }) => id),
  )
  return proofs
    .filter(({ id }) => critical.has(id))
    .flatMap(({ id, attacks, omitted }) => {
      const missing = attacks
        .filter(({ sabotage, outcome }) => sabotage.essential && outcome.verdict !== 'sem-efeito')
        .filter(({ sabotage }) => !accused.has(sabotageKey(sabotage)))
        .filter(({ sabotage }) => !accepted(plan, id, sabotage.name))
        .map(({ sabotage }) => sabotage.name)
      const all = [...missing, ...omitted.filter((name) => !accepted(plan, id, name))]
      if (!all.length) return []
      return [
        reason(
          'critico-sem-deteccao',
          [id],
          'Acrescente a conferência do que foi gravado, ou aceite em "sabotagemAceita" com motivo.',
          'ninguém acusou: ' + all.join(', '),
        ),
      ]
    })
}

/** Name used in `sabotagemAceita` for a critical case that no sabotage can reach. */
const NONE = 'nenhuma'

/** A critical case that no sabotage could reach is not proved: only a written reason lets it pass. */
function judgeUnreachable(plan: Plan, ids: string[]) {
  const critical = new Set(
    plan.casos.filter(({ risco }) => risco === 'critico').map(({ id }) => id),
  )
  return ids
    .filter((id) => critical.has(id) && !accepted(plan, id, NONE))
    .map((id) =>
      reason(
        'critico-sem-prova',
        [id],
        `Nenhuma sabotagem alcançou este caso crítico. Confira o efeito por uma chamada da tela, inclua em QA_HOSTS_DE_TESTE a API de outro host ou aceite a sabotagem "${NONE}" com o motivo.`,
      ),
    )
}

/** What the author chose not to prove, always shown next to the verdict. */
export const acceptedBy = (plan: Plan, ids: string[]) =>
  plan.sabotagemAceita.flatMap(({ casos, sabotagens, motivo }) => {
    const shown = casos.filter((id) => ids.includes(id))
    return shown.length ? [`${shown.join(', ')} (${sabotagens.join(', ')}): ${motivo}`] : []
  })

/** Declared defects with the error seen, so that a broken locator does not pass for a defect. */
export const defectsSeen = (plan: Plan, first: Round | undefined, ids: string[]) =>
  plan.defeitos.flatMap(({ id, casos }) =>
    casos
      .filter((item) => ids.includes(item))
      .map((item) => `${id} ${item}: ${explain(first?.tests.get(item)) || 'sem erro'}`),
  )

/** A test that fails under the short deadline, without sabotage, proves nothing. */
export const judgeControl = (unreliable: Map<string, TestResult | undefined>) =>
  [...unreliable].map(([id, result]) =>
    reason(
      'falha-no-controle',
      [id],
      'O teste falha sem sabotagem quando repetido com prazo curto. Estabilize-o.',
      explain(result),
    ),
  )

/** Judge each test by its own sabotages. */
export const judgeTests = (plan: Plan, proofs: CaseProof[]) =>
  proofs.flatMap((proof) => weakTest(plan, proof) ?? [])

/** Judge what only the whole suite can answer: critical points that no test accused. */
export const judgeSuite = (plan: Plan, proofs: CaseProof[], unreachable: string[]) => [
  ...criticalGaps(plan, proofs),
  ...judgeUnreachable(plan, unreachable),
]
