import { passedGate } from '../../gates/policy.js'
import type { Observatory } from '../types.js'
import { escapeHtml, icon, numberLabel } from './format.js'
import type { DashboardRun } from './hub.js'
import type { CampaignMeasurement } from './usage-data.js'
import { publishedExecutions, publishedUsage } from './usage-study.js'

const missing = 'Sem medição'
const clock = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'UTC',
})
const money = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 12,
})

function measured(value: number): string {
  return value > 0 && value < 0.01 ? '&lt; 0,01' : numberLabel(value)
}

function tokens(value: number | null): string {
  return value === null ? missing : measured(value) + ' tokens'
}

function duration(value: number | null): string {
  if (value === null) return missing
  return value >= 1000 ? measured(value / 1000) + ' s' : measured(value) + ' ms'
}

function estimate(value: number | null | undefined, currency: string): string {
  if (value == null) return missing
  const amount = value > 0 && value < 1e-12 ? '&lt; 0,000000000001' : money.format(value)
  return amount + ' ' + escapeHtml(currency)
}

function moment(timestamp: string | null): string {
  const date = timestamp === null ? NaN : Date.parse(timestamp)
  return Number.isFinite(date) && timestamp !== null
    ? `<time datetime="${escapeHtml(timestamp)}">${clock.format(date)} UTC</time>`
    : 'Data ausente'
}

function metrics(items: [label: string, value: string][], kind = ''): string {
  return `<dl class="orbit-usage__metrics ${kind}">${items
    .map(
      ([label, value]) =>
        `<div><dt>${label}</dt><dd${value === missing ? ' class="orbit-usage__missing"' : ''}>${value}</dd></div>`,
    )
    .join('')}</dl>`
}

function totals(campaign: CampaignMeasurement): string {
  return metrics(
    [
      ['Tokens', tokens(campaign.tokens)],
      ['Duração da campanha', duration(campaign.durationMs)],
      [
        'Defeitos distintos confirmados',
        campaign.distinct === null ? missing : numberLabel(campaign.distinct),
      ],
      ['Custo estimado', estimate(campaign.usage?.estimatedCost, campaign.usage?.currency ?? '')],
    ],
    'orbit-usage__tiles',
  )
}

function efficiency(campaign: CampaignMeasurement): string {
  const { distinct } = campaign
  if (distinct === null)
    return '<p class="orbit-usage__muted">A contagem de defeitos confirmados está ausente. As médias por defeito ficam indisponíveis.</p>'
  if (distinct === 0)
    return '<p class="orbit-usage__muted">A campanha registrou zero defeitos confirmados. As médias por defeito ficam indisponíveis.</p>'
  const rate = (count: number | null | undefined) => (count == null ? null : count / distinct)
  return metrics([
    ['Tokens por defeito', tokens(rate(campaign.tokens))],
    ['Tempo por defeito', duration(rate(campaign.durationMs))],
    [
      'Custo estimado por defeito',
      estimate(rate(campaign.usage?.estimatedCost), campaign.usage?.currency ?? ''),
    ],
  ])
}

function agentRows(usage: NonNullable<CampaignMeasurement['usage']>): string {
  return usage.agents
    .map(
      (agent, index) => `<li class="orbit-usage__agent">
        <div class="orbit-usage__agent-title"><b>Agente ${index + 1}</b><span>Modelo ${agent.modelNumber}</span></div>
        ${metrics([
          ['Total', tokens(agent.tokens)],
          ['Entrada', tokens(agent.input)],
          ['Saída', tokens(agent.output)],
          ['Cache na entrada', tokens(agent.cached)],
          ['Custo estimado', estimate(agent.estimatedCost, usage.currency)],
        ])}
      </li>`,
    )
    .join('')
}

function agentUsage(campaign: CampaignMeasurement): string {
  const { usage } = campaign
  if (!usage?.agents.length)
    return '<p class="orbit-usage__muted">O registro desta campanha está sem dados por agente e modelo.</p>'
  return `<p class="orbit-usage__muted">Os números de agente e modelo valem só nesta campanha. O cache já está incluído nos tokens de entrada.</p>
    <ul class="orbit-usage__agents">${agentRows(usage)}</ul>`
}

function noHistory(campaigns: DashboardRun['campaigns']): string {
  if (campaigns === undefined) return 'Histórico de campanhas indisponível nesta geração.'
  return 'Sem campanhas locais registradas.'
}

function scope(): string {
  return `<details class="orbit-usage__scope">
    <summary>Como ler estas medidas</summary>
    <ul>
      <li>O painel recebe até cinco campanhas do histórico local de medições. As datas usam UTC.</li>
      <li>As campanhas registram duração de relógio, tokens de entrada e saída e defeitos distintos informados como confirmados.</li>
      <li>O custo estimado usa os tokens registrados e a tarifa declarada no plano, na moeda da campanha. A cobrança efetiva fica indisponível nesta fonte.</li>
      <li>Um valor zero vem de uma medição. Campos sem medição ficam explícitos.</li>
      <li>As médias por defeito dividem os recursos de cada campanha pelo seu total de defeitos distintos confirmados. Compare campanhas com tarefa, dificuldade e critérios equivalentes.</li>
    </ul>
  </details>`
}

function campaignOrder(campaigns: CampaignMeasurement[]): CampaignMeasurement[] {
  return campaigns.toSorted((left, right) =>
    (right.startedAt ?? '').localeCompare(left.startedAt ?? ''),
  )
}

function jump(target: 'executions' | 'usage', label: string): string {
  return `<button type="button" class="orbit-usage__jump" data-jump="${target}">${label} ${icon('arrow')}</button>`
}

function latestCampaign(campaign: CampaignMeasurement): string {
  return `<section class="orbit-usage__card" aria-labelledby="usage-latest">
    <div class="orbit-usage__headline"><h2 id="usage-latest">Última campanha com data</h2><span>${moment(campaign.startedAt)}</span></div>
    ${totals(campaign)}
    <p class="orbit-usage__cost-note">O custo usa a tarifa declarada no plano. Cobrança efetiva indisponível.</p>
  </section>
  <section class="orbit-usage__card" aria-labelledby="usage-efficiency">
    <h2 id="usage-efficiency">Recursos por defeito confirmado</h2>
    ${efficiency(campaign)}
  </section>
  <section class="orbit-usage__card" aria-labelledby="usage-agents">
    <h2 id="usage-agents">Consumo por agente e modelo</h2>
    ${agentUsage(campaign)}
  </section>`
}

function usageEmpty(campaigns: DashboardRun['campaigns']): string {
  const reason = campaigns?.length
    ? 'As campanhas desta amostra estão sem data. Abra Execuções e missões para consultar as medições de cada registro.'
    : noHistory(campaigns)
  return `<section class="orbit-usage__card"><h2>Consumo por campanha</h2><p class="orbit-usage__muted">${reason}</p></section>`
}

/** Render campaign usage with a fixed campaign scope and explicit unknowns. */
export function usage(data: Observatory, run: DashboardRun): string {
  const latest =
    run.campaigns && campaignOrder(run.campaigns).find((entry) => entry.startedAt !== null)
  const study = publishedUsage(data.revision, run.unavailableStudies)
  return `<div class="orbit-usage">
    <header class="orbit-usage__header"><div><h1>Consumo e eficiência</h1>
    <p>Consulte os recursos usados nas campanhas locais de medição${study ? ' e a eficiência no estudo publicado' : ''}.</p></div>
    ${jump('executions', 'Ver execuções')}</header>
    ${latest ? latestCampaign(latest) + study : study + usageEmpty(run.campaigns)}
    ${scope()}
  </div>`
}

function campaignDetails(campaign: CampaignMeasurement): string {
  const { usage } = campaign
  const breakdown = usage
    ? metrics([
        ['Entrada', tokens(usage.input)],
        ['Saída', tokens(usage.output)],
        ['Cache na entrada', tokens(usage.cached)],
      ])
    : ''
  return `<div class="orbit-usage__detail">
    ${totals(campaign)}
    ${breakdown}
    <h3>Recursos por defeito confirmado</h3>
    ${efficiency(campaign)}
    <h3>Consumo por agente e modelo</h3>
    ${agentUsage(campaign)}
  </div>`
}

function campaignRow(campaign: CampaignMeasurement, index: number): string {
  return `<li><details class="orbit-usage__campaign">
    <summary><span><b>Campanha ${index + 1}</b><small>${moment(campaign.startedAt)}</small></span>
      <span class="orbit-usage__preview">${tokens(campaign.tokens)} <span aria-hidden="true">·</span> ${duration(campaign.durationMs)}</span></summary>
    ${campaignDetails(campaign)}
  </details></li>`
}

function campaignList(campaigns: DashboardRun['campaigns']): string {
  if (!campaigns?.length) return `<p class="orbit-usage__muted">${noHistory(campaigns)}</p>`
  return `<p class="orbit-usage__muted">Campanhas mais recentes primeiro. Abra uma linha para consultar o registro de medição.</p>
    <ol class="orbit-usage__campaigns">${campaignOrder(campaigns).map(campaignRow).join('')}</ol>`
}

function checks(data: Observatory, { results }: DashboardRun): string {
  const available = results.filter((entry) => entry.status !== 'unavailable')
  const passed = available.filter(passedGate).length
  const elapsed = available.length
    ? available.reduce((sum, item) => sum + item.durationMs, 0)
    : null
  const outcomes = available.length
    ? numberLabel(passed) + ' de ' + numberLabel(available.length)
    : missing
  return `<section class="orbit-usage__card" aria-labelledby="execution-checks">
    <h2 id="execution-checks">Controles desta geração</h2>
    <p class="orbit-usage__muted">Dados de validação local da revisão <code>${escapeHtml(data.revision.slice(0, 12))}</code>. A duração soma os comandos com resultado.</p>
    ${metrics([
      ['Controles aprovados', outcomes],
      [
        'Registros indisponíveis',
        results.length ? numberLabel(results.length - available.length) : missing,
      ],
      ['Duração somada', duration(elapsed)],
    ])}
    <button type="button" class="orbit-usage__jump" data-jump="quality">Ver verificações ${icon('arrow')}</button>
  </section>`
}

/** Render the same anonymized campaign sample alongside the current validation run. */
export function executions(data: Observatory, run: DashboardRun): string {
  return `<div class="orbit-usage">
    <header class="orbit-usage__header"><div><h1>Execuções e missões</h1>
    <p>Abra uma campanha para ver suas medições ou confira os controles desta geração do painel.</p></div>
    ${jump('usage', 'Ver consumo')}</header>
    <section class="orbit-usage__card" aria-labelledby="execution-campaigns">
      <h2 id="execution-campaigns">Campanhas locais</h2>
      ${campaignList(run.campaigns)}
      <p class="orbit-usage__cost-note">Para consultar tentativas e evidências do histórico privado, gere o painel com <code>npm run measure -- missions dashboard</code>.</p>
    </section>
    ${publishedExecutions(data.revision, run.unavailableStudies)}
    ${checks(data, run)}
    ${scope()}
  </div>`
}
