import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { InvestigationView } from '../../src/modules/axiom/failure-lab/model.js'
import { suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { returnedTo } from '../../src/modules/axiom/list-place.js'
import type {
  AttemptSummary,
  AttemptView,
  MissionReads,
  Publication,
  TicketSource,
} from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'
import { frame, stepPage } from '../../src/modules/axiom/views/mission-frame.js'
import { nextStep } from '../../src/modules/axiom/views/mission-next.js'
import { missionQueue } from '../../src/modules/axiom/views/mission-queue.js'
import { sourceAddress } from '../../src/modules/axiom/views/ticket-source.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'
import { present } from '../support/fixtures.js'

const stamp = '2026-12-25T12:00:00.000Z'

const attempt = (changes: Partial<AttemptSummary> = {}): AttemptSummary => ({
  id: 'a1',
  ticket: '4521-1',
  number: 1,
  kind: 'investigation',
  origin: '',
  title: 'Cancelamento sem estorno',
  ticketNumber: '4521',
  version: '4.18.2',
  base: 'A',
  generation: 1,
  team: teamOf('light'),
  status: 'ended',
  wish: '',
  phase: 'verdict',
  outcome: 'failed',
  reason: '',
  waitingFor: '',
  usedMs: 1,
  created: stamp,
  ended: stamp,
  review: 'none',
  counts: { passed: 0, failed: 1, unknown: 0, total: 1 },
  questionOpen: false,
  readAt: stamp,
  ...changes,
})
const retest = (changes: Partial<AttemptSummary> = {}) =>
  attempt({
    id: 'a2',
    number: 2,
    kind: 'retest',
    origin: 'a1',
    version: '4.18.3',
    outcome: 'passed',
    ...changes,
  })
const other = attempt({
  id: 'b1',
  ticket: '4522-1',
  ticketNumber: '4522',
  title: 'Filtro por data',
})

interface Fake {
  attempts?: AttemptSummary[]
  reports?: Partial<Publication>[]
  source?: TicketSource
}
/** Only what the list and the header read. */
function deskOf({ attempts = [], reports = [], source }: Fake): MissionReads {
  const desk: Partial<MissionReads> = {
    attempts: () => attempts,
    ticket: (id) => ({ id, ...(source && { source }) }) as ReturnType<MissionReads['ticket']>,
    publication: (id, kind) =>
      kind === 'report' ? (reports.find((item) => item.attempt === id) as Publication) : undefined,
    installation: (base) => ({ base, version: '4.18.2', generation: 1 }),
    catalog: { fixedVersion: '4.18.3' } as MissionReads['catalog'],
  }
  return desk as MissionReads
}

const spec = present(suite()[0])
const failureOf = (id: string, changes: Partial<InvestigationView> = {}) =>
  ({
    id,
    failure: { id: '2-' + spec.id, project: 'mercado-demo/automacao-web', pipeline: 2, spec },
    status: 'done',
    phase: 'conclusion',
    created: stamp,
    conclusion: { cause: 'product', text: '', basis: [], agrees: true },
    ...changes,
  }) as InvestigationView

function list(desk: MissionReads, query = '', views: InvestigationView[] = []) {
  const failures = { investigations: () => views }
  const space = { options: { failures } } as unknown as Workspace
  const params = new URLSearchParams(query)
  return missionQueue({ space, desk, params, key: 'csrf', id: '', view: 'missions' })
}
const rowsOf = (html: string) => html.split('<li class="v2-inbox-row">').slice(1)
const hrefs = (html: string) =>
  [...html.matchAll(/href="([^"]+)"/g)].map(([, address = '']) => address.replaceAll('&amp;', '&'))

test('a ticket has one row with its newest attempt, and its retest stays in the history', () => {
  const html = list(deskOf({ attempts: [retest(), attempt(), other] }))
  const [first = '', second = '', ...more] = rowsOf(html)
  assert.equal(more.length, 0)
  assert.match(first, /^<a class="v2-entry" href="\?view=mission&amp;id=a2"/)
  assert.match(first, /Chamado 4521 · Versão 4\.18\.3 · Tentativa 2 · Reteste/)
  assert.match(first, /id="history-ticket-4521"><summary>Histórico · 2 tentativas/)
  const history = first.slice(first.indexOf('<details'))
  assert.deepEqual(hrefs(history), ['?view=mission&id=a2', '?view=mission&id=a1'])
  assert.match(history, /Critérios atendidos[\s\S]*Versão 4\.18\.2[\s\S]*Defeito do produto/)
  assert.doesNotMatch(second, /<details/, 'one attempt has no history to open')
})

test('a second investigation cannot hide the first report awaiting confirmation', () => {
  const attempts = [attempt({ id: 'a2', number: 2 }), attempt()]
  const reports = [{ attempt: 'a1', kind: 'report' as const, state: 'uncertain' as const }]
  const html = list(deskOf({ attempts, reports }))
  assert.equal(rowsOf(html).length, 1)
  assert.match(html, /Envio sem confirmação/)
  assert.ok(hrefs(html).includes('?view=mission-report&id=a1'))
})

test('what still waits in an older attempt keeps the ticket waiting and has its own link', () => {
  const attempts = [retest(), attempt()].map(({ readAt: _, ...unread }) => unread)
  const reports = [{ attempt: 'a1', kind: 'report' as const, state: 'draft' as const }]
  const html = list(deskOf({ attempts, reports }))
  assert.equal(rowsOf(html).length, 1)
  assert.match(html, /Esperam você/)
  const pending = html.match(/<p class="v2-inbox-pending">.*?<\/p>/g) ?? []
  assert.equal(pending.length, 1, 'the row itself opens the result of the newest attempt')
  assert.match(pending[0] ?? '', /Relato para revisar · Tentativa 1 · Versão 4\.18\.2/)
  assert.deepEqual(hrefs(pending[0] ?? ''), ['?view=mission-report&id=a1'])
})

test('tickets and automations are apart, each with its own count', () => {
  const desk = deskOf({ attempts: [attempt(), other] })
  const tickets = list(desk, '', [failureOf('F-1')])
  assert.match(tickets, /aria-current="page">.*?Chamados<span class="v2-count">2</)
  assert.match(tickets, /Automações<span class="v2-count">1</)
  assert.doesNotMatch(tickets, /Pipeline 2/)
  const automations = list(desk, 'origin=automations', [failureOf('F-1')])
  assert.match(automations, /mercado-demo\/automacao-web · Pipeline 2/)
  assert.doesNotMatch(automations, /Chamado 4521/)
  assert.match(list(deskOf({}), '', [failureOf('F-1')]), /Pipeline 2/, 'the only origin opens')
  assert.match(list(desk, 'origin=automations'), /Nenhuma automação investigada/)
})

test('a failure investigated again keeps one row and what was not read', () => {
  const views = [
    failureOf('F-2', { created: '2026-12-26T12:00:00.000Z', readAt: stamp }),
    failureOf('F-1'),
  ]
  const html = list(deskOf({}), '', views)
  const [row = '', ...more] = rowsOf(html)
  assert.equal(more.length, 0)
  assert.match(html, /Esperam você/)
  assert.match(row, /href="\?view=failure&amp;id=F-2"/)
  assert.match(row, /Resultado para revisar · Investigação F-1/)
  assert.match(row, /Histórico · 2 investigações/)
})

test('search and situation work together and follow the person to each page', () => {
  const running = attempt({ id: 'c1', ticketNumber: '4523', title: 'Extrato', status: 'running' })
  const desk = deskOf({ attempts: [running, attempt(), other] })
  assert.equal(rowsOf(list(desk, 'q=%234521')).length, 1)
  assert.equal(rowsOf(list(desk, 'q=FILTRO')).length, 1)
  assert.equal(rowsOf(list(desk, 'state=running')).length, 1)
  assert.equal(
    rowsOf(list(desk, 'state=unknown')).length,
    3,
    'an unknown situation filters nothing',
  )
  const html = list(desk, 'origin=tickets&state=done&q=estorno')
  assert.ok(hrefs(html).includes('?view=mission&id=a1&state=done&q=estorno'))
  assert.match(html, /name="state" value="done"[\s\S]*name="q" value="estorno"/)
  const nothing = list(desk, 'state=running&q=estorno')
  assert.match(nothing, /Nenhuma investigação com estes filtros/)
  assert.ok(hrefs(nothing).includes('?view=missions&origin=tickets'))
  assert.doesNotMatch(list(desk, 'q=%3Cimg%3E'), /<img/)
})

test('the search field stays outside of the region that refreshes', () => {
  const html = list(deskOf({ attempts: [attempt()] }))
  assert.ok(html.indexOf('type="search"') < html.indexOf('data-part="list"'))
})

test('an operation returns to its page with the filters, and to another one without them', () => {
  const back = 'view=failure&id=F-1&state=waiting&q=saldo'
  const same = '?view=failure&id=F-1'
  assert.equal(returnedTo(same, back), same + '&state=waiting&q=saldo')
  const step = 'view=mission-raise&id=a1&q=saldo'
  assert.equal(returnedTo('?view=mission&id=a1', step), '?view=mission&id=a1&q=saldo')
  assert.equal(returnedTo('?view=failure&id=F-2', back), '?view=failure&id=F-2')
  assert.equal(returnedTo('?view=missions', 'view=home&q=saldo'), '?view=missions')
  assert.equal(returnedTo(same, 'view=home'), same)
  assert.equal(returnedTo('/p/loja/?view=repos', back), '/p/loja/?view=repos')
})

const view = (summary: AttemptSummary) => summary as AttemptView
const header = (desk: MissionReads, query = '') =>
  frame(view(retest()), 'Título', '', { desk, params: new URLSearchParams(query) })

test('the header names the ticket and leads back to the list as it was', () => {
  const html = header(deskOf({ attempts: [retest(), attempt()] }), 'state=done&q=estorno')
  assert.match(html, /Reteste do chamado 4521 · Versão 4\.18\.3 · Laboratório A · Tentativa 2/)
  const addresses = hrefs(html)
  assert.equal(addresses[0], '?view=missions&origin=tickets&state=done&q=estorno')
  assert.ok(addresses.includes('?view=mission-note&id=4521-1'))
  assert.match(html, /Ver chamado simulado/)
  assert.doesNotMatch(html, /Abrir no Zoho/)
  const attempts = html.slice(html.indexOf('class="v2-attempts"'))
  assert.match(attempts, /id=a2[^>]*aria-current="page"[\s\S]*id=a1[^>]*>[\s\S]*Reprovado/)
  assert.doesNotMatch(header(deskOf({ attempts: [retest()] })), /v2-attempts/)
})

test('attempts of a ticket received twice say which arrival they belong to', () => {
  const again = attempt({ id: 'a3', ticket: '4521-2' })
  const reports = ['a1', 'a3'].map((id) => ({
    attempt: id,
    kind: 'report' as const,
    state: 'uncertain' as const,
  }))
  const desk = deskOf({ attempts: [again, attempt(), other], reports })
  const [row = '', single = ''] = rowsOf(list(desk))
  assert.match(row, /Chamado 4521 · Versão 4\.18\.2 · Recebimento 2 · Tentativa 1/)
  for (const arrival of [1, 2])
    assert.ok(
      row.includes(`Envio sem confirmação · Recebimento ${arrival} · Tentativa 1 · Versão 4.18.2`),
    )
  const history = row.slice(row.indexOf('<details'))
  assert.match(history, /Recebimento 2 · Tentativa 1[\s\S]*Recebimento 1 · Tentativa 1/)
  assert.doesNotMatch(single, /Recebimento/, 'one arrival needs no name')

  const html = frame(view(again), 'Título', '', { desk, params: new URLSearchParams() })
  assert.match(html, /Laboratório A · Recebimento 2 · Tentativa 1/)
  const nav = html.slice(html.indexOf('class="v2-attempts"'))
  assert.match(nav, /Recebimento 2 · Tentativa 1<[\s\S]*Recebimento 1 · Tentativa 1</)
})

test('the next step and the pages after it keep the filters of the list', () => {
  const place = '&state=waiting&q=4521'
  const cases = [{ status: 'unknown' }]
  const unsure = { ...retest({ outcome: 'unknown' }), cases } as unknown as AttemptView
  const reports = [{ attempt: 'a2', kind: 'report' as const, state: 'draft' as const, text: '' }]
  const desk = deskOf({ attempts: [unsure, attempt()], reports })
  const params = new URLSearchParams('view=mission&id=a2' + place)
  const props = {
    space: { options: {} } as unknown as Workspace,
    desk,
    params,
    key: 'csrf',
    id: 'a2',
    view: 'mission',
  }
  const next = hrefs(nextStep(props, unsure))
  for (const address of [
    '?view=mission-report&id=a2' + place,
    `?view=mission&id=a2&cases=open${place}#plan`,
    '?view=mission-retest&id=a2' + place,
    '?view=missions&origin=tickets' + place,
  ])
    assert.ok(next.includes(address), address + ' in ' + next.join(' '))
  const step = stepPage(props, unsure, { title: 'Relato', subtitle: '' }, '')
  assert.equal(hrefs(step)[0], '?view=mission&id=a2' + place)
})

const origins = ['https://sprints.zoho.com']
test('only an address of an authorised origin opens the real ticket', () => {
  const url = 'https://sprints.zoho.com/workspace/x#item/1'
  assert.equal(sourceAddress({ url, origins }), url)
  for (const refused of [
    'javascript:alert(1)',
    'http://sprints.zoho.com/x',
    'https://sprints.zoho.com.evil.test/x',
    'https://user:pass@sprints.zoho.com/x',
    'https://sprints.zoho.com:444/x',
    '/workspace/x',
    '',
  ])
    assert.equal(sourceAddress({ url: refused, origins }), undefined, refused)
  const real = header(deskOf({ source: { url, origins } }))
  assert.match(real, /target="_blank" rel="noopener noreferrer">.*Abrir no Zoho/)
  assert.doesNotMatch(real, /simulado/)
  const unsafe = header(deskOf({ source: { url: 'http://x.test', origins } }))
  assert.doesNotMatch(unsafe, /Abrir no Zoho|Ver chamado simulado|x\.test/)
})
