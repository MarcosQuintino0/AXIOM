/** Comparisons that did not become a ticket, so that no result disappears from the report. */
import { stat } from 'node:fs/promises'

import { isRecord } from '../../../contracts/record.js'
import type { ComparacaoDeTela } from '../../../contracts/screen-compare.js'
import { insideFile } from './files.js'
import { savedIds } from './others.js'
import { readJson } from './read.js'
import {
  INCOMPLETE,
  loadScreenEvidence,
  OUTDATED,
  REHEARSAL,
  SCREEN_FOLDER,
} from './screen-evidence.js'
import { withheld } from './screen-reasons.js'
import { Problems } from './shape.js'

export interface ScreenAttempt {
  id: string
  /** Name a person recognizes. */
  tela: string
  /** Description of the tested version in the mission. */
  mudanca: string
  /** Null when the file no longer matches its visits: no number of it is shown. */
  situacao: ComparacaoDeTela['veredito']['situacao'] | null
  motivos: string[]
  /** An interrupted or outdated run that a newer one of the same change repeated. */
  repetida: boolean
  /** The findings file declared it replaced, so it must not be applied. */
  substituida?: boolean
}

export interface AttemptSource {
  folder: string
  versions: ReadonlySet<string>
  /** Description of each frontend version. */
  descricoes: ReadonlyMap<string, string>
  /** Screen names of the findings, by path of the screen. */
  telas: ReadonlyMap<string, string>
  k6: boolean
  /** Routes without load test of the comparisons that have a finding. */
  untested: ReadonlyMap<string, readonly string[]>
  /** Reason of each comparison declared in `substituidas`, by ID. */
  replaced: ReadonlyMap<string, string>
  mask: <Value>(value: Value) => Value
}

interface Loaded {
  attempt: ScreenAttempt
  /** Same change on the same screen judged by the same measure. */
  subject: string
  time: number
  replaceable: boolean
}

interface Identity {
  nome: string
  caminho: string
  alterada: string
  medida: string
  time: number
}

/** Read without any number, so it also works for a file that failed the check. */
async function identity(folder: string, id: string, kind = SCREEN_FOLDER): Promise<Identity> {
  const file = await insideFile(folder, `${kind}/${id}.json`)
  // An unreadable file is still listed by its ID; its problem was already told by the check.
  const value = file === null ? null : await readJson(file, id, new Problems())
  const field = (name: string) =>
    isRecord(value) && typeof value[name] === 'string' ? value[name] : ''
  return {
    nome: field('nome'),
    caminho: field('caminho'),
    alterada: field('alterada'),
    medida: field('medida_principal'),
    time: startOf(value) ?? (file === null ? 0 : (await stat(file)).mtimeMs),
  }
}

/** Start of the first pair, which survives a copy of the folder; undefined without a pair. */
function startOf(value: unknown): number | undefined {
  const pair: unknown = isRecord(value) && Array.isArray(value.pares) ? value.pares[0] : undefined
  const round = isRecord(pair) ? pair.original : undefined
  const time = isRecord(round) ? Date.parse(String(round.inicio)) : Number.NaN
  return Number.isNaN(time) ? undefined : time
}

/** "Distribuidora > extrato" is told as "Extrato", unless a finding names the screen. */
function screenName(source: AttemptSource, { nome, caminho }: Identity): string {
  const known = source.telas.get(caminho.split('?')[0]!)
  const last = nome.split('>').at(-1)?.trim() ?? ''
  return known ?? last.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
}

/** Why the numbers of a comparison cannot be shown. */
function refusal(problems: readonly string[]): { motivo: string; replaceable: boolean } {
  const told = [
    [INCOMPLETE, 'o teste não foi até o fim'],
    [REHEARSAL, 'foi só um ensaio rápido, que serve para descartar ideias e não vale como prova'],
    [
      OUTDATED,
      'o teste é de uma versão anterior da ferramenta, que não conferia a leitura da tela',
    ],
  ].find(([problem]) => problems.some((found) => found.endsWith(problem!)))
  return told
    ? { motivo: told[1]!, replaceable: true }
    : {
        motivo: 'os números não batem com as visitas gravadas ou são de outra missão',
        replaceable: false,
      }
}

type Evidence = Awaited<ReturnType<typeof loadScreenEvidence>>

/** Why a comparison did not become a ticket, whether or not its evidence could be read. */
function outcome(source: AttemptSource, id: string, loaded: Evidence, problems: string[]) {
  const failed = loaded ? null : refusal(problems)
  const untested = source.untested.get(id) ?? (source.k6 ? (loaded?.rotas ?? []) : [])
  const reasons = loaded ? withheld(loaded, untested) : [failed!.motivo]
  return {
    motivos: reasons.length ? reasons : ['comprovada, mas ainda sem chamado escrito'],
    replaceable: failed?.replaceable ?? false,
  }
}

/** A replaced comparison only tells why: its own result no longer stands. */
function replacedAttempt(
  source: AttemptSource,
  found: Identity,
  { id, motivo, inteira }: { id: string; motivo: string; inteira?: boolean },
): ScreenAttempt {
  const tested = source.descricoes.get(found.alterada) || found.alterada || id
  return source.mask({
    id,
    tela: screenName(source, found),
    mudanca: inteira ? 'tela e API juntas' : tested,
    situacao: null,
    motivos: [motivo],
    repetida: false,
    substituida: true,
  })
}

/** Whole screen measurements declared replaced, so that they are not silently gone. */
async function replacedWholes(source: AttemptSource): Promise<ScreenAttempt[]> {
  const ids = await savedIds(source.folder, 'comparacoes-conjuntas')
  const found: ScreenAttempt[] = []
  for (const id of ids) {
    const motivo = source.replaced.get(id)
    if (motivo === undefined) continue
    const who = await identity(source.folder, id, 'comparacoes-conjuntas')
    found.push(replacedAttempt(source, who, { id, motivo, inteira: true }))
  }
  return found
}

async function attempt(source: AttemptSource, id: string): Promise<Loaded> {
  const context = { folder: source.folder, versions: source.versions, problems: new Problems() }
  const evidence = await loadScreenEvidence(context, id)
  const found = await identity(source.folder, id)
  const { motivos, replaceable } = outcome(source, id, evidence, context.problems.list)
  const motivo = source.replaced.get(id)
  const standing = {
    attempt: source.mask({
      id,
      tela: screenName(source, found),
      mudanca: source.descricoes.get(found.alterada) || found.alterada || id,
      situacao: evidence?.comparison.veredito.situacao ?? null,
      motivos,
      repetida: false,
    }),
    subject: JSON.stringify([found.alterada, found.caminho.split('?')[0], found.medida]),
    time: found.time,
    replaceable,
  }
  if (motivo === undefined) return standing
  return {
    ...standing,
    attempt: replacedAttempt(source, found, { id, motivo }),
    replaceable: false,
  }
}

/** Every comparison of the mission that is not in `delivered`. */
export async function loadAttempts(
  source: AttemptSource,
  delivered: ReadonlySet<string>,
): Promise<ScreenAttempt[]> {
  const all: Loaded[] = []
  for (const id of await savedIds(source.folder, SCREEN_FOLDER)) all.push(await attempt(source, id))
  const repeated = ({ subject, time, replaceable, attempt: own }: Loaded) =>
    replaceable &&
    all.some(
      (other) => other.attempt.id !== own.id && other.subject === subject && other.time > time,
    )
  const own = all
    .filter((item) => !delivered.has(item.attempt.id))
    .map((item) => ({ ...item.attempt, repetida: repeated(item) }))
  return [...own, ...(await replacedWholes(source))]
}
