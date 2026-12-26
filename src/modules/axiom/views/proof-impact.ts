/** Impact read from the authorized sources of one investigation, always with where it came from. */
import { code, esc, type LucideName, mark, notice, type Tone } from '../design/components.js'
import { block, disclosure, line } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import type { AttemptView } from '../missions/model.js'
import { readDossier } from '../proofs/impact.js'
import type { Excerpt, ImpactDossier, SourceReach } from '../proofs/impact/model.js'
import type { MissionProps } from './mission-shared.js'
import { vaultOf } from './proof-shared.js'

const layers = { frontend: 'Tela', backend: 'API', unknown: 'Outra parte' } as const
const statuses = { added: 'Incluído', changed: 'Alterado', removed: 'Removido' } as const
const revisions = { base: 'antes', head: 'depois', workspace: 'pasta' } as const
const priorities: Record<ImpactDossier['risks'][number]['priority'], [Tone, LucideName, string]> = {
  high: ['fail', 'triangle-alert', 'Risco alto'],
  medium: ['warn', 'triangle-alert', 'Risco médio'],
  low: ['idle', 'minus', 'Risco baixo'],
}

const excerpt = ({ source, line: number, version, text }: Excerpt) =>
  `<p class="v2-excerpt">${esc(source)}:${Number(number)} (${revisions[version]})\n${esc(text)}</p>`

/** The lines that support a statement, closed until asked. */
const support = (id: string, evidence: Excerpt[]) =>
  evidence.length
    ? disclosure(
        { id, label: `Ver ${plural(evidence.length, 'trecho', 'trechos')}`, kind: 'raw' },
        evidence.map(excerpt).join(''),
      )
    : ''

const path = ({ via }: SourceReach) =>
  via.map(({ from, link, to }) => `${from} ${link} ${to}`).join('; ')

function reached({ reaches }: ImpactDossier) {
  if (!reaches.length) return ''
  const items = reaches.map((item, at) => {
    const direct = item.reach === 'direct'
    const row = line({
      title: item.target,
      lines: [{ text: path(item) || `Ligado a ${item.change}` }],
      markHtml: mark('warn', 'eye', direct ? 'Direto' : 'Indireto'),
    })
    return row + support(`reach-${at}`, item.evidence)
  })
  return `<h3>O que pode ser afetado</h3>${items.join('')}`
}

function risks({ risks: items }: ImpactDossier) {
  if (!items.length) return ''
  const rows = items.map((item, at) => {
    const row = line({
      title: item.title,
      lines: [{ text: [item.change, ...item.affected].join(' → ') }],
      markHtml: mark(...priorities[item.priority]),
    })
    return row + support(`risk-${at}`, item.evidence)
  })
  return `<h3>Hipóteses de risco</h3>${rows.join('')}`
}

function changed({ changes }: ImpactDossier) {
  if (!changes.length) return ''
  const rows = changes.map((item, at) => {
    const symbols = item.symbols.length ? [{ text: `Perto de ${item.symbols.join(', ')}` }] : []
    const row = line({
      title: item.source,
      lines: [
        { text: `${layers[item.layer]} · ${item.added} linhas a mais, ${item.removed} a menos` },
        ...symbols,
      ],
      markHtml: `<small>${statuses[item.status]}</small>`,
    })
    return row + support(`change-${at}`, item.evidence)
  })
  return `<h3>O que mudou no código</h3>${rows.join('')}`
}

function sources(dossier: ImpactDossier) {
  const { repositories, files, rules, limits } = dossier
  const commits = repositories.map(
    ({ name, base, head }) =>
      `<li>${esc(name)}: ${code(base.slice(0, 10))} até ${code(head.slice(0, 10))}</li>`,
  )
  const read = files.map(
    ({ source, sha256 }) => `<li>${code(source)} <small>${esc(sha256.slice(0, 16))}</small></li>`,
  )
  const cited = rules.map(({ id, title, mentions }) => {
    const places = mentions.map((item) => `${item.source}:${item.line}`).join(', ')
    return `<li>${esc(id)} · ${esc(title)}<small>${esc(places || 'Não citada nas fontes lidas')}</small></li>`
  })
  const group = (title: string, items: string[]) =>
    items.length ? `<h3>${title}</h3><ul>${items.join('')}</ul>` : ''
  return disclosure(
    {
      id: 'impact-origin',
      label: `Fontes consultadas · ${plural(files.length, 'arquivo', 'arquivos')}`,
      kind: 'more',
    },
    group('Comparação no Git', commits) +
      group('Regras citadas', cited) +
      group('Arquivos lidos', read) +
      group(
        'Limites desta leitura',
        limits.map((item) => `<li>${esc(item)}</li>`),
      ),
  )
}

function gaps({ gaps: items }: ImpactDossier) {
  if (!items.length) return ''
  const rows = items.map(
    ({ text, source }) => `<li>${esc(text)}${source ? ` ${code(source)}` : ''}</li>`,
  )
  return `<h3>O que não foi lido</h3><ul>${rows.join('')}</ul>`
}

function body(dossier: ImpactDossier) {
  const { origin, captured, version } = dossier
  const about = notice('idle', origin.notice, { lead: origin.title || 'Fontes locais.' })
  const readTime = `<p class="v2-quiet">Versão ${esc(version)} · Lido ${esc(when(captured))}</p>`
  return [
    about,
    readTime,
    risks(dossier),
    reached(dossier),
    changed(dossier),
    gaps(dossier),
    sources(dossier),
  ]
}

/** Empty when no source was analysed for this attempt, as in the second version. */
export function sourcesBlock(props: MissionProps, attempt: AttemptView) {
  const vault = vaultOf(props)
  const reading = vault && readDossier(vault, attempt.id)
  if (!reading) return ''
  const title = {
    id: 'impact-sources',
    icon: 'file-search',
    title: 'Impacto pelas fontes',
  } as const
  if (reading.state === 'damaged')
    return block(
      title,
      notice('fail', 'Ela não será usada nesta investigação.', {
        lead: 'A análise das fontes foi alterada depois de gravada.',
      }),
    )
  return block(title, ...body(reading.dossier))
}
