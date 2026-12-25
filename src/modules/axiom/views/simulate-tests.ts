import { esc, href, notice, textLink } from '../design/components.js'
import { testsClone } from '../samples.js'
import type { Workspace } from '../workspace.js'

/** Full test names of the newest run whose report was read, from the clone that runs them. */
export function knownTests(space: Workspace): string[] {
  const clone = testsClone(space.product?.repositories ?? [])
  const runs = space.snapshot.pipelines
    .filter((run) => !clone || run.project === clone.name)
    .toSorted((a, b) => b.updated.localeCompare(a.updated))
  for (const run of runs) {
    const tests = space.details.get(run)?.tests
    if (tests?.length) return [...new Set(tests.map((test) => test.name))]
  }
  return []
}

const matches = (name: string, code: string) => name.includes(`[${code}]`)

/** Test names checked by the codes of a ready ticket. */
export const chosenBy = (names: string[], codes: string[]) =>
  names.filter((name) => codes.some((code) => matches(name, code)))

const option = (name: string, checked: boolean) =>
  `<label class="choice"><input type="checkbox" name="test" value="${esc(name)}"${checked ? ' checked' : ''}><span>${esc(name)}</span></label>`

function unknown(codes: string[], reading: boolean) {
  const text = reading
    ? 'Os testes ainda estão sendo lidos. Abra a página de novo em alguns segundos.'
    : 'Os testes ainda não foram lidos. Abra a última execução dos testes e volte aqui.'
  const unusable = codes.length
    ? notice('warn', `Ainda não dá para usar os testes do cenário: ${codes.join(', ')}.`)
    : ''
  const runs = textLink({ href: href('runs'), label: 'Ver execuções', icon: 'arrow' })
  return notice('warn', text) + unusable + `<div>${runs}</div>`
}

/** Checkboxes of the automated tests, with the chosen ones first. */
export function testPicker(space: Workspace, checked: string[], codes: string[]) {
  const names = knownTests(space)
  const legend = '<legend>Testes que conferem este chamado</legend>'
  if (!names.length)
    return `<fieldset class="choices">${legend}${unknown(codes, space.details.loading)}</fieldset>`
  const absent = codes.filter((code) => !names.some((name) => matches(name, code)))
  const warning = absent.length
    ? notice('warn', `Não achamos nos testes lidos: ${absent.join(', ')}.`)
    : ''
  const wanted = new Set(checked)
  const ordered = names.toSorted((a, b) => Number(wanted.has(b)) - Number(wanted.has(a)))
  const options = ordered.map((name) => option(name, wanted.has(name))).join('')
  return `<fieldset class="choices">${legend}<small>Marque até 12 testes.</small>${warning}<div class="work-tests">${options}</div></fieldset>`
}
