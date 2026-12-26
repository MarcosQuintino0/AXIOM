/*
 * What the agents concluded, quoted from their final accepted answers. The answers have no field
 * for what was left without proof, so nothing is extracted: the whole conclusion is quoted, apart
 * from the limits that the engine computes.
 */
import type { AgentTurn } from '../../missions/agent-model.js'
import type { AttemptView } from '../../missions/model.js'
import { agentName } from '../../missions/worker-advice.js'
import { protect } from '../protect.js'
import type { AgentReading, DeliveryView } from './model.js'

/** Characters shared by every quote, so that the default text stays inside its own limit. */
const maxQuoted = 8000
const maxEach = 4000
const cut = '[Texto cortado. A resposta inteira está na página da investigação.]'
const address = /\b[a-z][a-z\d+.-]*:\/\/\S+/gi

const readingsTitle = 'Conclusão dos agentes, com o que consideram sem prova'
const readingsNotice =
  'Texto copiado das respostas finais dos agentes. É a opinião deles, não uma prova: vale o resultado de cada caso. Eles não recebem as leituras gravadas em cada passo, que podem responder a uma dúvida citada aqui.'

/** The conclusion of an accepted answer. Plans and analyses come before the tests. */
function conclusionOf({ role, answer }: AgentTurn): AgentReading[] {
  if (answer?.task === 'assess')
    return [{ title: `${agentName(role)}, leitura dos resultados`, text: answer.summary }]
  if (answer?.task === 'judge')
    return [{ title: `${agentName(role)}, parecer da revisão`, text: answer.opinion }]
  return []
}

/** The last conclusion of each agent, protected and bounded. */
export function readingsOf({ turns = [] }: AttemptView): AgentReading[] {
  const accepted = turns.filter((turn) => turn.state === 'received').flatMap(conclusionOf)
  const last = new Map(accepted.map((item) => [item.title, item.text]))
  const limit = Math.min(maxEach, Math.floor(maxQuoted / Math.max(1, last.size)))
  return [...last].map(([title, text]) => {
    const safe = protect(text).replace(address, '[endereço oculto]').trim()
    return { title, text: safe.length > limit ? `${safe.slice(0, limit)}…\n${cut}` : safe }
  })
}

/** Lines of the default text. The mark on each line tells the quote from the result. */
export function quoteLines(readings: AgentReading[]): string[] {
  if (readings.length === 0) return []
  const quotes = readings.flatMap(({ title, text }) => [
    '',
    `${title}:`,
    ...text.split('\n').map((line) => `> ${line}`.trimEnd()),
  ])
  return ['', `${readingsTitle}:`, readingsNotice, ...quotes]
}

/** How the engine introduces the words of an agent that took the support of a result away. */
const objections = ['não concordou', 'não sustentou o resultado do laboratório']

/** Every objection as the evidence quotes it, the longest first, with the fact that stays. */
function quotedObjections({ turns = [] }: AttemptView): [string, string][] {
  const words = turns.flatMap(({ answer }) => {
    if (answer?.task === 'assess') return answer.readings.map((item) => item.explanation)
    return answer?.task === 'judge' ? answer.decisions.map((item) => item.reason) : []
  })
  return words
    .flatMap((said) =>
      objections.map((fact): [string, string] => [
        protect(`${fact}: ${said}`).trim().replace(/\.$/, ''),
        `${fact}.`,
      ]),
    )
    .sort(([one], [other]) => other.length - one.length)
}

/**
 * The delivery after a person edited the text. From then on only that text tells what the agents
 * thought: the rest keeps the evidence, the limits and the fact that an agent objected.
 */
export function withoutOpinions(view: DeliveryView, attempt: AttemptView): DeliveryView {
  const quoted = quotedObjections(attempt)
  const clean = (text: string) =>
    quoted.reduce(
      (kept, [quote, fact]) => kept.replaceAll(`${quote}.`, fact).replaceAll(quote, fact),
      text,
    )
  return {
    ...view,
    headline: clean(view.headline),
    limits: view.limits.map(clean),
    cases: view.cases.map((item) => ({
      ...item,
      result: clean(item.result),
      proves: clean(item.proves),
      cautions: item.cautions.map(clean),
    })),
    readings: [],
  }
}
