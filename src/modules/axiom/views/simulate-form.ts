import { form, textArea, textField } from '../design/components.js'
import type { Sample } from '../samples.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { chosenBy, knownTests, testPicker } from './simulate-tests.js'

interface Draft {
  title: string
  description: string
  criteria: string
  version: string
  tests: string[]
}

/** What fills the form: what the person had typed, or the chosen ready ticket. */
export function draftOf(
  space: Workspace,
  sample: Sample | undefined,
  typed: URLSearchParams | undefined,
): Draft {
  if (typed?.get('op') === 'arrive') {
    const text = (name: string) => typed.get(name) ?? ''
    return {
      title: text('title'),
      description: text('description'),
      criteria: text('criteria'),
      version: text('version'),
      tests: typed.getAll('test'),
    }
  }
  if (!sample) return { title: '', description: '', criteria: '', version: '', tests: [] }
  const { title, description, criteria, version, tests } = sample
  return {
    title,
    description,
    criteria: criteria.join('\n'),
    version,
    tests: chosenBy(knownTests(space), tests),
  }
}

const lines = { rows: 4, maxLength: 4000, required: false }

/** The simulated ticket, ready to be edited and put in the queue. */
export function arrivalForm({ space, key }: Props, draft: Draft, codes: string[]) {
  const body =
    textField({ name: 'title', label: 'Título', value: draft.title, required: true }) +
    textArea({ ...lines, name: 'description', label: 'Descrição', value: draft.description }) +
    textArea({
      ...lines,
      name: 'criteria',
      label: 'Critérios de aceitação',
      value: draft.criteria,
      maxLength: 6000,
      help: 'Um por linha. Até 12.',
    }) +
    textField({
      name: 'version',
      label: 'Versão entregue',
      value: draft.version,
      help: 'Pode ficar vazio. Sem versão, nenhum teste roda.',
    }) +
    testPicker(space, draft.tests, codes)
  return form({
    csrf: key,
    id: '',
    op: 'arrive',
    label: 'Colocar na fila',
    kind: 'primary',
    full: true,
    bodyHtml: body,
  })
}
