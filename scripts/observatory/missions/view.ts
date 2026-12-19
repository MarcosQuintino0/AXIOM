import { escapeHtml, numberLabel } from '../view/format.js'
import type {
  AttemptCost,
  Comparison,
  MissionChange,
  MissionDetail,
  MissionReport,
  SeriesReport,
  Stage,
  TokenColumns,
  VersionReport,
} from './types.js'

const stageNames: Record<Stage, string> = {
  interpretation: 'Interpretação',
  planning: 'Planejamento',
  execution: 'Execução',
  observation: 'Observação',
  report: 'Relato',
  'judge-material': 'Material do juiz',
  'judge-decision': 'Decisão do juiz',
}

const stageLabels: Record<string, string> = stageNames

const decisionLabels: Record<MissionDetail['decision'], string> = {
  proven: 'Correta com prova',
  'not-proven': 'Sem sucesso comprovado',
  abandoned: 'Abandonada',
  unknown: 'Indefinida: veredito ausente',
}

const changeLabels: Record<MissionChange, string> = {
  gain: 'Ganho',
  loss: 'Perda',
  unchanged: 'Sem mudança',
  'not-compared': 'Não comparada',
}

const comparisonLabels: Record<Comparison['status'], string> = {
  compared: 'Comparada com',
  baseline: 'Versão de referência pedida; não tem ganhos ou perdas próprios',
  first: 'Primeira versão da série; sem comparação',
  absent:
    'Limitação: o braço de referência pedido não existe nesta série; nenhuma comparação foi feita',
  ambiguous:
    'Limitação: o braço de referência pedido aparece em mais de uma versão desta série; nenhuma comparação foi feita',
}

function comparisonLine(item: Comparison | undefined): string {
  if (!item) return ''
  const base = item.baseline === null ? '' : ' ' + escapeHtml(item.baseline)
  const requested =
    item.reference === null ? '' : ' · referência pedida: ' + escapeHtml(item.reference)
  return `<p class="comparison">${comparisonLabels[item.status]}${base}${requested}</p>`
}

const actionLabels: Record<string, string> = {
  'complete-measurements': 'Completar as medições antes de comparar custo',
  'resolve-reference':
    'Indicar um braço de referência presente e único nesta série antes de alegar ganhos ou perdas',
  'investigate-regression': 'Investigar a regressão e conferir a evidência do veredito',
  'reduce-uncertainty': 'Registrar provas das etapas anteriores para reduzir a incerteza',
  'keep-monitoring': 'Manter o acompanhamento',
}

function value(number: number | null): string {
  return number === null ? 'não medido' : numberLabel(number)
}

function optional(text: string | null): string {
  return text === null ? 'não registrado' : escapeHtml(text)
}

function list(items: string[]): string {
  return items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : 'nenhuma'
}

function attemptList(items: AttemptCost[]): string {
  const rows = items.map(
    (item) =>
      `<li>Tentativa ${item.attempt}: ${escapeHtml(item.verdicts.join(', '))} · ${value(item.tokens)} tokens da operação · ${value(item.durationMs)} ms</li>`,
  )
  return `<ol>${rows.join('')}</ol>`
}

interface Located {
  series: number
  detail: MissionDetail
}

function decisionText(detail: MissionDetail): string {
  const verdicts = detail.attempts.at(-1)?.verdicts
  if (verdicts?.length && verdicts.every((v) => v === 'preparation: technical-failure'))
    return 'Bloqueio técnico no preparo · operação não avaliada'
  return decisionLabels[detail.decision]
}

function missionCard({ series, detail: d }: Located): string {
  const fields: [string, string][] = [
    ['Série', `<a href="#series-${series}">${series + 1}</a>`],
    ['Produto e entrega', escapeHtml(d.product + ' · ' + d.delivery)],
    ['Cliente', escapeHtml(d.client)],
    ['Modo', escapeHtml(d.configuration)],
    ['Esforço', escapeHtml(`pedido ${d.effort.requested} · observado ${d.effort.observed}`)],
    ['Skill e SHA', escapeHtml(d.skill + '@' + d.sha)],
    ['Braço', escapeHtml(d.arm)],
    ['Decisão', decisionText(d)],
    ['Primeira divergência', d.divergence === null ? 'nenhuma' : stageNames[d.divergence]],
    ['Esperado', optional(d.expected)],
    ['Ação', optional(d.action)],
    ['Observado', list(d.observed)],
    ['Prova', d.proof === null ? 'ausente' : `<code>${escapeHtml(d.proof)}</code>`],
    ['Falhas', list(d.failures)],
    ['Críticas', list(d.critical)],
    ['Tentativas e custos', attemptList(d.attempts)],
    ['Mudança', changeLabels[d.change]],
  ]
  const rows = fields.map(([name, text]) => `<dt>${name}</dt><dd>${text}</dd>`).join('')
  return `<article class="mission"><h3>${escapeHtml(d.mission)} · ${escapeHtml(d.arm)} · ${escapeHtml(d.sha)}</h3><dl>${rows}</dl></article>`
}

type Area = [string, Located[]]

function areas(report: MissionReport): Area[] {
  const items = report.series.flatMap((entry, series) =>
    entry.versions.flatMap((version) =>
      (version.details ?? []).map((detail) => ({ series, detail })),
    ),
  )
  return [...Map.groupBy(items, (item) => item.detail.family)].sort(([left], [right]) =>
    left.localeCompare(right, 'en'),
  )
}

/** Group mission outcomes by area and objective without merging series or averaging them. */
function areaSections(groups: Area[]): string {
  return groups
    .map(
      ([family, items], index) =>
        `<section id="area-${index}" class="area"><h2>Área · ${escapeHtml(family)}</h2>${items.map(missionCard).join('')}</section>`,
    )
    .join('')
}

function navigation(report: MissionReport, groups: Area[]): string {
  const links = [
    ...report.series.map(
      (entry, index) =>
        `<a href="#series-${index}">Série ${index + 1}: ${escapeHtml(entry.protocol)}</a>`,
    ),
    ...groups.map(([family], index) => `<a href="#area-${index}">Área ${escapeHtml(family)}</a>`),
  ]
  return links.length ? `<nav aria-label="Navegação">${links.join('')}</nav>` : ''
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
  return `<article class="panel"><h3>${escapeHtml(version.arm)} · ${escapeHtml(version.version)}</h3>${comparisonLine(version.comparison)}
    <p>${escapeHtml(version.date)} · <progress value="${cost.proven}" max="${Math.max(1, cost.missions)}" aria-label="Missões comprovadas"></progress></p>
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

function seriesSection(series: SeriesReport, index: number): string {
  const economy =
    series.economy === 'claimable' ? 'medições completas' : 'economia não comprovável nesta série'
  return `<section id="series-${index}"><h2>${escapeHtml(series.protocol)} · ${escapeHtml(series.client)}</h2>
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
  const groups = areas(report)
  const reference =
    report.reference === undefined
      ? ''
      : `<p class="comparison">Comparação explícita com o braço ${escapeHtml(report.reference)}, apenas dentro de cada série.</p>`
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.55 system-ui;background:#091322;color:#e6f0ff;max-width:1050px;margin:auto;padding:3%;overflow-wrap:anywhere}
h2,h3{color:#76dec4}section,article{border:1px solid #30455f;padding:1rem;border-radius:12px;margin:1rem 0;background:#121f32}
article{overflow:auto;background:#0b1829}td,th{text-align:left;padding:.45rem;border-bottom:1px solid #354459}
nav{display:flex;flex-wrap:wrap;gap:.4rem 1rem}a{color:#9cc8ff}a:focus-visible{outline:2px solid #76dec4}
dl{display:grid;grid-template-columns:minmax(8rem,max-content) 1fr;gap:.25rem 1rem}dt{color:#9fb3c8}dd{margin:0}code{color:#ffd58a}
.comparison{color:#ffd58a}progress{width:60%;accent-color:#76dec4}@media(max-width:620px){dl{display:block}dt{margin-top:.5rem}section,article{padding:.65rem}}
@media print{*{background:white!important;color:black!important}}</style><title>Medição operacional</title>
    <h1>Medição operacional das missões</h1>${navigation(report, groups)}${reference}
    ${report.series.map(seriesSection).join('')}${areaSections(groups)}${legacySection(report)}${extra}</html>\n`
}
