/** Reteste: the fix compared with the attempt that failed. */
import {
  banner,
  entry,
  href,
  linkButton,
  notice,
  panel,
  textLink,
  tile,
} from '../design/components.js'
import { plural } from '../format.js'
import type { AttemptView, CaseView } from '../missions/model.js'
import { stepPage } from './mission-frame.js'
import { isOpen, type MissionProps, unavailable } from './mission-shared.js'

/** Scenarios that failed in the origin, as they ran again. */
function split(origin: AttemptView, retest: AttemptView) {
  const broken = new Set(
    origin.cases.filter((item) => item.status === 'failed').map((item) => item.spec.id),
  )
  return {
    targets: retest.cases.filter((item) => broken.has(item.spec.id)),
    others: retest.cases.filter((item) => !broken.has(item.spec.id)),
  }
}

/** A correction is verified only when every scenario that failed now passes. */
function correction(retest: AttemptView, targets: CaseView[], expected: number) {
  if (isOpen(retest))
    return banner('run', 'Reteste em andamento', 'Ainda não há conclusão sobre a correção.')
  if (retest.outcome === 'failed' || targets.some((item) => item.status === 'failed'))
    return banner(
      'fail',
      'Correção não verificada',
      'O reteste falhou. A correção não se sustenta.',
    )
  if (
    retest.status === 'ended' &&
    retest.outcome === 'passed' &&
    expected > 0 &&
    targets.length === expected &&
    targets.every((item) => item.status === 'passed')
  )
    return banner(
      'pass',
      'Correção verificada',
      'Os cenários que falharam no plano original passaram no reteste.',
    )
  return banner(
    'warn',
    'Sem conclusão sobre a correção',
    'A correção não foi verificada por falta de evidência.',
    { icon: 'ask' },
  )
}

const observed = (cases: CaseView[]) =>
  cases
    .map((item) => `${item.spec.id}: ${item.results.at(-1)?.evidence.observed ?? 'sem execução'}`)
    .join(' · ') || 'Sem cenários correspondentes.'

const attemptEntry = (attempt: AttemptView, cases: CaseView[]) =>
  entry({
    title: `${attempt.version} · Tentativa ${attempt.number}`,
    detail: observed(cases),
    href: href('mission', { id: attempt.id }),
    leadHtml: tile('doc', 'idle'),
  })

function changes(origin: AttemptView, retest: AttemptView) {
  const { targets, others } = split(origin, retest)
  const broken = origin.cases.filter((item) => item.status === 'failed')
  const passed = others.filter((item) => item.status === 'passed').length
  const unknown = retest.cases.filter((item) => item.status === 'unknown')
  const outside = [
    ...retest.limits,
    ...unknown.map((item) => `${item.spec.id} continua inconclusivo.`),
  ]
  return panel(
    'O que mudou entre as entregas',
    attemptEntry(origin, broken) +
      attemptEntry(retest, targets) +
      entry({
        title: `Regressão focal · ${passed} de ${others.length} passaram`,
        detail: others.map((item) => `${item.spec.id} ${item.spec.title}`).join(', '),
        leadHtml: tile('sync', 'run'),
      }) +
      entry({
        title: 'Fora da conclusão',
        detail: outside.join(' ') || 'Nada registrado.',
        leadHtml: tile('ask', 'warn'),
      }),
  )
}

function suggestions(props: MissionProps, origin: AttemptView) {
  const failed = origin.cases.filter((item) => item.status === 'failed').map((item) => item.spec.id)
  const rules = props.desk.catalog
    .rules(origin.ticketNumber)
    .filter((rule) => rule.state === 'divergent')
    .map((rule) => rule.id)
  const items = [
    failed.length ? `Preservar ${failed.join(', ')} como teste permanente.` : '',
    rules.length
      ? `Revisar a fonte de ${plural(rules.length, 'regra divergente', 'regras divergentes')}: ${rules.join(', ')}.`
      : '',
  ].filter(Boolean)
  if (!items.length) return ''
  return notice('idle', items.join(' '), { lead: 'Sugestões para revisão.', icon: 'list' })
}

/** Reteste of a correction, with the Release Note when the evidence supports one. */
export function missionRetest(props: MissionProps) {
  const retest = props.desk.attempt(props.id)
  const origin = retest?.kind === 'retest' ? props.desk.attempt(retest.origin) : undefined
  if (!retest || !origin) return unavailable('Reteste indisponível', 'missions', 'Investigações')
  const note = props.desk.publication(retest.id, 'note')
  const report = props.desk.publication(retest.id, 'report')
  const action = note
    ? linkButton({
        href: href('mission-note', { id: retest.id }),
        label: 'Revisar RN',
        kind: 'primary',
      })
    : report
      ? linkButton({
          href: href('mission-report', { id: retest.id }),
          label: 'Revisar reabertura',
          kind: 'primary',
        })
      : ''
  const follow = isOpen(retest)
    ? `<div>${textLink({ href: href('mission', { id: retest.id }), label: 'Acompanhar investigação', icon: 'arrow' })}</div>`
    : ''
  const subtitle = `Versão ${retest.version} · Nova tentativa vinculada`
  return stepPage(
    retest,
    { title: 'Reteste da correção', subtitle },
    correction(retest, split(origin, retest).targets, origin.counts.failed) +
      follow +
      changes(origin, retest) +
      suggestions(props, origin) +
      (action && `<div class="v2-end">${action}</div>`),
  )
}
