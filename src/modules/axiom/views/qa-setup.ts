/** Choice of the board that feeds the QA queue, one question at a time. */
import {
  blockTitle,
  esc,
  mark,
  notice,
  selectField,
  surface,
  textField,
  v2Form,
} from '../design/components.js'
import { disclosure } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import type { Preview, Setup } from '../zoho/board-setup.js'
import type { QaQueue } from '../zoho/qa-queue.js'
import type { Props } from './props.js'

interface Place {
  csrf: string
  id: string
}
type Step<Name extends Setup['step']> = Extract<Setup, { step: Name }>

const step = (place: Place, op: string, label: string, bodyHtml: string) =>
  v2Form({ ...place, op, label, kind: 'primary', bodyHtml: `<div class="stack">${bodyHtml}</div>` })
const cancel = (place: Place) =>
  v2Form({ ...place, op: 'zoho-board-cancel', label: 'Cancelar', kind: 'link' })
const cut = (partial: boolean) =>
  partial ? notice('warn', 'A lista do Zoho é maior do que esta. Alguns itens podem faltar.') : ''

const teamStep = (place: Place, { teams }: Step<'team'>) =>
  step(
    place,
    'zoho-board-team',
    'Continuar',
    selectField({
      name: 'team',
      label: 'Equipe',
      options: teams.map(({ id, name }) => ({ value: id, label: name })),
      selected: '',
    }),
  )

const projectStep = (place: Place, { team, projects }: Step<'project'>) =>
  `<p>Equipe: <strong>${esc(team.name)}</strong></p>${cut(projects.partial)}` +
  step(
    place,
    'zoho-board-project',
    'Localizar quadro',
    selectField({
      name: 'project',
      label: 'Projeto com quadro Kanban',
      options: projects.items.map(({ id, name }) => ({ value: id, label: name })),
      selected: '',
    }) +
      textField({
        name: 'item',
        label: 'Número de um chamado que está no quadro',
        value: '',
        required: true,
        help: 'Exemplo: 128 ou I128. O Zoho não lista o quadro Kanban, por isso a AXIOM o localiza por um chamado.',
      }),
  )

function preview(place: Place, { board, reading, confirmation }: Preview) {
  const row = (name: string, column: 'backlog' | 'active') => {
    const tickets = reading.tickets.filter((ticket) => ticket.column === column)
    const sample = tickets
      .slice(0, 3)
      .map((ticket) => `<li>${esc(ticket.code)} · ${esc(ticket.title)}</li>`)
      .join('')
    const rest = tickets.length > 3 ? `<li>e mais ${tickets.length - 3}</li>` : ''
    return `<div><strong>${esc(name)}</strong><small>${plural(tickets.length, 'chamado', 'chamados')}, ${tickets.filter((ticket) => !ticket.owners.length).length} sem responsável</small>${sample && `<ul>${sample}${rest}</ul>`}</div>`
  }
  const save = v2Form({
    ...place,
    op: 'zoho-board-save',
    fields: { confirmation },
    label: 'Salvar Fila de QA',
    icon: 'check',
    kind: 'primary',
  })
  return `<div class="v2-qa-preview" role="group" aria-label="Prévia">${row(board.backlog.name, 'backlog')}${row(board.active.name, 'active')}</div>${cut(reading.partial)}<p>Só entram chamados destas duas situações deste quadro, com ou sem responsável.</p>${save}`
}

function columnsStep(place: Place, setup: Step<'columns'>) {
  const { team, project, found, preview: ready } = setup
  const select = (name: 'backlog' | 'active', label: string) =>
    selectField({
      name,
      label,
      selected: setup[name],
      options: [
        { value: '', label: 'Escolha uma situação', disabled: true },
        ...found.statuses.items.map((status) => ({ value: status.id, label: status.name })),
      ].map((option) => (option.value || setup[name] ? option : { ...option, disabled: false })),
    })
  const form = step(
    place,
    'zoho-board-columns',
    ready ? 'Refazer prévia' : 'Ver prévia',
    select('backlog', 'Coluna da esquerda, que espera o QA') +
      select('active', 'Coluna da direita, em teste') +
      textField({
        name: 'workspace',
        label: 'Nome do workspace no endereço do Zoho (opcional)',
        value: team.workspace,
        help: 'É o que aparece depois de sprints.zoho.com/workspace/. Sem ele, os códigos não viram links.',
      }),
  )
  const about = `<p>${esc(team.name)} · <strong>${esc(project.name)}</strong></p>${cut(found.statuses.partial)}`
  if (!ready) return about + form
  return (
    about +
    preview(place, ready) +
    disclosure({ id: 'fila-colunas', label: 'Trocar as colunas', kind: 'more' }, form)
  )
}

function current(place: Place, setup: Setup) {
  if (setup.step === 'team') return teamStep(place, setup)
  return setup.step === 'project' ? projectStep(place, setup) : columnsStep(place, setup)
}

/** What is saved now, without any identifier of Zoho. */
function saved({ board, reading, problem }: QaQueue) {
  if (!board)
    return `<p>Escolha de onde vêm os chamados: a equipe, o projeto e as duas colunas da homologação. Nada é alterado no Zoho.</p>`
  const read = reading
    ? `Última leitura da fila: ${when(reading.readAt)}.`
    : 'A fila ainda não foi lida.'
  return `<p><strong>${esc(board.project.name)}</strong>, equipe ${esc(board.team.name)}. Colunas: ${esc(board.backlog.name)} e ${esc(board.active.name)}.</p><p class="v2-fine">${esc(read)}</p>${problem ? notice('warn', problem) : ''}`
}

const steps = { team: 'Passo 1 de 3', project: 'Passo 2 de 3', columns: 'Passo 3 de 3' }

function situation({ setup, board }: QaQueue) {
  if (setup) return mark('idle', 'circle-dot', steps[setup.step])
  return board
    ? mark('pass', 'check', 'Configurada')
    : mark('warn', 'circle-help', 'Falta configurar')
}

/** The saved board and the way to choose one. */
function idle(place: Place, queue: QaQueue) {
  const { board, problem } = queue
  const begin = v2Form({
    ...place,
    op: 'zoho-board-start',
    label: board ? 'Trocar quadro ou colunas' : 'Configurar a fila',
    icon: 'folder-kanban',
    kind: board ? 'outline' : 'primary',
  })
  return saved(queue) + (!board && problem ? notice('warn', problem) : '') + begin
}

/** Panel of the integrations page. It only appears when there is a link to read with. */
export function queuePanel({ space, key }: Props) {
  const { queue, zoho, product, zohoPending } = space
  if (!queue || !zoho || !product || zohoPending) return ''
  const { state } = zoho.status()
  if (state === 'off' || state === 'error') return ''
  const place = { csrf: key, id: product.id }
  const { setup } = queue
  const body = setup ? current(place, setup) + cancel(place) : idle(place, queue)
  return `<div id="fila-qa">${surface(`${blockTitle('folder-kanban', 'Fila de QA', situation(queue))}<div class="stack">${body}</div>`)}</div>`
}
