/** Forms of the coverage map. Nothing here writes in the product or sends anything outside. */
import {
  choose,
  clearPlan,
  confirmRule,
  decide,
  keepQuestion,
  linkTest,
  postpone,
  requestAutomation,
} from './coverage/choices.js'
import type { Coverage } from './coverage/engine.js'
import { idOf, sourceGroups, watchGroups } from './coverage/model.js'
import { linkStamp, planStamp } from './coverage/stamps.js'
import { href } from './design/html.js'
import { Refusal } from './missions/model.js'
import type { Request } from './operations.js'
import type { Product } from './products.js'

interface Call {
  coverage: Coverage
  id: string
  field: (name: string) => string
  form: URLSearchParams
  products: readonly Product[]
}
interface Outcome {
  /** Message for the person. The page that opens may already say it. */
  text?: string
  tone?: 'pass' | 'warn'
  /** Page to open. Without it the person stays on the page that sent the form. */
  view?: string
  query?: Record<string, string>
}
type Action = (call: Call) => Promise<Outcome | undefined> | Outcome | undefined

const texts = {
  stale: (version: string | undefined) =>
    `Nada foi alterado: a página era de outra versão do mapa ou estava desatualizada. ${version === undefined ? 'Ela foi recarregada.' : `Ela foi recarregada na versão ${version}.`} Confira antes de repetir. As outras versões estão em Fontes do mapa.`,
  link: 'Nada foi alterado: o caso ou o teste mudou depois que a página foi aberta. Confira o resultado esperado e o teste antes de repetir.',
  plan: 'Nada foi alterado: a seleção mudou depois que a página foi aberta. Confira os casos antes de repetir.',
}

/** A link is about the case and the test on screen. One that is gone has its own message. */
function requireSameLink({ coverage, id, field }: Call) {
  const map = coverage.need()
  const item = coverage.caseOf(id)
  const test = map.tests.findLast(
    ({ file, title }) => file === field('file') && title === field('title'),
  )
  if (item && test && field('seen') !== linkStamp(map, item, test)) throw new Refusal(texts.link)
}
/** An empty selection has its own message, and there is nothing to lose in it. */
function requireSamePlan({ coverage, field }: Call) {
  const map = coverage.need()
  if (map.plan.length && field('seen') !== planStamp(map, coverage.tests))
    throw new Refusal(texts.plan)
}

const start: Action = async ({ coverage, field, form }) => {
  const wanted = form.getAll('picked')
  const picked = sourceGroups.filter((name) => wanted.includes(name))
  const map = await coverage.start({ version: field('version'), picked })
  // The first pictures come with the map when the product has a local address.
  const screens = map.areas.some((area) => coverage.photos.addressOf(area) && !map.photos[area.id])
  const shoot = coverage.base && screens && !coverage.photos.running
  if (shoot) coverage.photos.startAll()
  const extra = shoot ? ' As telas estão sendo fotografadas.' : ''
  return { text: `Mapa da versão ${map.version} pronto.${extra}`, view: 'coverage' }
}

const update: Action = ({ coverage, field }) => {
  const client = (field('client') || field('id')) === 'codex' ? 'codex' : 'claude'
  coverage.update.start(client)
  return { view: 'coverage-changes' }
}

const decision: Action = ({ coverage, id, field }) => {
  const ids = id === 'all' ? coverage.pending.map((item) => item.id) : [id]
  if (id === 'all' && field('batch') !== idOf('batch', ...ids)) {
    return {
      text: 'As propostas mudaram. Confira a lista antes de decidir.',
      tone: 'warn',
      view: 'coverage-changes',
    }
  }
  const accepted = field('accepted') === '1'
  decide(coverage, ids, accepted)
  const text = accepted ? 'Nova regra em uso.' : 'Regra vigente mantida.'
  return { text, view: 'coverage-changes' }
}

const add: Action = ({ coverage, id }) => {
  choose(coverage, id, true)
  return { text: 'Caso selecionado.' }
}
const drop: Action = ({ coverage, id }) => {
  choose(coverage, id, false)
  return { text: 'Caso retirado da seleção.' }
}

const actions: ReadonlyMap<string, Action> = new Map<string, Action>([
  ['coverage-start', start],
  [
    'coverage-open',
    ({ coverage, id }) => {
      coverage.open(id)
      return { text: `Mapa da versão ${id} aberto.`, view: 'coverage' }
    },
  ],
  [
    'coverage-refresh',
    async ({ coverage }) => {
      const { decisions } = await coverage.refresh()
      const text = decisions.length
        ? 'Mapa atualizado. Há regra esperando a sua decisão.'
        : 'Mapa atualizado sem IA.'
      return { text, view: 'coverage-changes' }
    },
  ],
  ['coverage-update', update],
  [
    'coverage-cancel',
    ({ coverage }) => {
      if (!coverage.update.running) return undefined
      coverage.update.cancel()
      return { text: 'Cancelando a atualização.', view: 'coverage-changes' }
    },
  ],
  [
    'coverage-check',
    async ({ coverage, products }) => {
      coverage.recheck()
      await coverage.visit(products)
      const text = coverage.problem
        ? 'As fontes ainda não puderam ser lidas.'
        : 'Fontes conferidas agora, sem IA.'
      return { text, tone: coverage.problem ? 'warn' : 'pass', view: 'coverage-changes' }
    },
  ],
  ['coverage-decide', decision],
  [
    'coverage-watch',
    ({ coverage, form }) => {
      const wanted = form.getAll('watch')
      coverage.setWatch(watchGroups.filter((name) => wanted.includes(name)))
      return { text: 'Avisos salvos.', view: 'coverage-watch' }
    },
  ],
  ['coverage-pick', (call) => (call.field('on') === '1' ? add(call) : drop(call))],
  ['coverage-add', add],
  ['coverage-drop', drop],
  [
    'coverage-clear',
    (call) => {
      const { coverage, form } = call
      // The bar of the map only has a count, so its form does not say which cases were there.
      if (form.has('seen')) requireSamePlan(call)
      clearPlan(coverage)
      return { text: 'Seleção limpa.' }
    },
  ],
  [
    'coverage-later',
    ({ coverage, id }) => ({
      text: postpone(coverage, id) ? 'Guardado em Para depois.' : 'De volta às sugestões.',
    }),
  ],
  [
    'coverage-ask',
    ({ coverage, id }) => ({
      text: keepQuestion(coverage, id) ? 'Dúvida guardada.' : 'Dúvida removida das pendências.',
    }),
  ],
  [
    'coverage-confirm',
    ({ coverage, id, field }) => {
      const input = { expected: field('expected'), source: field('source') }
      const query = { id: confirmRule(coverage, id, input) }
      return {
        text: 'Regra registrada. O caso já pode ser selecionado.',
        view: 'coverage-case',
        query,
      }
    },
  ],
  [
    'coverage-link',
    (call) => {
      const { coverage, id, field } = call
      requireSameLink(call)
      const accepted = field('accepted') === '1'
      linkTest(coverage, { id, file: field('file'), title: field('title'), accepted })
      return { text: accepted ? 'Vínculo confirmado.' : 'Marcado: este teste não confere o caso.' }
    },
  ],
  [
    'coverage-request',
    (call) => {
      requireSamePlan(call)
      requestAutomation(call.coverage)
      const text = 'Pedido criado. Copie o texto ou baixe o arquivo.'
      return { text, view: 'coverage-selection' }
    },
  ],
  [
    'coverage-photo',
    ({ coverage, id, field }) =>
      coverage.photos.startOne(id, field('path')) ? { text: 'Fotografando a tela.' } : undefined,
  ],
])

/** Only the page of the open version may change it. A page from before the first map says so. */
function requireShown({ map }: Coverage, form: URLSearchParams) {
  if (form.get('shown') !== (map?.version ?? '')) throw new Refusal(texts.stale(map?.version))
}

const turns = new WeakMap<Coverage, Promise<unknown>>()
/** One operation at a time, so that no other tab changes the version in the middle of one. */
function inTurn<Result>(coverage: Coverage, work: () => Promise<Result>): Promise<Result> {
  const turn = (turns.get(coverage) ?? Promise.resolve()).then(work)
  turns.set(
    coverage,
    turn.catch(() => undefined),
  )
  return turn
}

/** Address to open after an operation of the map, or undefined when it is not available. */
export async function operateCoverage(
  { center, space, form, back }: Request,
  op: string,
): Promise<string | undefined> {
  const { coverage } = space
  const action = actions.get(op)
  if (!coverage || !action) return undefined
  const field = (name: string) => form.get(name)?.trim() ?? ''
  const outcome = await inTurn(coverage, async () => {
    requireShown(coverage, form)
    const products = center.registry.list()
    return action({ coverage, id: field('id'), field, form, products })
  })
  if (!outcome) return undefined
  const { text, tone = 'pass', view, query } = outcome
  const target = new URLSearchParams(view ? href(view, query) : back || href('coverage'))
  if (text) target.set('notice', center.tell(tone, text))
  return '?' + target.toString()
}
