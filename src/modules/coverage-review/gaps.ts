import type { CoverageGap, CoverageHypothesis, CoverageLedger } from '../../contracts/planning.js'
import type { schedule } from '../planning.js'
import { scenarioSignature } from '../scenario.js'
import type { CoverageSnapshot, EvidenceReader } from './snapshot.js'

export type Schedule = ReturnType<typeof schedule>
export type GapReporter = (
  kind: string,
  subject: string,
  rank: number,
  next: string,
  fields?: Partial<Omit<CoverageGap, 'kind' | 'subject' | 'next' | 'postponed' | 'decision'>>,
) => void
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
      flag(
        'untested-risk',
        risk.id,
        rank + 14,
        'Teste a condição de maior impacto com controle válido e uma variação que possa contrariar a expectativa.',
        { title: risk.title },
      )
    else if (['observed', 'blocked'].includes(risk.status))
      flag(
        'unchecked-risk',
        risk.id,
        rank + 12,
        'Confirme a precondição e acrescente uma asserção sobre o efeito observável, por outra via autorizada se necessário.',
        { runs: risk.runs },
      )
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
        flag(
          'single-path',
          risk.id,
          rank + 8,
          'Só uma preparação observada. Escolha outra entrada válida que passe por um ramo diferente e confira a mesma regra.',
          { title: risk.title },
        )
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
      flag(
        'unapproved-rule',
        rule.id,
        rank + 10,
        'Localize a fonte aplicável à versão ou demonstre por que a propriedade precisa valer.',
      )
    if (!stage.planned)
      flag(
        'unplanned-rule',
        rule.id,
        rank + 8,
        'Formule uma hipótese, uma explicação alternativa e a observação que distinguiria as duas.',
      )
    else if (!stage.attempted)
      flag(
        'untried-rule',
        rule.id,
        rank + 12,
        'Amostre uma classe de entrada ou estado de alto impacto e registre o vínculo do experimento.',
      )
    else if (!stage.verified && stage.approved)
      flag(
        'unchecked-rule',
        rule.id,
        rank + 9,
        'Associe a regra ao passo que verifica o efeito da operação em uma observação do produto.',
      )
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
    flag(
      'untried-hypothesis',
      hypothesis.id,
      rank + 7,
      'Execute a observação que distingue a hipótese da alternativa.',
      { rule, discriminator: hypothesis.discriminator },
    )
  }
  if (
    attempts.some((link) => link.checked.length) &&
    !view.contrast.has(hypothesis.id + '/' + rule)
  ) {
    flag(
      'missing-contrast',
      hypothesis.id,
      rank + 6,
      'Complete o par com um controle válido e um plano distinto que varie a condição discriminante.',
      {
        rule,
        discriminator: hypothesis.discriminator,
        runs: [...new Set(attempts.map((link) => link.run))],
      },
    )
  }
}

/** Check each rule in its own hypothesis, independently of attempts in other hypotheses. */
export function hypothesisGaps(ledger: CoverageLedger, view: CoverageSnapshot, flag: GapReporter) {
  for (const hypothesis of ledger.hypotheses) {
    for (const rule of hypothesis.rules) hypothesisGap(ledger, view, { hypothesis, rule }, flag)
  }
}
