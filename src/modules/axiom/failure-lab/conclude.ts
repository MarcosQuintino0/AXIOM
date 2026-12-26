import type {
  Cause,
  CheckResult,
  Conclusion,
  Correction,
  Diagnosis,
  FailureRecord,
  TestRun,
} from './model.js'

interface Records {
  failure: FailureRecord
  checks: CheckResult[]
  diagnosis: Diagnosis
  correction: Correction | undefined
}
type Finding = Omit<Conclusion, 'agrees'>

const inconclusive = (text: string, basis: string[]): Finding => ({
  cause: 'inconclusive',
  text,
  basis,
})
const seen = (label: string, run: TestRun) =>
  `${label}: esperado ${run.expected}, obtido ${run.observed}`
const truthLine = ({ truth }: TestRun) =>
  truth
    ? [`${truth.subject}: pela regra ${truth.expected}, no produto ${truth.observed}`]
    : ['Registros do produto não consultados']

function environment(runs: string[]): Finding {
  const text = 'O teste não avaliou o produto. O ambiente falhou nas duas execuções.'
  return { cause: 'environment', text, basis: runs }
}

/** The product is right, so only a copy that passed proves that the test was the problem. */
function fromCorrection(correction: Correction | undefined, basis: string[]): Finding {
  if (correction?.state === 'validated') {
    const text =
      'O teste estava desatualizado. O produto respeita a regra, e a cópia corrigida passou com dados novos.'
    const copies = correction.runs.map((run, index) => seen(`Cópia, ${index + 1}ª execução`, run))
    const control = correction.control
      ? [seen('Cópia sem a ação principal', correction.control)]
      : []
    return { cause: 'automation', text, basis: [...basis, ...copies, ...control] }
  }
  const reason = correction ? correction.reason : 'Nenhuma mudança no teste foi proposta.'
  return inconclusive(
    `O produto respeita a regra nos registros, mas a causa no teste não foi comprovada. ${reason}`,
    basis,
  )
}

/** Cause that the records support. The opinion of the agent has no weight here. */
function finding({ failure, checks, correction }: Records): Finding {
  const repeat = checks.find((item) => item.check === 'repeat')?.run
  if (!repeat) return inconclusive('O teste original não foi repetido.', [])
  const runs = [seen('Falha original', failure.run), seen('Repetição', repeat)]
  const broken = [failure.run, repeat].filter((run) => run.kind === 'environment').length
  if (broken === 2) return environment(runs)
  if (broken === 1)
    return inconclusive('O ambiente falhou em uma das execuções. Elas não são comparáveis.', runs)
  if (repeat.status === 'passed')
    return inconclusive('A falha não se repetiu com dados novos.', runs)
  const basis = [...runs, ...truthLine(repeat)]
  if (!repeat.truth)
    return inconclusive('O teste parou antes da comparação. A regra não foi avaliada.', basis)
  if (repeat.truth.matches) return fromCorrection(correction, basis)
  // The first failure must show the same defect. Otherwise there are two different facts.
  if (failure.run.truth?.matches !== false)
    return inconclusive('Os registros do produto mudaram entre as duas execuções.', basis)
  const text = 'O produto contraria a regra nos próprios registros, nas duas execuções.'
  return { cause: 'product', text, basis }
}

/** Conclude from the records and say whether the agent reached the same cause. */
export function conclude(records: Records): Conclusion {
  const found = finding(records)
  return { ...found, agrees: found.cause === records.diagnosis.cause }
}

/** Short names of the causes, for screens and logs. */
export const causeLabels: Readonly<Record<Cause, string>> = {
  automation: 'Falha da automação',
  product: 'Defeito do produto',
  environment: 'Falha de ambiente',
  inconclusive: 'Inconclusivo',
}
