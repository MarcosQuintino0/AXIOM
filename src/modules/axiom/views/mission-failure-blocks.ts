/** Technical records of the investigation of a failed test: agent, checks, failure and copy. */
import {
  esc,
  href,
  type LucideName,
  mark,
  sideBySide,
  type Tone,
  v2Link,
} from '../design/components.js'
import {
  agentCard,
  type AgentText,
  block,
  disclosure,
  line,
  records,
  resolution,
} from '../design/v2-detail.js'
import { causeLabels } from '../failure-lab/conclude.js'
import { observedText } from '../failure-lab/draft.js'
import type {
  AgentAnswer,
  CheckResult,
  Correction,
  InvestigationView,
  TestRun,
} from '../failure-lab/model.js'
import { plural } from '../format.js'
import { spent } from './mission-agents.js'
import { failureOpen } from './mission-failure-marks.js'
import { clock } from './mission-shared.js'

/** Screenshot of a run, or nothing when it was not kept. */
export const shot = ({ screenshot }: TestRun, alt: string) =>
  screenshot
    ? `<img class="v2-shot" src="${esc(href('evidence', { id: screenshot }))}" alt="${esc(alt)}" loading="lazy">`
    : ''

/** Link to the rule that the test checks. */
export const ruleLink = ({ failure }: InvestigationView) =>
  v2Link({
    href: href('rule', { id: failure.spec.rule.id }),
    label: `Regra ${failure.spec.rule.id}`,
    icon: 'book-marked',
    kind: 'link',
  })

/** The first failure: each step, the screen and the rule. */
export function failureBlock(view: InvestigationView) {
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

/** The agent and its answers, exactly as they arrived. */
export function agentsOf(view: InvestigationView) {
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
export const evaluated = ({ check, run }: CheckResult) =>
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
export function checksBlock(view: InvestigationView) {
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
/** The change that the agent proposed and what happened when a copy ran with it. */
export function correctionBlock({ correction, failure }: InvestigationView) {
  if (!correction) return ''
  const { state, reason, change, original, runs } = correction
  const passed = runs.filter((run) => run.status === 'passed').length
  const kept =
    original.before === original.after
      ? 'O teste original não foi alterado.'
      : 'O teste original mudou durante a verificação.'
  const ran = runs.length
    ? `A cópia passou em ${passed} de ${runs.length} execuções.`
    : 'Nenhuma cópia foi executada.'
  return `<div id="correction">${resolution(
    'file-code',
    correctionTitles[state],
    `<p>${esc(reason)}</p>`,
    `<p class="v2-quiet"><code>${esc(failure.spec.file)}</code> · ${esc(change.from)} → ${esc(change.to)}</p>`,
    correction.copy ? difference(correction) : '',
    `<p class="v2-quiet">${kept} ${ran} Sem commit ou push.</p>`,
  )}</div>`
}

/** Every recorded event, closed until the person asks for it. */
export const historyOf = (view: InvestigationView) =>
  disclosure(
    { id: 'history', label: 'Histórico da investigação', kind: 'log' },
    records(view.events.map((event) => ({ ...event, time: clock(event.time) }))),
  )
