import { href } from './design/html.js'
import type { Missions } from './missions/engine.js'
import { type Publication, Refusal } from './missions/model.js'
import { agentTeam, readClient, readEffort, teamOf } from './missions/team.js'

interface Call {
  desk: Missions
  form: URLSearchParams
  id: string
}
type Operation = (call: Call) => string

const field = (form: URLSearchParams, name: string) => form.get(name) ?? ''
const text = (form: URLSearchParams) => field(form, 'text').replaceAll('\r\n', '\n')
const attemptPage = (id: string, tab = 'run') => href('mission', { id, tab })
const publicationPage = ({ kind, attempt }: Publication) =>
  href(kind === 'note' ? 'mission-note' : 'mission-report', { id: attempt })

function expected(form: URLSearchParams) {
  const number = Number(field(form, 'expected'))
  if (!Number.isInteger(number) || number < 1)
    throw new Refusal('Atualize a página e tente de novo.')
  return number
}
/** `mode=agents` asks for real agents. Any other value is refused, never replaced. */
function chosenTeam(form: URLSearchParams) {
  const mode = field(form, 'mode')
  if (mode === 'agents') return agentTeam(readEffort(field(form, 'effort')))
  if (mode !== '') throw new Refusal('Escolha um modo de investigação da lista.')
  return teamOf(readEffort(field(form, 'effort')), {
    coordinator: readClient(field(form, 'coordinator')),
    executor: readClient(field(form, 'executor')),
    reviewer: readClient(field(form, 'reviewer')),
  })
}
function decision(form: URLSearchParams) {
  const value = field(form, 'decision')
  if (value !== 'keep' && value !== 'decide') throw new Refusal('Escolha uma das respostas.')
  return value
}

/** Change an attempt and go back to it. */
const control =
  (change: (desk: Missions, id: string) => void): Operation =>
  ({ desk, id }) => {
    change(desk, id)
    return attemptPage(id)
  }

const receive: Operation = ({ desk, id }) => {
  if (id !== 'one' && id !== 'batch') throw new Refusal('Escolha o que receber.')
  const [first] = desk.receive(id)
  return id === 'one' && first ? href('ticket', { id: first.id }) : href('activities')
}
const start: Operation = ({ desk, form, id }) =>
  attemptPage(desk.start(id, expected(form), chosenTeam(form)))
const startAll: Operation = ({ desk, form }) => {
  desk.startAll(chosenTeam(form))
  return href('missions')
}
const guide: Operation = ({ desk, form, id }) => {
  desk.guide(id, text(form))
  return attemptPage(id)
}
const answer: Operation = ({ desk, form, id }) => {
  desk.answer(id, decision(form))
  return attemptPage(id, 'plan')
}
const raise: Operation = ({ desk, form, id }) => {
  desk.raise(id, readClient(field(form, 'reviewer')))
  return attemptPage(id)
}
const edit: Operation = ({ desk, form, id }) => publicationPage(desk.edit(id, text(form)))
const approve: Operation = ({ desk, form, id }) =>
  publicationPage(desk.approve(id, field(form, 'digest'), field(form, 'lose') === '1'))
const install: Operation = ({ desk, id }) => {
  desk.install(id)
  return href('mission-report', { id })
}
const retest: Operation = ({ desk, form, id }) => attemptPage(desk.retest(id, expected(form)))

const operations: ReadonlyMap<string, Operation> = new Map<string, Operation>([
  ['mission-receive', receive],
  ['mission-start', start],
  ['mission-start-all', startAll],
  ['mission-pause', control((desk, id) => desk.pause(id))],
  ['mission-resume', control((desk, id) => desk.resume(id))],
  ['mission-cancel', control((desk, id) => desk.cancel(id))],
  ['mission-drop', control((desk, id) => desk.drop(id))],
  ['mission-guide', guide],
  ['mission-answer', answer],
  ['mission-raise', raise],
  ['mission-reviewed', control((desk, id) => desk.read(id))],
  ['mission-edit', edit],
  ['mission-approve', approve],
  ['mission-check', ({ desk, id }) => publicationPage(desk.check(id))],
  ['mission-install', install],
  ['mission-retest', retest],
])

/**
 * Apply one operation of the simulation and return the page to open. Only the names of this
 * closed list exist. The text of a form is data and never becomes a command.
 */
export function operateMission(desk: Missions, form: URLSearchParams) {
  return operations.get(field(form, 'op'))?.({ desk, form, id: field(form, 'id') })
}
