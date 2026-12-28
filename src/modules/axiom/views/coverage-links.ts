/** Tests that a person can tie to a case: the ones with a similar name and a search in all others. */
import { type Case, type CoverageMap, fold, type KnownTest } from '../coverage/model.js'
import { caseStamp, linkStamp } from '../coverage/stamps.js'
import { type CaseTest, credits, type Hint, hintsOf } from '../coverage/tests.js'
import { esc, lucide } from '../design/components.js'
import { plural } from '../format.js'
import { type CoverageProps, factBlock, findIn, more, softForm } from './coverage-parts.js'

interface Shown {
  props: CoverageProps
  item: Case
}

/** Rows drawn at once. The search reaches the others. */
const limit = 20
const keyOf = ({ file, title }: KnownTest) => JSON.stringify([file, title])
/** A link is a file and a title, so a repeated declaration is the same choice. */
const choices = (map: CoverageMap) => [
  ...new Map(map.tests.map((test) => [keyOf(test), test])).values(),
]

function linkForm(
  { props, item }: Shown,
  test: KnownTest,
  look: { label: string; accepted: boolean; kind: 'soft' | 'link'; compact?: boolean },
) {
  const { label, accepted, kind, compact = true } = look
  return softForm(props, {
    ...{ op: 'coverage-link', id: item.id, label, kind, compact },
    fields: {
      ...{ file: test.file, title: test.title, accepted: accepted ? '1' : '' },
      seen: linkStamp(props.map, item, test),
    },
    name: `${label}: ${test.title}`,
  })
}

/** Takes back a link made by the person. A mark in the title only leaves with the test itself. */
export function unlink(shown: Shown, { test, by }: CaseTest) {
  if (by !== 'person') return ''
  const look = { label: 'Desfazer vínculo', kind: 'link', compact: false } as const
  return linkForm(shown, test, { ...look, accepted: false })
}

function row(test: KnownTest, note: string, formsHtml: string) {
  const place = `${test.path}, linha ${test.line}${note && ` · ${note}`}`
  return `<li><div><b>${esc(test.title)}</b><small>${esc(place)}</small></div><div class="v2-row">${formsHtml}</div></li>`
}
const rows = (html: string[]) => `<ul class="v2-cov-hints">${html.join('')}</ul>`

/** Tests that look like this case. A person says whether they really check it. */
export function similarTests(shown: Shown) {
  const found = hintsOf(shown.props.map, shown.item)
  if (!found.length) return ''
  const items = found.map(({ test, agent }: Hint) => {
    const notes = [
      agent && 'Sugerido pela IA',
      !test.compares && 'Sem comparação reconhecida, não conta como automação',
    ].filter(Boolean)
    const yes = linkForm(shown, test, { label: 'Confere este caso', accepted: true, kind: 'soft' })
    const no = linkForm(shown, test, { label: 'Não confere', accepted: false, kind: 'link' })
    return row(test, notes.join(' · '), yes + no)
  })
  return factBlock(
    'link',
    `${plural(found.length, 'teste parecido', 'testes parecidos')} no repositório`,
    `<p>Um nome parecido não prova que o teste confere este caso. Só o vínculo confirmado conta.</p>${rows(items)}`,
  )
}

interface Found {
  /** Tests that would count for this case after a link. */
  free: KnownTest[]
  linked: number
  similar: number
  /** Turned off, without a comparison or still about the previous rule. */
  unfit: number
}

/** Every word may be in the title or in the path. An exact title comes first. */
function search({ props, item }: Shown, words: string): Found {
  const { map, coverage } = props
  const wanted = fold(words)
  const parts = wanted.split(' ')
  const linked = new Set((coverage.tests.get(item.id) ?? []).map(({ test }) => keyOf(test)))
  const similar = new Set(hintsOf(map, item).map(({ test }) => keyOf(test)))
  const found: Found = { free: [], linked: 0, similar: 0, unfit: 0 }
  for (const test of choices(map)) {
    const text = fold(`${test.title} ${test.path}`)
    if (!parts.every((part) => text.includes(part))) continue
    const outdated = item.outdated?.[test.file] === test.digest
    if (linked.has(keyOf(test))) found.linked++
    else if (similar.has(keyOf(test))) found.similar++
    else if (credits({ test, by: 'person', outdated })) found.free.push(test)
    else found.unfit++
  }
  const exact = (test: KnownTest) => Number(fold(test.title) === wanted)
  found.free = found.free.toSorted((a, b) => exact(b) - exact(a))
  return found
}

/** Why a test that exists is not in the list. */
function absences({ linked, similar, unfit }: Found) {
  return [
    linked && `${plural(linked, 'teste já está vinculado', 'testes já estão vinculados')} ao caso.`,
    similar &&
      `${plural(similar, 'teste parecido aparece', 'testes parecidos aparecem')} nas sugestões acima.`,
    unfit &&
      `${plural(unfit, 'teste não pode contar', 'testes não podem contar')}: desligado, sem comparação reconhecida ou ainda da regra anterior.`,
  ]
    .filter((line): line is string => !!line)
    .map((line) => `<p class="v2-fine">${line}</p>`)
    .join('')
}

function results(shown: Shown, words: string) {
  const { map } = shown.props
  const found = search(shown, words)
  const { length } = found.free
  const refused = new Set(
    map.links
      .filter((link) => link.case === shown.item.id && link.status === 'rejected')
      .map(({ file, title }) => JSON.stringify([file, title])),
  )
  const items = found.free
    .slice(0, limit)
    .map((test) =>
      row(
        test,
        refused.has(keyOf(test)) ? 'Você marcou que não confere' : '',
        linkForm(shown, test, { label: 'Vincular', accepted: true, kind: 'soft' }),
      ),
    )
  const total = length
    ? plural(length, 'teste pode ser vinculado', 'testes podem ser vinculados')
    : 'Nenhum outro teste para vincular'
  const rest = length > limit ? ` Mostrando ${limit}. Busque pelo nome ou arquivo.` : ''
  return `<p class="v2-fine" role="status">${total}${words ? ' nesta busca' : ''}.${rest}</p>${items.length ? rows(items) : ''}${absences(found)}`
}

/** Search in every test of the product, for a test whose name does not look like the case. */
export function otherTests(shown: Shown) {
  const { props, item } = shown
  if (!props.map.tests.length) return ''
  const words = (props.params.get('q') ?? '').trim().slice(0, 100)
  const from = props.params.get('from') ?? ''
  const hidden = Object.entries({ view: 'coverage-case', id: item.id, ...(from && { from }) })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
    .join('')
  const form = `<form class="v2-cov-tools" method="get" action="./" role="search" ${findIn('v2-cov-tests', props)} data-case="${caseStamp(props.map, item)}">${hidden}<label class="v2-cov-query">${lucide('search', 18)}<input type="search" name="q" maxlength="100" value="${esc(words)}" aria-label="Buscar teste por nome ou arquivo" placeholder="Nome do teste ou arquivo"></label><noscript><button class="v2-btn v2-outline" type="submit">Buscar</button></noscript></form>`
  const intro =
    '<p class="v2-fine">Abra o teste e confirme que ele verifica o resultado esperado antes de vincular.</p>'
  const html = `<div>${intro}${form}<div id="v2-cov-tests">${results(shown, words)}</div></div>`
  const block = more('coverage-links', 'link', 'Vincular outro teste', html)
  return words ? block.replace('<details ', '<details open ') : block
}
