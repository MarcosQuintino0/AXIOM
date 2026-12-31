/** One case: why it matters, how to check it, what to expect and what the last run showed. */
import { type Area, type Case, pendingOf, type Rule } from '../coverage/model.js'
import { automated, caseEvidence, selectable } from '../coverage/numbers.js'
import type { CaseTest } from '../coverage/tests.js'
import { backLink, esc, href, lucide, sideBySide, textArea, v2Link } from '../design/components.js'
import { when } from '../format.js'
import { missingItem } from './coverage-area.js'
import { otherTests, similarTests, unlink } from './coverage-links.js'
import {
  areaHref,
  areaOf,
  callout,
  caseTag,
  type CoverageProps,
  factBlock,
  heading,
  layerParam,
  mapForm,
  more,
  softForm,
  statusIn,
  text,
} from './coverage-parts.js'
import { casePhoto } from './coverage-photo.js'
import { testChoice } from './run-state.js'
import { runHref } from './tests-parts.js'

interface Shown {
  props: CoverageProps
  item: Case
  area: Area
  rule: Rule | undefined
}

function wayBack({ props, area }: Shown) {
  const from = props.params.get('from')
  if (from === 'selection') return backLink(href('coverage-selection'), 'Casos selecionados')
  if (from === 'review')
    return backLink(
      href('coverage-review', { layer: layerParam(area.layer), module: area.module }),
      'Revisar sugestões',
    )
  return backLink(areaHref(area.id), area.name)
}

const lineText = (rule: Rule) => (rule.line ? `${rule.title}, linha ${rule.line}` : rule.title)

/** The words of the source, with the way to its page. */
function origin({ item, rule }: Shown) {
  const question = item.state === 'question'
  if (!rule)
    return question
      ? factBlock(
          'book-marked',
          'O que sabemos',
          text('Nenhuma regra foi encontrada nas fontes selecionadas.'),
        )
      : ''
  const names: Partial<Record<Rule['origin'], string>> = {
    contract: 'Regra do contrato',
    person: 'Regra confirmada por você',
  }
  const title = question ? 'O que sabemos' : (names[rule.origin] ?? 'Regra documentada')
  const link = v2Link({
    href: href('coverage-rule', { id: rule.id }),
    ...{ label: lineText(rule), icon: 'book-open', kind: 'link' },
  })
  const agent =
    item.origin === 'agent' && !question
      ? '<p class="v2-fine">A IA sugeriu este caso. O trecho acima foi conferido no documento, palavra por palavra.</p>'
      : ''
  return factBlock('book-marked', title, text(rule.text) + link + agent)
}

function howTo({ item }: Shown) {
  const steps = item.steps.map((step) => `<li>${esc(step)}</li>`).join('')
  const how = factBlock('list-checks', 'Como testar', `<ol class="v2-cov-steps">${steps}</ol>`)
  const input = item.input ? `<p><b>Entrada:</b> ${esc(item.input)}</p>` : ''
  const expected = `<p class="v2-cov-result">${esc(item.expected)}</p>`
  return how + factBlock('circle-check', 'Resultado esperado', input + expected, 'v2-cov-expected')
}

/** Keep the case selected or open the report list if there are multiple observations. */
function caseAddress(result: CaseTest['result']) {
  if (!result?.run) return undefined
  const { run, observation = result.group } = result
  return runHref(run, observation ? testChoice(run, observation) : { show: 'all', summary: '1' })
}

/** Last known run of one linked test. Without a result nothing is concluded. */
function execution(shown: Shown, entry: CaseTest) {
  const { item } = shown
  const { test, result, by } = entry
  const name = `<p><b>${esc(test.title)}</b></p>`
  const about = `<p class="v2-fine">${esc(test.path)}, linha ${test.line} · ${by === 'mark' ? 'Marca do caso no título' : 'Vínculo confirmado por você'}</p>`
  const reasons = [
    entry.outdated && 'A regra mudou depois deste teste. Ele volta a contar quando for alterado.',
    test.skipped && 'O teste está desligado e não conta como automação.',
    !test.compares && 'O teste não tem uma comparação reconhecida e não conta como automação.',
  ].filter((reason): reason is string => !!reason)
  const notes = reasons.map((reason) => `<p class="v2-cov-warntext">${esc(reason)}</p>`).join('')
  const undo = unlink(shown, entry)
  if (!result) return name + about + notes + text('Nenhuma execução deste teste foi lida.') + undo
  const address = caseAddress(result)
  const open = address
    ? v2Link({
        href: address,
        ...{ label: 'Ver execução', icon: 'history', kind: 'link' },
      })
    : `<span class="v2-fine">Relatório ${esc(result.report ?? '')}</span>`
  const words = { failed: 'Falhou', passed: 'Passou', skipped: 'Não rodou' }
  const failed = result.status === 'failed'
  const compared = !result.observation
    ? text('Resultado agregado. Há mais de um registro e a tentativa individual é inconclusiva.')
    : failed
      ? sideBySide(result.expected || item.expected, result.received || result.message, true)
      : ''
  return `${name}${about}${notes}<p>${words[result.status]} · ${esc(when(result.at))}. A versão testada não é informada pelo relatório.</p>${compared}${open}${undo}`
}

function evidence(shown: Shown) {
  const { props, item } = shown
  const tests = props.coverage.tests.get(item.id) ?? []
  if (!tests.length) return ''
  const title = tests.length === 1 ? 'Última execução' : `Última execução de ${tests.length} testes`
  return factBlock('activity', title, tests.map((entry) => execution(shown, entry)).join('<hr>'))
}

function definedBody(shown: Shown) {
  const { props, item, area, rule } = shown
  const observed = item.observed
    ? factBlock(
        'eye',
        'O que foi observado',
        text(item.observed) +
          '<p class="v2-fine">Uma observação não muda o resultado esperado.</p>',
      )
    : ''
  const main = factBlock('shield-check', 'Por que testar?', text(item.why)) + howTo(shown)
  const side =
    area.layer === 'frontend' && area.path
      ? casePhoto(props, area, item, rule?.text ?? '')
      : `<div class="v2-cov-api"><h3>${lucide('braces', 18)}${esc(area.name)}</h3><code>${esc(area.detail)}</code></div>`
  const outside =
    area.layer === 'backend'
      ? 'A resposta da API não mostra o que a pessoa vê na tela. Um código de sucesso, sozinho, não comprova o valor gravado.'
      : 'A verificação da tela não comprova as regras aplicadas em chamadas diretas à API.'
  const rest = evidence(shown) + observed + similarTests(shown)
  return `<div class="v2-cov-walk"><div class="v2-cov-list">${main}</div><div class="v2-cov-side">${side}<div class="v2-cov-list">${origin(shown)}</div></div></div>${rest ? `<div class="v2-cov-list v2-cov-after">${rest}</div>` : ''}${actions(shown)}${otherTests(shown)}${more('coverage-outside', 'file-search', 'O que fica fora deste teste?', text(outside))}`
}

/** Main action of the case, by its state. */
function actions(shown: Shown) {
  const { props, item, area } = shown
  const status = statusIn(props, item)
  const buttons: string[] = []
  const form = (
    op: string,
    label: string,
    icon: 'plus' | 'minus' | 'clock' | 'bookmark',
    kind?: 'primary',
  ) => softForm(props, { op, id: item.id, label, icon, ...(kind && { kind }) })
  if (status === 'review')
    buttons.push(
      v2Link({
        ...{ href: href('coverage-changes'), label: 'Revisar mudança', icon: 'git-compare' },
        kind: 'primary',
      }),
    )
  if (automated(status)) {
    const address = caseAddress(caseEvidence(props.coverage.tests, item.id, status))
    if (address)
      buttons.push(
        v2Link({ href: address, label: 'Ver execução', icon: 'activity', kind: 'primary' }),
      )
  }
  if (selectable(status)) {
    buttons.push(
      status === 'selected'
        ? v2Link({
            ...{ href: href('coverage-selection'), label: 'Ver seleção', icon: 'list-checks' },
            kind: 'primary',
          }) + form('coverage-drop', 'Retirar da seleção', 'minus')
        : form('coverage-add', 'Selecionar para automação', 'plus', 'primary') +
            form(
              'coverage-later',
              status === 'later' ? 'Voltar às sugestões' : 'Revisar depois',
              'clock',
            ),
    )
  }
  const others = v2Link({
    ...{ href: areaHref(area.id), label: 'Ver outros casos', icon: 'list-tree', kind: 'link' },
  })
  return `<div class="v2-cov-actions">${buttons.join('')}${others}</div>`
}

/** What a refused confirmation had typed, so that nothing has to be written again. */
function typed({ center, params, id }: CoverageProps) {
  const values = center?.notice(params.get('notice'))?.values
  if (values?.get('op') !== 'coverage-confirm' || values.get('id') !== id) return undefined
  return { expected: values.get('expected') ?? '', source: values.get('source') ?? '' }
}
/** The version on screen may not have the question that the person was answering. */
function unsent(props: CoverageProps) {
  const sent = typed(props)
  if (!sent) return ''
  return callout({
    ...{ icon: 'file-text', warn: true },
    html: `<b>O que você escreveu não foi registrado.</b>${text(sent.expected)}${text(sent.source)}`,
  })
}

/** The person may already know the rule. The answer keeps who confirmed it. */
function confirmation({ props, item }: Shown) {
  const sent = typed(props)
  const bodyHtml =
    textArea({
      name: 'expected',
      label: 'Resultado esperado',
      value: sent?.expected ?? '',
      rows: 3,
      maxLength: 600,
    }) +
    `<label class="v2-cov-field"><span>De onde veio a confirmação</span><input class="input" name="source" maxlength="200" required value="${esc(sent?.source ?? '')}" placeholder="Pessoa, reunião ou documento"></label>`
  const form = mapForm(props, {
    ...{ op: 'coverage-confirm', id: item.id, bodyHtml },
    ...{ label: 'Registrar regra', icon: 'check' },
  })
  const block = more(
    ...(['coverage-confirm', 'badge-check', 'Já confirmou a regra com o produto?', form] as const),
  )
  return sent ? block.replace('<details ', '<details open ') : block
}

function questionBody(shown: Shown) {
  const { props, item } = shown
  const asked = props.map.asked.includes(item.id)
  const note = callout({
    ...{ icon: 'circle-help', warn: true },
    html: '<b>Automação pendente.</b> Sem uma regra confiável, este caso fica fora da seleção e da conta.',
  })
  const observed = item.observed
    ? factBlock(
        'eye',
        'O que foi observado',
        text(item.observed) + '<p class="v2-fine">Uma observação não vira regra sozinha.</p>',
      )
    : ''
  const facts =
    factBlock('shield-check', 'Por que esclarecer isso?', text(item.why)) +
    origin(shown) +
    observed +
    factBlock('file-question', 'O que falta confirmar', text(item.missing)) +
    factBlock('arrow-right', 'Próximo passo', text(item.next))
  const keep = softForm(props, {
    ...{ op: 'coverage-ask', id: item.id, icon: 'bookmark', kind: 'primary' },
    label: asked ? 'Remover das pendências' : 'Guardar dúvida',
  })
  const sources = v2Link({
    ...{ href: href('coverage-setup'), label: 'Escolher fontes', icon: 'book-open', kind: 'link' },
  })
  return `${note}<div class="v2-cov-list v2-cov-after">${facts}</div><div class="v2-cov-actions">${keep}${sources}</div>${confirmation(shown)}`
}

/** Caso: one check or one question. */
export function coverageCase(props: CoverageProps) {
  const item = props.coverage.caseOf(props.id)
  const area = item && areaOf(props, item)
  if (!item || !area) return unsent(props) + missingItem()
  const shown = { props, item, area, rule: props.map.rules.find((rule) => rule.id === item.rule) }
  const decision = pendingOf(props.map, item)
  const review = decision
    ? callout({
        ...{ icon: 'git-compare', warn: true },
        html: `<b>Regra em revisão.</b> ${esc(decision.proposal ? `A fonte agora diz: ${decision.proposal}` : 'A fonte não traz mais esta regra.')}`,
        actionHtml: v2Link({ href: href('coverage-changes'), label: 'Ver mudança', kind: 'link' }),
      })
    : ''
  const location = area.layer === 'backend' ? area.detail : area.name
  const place = location === area.module ? `Tela de ${location}` : `${area.module} · ${location}`
  const body = item.state === 'question' ? questionBody(shown) : unsent(props) + definedBody(shown)
  return `<div class="v2-cov v2-cov-case">${wayBack(shown)}${heading(item.origin === 'person' && item.title.endsWith('…') ? item.expected : item.title, place, caseTag(props, item))}${review}${body}</div>`
}
