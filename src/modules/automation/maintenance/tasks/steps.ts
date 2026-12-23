import type { MaintenanceContext } from '../model.js'
import type { MaintenanceItem } from '../reports.js'
import { compareText } from '../view.js'

/** Paths that can go inside double quotes in any shell without being interpreted. */
const SHELL_SAFE = /^[\p{L}\p{N} _./@-]+$/u
const MAX_SPECS = 10

export interface Step {
  do: string
  command: string | null
}

const step = (text: string, command: string | null = null): Step => ({ do: text, command })

function runner({ inventory }: MaintenanceContext) {
  return inventory.selection.profile === 'cypress' ? 'npx cypress run' : 'npx playwright test'
}

function rerun(context: MaintenanceContext, item: MaintenanceItem): Step {
  const specs = [...new Set(item.cases.map(({ spec }) => spec))].sort(compareText)
  if (!specs.length)
    return step('Nenhum caso está ligado a este item. Decida se falta um caso ou uma regra.')
  const safe = specs.length <= MAX_SPECS && specs.every((spec) => SHELL_SAFE.test(spec))
  if (!safe)
    return step(
      'Rode os casos afetados deste item. A lista completa está em retest.affected do relatório de impacto.',
    )
  const quoted = specs.map((spec) => '"' + spec + '"')
  const command =
    context.inventory.selection.profile === 'cypress'
      ? runner(context) + ' --spec "' + specs.join(',') + '"'
      : runner(context) + ' ' + quoted.join(' ')
  return step('Rode de novo os casos afetados.', command)
}

/** Ordered work for one item. `PEDIDO.json` stands for the request file used in this command. */
export function nextSteps(
  context: MaintenanceContext,
  item: MaintenanceItem,
  blockers: number,
): Step[] {
  const maintenance = 'qa automation maintenance '
  return [
    ...(item.questions.length
      ? [step('Responda às perguntas de "questions" antes de editar qualquer arquivo.')]
      : []),
    ...(blockers ? [step('Trate os bloqueios de "blockers". Editar não os dispensa.')] : []),
    step(
      'Confira a regra e o valor esperado contra a fonte de "sources". Nunca use a resposta observada como valor esperado.',
    ),
    step('Abra os arquivos de "files" na ordem e edite só a suíte de testes.'),
    rerun(context, item),
    step(
      'Informe a nova execução no pedido e confira as provas.',
      maintenance + 'proofs PEDIDO.json',
    ),
    step('Confira as comparações.', maintenance + 'comparisons PEDIDO.json'),
    step('Antes de pedir aceitação, rode a suíte completa.', runner(context)),
  ]
}
