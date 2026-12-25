import { SourceMap, type SourceMapPayload } from 'node:module'

import { cleanSource, libraryOf, type SourceMapArtifact } from './sources.js'

/** The part of a trace event that carries CPU samples. */
export interface TraceEvent {
  name: string
  id?: string | undefined
  pid?: number | undefined
  args?: { data?: ProfileData | undefined } | undefined
}

interface ProfileNode {
  id: number
  parent?: number
  callFrame: { url?: string; functionName: string; lineNumber?: number; columnNumber?: number }
}

interface ProfileData {
  cpuProfile?: { nodes?: ProfileNode[]; samples?: number[] }
  timeDeltas?: number[]
}

/** Product function where the processor spent most of its samples. */
export interface HotFunction {
  name: string
  file: string
  /** Sampled milliseconds in it, including native work it asked for. */
  ms: number
}

const DECLARATION =
  /(?:function\s*\*?\s+([A-Za-z_$][\w$]*))|(?:(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>)/

/** Name of the closest named function at or above a line of the original source. */
function enclosingName(content: string, line: number): string | null {
  const lines = content.split('\n').slice(0, line + 1)
  for (let index = lines.length - 1; index >= 0; index--) {
    const found = DECLARATION.exec(lines[index]!)
    if (found) return found[1] ?? found[2] ?? null
  }
  return null
}

interface Origin {
  file: string
  name: string
}

/** Name of the function at a mapped position, read from the original source when the map has it. */
function nameAt(
  artifact: SourceMapArtifact,
  entry: { originalSource: string; originalLine: number; name?: string },
): string {
  const index = artifact.map?.sources?.findIndex((item) => item === entry.originalSource) ?? -1
  const content = artifact.map?.sourcesContent?.[index] ?? ''
  return enclosingName(content, entry.originalLine) ?? entry.name ?? 'função sem nome'
}

/** Original function of a frame, or null when it is a library or has no map. */
function originOf(
  frame: ProfileNode['callFrame'],
  maps: ReadonlyMap<string, { map: SourceMap; artifact: SourceMapArtifact }>,
): Origin | null {
  const found = maps.get(frame.url ?? '')
  if (!found) return null
  const entry = found.map.findEntry(frame.lineNumber ?? 0, frame.columnNumber ?? 0)
  // A frame the map does not cover comes back with no source at all.
  if (!('originalSource' in entry) || !entry.originalSource) return null
  if (libraryOf(entry.originalSource) !== null) return null
  return { file: cleanSource(entry.originalSource), name: nameAt(found.artifact, entry) }
}

function decoders(maps: readonly SourceMapArtifact[]) {
  return new Map(
    maps.flatMap((artifact) =>
      artifact.map
        ? [
            [
              artifact.scriptUrl,
              // type rationale: Lighthouse hands over the parsed source map file, which is the payload Node expects.
              { map: new SourceMap(artifact.map as unknown as SourceMapPayload), artifact },
            ] as const,
          ]
        : [],
    ),
  )
}

/** Nodes and sampled time of every CPU profile in the trace. */
function profiles(events: readonly TraceEvent[]) {
  const found = new Map<string, { nodes: Map<number, ProfileNode>; time: Map<number, number> }>()
  for (const event of events) {
    const data = event.args?.data
    if (event.name !== 'ProfileChunk' || !data) continue
    const key = `${event.pid}:${event.id}`
    const profile = found.get(key) ?? { nodes: new Map(), time: new Map() }
    found.set(key, profile)
    for (const node of data.cpuProfile?.nodes ?? []) profile.nodes.set(node.id, node)
    data.cpuProfile?.samples?.forEach((sample, index) => {
      const spent = Math.max(0, data.timeDeltas?.[index] ?? 0) / 1000
      profile.time.set(sample, (profile.time.get(sample) ?? 0) + spent)
    })
  }
  return [...found.values()]
}

/** Hottest product functions by sampled time, biggest first. */
export function hotFunctions(
  events: readonly TraceEvent[],
  maps: readonly SourceMapArtifact[],
): HotFunction[] {
  const decoded = decoders(maps)
  const totals = new Map<string, HotFunction>()
  for (const { nodes, time } of profiles(events)) {
    const cache = new Map<number, Origin | null>()
    // Each sample counts for the deepest frame written by the product.
    const owner = (id: number | undefined): Origin | null => {
      for (let node = nodes.get(id!); node; node = nodes.get(node.parent!)) {
        if (!cache.has(node.id)) cache.set(node.id, originOf(node.callFrame, decoded))
        const origin = cache.get(node.id)
        if (origin) return origin
      }
      return null
    }
    for (const [id, spent] of time) {
      const origin = owner(id)
      if (!origin) continue
      const key = `${origin.file}#${origin.name}`
      const total = totals.get(key) ?? { ...origin, ms: 0 }
      total.ms += spent
      totals.set(key, total)
    }
  }
  return [...totals.values()]
    .map((item) => ({ ...item, ms: Math.round(item.ms) }))
    .sort((a, b) => b.ms - a.ms)
}
