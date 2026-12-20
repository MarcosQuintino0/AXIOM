import { icon, numberLabel } from './format.js'
import type { DashboardRun } from './hub.js'
import { evidence } from './research-model.js'
import { operationStudy } from './usage-study-data.js'

const tokenParts = ['Entrada', 'Saída', 'Cache lido', 'Cache gravado'] as const
const armNames = ['A · Referência', 'B · Candidata'] as const
const operatorMoney = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2 })
type Sample = (typeof operationStudy.samples)[number]
type Arm = Sample['arms'][number]

function tokenTotal(arm: Arm): number {
  return arm.parts.reduce<number>((sum, part) => sum + part, 0)
}

const chartLimit = Math.max(
  ...operationStudy.samples.flatMap((sample) => sample.arms.map(tokenTotal)),
)

function available(unavailable: DashboardRun['unavailableStudies']): boolean {
  return unavailable !== undefined && !unavailable.includes(operationStudy.id)
}

function money(dollars: number): string {
  return 'US$ ' + operatorMoney.format(dollars)
}

function signed(value: number): string {
  if (value > 0) return '+' + numberLabel(value)
  return value < 0 ? '−' + numberLabel(-value) : '0'
}

function armBar(arm: Arm, label: string, total: number): string {
  const segments = arm.parts
    .map(
      (part, index) =>
        `<span data-token-part="${index}" style="width:${(part / chartLimit) * 100}%"></span>`,
    )
    .join('')
  return `<div class="orbit-usage__arm">
    <div><strong>${label}</strong><span>${arm.correct} de ${total} acertos</span></div>
    <div class="orbit-usage__bar" aria-hidden="true">${segments}</div>
    <p>${numberLabel(tokenTotal(arm))} tokens · ${money(arm.dollars)} estimados</p>
  </div>`
}

function tokenChart(): string {
  const panels = operationStudy.samples
    .map(
      (sample) => `<section class="orbit-usage__study-panel">
        <h3>${sample.label}</h3>
        ${armBar(sample.arms[0], armNames[0], sample.count)}
        ${armBar(sample.arms[1], armNames[1], sample.count)}
      </section>`,
    )
    .join('')
  const legend = tokenParts
    .map(
      (part, index) =>
        `<li><span data-token-part="${index}" aria-hidden="true"></span>${part}</li>`,
    )
    .join('')
  return `<figure class="orbit-usage__figure">
    <figcaption>Composição dos tokens do operador. Todas as barras usam a mesma escala, de 0 a ${numberLabel(chartLimit)} tokens.</figcaption>
    <ul class="orbit-usage__legend">${legend}</ul>
    <div class="orbit-usage__study-grid">${panels}</div>
  </figure>`
}

function armDetails(arm: Arm): string[] {
  return [
    numberLabel(arm.seconds) + ' s',
    ...arm.parts.map(numberLabel),
    numberLabel(tokenTotal(arm) / arm.correct),
    numberLabel(arm.wilson[0]) + ' a ' + numberLabel(arm.wilson[1]) + '%',
    numberLabel(arm.incomplete),
  ]
}

function detailsTable(sample: Sample): string {
  const metrics = [
    'Duração mediana',
    ...tokenParts,
    'Tokens por acerto',
    'IC 95% de Wilson para a taxa de acerto',
    'Tentativas não concluídas',
  ]
  const reference = armDetails(sample.arms[0])
  const candidate = armDetails(sample.arms[1])
  const rows = metrics
    .map(
      (label, index) =>
        `<tr><th scope="row">${label}</th><td>${reference[index]}</td><td>${candidate[index]}</td></tr>`,
    )
    .join('')
  return `<table class="orbit-usage__study-table"><caption>${sample.label} · ${sample.count} por braço</caption>
    <thead><tr><th scope="col">Indicador</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
    <tbody>${rows}</tbody></table>`
}

function studyLinks(revision: string): string {
  return `<div class="orbit-usage__study-links">
    <button type="button" class="orbit-usage__jump" data-jump="goals" data-area="orchestration" data-goal-id="orchestration-supported-decisions">Ver metas de Orquestração ${icon('arrow')}</button>
    ${evidence(operationStudy.report, revision, 'Relatório público do EXP-0009')}
  </div>`
}

/** Show only the reviewed public study, independently of local campaign availability. */
export function publishedUsage(
  revision: string,
  unavailable: DashboardRun['unavailableStudies'],
): string {
  if (!available(unavailable)) return ''
  return `<section class="orbit-usage__card orbit-usage__published" aria-labelledby="usage-study">
    <h2 id="usage-study">Qualidade e consumo no EXP-0009</h2>
    <p class="orbit-usage__muted">Estudo publicado em 19/12/2026, com duas estratégias em ambiente de teste. Nos pedidos o acerto mede interpretação. Nas missões, mede decisão sustentada por prova.</p>
    ${tokenChart()}
    <p class="orbit-usage__muted">Os valores em dólares são estimativas dos operadores. O julgamento somou cerca de ${money(operationStudy.judgeDollars)} em separado. Cobrança efetiva indisponível no relatório.</p>
    <details class="orbit-usage__study-details"><summary>Ver duração, contadores e intervalos de confiança</summary>
      <div class="orbit-usage__study-grid">${operationStudy.samples.map(detailsTable).join('')}</div>
    </details>
    ${studyLinks(revision)}
  </section>`
}

function pairTable(): string {
  const interrupted = new Set<number>(operationStudy.interrupted)
  const rows = operationStudy.missionPairs
    .map(([score, seconds, tokens], index) => {
      const pair = index + 1
      const outcome = score < 0 ? 'Perda (−1)' : score > 0 ? 'Ganho (+1)' : 'Igual (0)'
      const refusal = interrupted.has(pair) ? '<small>Recusa de B</small>' : ''
      return `<tr><th scope="row">${pair}${refusal}</th><td data-outcome="${score}">${outcome}</td><td>${signed(seconds)} s</td><td>${signed(tokens)}</td></tr>`
    })
    .join('')
  return `<table class="orbit-usage__study-table orbit-usage__pair-table">
    <caption>Diferenças por par, candidata (B) menos referência (A)</caption>
    <thead><tr><th scope="col">Par</th><th scope="col">Acerto</th><th scope="col">Tempo</th><th scope="col">Tokens</th></tr></thead>
    <tbody>${rows}</tbody></table>`
}

/** Present the reported outcome and anonymous pair deltas without loading the trial records. */
export function publishedExecutions(
  revision: string,
  unavailable: DashboardRun['unavailableStudies'],
): string {
  if (!available(unavailable)) return ''
  const { timePercent, tokenPercent, signTestP } = operationStudy.missionDelta
  const missions = operationStudy.samples[2]
  return `<section class="orbit-usage__card orbit-usage__published" aria-labelledby="execution-study">
    <h2 id="execution-study">Missões pareadas do EXP-0009</h2>
    <p class="orbit-usage__muted">Estudo publicado em 19/12/2026, com ${missions.count} pares avaliados em dois sistemas locais. A entrada de referência foi mantida.</p>
    <dl class="orbit-usage__metrics orbit-usage__tiles">
      <div><dt>Decisões com prova · A</dt><dd>${missions.arms[0].correct} de ${missions.count}</dd></div>
      <div><dt>Decisões com prova · B</dt><dd>${missions.arms[1].correct} de ${missions.count}</dd></div>
      <div><dt>Tempo mediano de B vs. A</dt><dd>${signed(timePercent)}%</dd></div>
      <div><dt>Tokens totais de B vs. A</dt><dd>${signed(tokenPercent)}%</dd></div>
    </dl>
    <p class="orbit-usage__muted">A candidata teve um ganho e cinco perdas em acerto. O teste de sinais bilateral nos pares discordantes deu p = ${numberLabel(signTestP)}. A vantagem operacional ficou sem demonstração. Os dois braços ficaram abaixo dos 23 acertos exigidos nos 24 pedidos inéditos.</p>
    <details class="orbit-usage__study-details"><summary>Inspecionar os 12 pares anônimos</summary>
      ${pairTable()}
      <p class="orbit-usage__muted">As recusas de B nos pares 5 e 10 contam no denominador. Nesses pares, os consumos e tempos menores cobrem tentativas interrompidas. O tempo inclui a ponte e pode refletir carga local. Tempo humano sem medição. Os seis efeitos críticos eram sintéticos. Descoberta fora do laboratório ficou sem estimativa.</p>
    </details>
    ${studyLinks(revision)}
  </section>`
}
