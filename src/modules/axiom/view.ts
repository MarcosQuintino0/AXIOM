import type { Center } from './center.js'
import { href } from './design/html.js'
import { isOpen } from './details.js'
import { shell } from './shell.js'
import { activities } from './views/activities.js'
import { connections } from './views/connections.js'
import { coverageAlert, coverageScreens, isCoverageView } from './views/coverage-screens.js'
import { flow } from './views/flow.js'
import { history } from './views/history.js'
import { deskHome, home } from './views/home.js'
import { investigations } from './views/investigate.js'
import { investigationRun } from './views/investigate-run.js'
import { isolation } from './views/isolation.js'
import { rule } from './views/knowledge-rule.js'
import { deskLibrary, productLibrary } from './views/library.js'
import { deskDocument, deskRule, documentPage } from './views/library-pages.js'
import { failuresToReview, needs as missionNeeds } from './views/mission-needs.js'
import { missionLive, missionScreens, type MissionView } from './views/mission-screens.js'
import { permissions } from './views/permissions.js'
import { productNew } from './views/product-new.js'
import { products } from './views/products.js'
import type { Props, View } from './views/props.js'
import { releaseNote, releaseNotes } from './views/release-notes.js'
import { repoNew } from './views/repo-new.js'
import { reports } from './views/reports.js'
import { repos } from './views/repos.js'
import { run } from './views/run.js'
import { runs } from './views/runs.js'
import { settings } from './views/settings.js'
import { simulate } from './views/simulate.js'
import { suite } from './views/suite.js'
import { suites } from './views/suites.js'
import { ticket } from './views/ticket.js'
import { decisions } from './views/work-overview.js'
import type { Workspace } from './workspace.js'

const screens: ReadonlyMap<string, View> = new Map([
  ['home', home],
  ['activities', activities],
  ['simulate', simulate],
  ['ticket', ticket],
  ['flow', flow],
  ['investigate', investigations],
  ['investigate-run', investigationRun],
  // The address used before both lists became one screen.
  ['investigations', reports],
  ['reports', reports],
  ['suites', suites],
  ['suite', suite],
  ['runs', runs],
  ['run', run],
  ['history', history],
  ['products', products],
  ['product-new', productNew],
  ['repos', repos],
  ['repo-new', repoNew],
  ['permissions', permissions],
  ['isolation', isolation],
  ['knowledge', productLibrary],
  ['rule', rule],
  ['document', documentPage],
  ['release-notes', releaseNotes],
  ['mission-note', releaseNote],
  ['settings', settings],
  ['agents', connections],
  ['connections', connections],
  ...coverageScreens,
])
/** Screens of the fictional product that belong to the panel. The others are its missions. */
const deskScreens: ReadonlyMap<string, MissionView> = new Map([
  ['home', deskHome],
  ['knowledge', deskLibrary],
  ['rule', deskRule],
  ['document', deskDocument],
])

/** Entry of the menu that holds each page. A page that is not here is its own entry. */
const sections = new Map([
  ...['activities', 'ticket', 'suites', 'suite', 'runs', 'run', 'history'].map(
    (view) => [view, 'home'] as const,
  ),
  ...['reports', 'investigations', 'flow', 'failure', 'investigate', 'investigate-run'].map(
    (view) => [view, 'missions'] as const,
  ),
  ['mission-note', 'release-notes'],
  ['mission-team', 'home'],
  ...[...coverageScreens.keys()].map((view) => [view, 'home'] as const),
  ...['rule', 'document'].map((view) => [view, 'knowledge'] as const),
  ...['repo-new', 'permissions', 'isolation'].map((view) => [view, 'repos'] as const),
  ...['products', 'product-new', 'connections', 'agents', 'simulate'].map(
    (view) => [view, 'settings'] as const,
  ),
])
const sectionOf = (view: string) =>
  sections.get(view) ?? (view.startsWith('mission') ? 'missions' : undefined)

const toPanel = { view: 'home', label: 'Painel' }
const toSettings = { view: 'settings', label: 'Configurações' }
const toRepos = { view: 'repos', label: 'Repositórios' }
/** Way back of the pages whose content does not bring one. */
const above = new Map([
  ['activities', toPanel],
  ['suites', toPanel],
  ['runs', toPanel],
  ['products', toSettings],
  ['connections', toSettings],
  ['agents', toSettings],
  ['product-new', { view: 'products', label: 'Produtos' }],
  ['repo-new', toRepos],
])

/** Screens of a product that have no meaning in the simulation open the closest one. */
const missionAliases = new Map([
  ['simulate', 'settings'],
  ['flow', 'missions'],
  ['investigations', 'missions'],
  ['investigate', 'missions'],
  ['investigate-run', 'missions'],
])
const following = new Set(['home', 'suites', 'suite', 'runs', 'run', 'history'])
const staleAfter = 30 * 60_000

/** Whether the coverage map is being updated or its screens are being photographed. */
const isMapping = ({ coverage }: Workspace) => !!coverage?.live

/** Whether the Zoho data or the map of this page is still being read. */
function isReading(space: Workspace, view: string, id: string) {
  const { queue } = space
  if (view === 'ticket') return !!queue?.detail(id).busy
  return view === 'home' && (!!queue?.busy || isMapping(space))
}
/** The list follows any investigation. The page of one of them follows only that one. */
const isInvestigating = ({ investigations }: Workspace, id: string | null) =>
  !!investigations?.working(id)
/** Whether the page keeps itself current: a running flow, or a pipeline that can still change. */
function isLive(space: Workspace, view: string, params: URLSearchParams) {
  if (view === 'flow')
    return !params.has('step') && space.active?.id === params.get('id') && !space.active?.paused
  if (isCoverageView(view)) return isMapping(space)
  if (view.startsWith('investigate')) return isInvestigating(space, params.get('id'))
  return (
    isReading(space, view, params.get('id') ?? '') ||
    (following.has(view) && (space.details.loading || space.snapshot.pipelines.some(isOpen)))
  )
}

/** What changes between the screens of a product and those of the simulated investigations. */
function standardPage(props: Props) {
  const { space, params, view } = props
  const known = screens.has(view) ? view : 'home'
  return {
    waiting: decisions(space),
    current: sectionOf(known) ?? known,
    above: above.get(known),
    live: isLive(space, known, params),
    updated: space.readAt ? new Date(space.readAt).toISOString() : space.updated,
    stale: !!space.readAt && Date.now() - space.readAt > staleAfter,
    // The pages of the map have their own reading of the sources.
    reading: !isCoverageView(known),
    alertHtml: coverageAlert(space),
    contentHtml: (screens.get(known) ?? home)(props),
  }
}

/** Whether a panel page of the simulation waits for the failure laboratory or for details. */
const isWorking = ({ options, details }: Workspace, view: string) =>
  following.has(view) && (!!options.failures?.busy() || details.loading)

function pageOf(props: Props) {
  const { space, params, view } = props
  const { desk, failures } = space.options
  if (!desk) return standardPage(props)
  const name = missionAliases.get(view) ?? view
  const own = deskScreens.get(name) ?? missionScreens.get(name)
  const known = own || screens.has(name) ? name : 'home'
  return {
    waiting:
      new Set(missionNeeds(desk).map(({ attempt }) => attempt.ticketNumber)).size +
      new Set(failuresToReview(failures).map(({ failure }) => failure.id)).size,
    current: sectionOf(known) ?? known,
    above: above.get(known),
    live: isWorking(space, known) || missionLive(desk, known, params, failures),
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
  const page = pageOf({ space, params, key, view, id, center })
  const missions = center?.missionsOf(space)
  // A registered product opens its own investigations. The fictional ones belong to the simulation.
  const own = space.investigations ? href('investigate') : undefined
  return shell({
    ...page,
    // The menu of the clinic opens another product, whose counter does not belong here.
    waiting: missions && !space.options.desk ? 0 : page.waiting,
    product: space.profile.product,
    missions: missions ?? own,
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
