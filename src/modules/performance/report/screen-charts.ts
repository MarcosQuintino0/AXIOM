import type { DivisaoDoTempo } from '../../../contracts/screen-measure.js'
import { esc } from './format.js'
import { fold, grid } from './panel-parts.js'
import type { ScreenEvidence } from './screen-evidence.js'
import { duration, visitNames } from './screen-words.js'

type Part = Exclude<keyof DivisaoDoTempo, 'total_ms'>

const parts: [Part, string, string][] = [
  ['esperando_servidor_ms', 'Esperando o servidor', 'servidor'],
  ['executando_e_desenhando_ms', 'Executando e desenhando a tela', 'executando'],
  ['baixando_arquivos_ms', 'Baixando arquivos', 'baixando'],
  ['outro_ms', 'Outro', 'outro'],
]

const width = (value: number, largest: number) =>
  `width:${((largest > 0 ? value / largest : 0) * 100).toFixed(2)}%`

function bar(label: string, split: DivisaoDoTempo, largest: number): string {
  const segments = parts
    .map(
      ([key, , name]) =>
        `<i class="parte ${name}" style="${width(split[key], largest)}" aria-hidden="true"></i>`,
    )
    .join('')
  return `<div class="barra-tempo"><span>${label}</span><span class="trilho">${segments}</span><strong>${esc(duration(split.total_ms))}</strong></div>`
}

function splitOfVisit({ split }: ScreenEvidence, visit: 'primeira' | 'retorno'): string {
  const [before, after] = [split.original[visit], split.alterada[visit]]
  if (!before || !after) return ''
  const largest = Math.max(before.total_ms, after.total_ms)
  const table = grid({
    label: `Onde foi o tempo, ${visitNames[visit]}`,
    head: ['Parte', 'Antes', 'Depois'],
    rows: parts.map(([key, name, tone]) => [
      `<i class="chave ${tone}" aria-hidden="true"></i>${name}`,
      duration(before[key]),
      duration(after[key]),
    ]),
    numeric: [1, 2],
    size: 'livre',
  })
  return `${bar('Antes', before, largest)}${bar('Depois', after, largest)}<div class="compacta">${table}</div>`
}

/** Direction of the total and the part that moved the most. */
function story({ split }: ScreenEvidence, visit: 'primeira' | 'retorno'): string {
  const [before, after] = [split.original[visit], split.alterada[visit]]
  if (!before || !after) return ''
  const moved = (key: Part) => Math.abs(after[key] - before[key])
  const [largest] = [...parts].sort(([left], [right]) => moved(right) - moved(left))
  return `${Math.sign(after.total_ms - before.total_ms)} ${largest![0]}`
}

/** Where the time of a typical visit went, before and after. */
export function timeSplit(evidence: ScreenEvidence): string {
  const first = splitOfVisit(evidence, 'primeira')
  const back = splitOfVisit(evidence, 'retorno')
  const same = story(evidence, 'primeira') === story(evidence, 'retorno')
  const closed = same ? fold('Ao voltar à tela: a mesma história', back) : ''
  const returned = back && (closed || `<h3>Ao voltar à tela</h3>${back}`)
  return `${first && `<h3>Na primeira visita</h3>${first}`}${returned}`
}
