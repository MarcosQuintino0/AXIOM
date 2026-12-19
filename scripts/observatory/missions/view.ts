import { escapeHtml, numberLabel } from '../view/format.js'
import type { MissionReport, SeriesReport, TokenColumns, VersionReport } from './types.js'

const stageLabels: Record<string, string> = {
  interpretation: 'Interpretação',
  planning: 'Planejamento',
  execution: 'Execução',
  observation: 'Observação',
  report: 'Relato',
  'judge-material': 'Material do juiz',
  'judge-decision': 'Decisão do juiz',
}

const actionLabels: Record<string, string> = {
  'complete-measurements': 'Completar as medições antes de comparar custo',
  'investigate-regression': 'Investigar a regressão e conferir a evidência do veredito',
  'reduce-uncertainty': 'Registrar provas das etapas anteriores para reduzir a incerteza',
  'keep-monitoring': 'Manter o acompanhamento',
}

function value(number: number | null): string {
  return number === null ? 'não medido' : numberLabel(number)
}

function action(code: string): string {
  const stage = code.replace(/^review-/, '')
  return actionLabels[code] ?? 'Revisar a etapa ' + (stageLabels[stage] ?? escapeHtml(stage))
}

function columns(label: string, item: TokenColumns): string {
  const cells = [item.input, item.output, item.cacheRead, item.cacheWrite, item.total]
  return `<tr><th>${label}</th>${cells.map((cell) => `<td>${value(cell)}</td>`).join('')}</tr>`
}

function ratio(version: VersionReport): string {
  const { cost } = version
  if (cost.reason === 'incomplete') return 'Indefinida: há contadores ausentes; não alegue economia'
  if (cost.reason === 'no-successes')
    return `Indefinida: ${value(cost.operator.total)} tokens e zero sucessos`
  return value(cost.tokensPerProven)
}

function firstFailures(version: VersionReport): string {
  const items = Object.entries(version.attributions).filter(([, item]) => item.first !== null)
  if (!items.length) return '<p>Nenhuma divergência observada.</p>'
  const rows = items.map(([mission, item]) => {
    const doubt = item.uncertain.length ? 'incerta: ' + item.uncertain.join(', ') : 'observada'
    const affected = item.affected.map((name) => stageLabels[name] ?? name).join(', ') || '—'
    return `<li><b>${escapeHtml(mission)}</b> · ${stageLabels[item.first ?? ''] ?? ''} · causa ${escapeHtml(doubt)} · afeta ${affected}</li>`
  })
  return `<ul>${rows.join('')}</ul>`
}

function componentRows(version: VersionReport): string {
  return version.components
    .map(
      (point) =>
        `<tr><th>${stageLabels[point.stage] ?? point.stage}</th><td>${point.firstFailures}/${point.denominator}</td><td>${point.uncertain}</td></tr>`,
    )
    .join('')
}

function versionCard(version: VersionReport): string {
  const { cost } = version
  return `<article class="panel"><h3>${escapeHtml(version.arm)} · ${escapeHtml(version.version)}</h3>
    <p>Missões corretas com prova: ${cost.proven}/${cost.missions} · abandonadas: ${cost.abandoned}</p>
    <p>Tokens por missão correta com prova: ${ratio(version)}</p>
    <p>Tempo mediano: ${value(cost.medianMs)} ms · tempo humano: ${value(cost.humanMs)} ms · intervenções: ${value(cost.interventions)} · custo do cliente: ${value(cost.clientCost)} ${escapeHtml(cost.currency ?? '')}</p>
    <p>Regressões: ${version.regressions.map(escapeHtml).join(', ') || 'nenhuma'} · ganhos: ${version.gains.map(escapeHtml).join(', ') || 'nenhum'}</p>
    <table><tr><th></th><th>Entrada</th><th>Saída</th><th>Cache lido</th><th>Cache gravado</th><th>Total</th></tr>
    ${columns('Operação', cost.operator)}${columns('Juiz', cost.judge)}${columns('Preparação', cost.preparation)}</table>
    <h4>Primeira falha observável</h4>${firstFailures(version)}
    <table><tr><th>Componente</th><th>Primeiras falhas</th><th>Incertas</th></tr>${componentRows(version)}</table>
    <p><b>Próxima ação:</b> ${action(version.action)}</p></article>`
}

function seriesSection(series: SeriesReport): string {
  const economy =
    series.economy === 'claimable' ? 'medições completas' : 'economia não comprovável nesta série'
  return `<section><h2>${escapeHtml(series.protocol)} · ${escapeHtml(series.client)}</h2>
    <p>${escapeHtml(series.context ?? '')}</p><p>${series.tasks.length} missões · ${economy}</p>${series.versions.map(versionCard).join('')}</section>`
}

function legacySection(report: MissionReport): string {
  return report.legacy
    .map((item) => {
      const rows = item.criteria
        .map(
          (c) =>
            `<li>${escapeHtml(c.name)}: ${escapeHtml(c.status)} (${escapeHtml(c.detail)})</li>`,
        )
        .join('')
      return `<section class="panel"><h2>Histórico agregado · ${escapeHtml(item.source)}</h2>
        <p>Decisão: ${escapeHtml(item.decision)}. Resumo publicado, sem pares ou tentativas.</p><ul>${rows}</ul></section>`
    })
    .join('')
}

/** Render mission measurements apart from the permanent product metrics. */
export function renderMissions(report: MissionReport): string {
  const incompatible = report.incompatible
    .map((item) => `<li>${escapeHtml(item.file)}: ${escapeHtml(item.schema)}</li>`)
    .join('')
  const extra = incompatible
    ? `<section><h2>Versões incompatíveis</h2><ul>${incompatible}</ul></section>`
    : ''
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.55 system-ui;background:#091322;color:#e6f0ff;max-width:1050px;margin:auto;padding:3%;overflow-wrap:anywhere}
h2,h3{color:#76dec4}section,article{border:1px solid #30455f;padding:1rem;border-radius:12px;margin:1rem 0;background:#121f32}
article{overflow:auto;background:#0b1829}td,th{text-align:left;padding:.45rem;border-bottom:1px solid #354459}
@media print{*{background:white!important;color:black!important}}</style><title>Medição operacional</title>
    <h1>Medição operacional das missões</h1>
    ${report.series.map(seriesSection).join('')}${legacySection(report)}${extra}</html>\n`
}
