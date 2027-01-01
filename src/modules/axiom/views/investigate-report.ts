/** The opinion of one investigation. Defects come first and the rest opens when asked. */
import {
  banner,
  esc,
  facts,
  type LucideName,
  mark,
  notice,
  sectionTitle,
  table,
  type Tone,
} from '../design/components.js'
import { disclosure, line } from '../design/v2-detail.js'
import { plural } from '../format.js'
import { type Defect, pendingOf, type Report, verdictName } from '../investigate/report.js'
import { byReason, releaseText } from '../investigate/report-text.js'
import { defectBlock, recordedMedia } from './investigate-evidence.js'
import { verdictTone } from './investigate-parts.js'
import { duration } from './mission-shared.js'

const costOf = ({ costUsd }: Report['spent']) =>
  costUsd === undefined ? 'não informado' : `US$ ${costUsd.toFixed(2).replace('.', ',')} estimados`

/** The verdict as large as the page allows, with what was understood and what it cost. */
function verdictHtml(report: Report) {
  const { verdict, written, summary, understood, defects, spent, tests, notes } = report
  const tone = verdictTone(verdict, pendingOf(report), defects.length)
  const open = verdict === 'inconclusivo'
  const doubt = written
    ? notice(
        'warn',
        `A IA concluiu “${verdictName({ ...report, verdict: written })}”, mas os testes registrados não sustentam isso.`,
      )
    : ''
  const reasons = open ? notes.map((note) => notice('warn', note)).join('') : ''
  const told = understood ? `<p><strong>Entendi assim:</strong> ${esc(understood)}</p>` : ''
  const release = report.kind === 'conferencia' ? `<p class="v2-quiet">${releaseText}</p>` : ''
  const effort = `${plural(tests.length, 'teste feito', 'testes feitos')} em ${duration(spent.ms)}. Custo: ${costOf(spent)}.`
  return `${banner(tone, verdictName(report), summary, open ? { icon: 'ask' } : {})}${doubt}${reasons}<div class="v2-understood">${told}${release}<p class="v2-quiet">${esc(effort)}</p></div>`
}

const accusations = (id: string, title: string, name: string, items: readonly Defect[]) =>
  items.length
    ? sectionTitle(title, items.length) +
      items.map((item, index) => defectBlock(id, item, `${name}-${index + 1}`)).join('')
    : ''

/** One subject that stays closed. Without content it does not appear. */
const closed = (id: string, title: string, items: readonly string[], html = items.join('')) =>
  items.length ? disclosure({ id, label: `${title} (${items.length})`, kind: 'log' }, html) : ''

const situations: Partial<
  Record<Report['items'][number]['situation'], [Tone, LucideName, string]>
> = {
  provado: ['pass', 'circle-check', 'Funciona'],
  falhou: ['fail', 'circle-x', 'Falhou'],
}

function proven({ items }: Report) {
  const rows = items.flatMap(({ text, situation, note }) => {
    const look = situations[situation]
    if (!look) return []
    return line({ title: text, lines: note ? [{ text: note }] : [], markHtml: mark(...look) })
  })
  return closed('conferido', 'O que foi conferido', rows)
}

/** Pictures and videos of each test, also of the ones that passed. */
const testMedia = (id: string, tests: Report['tests']) =>
  tests
    .filter(({ files }) => files.length)
    .map(({ title, files }, index) => {
      const media = recordedMedia(id, `teste-${index + 1}`, files)
      return `<section class="v2-test-media"><h3>${esc(title)}</h3>${media}</section>`
    })
    .join('')

function testsTable(id: string, { tests }: Report) {
  const rowsHtml = tests.map(({ title, before, after, runs }) => [
    esc(title),
    esc(before),
    esc(after),
    String(runs),
  ])
  const html = table({
    label: 'Testes feitos',
    columns: [
      { label: 'Teste' },
      { label: 'Versão anterior' },
      { label: 'Versão entregue' },
      { label: 'Vezes', align: 'end', optional: true },
    ],
    rowsHtml,
  })
  return closed(
    'testes',
    'Testes feitos',
    tests.map((test) => test.id),
    html + testMedia(id, tests),
  )
}

const explained = (text: string, why: string) =>
  line({ title: text, lines: why ? [{ text: why }] : [], markHtml: '' })

/** Where an explanation applies: each test once, with its steps. A key is such as `a#3`. */
function placesOf(tests: Report['tests'], keys: readonly string[]) {
  const steps = new Map<string, string[]>()
  for (const key of keys) {
    const [id = '', step] = key.split('#')
    steps.set(id, [...(steps.get(id) ?? []), ...(step ? [step] : [])])
  }
  const places = [...steps].map(([id, found]) => {
    const title = tests.find((test) => test.id === id)?.title ?? id
    if (!found.length) return title
    return `${title} (${found.length > 1 ? 'passos' : 'passo'} ${found.join(', ')})`
  })
  return places.join('; ')
}

function untested({ items, untested: others, unexercised, turnedOff, refused }: Report) {
  const open = items.filter(({ situation }) => ['nao-testado', 'sem-resposta'].includes(situation))
  return closed('nao-testado', 'O que não foi testado', [
    ...open.map(({ text, note }) => explained(text, note || 'Ficou sem resposta.')),
    ...others.map((text) => explained(text, '')),
    ...unexercised.map(({ file, why }) =>
      explained(file, `Mudou e nenhum teste passa por ele. ${why}`),
    ),
    ...turnedOff.map((text) => explained(text, 'Fica desligado no laboratório.')),
    ...refused.map((text) =>
      explained(text, 'O sistema tentou acessar este endereço na internet e a AXIOM barrou.'),
    ),
  ])
}

function about({ deliveries, changes, spent }: Report) {
  const short = (commit: string | undefined) => commit?.slice(0, 10) ?? 'sem versão anterior'
  const versions = deliveries.map(({ repository, before, after }) => ({
    name: repository,
    valueHtml: `<code>${esc(short(before))}</code> → <code>${esc(short(after))}</code>`,
  }))
  return disclosure(
    { id: 'sobre', label: 'Versões, tempo e custo', kind: 'log' },
    facts([
      ...versions,
      { name: 'Arquivos que mudaram', value: String(changes) },
      { name: 'Tempo', value: duration(spent.ms) },
      { name: 'Custo', value: costOf(spent) },
      { name: 'Ações da IA', value: String(spent.turns) },
      { name: 'Modelo', value: spent.model || 'não informado' },
    ]),
  )
}

/** Everything that the investigation left, from the verdict to the numbers. */
export function opinion(id: string, report: Report) {
  const { defects, cautions, discarded, differences, tests, items, notes, verdict } = report
  const apart = items.filter(({ situation }) => situation === 'nao-se-aplica')
  return [
    verdictHtml(report),
    accusations(id, 'Defeitos', 'defeito', defects),
    accusations(id, 'Para decidir', 'decidir', cautions),
    sectionTitle('O que foi feito', undefined),
    proven(report),
    testsTable(id, report),
    closed(
      'descartados',
      'Testes descartados e por quê',
      discarded.map(({ title, why }) => explained(title, why)),
    ),
    untested(report),
    closed(
      'diferencas',
      'O que mudou e por que está certo',
      byReason(differences).map(({ why, keys }) => explained(why, placesOf(tests, keys))),
    ),
    closed(
      'duvidas',
      'Dúvidas que a AXIOM levantou e a resposta da IA',
      report.doubts.map((text) => explained(text, '')),
    ),
    closed(
      'regras',
      'O que não se aplica a este pedido',
      apart.map(({ text, note }) => explained(text, note)),
    ),
    verdict === 'inconclusivo'
      ? ''
      : closed(
          'avisos',
          'Avisos',
          notes.map((note) => explained(note, '')),
        ),
    about(report),
  ].join('')
}
