import { money } from '../missions/money.js'
import type { InvestigationView, Step, TestRun, TestSpec } from './model.js'
import { comparison, stepText } from './specs.js'

/** What the test saw. An empty field was read, so it is not the same as a missing value. */
export const observedText = ({ kind, observed }: Pick<TestRun, 'kind' | 'observed'>) =>
  observed || (kind === 'different-value' ? 'campo vazio' : 'não informado')

/** Name that the page showed for a field. Without a record of it, the name in the test stays. */
const nameOf = ({ fields }: TestRun, id: string) =>
  fields.find((field) => field.id === id)?.label || id

const shownStep = (run: TestRun, step: Step) =>
  stepText(step.action === 'open' ? step : { ...step, field: nameOf(run, step.field) })

/** Says what went wrong. The title of the test says what should happen, which is the opposite. */
function headline(spec: TestSpec, run: TestRun) {
  const { truth } = run
  const rule = `(regra ${spec.rule.id})`
  if (run.kind !== 'different-value' && truth)
    return `${truth.subject}: esperado ${truth.expected}, obtido ${truth.observed} ${rule}`
  const name = nameOf(run, comparison(spec).field)
  return `${name}: esperado ${run.expected}, obtido ${observedText(run)} ${rule}`
}

/** Sale of a run. An older record does not have its data, and nothing is guessed. */
function saleText({ sale, data }: TestRun) {
  if (!data) return `Venda ${sale || 'não identificada'}. Os dados dela não foram guardados.`
  const parts = data.installments === 1 ? '1 parcela' : `${data.installments} parcelas`
  return `Venda ${sale}: ${money(data.cents)} em ${parts}, com a observação "${data.note}".`
}

const occurrence = (name: string, run: TestRun) =>
  `- ${name}: esperado ${run.expected}, obtido ${observedText(run)}. ${saleText(run)}`

/** Report of a proved product defect, made only of recorded values. Empty for any other cause. */
export function defectDraft({ id, failure, conclusion, checks }: InvestigationView): string {
  const repeat = checks.find((item) => item.check === 'repeat')?.run
  if (conclusion?.cause !== 'product' || !repeat) return ''
  const { spec, run, pipeline } = failure
  const { truth } = repeat
  return [
    headline(spec, repeat),
    '',
    'Antes de começar',
    `- Produto na versão ${repeat.version}, tela ${repeat.screen}, com a base de teste restaurada.`,
    `- ${saleText(repeat)}`,
    '',
    'Passos',
    ...spec.steps.map((step, index) => `${index + 1}. ${shownStep(repeat, step)}`),
    '',
    'Resultado',
    `Esperado: ${repeat.expected}`,
    `Obtido: ${observedText(repeat)}`,
    ...(truth
      ? [`${truth.subject}: pela regra ${truth.expected}, no produto ${truth.observed}`]
      : []),
    `Regra ${spec.rule.id}: ${spec.rule.text}`,
    '',
    'Execuções',
    occurrence(`Falha original, pipeline ${pipeline}`, run),
    occurrence(`Repetição, investigação ${id}`, repeat),
    '',
    `Teste: ${spec.title} (${spec.file})`,
    'Causa no código: não investigada.',
  ].join('\n')
}
