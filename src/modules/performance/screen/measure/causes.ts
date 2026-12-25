import { queued, repeated } from './chain-leads.js'
import { type CauseInput, fileName, kb, type Lead } from './lead.js'
import { rows } from './metrics.js'
import { longTasks, shifts } from './page-leads.js'
import { importersOf, sourceParts, type TreeNode } from './sources.js'

export { type CauseInput, type ImageArtifact, kb, type Lead } from './lead.js'

const HEAVY_SOURCE = 40_000
/** Below this a render-blocking file is not worth a person's time. */
const BLOCKING_MIN_BYTES = 5_000
/** Runtime that the product cannot trim: knowing its size leads to no action. */
const RUNTIMES = new Set([
  'react',
  'react-dom',
  'scheduler',
  'react-router',
  'vue',
  '@vue/runtime-core',
  '@vue/runtime-dom',
  '@angular/core',
  '@angular/common',
  'svelte',
  'preact',
])
export const MAX_LEADS = 8

const transfer = (bytes: number, kbps: number) => Math.round((bytes * 8) / kbps)

const nodes = (input: CauseInput) =>
  // type rationale: the treemap audit writes its scripts in `nodes`, read as optional.
  input.report.audits['script-treemap-data']?.details as { nodes?: TreeNode[] } | undefined

/** Libraries and product files that weigh in a script, with who imports each library. */
function heavySources(input: CauseInput): Lead[] {
  return (nodes(input)?.nodes ?? []).flatMap((script) =>
    sourceParts(script)
      .filter((part) => part.bytes >= HEAVY_SOURCE && !RUNTIMES.has(part.name))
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

function blocking(input: CauseInput): Lead[] {
  const items = rows<{ url: string; wastedMs: number; totalBytes: number }>(
    input.report,
    'render-blocking-insight',
  )
  return items
    .filter((item) => item.wastedMs >= 50 && item.totalBytes >= BLOCKING_MIN_BYTES)
    .map((item) => ({
      impact: Math.round(item.wastedMs),
      text: `${fileName(item.url)} (${kb(item.totalBytes)}) segura a primeira pintura por cerca de ${Math.round(item.wastedMs)} ms.`,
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

/** Leads of one visit, the biggest estimated gain first. */
export function findLeads(input: CauseInput): Lead[] {
  return FINDERS.flatMap((find) => find(input)).sort((a, b) => b.impact - a.impact)
}
