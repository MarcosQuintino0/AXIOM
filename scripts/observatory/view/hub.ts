import type { DependencyMap } from '../../engineering/map.js'
import { renderMap } from '../../engineering/render.js'
import { approved, passedGate, plan, type Result } from '../../gates/policy.js'
import type { OrbitGoalArea } from '../goals/index.js'
import type { EngineeringSnapshot, Observatory, SkillDetail } from '../types.js'
import { day, escapeHtml as escape, icon, numberLabel } from './format.js'
import { availableSeries, routing } from './trend.js'
import type { CampaignMeasurement } from './usage-data.js'

export interface DashboardRun {
  goals?: OrbitGoalArea[]
  unavailableStudies?: string[]
  map: DependencyMap
  results: Result[]
  campaigns?: CampaignMeasurement[] | undefined
}

function runStatus(run: DashboardRun) {
  const rules = plan('release')
  const rows = rules.map((rule) => {
    const matches = run.results.filter((entry) => entry.command === rule.command)
    const result = matches.length === 1 ? matches[0] : undefined
    const pass = !!result && passedGate(result)
    return { rule, result, pass }
  })
  const required = rows.filter((row) => row.rule.level === 'blocker')
  const count = required.filter((row) => row.pass).length
  const ok = approved(rules, run.results) && !run.map.issues.length
  return { rows, ok, count, total: required.length }
}

const guide: Record<string, string> = {
  'lint:policy': 'Os controles obrigatórios e os limites foram preservados?',
  typecheck: 'Os dados enviados de uma parte do projeto para outra têm o formato esperado?',
  lint: 'O código respeita os limites de tamanho, profundidade e complexidade?',
  'lint:architecture': 'Cada parte do sistema usa apenas as dependências permitidas?',
  'lint:duplicates': 'O código respeita o limite de repetição?',
  'format:check': 'Os arquivos seguem o mesmo padrão de escrita?',
  'lint:docs': 'A documentação está bem formatada?',
  'validar:skills': 'As instruções e os exemplos das skills estão completos?',
  'tools:check': 'As ferramentas necessárias para cada skill estão no catálogo?',
  'docs:check': 'Os exemplos funcionam e os links internos abrem?',
  'lint:integrity': 'Os testes mantiveram suas verificações ativas?',
  'lint:unused': 'Os arquivos e as dependências estão em uso?',
  'inspect:maintainability': 'O código passou sem avisos de manutenção?',
  'inspect:architecture': 'Foi possível verificar como os arquivos se relacionam?',
  test: 'Os testes automatizados passaram neste computador?',
  example: 'Uma missão de exemplo continua funcionando do início ao fim?',
}

function control({ rule, result, pass }: ReturnType<typeof runStatus>['rows'][number]) {
  const label = pass
    ? 'Passou'
    : !result || result.status === 'unavailable'
      ? 'Sem resultado'
      : 'Falhou'
  const notes = result?.warnings.map((note) => `<li>${escape(note)}</li>`).join('')
  const time = result ? numberLabel(result.durationMs / 1000) + ' s' : '—'
  return `<details class="control" data-state="${pass ? 'ok' : 'failed'}">
    <summary><span class="verdict">${label}</span><span><b>${escape(rule.title)}</b><small>${escape(guide[rule.command] ?? rule.title)}</small></span><small>${time}</small></summary>
    <div><p>${rule.level === 'blocker' ? 'Obrigatório' : 'Diagnóstico'} · <code>npm run ${escape(rule.command)}</code></p>
    ${pass ? '' : '<p>' + escape(rule.action) + '</p>'}${notes ? '<ul>' + notes + '</ul>' : ''}</div></details>`
}

function recent(run: DashboardRun) {
  const seconds = run.results.reduce((total, item) => total + item.durationMs, 0) / 1000
  const rows = run.campaigns
    ?.map(
      (row) =>
        '<li><b>' +
        (row.startedAt ? day(row.startedAt) : 'Data ausente') +
        '</b><small>' +
        (row.durationMs === null ? '—' : numberLabel(row.durationMs / 1000)) +
        ' s · ' +
        (row.tokens ?? '—') +
        ' tokens · ' +
        (row.distinct ?? '—') +
        ' defeitos confirmados</small></li>',
    )
    .join('')
  const missing = run.campaigns
    ? 'Sem campanhas locais registradas.'
    : 'Histórico de campanhas indisponível.'
  return `<section class="panel campaigns"><h2>Tempo e consumo</h2><p>Os controles desta execução levaram ${numberLabel(seconds)} segundos no total.</p>
 ${rows ? '<p>Até cinco campanhas locais, em ordem de registro temporal. O traço indica dado ausente. Compare apenas missões equivalentes.</p><ul>' + rows + '</ul>' : '<p>' + missing + '</p>'}</section>`
}

/** Recompute the decision from this run's results against the required release profile. */
export function controls(run: DashboardRun) {
  const { rows, ok, count, total } = runStatus(run)
  const sorted = rows.sort((a, b) => Number(a.pass) - Number(b.pass))
  return `<h1>Verificações de qualidade</h1>
    <p class="subtitle">${count} de ${total} controles obrigatórios passaram. ${ok ? 'A validação local terminou com sucesso.' : 'A validação está bloqueada. Confira as falhas ou os resultados ausentes.'} Abra uma linha para ver o comando e os detalhes.</p>
    <div class="panel controls">${sorted.map(control).join('')}</div>${recent(run)}`
}

const layers = [
  ['cli', 'Comandos', 'Recebem o pedido de QA.'],
  ['modules', 'Análises', 'Planejam e interpretam os testes.'],
  ['tools', 'Ferramentas', 'Executam ações e coletam dados.'],
  ['context', 'Contexto', 'Organiza fontes e referências.'],
  ['core', 'Núcleo', 'Mantém a sessão e as evidências.'],
  ['contracts', 'Contratos', 'Definem o formato dos dados.'],
] as const

/** Render the original interactive explorer in an isolated, network-independent document. */
export function architecture(map: DependencyMap) {
  const cards = layers
    .map(([folder, title, description]) => {
      const count = map.nodes.filter(
        (node) => node.path.startsWith('src/' + folder + '/') || node.path.startsWith(folder + '/'),
      ).length
      return `<li><b>${title}</b><small>${description}</small><code>${folder}/ · ${count}</code></li>`
    })
    .join('')
  return `<h1>Como o projeto funciona</h1>
 <p class="subtitle">Cada pasta tem uma responsabilidade. Os números indicam quantos arquivos estão dentro de cada pasta.</p>
 <ul class="layers">${cards}</ul>
 <h2>Explore as conexões</h2>
 <p class="subtitle">Escolha um arquivo. Veja de quais partes ele precisa e quais outras podem ser afetadas por uma mudança nele.</p>
 <iframe title="Mapa interativo de dependências" sandbox="allow-scripts" srcdoc="${escape(renderMap(map))}"></iframe>`
}

function growth(points: EngineeringSnapshot[]) {
  const first = points.at(0)
  const last = points.at(-1)
  if (!first || !last) return '<p>Sem histórico de testes publicado.</p>'
  const max = Math.max(1, ...points.map((p) => p.tests))
  const bars = points
    .map(
      (point, index) => `<li title="${day(point.date)} · ${escape(point.version)}">
    <b>${point.tests}</b><span style="height:${(point.tests / max) * 100}%"></span><small>${index + 1}</small></li>`,
    )
    .join('')
  return `<div class="chart-head"><div><h2>Testes aprovados</h2><p>Histórico de versões anteriores</p></div>
  <strong>${last.tests}</strong></div>
  <ol class="growth" aria-label="Testes aprovados por versão, da mais antiga à mais recente">${bars}</ol>
  <p class="footnote">De ${first.tests} a ${last.tests} testes em ${points.length} versões. Último registro de ${day(last.date)} em <code>${escape(last.version)}</code>. A quantidade mede o tamanho da suíte.</p>`
}

function learn(skills: SkillDetail[]) {
  const measures = [
    [
      'Escolha da skill',
      skills.filter((s) => s.series.some(routing)).length,
      'O agente escolheu a ferramenta certa?',
    ],
    [
      'Exercício orientado',
      skills.filter((s) => s.series.some((g) => g.kind === 'behavior' && !routing(g))).length,
      'Ele soube responder ao pedido?',
    ],
    [
      'Resultado funcional',
      skills.filter((s) => s.series.some((g) => g.kind === 'outcome')).length,
      'Ele resolveu a tarefa na prática?',
    ],
  ] as const
  return measures
    .map(
      ([
        title,
        count,
        detail,
      ]) => `<div class="measure"><b>${title}</b><span>${count} de ${skills.length}</span>
   <small>${detail}</small><div><i style="width:${(100 * count) / Math.max(1, skills.length)}%"></i></div></div>`,
    )
    .join('')
}

function highlights(data: Observatory) {
  const rows = data.skills.flatMap((skill) =>
    availableSeries(skill.series).flatMap((group, index) => {
      const points = group.points
      if (group.kind !== 'behavior' || points.length < 2 || points[0]?.round === undefined)
        return []
      const rates = points.map((point) => point.passed / point.total)
      if (new Set(rates).size < 2) return []
      const progression = points
        .map(
          (p) =>
            `<span class="${p.passed === p.total ? 'hit' : 'miss'}">${p.passed}/${p.total}</span>`,
        )
        .join(' → ')
      return [
        `<button data-group="${index}" data-skill="${escape(skill.name)}"><b>${escape(skill.name)}</b><small>${escape(group.metric)}</small><span>${progression}</span> ${icon('arrow')}</button>`,
      ]
    }),
  )
  if (!rows.length) return ''
  return `<section class="panel movements"><h2>Onde houve mudança?</h2><p>Acertos por rodada entre exercícios comparáveis. Cada fração mostra acertos e tentativas. Uma tentativa isolada ainda diz pouco sobre o desempenho geral.</p>${rows.join('')}</section>`
}

function maintenanceCount(rows: ReturnType<typeof runStatus>['rows']) {
  const maintenance = rows.find((row) => row.rule.command === 'inspect:maintainability')
  const warning = maintenance?.result
  return warning &&
    warning.status !== 'unavailable' &&
    (maintenance?.pass || warning.warnings.length)
    ? warning.warnings.length
    : '—'
}

/** Keep historical measurements and live checks in separate areas. Never infer an overall score. */
export function overview(data: Observatory, run: DashboardRun, insights = '') {
  const { count, total, ok, rows } = runStatus(run)
  const checks = data.skills.flatMap((skill) => skill.checks)
  const passed = checks.filter((check) => check.passed).length
  const alerts = maintenanceCount(rows)
  const status = ok && checks.length > 0 && checks.length === passed
  return `<div class="welcome"><div><h1>Visão geral</h1><p class="orbit-caption">Verificações desta revisão e resultados publicados em laboratório</p></div>
 <button class="signal ${status ? 'clear' : 'review'}" data-jump="quality">${icon(status ? 'check' : 'alert')} ${status ? 'Validação local aprovada' : 'Revisão necessária'}</button></div>
 <div class="tiles">
 <button data-jump="quality">${icon('tests')}Controles obrigatórios<b>${count}<small> de ${total}</small></b><small>Verificações aprovadas</small></button>
 <button data-jump="skills">${icon('skills')}Skills disponíveis<b>${data.skills.length}</b><small>${passed} de ${checks.length} testes de contrato passaram</small></button>
 <button data-jump="architecture">${icon('map')}Arquivos analisados<b>${run.map.nodes.length}</b><small>${run.map.issues.length} bloqueios de arquitetura</small></button>
 <button data-jump="quality">${icon('engineering')}Avisos de manutenção<b>${alerts}</b><small>${alerts === 0 ? 'Sem alertas nesta execução' : 'Consultar diagnóstico'}</small></button>
 </div>
 ${insights}
 <div class="duo"><section class="panel">${growth(data.engineering)}
 <button class="link" data-jump="engineering">Ver evolução do código ${icon('arrow')}</button></section>
 <section class="panel"><h2>O que já foi medido?</h2><p>Skills com pelo menos uma avaliação de cada tipo</p>
 ${learn(data.skills)}<button class="link" data-jump="skills">Explorar as skills ${icon('arrow')}</button></section></div>
 ${highlights(data)}`
}
