import type { Probe, ProbeRole, Risk } from '../../contracts/planning.js'
import { conditionKey as key } from '../scenario.js'
import { observed } from './effects.js'

export const priorities = { high: 3, medium: 2, low: 1 }

interface JourneyOptions {
  edges: {
    risk: string
    from: string
    to: string
    priority: Risk['priority']
    effects: { attempts: { run: string; step: number; outcome: Probe['outcome'] }[] }[]
  }[]
  next?: { role: ProbeRole } | null
}

type Edge = JourneyOptions['edges'][number]

function earliestPassingSteps(edge: Edge) {
  const steps = new Map<string, number>()
  for (const attempt of edge.effects.flatMap((e) => e.attempts)) {
    if (attempt.outcome !== 'passed') continue
    steps.set(attempt.run, Math.min(steps.get(attempt.run) ?? Infinity, attempt.step))
  }

  return steps
}

function routeIndex(edges: Edge[]) {
  const exits = new Map<string, Edge[]>()
  const ordered = edges
    .filter((edge) => key(edge.from) !== key(edge.to))
    .sort((first, second) => priorities[second.priority] - priorities[first.priority])
  const seen = new Map<Edge, Map<string, number>>()
  for (const edge of ordered) {
    const from = key(edge.from)
    const outgoing = exits.get(from) ?? []
    outgoing.push(edge)
    exits.set(from, outgoing)
    seen.set(edge, earliestPassingSteps(edge))
  }
  return { ordered, exits, seen }
}

function alreadyExercised(firstSteps: Map<string, number> | undefined, second: Edge) {
  return second.effects.some((effect) =>
    effect.attempts.some(
      (attempt) => observed(attempt) && (firstSteps?.get(attempt.run) ?? Infinity) < attempt.step,
    ),
  )
}

function compareRoutes(
  firstEdge: Edge,
  secondEdge: Edge,
  { exits, seen }: ReturnType<typeof routeIndex>,
) {
  const back = key(firstEdge.from) === key(secondEdge.to)
  const direct = exits.get(key(firstEdge.from))?.find((e) => key(e.to) === key(secondEdge.to))

  if (!back && !direct) return
  if (alreadyExercised(seen.get(firstEdge), secondEdge)) return
  const consumer = exits.get(key(secondEdge.to))?.find((e) => e !== firstEdge && e !== secondEdge)
  return {
    kind: back ? 'return' : 'shortcut',
    via: [firstEdge.risk, secondEdge.risk],
    ...(direct && { direct: direct.risk }),
    ...(consumer && { consumer: consumer.risk }),
    action:
      'Se a regra exigir estados equivalentes, compare a sequência com ' +
      (back ? 'o estado inicial' : 'a via direta') +
      '. Confira o efeito na próxima ação com dados independentes.',
  }
}

/** Suggest a comparison between routes with matching state labels. */
export function journey({ edges, next }: JourneyOptions) {
  if (next?.role === 'confirmation') return
  const index = routeIndex(edges)
  for (const firstEdge of index.ordered) {
    for (const secondEdge of index.exits.get(key(firstEdge.to)) ?? []) {
      const suggestion = compareRoutes(firstEdge, secondEdge, index)
      if (suggestion) return suggestion
    }
  }
  return undefined
}
