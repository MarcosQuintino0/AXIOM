import { escapeHtml, icon } from './format.js'
import { evidence } from './research-model.js'

interface Study {
  id: string
  title: string
  hypothesis: string
  execution: string
  adoption: string
  outcome: string
  primary: string
  denominator: string
  limitation: string
  baseline: string
  report: string
  decision?: string
  laboratory?: true
}

const studies: Study[] = [
  {
    id: 'EXP-0015',
    title: 'Recuperação antes da investigação',
    hypothesis: 'Localizar referências úteis sem conhecer a chave ajuda a comprovar defeitos?',
    execution: 'Triagem encerrada',
    adoption: 'Referência mantida',
    outcome: 'Nenhuma estratégia alcançou o mínimo exigido para avançar.',
    primary: '20 de 24',
    denominator:
      'melhor resultado entre as três primeiras posições, antes do corte. Após o corte, a entrega exigia pelo menos 22 de 24.',
    limitation:
      'A comparação operacional ficou sem medição. A confirmação independente permaneceu fechada.',
    baseline: 'evals/baselines/busca-retomada.md',
    report: 'evals/results/busca-retomada.md',
    laboratory: true,
  },
  {
    id: 'EXP-0014',
    title: 'Da consulta à decisão',
    hypothesis: 'Entregar uma regra localizada sem chave aumenta o número de defeitos comprovados?',
    execution: 'Candidata interrompida',
    adoption: 'Referência mantida',
    outcome: 'A candidata R parou na triagem. Nenhum par operacional foi válido.',
    primary: '2 de 24',
    denominator:
      'fontes úteis encontradas por R entre três posições, com 12 de 12 abstenções corretas.',
    limitation: 'O custo por alvo e o efeito sobre a descoberta de defeitos ficaram sem medição.',
    baseline: 'evals/baselines/busca-f31.md',
    report: 'evals/results/busca-f31.md',
  },
  {
    id: 'EXP-0010',
    title: 'Coordenação e releitura',
    hypothesis: 'Uma releitura pelo mesmo operador melhora a decisão por token?',
    execution: 'Extensão executada',
    adoption: 'Releitura obrigatória rejeitada',
    outcome:
      'D comprovou 4 de 4 missões abertas e B comprovou 3 de 4. D consumiu 38,4% mais tokens nas missões.',
    primary: '33 de 36',
    denominator:
      'pedidos interpretados corretamente na extensão por D, ante 34 de 36 na referência B.',
    limitation:
      'A coleta precisou de correção após as observações abertas. A reserva permaneceu fechada.',
    baseline: 'evals/baselines/coordenacao-20261219.md',
    report: 'evals/results/coordenacao-20261219.md',
    decision: 'docs/arquitetura/decisoes/0043-releitura.md',
  },
]

function studyCard(study: Study, revision: string): string {
  const protocol = `evals/experiments/${study.id}.md`
  const decision = study.decision ? evidence(study.decision, revision, 'Decisão') : ''
  const laboratory = study.laboratory
    ? '<button type="button" class="orb-research-link" data-jump="laboratory">Ver ensaio de busca</button>'
    : ''
  return `<article class="orb-research-card orb-research-study">
    <span class="orb-research-label"><code>${study.id}</code> · ${study.execution}</span>
    <h3>${study.title}</h3><p>${study.hypothesis}</p>
    <div class="orb-research-study-score"><strong>${study.primary}</strong><span>${study.denominator}</span></div>
    <p class="orb-research-verdict"><b>Adoção</b> ${study.adoption}</p>
    <details class="orb-research-disclosure"><summary>Resultado, limites e fontes</summary><div class="orb-research-detail">
      <p>${study.outcome}</p><p>${study.limitation}</p>
      <div class="orb-research-actions">${evidence(protocol, revision, 'Hipótese e protocolo')}
      ${evidence(study.baseline, revision, 'Referência')}${evidence(study.report, revision, 'Resultado')}${decision}${laboratory}</div>
    </div></details></article>`
}

function unavailableStudy(study: Study): string {
  return `<article class="orb-research-card orb-research-study">
    <span class="orb-research-label"><code>${study.id}</code></span><h3>${study.title}</h3>
    <p>Resultado indisponível. Há fontes ausentes ou alteradas neste checkout.</p></article>`
}

/** Show study findings only when their reviewed source files are available. */
export function publicStudies(revision: string, unavailable?: readonly string[]): string {
  const cards = studies.map((study) =>
    !unavailable || unavailable.includes(study.id)
      ? unavailableStudy(study)
      : studyCard(study, revision),
  )
  return `<section class="orb-research-section" aria-labelledby="orb-studies-title">
    <div class="orb-research-section-head"><div><h2 id="orb-studies-title">Estudos em destaque</h2>
      <p>Da pergunta inicial à decisão sobre a candidata.</p></div>
      ${evidence('evals/experiments/README.md', revision, 'Índice de hipóteses')}
    </div><div class="orb-research-grid">${cards.join('')}</div></section>`
}

/** Keep the research navigation consistent with the surrounding dashboard. */
export function researchJump(
  target: 'research' | 'evolution' | 'comparison',
  label: string,
): string {
  return `<button type="button" class="orb-research-jump" data-jump="${target}">${escapeHtml(label)}${icon('arrow')}</button>`
}
