import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Comparacao, Situacao } from '../../../contracts/performance.js'
import type { ComparacaoDeTela, EnsaioDeTela } from '../../../contracts/screen-compare.js'
import type {
  ComparacaoConjunta,
  ComparacaoConjuntaDependente,
} from '../../../contracts/screen-joint.js'
import { read, save } from '../../../core/persistence/json.js'
import { dataHome } from '../../../core/shared/data-home.js'
import { digest } from '../../../core/shared/hash.js'
import { slug } from './mission.js'

/** What the test showed about an improvement that was tried and not proven. */
type Result = 'nao-melhorou' | 'nao-comprovado' | 'nao-medido'

const resultText: Record<Result, string> = {
  'nao-melhorou': 'o teste não mostrou melhora aceitável',
  'nao-comprovado': 'o teste não comprovou a melhora',
  'nao-medido': 'não foi possível medir; pode ser tentada de novo',
}

/** One tried improvement, kept outside the repositories so that nobody tries it again blindly. */
interface Hypothesis {
  formato: 'performance-hipotese-v1'
  produto: string
  data: string
  /** API or screen that was measured. */
  alvo: string
  /** What the change expected to improve: the `descricao` of the changed version. */
  hipotese: string
  arquivos: string[]
  resultado: Result
  /** Before and after of the measure that decides; absent when nothing was measured. */
  medido?: string
  motivos: string[]
  comparacao: string
  evidencia: string
  /** Digest of the measured diff, which tells the same change under another ID. */
  mudanca: string
  /** Later comparison that proved this same change. */
  comprovada_depois?: string
}

/** What one comparison says about its change, whatever was compared. */
export interface Outcome {
  id: string
  alvo: string
  /** Versions whose `descricao` tells the change. */
  hipotese: string
  /** Diffs measured, relative to the evidence folder. */
  diffs: string[]
  situacao: Situacao | 'nao-medido'
  medido?: string
  motivos: string[]
}

interface Evidence {
  dir: string
  mission: { produto: string }
}

type Versions = Record<string, { descricao: string }>

const told = (versions: Versions, name: string) => versions[name]?.descricao ?? name

/** Measures of a screen in the words of a person, with their unit. */
const screenMeasures = {
  'dados-prontos': ['dados na tela', ' ms'],
  'conteudo-principal': ['conteúdo principal na tela', ' ms'],
  'tela-travada': ['tela travada', ' ms'],
  'tela-pulando': ['tela pulando', ''],
} as const

const between = (name: string, unit: string, values: readonly [number, number, number]) =>
  `${name}: ${values[0]}${unit} para ${values[1]}${unit} (ganho de ${values[2]}%)`

/** Outcome of `comparar`. */
export function apiOutcome(result: Comparacao, versions: Versions): Outcome {
  const { resumo, medida_principal: measure } = result
  const name = measure === 'mediana' ? 'tempo típico' : measure
  // A change refused for its behaviour stays refused, whatever the machine did.
  const unstable =
    result.estabilidade?.estavel === false && result.veredito.situacao === 'inconclusivo'
  const values = [resumo.original_ms, resumo.alterada_ms, resumo.ganho_percentual] as const
  return {
    id: result.id,
    alvo: result.api,
    hipotese: told(versions, result.alterada),
    diffs: result.mudanca ? [result.mudanca.arquivo] : [],
    situacao: unstable ? 'nao-medido' : result.veredito.situacao,
    ...(result.pares.length ? { medido: between(name, ' ms', values) } : {}),
    motivos: result.veredito.motivos,
  }
}

/** Outcome of `comparar-tela`; a machine too unstable for the first pair measured nothing. */
export function screenOutcome(result: ComparacaoDeTela, versions: Versions): Outcome {
  const { resumo } = result
  const [name, unit] = screenMeasures[result.medida_principal]
  const values = [resumo.original, resumo.alterada, resumo.ganho_percentual] as const
  const unstable = !result.estabilidade.estavel && !result.pares.length
  const refused = result.comportamento?.reprovam.length
  return {
    id: result.id,
    alvo: `Tela ${result.nome}`,
    hipotese: told(versions, result.alterada),
    diffs: [result.mudanca.arquivo],
    situacao: unstable && !refused ? 'nao-medido' : result.veredito.situacao,
    ...(result.pares.length ? { medido: between(name, unit, values) } : {}),
    motivos: result.veredito.motivos,
  }
}

/** A rehearsal only says something when it is what stops the agent from going on. */
export function rehearsalOutcome(result: EnsaioDeTela, versions: Versions): Outcome | undefined {
  if (result.conclusao !== 'nao-vale') return undefined
  return {
    id: `ensaio-${result.id}`,
    alvo: `Tela ${result.nome}`,
    hipotese: told(versions, result.alterada),
    diffs: [],
    situacao: 'inconclusivo',
    motivos: ['no ensaio, com uma rodada de cada versão:', ...result.motivos],
  }
}

/** Outcome of `comparar-conjunto`, told by the original against both changes. */
export function jointOutcome(
  result: ComparacaoConjunta | ComparacaoConjuntaDependente,
  versions: { api: Versions; tela: Versions },
): Outcome {
  const { resumo, versoes, mudancas } = result
  const [name, unit] = screenMeasures[result.medida_principal]
  const values = [resumo.A, resumo.D, resumo.juntas.ganho_percentual] as const
  return {
    id: result.id,
    alvo: `Tela ${result.nome}`,
    hipotese: `${told(versions.api, versoes.api.alterada)} Junto com: ${told(versions.tela, versoes.tela.alterada)}`,
    diffs: [mudancas.api.arquivo, mudancas.tela.arquivo],
    situacao: result.veredito.situacao,
    ...(result.blocos.length ? { medido: between(name, unit, values) } : {}),
    motivos: result.veredito.motivos,
  }
}

const results: Record<Exclude<Outcome['situacao'], 'comprovado'>, Result> = {
  descartado: 'nao-melhorou',
  promissor: 'nao-comprovado',
  inconclusivo: 'nao-comprovado',
  'nao-medido': 'nao-medido',
}

/** Private folder of the product. A blind evaluation points the variable to an empty folder. */
function knowledgeFolder(product: string, env: NodeJS.ProcessEnv): string {
  const home = env.QA_PERFORMANCE_HOME || join(dataHome(), 'performance')
  return join(home, slug(product), 'hipoteses')
}

/** A damaged record is left out instead of hiding all the others. */
function readRecord(file: string): Hypothesis | undefined {
  try {
    return read<Hypothesis>(file)
  } catch {
    return undefined
  }
}

function saved(folder: string): { file: string; item: Hypothesis }[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const file = join(folder, name)
      const item = readRecord(file)
      return item ? [{ file, item }] : []
    })
}

/** Files named by the headers of a diff. */
const changedFiles = (diff: string): string[] => [
  ...new Set(
    [...diff.matchAll(/^(?:---|\+\+\+) (?:[ab]\/)?(.+)$/gm)]
      .map((match) => match[1]!.trim())
      .filter((name) => name !== '/dev/null'),
  ),
]

/** A proof closes the earlier attempts of the same change on the same target. */
function close(folder: string, outcome: Outcome, change: string): void {
  for (const { file, item } of saved(folder))
    if (item.mudanca === change && item.alvo === outcome.alvo)
      save(file, { ...item, comprovada_depois: outcome.id })
}

/**
 * Keep an improvement that was tried and not proven, with the measured diff. Returns the sentence
 * for the person, or undefined when the change was proven.
 */
export function recordOutcome(
  loaded: Evidence,
  outcome: Outcome,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const folder = knowledgeFolder(loaded.mission.produto, env)
  const diffs = outcome.diffs.map((name) => join(loaded.dir, name)).filter(existsSync)
  const text = diffs.map((file) => readFileSync(file, 'utf8')).join('\n')
  const change = digest(text || `${loaded.dir}\n${outcome.id}`)
  if (outcome.situacao === 'comprovado') {
    close(folder, outcome, change)
    return undefined
  }
  mkdirSync(folder, { recursive: true })
  // The same ID in another mission folder is another comparison.
  const name = `${outcome.id}-${digest(loaded.dir).slice(0, 6)}`
  diffs.forEach((file, index) => copyFileSync(file, join(folder, `${name}-${index + 1}.diff`)))
  const item: Hypothesis = {
    formato: 'performance-hipotese-v1',
    produto: loaded.mission.produto,
    data: new Date().toISOString().slice(0, 10),
    alvo: outcome.alvo,
    hipotese: outcome.hipotese,
    arquivos: changedFiles(text),
    resultado: results[outcome.situacao],
    ...(outcome.medido ? { medido: outcome.medido } : {}),
    motivos: outcome.motivos,
    comparacao: outcome.id,
    evidencia: loaded.dir,
    mudanca: change,
  }
  const file = join(folder, name + '.json')
  const proof = saved(folder).find((entry) => entry.file === file && entry.item.mudanca === change)
    ?.item.comprovada_depois
  save(file, { ...item, ...(proof ? { comprovada_depois: proof } : {}) })
  return `Hipótese registrada na base de conhecimento: ${resultText[item.resultado]}. Veja todas com "qa performance hipoteses".`
}

function line({ file, item }: ReturnType<typeof saved>[number]): string {
  const facts = [item.medido, ...item.motivos].filter(Boolean).join('; ')
  const where = item.arquivos.length ? ` Arquivos: ${item.arquivos.join(', ')}.` : ''
  return `- ${item.data} · ${item.alvo} · ${item.hipotese}\n  ${resultText[item.resultado]}: ${facts}.${where} Registro: ${file}`
}

/** Improvements already tried in a product and not proven, newest first. */
export function listHypotheses(product: string, env: NodeJS.ProcessEnv = process.env): string {
  const open = saved(knowledgeFolder(product, env))
    .filter(({ item }) => !item.comprovada_depois)
    .sort((left, right) => right.item.data.localeCompare(left.item.data))
  if (!open.length) return `Nenhuma hipótese sem comprovação registrada para ${product}.`
  return [
    `${open.length} hipótese(s) de ${product} já testada(s) e não comprovada(s). Só repita se o código ou o volume de dados mudou:`,
    ...open.map(line),
  ].join('\n')
}
