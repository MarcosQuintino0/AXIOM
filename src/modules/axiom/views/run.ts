import {
  badge,
  empty,
  href,
  linkButton,
  pageHeader,
  split,
  textLink,
} from '../design/components.js'
import { isOpen } from '../details.js'
import { when } from '../format.js'
import { automations, type Pipeline, runDate, runNumber } from '../health.js'
import type { Props } from './props.js'
import { clues, testHistory } from './run-aside.js'
import { jobList, jobLog, running } from './run-jobs.js'
import { report } from './run-report.js'
import { chosenTest, type RunPage } from './run-state.js'
import { displayName, duration, external, sheet } from './tests-parts.js'

const unknown = () =>
  pageHeader({ title: 'Execução não encontrada' }) +
  sheet(
    empty({
      title: 'Essa execução não está entre as que foram lidas.',
      text: 'A AXIOM lê só as execuções mais recentes. Volte à lista ou sincronize.',
      actionHtml: linkButton({ href: href('runs'), label: 'Ver execuções' }),
    }),
  )

function header(props: Props, run: Pipeline) {
  const all = automations(props.space)
  const item = all.find((entry) => entry.project === run.project)
  const name = item ? displayName(item, all) : run.project
  const took = duration(run)
  const time = took ? `, ${isOpen(run) ? 'rodando há' : 'durou'} ${took}` : ''
  const title = run.title ? ` (${run.title})` : ''
  const back = textLink({
    href: href('suite', { project: run.project }),
    label: name,
    icon: 'back',
  })
  return (
    `<div>${back}</div>` +
    pageHeader({
      title: `${name}, execução ${runNumber(run)}`,
      subtitle: `Branch ${run.ref}, commit ${run.sha.slice(0, 8)}${title}, ${when(runDate(run))}${time}`,
      actionsHtml: badge('pipeline', run.status) + external(run),
    })
  )
}

function finished(page: RunPage) {
  const test = chosenTest(page)
  const main = report(page, test) + jobLog(page)
  const aside = (test ? testHistory(page, test) : '') + clues(page, test) + jobList(page)
  return split(main, aside)
}

/** Execução: what happened in one run, live or finished. */
export function run(props: Props) {
  const { space, params } = props
  const project = params.get('project')
  const found = space.snapshot.pipelines.find(
    (item) => String(item.id) === params.get('id') && (!project || item.project === project),
  )
  if (!found) return unknown()
  const page: RunPage = { space, params, run: found, detail: space.details.get(found) }
  return header(props, found) + (isOpen(found) ? running(page) + jobLog(page) : finished(page))
}
