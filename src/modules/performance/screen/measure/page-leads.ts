import type { ChamadaDaTela } from '../../../../contracts/screen-measure.js'
import { type HotFunction, hotFunctions } from './hot.js'
import { type CauseInput, fileName, type Lead } from './lead.js'
import { rows } from './metrics.js'

/** A long task blocks only past this; less than it in one file is noise. */
const BLOCKING_LIMIT_MS = 50

/** A long task right after data arrives is usually the screen processing that answer. */
function after(calls: readonly ChamadaDaTela[], start: number): string {
  const call = calls.find(
    (item) =>
      item.tipo === 'dados' &&
      item.fim_ms !== null &&
      start >= item.fim_ms - 5 &&
      start - item.fim_ms <= 100,
  )
  return call ? `, logo depois da resposta de ${call.metodo} ${call.caminho}` : ''
}

interface Task {
  url: string
  duration: number
  startTime: number
}

interface Breakdown {
  urlIndex: number
  startTime: number
  scriptEvaluation?: number
  styleLayout?: number
  paintCompositeRender?: number
}

/** Start times of the tasks that are mostly the browser calculating layout and painting. */
function drawingTasks(input: CauseInput): Set<number> {
  // type rationale: the long tasks audit keeps the breakdown in `debugData`, read as optional.
  const details = input.report.audits['long-tasks']?.details as
    { debugData?: { tasks?: Breakdown[] } } | undefined
  const drawing = (details?.debugData?.tasks ?? []).filter(
    (task) =>
      (task.styleLayout ?? 0) + (task.paintCompositeRender ?? 0) > (task.scriptEvaluation ?? 0),
  )
  return new Set(drawing.map((task) => Math.round(task.startTime)))
}

const hotText = (hot: readonly HotFunction[]) =>
  hot.length
    ? ` Onde o processador mais ficou: ${hot
        .slice(0, 2)
        .map((item) => `${item.name} em ${item.file} (${item.ms} ms)`)
        .join('; ')}.`
    : ''

function taskText(input: CauseInput, url: string, worst: Task, drawing: boolean): string {
  const where = url.startsWith('http') ? fileName(url) : 'código não identificado'
  const detail = `a maior com ${Math.round(worst.duration)} ms${after(input.calls, worst.startTime)}`
  return drawing
    ? `o navegador calculando o desenho da página (estilo e layout; ${detail})`
    : `tarefas longas em ${where} (${detail})`
}

/** One lead per script, naming the product function when the profile and source map allow. */
export function longTasks(input: CauseInput): Lead[] {
  const drawing = drawingTasks(input)
  const groups = new Map<string, { blocked: number; worst: Task }>()
  for (const task of rows<Task>(input.report, 'long-tasks')) {
    const key = drawing.has(Math.round(task.startTime)) ? 'drawing' : task.url
    const total = groups.get(key) ?? { blocked: 0, worst: task }
    total.blocked += Math.max(0, task.duration - 50)
    if (task.duration > total.worst.duration) total.worst = task
    groups.set(key, total)
  }
  const hot = hotFunctions(input.profile ?? [], input.maps).filter((item) => item.ms >= 50)
  const sorted = [...groups].sort((a, b) => b[1].blocked - a[1].blocked)
  // The hot functions belong to the script that blocks the most.
  const script = sorted.find(([key]) => key !== 'drawing')?.[0]
  return sorted
    .filter(([, { blocked }]) => blocked >= BLOCKING_LIMIT_MS)
    .map(([key, { blocked, worst }]) => ({
      impact: Math.round(blocked),
      text: `Tela travada (${Math.round(blocked)} ms bloqueados): ${taskText(input, worst.url, worst, key === 'drawing')}.${key === script ? hotText(hot) : ''}`,
    }))
}

interface Shift {
  node?: { selector?: string }
  score: number
  subItems?: { items?: { cause?: string; extra?: { selector?: string } }[] }
}

const CAUSES: Readonly<Record<string, string>> = {
  'Media element lacking an explicit size': 'imagem sem largura e altura',
  'Unsized image element': 'imagem sem largura e altura',
  'Web font loaded': 'fonte que chegou depois',
  'Web font': 'fonte que chegou depois',
  'Injected iframe': 'quadro inserido depois',
}

/** Short selector that a person can search for: the last two steps of the path. */
export const short = (selector: string) => selector.split(' > ').slice(-2).join(' > ')

/** Causes the browser names, such as an image without size. */
function namedCauses(shift: Shift): string[] {
  return (shift.subItems?.items ?? []).flatMap(({ cause, extra }) => {
    if (!cause) return []
    const element = extra?.selector ? ` ${short(extra.selector)}` : ''
    return [`${CAUSES[cause] ?? cause}${element}`]
  })
}

function insertedCauses(input: CauseInput, element: string): string[] {
  const last = short(element).split(' > ').at(-1)!
  const inserted = (input.shifts ?? []).filter(
    (item) => item.inserted && short(item.moved).endsWith(last),
  )
  return [...new Set(inserted.map((item) => `${short(item.inserted)} inserido acima`))]
}

/** One lead per element, adding every time it moved and saying what caused it. */
export function shifts(input: CauseInput): Lead[] {
  const moved = new Map<string, { score: number; times: number; causes: Set<string> }>()
  for (const item of rows<Shift>(input.report, 'layout-shifts')) {
    const element = item.node?.selector ?? 'elemento não identificado'
    const total = moved.get(element) ?? { score: 0, times: 0, causes: new Set<string>() }
    total.score += item.score
    total.times++
    namedCauses(item).forEach((cause) => total.causes.add(cause))
    moved.set(element, total)
  }
  return [...moved]
    .filter(([, total]) => total.score >= 0.02)
    .map(([element, total]) => {
      const causes = [...new Set([...total.causes, ...insertedCauses(input, element)])]
      const times = total.times > 1 ? `, ${total.times} vezes` : ''
      const why = causes.length ? ` Causa: ${causes.slice(0, 3).join('; ')}.` : ''
      return {
        impact: Math.round(total.score * 2000),
        text: `Tela pulando: ${short(element)} mudou de lugar (${total.score.toFixed(3).replace('.', ',')}${times}).${why}`,
      }
    })
}
