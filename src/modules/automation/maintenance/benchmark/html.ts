import { esc } from '../map/html.js'
import { renderCohorts, renderCost } from './html-cohorts.js'
import {
  renderComparisons,
  renderEstimates,
  renderProblems,
  renderProfiles,
  renderQualification,
  translate,
} from './html-sections.js'
import { style } from './html-style.js'
import type { BenchmarkReport, LaboratoryReport, Purpose } from './model.js'

const CSP = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"

function overview({ purpose, status, coverage }: BenchmarkReport) {
  const list = (items: string[]) => items.map((item) => esc(item)).join(', ') || 'nenhum'
  return (
    `<p>Finalidade: <b>${esc(translate(purpose))}</b>. Situação geral: <b>${esc(translate(status))}</b>.</p>` +
    '<p class="notice">Esta ferramenta não concede aceite. A decisão é de uma pessoa.</p>' +
    (purpose === 'diagnostic'
      ? '<p class="notice">Diagnóstico: este relatório mede e não qualifica nenhum perfil.</p>'
      : '') +
    `<p>Laboratórios exigidos: ${list(coverage.required)}. Cobertos: ${list(coverage.covered)}. ` +
    `Ausentes: ${list(coverage.missing)}.</p>` +
    (coverage.reasons.length
      ? `<p>Pendências de cobertura: ${list(coverage.reasons.map(translate))}.</p>`
      : '')
  )
}

function laboratory(lab: LaboratoryReport, index: number, purpose: Purpose) {
  return (
    `<section aria-labelledby="lab-${index}"><h2 id="lab-${index}">Laboratório ${esc(lab.id)}</h2>` +
    `<p>Produto: <b>${esc(lab.product)}</b>. Versão: <b>${esc(lab.version)}</b>. ` +
    `Ambiente: <b>${esc(lab.environment)}</b>. Referência: <b>${esc(lab.reference)}</b>.</p>` +
    renderProfiles(lab.performance.profiles) +
    renderCost(lab.cost) +
    renderComparisons(lab.performance.comparisons) +
    renderProblems(lab.performance, lab.runs) +
    renderEstimates(lab.distribution, lab.adaptive) +
    renderQualification(lab.qualification, purpose === 'diagnostic') +
    '</section>'
  )
}

/** Self-contained offline page: inline style, no script, no external resource and no date. */
export function renderBenchmark(report: BenchmarkReport): string {
  const links = report.laboratories
    .map(({ id }, index) => `<li><a href="#lab-${index}">${esc(id)}</a></li>`)
    .join('')
  const sections = report.laboratories.map((lab, index) => laboratory(lab, index, report.purpose))
  return (
    '<!doctype html>\n<html lang="pt-BR"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">` +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    `<title>Desempenho da suíte de API</title><style>${style}</style></head><body>` +
    `<header><h1>Desempenho da suíte de API</h1>${overview(report)}` +
    `<nav aria-label="Laboratórios"><ul>${links}</ul></nav></header>` +
    `<main>${renderCohorts(report)}${sections.join('')}</main></body></html>\n`
  )
}
