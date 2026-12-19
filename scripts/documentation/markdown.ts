import { globSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

import MarkdownIt from 'markdown-it'

import { actionDocumentation } from '../../src/cli/documentation.js'
import type { Contracts } from './contracts.js'

const parser = new MarkdownIt()
type Token = ReturnType<typeof parser.parse>[number]
interface Page {
  path: string
  tokens: Token[]
  anchors: Set<string>
}

function readMarkdown(path: string) {
  const bytes = readFileSync(path)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (cause) {
    throw new Error('Invalid UTF-8 in ' + path, { cause })
  }
}

function headings(tokens: Token[]) {
  const anchors = new Set<string>()
  for (const [index, token] of tokens.entries()) {
    if (token.type !== 'heading_open') continue
    const title = tokens[index + 1]?.children?.map((item) => item.content).join('') ?? ''
    const base = title
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-')
    let slug = base
    for (let suffix = 1; anchors.has(slug); suffix++) slug = base + '-' + suffix
    anchors.add(slug)
  }
  return anchors
}

function loadPages(root: string) {
  const files = globSync(
    ['*.md', 'docs/**/*.md', 'skills/**/*.md', 'engineering-skills/**/*.md', '.github/**/*.md'],
    {
      cwd: root,
    },
  ).sort()
  const pages = new Map<string, Page>()
  for (const path of files) {
    const tokens = parser.parse(readMarkdown(join(root, path)), {})
    pages.set(resolve(root, path), { path, tokens, anchors: headings(tokens) })
  }
  return pages
}

// Check spelling on case-insensitive hosts as well. Reject links outside the checkout.
function localPath(root: string, target: string) {
  const path = relative(root, target)
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep)) return false
  if (!path) return true
  let current = root
  for (const segment of path.split(sep)) {
    if (!lstatSync(current).isDirectory() || !readdirSync(current).includes(segment)) return false
    current = join(current, segment)
    if (lstatSync(current).isSymbolicLink()) return false
  }
  return true
}

function checkHeading(target: string, anchor: string, href: string, pages: Map<string, Page>) {
  if (!lstatSync(target).isFile()) return 'Not a Markdown file: ' + href
  const anchors = pages.get(target)?.anchors ?? headings(parser.parse(readMarkdown(target), {}))
  if (!anchors.has(anchor)) return 'Unknown heading: ' + href
  return undefined
}

function checkLink(root: string, page: Page, href: string, pages: Map<string, Page>) {
  if (/^(https?:|mailto:|\/\/)/i.test(href)) return
  let decoded: string
  try {
    decoded = decodeURIComponent(href)
  } catch {
    return 'Invalid link encoding: ' + href
  }
  const [path = '', anchor] = decoded.split('#')
  const file = path.split('?')[0] ?? ''
  const source = resolve(root, page.path)
  const target = file ? resolve(dirname(source), file) : source
  if (!localPath(root, target)) return 'Missing or non-local reference: ' + href
  if (anchor && target.endsWith('.md')) {
    return checkHeading(target, anchor, href, pages)
  }
  return undefined
}

function cliInvocation(line: string) {
  const parts = line.trim().match(/"[^"]*"|'[^']*'|\S+/g) ?? []
  if (parts[0] === 'actions') return parts
  if (parts[0] === 'qa') return parts.slice(1)
  if (parts[0] === 'node' && parts[1]?.replace(/^\.\//, '') === 'src/cli.mjs') return parts.slice(2)
  if (parts.slice(0, 5).join(' ') === 'npm run --silent qa --') return parts.slice(5)
  if (parts.slice(0, 4).join(' ') === 'npm run qa --') return parts.slice(4)
  return []
}

function checkInvocation(args: string[], contracts: Contracts) {
  const namedRoot = args[0] === '--root'
  if (namedRoot && !args[1]) return 'Missing --root directory'
  const [name, selection] = namedRoot ? args.slice(2) : args
  if (!name || name === 'COMANDO') return
  if (!contracts.commands.has(name)) return 'Unknown CLI command: ' + name
  if (name !== 'actions' || !selection || selection === '[ações]') return
  try {
    actionDocumentation(selection.replace(/^['"]|['"]$/g, ''))
  } catch {
    return 'Unknown or invalid action list: ' + selection
  }
  return undefined
}

function checkCommands(text: string, contracts: Contracts) {
  const issues: string[] = []
  for (const match of text.matchAll(/\bnpm\s+run\s+(?:--silent\s+)?([a-zA-Z0-9:_-]+)/g)) {
    if (!Object.hasOwn(contracts.manifest.scripts, match[1] ?? ''))
      issues.push('Unknown npm script: ' + match[1])
  }
  for (const line of text.split(/[\n|;&]/)) {
    const issue = checkInvocation(cliInvocation(line), contracts)
    if (issue) issues.push(issue)
  }
  return issues
}

function checkBlock(token: Token, contracts: Contracts) {
  if (token.info.trim() === 'json') {
    try {
      JSON.parse(token.content)
    } catch {
      return ['Invalid JSON example']
    }
    return []
  }
  if (
    token.type === 'code_inline' ||
    ['bash', 'powershell', 'sh', 'shell', ''].includes(token.info.trim())
  )
    return checkCommands(token.content.trim(), contracts)
  return []
}

function* elements(page: Page) {
  for (const token of page.tokens) {
    const line = page.path + ':' + ((token.map?.[0] ?? 0) + 1) + ' '
    for (const item of token.children ?? [token]) yield { item, line }
  }
}

function* pageElements(pages: Map<string, Page>) {
  for (const page of pages.values()) {
    for (const element of elements(page)) yield { page, ...element }
  }
}

/** Check references and explicit command examples as data. Never execute a line from a document. */
export function checkPages(root: string, contracts: Contracts) {
  const pages = loadPages(root)
  const issues: string[] = []
  let links = 0
  for (const { page, item, line } of pageElements(pages)) {
    const href = item.attrGet('href') ?? item.attrGet('src')
    if (typeof href === 'string') {
      const issue = checkLink(root, page, href, pages)
      issues.push(...(issue ? [line + issue] : []))
      links++
    }
    if (['fence', 'code_inline', 'code_block'].includes(item.type)) {
      issues.push(...checkBlock(item, contracts).map((issue) => line + issue))
    }
  }
  return { pages: pages.size, links, issues }
}
