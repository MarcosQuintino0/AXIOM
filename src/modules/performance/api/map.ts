import { readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import { inMainSources, listFiles } from '../shared/tree.js'
import { type JavaFile, readJava } from './java.js'
import { type ApiOperation, openApiOperations } from './openapi.js'
import { type Route, springRoutes } from './routes.js'
import { type Signal, signalMethod, signalsOf } from './signals.js'

interface Endpoint {
  metodo: string
  caminho: string
  origem: ('codigo' | 'openapi')[]
  arquivo?: string
  linha?: number
  pontos: number
  motivos: string[]
  sinais: Signal[]
}

export interface PerformanceMap {
  arquivos: number
  endpoints: Endpoint[]
  sinais: Signal[]
}

/** Build outputs and test code, outside the main sources. */
const SKIP = ['target', 'build', 'out', 'dist', 'test', 'tests']

function javaPaths(root: string): string[] {
  if (statSync(root).isFile()) return root.endsWith('.java') ? [root] : []
  // The source declared in the mission may already be inside src/main.
  const above = resolve(root).split(sep)
  const isSource = (parents: readonly string[]) => inMainSources([...above, ...parents])
  return listFiles(root, { skip: SKIP, isSource })
    .filter((path) => path.endsWith('.java'))
    .map((path) => join(root, path))
}

const shape = (path: string) => path.replace(/\{[^}]*\}/g, '{}').replace(/\/$/, '')

/** Same operation when the paths match or the code adds a prefix such as /api/v1. */
function sameOperation(known: ApiOperation, declared: ApiOperation): boolean {
  const [left, right] = [shape(known.caminho), shape(declared.caminho)]
  return (
    known.metodo === declared.metodo &&
    (left === right || left.endsWith(right) || right.endsWith(left))
  )
}

interface Index {
  files: JavaFile[]
  byClass: Map<string, JavaFile>
  signals: Map<JavaFile, Signal[]>
}

/** Clues in the named method and in the same-class methods it calls. */
function methodSignals(index: Index, file: JavaFile, name: string, seen: Set<string>): Signal[] {
  const key = `${file.className}.${name}`
  const method = file.methods.find((item) => item.name === name)
  if (!method || seen.has(key)) return []
  seen.add(key)
  const own = (index.signals.get(file) ?? []).filter((item) => signalMethod(file, item) === name)
  const code = file.code.slice(method.line, method.end).join('\n')
  const calls = file.methods
    .filter((other) => new RegExp(`(?:::|(?<![.\\w]))${other.name}\\b`).test(code))
    .flatMap((other) => methodSignals(index, file, other.name, seen))
  const delegated = [...code.matchAll(/\b(\w+)\.(\w+)\(/g)].flatMap(([, field = '', call = '']) => {
    const target = index.byClass.get(file.fields.get(field) ?? '')
    return target ? methodSignals(index, target, call, seen) : []
  })
  // Entity and repository annotations are reached through the fields of the service.
  return [...own, ...calls, ...delegated]
}

function endpointOf(index: Index, route: Route): Endpoint {
  const file = index.files.find((item) => item.path === route.arquivo)
  const found = file ? methodSignals(index, file, route.handler, new Set()) : []
  const sinais = [...new Set(found)]
  const kinds = [...new Map(sinais.map((item) => [item.tipo, item])).values()]
  const motivos = kinds.map((item) => item.explicacao)
  let pontos = kinds.reduce((total, item) => total + item.peso, 0)
  if (route.metodo === 'GET' && !route.caminho.endsWith('}')) {
    pontos += 1
    motivos.push('listagem: tende a crescer com a massa de dados')
  }
  return {
    metodo: route.metodo,
    caminho: route.caminho,
    origem: ['codigo'],
    arquivo: route.arquivo,
    linha: route.linha,
    pontos,
    motivos,
    sinais,
  }
}

function mergeOpenApi(endpoints: Endpoint[], operations: readonly ApiOperation[]): void {
  for (const operation of operations) {
    const match = endpoints.find((item) => sameOperation(item, operation))
    if (match) match.origem = ['codigo', 'openapi']
    else endpoints.push({ ...operation, origem: ['openapi'], pontos: 0, motivos: [], sinais: [] })
  }
}

function indexSources(sources: readonly string[], cwd: string): Index {
  const files = sources.flatMap((source) =>
    javaPaths(resolve(cwd, source)).map((path) => {
      const name = relative(resolve(cwd, source), path) || path
      return readJava(name.replaceAll('\\', '/'), readFileSync(path, 'utf8'))
    }),
  )
  return {
    files,
    byClass: new Map(files.map((file) => [file.className, file])),
    signals: new Map(files.map((file) => [file, signalsOf(file)])),
  }
}

/** Routes from Spring code and OpenAPI, ranked by the clues found in their call path. */
export function buildMap(
  sources: readonly string[],
  openapi: string | undefined,
  cwd: string,
): PerformanceMap {
  const index = indexSources(sources, cwd)
  const endpoints = index.files.flatMap(springRoutes).map((route) => endpointOf(index, route))
  if (openapi)
    mergeOpenApi(endpoints, openApiOperations(readFileSync(resolve(cwd, openapi), 'utf8')))
  endpoints.sort((a, b) => b.pontos - a.pontos || a.caminho.localeCompare(b.caminho))
  return {
    arquivos: index.files.length,
    endpoints,
    sinais: [...index.signals.values()].flat(),
  }
}

/** Lean reading list; the full data stays in mapa.json. */
export function renderMap(map: PerformanceMap): string {
  const rows = map.endpoints.map((item) => {
    const places = item.sinais.slice(0, 4).map((s) => `${s.arquivo}:${s.linha} (${s.tipo})`)
    return `| ${item.metodo} ${item.caminho} | ${item.pontos} | ${places.join('<br>') || '-'} |`
  })
  const clues = map.sinais.map(
    (s) =>
      `- ${s.arquivo}:${s.linha} ${s.tipo}${s.proposital ? ' (proposital)' : ''}: ${s.explicacao}`,
  )
  return [
    '# Mapa de performance',
    '',
    'Sinais são pistas para escolher o que medir, não achados. Confirme com medição.',
    '',
    `${map.arquivos} arquivos Java, ${map.endpoints.length} endpoints, ${map.sinais.length} sinais.`,
    '',
    '| Endpoint | Pontos | Onde olhar |',
    '| --- | ---: | --- |',
    ...rows,
    '',
    '## Sinais no código',
    '',
    ...clues,
    '',
  ].join('\n')
}
