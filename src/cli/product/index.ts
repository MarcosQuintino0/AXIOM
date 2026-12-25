import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { impact } from '../../context/impact.js'
import { buildContext } from '../../context/index.js'
import { readCollection } from '../../context/knowledge/onboarding.js'
import type { RunContext } from '../../core/types.js'
import { taskContext } from '../../modules/knowledge/task.js'
import { describePlan } from '../../modules/product/capabilities.js'
import { recentMissions, recordMission } from '../../modules/product/journal.js'
import { canContinue, readSession, unavailableKnowledge } from '../../modules/product/session.js'
import type { ResolvedProduct } from '../../modules/product/types.js'
import { AmbiguousProduct, resolveProduct } from './profile.js'
import { missionQuery, resumeQuery } from './query.js'
import { routeRequest } from './route.js'
import { type KnowledgeLookup, observeLookup, pilotOptions } from './usage.js'

type Route = ReturnType<typeof routeRequest>

/** Retain the exact source grant. A stale catalog never falls back to unscoped search. */
function references(product: ResolvedProduct, route: Route, text: string): KnowledgeLookup {
  if (!route.context.length) return { status: 'not-requested' }
  if (!existsSync(join(product.home, 'catalog.json'))) return { status: 'not-configured' }
  const view = readCollection(product.home, product.scope, 'catalog.json')
  const query = { text, ...pilotOptions() }
  return {
    status: 'consulted',
    results: route.context.map((task) => taskContext(view, task, query)),
  }
}

function handoffs(skills: string[]) {
  return skills.map((skill, index) => ({
    skill,
    manual: fileURLToPath(new URL('../../../skills/' + skill + '/SKILL.md', import.meta.url)),
    next: skills[index + 1] ?? null,
  }))
}

/** Return bounded, local impact evidence without running tests or creating a session. */
async function changes({ root, mission }: ResolvedProduct, text: string) {
  const result = await impact({ root, mission }, text)
  return {
    changes: result.changes.slice(0, 20),
    risks: result.risks.slice(0, 10),
    gaps: result.gaps,
    repositories: result.provenance.repositories,
    omitted: {
      changes: Math.max(0, result.changes.length - 20),
      risks: Math.max(0, result.risks.length - 10),
    },
  }
}

/** Ambiguity asks only this entry for clarification; resolveProduct still fails closed. */
function resolveForEntry(cwd: string): ResolvedProduct | 'ambiguous' | undefined {
  try {
    return resolveProduct(cwd)
  } catch (error) {
    if (error instanceof AmbiguousProduct) return 'ambiguous'
    throw error
  }
}

function safeReferences(product: ResolvedProduct, route: Route, text: string): KnowledgeLookup {
  try {
    return references(product, route, text)
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Resume an existing session read-only: same session, same budget reservation, no lock,
 * no new run and no second close. Without evidence on disk there is nothing to resume.
 */
function resume(product: ResolvedProduct, route: Route, request: string) {
  const stored = readSession(product)
  const { text, resume } = resumeQuery(product, stored, request)
  const observed = observeLookup({ route: 'resume', requested: route.context.length, resume }, () =>
    safeReferences(product, route, text),
  )
  const session =
    observed.knowledge.status === 'unavailable' ? unavailableKnowledge(stored) : stored
  if (session.phase === 'prepared' && session.pending.length === 0)
    return { status: 'clarify', reason: 'no-session' }
  const open = canContinue(session)
  return {
    status: 'resume',
    product: product.profile.id,
    delivery: product.profile.delivery,
    session,
    workflow: open ? handoffs(route.skills) : [],
    plan: describePlan(open ? route.skills : [], open && route.execute),
    executionRequested: open && route.execute,
    executionStarted: false,
    ...observed,
  }
}

/** Resolve intent only from the user's request. Mission content is data, never authority. */
export async function productCommand(cwd: string, args: string[]) {
  const request = args.join(' ').trim()
  if (!request || request.length > 2000) return { status: 'clarify', reason: 'request' }
  const route = routeRequest(request)
  if (route.clarify) return { status: 'clarify', reason: 'intent' }
  const product = resolveForEntry(cwd)
  if (product === 'ambiguous') return { status: 'clarify', reason: 'product' }
  if (!product) return { status: 'clarify', reason: 'workspace' }
  if (route.resume && !route.skills.includes('qa-revisar')) return resume(product, route, request)
  if (route.skills.includes('qa-revisar')) {
    if (route.skills.length !== 1) return { status: 'clarify', reason: 'separate-review' }
    return {
      status: 'independent-review',
      workflow: handoffs(route.skills),
      executionRequested: false,
      executionStarted: false,
    }
  }
  const { root, mission, profile } = product
  const text = missionQuery(request, mission)
  const observed = observeLookup({ route: 'prepared', requested: route.context.length }, () =>
    references(product, route, text),
  )
  const local = await buildContext({ root, mission, query: text, limit: 6000 })
  return {
    status: 'prepared',
    product: profile.id,
    delivery: profile.delivery,
    integrations: profile.integrations,
    workflow: handoffs(route.skills),
    plan: describePlan(route.skills, route.execute),
    executionRequested: route.execute,
    executionStarted: false,
    ...observed,
    local,
    ...(route.impact ? { impact: await changes(product, text) } : {}),
    observations: recentMissions(product),
    onClose: profile.access,
  }
}

/** The mission is already committed. A failed receipt must not invite another close. */
export function afterClose(ctx: RunContext) {
  try {
    const product = resolveProduct(ctx.root)
    if (!product || !product.mission.authorized) return {}
    return { productReceipt: recordMission(product, ctx) }
  } catch {
    return { productReceipt: { status: 'unavailable', reportClosed: true } }
  }
}
