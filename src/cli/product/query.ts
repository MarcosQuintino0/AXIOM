import type { Mission } from '../../core/types.js'
import { canContinue, type SessionView } from '../../modules/product/session.js'
import type { ResolvedProduct } from '../../modules/product/types.js'
import { isGenericResume } from './route.js'
import { resumePilot, type ResumeUsage } from './usage.js'

const maxQuery = 2000

interface ResumeQuery {
  text: string
  /** Fixed labels for the usage summary. Absent while the resume pilot is off. */
  resume?: ResumeUsage
}

/** Add the mission subject to the request. Mission content is search data, never authority. */
export function missionQuery(request: string, { ticket, prompt }: Mission): string {
  return [request, ticket?.title, prompt].filter(Boolean).join(' ').slice(0, maxQuery)
}

/**
 * Choose the reference query of a resume. The mission subject is added only when the request is
 * generic, the stored session can continue and the mission it was opened with is still the one
 * that `resolveProduct` authorized. Any other case searches with the request alone.
 */
export function resumeQuery(
  product: ResolvedProduct,
  session: SessionView,
  request: string,
): ResumeQuery {
  if (!resumePilot()) return { text: request }
  if (!isGenericResume(request))
    return { text: request, resume: { request: 'specific', subject: 'not-requested' } }
  if (!canContinue(session))
    return { text: request, resume: { request: 'generic', subject: 'blocked' } }
  const text = missionQuery(request, product.mission)
  if (!/[\p{L}\p{N}]/u.test(text.slice(request.length)))
    return { text: request, resume: { request: 'generic', subject: 'blocked' } }
  return { text, resume: { request: 'generic', subject: 'used' } }
}
