import type { ChamadaDaTela } from '../../../../contracts/screen-measure.js'
import { type Audit, type Report, rows } from './metrics.js'
import type { NetRequest } from './netlog.js'
import { importersOf, type SourceMapArtifact, sourceParts, type TreeNode } from './sources.js'

/** A hint about where the time goes. It is a lead for a person, not a finding. */
export interface Lead {
  /** Estimated milliseconds it could save, only used to order the list. */
  impact: number
  text: string
}

export interface ImageArtifact {
  src: string
  displayedWidth: number
  displayedHeight: number
  naturalDimensions?: { width: number; height: number } | undefined
}

export interface CauseInput {
  report: Report
  requests: readonly NetRequest[]
  calls: readonly ChamadaDaTela[]
  maps: readonly SourceMapArtifact[]
  images: readonly ImageArtifact[]
  /** Download speed of the profile, to turn bytes into time. */
  kbps: number
}

const HEAVY_SOURCE = 40_000
export const kb = (bytes: number) => `${Math.round(bytes / 1024)} KB`

/** Last part of the address, which is how a person finds a published file. */
export function fileName(url: string): string {
  const path = URL.canParse(url) ? new URL(url).pathname : url
  return path.split('/').filter(Boolean).at(-1) ?? '/'
}

const transfer = (bytes: number, kbps: number) => Math.round((bytes * 8) / kbps)

const nodes = (input: CauseInput) =>
  (input.report.audits['script-treemap-data'] as Audit | undefined)?.details as
    { nodes?: TreeNode[] } | undefined

/** Libraries and product files that weigh in a script, with who imports each library. */
function heavySources(input: CauseInput): Lead[] {
  return (nodes(input)?.nodes ?? []).flatMap((script) =>
    sourceParts(script)
      .filter((part) => part.bytes >= HEAVY_SOURCE)
      .map((part) => {
        const by = part.library ? importersOf(part.name, input.maps).slice(0, 3) : []
        const who = by.length ? `, carregada por ${by.join(', ')}` : ''
        const kind = part.library ? `Biblioteca ${part.name}` : `Arquivo ${part.name}`
        return {
          impact: transfer(part.unused + part.bytes / 4, input.kbps),
          text: `${kind}: ${kb(part.bytes)} de código, ${kb(part.unused)} sem uso nesta tela (tamanhos sem compactação), em ${fileName(script.name)}${who}.`,
        }
      }),
  )
}

/** Published scripts with much unused code. */
function unusedCode(input: CauseInput): Lead[] {
  const audit = 'unused-javascript'
  const items = rows<{ url: string; totalBytes: number; wastedBytes: number }>(input.report, audit)
  const treemap = nodes(input)?.nodes ?? []
  return items
    .filter((item) => item.wastedBytes >= 30_000)
    .map((item) => {
      const mapped = treemap.find((node) => node.name === item.url)?.children?.length
      const share = Math.round((item.wastedBytes / item.totalBytes) * 100)
      const map = mapped ? '' : ' Sem mapa de código: só dá para apontar o arquivo publicado.'
      return {
        impact: transfer(item.wastedBytes, input.kbps),
        text: `${fileName(item.url)}: ${share}% do código não é usado (${kb(item.wastedBytes)} de ${kb(item.totalBytes)} transferidos).${map}`,
      }
    })
}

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

function longTasks(input: CauseInput): Lead[] {
  const byFile = new Map<string, { blocked: number; worst: Task }>()
  for (const task of rows<Task>(input.report, 'long-tasks')) {
    const total = byFile.get(task.url) ?? { blocked: 0, worst: task }
    total.blocked += Math.max(0, task.duration - 50)
    if (task.duration > total.worst.duration) total.worst = task
    byFile.set(task.url, total)
  }
  return [...byFile].map(([url, { blocked, worst }]) => ({
    impact: Math.round(blocked),
    text: `Tela travada: tarefas longas em ${url.startsWith('http') ? fileName(url) : 'código não identificado'} (${Math.round(blocked)} ms bloqueados, a maior com ${Math.round(worst.duration)} ms${after(input.calls, worst.startTime)}).`,
  }))
}

function oversizedImages(input: CauseInput): Lead[] {
  return input.images.flatMap((image) => {
    const natural = image.naturalDimensions
    const shown = image.displayedWidth * image.displayedHeight
    if (!natural || !shown || natural.width * natural.height < shown * 2) return []
    const request = input.requests.find((item) => item.url === image.src)
    if (!request || request.bytes < 20_000) return []
    const wasted = request.bytes * (1 - shown / (natural.width * natural.height))
    return [
      {
        impact: transfer(wasted, input.kbps),
        text: `Imagem ${fileName(image.src)}: arquivo de ${natural.width}x${natural.height} (${kb(request.bytes)}) mostrado em ${Math.round(image.displayedWidth)}x${Math.round(image.displayedHeight)}.`,
      },
    ]
  })
}

/** One lead per element, adding every time it moved. */
function shifts(input: CauseInput): Lead[] {
  const moved = new Map<string, number>()
  const items = rows<{ node?: { selector?: string }; score: number }>(input.report, 'layout-shifts')
  for (const item of items) {
    const element = item.node?.selector ?? 'elemento não identificado'
    moved.set(element, (moved.get(element) ?? 0) + item.score)
  }
  return [...moved]
    .filter(([, score]) => score >= 0.02)
    .map(([element, score]) => ({
      impact: Math.round(score * 2000),
      text: `Tela pulando: ${element} mudou de lugar (${score.toFixed(3).replace('.', ',')}).`,
    }))
}

function blocking(input: CauseInput): Lead[] {
  const items = rows<{ url: string; wastedMs: number; totalBytes: number }>(
    input.report,
    'render-blocking-insight',
  )
  return items
    .filter((item) => item.wastedMs >= 50)
    .map((item) => ({
      impact: Math.round(item.wastedMs),
      text: `${fileName(item.url)} (${kb(item.totalBytes)}) segura a primeira pintura por cerca de ${Math.round(item.wastedMs)} ms.`,
    }))
}

const duration = (call: ChamadaDaTela) => (call.fim_ms ?? call.inicio_ms) - call.inicio_ms
const address = (call: ChamadaDaTela) => `${call.metodo} ${call.caminho}${call.consulta}`

function queued(input: CauseInput): Lead[] {
  return input.calls
    .filter((call) => call.depois_de && duration(call) >= 50)
    .map((call) => ({
      impact: duration(call),
      text: `Possível fila: ${address(call)} (${duration(call)} ms) só começou quando ${call.depois_de} terminou.`,
    }))
}

function repeated(input: CauseInput): Lead[] {
  const groups = new Map<string, ChamadaDaTela[]>()
  for (const call of input.calls.filter((item) => item.tipo === 'dados' && item.vezes > 1))
    groups.set(address(call), [...(groups.get(address(call)) ?? []), call])
  return [...groups].map(([name, calls]) => ({
    impact: calls.slice(1).reduce((sum, call) => sum + duration(call), 0),
    text: `Chamada repetida: ${name} foi feita ${calls.length} vezes na mesma abertura.`,
  }))
}

const TEXT_TYPES = new Set(['Document', 'Script', 'Stylesheet', 'XHR', 'Fetch'])

function uncompressed(input: CauseInput): Lead[] {
  return input.requests
    .filter(
      (item) =>
        TEXT_TYPES.has(item.type) &&
        !item.cached &&
        item.bytes >= 20_000 &&
        !item.responseHeaders['content-encoding'],
    )
    .map((item) => ({
      impact: transfer(item.bytes * 0.7, input.kbps),
      text: `Sem compressão: ${fileName(item.url)} vem com ${kb(item.bytes)}.`,
    }))
}

const STATIC_TYPES = new Set(['Script', 'Stylesheet', 'Image', 'Font'])

/** Without a lifetime the browser asks for the file again on the next visit. */
function keptByBrowser(headers: Record<string, string>): boolean {
  const control = headers['cache-control'] ?? ''
  if (/no-store|no-cache/.test(control)) return false
  return /max-age=[1-9]\d{2,}|immutable/.test(control) || 'expires' in headers
}

function uncached(input: CauseInput): Lead[] {
  const files = input.requests.filter(
    (item) =>
      STATIC_TYPES.has(item.type) && item.bytes >= 10_000 && !keptByBrowser(item.responseHeaders),
  )
  if (!files.length) return []
  const bytes = files.reduce((sum, item) => sum + item.bytes, 0)
  const names = files.slice(0, 4).map((item) => fileName(item.url))
  return [
    {
      impact: transfer(bytes, input.kbps) / 2,
      text: `Sem prazo de guarda no navegador: ${files.length} arquivo(s), ${kb(bytes)}, entre eles ${names.join(', ')} (pesa no retorno).`,
    },
  ]
}

const FINDERS = [
  queued,
  repeated,
  longTasks,
  heavySources,
  unusedCode,
  oversizedImages,
  shifts,
  blocking,
  uncompressed,
  uncached,
]

/** Every lead of one visit, the biggest estimated gain first. */
export function findLeads(input: CauseInput): Lead[] {
  return FINDERS.flatMap((find) => find(input)).sort((a, b) => b.impact - a.impact)
}
