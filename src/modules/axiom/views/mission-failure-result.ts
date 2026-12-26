/** Result of the investigation of a failed test: why it broke, whose fault it is and the proof. */
import {
  blockTitle,
  esc,
  href,
  lucide,
  mark,
  notice,
  sideBySide,
  v2Form,
  v2Link,
} from '../design/components.js'
import { disclosure, line, reasoning, resolution } from '../design/v2-detail.js'
import { causeLabels } from '../failure-lab/conclude.js'
import { defectDraft, observedText } from '../failure-lab/draft.js'
import type { Conclusion, InvestigationView, TestRun } from '../failure-lab/model.js'
import { plural } from '../format.js'
import { listAddress, placeOf } from '../list-place.js'
import {
  agentsOf,
  checksBlock,
  correctionBlock,
  evaluated,
  failureBlock,
  historyOf,
  ruleLink,
  shot,
} from './mission-failure-blocks.js'
import { causeMarks, failureOpen, isStopped, stoppedMarks } from './mission-failure-marks.js'
import { failureWaits } from './mission-needs.js'
import { type MissionProps, readMark } from './mission-shared.js'

/** The run that supports the conclusion: the repetition, or the failure when nothing ran again. */
const decisive = ({ checks, failure }: InvestigationView) =>
  checks.find((item) => item.check === 'repeat')?.run ?? failure.run

/** What the recorded values say, in one plain sentence after the one of the engine. */
function explained(view: InvestigationView, { cause }: Conclusion) {
  const { correction } = view
  const { truth, screen } = decisive(view)
  if (cause === 'automation' && correction)
    return `O teste procurava o campo “${correction.change.from}”. Na tela ${screen}, o campo certo é “${correction.change.to}”.`
  if (cause === 'product' && truth)
    return `Pela regra, o resultado deveria ser “${truth.expected}”. O produto registrou “${truth.observed}”.`
  if (cause === 'environment')
    return 'Esta falha não diz nada sobre o produto nem sobre o teste. Confira o ambiente e rode de novo.'
  return 'O que foi registrado não basta para apontar o produto nem o teste.'
}

/** How the product did against the rule, read from its own records. */
function productMark(view: InvestigationView, { cause }: Conclusion) {
  if (cause === 'product') return mark('fail', 'bug', 'Contraria a regra')
  const truths = [view.failure.run.truth, decisive(view).truth].filter(
    (truth) => truth !== undefined,
  )
  if (cause === 'environment' || !truths.length) return mark('idle', 'minus', 'Não avaliado')
  return truths.every((truth) => truth.matches)
    ? mark('pass', 'circle-check', 'Respeita a regra')
    : mark('warn', 'circle-help', 'Sem conclusão')
}

/** A product defect does not make the test right: it may have stopped for another reason. */
function testMark(view: InvestigationView, { cause }: Conclusion) {
  if (cause === 'automation') return mark('warn', 'wrench', 'Precisa de ajuste')
  if (cause === 'environment') return mark('idle', 'minus', 'Não avaliado')
  if (cause === 'product')
    return decisive(view).kind === 'different-value'
      ? mark('pass', 'circle-check', 'Apontou o defeito')
      : mark('warn', 'circle-help', 'Parou por outro motivo')
  return mark('warn', 'circle-help', 'Sem conclusão')
}

const sides = (view: InvestigationView, conclusion: Conclusion) =>
  `<div class="v2-sides">${line({ title: 'Produto', lines: [], markHtml: productMark(view, conclusion) })}${line({ title: 'Teste automatizado', lines: [], markHtml: testMark(view, conclusion) })}</div>`

/** The screen of the decisive run, or the one of the first failure. */
function picture(view: InvestigationView) {
  const again = decisive(view)
  const run = again.screenshot ? again : view.failure.run
  const image = shot(run, `Tela em que o teste ${view.failure.spec.title} parou`)
  if (!image) return ''
  const when = run === view.failure.run ? 'na falha original' : 'na repetição do teste'
  return `<figure>${image}<figcaption>Tela ${esc(run.screen)} ${when}, versão ${esc(run.version)}.</figcaption></figure>`
}

/** The text of an agent in a list of the page. Its original stays in the technical details. */
const plainText = (text: string) =>
  text.replaceAll(/\*\*|__|`/g, '').replaceAll(/^[ \t]*(?:#{1,6}|[-*>]) /gm, '')

/** Only a compared value proves that the copy still sees an error. */
function controlText({ status, kind }: TestRun) {
  if (status === 'passed') return 'passou, então a mudança não prova a regra'
  return kind === 'different-value' ? 'falhou, como deveria' : 'parou por outro motivo'
}

function executed({ failure, checks, correction }: InvestigationView) {
  const ran = checks.map((item) => {
    const whole = item.check === 'repeat' || item.check === 'previous-screen'
    const [right, wrong] = whole ? ['passou', 'falhou'] : ['confere', 'não confere']
    const result = item.matches ? right : wrong
    return `${item.title}: ${evaluated(item) ? result : 'não deu para avaliar'}`
  })
  const copies = correction?.runs ?? []
  const passed = copies.filter((run) => run.status === 'passed').length
  const control = correction?.control
  return [
    `Teste original no pipeline ${failure.pipeline}: falhou`,
    ...ran,
    ...(copies.length ? [`Cópia com a mudança: passou em ${passed} de ${copies.length}`] : []),
    ...(control ? [`Cópia sem a ação principal: ${controlText(control)}`] : []),
  ]
}

function suggested({ hypothesis, checks, correction }: InvestigationView) {
  const cases = (hypothesis?.cases ?? [])
    .filter((item) => !checks.some((ran) => ran.check === item.check))
    .map((item) => plainText(item.title))
  const change = correction?.state === 'validated' ? ['Aplicar a mudança no teste original'] : []
  return [...change, ...cases]
}

/** What the laboratory ran, apart from what the agent only proposed. */
function work(view: InvestigationView) {
  const column = (title: string, items: string[]) =>
    items.length
      ? `<div><h3>${title}</h3><ul>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</ul></div>`
      : ''
  return `<div class="v2-work">${column('O que foi executado', executed(view))}${column('Só sugestão, não executado', suggested(view))}</div>`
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

function disagreement({ conclusion, diagnosis }: InvestigationView) {
  if (!conclusion || conclusion.agrees || !diagnosis) return ''
  const text = `O Claude apontou “${causeLabels[diagnosis.cause]}”. A conclusão acima segue os registros.`
  return notice('warn', text, { lead: 'O agente chegou a outra causa.' })
}

/** What the agent said it could not prove, next to the conclusion and in its own words. */
function gapsBlock({ diagnosis, correction }: InvestigationView) {
  if (!diagnosis?.gaps.length) return ''
  const when = correction?.runs.length ? ' antes do teste da cópia' : ' no diagnóstico'
  const note = `<p class="v2-quiet">Texto original do agente, escrito${when}. O motor não confere se cada lacuna foi respondida.</p>`
  const gaps = diagnosis.gaps.map((text) => `<p class="v2-literal">${esc(text)}</p>`)
  const label = plural(gaps.length, 'lacuna apontada', 'lacunas apontadas') + ' pelo Claude'
  return disclosure({ id: 'gaps', label, kind: 'raw' }, note + gaps.join(''))
}

/** Where the failure came from: the run, the automation and the rule. */
function origins(view: InvestigationView) {
  const { project, pipeline, job } = view.failure
  const run = v2Link({
    href: href('run', { project, id: pipeline, job }),
    label: `Ver pipeline ${pipeline}`,
    icon: 'workflow',
    kind: 'link',
  })
  const suite = v2Link({
    href: href('suite', { project }),
    label: 'Ver automação',
    icon: 'layers',
    kind: 'link',
  })
  return `<div class="v2-actions">${run}${suite}${ruleLink(view)}</div>`
}

/** The review takes the investigation out of what waits for the person. */
function ending({ key, params }: MissionProps, view: InvestigationView) {
  const review = failureWaits(view)
    ? v2Form({
        csrf: key,
        op: 'failure-reviewed',
        id: view.id,
        label: 'Marcar como revisado',
        icon: 'check',
        kind: 'primary',
      })
    : ''
  const back = v2Link({
    href: listAddress('automations', placeOf(params)),
    label: 'Voltar às investigações',
  })
  return `<div class="v2-end">${review}${back}</div>`
}

function stopped(props: MissionProps, view: InvestigationView) {
  const { status, problem } = view
  const [tone, icon, title] = stoppedMarks[isStopped(status) ? status : 'failed']
  const text = problem || 'O que foi registrado continua abaixo.'
  return `<section class="v2-block v2-verdict" id="result">${blockTitle(icon, title, mark(tone, icon, 'Sem conclusão'))}<p>${esc(text)}</p>${work(view)}${origins(view)}${ending(props, view)}</section>`
}

function concluded(props: MissionProps, view: InvestigationView, conclusion: Conclusion) {
  const [, icon] = causeMarks[conclusion.cause]
  const seen = decisive(view)
  const body = [
    `<h3>Por que quebrou</h3><p class="v2-finding">${esc(conclusion.text)}</p><p class="v2-why">${esc(explained(view, conclusion))}</p>`,
    sides(view, conclusion),
    disagreement(view),
    sideBySide(seen.expected, observedText(seen), seen.status === 'failed'),
    picture(view),
    correctionBlock(view),
    reportDraft(view),
    work(view),
    gapsBlock(view),
    origins(view),
    ending(props, view),
  ]
  return `<section class="v2-block v2-verdict" id="result">${blockTitle(icon, causeLabels[conclusion.cause], readMark(view))}${body.join('')}</section>`
}

/** The conclusion first. Every technical record stays closed below it. */
export function failureResult(props: MissionProps, view: InvestigationView) {
  const { conclusion } = view
  const basis = conclusion?.basis.length
    ? `<section class="v2-block">${reasoning(
        'Registros que sustentam a conclusão',
        conclusion.basis.map((text) => ({ text })),
      )}</section>`
    : ''
  const details = disclosure(
    { id: 'more', label: 'Ver detalhes técnicos', kind: 'more' },
    `<div class="v2-stream">${checksBlock(view)}${failureBlock(view)}${agentsOf(view)}${basis}${historyOf(view)}</div>`,
  )
  const result =
    conclusion && !failureOpen(view) ? concluded(props, view, conclusion) : stopped(props, view)
  return result + details
}
