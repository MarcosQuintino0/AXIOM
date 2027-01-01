/** The opinion as a text file, and the parts of it that the page also groups. */
import { basename, dirname } from 'node:path'

import { type Defect, type Evidence, originText, type Report, verdictName } from './report.js'

const show = (value: unknown) => '`' + (JSON.stringify(value ?? null) ?? 'null').slice(0, 300) + '`'

/** The same step many times in a row is one line, with how many times each answer came. */
export interface StepGroup {
  label: string
  who: string
  sent: unknown
  times: number
  answers: { status: number | undefined; times: number }[]
}
/** Group the steps of one proof, in their order. */
export function stepGroups(steps: Evidence['steps']): StepGroup[] {
  const groups: StepGroup[] = []
  for (const { label, who, status, sent } of steps) {
    const last = groups.at(-1)
    const same = last?.label === label && last.who === who
    const group = same ? last : { label, who, sent, times: 0, answers: [] }
    if (!same) groups.push(group)
    group.times++
    const answer = group.answers.find((it) => it.status === status)
    if (answer) answer.times++
    else group.answers.push({ status, times: 1 })
  }
  return groups
}

function stepText({ label, who, sent, times, answers }: StepGroup) {
  const answered = answers.map((it) => `${it.status ?? ''}${times > 1 ? ` (${it.times})` : ''}`)
  return `${label}${who ? ` como ${who}` : ''}${sent ? ` ${show(sent)}` : ''}${times > 1 ? `, ${times} vezes` : ''} → ${answered.join(', ')}`
}

/** Above what one test showed beyond the value that proves the defect. */
export const changedText = 'O que a entrega mudou no que foi testado'

function defectText(defect: Defect, index: number) {
  const { title, effect, rule, evidence, changed } = defect
  const lines = [
    `${index ? '\n' : ''}### ${index + 1}. ${title}`,
    '',
    `${effect} (${defect.asked ? 'é o pedido, ' : ''}${originText(defect)})`,
  ]
  if (rule) lines.push('', `Regra: ${rule}`)
  if (changed.length) lines.push('', `${changedText}:`, '', ...changed.map((it) => `- ${it}`))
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

/** The same explanation appears once, with every step that it covers. */
export function byReason(differences: Report['differences']) {
  const found = new Map<string, string[]>()
  for (const { key, why } of differences) found.set(why, [...(found.get(why) ?? []), key])
  return [...found].map(([why, keys]) => ({ why, keys }))
}

/** In this kind, what was already wrong does not refuse the delivery, and a person has to know. */
export const releaseText =
  'Olhado como conferência antes de liberar: o que já estava errado não reprova e aparece como ressalva ou defeito antigo.'

const section = (title: string, lines: readonly string[]) =>
  lines.length ? [`## ${title}`, '', ...lines, ''] : []

/** Everything that nobody tested, with the reason. */
function untestedLines({ items, untested, unexercised, discarded, turnedOff, refused }: Report) {
  const open = items.filter(({ situation }) => ['nao-testado', 'sem-resposta'].includes(situation))
  return [
    ...open.map((it) => `- ${it.text}: ${it.note || 'sem resposta'}`),
    ...untested.map((it) => `- ${it}`),
    ...unexercised.map(
      ({ file, why }) => `- Mudou e nenhum teste passa por ele, \`${file}\`: ${why}`,
    ),
    ...discarded.map(({ title, why }) => `- Teste descartado, ${title}: ${why}`),
    ...turnedOff.map((it) => `- Desligado no laboratório: ${it}`),
    ...(refused.length
      ? [`- O produto tentou acessar a internet e foi barrado: ${refused.join(', ')}`]
      : []),
  ]
}

/** The same opinion as a text file. */
export function reportText(report: Report) {
  const { items, tests, notes, defects, cautions, spent } = report
  const proven = items.filter(({ situation }) => situation === 'provado' || situation === 'falhou')
  const apart = items.filter(({ situation }) => situation === 'nao-se-aplica')
  return [
    `# ${verdictName(report)} · ${report.product}`,
    '',
    report.summary,
    '',
    `Entendi: ${report.understood}`,
    '',
    ...(report.kind === 'conferencia' ? [releaseText, ''] : []),
    ...section('Defeitos', defects.map(defectText)),
    ...section('Para decidir', cautions.map(defectText)),
    ...section(
      'O que foi conferido',
      proven.map((it) => `- ${it.situation === 'provado' ? 'Funciona' : 'FALHOU'}: ${it.text}`),
    ),
    ...section(
      'O que mudou e por que está certo',
      byReason(report.differences).map(({ keys, why }) => `- ${why} (${keys.join(', ')})`),
    ),
    ...section('O que não foi testado', untestedLines(report)),
    ...section(
      'O que não se aplica a este pedido',
      apart.map(({ text, note }) => `- ${text}: ${note}`),
    ),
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
      ...tests.map((it) => `| ${it.title.replaceAll('|', '/')} | ${it.before} | ${it.after} |`),
    ]),
    `Tempo: ${Math.round(spent.ms / 1000)} s. Ações: ${spent.turns}. Custo estimado: ${spent.costUsd === undefined ? 'não informado' : `US$ ${spent.costUsd.toFixed(2)}`}.`,
    '',
  ].join('\n')
}
