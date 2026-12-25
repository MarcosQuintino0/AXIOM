import { badge, code, esc, facts, form, href, panel, row, steps } from '../design/components.js'
import type { RecordView } from '../journal.js'
import { version } from './flow-record.js'
import type { Props } from './props.js'

function plan(tests: string[]) {
  if (!tests.length) return '<p>A lista de testes deste chamado não está disponível.</p>'
  const items = tests.map((name) => `<li>${esc(name)}</li>`).join('')
  return `<h3>Testes planejados</h3><ol class="flow-plan">${items}</ol>`
}

function decision({ key }: Props, run: RecordView) {
  const act = { csrf: key, id: run.id }
  return row(
    form({ ...act, op: 'approve', label: 'Aprovar e testar', kind: 'primary', icon: 'play' }),
    form({ ...act, op: 'cancel', label: 'Cancelar', kind: 'danger' }),
  )
}

/** The plan is ready and nothing runs until the operator approves it. */
export function waitingScreen(props: Props, run: RecordView) {
  const { space } = props
  const where = space.profile.base
  const summary = facts([
    { name: 'Onde vão rodar', valueHtml: where ? code(where) : 'Endereço não informado' },
    { name: 'Versão', value: version(run) ?? 'não informada' },
    { name: 'Rodadas', value: 'Cada teste roda duas vezes' },
  ])
  const bar = steps({
    done: run.stages.length,
    href: (step) => href('flow', { id: run.id, step }),
  })
  return (
    `<section class="panel">${bar}</section>` +
    panel(
      'Plano pronto para sua aprovação',
      '<p>Nenhum teste roda antes da sua aprovação.</p>' +
        summary +
        plan(space.scope(run.item)?.tests ?? []) +
        decision(props, run),
      badge('run', 'waiting'),
    )
  )
}
