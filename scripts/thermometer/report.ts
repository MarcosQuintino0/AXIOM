/** Pure comparison and text of the thermometer. */

export interface Reading {
  area: string
  /** `area/case`. */
  id: string
  defect: boolean
  right: number
  total: number
  /** The two executions of this delivery disagreed. */
  unstable: boolean
}

/** Times right per case, as stored in the versioned reference. */
export type Answers = Record<string, number>

/** Versioned shape of one reading of every case. */
export const answers = (readings: readonly Reading[]): Answers =>
  Object.fromEntries(readings.map((item) => [item.id, item.right]))

/** Cases that lost, gained, appeared or disappeared between two readings. */
export function compare(before: Answers, after: Answers) {
  const shared = Object.keys(after).filter((id) => id in before)
  const change = (ids: string[]) =>
    ids.map((id) => ({ id, before: before[id]!, after: after[id]! }))
  return {
    worse: change(shared.filter((id) => after[id]! < before[id]!)),
    better: change(shared.filter((id) => after[id]! > before[id]!)),
    added: Object.keys(after).filter((id) => !(id in before)),
    removed: Object.keys(before).filter((id) => !(id in after)),
  }
}

export type Difference = ReturnType<typeof compare>

/** One word for a difference. A gain never hides a loss. */
export function status({ worse, better, removed }: Difference) {
  if (worse.length || removed.length) return better.length ? 'MISTO' : 'PIOROU'
  return better.length ? 'MELHOROU' : 'IGUAL'
}

function score(area: string, readings: readonly Reading[]) {
  const sum = (defect: boolean, value: (item: Reading) => number) =>
    readings
      .filter((item) => item.area === area && item.defect === defect)
      .reduce((total, item) => total + value(item), 0)
  const found = sum(true, (item) => item.right)
  const planted = sum(true, (item) => item.total)
  const alarms = sum(false, (item) => item.total - item.right)
  const correct = sum(false, (item) => item.total)
  return `- ${area}: achou ${found} de ${planted} defeitos, ${alarms} alarmes falsos em ${correct} corretos`
}

function explain(reading: Reading, before: number, after: number) {
  const better = after > before
  if (reading.total > 1) {
    const what = reading.defect ? 'achava o defeito' : 'ficava quieto'
    return `${better ? 'melhorou' : 'piorou'}, ${what} em ${before} de ${reading.total} sementes e agora em ${after}`
  }
  if (reading.defect)
    return better ? 'melhorou, passou a achar o defeito' : 'piorou, deixou de achar o defeito'
  return better ? 'melhorou, parou o alarme falso' : 'piorou, deu alarme falso'
}

function section(title: string, difference: Difference, readings: readonly Reading[]) {
  const changed = [...difference.worse, ...difference.better].map(({ id, before, after }) => {
    const reading = readings.find((item) => item.id === id)!
    return `  - ${id}: ${explain(reading, before, after)}`
  })
  return [
    `${title}: ${status(difference)}`,
    ...changed,
    ...difference.removed.map((id) => `  - ${id}: piorou, o caso sumiu da medição`),
    ...difference.added.map((id) => `  - ${id}: caso novo, sem comparação`),
  ]
}

export interface Summary {
  readings: readonly Reading[]
  reference: Difference
  /** Undefined when no previous delivery was given or it could not be measured. */
  previous?: Difference | undefined
  /** Cases the previous delivery could not run. */
  notMeasured: readonly string[]
  milliseconds: number
}

/** Short report in Portuguese for whoever delivered the change. */
export function render({ readings, reference, previous, notMeasured, milliseconds }: Summary) {
  const areas = [...new Set(readings.map((item) => item.area))]
  const unstable = readings.filter((item) => item.unstable).map((item) => item.id)
  return [
    '## Termômetro',
    '',
    ...areas.map((area) => score(area, readings)),
    '',
    ...section('Contra a referência', reference, readings),
    ...(previous
      ? section('Contra a entrega anterior', previous, readings)
      : ['Contra a entrega anterior: sem medição']),
    ...(notMeasured.length
      ? [`A entrega anterior não rodou ${notMeasured.length} casos: ${notMeasured.join(', ')}`]
      : []),
    ...(unstable.length ? [`Resultado instável em: ${unstable.join(', ')}`] : []),
    '',
    `Tempo: ${(milliseconds / 1000).toFixed(1).replace('.', ',')} s (só informação)`,
    'Casos conhecidos e abertos: não substituem avaliação cega.',
  ].join('\n')
}
