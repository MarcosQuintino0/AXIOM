import { badge, code, esc, notice, pageHeader, table } from '../design/components.js'
import { type Automation, automations } from '../health.js'
import type { Props } from './props.js'
import { syncForm } from './shared.js'
import { noProjects, sheet, withKind } from './tests-parts.js'

const columns = [
  { label: 'Projeto' },
  { label: 'Tipo de teste', optional: true },
  { label: 'Branch', optional: true },
  { label: 'Commit da última execução', optional: true },
  { label: 'Leitura' },
]

function cells(item: Automation) {
  const { latest } = item
  return [
    code(item.project),
    withKind(item, `<span>${esc(item.kind.label)}</span>`),
    latest ? esc(latest.ref) : 'Desconhecida',
    latest ? code(latest.sha.slice(0, 8)) : 'Desconhecido',
    badge('source', latest ? 'read' : 'none'),
  ]
}

function projects(items: Automation[]) {
  return (
    sheet(table({ label: 'Repositórios', columns, rowsHtml: items.map(cells) })) +
    notice('idle', 'A AXIOM só lê estes projetos. Ela não dispara pipelines nem altera código.')
  )
}

/** Repositórios. */
export function repos(props: Props) {
  const items = automations(props.space)
  return (
    pageHeader({
      title: 'Repositórios',
      subtitle: 'De onde vêm as automações. Leitura de até 12 projetos do GitLab.',
      actionsHtml: syncForm(props),
    }) + (items.length ? projects(items) : noProjects())
  )
}
