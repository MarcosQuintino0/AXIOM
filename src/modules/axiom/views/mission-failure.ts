/** Investigation of one failed automated test: progress, agents, checks and conclusion. */
import {
  backLink,
  blockTitle,
  crumbLink,
  esc,
  href,
  lucide,
  type LucideName,
  mark,
  notice,
  pageTitle,
  sideBySide,
  type Tone,
  trail,
  v2Form,
  v2Link,
} from '../design/components.js'
import {
  agentCard,
  type AgentText,
  band,
  block,
  disclosure,
  line,
  part,
  phases,
  reasoning,
  records,
  resolution,
} from '../design/v2-detail.js'
import { causeLabels } from '../failure-lab/conclude.js'
import { defectDraft, observedText } from '../failure-lab/draft.js'
import type {
  AgentAnswer,
  Cause,
  CheckResult,
  Correction,
  InvestigationPhase,
  InvestigationStatus,
  InvestigationView,
  TestRun,
} from '../failure-lab/model.js'
import { plural } from '../format.js'
import { spent } from './mission-agents.js'
import { failureWaits } from './mission-needs.js'
import { clock, type MissionProps, readMark, unavailable } from './mission-shared.js'

const stages: [InvestigationPhase, string, string][] = [
  ['evidence', 'Ler a falha', 'failure'],
  ['hypothesis', 'Levantar hipóteses', 'agents'],
  ['checks', 'Executar verificações', 'checks'],
  ['diagnosis', 'Diagnosticar', 'agents'],
  ['correction', 'Testar a correção', 'correction'],
  ['conclusion', 'Concluir', 'now'],
]
const doing: Record<InvestigationPhase, string> = {
  evidence: 'Lendo a falha e os registros',
  hypothesis: 'Claude está levantando hipóteses',
  checks: 'Repetindo o teste e conferindo os registros',
  diagnosis: 'Claude está lendo os resultados',
  correction: 'Testando a mudança em uma cópia',
  conclusion: 'Registrando a conclusão',
}
const stageAt = (view: InvestigationView) => stages.findIndex(([phase]) => phase === view.phase)
/** Name of the current stage, for the list of investigations. */
export const failureStage = (view: InvestigationView) => stages[stageAt(view)]?.[1] ?? ''
/** Queued or running: the page changes without the person. */
export const failureOpen = ({ status }: InvestigationView) =>
  status === 'queued' || status === 'running'

export const causeMarks: Record<Cause, [Tone, LucideName]> = {
  automation: ['warn', 'wrench'],
  product: ['fail', 'bug'],
  environment: ['warn', 'server'],
  inconclusive: ['warn', 'circle-help'],
}
type Stopped = Exclude<InvestigationStatus, 'queued' | 'running' | 'done'>
export const stoppedMarks: Record<Stopped, [Tone, LucideName, string]> = {
  failed: ['fail', 'triangle-alert', 'Sem conclusão'],
  cancelled: ['idle', 'circle-stop', 'Cancelada'],
  interrupted: ['warn', 'pause', 'Interrompida'],
}
const isStopped = (status: InvestigationStatus): status is Stopped =>
  Object.hasOwn(stoppedMarks, status)

function top({ failure }: InvestigationView) {
  const { project, pipeline, job, spec } = failure
  const links = trail(
    backLink(href('missions'), 'Investigações'),
    crumbLink(href('run', { project, id: pipeline, job }), `Pipeline ${pipeline}`, 'workflow'),
  )
  return links + pageTitle({ title: spec.title, subtitle: `${project} · ${spec.file} · Claude` })
}

const shot = ({ screenshot }: TestRun, alt: string) =>
  screenshot
    ? `<img class="v2-shot" src="${esc(href('evidence', { id: screenshot }))}" alt="${esc(alt)}" loading="lazy">`
    : ''

const ruleLink = ({ failure }: InvestigationView) =>
  v2Link({
    href: href('rule', { id: failure.spec.rule.id }),
    label: `Regra ${failure.spec.rule.id}`,
    icon: 'book-marked',
    kind: 'link',
  })

function failureBlock(view: InvestigationView) {
  const { spec, run, history } = view.failure
  const steps = run.steps.map((step) =>
    line({
      title: step.text,
      lines: [],
      markHtml:
        step.status === 'passed'
          ? mark('pass', 'circle-check', 'Passou')
          : step.status === 'failed'
            ? mark('fail', 'circle-x', 'Falhou')
            : mark('idle', 'minus', 'Não executado'),
    }),
  )
  const before = history[0]
  const earlier = before
    ? `<p class="v2-quiet">Execução ${before.pipeline}, na tela ${before.screen}: ${before.status === 'passed' ? 'passou' : 'falhou'}.</p>`
    : ''
  return block(
    { id: 'failure', icon: 'circle-x', title: 'Falha original' },
    sideBySide(run.expected, observedText(run), true),
    earlier,
    ...steps,
    shot(run, `Tela no momento da falha de ${spec.title}`),
    `<div class="v2-rule"><p>${esc(spec.rule.text)}</p>${ruleLink(view)}</div>`,
  )
}

const answerMarks: Record<AgentAnswer['state'], [Tone, LucideName, string]> = {
  requested: ['run', 'loader-circle', 'Trabalhando'],
  received: ['pass', 'circle-check', 'Respondeu'],
  rejected: ['warn', 'triangle-alert', 'Resposta recusada'],
  failed: ['fail', 'circle-x', 'Não respondeu'],
}

/** The words of the agent. Only an accepted answer has separate parts. */
function answerTexts(view: InvestigationView, { task, state }: AgentAnswer) {
  if (state !== 'received') return []
  if (task === 'hypothesis')
    return view.hypothesis ? [view.hypothesis.understanding, view.hypothesis.hypothesis] : []
  const { diagnosis } = view
  if (!diagnosis) return []
  const listed = (title: string, items: string[]) =>
    items.length ? [`${title}:\n${items.join('\n')}`] : []
  return [
    `${causeLabels[diagnosis.cause]}, segundo o Claude`,
    diagnosis.explanation,
    ...listed('Provas citadas', diagnosis.evidence),
    ...listed('Lacunas', diagnosis.gaps),
  ]
}

function answerText(view: InvestigationView, answer: AgentAnswer): AgentText {
  const title = answer.task === 'hypothesis' ? 'Hipóteses' : 'Diagnóstico'
  const meta = answer.state === 'requested' ? 'em andamento' : spent(answer.ms, answer.costUsd)
  return {
    id: `answer-${answer.task}`,
    about: `${title} · ${meta}`,
    problem: answer.problem,
    texts: [...answerTexts(view, answer), answer.remark].filter(Boolean),
    raw: answer.raw,
  }
}

function agentsOf(view: InvestigationView) {
  const last = view.answers.at(-1)
  const model = view.answers.findLast((answer) => answer.model)?.model
  return block(
    { id: 'agents', icon: 'bot', title: 'Agente' },
    '<p class="v2-quiet">Texto original do agente, sem edição. As verificações são executadas pelo laboratório.</p>',
    agentCard({
      name: 'Claude',
      detail: model ?? 'modelo informado na primeira resposta',
      markHtml: last
        ? mark(...answerMarks[last.state])
        : mark('idle', 'minus', failureOpen(view) ? 'Ainda não começou' : 'Não participou'),
      tasks: [],
      answers: view.answers.map((answer) => answerText(view, answer)),
    }),
  )
}

/** Whether the check read what it compares. Without a record there is nothing to confirm. */
const evaluated = ({ check, run }: CheckResult) =>
  run.kind !== 'environment' && (check !== 'records' || run.truth !== undefined)

function checkMark(item: CheckResult) {
  if (!evaluated(item)) return mark('idle', 'minus', 'Não avaliada')
  return item.matches
    ? mark('pass', 'circle-check', 'Certo')
    : mark('fail', 'circle-x', 'Diferente')
}

/** A check that ran is a fact. Whether it answers the case is for the person to judge. */
function proposalMark(done: CheckResult | undefined, waiting: boolean) {
  if (!done) return mark('idle', 'minus', waiting ? 'Na fila' : 'Só sugestão')
  return evaluated(done) ? mark('idle', 'play', 'Executada') : checkMark(done)
}

/** Checks that ran in the browser and the cases that stayed as a suggestion. */
function checksBlock(view: InvestigationView) {
  const suggested = view.hypothesis?.cases ?? []
  if (!view.checks.length && !suggested.length) return ''
  const executed = view.checks.map((item) =>
    line({
      title: item.title,
      lines: [
        { text: `Esperado · ${item.expected}` },
        {
          text: `Obtido · ${observedText({ kind: item.run.kind, observed: item.observed })}`,
          ...(evaluated(item) && { tone: item.matches ? ('ok' as const) : ('off' as const) }),
        },
      ],
      markHtml: checkMark(item),
    }),
  )
  const proposals = suggested.map((item) => {
    const done = view.checks.find((ran) => ran.check === item.check)
    const waiting = item.check !== 'none' && failureOpen(view)
    return line({
      title: item.title,
      lines: [
        { text: item.reason },
        { text: `Esperado · ${item.expected}` },
        ...(done ? [{ text: `Verificação usada · ${done.title}` }] : []),
      ],
      markHtml: proposalMark(done, waiting),
    })
  })
  return block(
    {
      id: 'checks',
      icon: 'list-checks',
      title: 'Verificações',
      asideHtml: `<small>${plural(view.checks.filter(evaluated).length, 'executada', 'executadas')}</small>`,
    },
    ...executed,
    proposals.length
      ? '<h3>Cenários propostos pelo Claude</h3><p class="v2-quiet">“Executada” diz que o laboratório rodou a verificação escolhida, não que ela respondeu ao cenário inteiro.</p>'
      : '',
    ...proposals,
  )
}

/** Both versions line by line. The number of steps never changes in a copy. */
function difference({ original, copy }: Correction) {
  const rows = original.lines.flatMap((before, index) => {
    const after = copy?.lines[index]
    if (after === undefined || after === before) return [`  ${esc(before)}`]
    return [
      `<span class="v2-gone">- ${esc(before)}</span>`,
      `<span class="v2-new">+ ${esc(after)}</span>`,
    ]
  })
  return `<pre>${rows.join('\n')}</pre>`
}

const correctionTitles: Record<Correction['state'], string> = {
  validated: 'Correção validada na cópia',
  rejected: 'Correção não comprovada',
  refused: 'Correção recusada',
}
function correctionBlock({ correction, failure }: InvestigationView) {
  if (!correction) return ''
  const { state, reason, change, original, runs } = correction
  const passed = runs.filter((run) => run.status === 'passed').length
  const kept =
    original.before === original.after
      ? 'O teste original não foi alterado.'
      : 'O teste original mudou durante a verificação.'
  const ran = runs.length ? ` A cópia passou em ${passed} de ${runs.length} execuções.` : ''
  return `<div id="correction">${resolution(
    'file-code',
    correctionTitles[state],
    `<p>${esc(reason)}</p>`,
    `<p class="v2-quiet"><code>${esc(failure.spec.file)}</code> · ${esc(change.from)} → ${esc(change.to)}</p>`,
    correction.copy ? difference(correction) : '',
    `<p class="v2-quiet">${kept}${ran} Sem commit ou push.</p>`,
  )}</div>`
}

/** Report of a product defect, ready to be copied. */
function reportDraft(view: InvestigationView) {
  const text = defectDraft(view)
  if (!text) return ''
  return resolution(
    'clipboard-list',
    'Rascunho para o chamado',
    `<p id="draft" class="v2-literal">${esc(text)}</p>`,
    '<p class="v2-quiet">Montado a partir dos registros. Nada foi enviado.</p>',
    `<div class="v2-actions"><button type="button" class="v2-btn v2-outline" data-copy="draft">${lucide('copy', 16)}Copiar relato</button></div>`,
  )
}

const historyOf = (view: InvestigationView) =>
  disclosure(
    { id: 'history', label: 'Histórico da investigação', kind: 'log' },
    records(view.events.map((event) => ({ ...event, time: clock(event.time) }))),
  )

function disagreement({ conclusion, diagnosis }: InvestigationView) {
  if (!conclusion || conclusion.agrees || !diagnosis) return ''
  const text = `O Claude apontou “${causeLabels[diagnosis.cause]}”. A conclusão acima segue os registros.`
  return notice('warn', text, { lead: 'O agente chegou a outra causa.' })
}

/** What the agent said it could not prove, next to the conclusion and in its own words. */
function gapsBlock({ diagnosis, correction }: InvestigationView) {
  if (!diagnosis?.gaps.length) return ''
  const when = correction?.runs.length ? ' antes do teste da cópia' : ''
  const note = `<p class="v2-quiet">Texto original do agente, escrito${when || ' no diagnóstico'}. O motor não confere se cada lacuna foi respondida.</p>`
  const gaps = diagnosis.gaps.map((text) => `<p class="v2-literal">${esc(text)}</p>`)
  const label = plural(gaps.length, 'lacuna apontada', 'lacunas apontadas') + ' pelo Claude'
  return disclosure({ id: 'gaps', label, kind: 'raw' }, note + gaps.join(''))
}

/** Takes the investigation out of what waits for the person. */
function review({ key }: MissionProps, view: InvestigationView) {
  if (!failureWaits(view)) return ''
  return v2Form({
    csrf: key,
    op: 'failure-reviewed',
    id: view.id,
    label: 'Marcar como revisado',
    icon: 'check',
    kind: 'primary',
  })
}

function result(props: MissionProps, view: InvestigationView) {
  const { conclusion, status, problem, failure } = view
  const back = v2Link({ href: href('missions'), label: 'Voltar às investigações' })
  const list = review(props, view) + back
  if (!conclusion || failureOpen(view)) {
    const [tone, icon, title] = stoppedMarks[isStopped(status) ? status : 'failed']
    const text = problem || 'O que foi registrado continua abaixo.'
    return `<section class="v2-block v2-verdict" id="result">${blockTitle(icon, title, mark(tone, icon, 'Sem conclusão'))}<p>${esc(text)}</p><div class="v2-end">${list}</div></section>`
  }
  const [, icon] = causeMarks[conclusion.cause]
  const seen = view.checks.find((item) => item.check === 'repeat')?.run ?? failure.run
  return `<section class="v2-block v2-verdict" id="result">${blockTitle(icon, causeLabels[conclusion.cause], readMark(view))}<p class="v2-finding">${esc(conclusion.text)}</p>${sideBySide(seen.expected, observedText(seen), seen.status === 'failed')}${disagreement(view)}${gapsBlock(view)}${correctionBlock(view)}${reportDraft(view)}${reasoning(
    'Como a conclusão foi obtida',
    conclusion.basis.map((text) => ({ text })),
  )}<div class="v2-actions">${ruleLink(view)}</div><div class="v2-end">${list}</div></section>`
}

function resultView(props: MissionProps, view: InvestigationView) {
  const more = disclosure(
    { id: 'more', label: 'Ver verificações, falha original e histórico', kind: 'more' },
    `<div class="v2-stream">${checksBlock(view)}${failureBlock(view)}${historyOf(view)}</div>`,
  )
  const page = `${result(props, view)}<div class="v2-more">${agentsOf(view)}</div>${more}`
  // The panel may still refresh this page for another failure. An equal region is not replaced.
  return `<div class="v2-reader">${top(view)}${part('result', page)}</div>`
}

function liveView({ key }: MissionProps, view: InvestigationView) {
  const position = stageAt(view)
  const queued = view.status === 'queued'
  const cancel = v2Form({
    csrf: key,
    op: 'failure-cancel',
    id: view.id,
    label: 'Cancelar',
    icon: 'circle-stop',
  })
  const now = band({
    position: `Etapa ${position + 1} de ${stages.length}`,
    text: queued ? 'Na fila · aguardando o laboratório' : doing[view.phase],
    working: !queued,
    icon: queued ? 'clock' : 'loader-circle',
    done: position,
    total: stages.length,
    actionsHtml: cancel,
  })
  const links = stages.map(([, label, target], index) => ({
    label,
    target: index === position && target !== 'failure' ? 'now' : target,
    state:
      index < position
        ? ('done' as const)
        : index === position
          ? ('now' as const)
          : ('next' as const),
  }))
  const fix = correctionBlock(view)
  const stream = [
    part('checks', checksBlock(view)),
    part('agents', agentsOf(view)),
    part('correction', fix && `<section class="v2-block">${fix}</section>`),
    part('failure', failureBlock(view)),
    part('history', historyOf(view)),
  ].join('')
  const foot =
    '<div class="v2-foot"><p>Você pode sair desta página. O resultado fica em Investigações.</p></div>'
  return `<div class="v2-wide">${top(view)}${part('now', now)}<div class="v2-cols"><div class="v2-side">${part('phases', phases(links))}${foot}</div><div class="v2-stream">${stream}</div></div></div>`
}

/** Detail of one failure investigation, open or finished. */
export function missionFailure(props: MissionProps) {
  const view = props.space.options.failures?.investigation(props.id)
  if (!view) return unavailable('Investigação indisponível', 'missions', 'Investigações')
  return failureOpen(view) ? liveView(props, view) : resultView(props, view)
}
