import type {
  Authority,
  Execution,
  MapArea,
  MapRow,
  MapTest,
} from '../../../contracts/product-map.js'
import { escapeHtml } from '../../dashboard/html.js'
import { coverageBar, coverageRatio, coverageValue, executionAlerts } from './counts.js'
import { attemptHistory, executionLabels } from './execution.js'
import { icon } from './icons.js'

const authorityLabels: Record<Authority, string> = {
  approved: 'Aprovado',
  candidate: 'Em revisão',
  conflict: 'Em conflito',
  stale: 'Desatualizado',
}

function rowBasis(row: MapRow): string {
  if (row.authority !== 'approved') return authorityLabels[row.authority]
  if (!row.reviewer) return 'Em revisão'
  if (row.mode === 'manual') return 'Manual'
  if (row.covered) return ''
  return row.tests.length ? 'Sem teste revisado' : 'Sem teste'
}

function bindingEvidence(test: MapTest): string {
  const result = test.credited ? '' : ' · Sem crédito na cobertura'
  return `<li><code>${escapeHtml(test.id)}</code> · ${escapeHtml(test.test)} · ${executionLabels[test.execution]}${result}
    ${test.assertion ? `<p>Verificação · ${escapeHtml(test.assertion)}</p>` : ''}
    ${attemptHistory(test.attempts)}</li>`
}

function evidence(row: MapRow): string {
  const reasons = row.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join('')
  const bindings = row.tests.map(bindingEvidence).join('')
  return `<details class="evidence"><summary title="Evidências do critério">${icon('info')}<span class="sr-only">Evidências do critério</span></summary>
    <div class="evidence-body"><p><code>${escapeHtml(row.id)}</code> · Revisão ${escapeHtml(row.revision)}</p>
    <p>Fonte · ${escapeHtml(row.source)}</p>
    ${row.reviewer ? `<p>Revisão por ${escapeHtml(row.reviewer)}</p>` : ''}
    ${reasons ? `<ul>${reasons}</ul>` : ''}${bindings ? `<ul>${bindings}</ul>` : ''}</div></details>`
}

function bindingList(tests: MapTest[]): string {
  return `<ul class="bindings">${tests
    .map(
      (test) =>
        `<li><code>${escapeHtml(test.id)}</code><span>${executionLabels[test.execution]}${test.credited ? '' : ' · Sem crédito'}</span></li>`,
    )
    .join('')}</ul>`
}

function executionIcon(execution: Execution | undefined): string {
  if (execution === 'passed') return icon('yes')
  if (execution === 'failed') return icon('no')
  return icon('missing')
}

function displayedTest(row: MapRow): string {
  return row.tests.length > 1 ? `${row.tests.length} testes` : (row.tests[0]?.id ?? '')
}

function rowItem(row: MapRow): string {
  const basis = rowBasis(row)
  const execution = row.covered || row.execution !== 'not-run' ? row.execution : undefined
  const label = execution ? executionLabels[execution] : basis
  const shownTest = displayedTest(row)
  const layout = shownTest.length > 10 ? ' long-id' : ''
  return `<li class="item">
    <div class="test ${execution ?? 'missing'}${layout}">${executionIcon(execution)}
    <span class="tid">${escapeHtml(shownTest)}</span><span class="name">${escapeHtml(row.expected)}</span>
    <span class="status">${label}${execution && basis ? `<small>${basis}</small>` : ''}</span></div>
    ${row.tests.length > 1 ? bindingList(row.tests) : ''}
    ${evidence(row)}</li>`
}

/** Render a screen or operation with native disclosure and an accessible list of criteria. */
export function areaDetail(area: MapArea): string {
  const warnings = executionAlerts(area)
  const failure = warnings ? `<span class="failpin">(${warnings})</span>` : ''
  const operation = area.operation ? `<small>${escapeHtml(area.operation)}</small>` : ''
  const ratio = area.eligible ? coverageRatio(area) : ''
  const rows = area.rows.length ? `<ul class="tests">${area.rows.map(rowItem).join('')}</ul>` : ''
  return `<details class="group"><summary>
    <span class="title">${escapeHtml(area.name)}${failure}${operation}</span>
    <span class="ratio">${ratio}</span>${coverageBar(area)}
    <b class="val${area.percent === null ? ' empty-value' : ''}">${coverageValue(area)}</b>${icon('down')}</summary>
    ${rows || '<p class="no-areas">Nenhum critério catalogado.</p>'}</details>`
}
