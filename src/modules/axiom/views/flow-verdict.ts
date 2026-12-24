import {
  badge,
  banner,
  compare,
  entry,
  esc,
  facts,
  form,
  href,
  notice,
  panel,
  prose,
  split,
  statusOf,
  steps,
  textArea,
  textLink,
} from '../design/components.js'
import { type Check, checks } from '../evidence.js'
import { plural } from '../format.js'
import type { RecordView } from '../journal.js'
import { coverage, sentence, type Verdict, version } from './flow-record.js'
import type { Props } from './props.js'

function draft({ key }: Props, run: RecordView) {
  const lines = run.stages[7]?.lines ?? []
  const field = textArea({
    name: 'note',
    label: 'Comentário',
    value: run.note || lines.slice(0, -1).join('\n').slice(0, 4000),
    rows: 12,
    maxLength: 4000,
    help: 'O texto fica neste computador. Revise antes de compartilhar.',
  })
  return panel(
    'Comentário para o Zoho',
    form({
      csrf: key,
      id: run.id,
      op: 'note',
      label: 'Salvar rascunho local',
      kind: 'primary',
      full: true,
      bodyHtml: field,
    }) + (run.note ? '<small>Rascunho salvo</small>' : ''),
  )
}

function reproduction(check: Check) {
  if (!check.steps.length) return '<p>Passos não registrados.</p>'
  const items = check.steps.map((step) => `<li>${esc(step)}</li>`).join('')
  return `<h3>Como reproduzir</h3><ol class="flow-repro">${items}</ol>`
}

function suggestion(run: RecordView, check: Check) {
  const start = `Teste de regressão sugerido: repetir os passos de "${check.name}" `
  const line = run.stages[7]?.lines.find((text) => text.startsWith(start))
  return line ? notice('idle', line, { icon: 'check' }) : ''
}

/** A check that did not pass: readings, how to reproduce and the recorded suggestion. */
function finding(run: RecordView, check: Check) {
  const readings =
    check.status === 'failed'
      ? compare(check.expected, check.actual, check.repeat)
      : facts([
          { name: 'Esperado', value: check.expected },
          { name: 'Observado', value: check.actual },
          { name: 'Repetição', value: check.repeat },
        ])
  return panel(
    check.name,
    readings + reproduction(check) + suggestion(run, check),
    badge('check', check.status),
  )
}

function passedLine(check: Check) {
  const read =
    check.actual === check.repeat
      ? `observado ${check.actual} nas duas leituras`
      : `observado ${check.actual}, repetição ${check.repeat}`
  return entry({
    title: check.name,
    detail: `Esperado ${check.expected}, ${read}`,
    asideHtml: badge('check', check.status),
  })
}

const recorded = (run: RecordView, position: number, title: string) => {
  const stage = run.stages[position]
  return stage ? panel(title, prose(stage.lines)) : ''
}

/** The recorded verdict. The text opens by itself when it holds something not shown above. */
function record(run: RecordView) {
  const [verdict = '', ...lines] = run.stages[7]?.lines ?? []
  if (!verdict) return ''
  const open =
    !checks(run) || advice(run) !== 'Nenhuma' || consistency(run) !== 'Sem falhas' ? ' open' : ''
  return panel(
    'Parecer registrado',
    prose([verdict]) +
      `<details${open}><summary>Texto completo do registro</summary>${prose(lines)}</details>`,
  )
}

/** Findings first, then what passed. Unreadable records keep their recorded text. */
function evidence(run: RecordView) {
  const list = checks(run)
  if (!list)
    return recorded(run, 4, 'Registro da execução') + recorded(run, 5, 'Registro da reprodução')
  const open = (status: Check['status']) => list.filter((check) => check.status === status)
  const passed = open('passed')
  return (
    [...open('failed'), ...open('unknown')].map((check) => finding(run, check)).join('') +
    (passed.length
      ? panel('Verificações que passaram', `<div>${passed.map(passedLine).join('')}</div>`)
      : '')
  )
}

function consistency(run: RecordView) {
  const lines = run.stages[6]?.lines ?? []
  if (lines[0] !== 'Conferência determinística de consistência dos registros:')
    return 'Ver registro'
  if (lines[1] === 'Nenhuma inconsistência encontrada.') return 'Sem falhas'
  return plural(lines.length - 1, 'pendência', 'pendências')
}

function advice(run: RecordView) {
  const prefix = 'Sugestão de IA (não é evidência): '
  const line = run.stages[7]?.lines.find((text) => text.startsWith(prefix))
  if (!line) return 'Ver registro'
  return line === prefix + 'nenhuma sugestão registrada.' ? 'Nenhuma' : 'Registrada, não é prova'
}

function scope(run: RecordView) {
  const value = version(run)
  const named = value && value !== 'não informada'
  const total = checks(run)?.length
  const what = total
    ? plural(total, 'verificação executada', 'verificações executadas')
    : 'o que está no registro'
  const where = named ? `a versão ${value} e para ${what}` : `${what}, sem versão informada`
  return `Vale para ${where}. Não comprova os demais comportamentos do produto.`
}

function limits(run: RecordView) {
  return panel(
    'Limites deste parecer',
    `<p>${esc(scope(run))}</p>` +
      facts([
        { name: 'Registros', value: consistency(run) },
        { name: 'Sugestão de IA', value: advice(run) },
      ]) +
      textLink({ href: href('flow', { id: run.id, step: 6 }), label: 'Ver revisão →' }),
  )
}

/** The finished flow: result first, evidence next, draft and limits aside. */
export function verdictScreen(props: Props, run: RecordView, verdict: Verdict) {
  const { label, tone, icon } = statusOf('run', verdict)
  const text = sentence(run, verdict) + (verdict === 'passed' ? ' ' + coverage(run) : '')
  const bar = steps({
    done: run.stages.length,
    selected: 7,
    href: (step) => href('flow', { id: run.id, step }),
  })
  return (
    banner(tone, label, text, { icon }) +
    `<div class="panel">${bar}</div>` +
    split(evidence(run), (run.stages.length === 8 ? draft(props, run) : '') + limits(run)) +
    record(run)
  )
}
