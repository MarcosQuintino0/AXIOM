import { resolve } from 'node:path'

import { read } from '../core/persistence/json.js'
import {
  BASELINE_VERSION,
  callsLiteralRead,
  checkRequiredField,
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

/**
 * Read the requests file once and refuse it when an exclusion hides the field that the approved
 * criterion requires. The comparison has to receive this same instance.
 */
export async function linkedProbeFile(
  loaded: LoadedPerformanceMission,
  { api, original, equivalencia, vinculo }: LinkInput,
): Promise<ProbeFile> {
  if (original !== BASELINE_VERSION) throw new Error(REFUSED.original)
  const file = guarded('requests', () => parseProbeFile(read(resolve(loaded.cwd, equivalencia))))
  // targetUrl appends the request to the base. Its path must not land inside a query or fragment.
  if (/[?#]/.test(loaded.mission.api.endereco) || !callsLiteralRead(file, api)) {
    throw new Error(REFUSED.api)
  }
  const identity = guarded('identity', () => missionIdentity(loaded))
  // Loaded on demand: a comparison without a link never touches the product map.
  const { requiredResponseField } = await import('../modules/product-map/index.js')
  const expected = { ...identity, product: loaded.mission.produto, api }
  const required = await requiredResponseField(loaded.cwd, vinculo, expected)
  if (required.status !== 'approved') throw new Error(REFUSED[required.status])
  const result = checkRequiredField(file, required.field)
  if (result !== 'compared') throw new Error(REFUSED[result])
  return file
}

const inspect = (mission: string, cwd: string) =>
  guarded('mission', () => inspectPerformanceMission(mission, cwd))

/** The same check of the comparison, without services and without writing. */
export async function previewEquivalence(
  mission: string,
  cwd: string,
  input: Omit<LinkInput, 'original'>,
): Promise<string> {
  await linkedProbeFile(inspect(mission, cwd), { ...input, original: BASELINE_VERSION })
  return 'Nenhuma exclusão oculta o campo exigido. Esta conferência não prova equivalência nem autoriza execução.'
}

/** Digests that the reviewer copies into the link. Nothing is written. */
export function describeIdentity(mission: string, cwd: string): string {
  const loaded = inspect(mission, cwd)
  const { missionDigest, originalDigest } = guarded('identity', () => missionIdentity(loaded))
  return `missionDigest: ${missionDigest}\noriginalDigest: ${originalDigest}`
}
