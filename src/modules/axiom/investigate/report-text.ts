/** The opinion as a text file, and the parts of it that the page also groups. */
import { basename, dirname } from 'node:path'

import { type Defect, type Evidence, originText, type Report, verdictName } from './report.js'
import { isBlamed } from './review.js'

const show = (value: unknown) => '`' + (JSON.stringify(value ?? null) ?? 'null').slice(0, 300) + '`'

/** The same step many times in a row is one line, with how many times each answer came. */
export interface StepGroup {
  label: string
  who: string
  sent: unknown
  /** Done in the previous version, before the delivered one opened the same data. */
  old: boolean
  times: number
  answers: { status: number | undefined; times: number }[]
}
/** Group the steps of one proof, in their order. */
export function stepGroups(steps: Evidence['steps']): StepGroup[] {
  const groups: StepGroup[] = []
  for (const { label, who, status, sent, old = false } of steps) {
    const last = groups.at(-1)
    const same = last?.label === label && last.who === who && last.old === old
    const group = same ? last : { label, who, sent, old, times: 0, answers: [] }
    if (!same) groups.push(group)
    group.times++
    const answer = group.answers.find((it) => it.status === status)
    if (answer) answer.times++
    else group.answers.push({ status, times: 1 })
  }
  return groups
}

/** Said beside a step that only happened in the previous version. */
export const oldStep = 'na versão anterior'

function stepText({ label, who, sent, old, times, answers }: StepGroup) {
  const answered = answers.map((it) => `${it.status ?? ''}${times > 1 ? ` (${it.times})` : ''}`)
  return `${old ? `${oldStep}: ` : ''}${label}${who ? ` como ${who}` : ''}${sent ? ` ${show(sent)}` : ''}${times > 1 ? `, ${times} vezes` : ''} → ${answered.join(', ')}`
}

/** Above what left in the same tests, beyond the value that proves the defect. */
export const lostText = 'O que a versão anterior tinha nesses testes e sumiu'

/** Defects born in the delivery apart from the older ones, which a person decides about in another moment. */
export const newDefects = (defects: readonly Defect[]) =>
  defects.filter((it) => it.origin !== 'antes' || it.asked)
/** Defects that the previous version already had. */
export const oldDefects = (defects: readonly Defect[]) =>
  defects.filter((it) => it.origin === 'antes' && !it.asked)

function defectText(defect: Defect, index: number) {
  const { title, effect, rule, evidence, lost } = defect
  const lines = [
    `${index ? '\n' : ''}### ${index + 1}. ${title}`,
    '',
    `${effect} (${defect.serious ? 'grave' : 'leve'}, ${defect.asked ? 'é o pedido, ' : ''}${originText(defect)})`,
  ]
  if (rule) lines.push('', `Regra: ${rule}`)
  if (lost.length) lines.push('', `${lostText}:`, '', ...lost.map((it) => `- ${it}`))
  if (!evidence) return lines.join('\n')
  const steps = stepGroups(evidence.steps)
  lines.push(
    '',
    ...steps.map((it, at) => `${at + 1}. ${stepText(it)}`),
    '',
    `Esperado ${show(evidence.wanted)}. Obtido ${show(evidence.after)}.`,
  )
  if (evidence.before !== undefined) lines.push(`Na versão anterior: ${show(evidence.before)}.`)
  const shown = [evidence.picture, evidence.video].filter((file) => file !== undefined)
  lines.push('', ...shown.map((file) => `- [${basename(file)}](${file})`))
  const [other] = evidence.files.filter((file) => !shown.includes(file))
  if (other) lines.push(`- Outras telas e vídeos do teste em ${dirname(dirname(other))}`)
  return lines.join('\n').trimEnd()
}

/**
 * The same explanation appears once, with every step that it covers. What the investigator calls an
 * effect of a defect is apart from what it says is right.
 */
export function byReason(explained: Report['explained'], blamed = false) {
  const found = new Map<string, string[]>()
  const chosen = explained.filter(({ why }) => isBlamed(why) === blamed)
  for (const { key, why } of chosen) found.set(why, [...(found.get(why) ?? []), key])
  return [...found].map(([why, keys]) => ({ why, keys }))
}

const section = (title: string, lines: readonly string[]) =>
  lines.length ? [`## ${title}`, '', ...lines, ''] : []

/** Everything that nobody tested, with the reason. */
function untestedLines({ items, untested, discarded, turnedOff, refused }: Report) {
  const open = items.filter(({ situation }) => situation === 'nao-testado')
  return [
    ...open.map((it) => `- ${it.text}: ${it.note || 'sem resposta'}`),
    ...untested.map((it) => `- ${it}`),
    ...discarded.map(({ title, why }) => `- Teste descartado, ${title}: ${why}`),
    ...turnedOff.map((it) => `- Desligado no laboratório: ${it}`),
    ...(refused.length
      ? [`- O produto tentou acessar a internet e foi barrado: ${refused.join(', ')}`]
      : []),
  ]
}

/** What the investigator says that is right, and what it says that a defect also changed. */
function explainedSections({ explained }: Report) {
  const lines = (blamed: boolean) =>
    byReason(explained, blamed).map(({ keys, why }) => `- ${why} (${keys.join(', ')})`)
  return [
    ...section('O que saiu e por que está certo', lines(false)),
    ...section('O que também mudou por causa de um defeito', lines(true)),
  ]
}

/** How one thing that the request asks for ended, in words for a person. */
export const itemText = ({ situation, already }: Report['items'][number]) =>
  situation === 'falhou' ? 'Falhou' : already ? 'Funciona, e já funcionava antes' : 'Funciona'

/** Several short texts in one line, each one ending as a sentence. */
const inOneLine = (first: string, rest: readonly string[]) =>
  rest.reduce((line, text) => `${/[.!?:]$/.test(line) ? line : `${line}.`} ${text}`, first)

type Place = Report['affected'][number]
/** How one place that the delivery reaches was looked at. */
export function affectedText({ tested, depth }: Place) {
  if (!tested)
    return depth?.deep ? 'Pedia teste a fundo, e só o código foi lido' : 'Só o código foi lido'
  if (!depth) return 'Testado'
  return depth.deep ? 'Testado a fundo' : 'Testado no uso comum'
}
/** Why it was enough, in the words of the investigator, and what the code shows. */
export const affectedLines = ({ depth, note }: Place) =>
  [...new Set([depth?.why ?? '', note])].filter((text) => text !== '')

/** What nobody proved, and why. */
export const suspicionLines = ({ why, blocked }: Report['suspicions'][number]) =>
  [why, blocked ? `Ficou sem prova: ${blocked}` : ''].filter((text) => text !== '')

/** The same opinion as a text file. */
export function reportText(report: Report) {
  const { items, tests, notes, defects, cautions, suspicions, spent } = report
  const proven = items.filter(({ situation }) => situation !== 'nao-testado')
  return [
    `# ${verdictName(report)} · ${report.product}`,
    '',
    report.summary,
    '',
    `Entendi: ${report.understood}`,
    '',
    ...section('Defeitos', newDefects(defects).map(defectText)),
    ...section('Para decidir', cautions.map(defectText)),
    ...section('Defeitos que já existiam', oldDefects(defects).map(defectText)),
    ...section(
      'Suspeitas, sem prova',
      suspicions.map((it) => `- ${inOneLine(it.title, suspicionLines(it))}`),
    ),
    ...section(
      'O que foi pedido',
      proven.map((it) => `- ${itemText(it)}: ${it.text}`),
    ),
    ...section(
      'Onde a mudança chega',
      report.affected.map(
        (it) => `- ${affectedText(it)}: ${inOneLine(it.where, affectedLines(it))}`,
      ),
    ),
    ...explainedSections(report),
    ...section('O que não foi testado', untestedLines(report)),
    ...section(
      'Dúvidas que a AXIOM levantou',
      report.doubts.map((text) => `- ${text}`),
    ),
    ...section(
      'Atenção',
      notes.map((note) => `- ${note}`),
    ),
    ...section('Testes', [
      '| Teste | Anterior | Entregue |',
      '| --- | --- | --- |',
      ...tests.map(
        (it) =>
          `| ${it.title.replaceAll('|', '/')}${it.saved ? ' (guardado)' : ''} | ${it.before} | ${it.after} |`,
      ),
    ]),
    `Tempo: ${Math.round(spent.ms / 1000)} s. Ações: ${spent.turns}. Custo estimado: ${spent.costUsd === undefined ? 'não informado' : `US$ ${spent.costUsd.toFixed(2)}`}.`,
    '',
  ].join('\n')
}

/** What one investigation proved, as a clue for another. What passed stays out: it may fail today. */
export function pastText({ request, defects, at, written }: Report) {
  // An opinion that was not accepted may accuse without having proved.
  const proved = written ? [] : defects.filter(({ evidence }) => evidence)
  if (!proved.length) return ''
  return [
    `# Investigação da AXIOM em ${at.slice(0, 10)}`,
    request,
    '## Defeitos provados naquela versão',
    proved.map(({ title, effect, rule }) => `- ${title}. ${effect} Regra: ${rule}`).join('\n'),
  ].join('\n\n')
}
