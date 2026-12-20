import { retrievalStudy } from '../goals/index.js'
import { icon, numberLabel } from './format.js'

const methods = { L: 'Lexical · BM25', S: 'Semântica', H: 'Híbrida' }
const sizes = ['4 a 6', '100', '1000'] as const
const strategies = ['L', 'S', 'H'] as const

// Published development set, not independent validation. Checked against the report in tests.
const investigations = [
  ['Escolher o que investigar', 'choose', 4, 6],
  ['Interpretar evidências', 'reading', 12, 12],
  ['Analisar um chamado', 'chamado', 2, 3],
  ['Explorar livremente', 'livre', 2, 8],
  ['Investigar regressões', 'regressao', 2, 3],
  ['Reproduzir um defeito', 'reproducao', 3, 3],
] as const

function hits(method: keyof typeof methods, size: (typeof sizes)[number]) {
  const row = retrievalStudy.find((item) => item.method === method && item.size === size)
  if (!row) throw new Error('Missing published study observation')
  return row
}

function series(method: keyof typeof methods) {
  const points = sizes.map((size, index) => {
    const count = hits(method, size).topThree
    return { x: index * 48 + 2, y: 100 - (count / 24) * 100, count }
  })
  const coords = points.map(({ x, y }) => x + ',' + y).join(' ')
  const line = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline vector-effect="non-scaling-stroke" fill="none" stroke="currentColor" stroke-width="2.7" points="${coords}"/></svg>`
  return `<div class="orbit-trace orbit-${method}">${line}${points.map(({ x, y, count }) => `<span style="left:${x}%;top:${y}%" title="${methods[method]} · ${count} de 24"></span>`).join('')}</div>`
}

function chart() {
  const labels = strategies
    .map((method) => `<span class="orbit-${method}"><i></i>${methods[method]}</span>`)
    .join('')
  const ticks = [24, 18, 12, 6, 0]
    .map((value) => `<div style="top:${100 - (value / 24) * 100}%"><span>${value}</span></div>`)
    .join('')
  const alt = strategies
    .map(
      (method) =>
        methods[method] + ' ' + sizes.map((size) => hits(method, size).topThree).join(', '),
    )
    .join('. ')
  return `<section class="panel orbit-chart"><h2>Busca em acervos maiores</h2>
 <p>Em quantas das 24 consultas a fonte certa ficou entre as três primeiras?</p>
 <div class="orbit-legend">${labels}</div>
 <div class="orbit-plot" role="img" aria-label="Acertos antes do corte, com 4 a 6, 100 e 1.000 documentos. ${alt}">
 ${ticks}${strategies.map(series).join('')}</div>
 <div class="orbit-axis"><span>4 a 6</span><span>100</span><span>1.000 documentos</span></div>
 <p class="orbit-source">EXP-0015 · Antes do corte de confiança · Mesmas consultas em cada tamanho</p></section>`
}

/** The home page distinguishes a published study from the live checkout's checks. */
export function studyPreview(unavailable: readonly string[] = ['EXP-0013', 'EXP-0015']) {
  if (unavailable.includes('EXP-0015') || unavailable.includes('EXP-0013'))
    return '<section class="panel orbit-study"><h2>Prioridades em revisão</h2><p>Uma fonte de laboratório está ausente ou mudou. Os destaques dependem da conferência dos resultados.</p><button class="link" data-jump="laboratory">Ver fontes e disponibilidade</button></section>'
  return `<div class="orbit-row">${chart()}<section class="panel orbit-priorities">
 <h2>Onde investigar primeiro?</h2><p>Resultados de laboratório · Amostras pequenas</p>
 <button data-jump="laboratory"><b>Busca semântica</b><span>De 20 para 9 acertos em 24 quando o acervo chega a mil documentos.</span></button>
 <button data-jump="goals" data-area="investigation" data-goal-id="investigation-detection"><b>Detectar o defeito em exploração livre</b><span>2 de 8 casos (25%) · Meta proposta de 90%. Amostra insuficiente.</span></button>
 <button data-jump="diagnosis"><b>Metas que pedem atenção</b><span>Confira os bloqueios e as medições que faltam.</span></button>
 </section></div>`
}

function matrix() {
  const body = strategies
    .map((method) =>
      sizes
        .map((size) => {
          const row = hits(method, size)
          return `<tr><th scope="row" class="orbit-${method}">${methods[method]}${method === 'H' ? ' · sem corte' : ''}</th><td>${size === '1000' ? '1.000' : size}</td><td>${row.first}/24</td><td>${row.topThree}/24</td><td>${row.useful}/${row.sent}</td><td>${numberLabel((100 * row.useful) / row.sent)}%</td><td>${row.abstained}/12</td></tr>`
        })
        .join(''),
    )
    .join('')
  return `<section class="panel orbit-study"><h2>Classificação e entrega</h2>
 <p>As duas primeiras medidas contam as 24 consultas com resposta antes do corte. A precisão divide os envios úteis por todos os envios, inclusive os indevidos. Nas 12 consultas sem resposta, o certo era não enviar nada.</p>
 <div class="orbit-scroll" tabindex="0" role="region" aria-label="Dados da recuperação">
 <table><caption>EXP-0015 · 36 consultas repetidas em nove condições</caption>
 <thead><tr>${['Busca', 'Documentos', '1º lugar', 'Entre três', 'Úteis / enviados', 'Precisão', 'Abstenções corretas'].map((s) => '<th scope="col">' + s + '</th>').join('')}</tr></thead><tbody>${body}</tbody></table></div>
 <p>A híbrida não encontrou corte elegível. O diagnóstico sem corte não é uma candidata aprovada. A busca literal recuperou zero fontes úteis na referência inicial, sem série por tamanho.</p>
 <small>Fontes · evals/results/busca-retomada.md e evals/baselines/busca-retomada.md</small></section>`
}

function delivery() {
  const base = hits('S', '4 a 6')
  const steps = [
    ['Consultas com resposta', 24],
    ['Fonte entre as três primeiras', base.topThree],
    ['Fonte em primeiro lugar', base.first],
    ['Entrega correta ao receptor de teste', base.useful],
  ] as const
  return `<section class="panel orbit-study"><h2>O que chegou ao receptor?</h2><p>Busca semântica · 4 a 6 documentos</p>
 ${steps.map(([label, count]) => `<div class="orbit-step"><span>${label}</span><b>${count}/24</b><meter min="0" max="24" value="${count}">${count}</meter></div>`).join('')}
 <p>O receptor não usava IA. Não há medição de uso pelo agente nem de contribuição para encontrar defeitos.</p></section>`
}

function investigation() {
  return `<section class="panel orbit-study"><h2>Investigation Intelligence</h2><p>EXP-0013 · Referência B em laboratório aberto</p>
 ${investigations.map(([label, code, n, d]) => `<div class="orbit-step" data-block="${code}"><span>${label}</span><b>${n}/${d}</b><meter min="0" max="${d}" value="${n}">${n}</meter></div>`).join('')}
 <p>Amostras pequenas. Reproduzir 3 de 3 casos não garante sucesso em outros sistemas.</p>
 <small>Fonte · evals/results/investigacao-f3.md</small></section>`
}

/** Do not combine development observations across conditions or treat ranking as delivery. */
export function laboratory(unavailable: readonly string[] = ['EXP-0013', 'EXP-0015']) {
  const missing = (id: string) =>
    '<p class="panel orbit-study">' +
    id +
    ' · Fonte ausente ou alterada. Resultados em revisão.</p>'
  const discovery = unavailable.includes('EXP-0013') ? missing('EXP-0013') : investigation()
  const heading =
    '<h1>Laboratórios</h1><p class="subtitle">Resultados publicados em ambientes sintéticos. Não representam o desempenho em produção.</p>'
  if (unavailable.includes('EXP-0015')) return heading + missing('EXP-0015') + discovery
  return `${heading}
 <div class="orbit-row">${chart()}<section class="panel orbit-study"><h2>Por que a busca não avançou?</h2>
 <p>O experimento exigia entregar a fonte certa entre as três primeiras em pelo menos <b>22 de 24</b> consultas na base pequena.</p>
 <p>O melhor resultado antes do corte foi <b>20 de 24</b>. Nenhuma estratégia chegou à confirmação independente.</p>
 <p>A meta proposta de 95% é outra referência. Ela não mudou a decisão do experimento.</p><button class="link" data-jump="goals" data-area="knowledge" data-goal-id="knowledge-recall-at-3">Conferir meta de busca ${icon('arrow')}</button></section></div>
 ${matrix()}<div class="orbit-row">${delivery()}${discovery}</div>`
}
