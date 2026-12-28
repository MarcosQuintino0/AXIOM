/** What a form was showing when its page was made. The server compares it before it writes. */
import { type Case, type CoverageMap, idOf, type KnownTest } from './model.js'
import { selectable, statusOf } from './numbers.js'
import type { TestIndex } from './tests.js'

/** A case keeps its id when its rule changes, so the id alone does not say what was read. */
function contentOf(map: CoverageMap, item: Case) {
  const rule = map.rules.find(({ id }) => id === item.rule)?.text ?? ''
  const { id, state, title, input, steps, expected } = item
  return JSON.stringify([id, state, rule, title, input, steps, expected])
}

/** Identify the expectation next to a partial search result. */
export const caseStamp = (map: CoverageMap, item: Case) => idOf('case', contentOf(map, item))

/** One case beside one test, both as they are now. */
export const linkStamp = (map: CoverageMap, item: Case, test: KnownTest) =>
  idOf('seen', contentOf(map, item), test.file, test.title, test.digest)

/** The selection in its order, and which of its cases a request would take. */
export function planStamp(map: CoverageMap, tests: TestIndex) {
  const parts = map.plan.map((id) => {
    const item = map.cases.find((entry) => entry.id === id)
    if (!item) return id
    return JSON.stringify([contentOf(map, item), selectable(statusOf(map, tests, item))])
  })
  return idOf('seen', ...parts)
}
