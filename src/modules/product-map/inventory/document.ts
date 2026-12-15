import {
  countNewlines,
  discoverPartial,
  httpMethods,
  inventoryLabel,
  navigationPath,
} from './text.js'
import type { ApiOperation, Discovery, InventorySignal } from './types.js'

const htmlToken =
  /<!--[\s\S]*?(?:-->|$)|<(script|style|template)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>[\s\S]*?(?:<\/\1\s*>|$)|<(title|h1)\b(?:[^"'<>]|"[^"]*"|'[^']*')*>([\s\S]{1,1600}?)<\/\2\s*>|<(a|form)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi
const htmlAttribute = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function fromHtmlMatch(match: RegExpMatchArray, line: number): InventorySignal | undefined {
  const [, , heading, body, link, attributes] = match
  if (heading && body) {
    const title = inventoryLabel(body.replace(/<[^>]*>/g, ' '))
    const syntax = heading.toLowerCase() === 'title' ? 'html-title' : 'html-heading'
    return title ? { kind: 'screen', line, title, syntax } : undefined
  }
  if (!link || !attributes) return undefined
  const anchor = link.toLowerCase() === 'a'
  const attribute = [...attributes.matchAll(htmlAttribute)].find(
    (entry) => entry[1]?.toLowerCase() === (anchor ? 'href' : 'action'),
  )
  const value = attribute?.slice(2).find((part) => part !== undefined)
  const path = navigationPath(value ?? '', true)
  return path
    ? { kind: 'route', line, path, syntax: anchor ? 'html-link' : 'html-form' }
    : undefined
}

/** Enumerate literal titles, primary headings, navigation links and form actions in HTML. */
export function discoverHtml(content: string): Discovery {
  const items: InventorySignal[] = []
  let cursor = 0
  let line = 1
  for (const match of content.matchAll(htmlToken)) {
    line += countNewlines(content.slice(cursor, match.index))
    const item = fromHtmlMatch(match, line)
    if (item) items.push(item)
    line += countNewlines(match[0])
    cursor = match.index + match[0].length
  }
  return discoverPartial(items, 'html-literal-markup-only')
}

const markdownHeading = /^\s{0,3}(#{1,6})[ \t]+(.+)$/
const acceptanceHeading =
  /^(?:acceptance (?:criteria|conditions)|crit[ée]rios de (?:aceite|aceitaç[ãa]o)|requisitos de aceite)\b/i
const acceptanceLabel = /^(?:AC|CA)\s*[-_.]?\s*\d+(?:\s|[-.):]|$)/i
const markdownList = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[xX ]\]\s+)?(.+)$/
const gherkinHeader =
  /^\s*(Feature|Rule|Background|Scenario(?: Outline| Template)?|Funcionalidade|Regra|Contexto|Cen[áa]rio|Esquema do Cen[áa]rio)\s*:\s*(.+)$/i
const gherkinStep =
  /^\s*(Given|When|Then|And|But|Dado|Dada|Dados|Dadas|Quando|Ent[ãa]o|E|Mas)\s+(.+)$/i
const markdownFence = /^\s{0,3}(`{3,}|~{3,})(.*)$/
const documentedOperation = /(?<![\w/.])([A-Z]{3,7})`?\s+(?:\|\s+)?`?(\/[^\s`"'|<>),;]*)/g

type DocumentCategory = Extract<InventorySignal, { kind: 'document-item' }>['category']
type OutlineState = {
  acceptanceLevel: number | undefined
  fence: string | undefined
  gherkin: boolean
}

function fenceConsumes(line: string, state: OutlineState) {
  const fence = line.match(markdownFence)
  const marker = fence?.[1]
  if (!state.fence && marker) {
    state.fence = marker
    return true
  }
  if (!state.fence) return false
  if (marker?.startsWith(state.fence) && fence?.[2]?.trim() === '') state.fence = undefined
  return true
}

function headingItem(
  line: string,
  state: OutlineState,
): { title: string; category: DocumentCategory } | undefined {
  const heading = line.match(markdownHeading)
  const level = heading?.[1]?.length
  const title = heading?.[2]
    ?.trimEnd()
    .replace(/(?:^|[ \t])#+$/, '')
    .trimEnd()
  if (level === undefined || !title) return undefined
  if (state.acceptanceLevel !== undefined && level <= state.acceptanceLevel)
    state.acceptanceLevel = undefined
  if (acceptanceHeading.test(title)) state.acceptanceLevel = level
  return { title, category: acceptanceLabel.test(title) ? 'acceptance' : 'heading' }
}

function outlineItem(
  line: string,
  state: OutlineState,
): { title: string; category: DocumentCategory } | undefined {
  const heading = headingItem(line, state)
  if (heading) return heading
  const scenario = line.match(gherkinHeader)
  if (scenario) {
    state.gherkin = true
    return { title: line, category: 'scenario' }
  }
  if (state.gherkin && gherkinStep.test(line)) return { title: line, category: 'step' }
  const listItem = line.match(markdownList)?.[1]
  const title = listItem ?? line.trimStart()
  if (acceptanceLabel.test(title) || (state.acceptanceLevel !== undefined && listItem)) {
    return { title, category: 'acceptance' }
  }
  return undefined
}

function documentOperations(line: string, lineNumber: number) {
  const items: ApiOperation[] = []
  for (const match of line.matchAll(documentedOperation)) {
    const [, method, literalPath] = match
    if (!method || !httpMethods.includes(method.toLowerCase())) continue
    const path = navigationPath(literalPath ?? '')
    if (path)
      items.push({
        kind: 'api-operation',
        method,
        path,
        line: lineNumber,
        syntax: 'document-route',
      })
  }
  return items
}

/** Find headings, explicit acceptance items and scenarios with physical line references. */
export function discoverDocument(content: string, gherkin: boolean): Discovery {
  const state: OutlineState = { gherkin, acceptanceLevel: undefined, fence: undefined }
  const items = content.split(/\r\n|[\n\r]/).flatMap<InventorySignal>((line, index) => {
    if (fenceConsumes(line, state)) return []
    const item = outlineItem(line, state)
    const title = item ? inventoryLabel(item.title) : ''
    const operations: InventorySignal[] = documentOperations(line, index + 1)
    if (item && title)
      operations.unshift({ kind: 'document-item', line: index + 1, title, category: item.category })
    return operations
  })
  return discoverPartial(items, 'document-explicit-markers-only')
}
