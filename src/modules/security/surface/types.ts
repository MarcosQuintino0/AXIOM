export type Lang = 'js' | 'py' | 'java' | 'go' | 'php' | 'rb' | 'cs' | 'graphql' | 'config'

export interface SourceFile {
  /** Posix path relative to the working directory, or absolute when outside it. */
  path: string
  lang: Lang
  text: string
  lines: string[]
  isTest: boolean
}

export interface RouteInfo {
  method: string
  path: string
  file: string
  line: number
  handler: string
  /** Access-control markers found near the route. Empty means none was detected. */
  auth: string[]
  framework: string
}

export interface SinkHit {
  kind: string
  label: string
  file: string
  line: number
  weight: number
  snippet: string
}

export interface GraphqlOp {
  operation: string
  name: string
  args: string
  file: string
  line: number
  auth: string[]
  source: 'schema' | 'resolver'
}

export interface DependencyInfo {
  file: string
  ecosystem: string
  direct: number
  dev: number
  risky: string[]
  lockfile: boolean
}

export interface RankedFile {
  file: string
  score: number
  routes: number
  kinds: string[]
}

export interface SurfaceMap {
  files: number
  languages: Record<string, number>
  routes: RouteInfo[]
  graphql: GraphqlOp[]
  sinks: SinkHit[]
  secrets: SinkHit[]
  dependencies: DependencyInfo[]
  controls: Record<string, number>
  ranked: RankedFile[]
  elapsedMs: number
  truncated: boolean
}
