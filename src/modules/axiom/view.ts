import { shell } from './shell.js'
import { activities } from './views/activities.js'
import { agents } from './views/agents.js'
import { connections } from './views/connections.js'
import { flow } from './views/flow.js'
import { home } from './views/home.js'
import { investigations } from './views/investigations.js'
import type { View } from './views/props.js'
import { reports } from './views/reports.js'
import { repos } from './views/repos.js'
import { runs } from './views/runs.js'
import { suites } from './views/suites.js'
import { ticket } from './views/ticket.js'
import type { Workspace } from './workspace.js'

const screens: ReadonlyMap<string, View> = new Map([
  ['home', home],
  ['activities', activities],
  ['ticket', ticket],
  ['flow', flow],
  ['investigations', investigations],
  ['reports', reports],
  ['suites', suites],
  ['runs', runs],
  ['repos', repos],
  ['agents', agents],
  ['connections', connections],
])
const parents = new Map([
  ['ticket', 'activities'],
  ['flow', 'investigations'],
])

/** Render one server-side page. External fields are text only. */
export function render(space: Workspace, params: URLSearchParams, key: string) {
  const view = params.get('view') ?? 'home'
  const id = params.get('id') ?? ''
  const screen = screens.get(view) ?? home
  const following = view === 'flow' && !params.has('step') && space.active?.id === id
  return shell({
    product: space.profile.product,
    demo: space.options.demo,
    updated: space.updated,
    current: parents.get(view) ?? view,
    live: following && !space.active?.paused,
    nonce: key,
    contentHtml: screen({ space, params, key, view, id }),
  })
}
