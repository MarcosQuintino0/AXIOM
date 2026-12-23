import { readFile, stat } from 'node:fs/promises'

import type { Achado, Comparacao, Tela } from '../../../contracts/performance.js'
import { insideFile } from './files.js'
import { median } from './numbers.js'
import { Fields, type Problems } from './shape.js'

export const screenSlots = ['antes', 'depois', 'ambiente_antes', 'ambiente_depois'] as const
export type ScreenSlot = (typeof screenSlots)[number]

/** An image embedded in the reports; `largura` is 0 when it could not be read. */
export interface ScreenImage {
  /** Data URI. */
  dados: string
  extensao: 'png' | 'jpg'
  largura: number
}

/** A recorded screen with its two prints: the page and the Network panel. */
export interface Screen {
  tela: Tela
  captura: ScreenImage
  rede: ScreenImage
}

export type Screens = Partial<Record<ScreenSlot, Screen>>

const imageLimit = 3 * 1024 * 1024
/** Recorded medians may be rounded to whole milliseconds. */
const medianTolerance = 0.5
const pngSignature = '89504e470d0a1a0a'
const jpegSignature = 'ffd8ff'

function embedded(data: Buffer): ScreenImage | null {
  const head = data.subarray(0, 8).toString('hex')
  const png = head === pngSignature && data.length >= 24
  if (!png && !head.startsWith(jpegSignature)) return null
  return {
    dados: `data:image/${png ? 'png' : 'jpeg'};base64,${data.toString('base64')}`,
    extensao: png ? 'png' : 'jpg',
    largura: png ? data.readUInt32BE(16) : 0,
  }
}

async function loadImage(
  folder: string,
  relative: string,
  where: string,
  problems: Problems,
): Promise<ScreenImage | null> {
  const file = await insideFile(folder, relative)
  if (file === null) {
    problems.add(where, `a imagem "${relative}" não existe dentro da pasta de evidências`)
    return null
  }
  const small = (await stat(file)).size <= imageLimit
  const image = small ? embedded(await readFile(file)) : null
  if (!image) problems.add(where, `"${relative}" precisa ser PNG ou JPEG de até 3 MB`)
  return image
}

function visit(fields: Fields): Tela['visitas'][number] {
  const found = {
    endereco: fields.text('endereco'),
    status: fields.number('status'),
    tempo_ms: fields.number('tempo_ms'),
  }
  if (found.status < 200 || found.status > 299)
    fields.problems.add(fields.where, 'a visita precisa ter respondido com sucesso (2xx)')
  if (found.tempo_ms < 0) fields.problems.add(fields.where, '"tempo_ms" não pode ser negativo')
  return found
}

function parseScreen(value: unknown, where: string, problems: Problems): Tela {
  const fields = new Fields(value, where, problems)
  const images = fields.child('imagens')
  return {
    formato: fields.choice('formato', ['performance-tela-v1']),
    id: fields.text('id'),
    nome: fields.text('nome'),
    ambiente: fields.text('ambiente'),
    local: fields.flag('local'),
    versao: fields.has('versao') ? fields.text('versao') : null,
    api: fields.text('api'),
    inicio: fields.text('inicio'),
    visitas: fields.children('visitas').map(visit),
    mediana_ms: fields.number('mediana_ms'),
    navegador: fields.text('navegador'),
    imagens: { tela: images.text('tela'), rede: images.text('rede') },
    visita_da_imagem: fields.number('visita_da_imagem'),
  }
}

function checkMeasures(screen: Tela, where: string, problems: Problems): void {
  if (!screen.visitas.length) {
    problems.add(where, 'a tela não tem nenhuma visita')
    return
  }
  const expected = median(screen.visitas.map((item) => item.tempo_ms))
  if (Math.abs(expected - screen.mediana_ms) > medianTolerance)
    problems.add(where, `"mediana_ms" é ${screen.mediana_ms}, mas as visitas dão ${expected}`)
  if (!screen.visitas[screen.visita_da_imagem])
    problems.add(where, '"visita_da_imagem" não aponta para uma visita')
}

interface Expected {
  folder: string
  achado: Achado
  comparison: Comparacao | null
  problems: Problems
}

/** A local screen must run the version that its slot claims to show. */
function checkVersion(context: Expected, slot: ScreenSlot, screen: Tela, where: string): void {
  const { comparison, problems } = context
  const shared = slot.startsWith('ambiente')
  if (shared === screen.local) {
    const expected = shared ? 'do ambiente compartilhado' : 'da cópia local'
    problems.add(where, `como "${slot}", a tela precisa ser ${expected}`)
  }
  if (!screen.local || !comparison) return
  const arm = slot.endsWith('depois') ? 'alterada' : 'original'
  if (screen.versao !== comparison[arm])
    problems.add(where, `como "${slot}", a tela local precisa da versão "${comparison[arm]}"`)
}

async function readScreen(context: Expected, id: string): Promise<Tela | null> {
  const { folder, achado, problems } = context
  const where = `telas/${id}/tela.json`
  const file = await insideFile(folder, where)
  if (file === null) {
    problems.add(achado.id, `a tela "${id}" não existe em telas/`)
    return null
  }
  let value: unknown
  try {
    value = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    problems.add(where, 'não é um JSON válido')
    return null
  }
  const before = problems.list.length
  const screen = parseScreen(value, where, problems)
  return problems.list.length > before ? null : screen
}

async function loadScreen(context: Expected, slot: ScreenSlot, id: string): Promise<Screen | null> {
  const { folder, achado, problems } = context
  const where = `telas/${id}/tela.json`
  const screen = await readScreen(context, id)
  if (!screen) return null
  if (screen.id !== id) problems.add(where, `o id dentro do arquivo não é "${id}"`)
  if (screen.api !== achado.api)
    problems.add(achado.id, `a tela "${id}" usa "${screen.api}", não "${achado.api}"`)
  checkMeasures(screen, where, problems)
  checkVersion(context, slot, screen, where)
  const captura = await loadImage(folder, screen.imagens.tela, where, problems)
  const rede = await loadImage(folder, screen.imagens.rede, where, problems)
  return captura && rede ? { tela: screen, captura, rede } : null
}

const DAY_MS = 86_400_000

/** Milliseconds of an ISO date or instant, or of a Unix time; null for any other value. */
function instantOf(value: string): number | null {
  if (/^\d{13}$/.test(value)) return Number(value)
  if (/^\d{10}$/.test(value)) return Number(value) * 1000
  const time = /^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(value)
    ? Date.parse(value)
    : Number.NaN
  return Number.isNaN(time) ? null : time
}

/**
 * Address called by a screen, without the origin, since each version may answer on another port.
 * Dates and cache busters move from one day to the next, so their values are left out, but the
 * length of the period stays: a longer one would not be the same call.
 */
export function calledPath(address: string): string {
  const url = URL.parse(address)
  if (!url) return address
  const values = [...url.searchParams].sort(([left], [right]) => (left < right ? -1 : 1))
  const instants = values.flatMap(([, value]) => instantOf(value) ?? [])
  const days = instants.length
    ? Math.round((Math.max(...instants) - Math.min(...instants)) / DAY_MS)
    : 0
  const shown = values.map(([name, value]) =>
    instantOf(value) === null ? `${name}=${value}` : `${name}=data`,
  )
  return `${url.pathname}?${shown.join('&')} (${days} dias)`
}

/** Before and after only compare when they are the same screen, call and place, in that order. */
function checkPair(context: Expected, before: Screen | undefined, after: Screen | undefined): void {
  if (!before || !after) return
  const called = ({ tela }: Screen) => calledPath(tela.visitas[0]?.endereco ?? '')
  const same =
    before.tela.nome === after.tela.nome &&
    before.tela.ambiente === after.tela.ambiente &&
    called(before) === called(after)
  const { achado, problems } = context
  const pair = `as telas "${before.tela.id}" e "${after.tela.id}"`
  if (!same)
    problems.add(
      achado.id,
      `${pair} precisam ser a mesma tela, no mesmo ambiente e com a mesma chamada (só datas podem mudar, mantendo o tamanho do período)`,
    )
  if (!before.tela.local && !(Date.parse(before.tela.inicio) < Date.parse(after.tela.inicio)))
    problems.add(achado.id, `${pair} estão fora de ordem: a de antes precisa ser mais antiga`)
}

/** Load and check every screen a finding cites. */
export async function loadScreens(context: Expected): Promise<Screens> {
  const found: Screens = {}
  for (const slot of screenSlots) {
    const id = context.achado.telas?.[slot]
    if (!id) continue
    const screen = await loadScreen(context, slot, id)
    if (screen) found[slot] = screen
  }
  checkPair(context, found.antes, found.depois)
  checkPair(context, found.ambiente_antes, found.ambiente_depois)
  return found
}
