import { join } from 'node:path'

import type { ComparacaoConjunta } from '../../../contracts/screen-joint.js'
import { prepareComparison, type Prepared } from '../screen/compare/prepare.js'
import { apiVersion } from '../screen/measure/serve.js'
import { saveDiff, staleBinaryWarnings, versionDiff } from '../shared/diff.js'
import { short, versionDigest } from '../shared/fingerprint.js'
import type { LoadedScreenMission } from '../shared/screen-mission.js'

export const JOINT_FOLDER = 'comparacoes-conjuntas'

export interface JointRequest {
  script: unknown
  apiAlterada: string
  telaAlterada: string
  apiOriginal?: string | undefined
  telaOriginal?: string | undefined
  medida: string
  visita?: string | undefined
  pares?: number | undefined
  visits?: number | undefined
  /** The changed screen calls a route that only the changed API has. */
  telaDependeDaApi?: boolean | undefined
  id: string
}

export interface JointPlan {
  /** The screen side as a screen comparison of the same request, with the joint folder. */
  prepared: Prepared
  api: { original: string; alterada: string }
  /** Masked diff of the two backend folders. */
  apiChange: string
  /** No arm C: the changed screen cannot run on the original API. */
  dependent: boolean
}

function apiVersions(loaded: LoadedScreenMission, request: JointRequest): JointPlan['api'] {
  if (!loaded.mission.api)
    throw new Error('comparar-conjunto exige o bloco "api" na missão: são os dois lados juntos')
  const original = apiVersion(loaded, request.apiOriginal)!
  const alterada = apiVersion(loaded, request.apiAlterada)!
  if (original === alterada)
    throw new Error('A versão original e a alterada da API precisam ser diferentes')
  if (alterada === 'original') throw new Error('A versão alterada da API não pode ser a "original"')
  return { original, alterada }
}

const diffSource = (loaded: LoadedScreenMission) => ({
  cwd: loaded.cwd,
  dir: loaded.dir,
  mission: {
    versoes: loaded.mission.versoes,
    ...(loaded.mission.segredos_k6 ? { segredos_k6: loaded.mission.segredos_k6 } : {}),
  },
})

/** Everything that can refuse the comparison before any process starts. */
export function prepareJoint(loaded: LoadedScreenMission, request: JointRequest): JointPlan {
  const api = apiVersions(loaded, request)
  const screen = prepareComparison(loaded, {
    script: request.script,
    original: request.telaOriginal ?? 'original',
    alterada: request.telaAlterada,
    medida: request.medida,
    visita: request.visita,
    pares: request.pares,
    visits: request.visits,
    versaoApi: api.original,
    id: request.id,
  })
  const view = { cwd: loaded.cwd, mission: { versoes: loaded.mission.versoes } }
  const source = diffSource(loaded)
  const warnings = [api.original, api.alterada].flatMap((name) => staleBinaryWarnings(source, name))
  const dependent = request.telaDependeDaApi ?? false
  const apiChange = versionDiff(source, api.original, api.alterada, (message) =>
    warnings.push(message),
  )
  return {
    prepared: {
      ...screen,
      folder: join(loaded.dir, JOINT_FOLDER, screen.id),
      warnings: [...screen.warnings, ...warnings],
      fingerprint: short([
        screen.fingerprint,
        versionDigest(view, api.alterada),
        api,
        ...(dependent ? ['dependent'] : []),
      ]),
    },
    api,
    apiChange,
    dependent,
  }
}

/** Write both diffs beside the comparison and describe them for its file. */
export function saveChanges(
  loaded: LoadedScreenMission,
  { prepared, apiChange }: JointPlan,
): ComparacaoConjunta['mudancas'] {
  return {
    api: saveDiff(loaded, prepared.id + '.api', apiChange, JOINT_FOLDER),
    tela: saveDiff(loaded, prepared.id + '.tela', prepared.change, JOINT_FOLDER),
  }
}
