/** When an automation broke, stated only as far as the runs that were read prove it. */
import { banner, history } from '../design/components.js'
import { plural, when } from '../format.js'
import { type Automation, runDate, runNumber, severalBranches } from '../health.js'
import { displayName } from './tests-parts.js'

const list = (items: string[]) => new Intl.ListFormat('pt-BR').format(items)

/** "entre 12:32 e 13:32", naming the day only when it is not today. */
export function period(from: string, to: string, now = new Date()) {
  const [first, last] = [when(from, now), when(to, now)]
  const [firstDay = '', firstTime] = first.split(', ')
  const [lastDay, lastTime] = last.split(', ')
  if (firstDay !== lastDay) return `entre ${first.toLowerCase()} e ${last.toLowerCase()}`
  const span = `entre ${firstTime} e ${lastTime}`
  if (firstDay === 'Hoje') return span
  return firstDay === 'Ontem' ? 'ontem, ' + span : `em ${firstDay}, ${span}`
}

function explain(item: Automation, name: string, now: Date) {
  const failing = item.finished.slice(0, item.failures).toReversed()
  const ids = list(failing.map((run) => String(runNumber(run))))
  const count = failing.length
  const first = failing[0]
  const others = item.alsoFailing.length
    ? ` Também falhando na automação: ${list(item.alsoFailing)}.`
    : ''
  const where = ` Branch ${item.branch}.${others}`
  const scope = severalBranches(item) ? ` da branch ${item.branch}` : ''
  if (!item.lastPassed || !first)
    return {
      title: `${name} falhou em todas as execuções com resultado${scope}`,
      text: `${plural(count, 'execução', 'execuções')}: ${ids}. Não há uma anterior que passou para dizer quando quebrou.${where}`,
    }
  const after = count === 1 ? 'na' : `nas ${count} seguintes,`
  // A retry gives an old run a new date, and then the dates no longer bound the failure.
  const bounded = runDate(item.lastPassed) <= runDate(first)
  return {
    title: bounded
      ? `${name} quebrou ${period(runDate(item.lastPassed), runDate(first), now)}`
      : `${name} está falhando`,
    text: `Passou na execução ${runNumber(item.lastPassed)} e falhou ${after} ${ids}.${where}`,
  }
}

const newest = (item: Automation) => item.finished[0]?.updated ?? ''

/** One banner, about the most recent failure. Other failing automations are only named. */
export function breakage(shown: Automation[], all: Automation[], now = new Date()) {
  const [main, ...others] = shown
    .filter((item) => item.failures > 0)
    .toSorted((a, b) => newest(b).localeCompare(newest(a)))
  if (!main) return ''
  const { title, text } = explain(main, displayName(main, all), now)
  const also = others.length
    ? ` Também falhando: ${list(others.map((item) => displayName(item, all)))}.`
    : ''
  const bars = history(
    main.runs
      .filter((run) => run.ref === main.branch)
      .toReversed()
      .map((run) => run.status),
  )
  return banner('fail', title, text + also, { asideHtml: bars })
}
