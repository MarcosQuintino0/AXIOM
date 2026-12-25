import type {
  KnowledgeGap,
  KnowledgeKind,
  KnowledgeRecord,
  KnowledgeView,
} from '../../src/context/knowledge/index.js'

// The host inserts one escaped JSON data block next to this self-contained module.
declare const view: Pick<KnowledgeView, 'items' | 'conflicts' | 'gaps'>

const kinds: Record<KnowledgeKind, string> = {
  document: 'Documento',
  code: 'Código',
  ticket: 'Chamado',
  commit: 'Commit',
  release: 'Nota de versão',
  test: 'Teste',
  rule: 'Regra',
  evidence: 'Evidência',
  decision: 'Parecer',
}
const reasons: Record<KnowledgeGap['reason'], string> = {
  missing: 'Sem registros nesta visão',
  removed: 'Fonte removida',
  revoked: 'Acesso revogado',
  unavailable: 'Fonte indisponível',
  'outside-validity': 'Fora da vigência',
  dependency: 'Dependência ausente nesta visão',
}

interface Entry {
  title: string
  subtitle: string
  index: string
  render: () => void
}

const catalog = {
  Itens: new Map<string, Entry>(),
  Fontes: new Map<string, Entry>(),
  Conflitos: new Map<string, Entry>(),
  Lacunas: new Map<string, Entry>(),
}
type Section = keyof typeof catalog

function element<Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text = '', style = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = style
  return node
}

function button(text: string, action: () => void, style = '') {
  const node = element('button', text, style)
  node.onclick = action
  return node
}

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function entry(title: string, subtitle: string, keywords: string[], render: () => void): Entry {
  return { title, subtitle, index: normalize([title, subtitle, ...keywords].join(' ')), render }
}

const detail = document.querySelector<HTMLElement>('#detail')!
const search = document.querySelector<HTMLInputElement>('#search')!
const sections = document.querySelector<HTMLElement>('#sections')!
const records = new Map(view.items.map((item) => [item.id, item]))
const bySource = new Map<string, string[]>()
const derivatives = new Map<string, string[]>()
const gaps = new Map(view.gaps.map((gap) => [gap.source, reasons[gap.reason]]))

function add(index: Map<string, string[]>, key: string, id: string) {
  const ids = index.get(key) ?? []
  ids.push(id)
  index.set(key, ids)
}

function link(section: Section, key: string, subtitle: string) {
  const node = button('', () => follow(section, key), 'link')
  const label = element('span')
  label.append(element('b', key), element('small', subtitle))
  const arrow = element('span', '↗')
  arrow.setAttribute('aria-hidden', 'true')
  node.append(label, arrow)
  return node
}

function related(title: string, ids: string[], claims = false) {
  const list = element('div', '', 'relations')
  for (const id of ids) {
    const item = records.get(id)
    if (!item) continue
    const label = claims && item.claim ? item.claim.value : kinds[item.kind]
    const state = item.stale ? ' · Defasado' : ''
    list.append(link('Itens', id, label + ' · ' + item.source + state))
  }
  if (list.childElementCount) detail.append(element('h3', title), list)
}

function fact(label: string, value: string) {
  const row = element('div')
  row.append(element('dt', label), element('dd', value))
  return row
}

function dateLabel(value: string | undefined) {
  return value ? value.split('-').reverse().join('/') : 'Não informada'
}

function citation(item: KnowledgeRecord) {
  const facts = element('dl', '', 'facts')
  facts.append(
    fact('Origem', item.origin + ' · linha ' + item.line),
    fact('Versão', item.version),
    fact('Vigência inicial', dateLabel(item.validFrom)),
    fact('Vigência final', dateLabel(item.validTo)),
  )
  if (item.review) {
    const { verdict, reviewer, reviewedOn, reason, target } = item.review
    facts.append(
      fact('Parecer', verdict === 'confirmed' ? 'Confirmado' : 'Refutado'),
      ...(target === undefined ? [] : [fact('Alvo do parecer', target)]),
      fact('Revisão', reviewer + ' · ' + dateLabel(reviewedOn)),
      fact('Motivo', reason),
    )
  }
  const stamp = element('details')
  stamp.append(element('summary', 'Hash do registro'), element('code', item.digest))
  detail.append(facts, stamp)
}

function itemPanel(item: KnowledgeRecord) {
  if (item.stale)
    detail.append(
      element('p', 'Conteúdo defasado. Uma fonte direta ou indireta está indisponível.', 'warning'),
    )
  detail.append(element('p', item.text, 'excerpt'))
  if (item.claim) {
    const { key, value } = item.claim
    const claim = element('div', '', 'claim')
    claim.append(element('small', key), element('strong', value))
    if (catalog.Conflitos.has(key))
      claim.append(button('Comparar valores em conflito', () => follow('Conflitos', key)))
    detail.append(claim)
  }
  citation(item)
  detail.append(
    element('h3', 'Fonte'),
    link('Fontes', item.source, gaps.get(item.source) ?? 'Ver itens desta fonte'),
  )
  related('Deriva de', item.derivedFrom ?? [])
  related('Usado por', derivatives.get(item.id) ?? [])
}

function addItem(item: KnowledgeRecord) {
  add(bySource, item.source, item.id)
  for (const parent of item.derivedFrom ?? []) add(derivatives, parent, item.id)
  const label = [kinds[item.kind], item.source]
  if (item.stale) label.push('Defasado')
  const words = [
    item.text,
    item.version,
    item.origin,
    item.review?.reason ?? '',
    item.claim?.key ?? '',
    item.claim?.value ?? '',
  ]
  catalog.Itens.set(
    item.id,
    entry(item.id, label.join(' · '), words, () => itemPanel(item)),
  )
}

function addSource(source: string) {
  const ids = bySource.get(source) ?? []
  const gap = gaps.get(source)
  const label = 'Itens visíveis · ' + ids.length
  catalog.Fontes.set(
    source,
    entry(source, gap ? label + ' · ' + gap : label, ids, () => {
      if (gap) detail.append(link('Lacunas', source, gap))
      related('Itens desta fonte', ids)
    }),
  )
  if (gap)
    catalog.Lacunas.set(
      source,
      entry(source, gap, [], () => {
        detail.append(
          element(
            'p',
            'Confira o escopo e a data da consulta antes de usar esta fonte.',
            'warning',
          ),
        )
        detail.append(link('Fontes', source, label))
      }),
    )
}

function buildCatalog() {
  view.items.forEach(addItem)
  const sources = new Set([...bySource.keys(), ...gaps.keys()])
  for (const source of sources) addSource(source)
  for (const { key, ids } of view.conflicts) {
    const words = ids.flatMap((id) => {
      const item = records.get(id)
      return [id, item?.source ?? '', item?.claim?.value ?? '']
    })
    catalog.Conflitos.set(
      key,
      entry(key, 'Registros em conflito · ' + ids.length, words, () => {
        detail.append(
          element(
            'p',
            'Há valores diferentes para a mesma chave. Confira as condições e a vigência de cada fonte.',
            'warning',
          ),
        )
        related('Valores e origens', ids, true)
      }),
    )
  }
}

const pageSize = 8
let section: Section = 'Itens'
let results: Entry[] = []
let page = 0
let selected: Entry | undefined
const tabs = new Map<Section, HTMLButtonElement>()
interface Visit {
  section: Section
  query: string
  selected: Entry
}
const trail: Visit[] = []

function showDetail(current: Entry | undefined) {
  detail.replaceChildren()
  if (!current) {
    detail.append(element('h2', search.value ? 'Nenhum resultado' : 'Seção sem registros'))
    detail.append(
      element(
        'p',
        search.value
          ? 'Tente outro termo ou limpe a busca.'
          : 'Consulte outra seção ou confira as permissões e a versão da consulta.',
      ),
    )
    return
  }
  if (trail.length) detail.append(button('← Voltar', goBack, 'back'))
  detail.append(element('span', current.subtitle, 'eyebrow'), element('h2', current.title))
  current.render()
  detail.append(button('↑ Voltar ao índice', () => search.focus(), 'return'))
}

function select(current: Entry | undefined, move = false) {
  selected = current
  showDetail(current)
  const list = document.querySelector<HTMLElement>('#results')!
  list.replaceChildren()
  const start = page * pageSize
  for (const row of results.slice(start, start + pageSize)) {
    const choice = button('', () => select(row, true), 'choice')
    choice.append(element('small', row.subtitle), element('b', row.title))
    choice.setAttribute('aria-current', String(row === selected))
    list.append(choice)
  }
  if (move) {
    detail.focus({ preventScroll: true })
    detail.scrollIntoView({ block: 'start' })
  }
}

function displayPage(index: number, current?: Entry) {
  page = index
  const count = Math.ceil(results.length / pageSize)
  document.querySelector<HTMLButtonElement>('#previous')!.disabled = page === 0
  document.querySelector<HTMLButtonElement>('#next')!.disabled = page + 1 >= count
  document.querySelector<HTMLElement>('#page')!.textContent = count ? page + 1 + ' / ' + count : ''
  select(current ?? results[page * pageSize], Boolean(current))
}

function update(target?: Entry) {
  const words = normalize(search.value.trim()).split(/\s+/)
  const entries = catalog[section]
  results = [...entries.values()].filter((row) => words.every((word) => row.index.includes(word)))
  for (const [name, tab] of tabs) tab.setAttribute('aria-pressed', String(section === name))
  document.querySelector<HTMLElement>('#summary')!.textContent =
    section + ' · ' + results.length + ' de ' + entries.size
  const index = target ? results.indexOf(target) : 0
  displayPage(Math.floor(Math.max(index, 0) / pageSize), target)
}

function goBack() {
  const visit = trail.pop()
  if (!visit) return
  search.value = visit.query
  section = visit.section
  update(visit.selected)
}

function follow(destination: Section, key: string) {
  const target = catalog[destination].get(key)
  if (!target) return
  if (selected) trail.push({ section, query: search.value, selected })
  section = destination
  search.value = ''
  update(target)
}

function start() {
  buildCatalog()
  for (const name of ['Itens', 'Fontes', 'Conflitos', 'Lacunas'] as const) {
    const tab = button(name, () => {
      trail.length = 0
      search.value = ''
      section = name
      update()
    })
    tab.append(element('b', String(catalog[name].size)))
    tabs.set(name, tab)
    sections.append(tab)
  }
  search.oninput = () => {
    trail.length = 0
    update()
  }
  document.querySelector<HTMLButtonElement>('#clear')!.onclick = () => {
    search.value = ''
    trail.length = 0
    update()
    search.focus()
  }
  document.querySelector<HTMLButtonElement>('#previous')!.onclick = () => displayPage(page - 1)
  document.querySelector<HTMLButtonElement>('#next')!.onclick = () => displayPage(page + 1)
  update()
}

start()
