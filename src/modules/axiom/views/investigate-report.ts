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
import {
  affectedLines,
  affectedText,
  byReason,
  itemText,
  newDefects,
  oldDefects,
  suspicionLines,
} from '../investigate/report-text.js'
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
  const kept = tests.filter(({ saved }) => saved).length
  const memory = kept ? `, ${kept} deles guardados de outras investigações,` : ''
  const effort = `${plural(tests.length, 'teste feito', 'testes feitos')}${memory} em ${duration(spent.ms)}. Custo: ${costOf(spent)}.`
  return `${banner(tone, verdictName(report), summary, open ? { icon: 'ask' } : {})}${doubt}${reasons}<div class="v2-understood">${told}<p class="v2-quiet">${esc(effort)}</p></div>`
}

const accusations = (id: string, title: string, name: string, items: readonly Defect[]) =>
  items.length
    ? sectionTitle(title, items.length) +
      items.map((item, index) => defectBlock(id, item, `${name}-${index + 1}`)).join('')
    : ''

/** One subject that stays closed. Without content it does not appear. */
const closed = (id: string, title: string, items: readonly string[], html = items.join('')) =>
  items.length ? disclosure({ id, label: `${title} (${items.length})`, kind: 'log' }, html) : ''

const situations: Partial<Record<Report['items'][number]['situation'], [Tone, LucideName]>> = {
  provado: ['pass', 'circle-check'],
  falhou: ['fail', 'circle-x'],
}

function proven({ items }: Report) {
  const rows = items.flatMap((item) => {
    const { text, situation, note } = item
    const look = situations[situation]
    if (!look) return []
    const markHtml = mark(...look, itemText(item))
    return line({ title: text, lines: note ? [{ text: note }] : [], markHtml })
  })
  return closed('pedido-conferido', 'O que foi pedido', rows)
}

/** Every place that the delivery reaches, because one that nobody looked at is where it breaks. */
function affected({ affected: places }: Report) {
  const rows = places.map((place) => {
    const { where, tested, depth } = place
    const unseen: [Tone, LucideName] = [depth?.deep ? 'warn' : 'idle', 'search']
    const look: [Tone, LucideName] = tested ? ['pass', 'circle-check'] : unseen
    return line({
      title: where,
      lines: affectedLines(place).map((text) => ({ text })),
      markHtml: mark(...look, affectedText(place)),
    })
  })
  const unseen = places.filter(({ depth, tested }) => depth?.deep && !tested).length
  if (!unseen) return closed('alcance', 'Onde a mudança chega', rows)
  const label = `Onde a mudança chega (${rows.length}), ${unseen} sem o teste a fundo que pedia`
  return disclosure({ id: 'alcance', label, kind: 'log' }, rows.join(''))
}

/** Seen and not proved, so it is not a defect, and a person has to know. */
const suspected = ({ suspicions }: Report) =>
  suspicions.length
    ? sectionTitle('Suspeitas, sem prova', suspicions.length) +
      suspicions
        .map((it) =>
          line({
            title: it.title,
            lines: suspicionLines(it).map((text) => ({ text })),
            markHtml: '',
          }),
        )
        .join('')
    : ''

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
  const rowsHtml = tests.map(({ title, before, after, runs, saved }) => [
    esc(title) + (saved ? ' <small>guardado de outra investigação</small>' : ''),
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

function untested({ items, untested: others, turnedOff, refused }: Report) {
  const open = items.filter(({ situation }) => situation === 'nao-testado')
  return closed('nao-testado', 'O que não foi testado', [
    ...open.map(({ text, note }) => explained(text, note || 'Ficou sem resposta.')),
    ...others.map((text) => explained(text, '')),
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
  const { defects, cautions, discarded, tests, notes, verdict } = report
  return [
    verdictHtml(report),
    accusations(id, 'Defeitos', 'defeito', newDefects(defects)),
    accusations(id, 'Para decidir', 'decidir', cautions),
    accusations(id, 'Defeitos que já existiam', 'antigo', oldDefects(defects)),
    suspected(report),
    sectionTitle('O que foi feito', undefined),
    proven(report),
    affected(report),
    testsTable(id, report),
    closed(
      'descartados',
      'Testes descartados e por quê',
      discarded.map(({ title, why }) => explained(title, why)),
    ),
    untested(report),
    closed(
      'diferencas',
      'O que saiu e por que está certo',
      byReason(report.explained).map(({ why, keys }) => explained(why, placesOf(tests, keys))),
    ),
    closed(
      'efeitos',
      'O que também mudou por causa de um defeito',
      byReason(report.explained, true).map(({ why, keys }) =>
        explained(why, placesOf(tests, keys)),
      ),
    ),
    closed(
      'duvidas',
      'Dúvidas que a AXIOM levantou e a resposta da IA',
      report.doubts.map((text) => explained(text, '')),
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
