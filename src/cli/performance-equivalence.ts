import { resolve } from 'node:path'

import { read } from '../core/persistence/json.js'
import {
  BASELINE_VERSION,
  bindObservedFields,
  callsLiteralRead,
  checkRequiredFields,
  inspectPerformanceMission,
  type LoadedPerformanceMission,
  missionIdentity,
  parseProbeFile,
  type ProbeFile,
} from '../modules/performance/index.js'

const UNAVAILABLE =
  'Vínculo indisponível: não há autoridade vigente que sustente o campo exigido. Confira a concessão, a data de hoje em UTC e a revisão da regra.'

/** Fixed texts: a refusal never repeats rules, fields, paths or identities. */
const REFUSED = {
  mission: 'Missão recusada. Use "qa performance conferir" para ver os motivos.',
  identity: 'Não foi possível identificar a versão original da missão.',
  original: 'Com --vinculo, a versão original precisa ser a "original" da missão.',
  requests: 'O arquivo de --equivalencia não pôde ser lido ou é inválido.',
  api: 'Com --vinculo, --api precisa ser um GET de caminho fixo, chamado com o mesmo caminho no arquivo de --equivalencia.',
  rejected:
    'Vínculo recusado: o arquivo é inválido ou não corresponde a esta missão, entrega, critério e operação.',
  unavailable: UNAVAILABLE,
  unsupported: UNAVAILABLE,
  hidden:
    'Comparação recusada: "ignorar" exclui um campo de resposta exigido por critério aprovado. Retire a exclusão antes de comparar.',
  hiddenSet:
    'Comparação recusada: "ignorar" exclui campo de resposta exigido por critério aprovado. Para saber quais posições retirar, use "qa performance sugerir-exclusoes" com os mesmos --missao, --api, --equivalencia e --vinculo.',
  notGranted:
    'Sugestão recusada: este vínculo não concede a revisão das exclusões. Ela exige um vínculo de schema 2.',
} as const

/** Run a step whose own error could repeat private content. */
function guarded<T>(reason: keyof typeof REFUSED, step: () => T): T {
  try {
    return step()
  } catch {
    throw new Error(REFUSED[reason])
  }
}

export interface LinkInput {
  api: string
  original: string
  equivalencia: string
  vinculo: string
}

interface CheckedLink {
  file: ProbeFile
  /** Schema of the link: 1 names one criterion, 2 covers every required field of the operation. */
  schema: 1 | 2
  /** Positions in `ignorar`, counted from 1, that hide a required field. */
  hiding: number[]
}

/** Read the requests file once and check it against every field that the link requires. */
async function checkLink(
  loaded: LoadedPerformanceMission,
  { api, original, equivalencia, vinculo }: LinkInput,
): Promise<CheckedLink> {
  if (original !== BASELINE_VERSION) throw new Error(REFUSED.original)
  const file = guarded('requests', () => parseProbeFile(read(resolve(loaded.cwd, equivalencia))))
  // targetUrl appends the request to the base. Its path must not land inside a query or fragment.
  if (/[?#]/.test(loaded.mission.api.endereco) || !callsLiteralRead(file, api)) {
    throw new Error(REFUSED.api)
  }
  const identity = guarded('identity', () => missionIdentity(loaded))
  // Loaded on demand: a comparison without a link never touches the product map.
  const { requiredResponseFields } = await import('../modules/product-map/index.js')
  const expected = { ...identity, product: loaded.mission.produto, api }
  const required = await requiredResponseFields(loaded.cwd, vinculo, expected)
  if (required.status !== 'approved') throw new Error(REFUSED[required.status])
  const result = checkRequiredFields(file, required.fields)
  if (result.status !== 'checked') throw new Error(REFUSED[result.status])
  if (required.schema === 2 && !result.hiding.length) bindObservedFields(file, api, required.fields)
  return { file, schema: required.schema, hiding: result.hiding }
}

async function acceptedLink(
  loaded: LoadedPerformanceMission,
  input: LinkInput,
): Promise<CheckedLink> {
  const link = await checkLink(loaded, input)
  if (link.hiding.length) throw new Error(REFUSED[link.schema === 1 ? 'hidden' : 'hiddenSet'])
  return link
}

/**
 * Refuse the requests file when an exclusion hides a field that an approved criterion requires.
 * The comparison has to receive this same instance.
 */
export async function linkedProbeFile(
  loaded: LoadedPerformanceMission,
  input: LinkInput,
): Promise<ProbeFile> {
  return (await acceptedLink(loaded, input)).file
}

const inspect = (mission: string, cwd: string) =>
  guarded('mission', () => inspectPerformanceMission(mission, cwd))

/** The same check of the comparison, without services and without writing. */
export async function previewEquivalence(
  mission: string,
  cwd: string,
  input: Omit<LinkInput, 'original'>,
): Promise<string> {
  const loaded = inspect(mission, cwd)
  const { schema } = await acceptedLink(loaded, { ...input, original: BASELINE_VERSION })
  const required =
    schema === 1
      ? 'o campo exigido'
      : 'os campos exigidos. O alcance se limita às regras visíveis na concessão'
  return `Nenhuma exclusão oculta ${required}. Esta conferência não prova equivalência nem autoriza execução.`
}

/**
 * Smallest set of entries to take out of `ignorar`, as JSON with positions counted from 1. It
 * names no field, writes nothing and authorizes no execution. Only a link of schema 2 grants it.
 */
export async function suggestExclusions(
  mission: string,
  cwd: string,
  input: Omit<LinkInput, 'original'>,
): Promise<string> {
  const loaded = inspect(mission, cwd)
  const { schema, hiding } = await checkLink(loaded, { ...input, original: BASELINE_VERSION })
  if (schema !== 2) throw new Error(REFUSED.notGranted)
  return JSON.stringify({ schema: 1, remover: hiding })
}

/** Digests that the reviewer copies into the link. Nothing is written. */
export function describeIdentity(mission: string, cwd: string): string {
  const loaded = inspect(mission, cwd)
  const { missionDigest, originalDigest } = guarded('identity', () => missionIdentity(loaded))
  return `missionDigest: ${missionDigest}\noriginalDigest: ${originalDigest}`
}
