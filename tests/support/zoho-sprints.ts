/** Synthetic Zoho Sprints with the same shapes as the service. Every name here is fictional. */
import assert from 'node:assert/strict'

const root = 'https://sprintsapi.zoho.com/zsapi'
export const ids = {
  team: '7001',
  project: '8001',
  sprint: '9001',
  backlog: '101',
  active: '102',
  done: '103',
  ana: '501',
  bruno: '502',
}
export interface FakeItem {
  id: string
  number: number
  title: string
  status: string
  type?: string
  owners?: string[]
  parent?: string
  description?: string
  docs?: boolean
  releases?: number
  sequence?: number
  board?: string
}
interface FakeEvent {
  kind: number
  time: number | string
  user?: string
  values: Record<string, unknown>
}
const statusNames: Record<string, string> = {
  [ids.backlog]: 'Backlog homologação',
  [ids.active]: 'Em Homologação',
  [ids.done]: 'Concluído',
}
const people = { '999991': 'Unassigned', [ids.ana]: 'Ana Exemplo', [ids.bruno]: 'Bruno Dev' }
const fields = [
  'itemName',
  'itemNo',
  'sprintId',
  'statusId',
  'statusName',
  'itemTypeName',
  'ownerId',
  'parentItem',
  'isDocsAdded',
  'description',
  'releaseCount',
  'sequence',
]
const positions = (names: string[]) => Object.fromEntries(names.map((name, at) => [name, at]))

function values(item: FakeItem) {
  return [
    item.title,
    String(item.number),
    item.board ?? ids.sprint,
    item.status,
    statusNames[item.status],
    item.type ?? 'Bug',
    item.owners ?? [],
    item.parent ?? '0',
    item.docs ?? false,
    item.description ?? '',
    item.releases ?? 0,
    item.sequence ?? null,
  ]
}
const itemsAnswer = (items: FakeItem[], next: unknown = false) => ({
  status: 'success',
  itemIds: items.map((item) => item.id),
  itemJObj: Object.fromEntries(items.map((item) => [item.id, values(item)])),
  item_prop: positions(fields),
  userDisplayName: people,
  next,
})

export const comment = (text: string, time: FakeEvent['time'], user = ids.bruno): FakeEvent => ({
  kind: 11,
  time,
  user,
  values: { 1: { title: text } },
})
export const childEvent = (number: number, project = 12): FakeEvent => ({
  kind: 8,
  time: '2026-01-02T10:00:00Z',
  values: { 2: { url: `#itemdetails/P${project}/I${number}` } },
})
export const versionEvent = (name: string): FakeEvent => ({
  kind: 126,
  time: '2026-01-03T10:00:00Z',
  values: { 101: { title: name } },
})
export const activity = (events: FakeEvent[], next: unknown = false) => ({
  status: 'success',
  audit_prop: { activity: 1, userId: 2, display: 3, displayprop: 4, actiontime: 7 },
  auditJObj: {
    day: {
      auditObj: Object.fromEntries(
        events.map(({ kind, time, user, values: shown }, at) => [
          `event${at}`,
          ['x', kind, user ?? '', '', { values: shown }, '', '', time],
        ]),
      ),
    },
  },
  userDisplayName: people,
  next,
})

/** Answers only the documented reading routes and records each address that was asked. */
export function fakeSprints(items: FakeItem[], pageLimit = 50) {
  const calls: URL[] = []
  const events = new Map<string, FakeEvent[]>()
  const files = new Map<string, Record<string, unknown>[]>()
  /** Answer used instead of the normal one, by a part of the address. */
  const broken = new Map<string, () => Response>()
  const kinds = () => calls.map((url) => url.pathname.replace('/zsapi', '') + url.search)

  function table(name: 'status' | 'project') {
    if (name === 'project')
      return {
        status: 'success',
        projectIds: [ids.project],
        projectJObj: { [ids.project]: ['Loja Demo', 12, 'DEMO'] },
        project_prop: { projName: 0, projNo: 1, prefix: 2 },
        next: false,
      }
    return {
      status: 'success',
      statusIds: Object.keys(statusNames),
      statusJObj: Object.fromEntries(
        Object.entries(statusNames).map(([id, label]) => [id, [label]]),
      ),
      status_prop: { statusName: 0 },
      next: false,
    }
  }
  const expectedColumns = [ids.backlog, ids.active]
  function boardPage(url: URL) {
    const filter: unknown = JSON.parse(url.searchParams.get('filter') ?? '')
    assert.deepEqual(filter, {
      'I-status': expectedColumns,
      queryType: 1,
      jsontmpl: 'item_default',
    })
    const start = Number(url.searchParams.get('index')) - 1
    // One item of another column checks that the client filters the answer again.
    const listed = items.map((item) => ({ ...item, description: '' }))
    return itemsAnswer(listed.slice(start, start + pageLimit), start + pageLimit < items.length)
  }
  function answer(url: URL): unknown {
    const path = url.pathname.replace('/zsapi', '')
    const project = `/team/${ids.team}/projects/${ids.project}/`
    if (path === '/teams/')
      return {
        status: 'success',
        portals: [{ zsoid: ids.team, teamName: 'Equipe Demo', orgName: 'equipedemo' }],
      }
    if (path === `/team/${ids.team}/projects/` || path === project) return table('project')
    if (path === `${project}itemstatus/`) return table('status')
    if (path === `${project}item/`) {
      const numbers: unknown = JSON.parse(url.searchParams.get('itemnoarr') ?? '')
      assert.ok(Array.isArray(numbers))
      return itemsAnswer(items.filter((item) => numbers.includes(item.number)))
    }
    if (path === `${project}sprints/${ids.sprint}/item/`) return boardPage(url)
    const [, id = '', part] = /\/item\/(\d+)\/(attachments\/|activity\/)?$/.exec(path) ?? []
    const item = items.find((entry) => entry.id === id)
    assert.ok(item, 'unexpected address: ' + path)
    if (part === 'attachments/')
      return { status: 'success', itemAttachments: { list: files.get(id) ?? [] } }
    return part ? activity(events.get(id) ?? []) : itemsAnswer([item])
  }
  const read = (url: URL) => {
    assert.equal(url.href.slice(0, root.length), root)
    calls.push(url)
    const failing = [...broken].find(([part]) => (url.pathname + url.search).includes(part))
    return failing ? failing[1]() : Response.json(answer(url))
  }
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(init?.redirect, 'error')
    const url = new URL(String(input))
    if (init.method === 'POST')
      return Response.json({
        access_token: 'synthetic-access',
        refresh_token: 'synthetic-refresh',
        expires_in: 3600,
      })
    assert.equal(init.method, 'GET')
    return read(url)
  }
  return { fetch: fetcher, calls, kinds, events, files, broken, items, expectedColumns }
}
