import {
  badge,
  empty,
  entry,
  href,
  linkButton,
  notice,
  pageHeader,
  panel,
  row,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { RecordView } from '../journal.js'
import { readable, sentence, unreadable, type Verdict, verdictOf } from './flow-record.js'
import type { Props } from './props.js'

interface Report {
  run: RecordView
  verdict: Verdict
}

/** Finished verdicts only, newest first. The damaged ones are counted apart. */
function finished({ space }: Props) {
  let damaged = 0
  const ready = space.journal.recent().flatMap((record): Report[] => {
    const verdict = verdictOf(space.status(record.id, record.state))
    if (!verdict) return []
    const run = readable(space.journal, record.id)
    if (!run) damaged++
    return run ? [{ run, verdict }] : []
  })
  return { ready, damaged }
}

function card({ run, verdict }: Report, main: boolean) {
  const address = href('flow', { id: run.id })
  const link = entry({
    href: address,
    title: run.title,
    detail: `${sentence(run, verdict)}\nChamado ${run.item} · ${when(run.time)}`,
  })
  const actions = row(
    linkButton({ href: address, label: 'Abrir parecer', kind: main ? 'primary' : 'secondary' }),
    linkButton({ href: href('download', { id: run.id }), label: 'Exportar', icon: 'down' }),
  )
  return `<div class="panel flow-report"><span class="flow-report-state">${badge('run', verdict)}</span>${link}${actions}</div>`
}

function list(reports: Report[]) {
  const failed = reports.findIndex((report) => report.verdict === 'failed')
  const main = Math.max(failed, 0)
  return (
    reports.map((report, position) => card(report, position === main)).join('') +
    '<p>Um parecer aprovado cobre só as verificações executadas, na versão informada.</p>'
  )
}

/** Relatórios: the verdicts that are ready to open and export. */
export function reports(props: Props) {
  const { ready, damaged } = finished(props)
  return (
    pageHeader({ title: 'Relatórios', subtitle: 'Pareceres concluídos, prontos para exportar' }) +
    (damaged
      ? notice(
          'warn',
          `${plural(damaged, 'parecer fora', 'pareceres fora')} da lista. ${unreadable}`,
        )
      : '') +
    (ready.length
      ? list(ready)
      : panel(
          'Pareceres',
          empty({
            title: 'Nenhum parecer concluído.',
            text: 'Execute o fluxo de um chamado até o fim para gerar o primeiro.',
            icon: 'doc',
            actionHtml: linkButton({
              href: href('activities'),
              label: 'Escolher um chamado',
              kind: 'primary',
            }),
          }),
        ))
  )
}
