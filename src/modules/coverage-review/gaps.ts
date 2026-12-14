import type { CoverageGap, CoverageHypothesis, CoverageLedger } from '../../contracts/planning.js'
import type { schedule } from '../planning.js'
import { scenarioSignature } from '../scenario.js'
import type { CoverageSnapshot, EvidenceReader } from './snapshot.js'

export type Schedule = ReturnType<typeof schedule>
type GapInput = Omit<CoverageGap, 'postponed' | 'decision'> & { rank: number }
export type GapReporter = (gap: GapInput) => void
export const priority = { high: 3, medium: 2, low: 1 }

/** Report missing paths without counting unverified observations as behavioral coverage. */
export function riskGaps(
  cases: Schedule['cases'],
  view: CoverageSnapshot,
  getEvidence: EvidenceReader,
  flag: GapReporter,
) {
  for (const risk of cases) {
    const rank = priority[risk.priority] * 10
    if (!risk.runs.length)
      flag({
        kind: 'untested-risk',
        subject: risk.id,
        rank: rank + 14,
        next: 'Teste a condição de maior impacto com controle válido e uma variação que possa contrariar a expectativa.',
        title: risk.title,
      })
    else if (['observed', 'blocked'].includes(risk.status))
      flag({
        kind: 'unchecked-risk',
        subject: risk.id,
        rank: rank + 12,
        next: 'Confirme a precondição e acrescente uma asserção sobre o efeito observável, por outra via autorizada se necessário.',
        runs: risk.runs,
      })
    else if (
      risk.status === 'checked' &&
      !risk.flow &&
      !view.links.some((link) => risk.runs.includes(link.run) && link.checked.length)
    ) {
      const samples = new Set(
        (risk.evidence ?? []).map(({ run, step }) =>
          scenarioSignature(getEvidence(run).plan.steps, step),
        ),
      )
      if (samples.size === 1)
        flag({
          kind: 'single-path',
          subject: risk.id,
          rank: rank + 8,
          next: 'Só uma preparação observada. Escolha outra entrada válida que passe por um ramo diferente e confira a mesma regra.',
          title: risk.title,
        })
    }
  }
}

/** Identify the earliest missing link from a rule to its observed effect. */
export function ruleGaps(ledger: CoverageLedger, view: CoverageSnapshot, flag: GapReporter) {
  for (const [index, rule] of ledger.rules.entries()) {
    const stage = view.rules[index]
    if (!stage) continue
    const rank = priority[rule.priority] * 10
    if (!stage.approved)
      flag({
        kind: 'unapproved-rule',
        subject: rule.id,
        rank: rank + 10,
        next: 'Localize a fonte aplicável à versão ou demonstre por que a propriedade precisa valer.',
      })
    if (!stage.planned)
      flag({
        kind: 'unplanned-rule',
        subject: rule.id,
        rank: rank + 8,
        next: 'Formule uma hipótese, uma explicação alternativa e a observação que distinguiria as duas.',
      })
    else if (!stage.attempted)
      flag({
        kind: 'untried-rule',
        subject: rule.id,
        rank: rank + 12,
        next: 'Amostre uma classe de entrada ou estado de alto impacto e registre o vínculo do experimento.',
      })
    else if (!stage.verified && stage.approved)
      flag({
        kind: 'unchecked-rule',
        subject: rule.id,
        rank: rank + 9,
        next: 'Associe a regra ao passo que verifica o efeito da operação em uma observação do produto.',
      })
  }
}

function hypothesisGap(
  ledger: CoverageLedger,
  view: CoverageSnapshot,
  { hypothesis, rule }: { hypothesis: CoverageHypothesis; rule: string },
  flag: GapReporter,
) {
  const attempts = view.links.filter(
    (link) => link.hypothesis === hypothesis.id && link.rule === rule,
  )
  const rulePriority = ledger.rules.find((item) => item.id === rule)?.priority ?? 'medium'
  const rank = priority[rulePriority] * 10
  if (!attempts.length && view.rules.find((item) => item.id === rule)?.attempted) {
    flag({
      kind: 'untried-hypothesis',
      subject: hypothesis.id,
      rank: rank + 7,
      next: 'Execute a observação que distingue a hipótese da alternativa.',
      rule,
      discriminator: hypothesis.discriminator,
    })
  }
  if (
    attempts.some((link) => link.checked.length) &&
    !view.contrast.has(hypothesis.id + '/' + rule)
  ) {
    flag({
      kind: 'missing-contrast',
      subject: hypothesis.id,
      rank: rank + 6,
      next: 'Complete o par com um controle válido e um plano distinto que varie a condição discriminante.',
      rule,
      discriminator: hypothesis.discriminator,
      runs: [...new Set(attempts.map((link) => link.run))],
    })
  }
}

/** Check each rule in its own hypothesis, independently of attempts in other hypotheses. */
export function hypothesisGaps(ledger: CoverageLedger, view: CoverageSnapshot, flag: GapReporter) {
  for (const hypothesis of ledger.hypotheses) {
    for (const rule of hypothesis.rules) hypothesisGap(ledger, view, { hypothesis, rule }, flag)
  }
}
