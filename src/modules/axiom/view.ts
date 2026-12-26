import type { Center } from './center.js'
import { isOpen } from './details.js'
import { shell } from './shell.js'
import { activities } from './views/activities.js'
import { connections } from './views/connections.js'
import { flow } from './views/flow.js'
import { home } from './views/home.js'
import { isolation } from './views/isolation.js'
import { knowledge } from './views/knowledge.js'
import { rule } from './views/knowledge-rule.js'
import { missionLive, missionScreens } from './views/mission-screens.js'
import { permissions } from './views/permissions.js'
import { productNew } from './views/product-new.js'
import { products } from './views/products.js'
import type { Props, View } from './views/props.js'
import { repoNew } from './views/repo-new.js'
import { reports } from './views/reports.js'
import { repos } from './views/repos.js'
import { run } from './views/run.js'
import { runs } from './views/runs.js'
import { simulate } from './views/simulate.js'
import { suite } from './views/suite.js'
import { suites } from './views/suites.js'
import { ticket } from './views/ticket.js'
import type { Workspace } from './workspace.js'

const screens: ReadonlyMap<string, View> = new Map([
  ['home', home],
  ['activities', activities],
  ['simulate', simulate],
  ['ticket', ticket],
  ['flow', flow],
  // The address used before both lists became one screen.
  ['investigations', reports],
  ['reports', reports],
  ['suites', suites],
  ['suite', suite],
  ['runs', runs],
  ['run', run],
  ['products', products],
  ['product-new', productNew],
  ['repos', repos],
  ['repo-new', repoNew],
  ['permissions', permissions],
  ['isolation', isolation],
  ['knowledge', knowledge],
  ['rule', rule],
  ['agents', connections],
  ['connections', connections],
])
const parents = new Map([
  ['ticket', 'activities'],
  ['simulate', 'activities'],
  ['flow', 'reports'],
  ['investigations', 'reports'],
  ['suite', 'suites'],
  ['run', 'runs'],
  ['product-new', 'products'],
  ['repo-new', 'repos'],
  ['permissions', 'repos'],
  ['isolation', 'repos'],
  ['rule', 'knowledge'],
  ['agents', 'connections'],
])
/** Inner pages named in the path at the top. Addresses never provide this text. */
const leaves = new Map([
  ['ticket', 'Chamado'],
  ['simulate', 'Simular chamado'],
  ['flow', 'Fluxo'],
  ['suite', 'Automação'],
  ['run', 'Execução'],
  ['product-new', 'Cadastrar'],
  ['repo-new', 'Dados do repositório'],
  ['permissions', 'Permissões'],
  ['isolation', 'Isolamento'],
  ['rule', 'Regra'],
])
/** Same for the simulated investigations of Mercado Demo. */
const missionParents = new Map([
  ['ticket', 'activities'],
  ['mission-team', 'activities'],
  ['mission', 'missions'],
  ['mission-guide', 'missions'],
  ['mission-question', 'missions'],
  ['mission-raise', 'missions'],
  ['mission-verdict', 'reports'],
  ['mission-report', 'reports'],
  ['mission-retest', 'reports'],
  ['mission-note', 'reports'],
  ['rule', 'knowledge'],
])
const missionLeaves = new Map([
  ['ticket', 'Chamado'],
  ['mission-team', 'Agentes'],
  ['mission', 'Acompanhamento'],
  ['mission-guide', 'Orientação'],
  ['mission-question', 'Dúvida'],
  ['mission-raise', 'Revisão'],
  ['mission-verdict', 'Parecer'],
  ['mission-report', 'Relato'],
  ['mission-retest', 'Reteste'],
  ['mission-note', 'Nota da versão'],
  ['rule', 'Regra'],
])
/** Screens of a product that have no meaning in the simulation open the closest one. */
const missionAliases = new Map([
  ['simulate', 'activities'],
  ['flow', 'missions'],
  ['investigations', 'missions'],
])
const following = new Set(['home', 'suites', 'suite', 'runs', 'run'])
const staleAfter = 30 * 60_000

/** Whether the page keeps itself current: a running flow, or a pipeline that can still change. */
function isLive(space: Workspace, view: string, params: URLSearchParams) {
  if (view === 'flow')
    return !params.has('step') && space.active?.id === params.get('id') && !space.active?.paused
  return following.has(view) && (space.details.loading || space.snapshot.pipelines.some(isOpen))
}

/** Tickets that were received and never ran. */
function untouched(space: Workspace) {
  const seen = new Set(space.journal.recent().map((record) => record.item))
  return space.arrivals().filter((item) => !item.closed && !seen.has(item.id)).length
}

/** What changes between the screens of a product and those of the simulated investigations. */
function standardPage(props: Props) {
  const { space, params, view } = props
  return {
    waiting: untouched(space),
    current: parents.get(view) ?? view,
    leaf: leaves.get(view),
    live: isLive(space, view, params),
    updated: space.readAt ? new Date(space.readAt).toISOString() : space.updated,
    stale: !!space.readAt && Date.now() - space.readAt > staleAfter,
    contentHtml: (screens.get(view) ?? home)(props),
  }
}

function pageOf(props: Props) {
  const { space, params, view } = props
  const { desk } = space.options
  if (!desk) return standardPage(props)
  const name = missionAliases.get(view) ?? view
  const known = missionScreens.has(name) || screens.has(name) ? name : 'home'
  const own = missionScreens.get(known)
  return {
    waiting: desk.tickets().filter((ticket) => !ticket.attempts.length).length,
    current: missionParents.get(known) ?? parents.get(known) ?? known,
    leaf: missionLeaves.get(known) ?? leaves.get(known),
    live: missionLive(desk, known, params),
    // Every page reads the local records again, so nothing here is an old reading.
    updated: new Date().toISOString(),
    stale: false,
    contentHtml: own
      ? own({ ...props, view: known, desk })
      : (screens.get(known) ?? home)({ ...props, view: known }),
  }
}

/** Render one server-side page. External fields are text only. */
export function render(space: Workspace, params: URLSearchParams, key: string, center?: Center) {
  const view = params.get('view') ?? 'home'
  const id = params.get('id') ?? ''
  const products = center?.entries() ?? []
  return shell({
    ...pageOf({ space, params, key, view, id, center }),
    product: space.profile.product,
    missions: center?.missionsOf(space),
    products: products.map((item) => ({
      name: item.name,
      address: item.address,
      current: item.space === space,
    })),
    demo: space.options.demo,
    message: center?.notice(params.get('notice')),
    nonce: key,
  })
}
