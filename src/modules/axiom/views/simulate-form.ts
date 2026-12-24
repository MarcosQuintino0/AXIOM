import { esc, form, textField } from '../design/components.js'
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
  if (typed?.get('op') === 'arrive')
    return {
      title: typed.get('title') ?? '',
      description: typed.get('description') ?? '',
      criteria: typed.get('criteria') ?? '',
      version: typed.get('version') ?? '',
      tests: typed.getAll('test'),
    }
  return {
    title: sample?.title ?? '',
    description: sample?.description ?? '',
    criteria: sample?.criteria.join('\n') ?? '',
    version: sample?.version ?? '',
    tests: chosenBy(knownTests(space), sample?.tests ?? []),
  }
}

/** Optional multi-line field. The shared `textArea` is always required. */
function area(name: string, label: string, value: string, max: number, help = '') {
  const note = help ? `<small>${esc(help)}</small>` : ''
  return `<label class="field"><span>${esc(label)}</span><textarea name="${name}" rows="4" maxlength="${max}">${esc(value)}</textarea>${note}</label>`
}

/** The simulated ticket, ready to be edited and put in the queue. */
export function arrivalForm({ space, key }: Props, draft: Draft, codes: string[]) {
  const body =
    textField({ name: 'title', label: 'Título', value: draft.title, required: true }) +
    area('description', 'Descrição', draft.description, 4000) +
    area('criteria', 'Critérios de aceitação', draft.criteria, 6000, 'Um por linha. Até 12.') +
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
